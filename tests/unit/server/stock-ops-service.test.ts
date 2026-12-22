// 03b step 12 — stock service additions: adjust, history, low stock, counts (spec Part A AC-1, AC-3–AC-5, AC-8–AC-10,
// AC-12, AC-14, FR-1, FR-2, G9, §3, §5.3; plan step 12; Part C rows AC-1, AC-4, AC-8, AC-9, AC-10, AC-12, AC-14, FR-2).
// The SQL is proven by pgTAP 30 (adjust_stock), 31 (admin_stock_history) and 32 (admin_low_stock); this file pins the
// service ↔ function contract. Fake: tests/fixtures/fake-admin-db.ts (rpc answers scripted per test; any table
// read/write is recorded in fake.calls).
//
// Contract ('@/server/services/stock', `import 'server-only'`, caller's user-scoped Db; services THROW AppError via
// fromAdminPostgrest; 03a exports unchanged):
//   adjustStock(db, { variantId, delta, reasonCode, note, expectedOnHand, idempotencyKey })
//     : Promise<{ onHand; reserved; available; replayed }>
//     = ONE rpc('adjust_stock', { p_variant_id, p_delta, p_reason_code, p_note, p_expected_on_hand,
//                                 p_idempotency_key: 'admin-adjust:' + idempotencyKey }), no table access;
//     figures from the function's row (never computed from the input); no row → throws (INTERNAL).
//   stockHistory(db, variantId, q: StockHistoryQuery): Promise<{ items: StockMovementRow[]; total: number; page: number }>
//     = rpc('admin_stock_history', { p_variant_id, p_types: q.type ? [q.type] : null, p_from, p_to (istDayBounds of
//       q.from_date / q.to_date), p_limit: 25, p_offset: (page − 1) × 25 }); total = total_count of the first row;
//       page = the page shown. A page past the last (no rows, page > 1) re-reads and returns the LAST page (G9), at most
//       3 rpc calls in all (FR-2); no rows at all → { items: [], total: 0, page: 1 }.
//     StockMovementRow = { id, createdAt, type, quantity, onHandDelta, reservedDelta, onHandAfter, reservedAfter,
//       reasonCode: AdjustReason | null, note: string | null, reference: string | null,
//       actor: { kind: 'staff' | 'former_staff' | 'system' | 'order'; email: string | null } }   (from movement_id,
//       created_at, movement_type, …, reason_code, note, reference, actor_kind, actor_email)
//   listLowStock(db, q: LowStockQuery): Promise<{ items: LowStockRow[]; total; out; low; page }>
//     = rpc('admin_low_stock', { p_status: show out → 'out_of_stock', low → 'low_stock', absent → null, p_limit: 25,
//       p_offset }); total/out/low = total_count/out_count/low_count of the first row (0 when no rows); past-last
//       page re-read as above.
//     LowStockRow = { variantId, sku, label, labelTa, productId, productName, productNameTa, onHand, reserved,
//       available, lowStockThreshold, stockStatus }
//   lowStockCounts(db): Promise<{ out: number; low: number }>
//     = ONE rpc('admin_low_stock', { p_status: null, p_limit: 1, p_offset: 0 }) → out_count / low_count;
//       { data: null } or no rows → { out: 0, low: 0 }; an rpc error → throws.
//   getVariantForStock === getVariantForReceive (alias; 03a tests keep using the old name).
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import { createFakeAdminDb, err, ok, pgError, type Caller, type FakeAdminDb } from '../../fixtures/fake-admin-db';

vi.mock('server-only', () => ({}));

const stock = (await import('@/server/services/stock')) as unknown as Record<string, unknown> & typeof import('@/server/services/stock');
const { AppError } = await import('@/server/http/errors');

type Fn = (...a: unknown[]) => Promise<Record<string, unknown>>;
const call = (name: string): Fn => {
  const f = (stock as Record<string, unknown>)[name];
  if (typeof f !== 'function') throw new Error(`missing export ${name}`);
  return f as Fn;
};

const SA: Caller = { userId: '10000000-0000-4000-8000-000000000001', roles: ['store_admin'] };
const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';
const STAFF = '10000000-0000-4000-8000-000000000003';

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

const args = (fake: FakeAdminDb) => fake.rpcCalls.map((c) => c.args ?? {});
const sameInstant = (a: unknown, b: string) => typeof a === 'string' && new Date(a).toISOString() === new Date(b).toISOString();

