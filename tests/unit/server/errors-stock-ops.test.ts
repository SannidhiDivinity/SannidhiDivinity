// 03b step 10 — error mapping for stock adjust, history and bulk prices (spec Part A §3 errors table, FR-9, FR-11,
// AC-2, AC-3, AC-5, AC-6, AC-10, AC-17–AC-22; C5; plan P5, step 10; Part C rows AC-3, AC-5, AC-6, AC-22, FR-9).
// Contract ('@/server/http/errors' → fromAdminPostgrest / fromAdminCatalogueError, reached by the admin services and
// by toActionError in '@/app/admin/_shared/action-result'):
//   P0001 INVALID_ADJUST_REASON → VALIDATION_FAILED 400, fieldErrors.reasonCode = [adminInventory.errors.reasonCode]
//   P0001 INVALID_REASON / INVALID_QUANTITY (03a rows, unchanged) → fieldErrors.note / quantity
//   P0001 ADJUST_BELOW_RESERVED, DETAIL '{"on_hand":H,"reserved":R,"max_decrease":M}'
//         → AppError('ADJUST_BELOW_RESERVED', 409, adminInventory.errors.belowReserved,
//                    { fieldErrors: { quantity: [copy] }, onHand: H, reserved: R, maxDecrease: M })
//   P0001 STOCK_CHANGED, DETAIL '{"on_hand","reserved","available"}' → CONFLICT 409, adminInventory.errors.stockChanged,
//         { onHand, reserved, available }
//   P0001 INVALID_RANGE → VALIDATION_FAILED, fieldErrors.from_date = [adminInventory.errors.dateRange]
//   P0001 INVALID_PRICE_RULE → VALIDATION_FAILED, fieldErrors.value
//   P0001 INVALID_SELECTION → VALIDATION_FAILED
//   P0001 BULK_TOO_MANY, DETAIL '{"count":n,"max":500}' → BULK_TOO_MANY 400, { count, max } (copy from
//         adminCatalogue.bulkPrice.errors)
//   P0001 PRICES_CHANGED, DETAIL '{"variant_ids":[…]}' → CONFLICT 409, { variantIds } (bulkPrice copy)
//   P0001 BULK_PRICE_INVALID, DETAIL '{"rows":[{"variant_id","sku","code"}]}' → BULK_PRICE_INVALID 409,
//         { rows: [{ variantId, sku, code }] } (bulkPrice copy)
//   P0001 IDEMPOTENCY_CONFLICT / VARIANT_UNAVAILABLE / INVALID_IDEMPOTENCY_KEY → as 02/03a
//   23514 stock_movements_adjust_reason / stock_movements_delta_shape → VALIDATION_FAILED (backstop)
//   23514 inventory_levels_reserved_bounds → ADJUST_BELOW_RESERVED 409 (backstop; no figures)
//   P0001 STALE_WRITE keeps its 03a image-order meaning (CONFLICT, adminCatalogue.errors.imageOrderChanged).
// Details are parsed defensively (P5): numbers only via Number.isSafeInteger (a string, float or missing number is
// dropped, never passed through), ids only when they match the uuid pattern, sku only /^[A-Z0-9._-]{1,64}$/, code
// only one of PRICE_NOT_POSITIVE, PRICE_TOO_HIGH, MRP_TOO_HIGH, PRICE_ABOVE_MRP (a row failing these is dropped or
// loses the field; its raw text never appears). Malformed JSON never throws. Raw database text never reaches a result.
// The 02 /api/v1 mapping (fromPostgrest) is unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { toActionError } from '@/app/admin/_shared/action-result';
import { messages } from '@/lib/i18n/messages/en';
import { AppError, fromAdminPostgrest, fromPostgrest } from '@/server/http/errors';

const pg = (code: string, message: string, details: string | null = null) => ({ name: 'PostgrestError', code, message, details, hint: null });
const p0001 = (message: string, detail: unknown = null) => pg('P0001', message, detail === null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail));
const check = (table: string, constraint: string) =>
  pg('23514', `new row for relation "${table}" violates check constraint "${constraint}"`, 'Failing row contains (secret-row-text).');

const inv = messages.adminInventory.errors as Record<string, unknown>;
const bulkErrors = (): Record<string, unknown> =>
  (((messages.adminCatalogue as Record<string, unknown>).bulkPrice as Record<string, unknown> | undefined)?.errors ?? {}) as Record<string, unknown>;

