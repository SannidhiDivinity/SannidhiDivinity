// 03a step 7 — /admin/catalogue products list URL state (spec Part A AC-5, §5.2 ProductListQuery + "parsed
// leniently" note, C18, C19; Part C AC-5 row and §5 "q length on pages").
// Contract ('@/lib/catalogue/admin-search-params', pure):
//   type AdminSearchParams = Record<string, string | string[] | undefined>   (Next's awaited page searchParams)
//   parseProductListParams(params: AdminSearchParams): ProductListQuery
//     Each key (q, category, status, stock, page) is checked ON ITS OWN with its ProductListQuery field schema;
//     an invalid value drops that key only (never throws, never drops the other keys). Unknown keys are ignored.
//     A repeated param uses its first value. Output holds only the valid keys (q trimmed, page a number), and
//     always passes ProductListQuery itself. So a 1- or 101-char q never reaches SQL (C18).
//   toProductListHref(state: ProductListQuery, patch?: Partial<ProductListQuery>): string
//     '/admin/catalogue' plus a query in canonical order q, category, status, stock, page, built with
//     URLSearchParams (space → '+'); omits absent keys and page 1. `patch` is merged over `state` (a key set to
//     undefined in the patch removes it); a patch that changes anything other than `page` resets page to 1.
import { describe, expect, it } from 'vitest';
import { parseProductListParams, toProductListHref } from '@/lib/catalogue/admin-search-params';
import { ProductListQuery } from '@/lib/validation/admin-catalogue';

const CAT = 'a1000000-0000-4000-8000-000000000001';

describe('parseProductListParams — each key alone (AC-5, C19)', () => {
  it('AC-5 no params → {}', () => {
    expect(parseProductListParams({})).toEqual({});
  });

  it.each([
    [{ q: ' vilakku ' }, { q: 'vilakku' }],
    [{ category: CAT }, { category: CAT }],
    [{ status: 'active' }, { status: 'active' }],
    [{ status: 'inactive' }, { status: 'inactive' }],
    [{ stock: 'in_stock' }, { stock: 'in_stock' }],
    [{ stock: 'low_stock' }, { stock: 'low_stock' }],
    [{ stock: 'out_of_stock' }, { stock: 'out_of_stock' }],
    [{ page: '2' }, { page: 2 }],
    [{ page: '401' }, { page: 401 }],
  ])('AC-5 %j → %j', (params, expected) => {
    expect(parseProductListParams(params)).toEqual(expected);
  });

  it('AC-5 all keys together', () => {
    expect(parseProductListParams({ q: 'BRS', category: CAT, status: 'inactive', stock: 'low_stock', page: '3' })).toEqual({
      q: 'BRS',
      category: CAT,
      status: 'inactive',
      stock: 'low_stock',
      page: 3,
    });
  });

  it('AC-5 a page beyond the last is kept (the page shows its empty state, never an error)', () => {
    expect(parseProductListParams({ page: '400' })).toEqual({ page: 400 });
  });
});

