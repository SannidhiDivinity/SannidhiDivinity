// 03b step 14 — server actions adjustStockAction and applyBulkPricesAction (spec Part A AC-1, AC-2, AC-4–AC-6, AC-19,
// AC-21, AC-22, AC-24, AC-28, FR-1, FR-3, FR-5, NFR-S1, §5.2; C21, C22, C23; plan P1, P2, P3, step 14;
// Part C rows AC-6, AC-19, AC-28, FR-3 and §5 negative control "parse before requireActionRole").
// The Supabase client is mocked so the REAL requireActionRole runs (roles from staff_roles on every call); the
// services are mocked (stock-ops-service.test.ts and admin-pricing-service.test.ts cover them). run-action.ts is
// unchanged (P3): it revalidates string paths that start with /admin/ only.
//
// Contract:
//   '@/app/admin/inventory/actions' adjustStockAction(prev, fd): Promise<ActionResult<{ onHand; reserved; available; replayed }>>
//     runAction('write.stock', …): SA and IO pass; FO, PC, PR, customer → FORBIDDEN; anon → UNAUTHENTICATED; refused
//     BEFORE the form is read (an empty / malformed body still gets FORBIDDEN), no service call, nothing revalidated.
//     Fields variantId, direction, quantity, reasonCode, note, expectedOnHand, idempotencyKey → AdjustInput, with a
//     blank quantity / expectedOnHand passed as NaN (C22: refused on that field, never read as 0).
//     → ONE stock.adjustStock(db, { variantId, delta, reasonCode, note, expectedOnHand, idempotencyKey }) with the
//       caller's client; delta = direction 'up' ? quantity : −quantity; note trimmed or null.
//     Success revalidates EXACTLY: /admin/inventory, /admin/inventory/low-stock, /admin/inventory/variants/<id>/adjust,
//       …/history, …/receive, /admin/catalogue (P3; never /admin, never a storefront path; a replay is a success).
//   '@/app/admin/catalogue/actions' applyBulkPricesAction(prev, fd): Promise<ActionResult<{ batchId; changed; unchanged; replayed }>>
//     runAction('write.catalogue', …): SA only; IO, FO, PC, PR, customer → FORBIDDEN; anon → UNAUTHENTICATED; before parse.
//     Fields mode, direction, value, applyToMrp ('1' → true; absent or any other value → false, P2), row (repeated,
//       "<uuid>:<pricePaise>:<mrpPaise>", parseApplyRows; a bad or missing row → VALIDATION_FAILED on field row/rows),
//       idempotencyKey. Rule errors are reported on the rule's own fields (value, direction, mode, applyToMrp).
//     → ONE pricing.applyBulkPrices(db, userId, { rule, rows, idempotencyKey }).
//     Success revalidates EXACTLY /admin/catalogue and /admin/catalogue/prices.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ claims: null as null | { sub: string; email?: string }, roles: [] as string[], roleReads: 0 }));
const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));
const stockSvc = vi.hoisted(() => ({ adjustStock: vi.fn(), receiveStock: vi.fn() }));
const pricingSvc = vi.hoisted(() => ({ applyBulkPrices: vi.fn(), previewBulkPrices: vi.fn() }));

function rolesQuery() {
  state.roleReads += 1;
  const result = { data: state.roles.map((role) => ({ role })), error: null };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/stock', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), ...stockSvc }));
vi.mock('@/server/services/admin-pricing', () => pricingSvc);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  }),
  forbidden: vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  }),
  notFound: vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })),
}));

const { revalidatePath, revalidateTag } = await import('next/cache');
const { redirect, forbidden } = await import('next/navigation');
const inventoryActions = (await import('@/app/admin/inventory/actions')) as unknown as Record<string, unknown>;
const catalogueActions = (await import('@/app/admin/catalogue/actions')) as unknown as Record<string, unknown>;

