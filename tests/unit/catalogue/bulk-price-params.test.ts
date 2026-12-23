// 03b step 9 — /admin/catalogue/prices URL state (spec Part A FR-4, AC-17, AC-18, AC-19; C7, G6; plan P2, P4;
// Part B §8.1–§8.2; Part C AC-17 / FR-4 rows).
// Contract ('@/lib/catalogue/bulk-price-params', pure, never throws):
//   parseBulkPriceParams(params: Record<string, string | string[] | undefined>): {
//     filter: BulkPriceFilter;              // q, category, status — each key alone; an invalid key is dropped silently
//     rule: BulkPriceRule | null;           // only when the rule is complete AND valid (FR-4); else null
//     raw: { mode?: string; direction?: string; value?: string; mrp?: string };   // first values as given (form refill)
//     ruleErrors: Partial<Record<'mode' | 'direction' | 'value' | 'applyToMrp', string>>;
//   }
//   ruleErrors is non-empty only when `mode` is present but the rule is invalid (so the no-JS page can show Part B
//   §8.2 copy); every message is a non-empty string. `mrp=1` → applyToMrp true; any other value or absent → false
//   (P2: never `z.coerce.boolean`). Filter `status` here is the VARIANT status (active | inactive); the products-list
//   link passes only q and category (G6), and products-list keys (stock, page, sort) are ignored.
//   toBulkPriceHref(filter: BulkPriceFilter, rule?: BulkPriceRule | null): string
//     '/admin/catalogue/prices' + query in order q, category, status, mode, direction, value, mrp; `mrp=1` only when
//     applyToMrp is true; no rule → filter keys only. A href parses back to the same filter and rule.
import { describe, expect, it } from 'vitest';
import { parseBulkPriceParams, toBulkPriceHref } from '@/lib/catalogue/bulk-price-params';
import { BulkPriceFilter, BulkPriceRule } from '@/lib/validation/admin-stock';

const CAT = 'c1000000-0000-4000-8000-000000000001';
const BASE = '/admin/catalogue/prices';
const RULE = { mode: 'percent', direction: 'up', value: '10' };

describe('FR-4 / AC-17 filter: each key alone, invalid dropped', () => {
  it('AC-17 no params → empty filter, no rule, no errors', () => {
    const out = parseBulkPriceParams({});
    expect(out.filter).toEqual({});
    expect(out.rule).toBeNull();
    expect(out.ruleErrors).toEqual({});
  });

  it('AC-17 q (trimmed), category and variant status', () => {
    expect(parseBulkPriceParams({ q: ' lamp ', category: CAT, status: 'inactive' }).filter).toEqual({ q: 'lamp', category: CAT, status: 'inactive' });
    expect(parseBulkPriceParams({ status: 'active' }).filter).toEqual({ status: 'active' });
  });

  it.each([
    ['q 1 char', { q: 'a' }, 'q'],
    ['q 101 chars', { q: 'x'.repeat(101) }, 'q'],
    ['category not a uuid', { category: 'kitchen' }, 'category'],
    ['status all', { status: 'all' }, 'status'],
  ])('FR-4 %s drops only that key, silently', (_label, bad, key) => {
    const out = parseBulkPriceParams({ q: 'lamp', category: CAT, status: 'active', ...bad });
    const expected: Record<string, unknown> = { q: 'lamp', category: CAT, status: 'active' };
    delete expected[key];
    expect(out.filter).toEqual(expected);
    expect(out.ruleErrors).toEqual({});
  });

  it('G6 products-list keys are not read (stock, page, sort); the result filter passes BulkPriceFilter', () => {
    const out = parseBulkPriceParams({ stock: 'low_stock', page: '3', sort: 'name', from: 'x' });
    expect(out.filter).toEqual({});
    expect(BulkPriceFilter.safeParse(out.filter).success).toBe(true);
  });
});

