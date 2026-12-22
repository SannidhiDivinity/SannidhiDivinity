// 03b step 13 — bulk price service (spec Part A AC-17, AC-18, AC-19, AC-21, AC-22, AC-24, FR-1, FR-2, FR-5, FR-7,
// §3, §5.3; plan step 13; Part C rows AC-17, AC-18, AC-24, FR-2, FR-7).
// The SQL is proven by pgTAP 33 (bulk_price_preview) and 34 (bulk_price_apply); this file pins the service ↔ function
// contract with the rpc fake of tests/fixtures/fake-admin-db.ts.
//
// Contract ('@/server/services/admin-pricing', `import 'server-only'`, caller's user-scoped Db, throws AppError via
// fromAdminPostgrest):
//   previewBulkPrices(db, filter: BulkPriceFilter, rule: BulkPriceRule | null)
//     : Promise<{ rows: BulkPreviewRow[]; total: number; invalidCount: number; changedCount: number }>
//     = ONE rpc('bulk_price_preview', { p_q: filter.q ?? null, p_category_id: filter.category ?? null,
//         p_active: status active → true, inactive → false, absent → null,
//         p_mode / p_value: toDbRule(rule) or null / null, p_apply_to_mrp: rule?.applyToMrp ?? false }); no table access.
//     BulkPreviewRow = { variantId, sku, label, productId, productName, variantIsActive, oldPricePaise, newPricePaise,
//       oldMrpPaise, newMrpPaise, changed, errorCode: 'PRICE_NOT_POSITIVE' | 'PRICE_TOO_HIGH' | 'MRP_TOO_HIGH' |
//       'PRICE_ABOVE_MRP' | null }, in the function's order. total = total_count of the first row (0 when none);
//     invalidCount = rows with an error code; changedCount = rows with changed = true and no error code.
//   applyBulkPrices(db, userId, input: BulkPriceApplyInput)
//     : Promise<{ batchId: string; changed: number; unchanged: number; replayed: boolean }>
//     = ONE rpc('bulk_price_apply', { p_mode, p_value (toDbRule), p_apply_to_mrp, p_variant_ids, p_expected_price_paise,
//         p_expected_mrp_paise, p_batch_id: idFromKey(userId, input.idempotencyKey) }) — exactly these seven args
//       (FR-7: the service never sends a computed price); changed / unchanged = counts of the returned rows'
//       `changed`; replayed = rows[0].replayed; no row → throws.
import { describe, expect, it, vi } from 'vitest';
import { idFromKey } from '@/server/http/idempotency';
import type { Db } from '@/server/supabase/server';
import { createFakeAdminDb, err, ok, pgError, type Caller, type FakeAdminDb } from '../../fixtures/fake-admin-db';

vi.mock('server-only', () => ({}));

const pricing = (await import('@/server/services/admin-pricing')) as unknown as Record<string, unknown>;
const { AppError } = await import('@/server/http/errors');

type Fn = (...a: unknown[]) => Promise<Record<string, unknown>>;
const call = (name: string): Fn => {
  const f = pricing[name];
  if (typeof f !== 'function') throw new Error(`missing export ${name}`);
  return f as Fn;
};