function leaves(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (o !== null && typeof o === 'object') return Object.values(o).flatMap(leaves);
  return [];
}

const U1 = 'b0000000-0000-4000-8000-000000000001';
const U2 = 'b0000000-0000-4000-8000-000000000002';
const U3 = 'b0000000-0000-4000-8000-000000000003';

const RAW = ['violates', 'check constraint', 'secret-row-text', 'stock_movements_', 'inventory_levels_', 'P0001', 'on_hand', 'max_decrease', 'variant_ids', 'SECRET'];

function expectClean(e: ActionError) {
  const texts = [e.message, ...Object.values(e.fieldErrors ?? {}).flat()];
  for (const t of texts) {
    expect(typeof t).toBe('string');
    expect(t.trim().length).toBeGreaterThan(0);
    for (const raw of RAW) expect(t).not.toContain(raw);
  }
}

function field(e: ActionError, name: string): string[] {
  const list = e.fieldErrors?.[name];
  expect(Array.isArray(list), `fieldErrors.${name}`).toBe(true);
  expect(list?.length).toBeGreaterThan(0);
  for (const m of list ?? []) expect(m.trim().length).toBeGreaterThan(0);
  return list ?? [];
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

// ============================================================================================ adjust

describe('FR-9 adjust_stock errors', () => {
  it('AC-2 INVALID_ADJUST_REASON → VALIDATION_FAILED on field reasonCode (adminInventory.errors.reasonCode)', () => {
    expect(typeof inv.reasonCode).toBe('string');
    const e = toActionError(p0001('INVALID_ADJUST_REASON'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(field(e, 'reasonCode')).toEqual([inv.reasonCode]);
    expectClean(e);
  });

  it('AC-2 INVALID_REASON → field note; AC-6 INVALID_QUANTITY → field quantity (03a rows unchanged)', () => {
    expect(field(toActionError(p0001('INVALID_REASON')), 'note')).toEqual([messages.adminInventory.errors.note]);
    expect(field(toActionError(p0001('INVALID_QUANTITY')), 'quantity')).toEqual([messages.adminInventory.errors.quantity]);
  });

  it('AC-3 ADJUST_BELOW_RESERVED → 409 with field quantity and the parsed figures', () => {
    expect(typeof inv.belowReserved).toBe('string');
    const err = fromAdminPostgrest(p0001('ADJUST_BELOW_RESERVED', { on_hand: 10, reserved: 8, max_decrease: 2 }));
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('ADJUST_BELOW_RESERVED');
    expect(err.status).toBe(409);
    expect(err.message).toBe(inv.belowReserved);
    expect(err.details).toMatchObject({ onHand: 10, reserved: 8, maxDecrease: 2 });

    const e = toActionError(p0001('ADJUST_BELOW_RESERVED', { on_hand: 10, reserved: 8, max_decrease: 2 }));
    expect(e.code).toBe('ADJUST_BELOW_RESERVED');
    expect(e.message).toBe(inv.belowReserved);
    field(e, 'quantity');
    expect(e.details).toEqual({ onHand: 10, reserved: 8, maxDecrease: 2 });
    expectClean(e);
  });

  it('AC-3 zero figures are kept (available 0 is a real answer)', () => {
    const e = toActionError(p0001('ADJUST_BELOW_RESERVED', { on_hand: 4, reserved: 4, max_decrease: 0 }));
    expect(e.details).toEqual({ onHand: 4, reserved: 4, maxDecrease: 0 });
  });

  it.each([
    ['strings in numeric slots', { on_hand: '10', reserved: '8', max_decrease: '2' }],
    ['floats', { on_hand: 10.5, reserved: 8.1, max_decrease: 2.4 }],
    ['objects', { on_hand: { v: 1 }, reserved: [8], max_decrease: null }],
    ['unsafe integers', { on_hand: 2 ** 60, reserved: 1e300, max_decrease: -(2 ** 60) }],
  ])('P5 ADJUST_BELOW_RESERVED with %s: the code and field stay, bad figures are dropped', (_label, detail) => {
    const e = toActionError(p0001('ADJUST_BELOW_RESERVED', detail));
    expect(e.code).toBe('ADJUST_BELOW_RESERVED');
    field(e, 'quantity');
    const d = (e.details ?? {}) as Record<string, unknown>;
    for (const k of ['onHand', 'reserved', 'maxDecrease']) expect(d[k], k).toBeUndefined();
  });

  it.each([[null], ['not json'], ['{"on_hand":'], ['[]'], ['"text"'], ['42']])('P5 ADJUST_BELOW_RESERVED with details %j never throws', (detail) => {
    expect(() => toActionError(pg('P0001', 'ADJUST_BELOW_RESERVED', detail))).not.toThrow();
    const e = toActionError(pg('P0001', 'ADJUST_BELOW_RESERVED', detail));
    expect(e.code).toBe('ADJUST_BELOW_RESERVED');
    field(e, 'quantity');
  });

  it('P5 one bad figure does not drop the good ones', () => {
    const e = toActionError(p0001('ADJUST_BELOW_RESERVED', { on_hand: 10, reserved: 'x', max_decrease: 2 }));
    expect(e.details).toMatchObject({ onHand: 10, maxDecrease: 2 });
    expect((e.details as Record<string, unknown>).reserved).toBeUndefined();
  });

  it('AC-5 STOCK_CHANGED → CONFLICT 409 with the current figures (adminInventory.errors.stockChanged)', () => {
    expect(typeof inv.stockChanged).toBe('string');
    const err = fromAdminPostgrest(p0001('STOCK_CHANGED', { on_hand: 14, reserved: 2, available: 12 }));
    expect(err.code).toBe('CONFLICT');
    expect(err.status).toBe(409);
    expect(err.message).toBe(inv.stockChanged);
    const e = toActionError(p0001('STOCK_CHANGED', { on_hand: 14, reserved: 2, available: 12 }));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({ onHand: 14, reserved: 2, available: 12 });
    expectClean(e);
  });

  it('P5 STOCK_CHANGED with junk details → CONFLICT with no figures, no throw', () => {
    const e = toActionError(p0001('STOCK_CHANGED', { on_hand: 'SECRET', reserved: null, available: 1.5 }));
    expect(e.code).toBe('CONFLICT');
    const d = (e.details ?? {}) as Record<string, unknown>;
    for (const k of ['onHand', 'reserved', 'available']) expect(d[k], k).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('AC-4 / AC-6 IDEMPOTENCY_CONFLICT, VARIANT_UNAVAILABLE and INVALID_IDEMPOTENCY_KEY keep the 02/03a mapping', () => {
    expect(toActionError(p0001('IDEMPOTENCY_CONFLICT')).code).toBe('IDEMPOTENCY_CONFLICT');
    const vu = toActionError(p0001('VARIANT_UNAVAILABLE', { variant_ids: [U1] }));
    expect(vu.code).toBe('VARIANT_UNAVAILABLE');
    expect(toActionError(p0001('INVALID_IDEMPOTENCY_KEY')).code).toBe('VALIDATION_FAILED');
  });

  it('42501 from adjust_stock → FORBIDDEN', () => {
    expect(toActionError(pg('42501', 'FORBIDDEN')).code).toBe('FORBIDDEN');
  });
});

describe('FR-9 23514 backstops', () => {
  it.each([['stock_movements_adjust_reason'], ['stock_movements_delta_shape']])('AC-2 23514 %s → VALIDATION_FAILED', (name) => {
    const e = toActionError(check('stock_movements', name));
    expect(e.code).toBe('VALIDATION_FAILED');
    expectClean(e);
  });

  it('AC-3 23514 inventory_levels_reserved_bounds → ADJUST_BELOW_RESERVED (no figures)', () => {
    const err = fromAdminPostgrest(check('inventory_levels', 'inventory_levels_reserved_bounds'));
    expect(err.code).toBe('ADJUST_BELOW_RESERVED');
    expect(err.status).toBe(409);
    const e = toActionError(check('inventory_levels', 'inventory_levels_reserved_bounds'));
    expect(e.code).toBe('ADJUST_BELOW_RESERVED');
    const d = (e.details ?? {}) as Record<string, unknown>;
    for (const k of ['onHand', 'reserved', 'maxDecrease']) expect(d[k], k).toBeUndefined();
    expectClean(e);
  });
});

// ============================================================================================ history

describe('FR-9 admin_stock_history errors', () => {
  it('AC-10 INVALID_RANGE → VALIDATION_FAILED on field from_date (adminInventory.errors.dateRange)', () => {
    expect(typeof inv.dateRange).toBe('string');
    const e = toActionError(p0001('INVALID_RANGE'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(field(e, 'from_date')).toEqual([inv.dateRange]);
    expectClean(e);
  });
});

// ============================================================================================ bulk prices

describe('FR-9 bulk price errors', () => {
  it('copy: adminCatalogue.bulkPrice.errors exists with non-empty leaves', () => {
    const l = leaves(bulkErrors());
    expect(l.length).toBeGreaterThan(0);
    for (const s of l) expect(s.trim()).toBe(s);
  });

  it('AC-18 INVALID_PRICE_RULE → VALIDATION_FAILED on field value', () => {
    const e = toActionError(p0001('INVALID_PRICE_RULE'));
    expect(e.code).toBe('VALIDATION_FAILED');
    field(e, 'value');
    expectClean(e);
  });

  it('AC-22 INVALID_SELECTION → VALIDATION_FAILED', () => {
    const e = toActionError(p0001('INVALID_SELECTION'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expectClean(e);
  });

  it('AC-17 BULK_TOO_MANY → 400 with { count, max }', () => {
    const err = fromAdminPostgrest(p0001('BULK_TOO_MANY', { count: 501, max: 500 }));
    expect(err.code).toBe('BULK_TOO_MANY');
    expect(err.status).toBe(400);
    expect(leaves(bulkErrors())).toContain(err.message);
    const e = toActionError(p0001('BULK_TOO_MANY', { count: 501, max: 500 }));
    expect(e.code).toBe('BULK_TOO_MANY');
    expect(e.details).toEqual({ count: 501, max: 500 });
    expectClean(e);
  });

  it('P5 BULK_TOO_MANY with junk details keeps the code, drops the numbers', () => {
    const e = toActionError(p0001('BULK_TOO_MANY', { count: '501', max: 'SECRET' }));
    expect(e.code).toBe('BULK_TOO_MANY');
    const d = (e.details ?? {}) as Record<string, unknown>;
    expect(d.count).toBeUndefined();
    expect(d.max).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('AC-22 PRICES_CHANGED → CONFLICT 409 with variantIds (uuids only, order kept)', () => {
    const err = fromAdminPostgrest(p0001('PRICES_CHANGED', { variant_ids: [U1, U2] }));
    expect(err.code).toBe('CONFLICT');
    expect(err.status).toBe(409);
    expect(leaves(bulkErrors())).toContain(err.message);
    const e = toActionError(p0001('PRICES_CHANGED', { variant_ids: [U1, 'SECRET-not-a-uuid', 7, U3] }));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({ variantIds: [U1, U3] });
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('P5 PRICES_CHANGED with malformed details → CONFLICT, variantIds empty', () => {
    for (const d of ['nope', '{"variant_ids":"x"}', null]) {
      const e = toActionError(pg('P0001', 'PRICES_CHANGED', d));
      expect(e.code).toBe('CONFLICT');
      expect(((e.details ?? {}) as { variantIds?: unknown }).variantIds ?? []).toEqual([]);
    }
  });

  it('STALE_WRITE keeps the 03a image-order copy (PRICES_CHANGED and STOCK_CHANGED are different names on purpose)', () => {
    const e = toActionError(p0001('STALE_WRITE'));
    expect(e.code).toBe('CONFLICT');
    expect(e.message).toBe(messages.adminCatalogue.errors.imageOrderChanged);
    expect(toActionError(p0001('PRICES_CHANGED', { variant_ids: [U1] })).message).not.toBe(messages.adminCatalogue.errors.imageOrderChanged);
    expect(toActionError(p0001('STOCK_CHANGED', { on_hand: 1, reserved: 0, available: 1 })).message).not.toBe(
      messages.adminCatalogue.errors.imageOrderChanged,
    );
  });

  it('AC-21 BULK_PRICE_INVALID → 409 with every row as { variantId, sku, code }', () => {
    const rows = [
      { variant_id: U1, sku: 'BRS-KV-12', code: 'PRICE_ABOVE_MRP' },
      { variant_id: U2, sku: 'CMP-TAB-50', code: 'PRICE_NOT_POSITIVE' },
      { variant_id: U3, sku: 'E2E3B.X_1', code: 'PRICE_TOO_HIGH' },
    ];
    const err = fromAdminPostgrest(p0001('BULK_PRICE_INVALID', { rows }));
    expect(err.code).toBe('BULK_PRICE_INVALID');
    expect(err.status).toBe(409);
    expect(leaves(bulkErrors())).toContain(err.message);
    const e = toActionError(p0001('BULK_PRICE_INVALID', { rows: [...rows, { variant_id: U1, sku: 'A1', code: 'MRP_TOO_HIGH' }] }));
    expect(e.code).toBe('BULK_PRICE_INVALID');
    expect(e.details).toEqual({
      rows: [
        { variantId: U1, sku: 'BRS-KV-12', code: 'PRICE_ABOVE_MRP' },
        { variantId: U2, sku: 'CMP-TAB-50', code: 'PRICE_NOT_POSITIVE' },
        { variantId: U3, sku: 'E2E3B.X_1', code: 'PRICE_TOO_HIGH' },
        { variantId: U1, sku: 'A1', code: 'MRP_TOO_HIGH' },
      ],
    });
    expectClean(e);
  });

  it('P5 BULK_PRICE_INVALID rows with a non-uuid id or an unknown code are dropped; a bad sku never leaks', () => {
    const e = toActionError(
      p0001('BULK_PRICE_INVALID', {
        rows: [
          { variant_id: U1, sku: 'BRS-KV-12', code: 'PRICE_ABOVE_MRP' },
          { variant_id: 'SECRET-id', sku: 'OK-1', code: 'PRICE_TOO_HIGH' },
          { variant_id: U2, sku: 'OK-2', code: 'SECRET_CODE' },
          { variant_id: U3, sku: '<script>SECRET</script>', code: 'MRP_TOO_HIGH' },
          { variant_id: U3, sku: 'x'.repeat(65), code: 'MRP_TOO_HIGH' },
          'SECRET',
          null,
        ],
      }),
    );
    expect(e.code).toBe('BULK_PRICE_INVALID');
    const out = ((e.details ?? {}) as { rows?: { variantId: string; sku?: unknown; code: string }[] }).rows ?? [];
    expect(out[0]).toEqual({ variantId: U1, sku: 'BRS-KV-12', code: 'PRICE_ABOVE_MRP' });
    for (const r of out) {
      expect([U1, U2, U3]).toContain(r.variantId);
      expect(['PRICE_NOT_POSITIVE', 'PRICE_TOO_HIGH', 'MRP_TOO_HIGH', 'PRICE_ABOVE_MRP']).toContain(r.code);
    }
    expect(out.some((r) => r.variantId === U2)).toBe(false);
    const json = JSON.stringify(e);
    expect(json).not.toContain('SECRET');
    expect(json).not.toContain('x'.repeat(65));
  });

  it.each([[null], ['nope'], ['{"rows":{}}']])('P5 BULK_PRICE_INVALID with details %j never throws; rows empty', (detail) => {
    const e = toActionError(pg('P0001', 'BULK_PRICE_INVALID', detail));
    expect(e.code).toBe('BULK_PRICE_INVALID');
    expect(((e.details ?? {}) as { rows?: unknown }).rows ?? []).toEqual([]);
  });
});

// ============================================================================================ 02 unchanged

describe('FR-9 the 02 /api/v1 mapping (fromPostgrest) is unchanged', () => {
  it('02 INSUFFICIENT_STOCK still → 409 with variantIds', () => {
    const e = fromPostgrest(p0001('INSUFFICIENT_STOCK', { variant_ids: [U1] }));
    expect(e.code).toBe('INSUFFICIENT_STOCK');
    expect(e.status).toBe(409);
    expect(e.details).toEqual({ variantIds: [U1] });
  });

  it('02 a catalogue 23514 (incl. inventory_levels_reserved_bounds) still → VALIDATION_FAILED on /api/v1', () => {
    expect(fromPostgrest(check('inventory_levels', 'inventory_levels_reserved_bounds')).code).toBe('VALIDATION_FAILED');
    expect(fromPostgrest(check('stock_movements', 'stock_movements_delta_shape')).code).toBe('VALIDATION_FAILED');
  });

  it('02 the 03b P0001 names are admin-only: on /api/v1 they stay INTERNAL (never a raw message)', () => {
    for (const m of ['ADJUST_BELOW_RESERVED', 'STOCK_CHANGED', 'PRICES_CHANGED', 'BULK_PRICE_INVALID', 'BULK_TOO_MANY']) {
      const e = fromPostgrest(p0001(m, { variant_ids: [U1] }));
      expect(e.code, m).toBe('INTERNAL');
      expect(e.message).toBe(messages.api.errors.internal);
    }
  });
});