type Action = (prev: unknown, fd: FormData) => Promise<Record<string, unknown>>;
function action(mod: Record<string, unknown>, name: string): Action {
  const fn = mod[name];
  if (typeof fn !== 'function') throw new Error(`missing export ${name}`);
  return fn as Action;
}
const adjust = (fd: FormData) => action(inventoryActions, 'adjustStockAction')(null, fd);
const apply = (fd: FormData) => action(catalogueActions, 'applyBulkPricesAction')(null, fd);

const IO_USER = { sub: '10000000-0000-4000-8000-000000000003', email: 'e2e-inventory-operator@sannidhi.test' };
const SA_USER = { sub: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' };
const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const V2 = 'a2500000-0000-4000-8000-000000000022';
const KEY = '0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70';

const ADJUST_FIELDS = {
  variantId: VARIANT,
  direction: 'down',
  quantity: '5',
  reasonCode: 'expired',
  note: '',
  expectedOnHand: '12',
  idempotencyKey: KEY,
};
const FIGURES = { onHand: 7, reserved: 2, available: 5, replayed: false };
const ADJUST_PATHS = [
  '/admin/inventory',
  '/admin/inventory/low-stock',
  `/admin/inventory/variants/${VARIANT}/adjust`,
  `/admin/inventory/variants/${VARIANT}/history`,
  `/admin/inventory/variants/${VARIANT}/receive`,
  '/admin/catalogue',
];

const BULK_FIELDS: [string, string][] = [
  ['mode', 'percent'],
  ['direction', 'up'],
  ['value', '10'],
  ['row', `${VARIANT}:4950:6000`],
  ['row', `${V2}:100:200`],
  ['idempotencyKey', KEY],
];
const BATCH = { batchId: 'b1000000-0000-5000-8000-000000000001', changed: 2, unchanged: 0, replayed: false };
const BULK_PATHS = ['/admin/catalogue', '/admin/catalogue/prices'];

function form(fields: Record<string, string> | [string, string][]): FormData {
  const fd = new FormData();
  for (const [k, v] of Array.isArray(fields) ? fields : Object.entries(fields)) fd.append(k, v);
  return fd;
}
const withField = (fields: [string, string][], key: string, value: string | null) => {
  const out = fields.filter(([k]) => k !== key);
  return value === null ? out : [...out, [key, value] as [string, string]];
};
function as(claims: typeof state.claims, roles: string[]) {
  state.claims = claims;
  state.roles = roles;
}
const revalidated = () => vi.mocked(revalidatePath).mock.calls.map((a) => a[0]);
const fieldKeys = (res: Record<string, unknown>) => Object.keys(((res.error as { fieldErrors?: object } | undefined)?.fieldErrors ?? {}) as object);

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.roleReads = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => {
    if (table === 'staff_roles') return rolesQuery();
    throw new Error(`actions must not read ${table} directly`);
  });
  client.rpc.mockImplementation(() => {
    throw new Error('actions must not call rpc directly (the services do)');
  });
  stockSvc.adjustStock.mockImplementation(async () => ({ ...FIGURES }));
  pricingSvc.applyBulkPrices.mockImplementation(async () => ({ ...BATCH }));
});

describe('FR-3 exports', () => {
  it('FR-3 adjustStockAction in inventory/actions; applyBulkPricesAction in catalogue/actions', () => {
    expect(typeof inventoryActions.adjustStockAction).toBe('function');
    expect(typeof inventoryActions.receiveStockAction).toBe('function');
    expect(typeof catalogueActions.applyBulkPricesAction).toBe('function');
  });
});

// ============================================================================================ adjust: roles

