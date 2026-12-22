// 03b step 9 — stock adjust, history, low-stock and bulk price input schemas (spec Part A §5.2 as amended by C21/C22,
// AC-2, AC-5, AC-6, AC-10, AC-12, AC-17, AC-18, AC-19, AC-22, FR-7, FR-8, D1, D4, D5; plan P1, P2, step 9;
// Part C rows AC-2, AC-5, AC-6, AC-18, AC-19, AC-22, FR-7, FR-8).
// Contract ('@/lib/validation/admin-stock', pure, zod v4; reuses IdempotencyKey (staff-roles) and Rupees /
// rupeesToPaise (03a)):
//   ADJUST_REASONS = { damaged: ['down'], expired: ['down'], lost: ['down'], returned_to_supplier: ['down'],
//                      found: ['up'], count_correction: ['up', 'down'], other: ['up', 'down'] } as const
//   AdjustInput (strict): variantId uuid · direction 'up'|'down' · quantity int 1..100 000 (coerced; the action
//     passes NaN for a blank field, C22) · reasonCode one of the 7 codes · note trimmed, '' → null, else 3..200 ·
//     expectedOnHand int ≥ 0 (coerced; blank → NaN by the action, never 0) · idempotencyKey 1..255 chars (any
//     shape, P1/C21). Refinements: direction allowed for the code (path reasonCode); 'other' needs a note (path note).
//   MOVEMENT_TYPES = ['receive', 'adjust', 'reserve', 'release']
//   StockHistoryQuery { type?, from_date? (ISO date), to_date?, page? 1..4001 } · LowStockQuery { show? out|low, page? 1..401 }
//   BulkPriceRule (strict) { mode percent|amount|set, direction? up|down, value: string, applyToMrp: boolean (no
//     coercion, P2) } + superRefine: percent /^\d{1,3}(\.\d)?$/ 0.1..100 up, 0.1..90 down; amount Rupees, whole,
//     1..1,00,000; set Rupees, whole, 1..10,00,000; direction required for percent/amount (path direction); set +
//     applyToMrp true → path applyToMrp; a bad value → path value.
//   toDbRule(rule): { p_mode, p_value } — percent → signed basis points by STRING arithmetic ("12.5" → 1250),
//     amount → signed paise, set → paise (never a float: Number(x) * 100 is wrong for "0.7", "1.1", …).
//   BulkPriceFilter { q? trimmed 2..100, category? uuid, status? active|inactive }
//   BulkPriceApplyInput (strict) { rule: BulkPriceRule, rows: 1..500 × { variantId uuid, expectedPricePaise int > 0,
//     expectedMrpPaise int > 0 }, idempotencyKey }
//   parseApplyRows(values: string[]): rows[] | null — each value must match
//     /^([0-9a-f-]{36}):(\d{1,12}):(\d{1,12})$/i → { variantId, expectedPricePaise, expectedMrpPaise }; any value
//     that does not → null (the action reports field `row`).
import { describe, expect, it } from 'vitest';
import {
  ADJUST_REASONS,
  AdjustInput,
  BulkPriceApplyInput,
  BulkPriceFilter,
  BulkPriceRule,
  LowStockQuery,
  MOVEMENT_TYPES,
  StockHistoryQuery,
  parseApplyRows,
  toDbRule,
} from '@/lib/validation/admin-stock';

const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const VARIANT_2 = 'a2500000-0000-4000-8000-000000000022';
const KEY = '0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70';

const ADJUST = {
  variantId: VARIANT,
  direction: 'down',
  quantity: '5',
  reasonCode: 'expired',
  note: '',
  expectedOnHand: '12',
  idempotencyKey: KEY,
};

/** First path segment of every issue (the form field the action reports). */
function paths(schema: { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[] }[] } } }, v: unknown): string[] {
  const r = schema.safeParse(v);
  if (r.success) return [];
  return [...new Set((r.error?.issues ?? []).map((i) => String(i.path[0] ?? '')))];
}

// ============================================================================================ adjust