/** An rpc that serves `total` rows in pages by p_limit / p_offset (like the real function's limit/offset + count). */
function paged(total: number, make: (i: number) => Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return (a: Record<string, unknown> | undefined) => {
    const limit = Number(a?.p_limit ?? 25);
    const offset = Number(a?.p_offset ?? 0);
    const rows = [];
    for (let i = offset; i < Math.min(total, offset + limit); i += 1) rows.push({ ...make(i), total_count: total, ...extra });
    return ok(rows);
  };
}

// ============================================================================================ adjust

const adjustRow = (over: Record<string, unknown> = {}) => ({
  variant_id: VARIANT,
  on_hand_delta: -5,
  on_hand: 7,
  reserved: 2,
  available: 5,
  replayed: false,
  ...over,
});
const ADJUST = { variantId: VARIANT, delta: -5, reasonCode: 'expired', note: null, expectedOnHand: 12, idempotencyKey: KEY };

describe('AC-1 adjustStock → rpc adjust_stock', () => {
  it('AC-1 one rpc with the caller client, exact args and the admin-adjust: key prefix; no table access', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok([adjustRow()]));
    await call('adjustStock')(db, ADJUST);
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['adjust_stock']);
    expect(args(fake)[0]).toEqual({
      p_variant_id: VARIANT,
      p_delta: -5,
      p_reason_code: 'expired',
      p_note: null,
      p_expected_on_hand: 12,
      p_idempotency_key: `admin-adjust:${KEY}`,
    });
    expect(fake.calls).toEqual([]);
    expect(fake.writes()).toEqual([]);
  });

  it('AC-1 an increase with a note passes delta and note as given', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok([adjustRow({ on_hand_delta: 2, on_hand: 14, available: 12 })]));
    await call('adjustStock')(db, { ...ADJUST, delta: 2, reasonCode: 'found', note: 'Behind the shelf' });
    expect(args(fake)[0]).toMatchObject({ p_delta: 2, p_reason_code: 'found', p_note: 'Behind the shelf' });
  });

  it('AC-1 the figures come from the function row, never from the input', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok([adjustRow({ on_hand: 41, reserved: 9, available: 32 })]));
    expect(await call('adjustStock')(db, ADJUST)).toEqual({ onHand: 41, reserved: 9, available: 32, replayed: false });
  });

  it('AC-4 a replay passes replayed: true through', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok([adjustRow({ replayed: true })]));
    expect(await call('adjustStock')(db, ADJUST)).toMatchObject({ replayed: true });
  });

  it('AC-1 a single-object response (not an array) is read too', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok(adjustRow({ on_hand: 3, reserved: 0, available: 3 })));
    expect(await call('adjustStock')(db, ADJUST)).toEqual({ onHand: 3, reserved: 0, available: 3, replayed: false });
  });

  it('AC-1 no row → throws (never invents figures)', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', ok([]));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await caught(call('adjustStock')(db, ADJUST))).toBeInstanceOf(AppError);
  });

  it.each([
    ['ADJUST_BELOW_RESERVED', '{"on_hand":10,"reserved":8,"max_decrease":2}', 'ADJUST_BELOW_RESERVED'],
    ['STOCK_CHANGED', '{"on_hand":14,"reserved":2,"available":12}', 'CONFLICT'],
    ['INVALID_ADJUST_REASON', null, 'VALIDATION_FAILED'],
    ['IDEMPOTENCY_CONFLICT', null, 'IDEMPOTENCY_CONFLICT'],
    ['VARIANT_UNAVAILABLE', `{"variant_ids":["${VARIANT}"]}`, 'VARIANT_UNAVAILABLE'],
  ])('AC-3/4/5 P0001 %s → AppError %s', async (message, details, code) => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', err(pgError('P0001', message, details)));
    const e = await caught(call('adjustStock')(db, ADJUST));
    expect(e).toBeInstanceOf(AppError);
    expect((e as InstanceType<typeof AppError>).code).toBe(code);
  });

  it('AC-29 42501 → FORBIDDEN', async () => {
    const { fake, db } = setup();
    fake.respond('adjust_stock', err(pgError('42501', 'FORBIDDEN')));
    expect(((await caught(call('adjustStock')(db, ADJUST))) as InstanceType<typeof AppError>).code).toBe('FORBIDDEN');
  });
});