describe('FR-4 / P4 rule: only a complete, valid rule previews', () => {
  it('AC-18 percent up 10 → rule; applyToMrp false without mrp', () => {
    const out = parseBulkPriceParams({ ...RULE });
    expect(out.rule).toEqual({ mode: 'percent', direction: 'up', value: '10', applyToMrp: false });
    expect(out.ruleErrors).toEqual({});
    expect(BulkPriceRule.safeParse(out.rule).success).toBe(true);
  });

  it.each([
    ['1', true],
    ['true', false],
    ['false', false],
    ['0', false],
    ['', false],
    ['yes', false],
  ])('P2 mrp=%j → applyToMrp %s', (mrp, expected) => {
    expect(parseBulkPriceParams({ ...RULE, mrp }).rule?.applyToMrp).toBe(expected);
  });

  it('AC-18 amount and set rules', () => {
    expect(parseBulkPriceParams({ mode: 'amount', direction: 'down', value: '1,500', mrp: '1' }).rule).toEqual({
      mode: 'amount',
      direction: 'down',
      value: '1,500',
      applyToMrp: true,
    });
    const set = parseBulkPriceParams({ mode: 'set', value: '99' }).rule;
    expect(set).toMatchObject({ mode: 'set', value: '99', applyToMrp: false });
  });

  it('FR-4 no mode → no rule and no errors, even when other rule keys are present', () => {
    for (const p of [{ value: '10' }, { direction: 'up', value: '10', mrp: '1' }, { mrp: '1' }]) {
      const out = parseBulkPriceParams(p);
      expect(out.rule, JSON.stringify(p)).toBeNull();
      expect(out.ruleErrors, JSON.stringify(p)).toEqual({});
    }
  });

  it.each([
    ['value out of range', { ...RULE, value: '150' }, 'value'],
    ['two decimals', { ...RULE, value: '1.25' }, 'value'],
    ['blank value', { ...RULE, value: '' }, 'value'],
    ['missing value', { mode: 'percent', direction: 'up' }, 'value'],
    ['missing direction', { mode: 'percent', value: '10' }, 'direction'],
    ['bad direction', { ...RULE, direction: 'sideways' }, 'direction'],
    ['unknown mode', { ...RULE, mode: 'discount' }, 'mode'],
    ['set + mrp tick (D4)', { mode: 'set', value: '99', mrp: '1' }, 'applyToMrp'],
    ['amount not whole rupees', { mode: 'amount', direction: 'up', value: '49.50' }, 'value'],
  ])('P4 %s → rule null, ruleErrors.%s is copy', (_label, params, field) => {
    const out = parseBulkPriceParams(params);
    expect(out.rule).toBeNull();
    const msg = (out.ruleErrors as Record<string, unknown>)[field];
    expect(typeof msg).toBe('string');
    expect(String(msg).trim().length).toBeGreaterThan(0);
  });

  it('P4 raw keeps the submitted first values so the no-JS form can refill', () => {
    const out = parseBulkPriceParams({ mode: 'percent', direction: ['down', 'up'], value: '150', mrp: '1' });
    expect(out.raw.mode).toBe('percent');
    expect(out.raw.direction).toBe('down');
    expect(out.raw.value).toBe('150');
    expect(out.raw.mrp).toBe('1');
    expect(parseBulkPriceParams({}).raw.value ?? '').toBe('');
  });

  it('P4 never throws on junk', () => {
    for (const p of [{ mode: ['set'], value: [] as string[] }, { mode: undefined }, { q: ['', 'x'] }, { value: 'x'.repeat(5000), mode: 'set' }]) {
      expect(() => parseBulkPriceParams(p)).not.toThrow();
    }
  });
});

describe('FR-4 toBulkPriceHref', () => {
  it('FR-4 filter only, canonical order', () => {
    expect(toBulkPriceHref({})).toBe(BASE);
    expect(toBulkPriceHref({ status: 'active', category: CAT, q: 'brass lamp' })).toBe(`${BASE}?q=brass+lamp&category=${CAT}&status=active`);
    expect(toBulkPriceHref({ q: 'lamp' }, null)).toBe(`${BASE}?q=lamp`);
  });

  it('FR-4 with a rule: mode, direction, value, then mrp=1 only when ticked', () => {
    expect(toBulkPriceHref({ category: CAT }, { mode: 'percent', direction: 'up', value: '10', applyToMrp: true })).toBe(
      `${BASE}?category=${CAT}&mode=percent&direction=up&value=10&mrp=1`,
    );
    expect(toBulkPriceHref({}, { mode: 'set', value: '99', applyToMrp: false })).toBe(`${BASE}?mode=set&value=99`);
  });

  it('FR-4 a href round-trips through the parser', () => {
    const filter = { q: 'kumkum', category: CAT, status: 'inactive' as const };
    const rule = { mode: 'amount' as const, direction: 'down' as const, value: '1,500', applyToMrp: true };
    const url = new URL(toBulkPriceHref(filter, rule), 'http://x');
    expect(url.pathname).toBe(BASE);
    const out = parseBulkPriceParams(Object.fromEntries(url.searchParams));
    expect(out.filter).toEqual(filter);
    expect(out.rule).toEqual(rule);
  });
});