describe('AC-2 / FR-8 ADJUST_REASONS is the literal spec map', () => {
  it('FR-8 seven codes with fixed directions (D1)', () => {
    expect(ADJUST_REASONS).toEqual({
      damaged: ['down'],
      expired: ['down'],
      lost: ['down'],
      returned_to_supplier: ['down'],
      found: ['up'],
      count_correction: ['up', 'down'],
      other: ['up', 'down'],
    });
    expect(Object.keys(ADJUST_REASONS).sort()).toEqual(
      ['count_correction', 'damaged', 'expired', 'found', 'lost', 'other', 'returned_to_supplier'],
    );
  });
});

describe('AC-2 AdjustInput: direction × reason code (14 pairs)', () => {
  const ALLOWED: Record<string, string[]> = {
    damaged: ['down'],
    expired: ['down'],
    lost: ['down'],
    returned_to_supplier: ['down'],
    found: ['up'],
    count_correction: ['up', 'down'],
    other: ['up', 'down'],
  };
  const pairs = Object.keys(ALLOWED).flatMap((code) => (['up', 'down'] as const).map((dir) => [code, dir] as const));

  it('AC-2 there are 14 pairs, 9 allowed and 5 refused', () => {
    expect(pairs).toHaveLength(14);
    expect(pairs.filter(([c, d]) => ALLOWED[c]?.includes(d))).toHaveLength(9);
  });

  it.each(pairs)('AC-2 %s + %s', (code, dir) => {
    const input = { ...ADJUST, reasonCode: code, direction: dir, note: code === 'other' ? 'Shelf recount' : '' };
    const res = AdjustInput.safeParse(input);
    if (ALLOWED[code]?.includes(dir)) {
      expect(res.success, `${code} ${dir} allowed`).toBe(true);
    } else {
      expect(res.success, `${code} ${dir} refused`).toBe(false);
      expect(paths(AdjustInput, input)).toEqual(['reasonCode']);
    }
  });

  it.each([['stolen'], [''], ['DAMAGED'], ['returned']])('AC-2 unknown reason code %j → path reasonCode', (code) => {
    expect(paths(AdjustInput, { ...ADJUST, reasonCode: code })).toContain('reasonCode');
  });
});

describe('AC-2 / D1 / NFR-S3 AdjustInput note', () => {
  it('AC-2 "" and whitespace → null (optional for every reason but other)', () => {
    expect(AdjustInput.parse({ ...ADJUST, note: '' }).note).toBeNull();
    expect(AdjustInput.parse({ ...ADJUST, note: '    ' }).note).toBeNull();
  });

  it('AC-2 trimmed; 3 and 200 characters after trimming are kept', () => {
    expect(AdjustInput.parse({ ...ADJUST, note: '  Rain damage  ' }).note).toBe('Rain damage');
    expect(AdjustInput.parse({ ...ADJUST, note: 'abc' }).note).toBe('abc');
    expect(AdjustInput.parse({ ...ADJUST, note: 'x'.repeat(200) }).note).toBe('x'.repeat(200));
    expect(AdjustInput.parse({ ...ADJUST, note: `  ${'x'.repeat(200)}  ` }).note).toBe('x'.repeat(200));
  });

  it.each([['  ab  '], ['a'], ['x'.repeat(201)]])('AC-2 note %j → path note', (note) => {
    expect(paths(AdjustInput, { ...ADJUST, note })).toEqual(['note']);
  });

  it.each([['up'], ['down']])('D1 other (%s) needs a note → path note; with a note it passes', (direction) => {
    expect(paths(AdjustInput, { ...ADJUST, reasonCode: 'other', direction, note: '' })).toEqual(['note']);
    expect(paths(AdjustInput, { ...ADJUST, reasonCode: 'other', direction, note: '   ' })).toEqual(['note']);
    expect(AdjustInput.safeParse({ ...ADJUST, reasonCode: 'other', direction, note: 'Box miscount' }).success).toBe(true);
  });
});