// ============================================================================================ history

const histRow = (i: number, over: Record<string, unknown> = {}) => ({
  movement_id: `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  created_at: `2026-12-22T10:${String(59 - (i % 60)).padStart(2, '0')}:00+00:00`,
  movement_type: 'adjust',
  quantity: 5,
  on_hand_delta: -5,
  reserved_delta: 0,
  on_hand_after: 7,
  reserved_after: 2,
  reason_code: 'expired',
  note: 'Rain damage',
  reference: null,
  actor_kind: 'staff',
  actor_email: 'e2e-inventory-operator@sannidhi.test',
  ...over,
});

describe('AC-8 / AC-10 stockHistory → rpc admin_stock_history', () => {
  it('AC-8 no filters → (variant, null types, null dates, 25, 0); one rpc; no table read', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(3, (i) => histRow(i)));
    const out = await call('stockHistory')(db, VARIANT, {});
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['admin_stock_history']);
    expect(args(fake)[0]).toEqual({ p_variant_id: VARIANT, p_types: null, p_from: null, p_to: null, p_limit: 25, p_offset: 0 });
    expect(fake.calls).toEqual([]);
    expect(out).toMatchObject({ total: 3, page: 1 });
    expect((out.items as unknown[]).length).toBe(3);
  });

  it('AC-10 type → one-element p_types; dates → IST day bounds [from 00:00 IST, to + 1 day 00:00 IST)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(1, (i) => histRow(i)));
    await call('stockHistory')(db, VARIANT, { type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-22' });
    const a = args(fake)[0] ?? {};
    expect(a.p_types).toEqual(['adjust']);
    expect(sameInstant(a.p_from, '2026-11-30T18:30:00Z')).toBe(true);
    expect(sameInstant(a.p_to, '2026-12-22T18:30:00Z')).toBe(true);
  });

  it('AC-10 only one date → the other bound is null', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(1, (i) => histRow(i)));
    await call('stockHistory')(db, VARIANT, { to_date: '2026-12-22' });
    expect(args(fake)[0]?.p_from).toBeNull();
    expect(sameInstant(args(fake)[0]?.p_to, '2026-12-22T18:30:00Z')).toBe(true);
  });

  it('AC-8 page 2 → offset 25; total from total_count; page reported', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(30, (i) => histRow(i)));
    const out = await call('stockHistory')(db, VARIANT, { page: 2 });
    expect(args(fake)[0]).toMatchObject({ p_limit: 25, p_offset: 25 });
    expect(out).toMatchObject({ total: 30, page: 2 });
    expect((out.items as unknown[]).length).toBe(5);
  });

  it('AC-8 every column mapped to StockMovementRow, in the function order', async () => {
    const { fake, db } = setup();
    fake.respond(
      'admin_stock_history',
      ok([
        { ...histRow(1), total_count: 2 },
        {
          ...histRow(2, {
            movement_type: 'reserve',
            quantity: 3,
            on_hand_delta: 0,
            reserved_delta: 3,
            on_hand_after: 12,
            reserved_after: 5,
            reason_code: null,
            note: null,
            reference: 'order:SN-TEST-1',
            actor_kind: 'order',
            actor_email: null,
          }),
          total_count: 2,
        },
      ]),
    );
    const out = await call('stockHistory')(db, VARIANT, {});
    expect(out.items).toEqual([
      {
        id: histRow(1).movement_id,
        createdAt: histRow(1).created_at,
        type: 'adjust',
        quantity: 5,
        onHandDelta: -5,
        reservedDelta: 0,
        onHandAfter: 7,
        reservedAfter: 2,
        reasonCode: 'expired',
        note: 'Rain damage',
        reference: null,
        actor: { kind: 'staff', email: 'e2e-inventory-operator@sannidhi.test' },
      },
      {
        id: histRow(2).movement_id,
        createdAt: histRow(2).created_at,
        type: 'reserve',
        quantity: 3,
        onHandDelta: 0,
        reservedDelta: 3,
        onHandAfter: 12,
        reservedAfter: 5,
        reasonCode: null,
        note: null,
        reference: 'order:SN-TEST-1',
        actor: { kind: 'order', email: null },
      },
    ]);
  });

  it.each([
    ['staff', 'e2e-store-admin@sannidhi.test'],
    ['former_staff', null],
    ['system', null],
    ['order', null],
  ])('AC-9 actor_kind %s → actor { kind, email }', async (kind, email) => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', ok([{ ...histRow(1, { actor_kind: kind, actor_email: email }), total_count: 1 }]));
    const out = await call('stockHistory')(db, VARIANT, {});
    expect((out.items as { actor: unknown }[])[0]?.actor).toEqual({ kind, email });
  });

  it('G9 a page past the last re-reads and returns the last page (≤ 3 rpc calls)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(30, (i) => histRow(i)));
    const out = await call('stockHistory')(db, VARIANT, { page: 9 });
    expect(out).toMatchObject({ total: 30, page: 2 });
    expect((out.items as { id: string }[]).map((r) => r.id)).toEqual(
      Array.from({ length: 5 }, (_, k) => histRow(25 + k).movement_id),
    );
    expect(fake.rpcCalls.length).toBeLessThanOrEqual(3);
    expect(fake.rpcCalls.every((c) => c.fn === 'admin_stock_history' && c.args?.p_variant_id === VARIANT)).toBe(true);
  });

  it('G9 a past-last re-read keeps the filters', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', paged(26, (i) => histRow(i)));
    await call('stockHistory')(db, VARIANT, { type: 'receive', from_date: '2026-12-01', page: 5 });
    for (const a of args(fake)) {
      expect(a.p_types).toEqual(['receive']);
      expect(sameInstant(a.p_from, '2026-11-30T18:30:00Z')).toBe(true);
    }
  });

  it('AC-10 no movements at all → { items: [], total: 0, page: 1 }; page 1 makes one call', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', ok([]));
    expect(await call('stockHistory')(db, VARIANT, {})).toEqual({ items: [], total: 0, page: 1 });
    expect(fake.rpcCalls).toHaveLength(1);
    const again = setup();
    again.fake.respond('admin_stock_history', ok([]));
    expect(await call('stockHistory')(again.db, VARIANT, { page: 4 })).toEqual({ items: [], total: 0, page: 1 });
    expect(again.fake.rpcCalls.length).toBeLessThanOrEqual(3);
  });

  it('AC-10 INVALID_RANGE → VALIDATION_FAILED (thrown)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_stock_history', err(pgError('P0001', 'INVALID_RANGE')));
    expect(((await caught(call('stockHistory')(db, VARIANT, {}))) as InstanceType<typeof AppError>).code).toBe('VALIDATION_FAILED');
  });
});

// ============================================================================================ low stock

const lowRow = (i: number, over: Record<string, unknown> = {}) => ({
  variant_id: `e0000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  sku: `TST-LOW-${i}`,
  label: '100 g',
  label_ta: null,
  product_id: 'c0000000-0000-4000-8000-000000000001',
  product_name: 'Camphor tablets',
  product_name_ta: 'கற்பூரம்',
  on_hand: 2,
  reserved: 0,
  available: 2,
  low_stock_threshold: 5,
  stock_status: 'low_stock',
  ...over,
});