describe('AC-28 / NFR-S1 adjustStockAction: write.stock, checked before the form is read', () => {
  it.each([
    ['fulfilment_operator', IO_USER, ['fulfilment_operator'], 'FORBIDDEN'],
    ['priest_coordinator', IO_USER, ['priest_coordinator'], 'FORBIDDEN'],
    ['prohithar', IO_USER, ['prohithar'], 'FORBIDDEN'],
    ['customer (no role)', IO_USER, [], 'FORBIDDEN'],
    ['anon', null, [], 'UNAUTHENTICATED'],
  ] as const)('AC-28 %s → %s on an empty, a malformed and a valid form; no service call; nothing revalidated', async (_n, claims, roles, code) => {
    as(claims, [...roles]);
    for (const fd of [new FormData(), form({ quantity: 'abc', direction: 'sideways', extra: 'x' }), form(ADJUST_FIELDS)]) {
      const res = await adjust(fd);
      expect(res).toEqual({ error: expect.objectContaining({ code }) });
      expect((res.error as { fieldErrors?: unknown }).fieldErrors).toBeUndefined();
    }
    expect(stockSvc.adjustStock).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
  });

  it.each([
    ['store_admin', SA_USER, ['store_admin']],
    ['inventory_operator', IO_USER, ['inventory_operator']],
  ] as const)('AC-1 %s may adjust: one service call with the user-scoped client', async (_n, claims, roles) => {
    as(claims, [...roles]);
    const res = await adjust(form(ADJUST_FIELDS));
    expect(res).toMatchObject({ ok: true, data: FIGURES });
    expect(stockSvc.adjustStock).toHaveBeenCalledTimes(1);
    expect(stockSvc.adjustStock.mock.calls[0]?.[0]).toBe(client);
  });

  it('AC-13 roles are read on every call', async () => {
    as(IO_USER, ['inventory_operator']);
    await adjust(form(ADJUST_FIELDS));
    state.roles = [];
    expect(await adjust(form(ADJUST_FIELDS))).toEqual({ error: expect.objectContaining({ code: 'FORBIDDEN' }) });
    expect(state.roleReads).toBe(2);
    expect(stockSvc.adjustStock).toHaveBeenCalledTimes(1);
  });
});

// ============================================================================================ adjust: parse

