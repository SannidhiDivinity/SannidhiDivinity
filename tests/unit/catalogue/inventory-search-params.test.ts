// 03a step 7 — /admin/inventory list URL state (spec Part A AC-39, §5.2 StockListQuery + "parsed leniently"
// note, C18; Part C AC-39 row and §5 "q length on pages").
// Contract ('@/lib/catalogue/inventory-search-params', pure; may reuse AdminSearchParams from admin-search-params):
//   parseStockListParams(params: Record<string, string | string[] | undefined>): StockListQuery
//     Each key (q, stock, page) is checked ON ITS OWN with its StockListQuery field schema; an invalid value
//     drops that key only (never throws). Unknown keys (incl. category, status) are ignored. A repeated param
//     uses its first value. Output holds only the valid keys and always passes StockListQuery.
//   toStockListHref(state: StockListQuery, patch?: Partial<StockListQuery>): string
//     '/admin/inventory' plus a query in canonical order q, stock, page (URLSearchParams, space → '+'); omits
//     absent keys and page 1; patch merged over state (undefined removes a key); any non-page change resets page.
import { describe, expect, it } from 'vitest';
import { parseStockListParams, toStockListHref } from '@/lib/catalogue/inventory-search-params';
import { StockListQuery } from '@/lib/validation/admin-catalogue';

describe('parseStockListParams — each key alone (AC-39)', () => {
  it('AC-39 no params → {}', () => {
    expect(parseStockListParams({})).toEqual({});
  });

  it.each([
    [{ q: ' brs-kv ' }, { q: 'brs-kv' }],
    [{ stock: 'out_of_stock' }, { stock: 'out_of_stock' }],
    [{ stock: 'low_stock' }, { stock: 'low_stock' }],
    [{ stock: 'in_stock' }, { stock: 'in_stock' }],
    [{ page: '2' }, { page: 2 }],
    [{ page: '401' }, { page: 401 }],
    [{ q: 'BRS-KV-12', stock: 'low_stock', page: '3' }, { q: 'BRS-KV-12', stock: 'low_stock', page: 3 }],
  ])('AC-39 %j → %j', (params, expected) => {
    expect(parseStockListParams(params)).toEqual(expected);
  });
});

describe('parseStockListParams — invalid keys dropped, others kept (C18, negative control)', () => {
  const good = { q: 'kumkum', stock: 'low_stock', page: '2' };
  const goodOut = { q: 'kumkum', stock: 'low_stock', page: 2 };

  it.each([
    ['q of 1 char', { q: 'a' }, 'q'],
    ['q of 1 char after trim', { q: ' a ' }, 'q'],
    ['q of 101 chars', { q: 'x'.repeat(101) }, 'q'],
    ['blank q', { q: '  ' }, 'q'],
    ['unknown stock', { stock: 'low' }, 'stock'],
    ['page 0', { page: '0' }, 'page'],
    ['page 402', { page: '402' }, 'page'],
    ['page abc', { page: 'abc' }, 'page'],
  ])('C18 %s drops only that key', (_label, bad, key) => {
    const params = { ...good, ...bad };
    const expected: Record<string, unknown> = { ...goodOut };
    delete expected[key];
    expect(() => parseStockListParams(params)).not.toThrow();
    expect(parseStockListParams(params)).toEqual(expected);
  });

  it('C18 2- and 100-char q kept', () => {
    expect(parseStockListParams({ q: 'ab' })).toEqual({ q: 'ab' });
    expect(parseStockListParams({ q: 'x'.repeat(100) })).toEqual({ q: 'x'.repeat(100) });
  });

  it('AC-39 category, status and other keys are ignored; a repeated key uses its first value', () => {
    expect(parseStockListParams({ category: 'a1000000-0000-4000-8000-000000000001', status: 'active', sort: 'x' })).toEqual({});
    expect(parseStockListParams({ stock: ['out_of_stock', 'in_stock'] })).toEqual({ stock: 'out_of_stock' });
  });

  it('AC-39 the result always passes StockListQuery', () => {
    for (const p of [{}, good, { q: 'a', stock: 'b', page: 'c' }]) {
      expect(StockListQuery.safeParse(parseStockListParams(p)).success).toBe(true);
    }
  });
});

describe('toStockListHref — canonical URL (AC-39)', () => {
  it('AC-39 empty → /admin/inventory; order q, stock, page; page 1 omitted', () => {
    expect(toStockListHref({})).toBe('/admin/inventory');
    expect(toStockListHref({ page: 2, stock: 'out_of_stock', q: 'brass lamp' })).toBe(
      '/admin/inventory?q=brass+lamp&stock=out_of_stock&page=2',
    );
    expect(toStockListHref({ q: 'kumkum', page: 1 })).toBe('/admin/inventory?q=kumkum');
  });

  it('AC-39 a filter change resets page; a page-only patch keeps the filters', () => {
    const state = { q: 'kumkum', stock: 'low_stock' as const, page: 3 };
    expect(toStockListHref(state, { stock: 'in_stock' })).toBe('/admin/inventory?q=kumkum&stock=in_stock');
    expect(toStockListHref(state, { q: undefined })).toBe('/admin/inventory?stock=low_stock');
    expect(toStockListHref(state, { page: 4 })).toBe('/admin/inventory?q=kumkum&stock=low_stock&page=4');
  });

  it('AC-39 parse ∘ href round trip', () => {
    const state = { q: 'குங்குமம் 50g', stock: 'in_stock' as const, page: 7 };
    const params = Object.fromEntries(new URL(toStockListHref(state), 'http://x.test').searchParams);
    expect(parseStockListParams(params)).toEqual(state);
  });
});