describe('AC-12 listLowStock → rpc admin_low_stock', () => {
  it.each([
    [{}, null],
    [{ show: 'out' }, 'out_of_stock'],
    [{ show: 'low' }, 'low_stock'],
  ])('AC-12 %j → p_status %s, 25 per page, offset 0; one rpc; no table read', async (q, status) => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', paged(2, (i) => lowRow(i), { out_count: 1, low_count: 1 }));
    await call('listLowStock')(db, q);
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['admin_low_stock']);
    expect(args(fake)[0]).toEqual({ p_status: status, p_limit: 25, p_offset: 0 });
    expect(fake.calls).toEqual([]);
  });

  it('AC-12 rows mapped to LowStockRow; total, out and low from the first row', async () => {
    const { fake, db } = setup();
    fake.respond(
      'admin_low_stock',
      ok([
        { ...lowRow(1, { on_hand: 0, available: 0, stock_status: 'out_of_stock', label_ta: '100 கி' }), total_count: 7, out_count: 3, low_count: 4 },
        { ...lowRow(2), total_count: 7, out_count: 3, low_count: 4 },
      ]),
    );
    const out = await call('listLowStock')(db, {});
    expect(out).toMatchObject({ total: 7, out: 3, low: 4, page: 1 });
    expect((out.items as unknown[])[0]).toEqual({
      variantId: lowRow(1).variant_id,
      sku: 'TST-LOW-1',
      label: '100 g',
      labelTa: '100 கி',
      productId: lowRow(1).product_id,
      productName: 'Camphor tablets',
      productNameTa: 'கற்பூரம்',
      onHand: 0,
      reserved: 0,
      available: 0,
      lowStockThreshold: 5,
      stockStatus: 'out_of_stock',
    });
  });

  it('AC-12 page 3 → offset 50', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', paged(60, (i) => lowRow(i), { out_count: 10, low_count: 50 }));
    const out = await call('listLowStock')(db, { show: 'low', page: 3 });
    expect(args(fake)[0]).toEqual({ p_status: 'low_stock', p_limit: 25, p_offset: 50 });
    expect(out).toMatchObject({ total: 60, page: 3 });
    expect((out.items as unknown[]).length).toBe(10);
  });

  it('G9 a page past the last returns the last page (≤ 3 calls, same p_status)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', paged(27, (i) => lowRow(i), { out_count: 2, low_count: 25 }));
    const out = await call('listLowStock')(db, { show: 'low', page: 8 });
    expect(out).toMatchObject({ total: 27, page: 2, out: 2, low: 25 });
    expect((out.items as unknown[]).length).toBe(2);
    expect(fake.rpcCalls.length).toBeLessThanOrEqual(3);
    for (const a of args(fake)) expect(a.p_status).toBe('low_stock');
  });

  it('AC-12 empty list → zeros on page 1', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', ok([]));
    expect(await call('listLowStock')(db, {})).toEqual({ items: [], total: 0, out: 0, low: 0, page: 1 });
  });

  it('AC-11 an rpc error throws through fromAdminPostgrest', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', err(pgError('42501', 'permission denied for function admin_low_stock')));
    expect(((await caught(call('listLowStock')(db, {}))) as InstanceType<typeof AppError>).code).toBe('FORBIDDEN');
  });
});

