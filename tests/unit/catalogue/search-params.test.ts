// 02-catalogue-inventory step 9 — storefront URL state (spec Part A §5.2 "Storefront URL params", AC-4, AC-6,
// AC-9, C2, C3, C4, C5, C6; Part B §1 URL state).
// Contract ('@/lib/catalogue/search-params', pure):
//   type ShopSearchParams = Record<string, string | string[] | undefined>   (Next's awaited page searchParams)
//   parseShopParams(params: ShopSearchParams, category?: string): ListProductsQuery
//     Lenient: each field parsed on its own; an invalid or unknown value is treated as ABSENT (never throws).
//     The result always re-validates against ListProductsQuery (inStock given back in its 'true'/'false' input
//     form). A repeated param uses its first value.
//     q   → trimmed; < 2 chars → absent (the page shows the "too short" hint from the raw value);
//           > 100 chars → the first 100 (C6 cap, not an error).
//     min / max → whole rupees ("^\d+$") → minPricePaise / maxPricePaise (× 100); anything else absent;
//           min > max → neither applied.
//     in_stock=1 → inStock: true; any other value or absent → inStock absent (C3; the old name `stock` is ignored).
//     sort → kept when one of CATALOGUE_SORTS and allowed ('relevance' only with q); else absent (service default).
//     page → integer ≥ 1 within the 10 000-offset cap, else 1 (C5: a page past the last is still requested).
//     pageSize is always 24 (not a storefront param). category comes from the PATH (C4), never the query.
//   toShopHref(state: Partial<ListProductsQuery>, patch?: Partial<ListProductsQuery>): string
//     path '/shop' or '/shop/<category>'; query in canonical order q, min, max, in_stock, sort, page, built with
//     URLSearchParams (space → '+'); prices back to whole rupees; omits absent values, inStock false, page 1,
//     pageSize, and the default sort (popular without q, relevance with q).
//     patch is merged over state; a patch that changes anything other than `page` resets page to 1.
import { describe, expect, it } from 'vitest';
import { parseShopParams, toShopHref } from '@/lib/catalogue/search-params';
import { ListProductsQuery } from '@/lib/validation/catalogue';

const base = { page: 1, pageSize: 24 };
/** ListProductsQuery output → its query-string input form (inStock boolean → 'true' / 'false'). */
const asInput = (r: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'inStock' && typeof v === 'boolean' ? String(v) : v]));

describe('parseShopParams — valid values (AC-4)', () => {
  it('AC-4 no params → page 1, pageSize 24 only', () => {
    expect(parseShopParams({})).toEqual(base);
  });

  it('AC-4 reads q, min, max, in_stock, sort and page', () => {
    expect(parseShopParams({ q: ' kumkum ', min: '100', max: '2000', in_stock: '1', sort: 'price_asc', page: '2' })).toEqual({
      ...base,
      q: 'kumkum',
      minPricePaise: 10000,
      maxPricePaise: 200000,
      inStock: true,
      sort: 'price_asc',
      page: 2,
    });
  });

  it('C4 the category comes from the path argument', () => {
    expect(parseShopParams({}, 'brass-lamps')).toEqual({ ...base, category: 'brass-lamps' });
  });

  it('C4 a category in the query string is ignored', () => {
    expect(parseShopParams({ category: 'brass-lamps' })).toEqual(base);
  });

  it('AC-5 sort=relevance is kept with q', () => {
    expect(parseShopParams({ q: 'kumkum', sort: 'relevance' }).sort).toBe('relevance');
  });

  it('AC-4 min = max is a valid range', () => {
    const r = parseShopParams({ min: '500', max: '500' });
    expect([r.minPricePaise, r.maxPricePaise]).toEqual([50000, 50000]);
  });

  it('AC-4 a repeated param uses its first value', () => {
    expect(parseShopParams({ q: ['kumkum', 'camphor'] }).q).toBe('kumkum');
  });
});

describe('parseShopParams — lenient (AC-6: invalid values are treated as absent)', () => {
  it.each([
    ['q of 1 character', { q: 'a' }],
    ['blank q', { q: '   ' }],
    ['empty q (C2: plain listing)', { q: '' }],
    ['min not a number', { min: 'abc' }],
    ['negative min', { min: '-5' }],
    ['min with paise', { min: '12.5' }],
    ['max with a unit', { max: '500rs' }],
    ['in_stock not 1', { in_stock: 'true' }],
    ['old stock param (C3)', { stock: '1' }],
    ['unknown sort', { sort: 'featured' }],
    ['relevance without q', { sort: 'relevance' }],
    ['page 0', { page: '0' }],
    ['negative page', { page: '-3' }],
    ['fractional page', { page: '1.5' }],
    ['page not a number', { page: 'two' }],
    ['page beyond the 10 000-offset cap', { page: '9999' }],
    ['pageSize param', { pageSize: '48' }],
    ['unknown param', { utm_source: 'x', foo: 'bar' }],
  ])('AC-6 %s → defaults', (_label, params) => {
    expect(parseShopParams(params)).toEqual(base);
  });

  it('AC-6 min > max → neither price filter applied', () => {
    const r = parseShopParams({ min: '2000', max: '100' });
    expect(r.minPricePaise).toBeUndefined();
    expect(r.maxPricePaise).toBeUndefined();
  });

  it('AC-6 one bad field does not drop the good ones', () => {
    expect(parseShopParams({ q: 'diya', min: 'abc', max: '500', page: 'x', sort: 'newest' })).toEqual({
      ...base,
      q: 'diya',
      maxPricePaise: 50000,
      sort: 'newest',
    });
  });

  it('C5 a page past the last result page is still requested (the page shows the empty state)', () => {
    expect(parseShopParams({ page: '9' }).page).toBe(9);
  });

  it('C6 q longer than 100 characters is capped at 100', () => {
    const r = parseShopParams({ q: `  ${'k'.repeat(140)}  ` });
    expect(r.q).toBe('k'.repeat(100));
  });

  it('AC-9 wildcards stay literal text in q', () => {
    expect(parseShopParams({ q: '%_' }).q).toBe('%_');
  });

  it('AC-6 the result always passes ListProductsQuery', () => {
    const samples = [
      {},
      { q: 'a', min: '-1', max: 'x', in_stock: 'yes', sort: 'relevance', page: '0' },
      { q: 'kuthu', min: '100', max: '50', in_stock: '1', sort: 'relevance', page: '500' },
      { q: ['diya', 'x'], page: ['2', '3'], sort: ['newest'] },
      { q: 'x'.repeat(300), min: '100000000', max: '99999999999' },
    ];
    for (const s of samples) {
      const r = parseShopParams(s);
      expect(ListProductsQuery.safeParse(asInput(r)).success, JSON.stringify(s)).toBe(true);
    }
  });
});