const SA: Caller = { userId: '10000000-0000-4000-8000-000000000001', roles: ['store_admin'] };
const SA2 = '10000000-0000-4000-8000-000000000009';
const CAT = 'c1000000-0000-4000-8000-000000000001';
const V = (i: number) => `f0000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

function setup() {
  const fake = createFakeAdminDb({}, { caller: SA });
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

const previewRow = (i: number, over: Record<string, unknown> = {}) => ({
  variant_id: V(i),
  sku: `TST-BP-${i}`,
  label: '1 kg',
  product_id: 'c0000000-0000-4000-8000-000000000001',
  product_name: 'Brass kuthu vilakku',
  variant_is_active: true,
  old_price_paise: 4950,
  new_price_paise: 5400,
  old_mrp_paise: 6000,
  new_mrp_paise: 6000,
  changed: true,
  error_code: null,
  total_count: 3,
  ...over,
});

// ============================================================================================ preview

describe('AC-17 previewBulkPrices → rpc bulk_price_preview', () => {
  it('AC-17 no rule (step 1 selection): null mode/value, apply_to_mrp false; empty filter → nulls; one rpc; no table access', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok([]));
    await call('previewBulkPrices')(db, {}, null);
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['bulk_price_preview']);
    expect(args(fake)[0]).toEqual({ p_q: null, p_category_id: null, p_active: null, p_mode: null, p_value: null, p_apply_to_mrp: false });
    expect(fake.calls).toEqual([]);
  });

  it.each([
    [{ status: 'active' }, true],
    [{ status: 'inactive' }, false],
    [{}, null],
  ])('AC-17 filter %j → p_active %s', async (filter, active) => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok([]));
    await call('previewBulkPrices')(db, filter, null);
    expect(args(fake)[0]?.p_active).toBe(active);
  });

  it('AC-17 q and category pass through', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok([]));
    await call('previewBulkPrices')(db, { q: 'lamp', category: CAT }, null);
    expect(args(fake)[0]).toMatchObject({ p_q: 'lamp', p_category_id: CAT });
  });

  it.each([
    [{ mode: 'percent', direction: 'up', value: '10', applyToMrp: false }, 'percent', 1000, false],
    [{ mode: 'percent', direction: 'down', value: '12.5', applyToMrp: true }, 'percent', -1250, true],
    [{ mode: 'amount', direction: 'up', value: '1,500', applyToMrp: true }, 'amount', 150000, true],
    [{ mode: 'amount', direction: 'down', value: '10', applyToMrp: false }, 'amount', -1000, false],
    [{ mode: 'set', value: '99', applyToMrp: false }, 'set', 9900, false],
  ])('AC-18 / FR-7 rule %j → p_mode %s, p_value %i, p_apply_to_mrp %s', async (rule, mode, value, mrp) => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok([]));
    await call('previewBulkPrices')(db, { category: CAT }, rule);
    expect(args(fake)[0]).toEqual({ p_q: null, p_category_id: CAT, p_active: null, p_mode: mode, p_value: value, p_apply_to_mrp: mrp });
  });

  it('AC-17 / AC-20 rows mapped in order; total, invalidCount and changedCount', async () => {
    const { fake, db } = setup();
    fake.respond(
      'bulk_price_preview',
      ok([
        previewRow(1, { total_count: 4 }),
        previewRow(2, { total_count: 4, new_price_paise: 4950, changed: false }),
        previewRow(3, { total_count: 4, new_price_paise: 6600, error_code: 'PRICE_ABOVE_MRP', variant_is_active: false }),
        previewRow(4, { total_count: 4, new_price_paise: 0, error_code: 'PRICE_NOT_POSITIVE' }),
      ]),
    );
    const out = await call('previewBulkPrices')(db, {}, { mode: 'percent', direction: 'up', value: '10', applyToMrp: false });
    expect(out.total).toBe(4);
    expect(out.invalidCount).toBe(2);
    expect(out.changedCount).toBe(1);
    const rows = out.rows as Record<string, unknown>[];
    expect(rows.map((r) => r.sku)).toEqual(['TST-BP-1', 'TST-BP-2', 'TST-BP-3', 'TST-BP-4']);
    expect(rows[0]).toEqual({
      variantId: V(1),
      sku: 'TST-BP-1',
      label: '1 kg',
      productId: 'c0000000-0000-4000-8000-000000000001',
      productName: 'Brass kuthu vilakku',
      variantIsActive: true,
      oldPricePaise: 4950,
      newPricePaise: 5400,
      oldMrpPaise: 6000,
      newMrpPaise: 6000,
      changed: true,
      errorCode: null,
    });
    expect(rows[2]).toMatchObject({ variantIsActive: false, errorCode: 'PRICE_ABOVE_MRP' });
  });

  it('AC-17 0 matches → zeros', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok([]));
    expect(await call('previewBulkPrices')(db, { q: 'nothing-matches' }, null)).toEqual({ rows: [], total: 0, invalidCount: 0, changedCount: 0 });
  });

  it('AC-17 { data: null } → zeros (never throws)', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', ok(null));
    expect(await call('previewBulkPrices')(db, {}, null)).toEqual({ rows: [], total: 0, invalidCount: 0, changedCount: 0 });
  });

  it.each([
    ['P0001', 'BULK_TOO_MANY', '{"count":501,"max":500}', 'BULK_TOO_MANY'],
    ['P0001', 'INVALID_PRICE_RULE', null, 'VALIDATION_FAILED'],
    ['22023', 'INVALID_QUERY', null, 'VALIDATION_FAILED'],
    ['42501', 'FORBIDDEN', null, 'FORBIDDEN'],
  ])('AC-17 %s %s → AppError %s', async (code, message, details, expected) => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', err(pgError(code, message, details)));
    const e = await caught(call('previewBulkPrices')(db, {}, null));
    expect(e).toBeInstanceOf(AppError);
    expect((e as InstanceType<typeof AppError>).code).toBe(expected);
  });

  it('AC-17 BULK_TOO_MANY keeps { count, max } for the page', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_preview', err(pgError('P0001', 'BULK_TOO_MANY', '{"count":612,"max":500}')));
    const e = (await caught(call('previewBulkPrices')(db, {}, null))) as InstanceType<typeof AppError>;
    expect(e.details).toMatchObject({ count: 612, max: 500 });
  });
});

// ============================================================================================ apply

const applyRow = (i: number, over: Record<string, unknown> = {}) => ({
  variant_id: V(i),
  sku: `TST-BP-${i}`,
  old_price_paise: 4950,
  new_price_paise: 5400,
  old_mrp_paise: 6000,
  new_mrp_paise: 6000,
  changed: true,
  replayed: false,
  ...over,
});

const INPUT = {
  rule: { mode: 'percent', direction: 'up', value: '10', applyToMrp: true },
  rows: [
    { variantId: V(1), expectedPricePaise: 4950, expectedMrpPaise: 6000 },
    { variantId: V(2), expectedPricePaise: 100, expectedMrpPaise: 200 },
    { variantId: V(3), expectedPricePaise: 12000, expectedMrpPaise: 15000 },
  ],
  idempotencyKey: KEY,
};

describe('AC-21 / AC-24 / FR-7 applyBulkPrices → rpc bulk_price_apply', () => {
  it('FR-7 one rpc with exactly the rule, the ids and the EXPECTED values, plus the batch id; no table access', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', ok([applyRow(1), applyRow(2, { changed: false }), applyRow(3)]));
    await call('applyBulkPrices')(db, SA.userId, INPUT);
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['bulk_price_apply']);
    expect(args(fake)[0]).toEqual({
      p_mode: 'percent',
      p_value: 1000,
      p_apply_to_mrp: true,
      p_variant_ids: [V(1), V(2), V(3)],
      p_expected_price_paise: [4950, 100, 12000],
      p_expected_mrp_paise: [6000, 200, 15000],
      p_batch_id: idFromKey(SA.userId ?? '', KEY),
    });
    expect(Object.keys(args(fake)[0] ?? {}).sort()).toEqual(
      ['p_apply_to_mrp', 'p_batch_id', 'p_expected_mrp_paise', 'p_expected_price_paise', 'p_mode', 'p_value', 'p_variant_ids'],
    );
    expect(fake.calls).toEqual([]);
  });

  it('AC-21 result: batchId, changed and unchanged counts, replayed false', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', ok([applyRow(1), applyRow(2, { changed: false }), applyRow(3)]));
    expect(await call('applyBulkPrices')(db, SA.userId, INPUT)).toEqual({
      batchId: idFromKey(SA.userId ?? '', KEY),
      changed: 2,
      unchanged: 1,
      replayed: false,
    });
  });

  it('AC-24 a replay → replayed: true (from the first row)', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', ok([applyRow(1, { replayed: true }), applyRow(2, { replayed: true, changed: false }), applyRow(3, { replayed: true })]));
    expect(await call('applyBulkPrices')(db, SA.userId, INPUT)).toMatchObject({ replayed: true, changed: 2, unchanged: 1 });
  });

  it('AC-24 batchId = idFromKey(userId, key): stable per user and key, distinct per user and per key', async () => {
    const ids: string[] = [];
    for (const [user, key] of [
      [SA.userId, KEY],
      [SA.userId, KEY],
      [SA2, KEY],
      [SA.userId, 'another-key'],
    ] as const) {
      const { fake, db } = setup();
      fake.respond('bulk_price_apply', ok([applyRow(1)]));
      const out = await call('applyBulkPrices')(db, user, { ...INPUT, idempotencyKey: key });
      expect(out.batchId).toBe(idFromKey(user ?? '', key));
      expect(args(fake)[0]?.p_batch_id).toBe(out.batchId);
      ids.push(String(out.batchId));
    }
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('D4 set rule → unsigned paise, apply_to_mrp false', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', ok([applyRow(1)]));
    await call('applyBulkPrices')(db, SA.userId, { ...INPUT, rule: { mode: 'set', value: '10,00,000', applyToMrp: false } });
    expect(args(fake)[0]).toMatchObject({ p_mode: 'set', p_value: 100000000, p_apply_to_mrp: false });
  });

  it('AC-21 no row → throws (never reports a batch it cannot see)', async () => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', ok([]));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await caught(call('applyBulkPrices')(db, SA.userId, INPUT))).toBeInstanceOf(AppError);
  });

  it.each([
    ['P0001', 'PRICES_CHANGED', `{"variant_ids":["${V(2)}"]}`, 'CONFLICT'],
    ['P0001', 'BULK_PRICE_INVALID', `{"rows":[{"variant_id":"${V(1)}","sku":"TST-BP-1","code":"PRICE_ABOVE_MRP"}]}`, 'BULK_PRICE_INVALID'],
    ['P0001', 'BULK_TOO_MANY', '{"count":501,"max":500}', 'BULK_TOO_MANY'],
    ['P0001', 'INVALID_SELECTION', null, 'VALIDATION_FAILED'],
    ['P0001', 'IDEMPOTENCY_CONFLICT', null, 'IDEMPOTENCY_CONFLICT'],
    ['P0001', 'VARIANT_UNAVAILABLE', `{"variant_ids":["${V(3)}"]}`, 'VARIANT_UNAVAILABLE'],
    ['42501', 'FORBIDDEN', null, 'FORBIDDEN'],
  ])('AC-21/22/24 %s %s → AppError %s via fromAdminPostgrest', async (code, message, details, expected) => {
    const { fake, db } = setup();
    fake.respond('bulk_price_apply', err(pgError(code, message, details)));
    const e = await caught(call('applyBulkPrices')(db, SA.userId, INPUT));
    expect(e).toBeInstanceOf(AppError);
    expect((e as InstanceType<typeof AppError>).code).toBe(expected);
  });

  it('AC-22 PRICES_CHANGED keeps the ids; AC-21 BULK_PRICE_INVALID keeps the rows', async () => {
    const a = setup();
    a.fake.respond('bulk_price_apply', err(pgError('P0001', 'PRICES_CHANGED', `{"variant_ids":["${V(2)}","${V(3)}"]}`)));
    expect(((await caught(call('applyBulkPrices')(a.db, SA.userId, INPUT))) as InstanceType<typeof AppError>).details).toMatchObject({
      variantIds: [V(2), V(3)],
    });
    const b = setup();
    b.fake.respond(
      'bulk_price_apply',
      err(pgError('P0001', 'BULK_PRICE_INVALID', `{"rows":[{"variant_id":"${V(1)}","sku":"TST-BP-1","code":"PRICE_ABOVE_MRP"}]}`)),
    );
    expect(((await caught(call('applyBulkPrices')(b.db, SA.userId, INPUT))) as InstanceType<typeof AppError>).details).toMatchObject({
      rows: [{ variantId: V(1), sku: 'TST-BP-1', code: 'PRICE_ABOVE_MRP' }],
    });
  });
});