describe('AC-14 lowStockCounts → rpc admin_low_stock(null, 1, 0)', () => {
  it('AC-14 exactly one call with (null, 1, 0); out/low from the row; no table read', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', ok([{ ...lowRow(1), total_count: 9, out_count: 4, low_count: 5 }]));
    expect(await call('lowStockCounts')(db)).toEqual({ out: 4, low: 5 });
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_low_stock', args: { p_status: null, p_limit: 1, p_offset: 0 } }]);
    expect(fake.calls).toEqual([]);
  });

  it('AC-14 no rows → { out: 0, low: 0 }; { data: null } → { out: 0, low: 0 } (never throws)', async () => {
    const a = setup();
    a.fake.respond('admin_low_stock', ok([]));
    expect(await call('lowStockCounts')(a.db)).toEqual({ out: 0, low: 0 });
    const b = setup();
    b.fake.respond('admin_low_stock', ok(null));
    expect(await call('lowStockCounts')(b.db)).toEqual({ out: 0, low: 0 });
  });

  it('AC-14 an rpc error throws (the page shows "Low stock" with no number)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_low_stock', err(pgError('42501', 'FORBIDDEN')));
    expect(await caught(call('lowStockCounts')(db))).toBeInstanceOf(AppError);
  });
});

describe('FR-2 getVariantForStock alias', () => {
  it('FR-2 getVariantForStock is the same function as getVariantForReceive (03a export kept)', () => {
    expect(typeof stock.getVariantForReceive).toBe('function');
    expect((stock as Record<string, unknown>).getVariantForStock).toBe(stock.getVariantForReceive);
  });

  it('FR-2 searchVariantsForStock and receiveStock are still exported (03a unchanged)', () => {
    expect(typeof stock.searchVariantsForStock).toBe('function');
    expect(typeof stock.receiveStock).toBe('function');
    expect(stock.STOCK_PAGE_SIZE).toBe(25);
  });

  it('FR-1 every new export takes the caller client: a call with another user scope uses that client only', async () => {
    const { fake } = setup();
    const other = fake.clientAs({ userId: STAFF, roles: ['inventory_operator'] });
    fake.respond('admin_low_stock', ok([]));
    await call('lowStockCounts')(other as unknown as Db);
    expect(fake.rpcCalls).toHaveLength(1);
  });
});