describe('toShopHref (AC-4 URL state, C3, C4)', () => {
  it('AC-4 the plain listing is /shop', () => {
    expect(toShopHref({})).toBe('/shop');
    expect(toShopHref(base)).toBe('/shop');
  });

  it('C4 a category is the path', () => {
    expect(toShopHref({ category: 'brass-lamps' })).toBe('/shop/brass-lamps');
  });

  it('AC-4 canonical order q, min, max, in_stock, sort, page; prices in whole rupees; in_stock=1 (C3)', () => {
    expect(
      toShopHref({ page: 2, sort: 'price_asc', inStock: true, maxPricePaise: 200000, minPricePaise: 10000, q: 'kumkum', pageSize: 24 }),
    ).toBe('/shop?q=kumkum&min=100&max=2000&in_stock=1&sort=price_asc&page=2');
  });

  it('A11Y-13 a space in q is encoded as "+"', () => {
    expect(toShopHref({ q: 'kuthu vilaku' })).toBe('/shop?q=kuthu+vilaku');
  });

  it('AC-8 Tamil q is percent-encoded and round-trips', () => {
    const href = toShopHref({ q: 'குங்குமம்' });
    expect(href).toMatch(/^\/shop\?q=%[0-9A-F]{2}/);
    expect(new URL(href, 'http://x').searchParams.get('q')).toBe('குங்குமம்');
  });

  it('AC-4 omits defaults: inStock false, page 1, popular without q, relevance with q', () => {
    expect(toShopHref({ inStock: false, page: 1, sort: 'popular' })).toBe('/shop');
    expect(toShopHref({ q: 'diya', sort: 'relevance' })).toBe('/shop?q=diya');
    expect(toShopHref({ q: 'diya', sort: 'popular' })).toBe('/shop?q=diya&sort=popular');
  });

  it('AC-4 changing a filter or sort resets page to 1', () => {
    const state = { category: 'pooja-samagri', inStock: true, page: 2 };
    expect(toShopHref(state, { sort: 'price_desc' })).toBe('/shop/pooja-samagri?in_stock=1&sort=price_desc');
    expect(toShopHref(state, { inStock: false })).toBe('/shop/pooja-samagri');
    expect(toShopHref(state, { minPricePaise: 50000 })).toBe('/shop/pooja-samagri?min=500&in_stock=1');
  });

  it('A11Y-12 a page patch keeps the other params', () => {
    expect(toShopHref({ category: 'pooja-samagri', inStock: true, page: 1 }, { page: 2 })).toBe('/shop/pooja-samagri?in_stock=1&page=2');
    expect(toShopHref({ q: 'diya', page: 3 }, { page: 1 })).toBe('/shop?q=diya');
  });

  it('C4 a facet link switches the category path, keeps the other filters and resets page', () => {
    expect(toShopHref({ category: 'lamps-diyas', q: 'brass', inStock: true, page: 3 }, { category: 'brass-lamps' })).toBe(
      '/shop/brass-lamps?q=brass&in_stock=1',
    );
  });

  it('AC-4 clearing the category goes back to /shop with the other filters', () => {
    expect(toShopHref({ category: 'brass-lamps', maxPricePaise: 50000 }, { category: undefined })).toBe('/shop?max=500');
  });

  it('AC-4 reload restores the same state: parse(toShopHref(x)) = x', () => {
    const states = [
      { ...base, q: 'kuthu vilaku', minPricePaise: 10000, maxPricePaise: 200000, inStock: true, sort: 'price_asc' as const, page: 2 },
      { ...base, category: 'brass-lamps', sort: 'newest' as const },
      { ...base, q: 'குங்குமம்', sort: 'relevance' as const },
    ];
    for (const s of states) {
      const url = new URL(toShopHref(s), 'http://x');
      const category = url.pathname.startsWith('/shop/') ? url.pathname.slice('/shop/'.length) : undefined;
      const params: Record<string, string> = Object.fromEntries(url.searchParams);
      const back = parseShopParams(params, category);
      // relevance is the default with q, so it is omitted from the URL and comes back absent
      const expected = s.sort === 'relevance' ? { ...s, sort: undefined } : s;
      expect(JSON.parse(JSON.stringify(back))).toEqual(JSON.parse(JSON.stringify(expected)));
    }
  });
});