describe('AC-1 / AC-2 / AC-6 adjustStockAction input → adjustStock', () => {
  it('AC-1 remove 5 expired → delta −5, note null, expectedOnHand 12, key as sent', async () => {
    as(IO_USER, ['inventory_operator']);
    await adjust(form(ADJUST_FIELDS));
    expect(stockSvc.adjustStock.mock.calls[0]?.[1]).toEqual({
      variantId: VARIANT,
      delta: -5,
      reasonCode: 'expired',
      note: null,
      expectedOnHand: 12,
      idempotencyKey: KEY,
    });
  });

  it('AC-1 add 2 found with a note → delta +2, note trimmed', async () => {
    as(SA_USER, ['store_admin']);
    await adjust(form({ ...ADJUST_FIELDS, direction: 'up', quantity: '2', reasonCode: 'found', note: '  Behind the shelf  ' }));
    expect(stockSvc.adjustStock.mock.calls[0]?.[1]).toEqual({
      variantId: VARIANT,
      delta: 2,
      reasonCode: 'found',
      note: 'Behind the shelf',
      expectedOnHand: 12,
      idempotencyKey: KEY,
    });
  });

  it('AC-5 expectedOnHand 0 is a real figure (sent as 0)', async () => {
    as(IO_USER, ['inventory_operator']);
    await adjust(form({ ...ADJUST_FIELDS, direction: 'up', reasonCode: 'count_correction', expectedOnHand: '0' }));
    expect((stockSvc.adjustStock.mock.calls[0]?.[1] as { expectedOnHand: unknown }).expectedOnHand).toBe(0);
  });

  it('AC-2 no note field at all → null', async () => {
    as(IO_USER, ['inventory_operator']);
    const { note: _n, ...rest } = ADJUST_FIELDS;
    void _n;
    await adjust(form(rest));
    expect((stockSvc.adjustStock.mock.calls[0]?.[1] as { note: unknown }).note).toBeNull();
  });

  it.each([
    [{ quantity: '' }, 'quantity'],
    [{ quantity: '   ' }, 'quantity'],
    [{ quantity: '0' }, 'quantity'],
    [{ quantity: '1.5' }, 'quantity'],
    [{ quantity: '100001' }, 'quantity'],
    [{ expectedOnHand: '' }, 'expectedOnHand'],
    [{ expectedOnHand: '  ' }, 'expectedOnHand'],
    [{ expectedOnHand: '-1' }, 'expectedOnHand'],
    [{ direction: 'up', reasonCode: 'damaged' }, 'reasonCode'],
    [{ direction: 'down', reasonCode: 'found' }, 'reasonCode'],
    [{ reasonCode: 'stolen' }, 'reasonCode'],
    [{ reasonCode: 'other', note: '' }, 'note'],
    [{ note: 'ab' }, 'note'],
    [{ note: 'x'.repeat(201) }, 'note'],
    [{ variantId: 'not-a-uuid' }, 'variantId'],
    [{ direction: 'sideways' }, 'direction'],
    [{ idempotencyKey: '' }, 'idempotencyKey'],
    [{ idempotencyKey: 'k'.repeat(256) }, 'idempotencyKey'],
  ] as const)('AC-2/5/6 %j → VALIDATION_FAILED on %s; no service call; nothing revalidated', async (patch, field) => {
    as(IO_USER, ['inventory_operator']);
    const res = await adjust(form({ ...ADJUST_FIELDS, ...patch }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain(field);
    expect(stockSvc.adjustStock).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('C22 a missing expectedOnHand field is refused (never 0)', async () => {
    as(IO_USER, ['inventory_operator']);
    const { expectedOnHand: _e, ...rest } = ADJUST_FIELDS;
    void _e;
    const res = await adjust(form(rest));
    expect(fieldKeys(res)).toContain('expectedOnHand');
    expect(stockSvc.adjustStock).not.toHaveBeenCalled();
  });

  it('P1 / C21 a non-UUID 1–255-character key is accepted', async () => {
    as(IO_USER, ['inventory_operator']);
    for (const idempotencyKey of ['retry-key-1', 'k', 'k'.repeat(255)]) {
      expect(await adjust(form({ ...ADJUST_FIELDS, idempotencyKey })), idempotencyKey).toMatchObject({ ok: true });
    }
    expect(stockSvc.adjustStock).toHaveBeenCalledTimes(3);
  });

  it('AC-1 boundaries 1 and 100 000', async () => {
    as(IO_USER, ['inventory_operator']);
    expect(await adjust(form({ ...ADJUST_FIELDS, quantity: '1' }))).toMatchObject({ ok: true });
    expect(await adjust(form({ ...ADJUST_FIELDS, direction: 'up', reasonCode: 'count_correction', quantity: '100000' }))).toMatchObject({ ok: true });
    expect((stockSvc.adjustStock.mock.calls[1]?.[1] as { delta: unknown }).delta).toBe(100_000);
  });
});

// ============================================================================================ adjust: results

describe('AC-3 / AC-4 / AC-5 / FR-3 adjustStockAction results and revalidation', () => {
  it('FR-3 / P3 success revalidates exactly the adjust list (never /admin, never the storefront, no tags)', async () => {
    as(IO_USER, ['inventory_operator']);
    await adjust(form(ADJUST_FIELDS));
    expect([...revalidated()].sort()).toEqual([...ADJUST_PATHS].sort());
    expect(revalidated()).toHaveLength(ADJUST_PATHS.length);
    expect(revalidated()).not.toContain('/admin');
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('AC-4 a replay → ok, replayed: true, the server figures, and the same revalidation', async () => {
    as(SA_USER, ['store_admin']);
    stockSvc.adjustStock.mockResolvedValueOnce({ onHand: 7, reserved: 2, available: 5, replayed: true });
    const res = await adjust(form(ADJUST_FIELDS));
    expect(res).toMatchObject({ ok: true, replayed: true, data: { onHand: 7, reserved: 2, available: 5, replayed: true } });
    expect([...revalidated()].sort()).toEqual([...ADJUST_PATHS].sort());
  });

  it('AC-3 ADJUST_BELOW_RESERVED → code, field quantity and the figures; nothing revalidated', async () => {
    as(IO_USER, ['inventory_operator']);
    stockSvc.adjustStock.mockRejectedValueOnce({ code: 'P0001', message: 'ADJUST_BELOW_RESERVED', details: '{"on_hand":10,"reserved":8,"max_decrease":2}', hint: null });
    const res = await adjust(form(ADJUST_FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'ADJUST_BELOW_RESERVED', details: { onHand: 10, reserved: 8, maxDecrease: 2 } }) });
    expect(fieldKeys(res)).toContain('quantity');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('AC-5 STOCK_CHANGED → CONFLICT with the current figures; nothing revalidated', async () => {
    as(IO_USER, ['inventory_operator']);
    stockSvc.adjustStock.mockRejectedValueOnce({ code: 'P0001', message: 'STOCK_CHANGED', details: '{"on_hand":16,"reserved":2,"available":14}', hint: null });
    const res = await adjust(form(ADJUST_FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'CONFLICT', details: { onHand: 16, reserved: 2, available: 14 } }) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'P0001', message: 'IDEMPOTENCY_CONFLICT', details: null, hint: null }, 'IDEMPOTENCY_CONFLICT'],
    [{ code: 'P0001', message: 'VARIANT_UNAVAILABLE', details: `{"variant_ids":["${VARIANT}"]}`, hint: null }, 'VARIANT_UNAVAILABLE'],
    [{ code: 'P0001', message: 'INVALID_ADJUST_REASON', details: null, hint: null }, 'VALIDATION_FAILED'],
    [{ code: '42501', message: 'FORBIDDEN', details: null, hint: null }, 'FORBIDDEN'],
  ] as const)('AC-4/6 service error %j → %s', async (error, code) => {
    as(IO_USER, ['inventory_operator']);
    stockSvc.adjustStock.mockRejectedValueOnce(error);
    expect(await adjust(form(ADJUST_FIELDS))).toEqual({ error: expect.objectContaining({ code }) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('FR-3 never throws: an unexpected error → INTERNAL, raw text never returned', async () => {
    as(IO_USER, ['inventory_operator']);
    stockSvc.adjustStock.mockRejectedValueOnce(new Error('connection reset: secret'));
    const res = await adjust(form(ADJUST_FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'INTERNAL' }) });
    expect(JSON.stringify(res)).not.toContain('secret');
  });
});

// ============================================================================================ bulk: roles

describe('AC-28 / AC-16 applyBulkPricesAction: write.catalogue (SA only), checked before the form is read', () => {
  it.each([
    ['inventory_operator', IO_USER, ['inventory_operator'], 'FORBIDDEN'],
    ['fulfilment_operator', IO_USER, ['fulfilment_operator'], 'FORBIDDEN'],
    ['priest_coordinator', IO_USER, ['priest_coordinator'], 'FORBIDDEN'],
    ['prohithar', IO_USER, ['prohithar'], 'FORBIDDEN'],
    ['customer (no role)', IO_USER, [], 'FORBIDDEN'],
    ['anon', null, [], 'UNAUTHENTICATED'],
  ] as const)('AC-28 %s → %s on an empty, a malformed and a valid form; no service call', async (_n, claims, roles, code) => {
    as(claims, [...roles]);
    for (const fd of [new FormData(), form([['row', 'garbage'], ['mode', 'x'], ['applyToMrp', 'false']]), form(BULK_FIELDS)]) {
      const res = await apply(fd);
      expect(res).toEqual({ error: expect.objectContaining({ code }) });
      expect((res.error as { fieldErrors?: unknown }).fieldErrors).toBeUndefined();
    }
    expect(pricingSvc.applyBulkPrices).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('AC-21 store_admin → one applyBulkPrices(db, userId, input) with the user-scoped client', async () => {
    as(SA_USER, ['store_admin']);
    const res = await apply(form(BULK_FIELDS));
    expect(res).toMatchObject({ ok: true, data: BATCH });
    expect(pricingSvc.applyBulkPrices).toHaveBeenCalledTimes(1);
    const [db, userId, input] = pricingSvc.applyBulkPrices.mock.calls[0] ?? [];
    expect(db).toBe(client);
    expect(userId).toBe(SA_USER.sub);
    expect(input).toEqual({
      rule: { mode: 'percent', direction: 'up', value: '10', applyToMrp: false },
      rows: [
        { variantId: VARIANT, expectedPricePaise: 4950, expectedMrpPaise: 6000 },
        { variantId: V2, expectedPricePaise: 100, expectedMrpPaise: 200 },
      ],
      idempotencyKey: KEY,
    });
  });
});

// ============================================================================================ bulk: parse

describe('AC-19 / P2 applyToMrp: only "1" is true', () => {
  it.each([
    ['1', true],
    ['true', false],
    ['false', false],
    ['0', false],
    ['', false],
    ['on', false],
    [null, false],
  ] as const)('P2 applyToMrp %j → %s', async (value, expected) => {
    as(SA_USER, ['store_admin']);
    const res = await apply(form(withField(BULK_FIELDS, 'applyToMrp', value)));
    expect(res).toMatchObject({ ok: true });
    expect((pricingSvc.applyBulkPrices.mock.calls[0]?.[2] as { rule: { applyToMrp: unknown } }).rule.applyToMrp).toBe(expected);
  });

  it('D4 / AC-19 set + applyToMrp "1" → VALIDATION_FAILED on applyToMrp; no service call', async () => {
    as(SA_USER, ['store_admin']);
    const fields = withField(withField(withField(BULK_FIELDS, 'mode', 'set'), 'direction', null), 'value', '99');
    const res = await apply(form(withField(fields, 'applyToMrp', '1')));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain('applyToMrp');
    expect(pricingSvc.applyBulkPrices).not.toHaveBeenCalled();
  });

  it('AC-18 set without a direction and without the tick → accepted', async () => {
    as(SA_USER, ['store_admin']);
    const fields = withField(withField(withField(BULK_FIELDS, 'mode', 'set'), 'direction', null), 'value', '10,00,000');
    expect(await apply(form(fields))).toMatchObject({ ok: true });
    expect((pricingSvc.applyBulkPrices.mock.calls[0]?.[2] as { rule: unknown }).rule).toMatchObject({ mode: 'set', value: '10,00,000', applyToMrp: false });
  });
});

describe('AC-18 / AC-22 applyBulkPricesAction validation', () => {
  it.each([
    ['value', '150', 'value'],
    ['value', '1.25', 'value'],
    ['value', '', 'value'],
    ['mode', 'discount', 'mode'],
    ['direction', 'sideways', 'direction'],
    ['idempotencyKey', '', 'idempotencyKey'],
  ] as const)('AC-18 %s=%j → VALIDATION_FAILED on %s; no service call', async (key, value, fieldName) => {
    as(SA_USER, ['store_admin']);
    const res = await apply(form(withField(BULK_FIELDS, key, value)));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain(fieldName);
    expect(pricingSvc.applyBulkPrices).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    [`${VARIANT}:4950`],
    [`${VARIANT}:49.50:6000`],
    ['not-a-uuid:4950:6000'],
    [`${VARIANT}:-1:6000`],
    [''],
  ])('AC-22 a malformed row %j → VALIDATION_FAILED on row; no service call', async (bad) => {
    as(SA_USER, ['store_admin']);
    const res = await apply(form([...BULK_FIELDS, ['row', bad]]));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res).some((k) => /^rows?$/.test(k))).toBe(true);
    expect(pricingSvc.applyBulkPrices).not.toHaveBeenCalled();
  });

  it('AC-22 no row at all, and 501 rows → VALIDATION_FAILED on row/rows; 500 rows accepted', async () => {
    as(SA_USER, ['store_admin']);
    const noRows = await apply(form(BULK_FIELDS.filter(([k]) => k !== 'row')));
    expect(noRows).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(noRows).some((k) => /^rows?$/.test(k))).toBe(true);

    const id = (i: number) => `a2500000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const many = (n: number) => [...BULK_FIELDS.filter(([k]) => k !== 'row'), ...Array.from({ length: n }, (_, i) => ['row', `${id(i)}:100:200`] as [string, string])];
    const tooMany = await apply(form(many(501)));
    expect(tooMany).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(tooMany).some((k) => /^rows?$/.test(k))).toBe(true);
    expect(pricingSvc.applyBulkPrices).not.toHaveBeenCalled();

    expect(await apply(form(many(500)))).toMatchObject({ ok: true });
    expect(((pricingSvc.applyBulkPrices.mock.calls[0]?.[2] as { rows: unknown[] }).rows).length).toBe(500);
  });

  it('P1 a non-UUID key is accepted', async () => {
    as(SA_USER, ['store_admin']);
    expect(await apply(form(withField(BULK_FIELDS, 'idempotencyKey', 'batch-key-1')))).toMatchObject({ ok: true });
  });
});

describe('AC-21 / AC-22 / AC-24 / FR-3 applyBulkPricesAction results and revalidation', () => {
  it('FR-3 / P3 success revalidates exactly /admin/catalogue and /admin/catalogue/prices', async () => {
    as(SA_USER, ['store_admin']);
    await apply(form(BULK_FIELDS));
    expect([...revalidated()].sort()).toEqual([...BULK_PATHS].sort());
    expect(revalidated()).toHaveLength(2);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('AC-24 a replay → ok, replayed: true, same revalidation', async () => {
    as(SA_USER, ['store_admin']);
    pricingSvc.applyBulkPrices.mockResolvedValueOnce({ ...BATCH, replayed: true });
    expect(await apply(form(BULK_FIELDS))).toMatchObject({ ok: true, replayed: true });
    expect([...revalidated()].sort()).toEqual([...BULK_PATHS].sort());
  });

  it.each([
    [{ code: 'P0001', message: 'PRICES_CHANGED', details: `{"variant_ids":["${V2}"]}`, hint: null }, 'CONFLICT', { variantIds: [V2] }],
    [
      { code: 'P0001', message: 'BULK_PRICE_INVALID', details: `{"rows":[{"variant_id":"${VARIANT}","sku":"TST-BP-1","code":"PRICE_ABOVE_MRP"}]}`, hint: null },
      'BULK_PRICE_INVALID',
      { rows: [{ variantId: VARIANT, sku: 'TST-BP-1', code: 'PRICE_ABOVE_MRP' }] },
    ],
    [{ code: 'P0001', message: 'BULK_TOO_MANY', details: '{"count":501,"max":500}', hint: null }, 'BULK_TOO_MANY', { count: 501, max: 500 }],
    [{ code: 'P0001', message: 'IDEMPOTENCY_CONFLICT', details: null, hint: null }, 'IDEMPOTENCY_CONFLICT', undefined],
  ] as const)('AC-21/22/24 service error %j → %s; nothing revalidated', async (error, code, details) => {
    as(SA_USER, ['store_admin']);
    pricingSvc.applyBulkPrices.mockRejectedValueOnce(error);
    const res = await apply(form(BULK_FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code }) });
    if (details) expect((res.error as { details?: unknown }).details).toEqual(details);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
