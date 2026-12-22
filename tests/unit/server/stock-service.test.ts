// 03a step 12 — stock service for the admin inventory screens (spec Part A AC-21, AC-22, AC-23, AC-39, FR-1, §3
// errors table, §5.2 ReceiveInput / StockListQuery, §5.3; C7, C9, C18; Part C rows AC-21, AC-22, AC-23, AC-39).
// The SQL is proven by pgTAP 25 (receive_stock call shape) and 27 (admin_stock_variants); this file pins the
// service ↔ function contract. Fake: tests/fixtures/fake-admin-db.ts (rpc answers are scripted per test).
//
// Contract ('@/server/services/stock', `import 'server-only'`; takes the caller's user-scoped `Db` (FR-1), never a
// service-role client; services THROW, actions map with toActionError):
//   STOCK_PAGE_SIZE = 25 (exported constant)
//   StockRow = { variantId, sku, label, labelTa, variantIsActive, productId, productName, productNameTa,
//                productIsActive, onHand, reserved, available, lowStockThreshold, stockStatus }   (camelCase)
//   searchVariantsForStock(db, query: { q?: string; stock?: StockStatus; page?: number }):
//       Promise<{ items: StockRow[]; total: number }>
//     = ONE rpc('admin_stock_variants', { p_q, p_stock, p_limit: 25, p_offset: (page − 1) × 25 }) and no table
//       read; absent q / stock → null (or the key omitted); page absent → offset 0; rows keep the function's order;
//       total = total_count of the first row (0 when no rows). 22023 INVALID_QUERY → VALIDATION_FAILED (field q).
//   receiveStock(db, input: ReceiveInput): Promise<{ onHand: number; reserved: number; available: number; replayed: boolean }>
//     = ONE rpc('receive_stock', { p_variant_id: variantId, p_quantity: quantity, p_reason: note,
//                                  p_reference: reference ? 'receipt:' + reference : null,
//                                  p_idempotency_key: 'admin-receive:' + idempotencyKey })
//     The function returns one row (variant_id, quantity, on_hand, reserved, available, replayed); the service
//     returns its figures (the server's numbers, never an estimate). An empty or blank reference is null.
//     Errors (AC-23, §3): INVALID_QUANTITY → VALIDATION_FAILED field quantity · INVALID_REASON → field note ·
//     INVALID_REFERENCE → field reference · VARIANT_UNAVAILABLE → VARIANT_UNAVAILABLE · IDEMPOTENCY_CONFLICT →
//     IDEMPOTENCY_CONFLICT · 42501 → FORBIDDEN. Raw database text never reaches the result.
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import { createFakeAdminDb, err, ok, pgError, type Caller, type FakeAdminDb } from '../../fixtures/fake-admin-db';

vi.mock('server-only', () => ({}));

const stock = await import('@/server/services/stock');
const { toActionError } = await import('@/app/admin/_shared/action-result');
const { messages } = await import('@/lib/i18n/messages/en');

const SA: Caller = { userId: '10000000-0000-4000-8000-000000000001', roles: ['store_admin'] };
const IO: Caller = { userId: '10000000-0000-4000-8000-000000000003', roles: ['inventory_operator'] };
const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';

