// 03a step 13 — inventory server action (spec Part A AC-21, AC-22, AC-23, AC-25, FR-1, FR-3, FR-4, §5.2
// ReceiveInput; C7, C16; Part C rows AC-21, AC-22, AC-23, AC-25 and §5 negative control "parse before
// requireActionRole"). The Supabase client is mocked so the REAL requireActionRole('write.stock') runs; the stock
// service is mocked (tests/unit/server/stock-service.test.ts covers it).
//
// Contract ('@/app/admin/inventory/actions', 'use server'). Every export is an async server action
//   (prev: unknown, formData: FormData) => Promise<ActionResult<T>>
//   receiveStockAction  fields variantId, quantity, note, reference (optional; blank → null), idempotencyKey
//     1. requireActionRole('write.stock') FIRST: store_admin and inventory_operator pass; fulfilment_operator,
//        priest_coordinator, prohithar, customer → { error: { code: 'FORBIDDEN' } }; anon → UNAUTHENTICATED;
//        refused before the form is parsed, no service call (AC-25);
//     2. ReceiveInput (Zod) → VALIDATION_FAILED with fieldErrors on quantity / note / reference / variantId /
//        idempotencyKey (form field names), no service call;
//     3. ONE stock.receiveStock(db, ReceiveInput) with the caller's user-scoped client (FR-1);
//     4. → { ok: true, data: { onHand, reserved, available, replayed }, replayed } (the server's figures);
//        service errors via toActionError (AC-23 field codes, IDEMPOTENCY_CONFLICT, VARIANT_UNAVAILABLE, INTERNAL);
//        never throws, never redirects;
//     5. on success revalidatePath only for /admin/ paths (never the storefront, never revalidateTag).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ claims: null as null | { sub: string; email?: string }, roles: [] as string[], roleReads: 0 }));
const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));
const stockSvc = vi.hoisted(() => ({ receiveStock: vi.fn(), searchVariantsForStock: vi.fn() }));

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
const { redirect } = await import('next/navigation');
const actions = (await import('@/app/admin/inventory/actions')) as unknown as Record<string, unknown>;
const { messages } = await import('@/lib/i18n/messages/en');

const USER = { sub: '10000000-0000-4000-8000-000000000003', email: 'e2e-inventory-operator@sannidhi.test' };
const VARIANT = 'a2500000-0000-4000-8000-000000000021';
const KEY = '0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70';
const FIELDS = { variantId: VARIANT, quantity: '12', note: 'Delivery from supplier', reference: 'INV-TEST-0001', idempotencyKey: KEY };
const FIGURES = { onHand: 19, reserved: 2, available: 17, replayed: false };

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}
function receive(fd: FormData): Promise<Record<string, unknown>> {
  const fn = actions.receiveStockAction;
  if (typeof fn !== 'function') throw new Error('missing export receiveStockAction');
  return (fn as (prev: unknown, fd: FormData) => Promise<Record<string, unknown>>)(null, fd);
}
function as(claims: typeof state.claims, roles: string[]) {
  state.claims = claims;
  state.roles = roles;
}
const exported = () => Object.entries(actions).filter(([, v]) => typeof v === 'function').map(([k]) => k);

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
    throw new Error('actions must not call rpc directly (the stock service does)');
  });
  stockSvc.receiveStock.mockImplementation(async () => ({ ...FIGURES }));
});

describe('FR-3 inventory actions module', () => {
  it('FR-3 exports receiveStockAction', () => {
    expect(typeof actions.receiveStockAction).toBe('function');
  });
});