describe('AC-6 AdjustInput quantity, variant, key, strict', () => {
  it.each([['0'], ['-1'], ['1.5'], ['100001'], ['abc'], [Number.NaN], ['']])('AC-6 quantity %j → path quantity', (quantity) => {
    expect(paths(AdjustInput, { ...ADJUST, quantity })).toContain('quantity');
  });

  it('C22 a blank quantity (NaN from the action) is refused, never read as 0 or 1', () => {
    expect(AdjustInput.safeParse({ ...ADJUST, quantity: Number.NaN }).success).toBe(false);
  });

  it('AC-6 quantity 1 and 100 000 accepted, coerced to numbers', () => {
    expect(AdjustInput.parse({ ...ADJUST, quantity: '1' }).quantity).toBe(1);
    expect(AdjustInput.parse({ ...ADJUST, quantity: '100000' }).quantity).toBe(100_000);
    expect(AdjustInput.parse({ ...ADJUST, quantity: 7 }).quantity).toBe(7);
  });

  it.each([['not-a-uuid'], [''], ['a2500000-0000-4000-8000-00000000002']])('AC-6 variantId %j → path variantId', (variantId) => {
    expect(paths(AdjustInput, { ...ADJUST, variantId })).toContain('variantId');
  });

  it.each([['up-ish'], [''], ['UP']])('AC-1 direction %j → path direction', (direction) => {
    expect(paths(AdjustInput, { ...ADJUST, direction })).toContain('direction');
  });

  it('AC-6 / C21 key missing, empty or over 255 characters → path idempotencyKey', () => {
    const { idempotencyKey: _k, ...noKey } = ADJUST;
    void _k;
    expect(paths(AdjustInput, noKey)).toContain('idempotencyKey');
    expect(paths(AdjustInput, { ...ADJUST, idempotencyKey: '' })).toContain('idempotencyKey');
    expect(paths(AdjustInput, { ...ADJUST, idempotencyKey: 'k'.repeat(256) })).toContain('idempotencyKey');
  });

  it('P1 / C21 any 1–255-character key passes (UUID shape is never required)', () => {
    for (const idempotencyKey of ['k', 'retry-key-1', 'k'.repeat(255), KEY]) {
      expect(AdjustInput.safeParse({ ...ADJUST, idempotencyKey }).success, idempotencyKey).toBe(true);
    }
  });

  it('AC-6 strict: an extra key (e.g. delta) is refused', () => {
    expect(AdjustInput.safeParse({ ...ADJUST, delta: -5 }).success).toBe(false);
  });

  it('AC-1 a valid form parses to typed values', () => {
    expect(AdjustInput.parse(ADJUST)).toEqual({
      variantId: VARIANT,
      direction: 'down',
      quantity: 5,
      reasonCode: 'expired',
      note: null,
      expectedOnHand: 12,
      idempotencyKey: KEY,
    });
  });
});

describe('AC-5 / C22 AdjustInput expectedOnHand', () => {
  it('AC-5 0 and large values accepted as integers', () => {
    expect(AdjustInput.parse({ ...ADJUST, expectedOnHand: '0' }).expectedOnHand).toBe(0);
    expect(AdjustInput.parse({ ...ADJUST, expectedOnHand: '250000' }).expectedOnHand).toBe(250_000);
  });

  it.each([['-1'], ['1.5'], ['abc'], [Number.NaN]])('AC-5 %j → path expectedOnHand', (expectedOnHand) => {
    expect(paths(AdjustInput, { ...ADJUST, expectedOnHand })).toContain('expectedOnHand');
  });

  it('C22 a blank figure (NaN from the action) is refused, never 0', () => {
    expect(AdjustInput.safeParse({ ...ADJUST, expectedOnHand: Number.NaN }).success).toBe(false);
  });

  it('AC-5 required: missing → path expectedOnHand', () => {
    const { expectedOnHand: _e, ...rest } = ADJUST;
    void _e;
    expect(paths(AdjustInput, rest)).toContain('expectedOnHand');
  });
});

// ============================================================================================ queries