function setup(caller: Caller = SA) {
  const fake = createFakeAdminDb({}, { caller });
  return { fake, db: fake.client as unknown as Db };
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

const fnRow = (over: Record<string, unknown> = {}) => ({
  variant_id: 'b0000000-0000-4000-8000-000000000001',
  sku: 'BRS-KV-12',
  label: '12 inch',
  label_ta: '12 அங்குலம்',
  variant_is_active: true,
  product_id: 'c0000000-0000-4000-8000-000000000001',
  product_name: 'Brass kuthu vilakku',
  product_name_ta: 'பித்தளை குத்து விளக்கு',
  product_is_active: false,
  on_hand: 7,
  reserved: 2,
  available: 5,
  low_stock_threshold: 5,
  stock_status: 'low_stock',
  total_count: 41,
  ...over,
});

const args = (fake: FakeAdminDb) => fake.rpcCalls.map((c) => c.args ?? {});
const nullish = (v: unknown) => v === null || v === undefined;

// =========================================================================================== search

describe('AC-39 searchVariantsForStock → rpc admin_stock_variants', () => {
  it('AC-39 page size 25 is exported', () => {
    expect(stock.STOCK_PAGE_SIZE).toBe(25);
  });

  it('AC-39 no filters → (null, null, 25, 0), one rpc, no table read', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_variants', ok([fnRow()]));
    await stock.searchVariantsForStock(db, {});
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['admin_stock_variants']);
    const a = args(fake)[0] ?? {};
    expect(nullish(a.p_q)).toBe(true);
    expect(nullish(a.p_stock)).toBe(true);
    expect(a.p_limit).toBe(25);
    expect(a.p_offset).toBe(0);
    expect(fake.calls).toEqual([]);
  });

  it.each([
    [{ q: 'brs-kv', stock: 'out_of_stock', page: 3 }, { p_q: 'brs-kv', p_stock: 'out_of_stock', p_limit: 25, p_offset: 50 }],
    [{ q: 'விளக்கு', page: 1 }, { p_q: 'விளக்கு', p_limit: 25, p_offset: 0 }],
    [{ stock: 'in_stock', page: 2 }, { p_stock: 'in_stock', p_limit: 25, p_offset: 25 }],
  ] as const)('AC-39 %j → rpc args %j', async (query, expected) => {
    const { fake, db } = setup();
    fake.respond('admin_stock_variants', ok([]));
    await stock.searchVariantsForStock(db, query);
    expect(args(fake)[0]).toMatchObject(expected);
  });

  it('AC-21 rows map to camelCase StockRow in the function order; total = total_count', async () => {
    const { fake, db } = setup(IO);
    const second = fnRow({ variant_id: 'b0000000-0000-4000-8000-000000000002', sku: 'BRS-KV-1', stock_status: 'out_of_stock', on_hand: 0, reserved: 0, available: 0 });
    fake.respond('admin_stock_variants', ok([fnRow(), second]));
    const out = await stock.searchVariantsForStock(db, { q: 'BRS-KV-1' });
    expect(out.total).toBe(41);
    expect(out.items).toEqual([
      {
        variantId: 'b0000000-0000-4000-8000-000000000001',
        sku: 'BRS-KV-12',
        label: '12 inch',
        labelTa: '12 அங்குலம்',
        variantIsActive: true,
        productId: 'c0000000-0000-4000-8000-000000000001',
        productName: 'Brass kuthu vilakku',
        productNameTa: 'பித்தளை குத்து விளக்கு',
        productIsActive: false,
        onHand: 7,
        reserved: 2,
        available: 5,
        lowStockThreshold: 5,
        stockStatus: 'low_stock',
      },
      expect.objectContaining({ variantId: 'b0000000-0000-4000-8000-000000000002', sku: 'BRS-KV-1', stockStatus: 'out_of_stock', available: 0 }),
    ]);
  });

  it('AC-39 no rows → { items: [], total: 0 }', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_variants', ok([]));
    await expect(stock.searchVariantsForStock(db, { q: 'zz' })).resolves.toEqual({ items: [], total: 0 });
  });

  it('C18 22023 INVALID_QUERY → VALIDATION_FAILED on field q (no raw text)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_variants', err(pgError('22023', 'INVALID_QUERY')));
    const e = toActionError(await caught(stock.searchVariantsForStock(db, { q: 'abc' })));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['q']);
    expect(JSON.stringify(e)).not.toContain('INVALID_QUERY');
  });
});

// =========================================================================================== receive