describe('parseProductListParams — invalid keys are dropped, others kept (C18, negative control)', () => {
  const good = { q: 'lamp', category: CAT, status: 'active', stock: 'in_stock', page: '2' };
  const goodOut = { q: 'lamp', category: CAT, status: 'active', stock: 'in_stock', page: 2 };

  it.each([
    ['q of 1 char', { q: 'a' }, 'q'],
    ['q of 1 char after trim', { q: '  a  ' }, 'q'],
    ['q of 101 chars', { q: 'a'.repeat(101) }, 'q'],
    ['blank q', { q: '   ' }, 'q'],
    ['empty q', { q: '' }, 'q'],
    ['non-uuid category', { category: 'lamps' }, 'category'],
    ['unknown status', { status: 'all' }, 'status'],
    ['unknown stock', { stock: 'instock' }, 'stock'],
    ['page 0', { page: '0' }, 'page'],
    ['page 402', { page: '402' }, 'page'],
    ['page abc', { page: 'abc' }, 'page'],
    ['page 1.5', { page: '1.5' }, 'page'],
    ['page -1', { page: '-1' }, 'page'],
  ])('C18 %s drops only that key', (_label, bad, key) => {
    const params = { ...good, ...bad };
    const expected: Record<string, unknown> = { ...goodOut };
    delete expected[key];
    expect(() => parseProductListParams(params)).not.toThrow();
    expect(parseProductListParams(params)).toEqual(expected);
  });

  it('C18 a q of exactly 2 and 100 chars after trim is kept', () => {
    expect(parseProductListParams({ q: ' ab ' })).toEqual({ q: 'ab' });
    expect(parseProductListParams({ q: 'a'.repeat(100) })).toEqual({ q: 'a'.repeat(100) });
  });

  it('AC-5 unknown keys are ignored; a repeated key uses its first value', () => {
    expect(parseProductListParams({ sort: 'price', active: 'true', stock: ['low_stock', 'in_stock'] })).toEqual({ stock: 'low_stock' });
    expect(parseProductListParams({ q: ['a', 'lamp'] })).toEqual({});
  });

  it('AC-5 the result always passes ProductListQuery', () => {
    const inputs = [{}, good, { q: 'a', page: 'x', stock: 'y', status: 'z', category: 'w' }, { q: '  ab  ', page: '1' }];
    for (const p of inputs) expect(ProductListQuery.safeParse(parseProductListParams(p)).success).toBe(true);
  });
});

describe('toProductListHref — canonical URL (AC-5 "filter state is in the URL")', () => {
  it('AC-5 empty state → /admin/catalogue', () => {
    expect(toProductListHref({})).toBe('/admin/catalogue');
  });

  it('AC-5 canonical key order q, category, status, stock, page; page 1 omitted', () => {
    expect(toProductListHref({ page: 2, stock: 'low_stock', status: 'active', category: CAT, q: 'brass lamp' })).toBe(
      `/admin/catalogue?q=brass+lamp&category=${CAT}&status=active&stock=low_stock&page=2`,
    );
    expect(toProductListHref({ q: 'lamp', page: 1 })).toBe('/admin/catalogue?q=lamp');
  });

  it('AC-5 encodes Tamil and reserved characters', () => {
    const href = toProductListHref({ q: 'விளக்கு & 50%' });
    expect(new URL(href, 'http://x.test').searchParams.get('q')).toBe('விளக்கு & 50%');
  });

  it('AC-5 a filter change resets page to 1', () => {
    const state = { q: 'lamp', stock: 'low_stock' as const, page: 3 };
    expect(toProductListHref(state, { stock: 'out_of_stock' })).toBe('/admin/catalogue?q=lamp&stock=out_of_stock');
    expect(toProductListHref(state, { q: 'diya' })).toBe('/admin/catalogue?q=diya&stock=low_stock');
    expect(toProductListHref(state, { status: 'inactive' })).toBe('/admin/catalogue?q=lamp&status=inactive&stock=low_stock');
  });

  it('AC-5 a page-only patch keeps the filters', () => {
    expect(toProductListHref({ q: 'lamp', stock: 'low_stock', page: 3 }, { page: 4 })).toBe(
      '/admin/catalogue?q=lamp&stock=low_stock&page=4',
    );
  });

  it('AC-5 a patch key set to undefined clears that filter (and resets page)', () => {
    expect(toProductListHref({ q: 'lamp', category: CAT, page: 2 }, { category: undefined })).toBe('/admin/catalogue?q=lamp');
  });

  it('AC-5 parse ∘ href is stable (round trip)', () => {
    const state = { q: 'brass lamp', category: CAT, status: 'inactive' as const, stock: 'in_stock' as const, page: 5 };
    const href = toProductListHref(state);
    const params = Object.fromEntries(new URL(href, 'http://x.test').searchParams);
    expect(parseProductListParams(params)).toEqual(state);
  });
});
