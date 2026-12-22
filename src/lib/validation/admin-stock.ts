// Stock adjust, stock history, low-stock and bulk price input schemas (03b spec Part A §5.2 as amended by C21/C22;
// D1, D4, D5, FR-7, FR-8; plan P1, P2, step 9). Zod v4. Pure.
// ADJUST_REASONS is the one app list of adjust reason codes; the SQL CHECK stock_movements_adjust_reason and
// adjust_stock mirror it (FR-8, pinned by migration-03b-scope.test.ts).
import { z } from 'zod';
import { rupeesToPaise } from '@/lib/catalogue/rupees';
import { IdempotencyKey } from '@/lib/validation/staff-roles';

export const ADJUST_REASONS = {
  damaged: ['down'],
  expired: ['down'],
  lost: ['down'],
  returned_to_supplier: ['down'],
  found: ['up'],
  count_correction: ['up', 'down'],
  other: ['up', 'down'],
} as const; // mirrors stock_movements_adjust_reason (D1)
export type AdjustReason = keyof typeof ADJUST_REASONS;
export type AdjustDirection = 'up' | 'down';

const REASON_CODES = Object.keys(ADJUST_REASONS) as [AdjustReason, ...AdjustReason[]];

export const AdjustInput = z
  .object({
    variantId: z.uuid(),
    direction: z.enum(['up', 'down']),
    quantity: z.coerce.number().int().min(1).max(100_000), // the action maps a blank field to NaN first (C22)
    reasonCode: z.enum(REASON_CODES),
    note: z
      .string()
      .trim()
      .max(200)
      .transform((s) => (s === '' ? null : s))
      .pipe(z.string().min(3).nullable()),
    expectedOnHand: z.coerce.number().int().min(0), // blank → NaN first, never 0 (C22)
    idempotencyKey: IdempotencyKey,
  })
  .strict()
  .refine((v) => (ADJUST_REASONS[v.reasonCode] as readonly string[]).includes(v.direction), { path: ['reasonCode'] })
  .refine((v) => v.reasonCode !== 'other' || v.note !== null, { path: ['note'] }); // D1
export type AdjustInput = z.infer<typeof AdjustInput>;

export const MOVEMENT_TYPES = ['receive', 'adjust', 'reserve', 'release'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const StockHistoryQuery = z.object({
  type: z.enum(MOVEMENT_TYPES).optional(), // URL ?type= (one value) → p_types [type]
  from_date: z.iso.date().optional(), // Asia/Kolkata calendar days, both inclusive
  to_date: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(4001).optional(),
});
export type StockHistoryQuery = z.infer<typeof StockHistoryQuery>;

export const LowStockQuery = z.object({
  show: z.enum(['out', 'low']).optional(), // → p_status out_of_stock | low_stock
  page: z.coerce.number().int().min(1).max(401).optional(),
});
export type LowStockQuery = z.infer<typeof LowStockQuery>;

// ----- bulk price rule (D4, D5)

const PERCENT = /^(\d{1,3})(?:\.(\d))?$/;
const WHOLE_RUPEES = /^\d{1,7}$/;

/** "12.5" → 125 tenths of a percent; null when the text is not a 0–3 digit number with at most one decimal. */
function percentTenths(value: string): number | null {
  const m = PERCENT.exec(value);
  if (!m) return null;
  return Number.parseInt(m[1] ?? '0', 10) * 10 + Number.parseInt(m[2] ?? '0', 10);
}

/** "1,500" → 1500 whole rupees; null unless whole rupees (commas allowed). */
function wholeRupees(value: string): number | null {
  const s = value.replaceAll(',', '');
  return WHOLE_RUPEES.test(s) ? Number.parseInt(s, 10) : null;
}

export const BulkPriceRule = z
  .object({
    mode: z.enum(['percent', 'amount', 'set']),
    direction: z.enum(['up', 'down']).optional(), // required for percent / amount
    value: z.string(),
    applyToMrp: z.boolean(), // no coercion: 'false' would coerce to true (C22, P2)
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.mode !== 'set' && rule.direction === undefined) {
      ctx.addIssue({ code: 'custom', path: ['direction'] });
    }
    let valid: boolean;
    if (rule.mode === 'percent') {
      const tenths = percentTenths(rule.value);
      const max = rule.direction === 'down' ? 900 : 1000;
      valid = tenths !== null && tenths >= 1 && tenths <= max;
    } else {
      const rupees = wholeRupees(rule.value);
      const max = rule.mode === 'amount' ? 100_000 : 1_000_000;
      valid = rupees !== null && rupees >= 1 && rupees <= max;
    }
    if (!valid) ctx.addIssue({ code: 'custom', path: ['value'] });
    if (rule.mode === 'set' && rule.applyToMrp) {
      ctx.addIssue({ code: 'custom', path: ['applyToMrp'] }); // D4: set never changes MRP
    }
  });
export type BulkPriceRule = z.infer<typeof BulkPriceRule>;

export type DbPriceRule = { p_mode: 'percent' | 'amount' | 'set'; p_value: number };

/**
 * FR-7: a valid rule → the database arguments, by string arithmetic only (never Number(x) * 100):
 * percent → signed basis points ("12.5" → 1250), amount → signed paise, set → paise. Call with a parsed rule.
 */
export function toDbRule(rule: BulkPriceRule): DbPriceRule {
  const sign = rule.direction === 'down' ? -1 : 1;
  if (rule.mode === 'percent') {
    const tenths = percentTenths(rule.value);
    if (tenths === null) throw new RangeError('toDbRule: not a percentage');
    return { p_mode: 'percent', p_value: sign * tenths * 10 };
  }
  const paise = rupeesToPaise(rule.value);
  return rule.mode === 'amount' ? { p_mode: 'amount', p_value: sign * paise } : { p_mode: 'set', p_value: paise };
}

export const BulkPriceFilter = z.object({
  q: z.string().trim().min(2).max(100).optional(),
  category: z.uuid().optional(),
  status: z.enum(['active', 'inactive']).optional(), // variant is_active → p_active
});
export type BulkPriceFilter = z.infer<typeof BulkPriceFilter>;

export const BulkPriceApplyRow = z.object({
  variantId: z.uuid(),
  expectedPricePaise: z.number().int().positive(),
  expectedMrpPaise: z.number().int().positive(),
});
export type BulkPriceApplyRow = z.infer<typeof BulkPriceApplyRow>;

export const BulkPriceApplyInput = z
  .object({
    rule: BulkPriceRule,
    rows: z.array(BulkPriceApplyRow).min(1).max(500),
    idempotencyKey: IdempotencyKey,
  })
  .strict(); // form field `row` = "<uuid>:<pricePaise>:<mrpPaise>", repeated
export type BulkPriceApplyInput = z.infer<typeof BulkPriceApplyInput>;

const APPLY_ROW = /^([0-9a-f-]{36}):(\d{1,12}):(\d{1,12})$/i;

/** Repeated `row` form values → rows in order; any value that does not match → null (field `row`). */
export function parseApplyRows(values: string[]): BulkPriceApplyRow[] | null {
  const out: BulkPriceApplyRow[] = [];
  for (const value of values) {
    const m = APPLY_ROW.exec(value);
    if (!m) return null;
    out.push({ variantId: m[1] ?? '', expectedPricePaise: Number(m[2]), expectedMrpPaise: Number(m[3]) });
  }
  return out;
}