describe('AC-21 / AC-22 receiveStock → rpc receive_stock with the admin prefixes', () => {
  const input = (over: Record<string, unknown> = {}) => ({
    variantId: VARIANT,
    quantity: 12,
    note: 'Delivery from supplier',
    reference: 'INV-TEST-0001' as string | null,
    idempotencyKey: KEY,
    ...over,
  });
  const fnResult = (over: Record<string, unknown> = {}) => [
    { variant_id: VARIANT, quantity: 12, on_hand: 19, reserved: 2, available: 17, replayed: false, ...over },
  ];

  it('AC-21 supplier reference → receipt:<ref>; key → admin-receive:<key>; one rpc, no table write', async () => {
    const { fake, db } = setup();
    fake.respond('receive_stock', ok(fnResult()));
    const out = await stock.receiveStock(db, input());
    expect(fake.rpcCalls).toEqual([
      {
        fn: 'receive_stock',
        args: {
          p_variant_id: VARIANT,
          p_quantity: 12,
          p_reason: 'Delivery from supplier',
          p_reference: 'receipt:INV-TEST-0001',
          p_idempotency_key: `admin-receive:${KEY}`,
        },
      },
    ]);
    expect(out).toEqual({ onHand: 19, reserved: 2, available: 17, replayed: false });
    expect(fake.writes()).toEqual([]);
  });

  it.each([null, '', '   '])('AC-21 reference %j → p_reference null', async (reference) => {
    const { fake, db } = setup(IO);
    fake.respond('receive_stock', ok(fnResult()));
    await stock.receiveStock(db, input({ reference }));
    expect(args(fake)[0]?.p_reference).toBeNull();
    expect(args(fake)[0]?.p_idempotency_key).toBe(`admin-receive:${KEY}`);
  });

  it('AC-22 a replay returns the server figures with replayed = true', async () => {
    const { fake, db } = setup();
    fake.respond('receive_stock', ok(fnResult({ on_hand: 15, reserved: 0, available: 15, replayed: true })));
    await expect(stock.receiveStock(db, input())).resolves.toEqual({ onHand: 15, reserved: 0, available: 15, replayed: true });
  });

  it('AC-21 the figures come from the function row, never from the submitted quantity', async () => {
    const { fake, db } = setup();
    fake.respond('receive_stock', ok(fnResult({ quantity: 12, on_hand: 1000, reserved: 7, available: 993 })));
    await expect(stock.receiveStock(db, input())).resolves.toMatchObject({ onHand: 1000, reserved: 7, available: 993 });
  });
});

describe('AC-23 receiveStock errors map to fields; nothing raw reaches the result', () => {
  it.each([
    ['INVALID_QUANTITY', 'VALIDATION_FAILED', 'quantity', messages.adminInventory.errors.quantity],
    ['INVALID_REASON', 'VALIDATION_FAILED', 'note', messages.adminInventory.errors.note],
    ['INVALID_REFERENCE', 'VALIDATION_FAILED', 'reference', messages.adminInventory.errors.reference],
  ] as const)('AC-23 P0001 %s → %s on field %s', async (raised, code, field, copy) => {
    const { fake, db } = setup();
    fake.respond('receive_stock', err(pgError('P0001', raised)));
    const e = toActionError(
      await caught(stock.receiveStock(db, { variantId: VARIANT, quantity: 1, note: 'abc', reference: null, idempotencyKey: KEY })),
    );
    expect(e.code).toBe(code);
    expect(e.fieldErrors).toEqual({ [field]: [copy] });
    expect(JSON.stringify(e)).not.toContain(raised);
  });

  it.each([
    ['VARIANT_UNAVAILABLE', pgError('P0001', 'VARIANT_UNAVAILABLE', JSON.stringify({ variant_ids: [VARIANT] })), 'VARIANT_UNAVAILABLE'],
    ['IDEMPOTENCY_CONFLICT (same key, other quantity)', pgError('P0001', 'IDEMPOTENCY_CONFLICT'), 'IDEMPOTENCY_CONFLICT'],
    ['42501 (not SA / IO)', pgError('42501', 'FORBIDDEN'), 'FORBIDDEN'],
  ] as const)('AC-22 / AC-23 %s → %s', async (_label, error, code) => {
    const { fake, db } = setup();
    fake.respond('receive_stock', err(error));
    const e = toActionError(
      await caught(stock.receiveStock(db, { variantId: VARIANT, quantity: 13, note: 'Delivery', reference: null, idempotencyKey: KEY })),
    );
    expect(e.code).toBe(code);
  });
});
