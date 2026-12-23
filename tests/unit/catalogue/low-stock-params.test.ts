// 03b step 9 — low-stock list URL state (spec Part A AC-12, §5.2 LowStockQuery "lenient, as above"; C10;
// Part B §6; Part C AC-12 row).
// Contract ('@/lib/catalogue/low-stock-params', pure; may reuse parseLenient / toListHref):
//   parseLowStockParams(params: Record<string, string | string[] | undefined>): LowStockQuery
//     Keys show ('out' | 'low') and page (1..401), each checked on its own; an invalid value drops only that key;
//     never throws; first value of a repeated key; other keys (stock, q, status, from) ignored.
//   toLowStockHref(state: LowStockQuery, patch?: Partial<LowStockQuery>): string
//     '/admin/inventory/low-stock' + query in order show, page; page 1 omitted; a non-page patch resets page.
import { describe, expect, it } from 'vitest';
import { parseLowStockParams, toLowStockHref } from '@/lib/catalogue/low-stock-params';
import { LowStockQuery } from '@/lib/validation/admin-stock';

const BASE = '/admin/inventory/low-stock';

describe('AC-12 parseLowStockParams — each key alone', () => {
  it.each([
    [{}, {}],
    [{ show: 'out' }, { show: 'out' }],
    [{ show: 'low' }, { show: 'low' }],
    [{ page: '2' }, { page: 2 }],
    [{ page: '401' }, { page: 401 }],
    [{ show: 'low', page: '3' }, { show: 'low', page: 3 }],
  ])('AC-12 %j → %j', (params, expected) => {
    expect(parseLowStockParams(params)).toEqual(expected);
  });

  it.each([
    ['show out_of_stock (the DB name is not a URL value)', { show: 'out_of_stock' }, 'show'],
    ['show all', { show: 'all' }, 'show'],
    ['show empty', { show: '' }, 'show'],
    ['page 0', { page: '0' }, 'page'],
    ['page 402', { page: '402' }, 'page'],
    ['page abc', { page: 'abc' }, 'page'],
  ])('AC-12 %s drops only that key', (_label, bad, key) => {
    const params = { show: 'out', page: '2', ...bad };
    const expected: Record<string, unknown> = { show: 'out', page: 2 };
    delete expected[key];
    expect(() => parseLowStockParams(params)).not.toThrow();
    expect(parseLowStockParams(params)).toEqual(expected);
  });

  it('AC-12 other list keys are ignored; repeated key → first value', () => {
    expect(parseLowStockParams({ stock: 'low_stock', q: 'lamp', status: 'active', from: 'inventory' })).toEqual({});
    expect(parseLowStockParams({ show: ['low', 'out'] })).toEqual({ show: 'low' });
  });

  it('AC-12 the result always passes LowStockQuery', () => {
    for (const p of [{}, { show: 'x', page: 'y' }, { show: 'out', page: '9' }]) {
      expect(LowStockQuery.safeParse(parseLowStockParams(p)).success).toBe(true);
    }
  });
});

describe('AC-12 toLowStockHref', () => {
  it('AC-12 canonical order show, page; page 1 omitted', () => {
    expect(toLowStockHref({})).toBe(BASE);
    expect(toLowStockHref({ page: 2, show: 'out' })).toBe(`${BASE}?show=out&page=2`);
    expect(toLowStockHref({ show: 'low', page: 1 })).toBe(`${BASE}?show=low`);
  });

  it('AC-12 page patch keeps show; a show change resets page; undefined clears show', () => {
    expect(toLowStockHref({ show: 'low', page: 2 }, { page: 3 })).toBe(`${BASE}?show=low&page=3`);
    expect(toLowStockHref({ show: 'low', page: 2 }, { show: 'out' })).toBe(`${BASE}?show=out`);
    expect(toLowStockHref({ show: 'low', page: 2 }, { show: undefined })).toBe(BASE);
  });
});