describe('AC-25 receiveStockAction: store_admin and inventory_operator only, checked before parsing', () => {
  const REFUSED = [
    ['fulfilment_operator', USER, ['fulfilment_operator'], 'FORBIDDEN'],
    ['priest_coordinator', USER, ['priest_coordinator'], 'FORBIDDEN'],
    ['prohithar', USER, ['prohithar'], 'FORBIDDEN'],
    ['customer (no role)', USER, [], 'FORBIDDEN'],
    ['anon', null, [], 'UNAUTHENTICATED'],
  ] as const;

  it.each(REFUSED)('AC-25 %s → %s on an empty AND on a valid form; every export refuses; no service call', async (_n, claims, roles, code) => {
    as(claims, [...roles]);
    expect(exported()).toContain('receiveStockAction');
    for (const name of exported()) {
      const fn = actions[name] as (prev: unknown, fd: FormData) => Promise<Record<string, unknown>>;
      const empty = await fn(null, new FormData());
      expect(empty, name).toEqual({ error: expect.objectContaining({ code }) });
      expect((empty.error as { fieldErrors?: unknown }).fieldErrors).toBeUndefined();
    }
    expect(await receive(form(FIELDS))).toEqual({ error: expect.objectContaining({ code }) });
    expect(stockSvc.receiveStock).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([
    ['store_admin', ['store_admin']],
    ['inventory_operator', ['inventory_operator']],
  ] as const)('AC-21 %s may receive: one service call with the user-scoped client', async (_n, roles) => {
    as(USER, [...roles]);
    const res = await receive(form(FIELDS));
    expect(res).toMatchObject({ ok: true, data: FIGURES });
    expect(stockSvc.receiveStock).toHaveBeenCalledTimes(1);
    expect(stockSvc.receiveStock.mock.calls[0]?.[0]).toBe(client);
  });

  it('FR-3 roles are read from staff_roles on every call', async () => {
    as(USER, ['inventory_operator']);
    await receive(form(FIELDS));
    state.roles = [];
    expect(await receive(form(FIELDS))).toEqual({ error: expect.objectContaining({ code: 'FORBIDDEN' }) });
    expect(state.roleReads).toBe(2);
    expect(stockSvc.receiveStock).toHaveBeenCalledTimes(1);
  });
});

describe('AC-21 / AC-23 receiveStockAction: Zod, then exactly one service call', () => {
  it('AC-21 the parsed ReceiveInput is passed as is (quantity a number, note trimmed, reference kept)', async () => {
    as(USER, ['inventory_operator']);
    await receive(form({ ...FIELDS, note: '  Delivery from supplier  ' }));
    expect(stockSvc.receiveStock.mock.calls[0]?.[1]).toEqual({
      variantId: VARIANT,
      quantity: 12,
      note: 'Delivery from supplier',
      reference: 'INV-TEST-0001',
      idempotencyKey: KEY,
    });
  });

  it.each([[''], ['   ']])('AC-21 a blank supplier reference %j → null', async (reference) => {
    as(USER, ['store_admin']);
    await receive(form({ ...FIELDS, reference }));
    expect((stockSvc.receiveStock.mock.calls[0]?.[1] as { reference: unknown }).reference).toBeNull();
  });

  it('AC-21 no reference field at all → null', async () => {
    as(USER, ['store_admin']);
    const { reference: _r, ...rest } = FIELDS;
    void _r;
    await receive(form(rest));
    expect((stockSvc.receiveStock.mock.calls[0]?.[1] as { reference: unknown }).reference).toBeNull();
  });

  it.each([
    [{ quantity: '0' }, 'quantity'],
    [{ quantity: '100001' }, 'quantity'],
    [{ quantity: '1.5' }, 'quantity'],
    [{ quantity: '' }, 'quantity'],
    [{ note: 'ab' }, 'note'],
    [{ note: 'x'.repeat(201) }, 'note'],
    [{ reference: 'INV 0001' }, 'reference'],
    [{ reference: 'INV/0001' }, 'reference'],
    [{ reference: 'x'.repeat(101) }, 'reference'],
    [{ variantId: 'not-a-uuid' }, 'variantId'],
    [{ idempotencyKey: '' }, 'idempotencyKey'],
  ] as const)('AC-23 %j → VALIDATION_FAILED on %s, no service call', async (patch, field) => {
    as(USER, ['inventory_operator']);
    const res = await receive(form({ ...FIELDS, ...patch }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(Object.keys((res.error as { fieldErrors?: object }).fieldErrors ?? {})).toContain(field);
    expect(stockSvc.receiveStock).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('AC-21 boundaries 1 and 100 000 and a 100-character reference are accepted', async () => {
    as(USER, ['inventory_operator']);
    for (const patch of [{ quantity: '1' }, { quantity: '100000' }, { reference: 'A'.repeat(100) }, { note: 'abc' }]) {
      expect(await receive(form({ ...FIELDS, ...patch }))).toMatchObject({ ok: true });
    }
    expect(stockSvc.receiveStock).toHaveBeenCalledTimes(4);
  });
});

describe('AC-22 / AC-23 receiveStockAction results', () => {
  it('AC-22 a replay → ok with replayed: true and the server figures', async () => {
    as(USER, ['store_admin']);
    stockSvc.receiveStock.mockResolvedValueOnce({ onHand: 15, reserved: 0, available: 15, replayed: true });
    const res = await receive(form(FIELDS));
    expect(res).toMatchObject({ ok: true, replayed: true, data: { onHand: 15, reserved: 0, available: 15, replayed: true } });
  });

  it.each([
    [{ code: 'P0001', message: 'INVALID_QUANTITY', details: null, hint: null }, 'VALIDATION_FAILED', { quantity: [messages.adminInventory.errors.quantity] }],
    [{ code: 'P0001', message: 'INVALID_REASON', details: null, hint: null }, 'VALIDATION_FAILED', { note: [messages.adminInventory.errors.note] }],
    [{ code: 'P0001', message: 'INVALID_REFERENCE', details: null, hint: null }, 'VALIDATION_FAILED', { reference: [messages.adminInventory.errors.reference] }],
    [{ code: 'P0001', message: 'IDEMPOTENCY_CONFLICT', details: null, hint: null }, 'IDEMPOTENCY_CONFLICT', undefined],
    [{ code: 'P0001', message: 'VARIANT_UNAVAILABLE', details: `{"variant_ids":["${VARIANT}"]}`, hint: null }, 'VARIANT_UNAVAILABLE', undefined],
    [{ code: '42501', message: 'FORBIDDEN', details: null, hint: null }, 'FORBIDDEN', undefined],
  ] as const)('AC-23 service error %j → %s', async (error, code, fieldErrors) => {
    as(USER, ['inventory_operator']);
    stockSvc.receiveStock.mockRejectedValueOnce(error);
    const res = await receive(form(FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code }) });
    if (fieldErrors) expect((res.error as { fieldErrors?: unknown }).fieldErrors).toEqual(fieldErrors);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('FR-3 never throws: an unexpected error → INTERNAL, raw text never returned', async () => {
    as(USER, ['inventory_operator']);
    stockSvc.receiveStock.mockRejectedValueOnce(new Error('connection reset: secret'));
    const res = await receive(form(FIELDS));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'INTERNAL', message: messages.api.errors.internal }) });
    expect(JSON.stringify(res)).not.toContain('secret');
  });

  it('FR-3 success revalidates /admin/ paths only', async () => {
    as(USER, ['store_admin']);
    await receive(form(FIELDS));
    const paths = vi.mocked(revalidatePath).mock.calls.map((a) => a[0]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(p).toMatch(/^\/admin\//);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
