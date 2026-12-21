// 02-catalogue-inventory step 8 — public catalogue API input validation (spec Part A §5.2, AC-9, AC-15, C3, C6).
// Contract ('@/lib/validation/catalogue', zod v4), exactly as spec §5.2 with C6 (q max 100):
//   Slug = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
//   CATALOGUE_SORTS = ['popular', 'price_asc', 'price_desc', 'newest', 'relevance'] as const   (no 'featured', C8)
//   ListProductsQuery = strict object { category?, q? (trim, 2–100), minPricePaise?, maxPricePaise? (int 0–100 000 000,
//     coerced from strings), inStock? ('true' | 'false' → boolean; C3: the API keeps inStock, the page uses in_stock=1),
//     sort?, page (int ≥ 1, default 1), pageSize (int 1–48, default 24) }, '' → absent for category/q/prices;
//     refines: min ≤ max (path maxPricePaise), (page − 1) × pageSize ≤ 10 000 (path page), relevance needs q (path sort).
//   export type ListProductsQuery = z.infer<typeof ListProductsQuery> (output type) and StockStatus.
// Search escaping happens in SQL (15_catalogue_search); here `%`, `_` and `\` are ordinary characters.
import { describe, expect, it } from 'vitest';
import { CATALOGUE_SORTS, ListProductsQuery, Slug } from '@/lib/validation/catalogue';

const parse = (query: string) => ListProductsQuery.safeParse(Object.fromEntries(new URLSearchParams(query)));
const pathsOf = (query: string) => {
  const r = parse(query);
  expect(r.success, query).toBe(false);
  return r.error!.issues.map((i) => String(i.path[0] ?? ''));
};

describe('Slug', () => {
  it.each(['brass-kuthu-vilakku', 'kumkum-100g', 'a', 'a1-b2-c3'])('AC-15 accepts %s', (s) => {
    expect(Slug.safeParse(s).success).toBe(true);
  });

  it.each(['', 'Brass', 'brass_lamp', '-lamp', 'lamp-', 'a--b', 'a b', 'lamp/../x', 'விளக்கு', '%'])('AC-15 rejects %j', (s) => {
    expect(Slug.safeParse(s).success).toBe(false);
  });

  it('AC-15 80 characters is the limit', () => {
    expect(Slug.safeParse('a'.repeat(80)).success).toBe(true);
    expect(Slug.safeParse('a'.repeat(81)).success).toBe(false);
  });
});

describe('CATALOGUE_SORTS', () => {
  it('AC-5 the five sorts, no "featured" (C8)', () => {
    expect([...CATALOGUE_SORTS]).toEqual(['popular', 'price_asc', 'price_desc', 'newest', 'relevance']);
  });
});

describe('ListProductsQuery defaults and coercion', () => {
  it('AC-14 empty query → page 1, pageSize 24, nothing else set', () => {
    const r = parse('');
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ page: 1, pageSize: 24 });
  });

  it('AC-14 coerces every field from query-string text', () => {
    const r = parse('category=pooja-samagri&q=kumkum&minPricePaise=1000&maxPricePaise=50000&inStock=true&sort=price_asc&page=2&pageSize=48');
    expect(r.success).toBe(true);
    expect(r.data).toEqual({
      category: 'pooja-samagri',
      q: 'kumkum',
      minPricePaise: 1000,
      maxPricePaise: 50000,
      inStock: true,
      sort: 'price_asc',
      page: 2,
      pageSize: 48,
    });
  });

  it('AC-14 inStock=false → false', () => {
    expect(parse('inStock=false').data?.inStock).toBe(false);
  });

  it('AC-14 empty category, q and prices are treated as absent', () => {
    const r = parse('category=&q=&minPricePaise=&maxPricePaise=');
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ page: 1, pageSize: 24 });
  });
});

describe('ListProductsQuery q (AC-9, C6)', () => {
  it('AC-9 trims q', () => {
    expect(parse('q=%20%20kumkum%20').data?.q).toBe('kumkum');
  });

  it('AC-9 2 characters is the minimum (after trim)', () => {
    expect(parse('q=ab').success).toBe(true);
    expect(pathsOf('q=a')).toContain('q');
    expect(pathsOf('q=%20a%20')).toContain('q');
  });

  it('C6 100 characters is the maximum', () => {
    expect(parse(`q=${'k'.repeat(100)}`).success).toBe(true);
    expect(pathsOf(`q=${'k'.repeat(101)}`)).toContain('q');
  });

  it('AC-9 LIKE wildcards and backslash are plain characters (escaped in SQL, not stripped here)', () => {
    expect(parse('q=%25%25').data?.q).toBe('%%');
    expect(parse('q=__').data?.q).toBe('__');
    expect(parse('q=a%5Cb').data?.q).toBe('a\\b');
  });

  it('AC-8 Tamil text and SKU prefixes are accepted unchanged', () => {
    expect(parse(`q=${encodeURIComponent('குங்குமம்')}`).data?.q).toBe('குங்குமம்');
    expect(parse('q=SAM-TUR').data?.q).toBe('SAM-TUR');
  });
});

describe('ListProductsQuery rejects (AC-15 → 400)', () => {
  it.each([
    ['unknown param', 'foo=1'],
    ['storefront in_stock name on the API (C3)', 'in_stock=1'],
    ['storefront min name on the API', 'min=100'],
  ])('AC-15 %s', (_label, query) => {
    expect(parse(query).success).toBe(false);
  });

  it.each([
    ['category', 'category=Bad_Slug'],
    ['category', `category=${'a'.repeat(81)}`],
    ['minPricePaise', 'minPricePaise=-1'],
    ['minPricePaise', 'minPricePaise=12.5'],
    ['minPricePaise', 'minPricePaise=abc'],
    ['maxPricePaise', 'maxPricePaise=100000001'],
    ['inStock', 'inStock=1'],
    ['inStock', 'inStock=yes'],
    ['sort', 'sort=featured'],
    ['sort', 'sort=PRICE_ASC'],
    ['page', 'page=0'],
    ['page', 'page=-1'],
    ['page', 'page=1.5'],
    ['page', 'page=x'],
    ['pageSize', 'pageSize=0'],
    ['pageSize', 'pageSize=49'],
  ])('AC-15 bad %s (%s)', (field, query) => {
    expect(pathsOf(query)).toContain(field);
  });

  it('AC-15 minPricePaise > maxPricePaise → issue on maxPricePaise; equal is fine', () => {
    expect(pathsOf('minPricePaise=50000&maxPricePaise=1000')).toContain('maxPricePaise');
    expect(parse('minPricePaise=50000&maxPricePaise=50000').success).toBe(true);
  });

  it('AC-15 (page − 1) × pageSize may not exceed 10 000', () => {
    expect(parse('page=417&pageSize=24').success).toBe(true); // offset 9 984
    expect(pathsOf('page=418&pageSize=24')).toContain('page'); // offset 10 008
    expect(parse('page=209&pageSize=48').success).toBe(true); // offset 9 984
    expect(pathsOf('page=210&pageSize=48')).toContain('page'); // offset 10 032
  });

  it('AC-15 sort=relevance needs q', () => {
    expect(pathsOf('sort=relevance')).toContain('sort');
    expect(parse('sort=relevance&q=kumkum').success).toBe(true);
  });
});
