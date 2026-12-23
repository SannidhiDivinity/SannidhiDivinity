// 03b step 9 — stock history URL state (spec Part A AC-10, §5.2 StockHistoryQuery "lenient URL parse"; C8, C9;
// Part B §1, §5; Part C AC-10 row and §5 negative control "single-schema parse goes red").
// Contract ('@/lib/catalogue/stock-history-params', pure; may reuse parseLenient / toListHref):
//   parseStockHistoryParams(params: Record<string, string | string[] | undefined>): StockHistoryQuery
//     Each key (type, from_date, to_date, page) is checked ON ITS OWN with its StockHistoryQuery field schema; an
//     invalid value drops that key only, never throws. A repeated key uses its first value. When both dates are
//     valid and from_date > to_date, BOTH are dropped (C9: the browser already flags it; the server stays silent).
//     `from` is the back-link origin (inventory | low-stock | product) and is never read as a date. Unknown keys
//     are ignored. The result always passes StockHistoryQuery.
//   toStockHistoryHref(variantId: string, state: StockHistoryQuery, patch?: Partial<StockHistoryQuery>): string
//     '/admin/inventory/variants/<variantId>/history' plus a query in canonical order type, from_date, to_date, page;
//     omits absent keys and page 1; patch merged over state (undefined removes a key); a non-page change resets page.
import { describe, expect, it } from 'vitest';
import { parseStockHistoryParams, toStockHistoryHref } from '@/lib/catalogue/stock-history-params';
import { StockHistoryQuery } from '@/lib/validation/admin-stock';

const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const BASE = `/admin/inventory/variants/${VARIANT}/history`;