describe('AC-10 / AC-12 query schemas', () => {
  it('AC-10 MOVEMENT_TYPES', () => {
    expect([...MOVEMENT_TYPES]).toEqual(['receive', 'adjust', 'reserve', 'release']);
  });

  it('AC-10 StockHistoryQuery accepts each field and bounds page 1..4001', () => {
    expect(StockHistoryQuery.parse({ type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22', page: '3' })).toEqual({
      type: 'adjust',
      from_date: '2026-12-01',
      to_date: '2026-12-22',
      page: 3,
    });
    expect(StockHistoryQuery.parse({})).toEqual({});
    for (const bad of [{ type: 'commit' }, { from_date: '2026-02-30' }, { to_date: '22-12-2026' }, { page: '0' }, { page: '4002' }]) {
      expect(StockHistoryQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(StockHistoryQuery.parse({ page: '4001' }).page).toBe(4001);
  });

  it('AC-12 LowStockQuery: show out|low, page 1..401', () => {
    expect(LowStockQuery.parse({ show: 'out', page: '2' })).toEqual({ show: 'out', page: 2 });
    expect(LowStockQuery.parse({ show: 'low' })).toEqual({ show: 'low' });
    for (const bad of [{ show: 'out_of_stock' }, { show: 'all' }, { page: '402' }, { page: '0' }]) {
      expect(LowStockQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

// ============================================================================================ bulk rule

const rule = (over: Record<string, unknown>) => ({ mode: 'percent', direction: 'up', value: '10', applyToMrp: false, ...over });

describe('AC-18 / D5 BulkPriceRule: percent', () => {
  it.each([
    ['12.5', 'up'],
    ['0.1', 'up'],
    ['100', 'up'],
    ['100.0', 'up'],
    ['90', 'down'],
    ['0.1', 'down'],
    ['15', 'down'],
    ['7', 'up'],
  ])('AC-18 %s %s accepted', (value, direction) => {
    expect(BulkPriceRule.safeParse(rule({ value, direction })).success).toBe(true);
  });

  it.each([
    ['100.1', 'up'],
    ['101', 'up'],
    ['90.1', 'down'],
    ['91', 'down'],
    ['1.25', 'up'],
    ['1e2', 'up'],
    ['0', 'up'],
    ['0.0', 'down'],
    ['', 'up'],
    ['-5', 'up'],
    ['abc', 'up'],
    ['1000', 'up'],
    ['.5', 'up'],
  ])('AC-18 %j %s → path value', (value, direction) => {
    expect(paths(BulkPriceRule, rule({ value, direction }))).toEqual(['value']);
  });
});

describe('AC-18 / D5 BulkPriceRule: amount and set', () => {
  it.each([['1'], ['1,500'], ['1,00,000'], ['100000'], ['49']])('AC-18 amount %j accepted', (value) => {
    expect(BulkPriceRule.safeParse(rule({ mode: 'amount', value, direction: 'down' })).success).toBe(true);
  });

  it.each([['0'], ['1,00,001'], ['100001'], ['49.50'], ['10.5'], [''], ['-10'], ['ten']])('AC-18 amount %j → path value', (value) => {
    expect(paths(BulkPriceRule, rule({ mode: 'amount', value, direction: 'up' }))).toEqual(['value']);
  });

  it.each([['1'], ['99'], ['10,00,000'], ['1000000']])('AC-18 set %j accepted without a direction', (value) => {
    expect(BulkPriceRule.safeParse({ mode: 'set', value, applyToMrp: false }).success).toBe(true);
  });

  it.each([['0'], ['10,00,001'], ['1000001'], ['99.50'], ['']])('AC-18 set %j → path value', (value) => {
    expect(paths(BulkPriceRule, { mode: 'set', value, applyToMrp: false })).toEqual(['value']);
  });

  it.each([['percent'], ['amount']])('AC-18 %s without a direction → path direction', (mode) => {
    expect(paths(BulkPriceRule, { mode, value: '10', applyToMrp: false })).toContain('direction');
  });

  it.each([['discount'], [''], ['PERCENT']])('AC-18 mode %j → path mode', (mode) => {
    expect(paths(BulkPriceRule, rule({ mode }))).toContain('mode');
  });

  it('BulkPriceRule is strict', () => {
    expect(BulkPriceRule.safeParse(rule({ extra: 1 })).success).toBe(false);
  });
});

describe('AC-19 / D4 / P2 BulkPriceRule applyToMrp', () => {
  it('AC-19 percent and amount may tick MRP', () => {
    expect(BulkPriceRule.safeParse(rule({ applyToMrp: true })).success).toBe(true);
    expect(BulkPriceRule.safeParse(rule({ mode: 'amount', value: '10', applyToMrp: true })).success).toBe(true);
  });

  it('D4 set + MRP tick → path applyToMrp', () => {
    expect(paths(BulkPriceRule, { mode: 'set', value: '99', applyToMrp: true })).toEqual(['applyToMrp']);
  });

  it.each([['false'], ['true'], ['1'], [1], [null], [undefined]])('P2 applyToMrp %j (not a boolean) is refused: no coercion', (applyToMrp) => {
    expect(BulkPriceRule.safeParse(rule({ applyToMrp })).success).toBe(false);
  });
});

describe('AC-18 / FR-7 toDbRule: string arithmetic only', () => {
  it.each([
    ['12.5', 'up', 1250],
    ['12.5', 'down', -1250],
    ['0.1', 'up', 10],
    ['100', 'up', 10000],
    ['100.0', 'up', 10000],
    ['90', 'down', -9000],
    ['10', 'up', 1000],
    ['15', 'down', -1500],
    // Negative control: Number(x) * 100 gets some of these wrong (1.1 → 110.00000000000001, 2.3 → 229.99999999999997,
    // 4.1 → 409.99999999999994); the loop below covers every one-decimal value from 0.1 to 100.0.
    ['0.7', 'up', 70],
    ['1.1', 'up', 110],
    ['0.3', 'down', -30],
    ['2.3', 'up', 230],
    ['57.7', 'down', -5770],
    ['4.1', 'up', 410],
  ])('FR-7 percent %s %s → %i basis points', (value, direction, bp) => {
    const out = toDbRule({ mode: 'percent', direction: direction as 'up' | 'down', value, applyToMrp: false });
    expect(out).toEqual({ p_mode: 'percent', p_value: bp });
    expect(Number.isSafeInteger(out.p_value)).toBe(true);
  });

  it.each([
    ['1,500', 'up', 150000],
    ['1,500', 'down', -150000],
    ['10', 'up', 1000],
    ['1,00,000', 'down', -10000000],
    ['1', 'up', 100],
  ])('FR-7 amount %s %s → %i paise', (value, direction, paise) => {
    expect(toDbRule({ mode: 'amount', direction: direction as 'up' | 'down', value, applyToMrp: true })).toEqual({ p_mode: 'amount', p_value: paise });
  });

  it.each([
    ['99', 9900],
    ['10,00,000', 100000000],
    ['1', 100],
  ])('FR-7 set %s → %i paise (unsigned)', (value, paise) => {
    expect(toDbRule({ mode: 'set', value, applyToMrp: false })).toEqual({ p_mode: 'set', p_value: paise });
  });

  it('FR-7 every one-decimal percent 0.1..100.0 maps exactly to value × 100 basis points', () => {
    for (let tenths = 1; tenths <= 1000; tenths += 1) {
      const value = tenths % 10 === 0 ? String(tenths / 10) : `${Math.floor(tenths / 10)}.${tenths % 10}`;
      expect(toDbRule({ mode: 'percent', direction: 'up', value, applyToMrp: false }).p_value, value).toBe(tenths * 10);
    }
  });
});

// ============================================================================================ filter / apply

describe('AC-17 BulkPriceFilter', () => {
  it('AC-17 each key, q trimmed', () => {
    expect(BulkPriceFilter.parse({ q: '  lamp ', category: VARIANT, status: 'inactive' })).toEqual({ q: 'lamp', category: VARIANT, status: 'inactive' });
    expect(BulkPriceFilter.parse({})).toEqual({});
  });

  it.each([[{ q: 'a' }], [{ q: 'x'.repeat(101) }], [{ category: 'kitchen' }], [{ status: 'all' }]])('AC-17 %j refused', (bad) => {
    expect(BulkPriceFilter.safeParse(bad).success).toBe(false);
  });
});

describe('AC-22 BulkPriceApplyInput', () => {
  const row = (variantId = VARIANT, expectedPricePaise = 4950, expectedMrpPaise = 5500) => ({ variantId, expectedPricePaise, expectedMrpPaise });
  const input = (over: Record<string, unknown> = {}) => ({ rule: rule({}), rows: [row()], idempotencyKey: KEY, ...over });

  it('AC-22 one row, and 500 rows, accepted', () => {
    expect(BulkPriceApplyInput.safeParse(input()).success).toBe(true);
    expect(BulkPriceApplyInput.safeParse(input({ rows: Array.from({ length: 500 }, () => row()) })).success).toBe(true);
  });

  it('AC-22 0 rows and 501 rows refused (path rows)', () => {
    expect(paths(BulkPriceApplyInput, input({ rows: [] }))).toEqual(['rows']);
    expect(paths(BulkPriceApplyInput, input({ rows: Array.from({ length: 501 }, () => row()) }))).toEqual(['rows']);
  });

  it.each([
    [row('not-a-uuid')],
    [row(VARIANT, 0)],
    [row(VARIANT, -100)],
    [row(VARIANT, 49.5)],
    [row(VARIANT, 4950, 0)],
  ])('AC-22 bad row %j refused', (bad) => {
    expect(paths(BulkPriceApplyInput, input({ rows: [bad] }))).toEqual(['rows']);
  });

  it('AC-22 the rule is checked (set + MRP tick refused) and the key is required', () => {
    expect(BulkPriceApplyInput.safeParse(input({ rule: { mode: 'set', value: '99', applyToMrp: true } })).success).toBe(false);
    expect(paths(BulkPriceApplyInput, input({ idempotencyKey: '' }))).toEqual(['idempotencyKey']);
    expect(BulkPriceApplyInput.safeParse(input({ extra: true })).success).toBe(false);
  });
});

describe('AC-22 / FR-4 parseApplyRows', () => {
  it('AC-22 "<uuid>:<price>:<mrp>" values → rows in order', () => {
    expect(parseApplyRows([`${VARIANT}:4950:5500`, `${VARIANT_2}:100:200`])).toEqual([
      { variantId: VARIANT, expectedPricePaise: 4950, expectedMrpPaise: 5500 },
      { variantId: VARIANT_2, expectedPricePaise: 100, expectedMrpPaise: 200 },
    ]);
  });

  it('AC-22 12-digit amounts are numbers', () => {
    expect(parseApplyRows([`${VARIANT}:999999999999:999999999999`])).toEqual([
      { variantId: VARIANT, expectedPricePaise: 999_999_999_999, expectedMrpPaise: 999_999_999_999 },
    ]);
  });

  it.each([
    [`${VARIANT}:4950`],
    [`${VARIANT}:4950:5500:1`],
    [`${VARIANT}:49.50:5500`],
    [`${VARIANT}:-1:5500`],
    [`${VARIANT}:1234567890123:5500`],
    [`${VARIANT}: 4950:5500`],
    [`${VARIANT}:4950:5500 `],
    [`not-a-uuid:4950:5500`],
    [`${VARIANT}::5500`],
    [''],
  ])('AC-22 %j → null (one bad value spoils the batch)', (bad) => {
    expect(parseApplyRows([bad])).toBeNull();
    expect(parseApplyRows([`${VARIANT}:4950:5500`, bad])).toBeNull();
  });

  it('AC-22 parsed rows pass BulkPriceApplyInput', () => {
    const rows = parseApplyRows([`${VARIANT}:4950:5500`]);
    expect(BulkPriceApplyInput.safeParse({ rule: rule({}), rows, idempotencyKey: KEY }).success).toBe(true);
  });
});