describe('AC-10 parseStockHistoryParams — each key alone', () => {
  it('AC-10 no params → {}', () => {
    expect(parseStockHistoryParams({})).toEqual({});
  });

  it.each([
    [{ type: 'receive' }, { type: 'receive' }],
    [{ type: 'adjust' }, { type: 'adjust' }],
    [{ type: 'reserve' }, { type: 'reserve' }],
    [{ type: 'release' }, { type: 'release' }],
    [{ from_date: '2026-12-01' }, { from_date: '2026-12-01' }],
    [{ to_date: '2026-12-22' }, { to_date: '2026-12-22' }],
    [{ page: '2' }, { page: 2 }],
    [{ page: '4001' }, { page: 4001 }],
    [
      { type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22', page: '3' },
      { type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22', page: 3 },
    ],
    [{ from_date: '2026-12-22', to_date: '2026-12-22' }, { from_date: '2026-12-22', to_date: '2026-12-22' }],
  ])('AC-10 %j → %j', (params, expected) => {
    expect(parseStockHistoryParams(params)).toEqual(expected);
  });
});

describe('AC-10 / C9 invalid keys dropped, others kept (negative control: a single-schema parse drops all)', () => {
  const good = { type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22', page: '2' };
  const goodOut = { type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22', page: 2 };

  it.each([
    ['unknown type', { type: 'commit' }, 'type'],
    ['upper-case type', { type: 'ADJUST' }, 'type'],
    ['empty type', { type: '' }, 'type'],
    ['page 0', { page: '0' }, 'page'],
    ['page 4002', { page: '4002' }, 'page'],
    ['page abc', { page: 'abc' }, 'page'],
    ['page 1.5', { page: '1.5' }, 'page'],
  ])('AC-10 %s drops only that key', (_label, bad, key) => {
    const params = { ...good, ...bad };
    const expected: Record<string, unknown> = { ...goodOut };
    delete expected[key];
    expect(() => parseStockHistoryParams(params)).not.toThrow();
    expect(parseStockHistoryParams(params)).toEqual(expected);
  });

  it.each([['2026-02-30'], ['2026-12-1'], ['22-12-2026'], ['yesterday'], ['2026-12-22T00:00:00Z'], ['']])(
    'AC-10 a bad from_date %j is dropped; to_date and the rest kept',
    (from_date) => {
      expect(parseStockHistoryParams({ ...good, from_date })).toEqual({ type: 'adjust', to_date: '2026-12-22', page: 2 });
    },
  );

  it.each([['2026-13-01'], ['not-a-date']])('AC-10 a bad to_date %j is dropped; from_date kept', (to_date) => {
    expect(parseStockHistoryParams({ ...good, to_date })).toEqual({ type: 'adjust', from_date: '2026-12-01', page: 2 });
  });

  it('C9 from_date after to_date drops BOTH dates, keeps the rest', () => {
    expect(parseStockHistoryParams({ ...good, from_date: '2026-12-23', to_date: '2026-12-22' })).toEqual({ type: 'adjust', page: 2 });
    expect(parseStockHistoryParams({ from_date: '2027-01-01', to_date: '2026-12-31' })).toEqual({});
  });

  it('C9 an inverted range across months/years compares as dates (not only as text)', () => {
    expect(parseStockHistoryParams({ from_date: '2026-11-30', to_date: '2026-12-01' })).toEqual({ from_date: '2026-11-30', to_date: '2026-12-01' });
    expect(parseStockHistoryParams({ from_date: '2026-12-31', to_date: '2027-01-01' })).toEqual({ from_date: '2026-12-31', to_date: '2027-01-01' });
  });

  it('C8 `from` (back-link origin) is never read as a date; unknown keys ignored', () => {
    expect(parseStockHistoryParams({ from: '2026-12-01' })).toEqual({});
    expect(parseStockHistoryParams({ from: 'low-stock', to: '2026-12-22', show: 'out', q: 'lamp' })).toEqual({});
  });

  it('AC-10 a repeated key uses its first value', () => {
    expect(parseStockHistoryParams({ type: ['release', 'adjust'] })).toEqual({ type: 'release' });
  });

  it('AC-10 never throws and always passes StockHistoryQuery', () => {
    for (const p of [{}, good, { type: 'x', from_date: 'y', to_date: 'z', page: '-1' }, { page: ['2', '3'] }, { type: undefined }]) {
      expect(() => parseStockHistoryParams(p)).not.toThrow();
      expect(StockHistoryQuery.safeParse(parseStockHistoryParams(p)).success).toBe(true);
    }
  });
});

describe('AC-10 toStockHistoryHref — canonical URL, paging keeps filters', () => {
  it('AC-10 empty → the bare history path', () => {
    expect(toStockHistoryHref(VARIANT, {})).toBe(BASE);
  });

  it('AC-10 order type, from_date, to_date, page; page 1 omitted', () => {
    expect(toStockHistoryHref(VARIANT, { page: 2, to_date: '2026-12-22', from_date: '2026-12-01', type: 'adjust' })).toBe(
      `${BASE}?type=adjust&from_date=2026-12-01&to_date=2026-12-22&page=2`,
    );
    expect(toStockHistoryHref(VARIANT, { type: 'receive', page: 1 })).toBe(`${BASE}?type=receive`);
  });

  it('AC-10 a page patch keeps the filters; a filter patch resets page; undefined removes a key', () => {
    const state = { type: 'adjust' as const, from_date: '2026-12-01', page: 2 };
    expect(toStockHistoryHref(VARIANT, state, { page: 3 })).toBe(`${BASE}?type=adjust&from_date=2026-12-01&page=3`);
    expect(toStockHistoryHref(VARIANT, state, { type: 'release' })).toBe(`${BASE}?type=release&from_date=2026-12-01`);
    expect(toStockHistoryHref(VARIANT, state, { from_date: undefined })).toBe(`${BASE}?type=adjust`);
  });

  it('AC-10 a href round-trips through the parser', () => {
    const state = { type: 'reserve' as const, from_date: '2026-12-01', to_date: '2026-12-22', page: 4 };
    const url = new URL(toStockHistoryHref(VARIANT, state), 'http://x');
    expect(url.pathname).toBe(BASE);
    expect(parseStockHistoryParams(Object.fromEntries(url.searchParams))).toEqual(state);
  });
});
