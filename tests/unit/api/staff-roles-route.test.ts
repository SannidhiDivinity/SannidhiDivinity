// Step 13 — /api/v1/admin/staff-roles route handlers (spec §5.1, §5.2, NFR-S5, AC-10, AC-11, AC-14,
// AC-16–AC-21, C3, C4). Handlers are imported directly (no proxy, AC-14). The Supabase client is mocked so
// the REAL requireRole('api.staffRoles') in '@/server/auth/session' runs; the service module is mocked so
// these tests pin the HTTP contract (its behaviour is in tests/unit/server/staff-roles-service.test.ts).
// Contracts:
//   '@/app/api/v1/admin/staff-roles/route'       export GET(req: Request), POST(req: Request)
//   '@/app/api/v1/admin/staff-roles/[id]/route'  export DELETE(req: Request, ctx: { params: Promise<{ id: string }> })
//   Order in every handler: withErrors → requireRole('api.staffRoles') (anon 401 / no role 403, BEFORE Origin
//   or body checks) → assertSameOrigin (POST/DELETE) → Zod → service (user-scoped client, actor = claims.sub).
//   GET  ?role=<StaffRole>     → 200 { data: StaffRoleDto[] } (listStaffRoles(db, { role }) / (db) without)
//   POST GrantStaffRoleInput   → 201 { data } when created, 200 { data } when already held (C4)
//   DELETE body { reason }     → 204 empty body; revokeStaffRole(db, id, <trimmed reason>)
//   Validation: bad JSON, unknown keys, bad email/role/uuid/reason, Idempotency-Key > 255 chars → 400
//   VALIDATION_FAILED with details.fieldErrors for field problems. Errors: { error: { code, message, details? } }.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const SITE = 'http://127.0.0.1:3000';
const ROLE_ID = '20000000-0000-4000-8000-000000000002';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  roles: [] as string[],
}));

const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));

const service = vi.hoisted(() => ({
  listStaffRoles: vi.fn(),
  listRecentRoleAudit: vi.fn(),
  grantStaffRole: vi.fn(),
  revokeStaffRole: vi.fn(),
}));

function rolesQuery() {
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
vi.mock('@/server/services/staff-roles', () => service);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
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
  headers: vi.fn(async () => new Headers()),
}));

const collection = await import('@/app/api/v1/admin/staff-roles/route');
const item = await import('@/app/api/v1/admin/staff-roles/[id]/route');
const { AppError } = await import('@/server/http/errors');

const SA = { sub: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' };
const DTO = {
  id: ROLE_ID,
  userId: '10000000-0000-4000-8000-000000000003',
  email: 'e2e-grant-target-0@sannidhi.test',
  displayName: null,
  role: 'inventory_operator',
  grantedAt: '2026-12-20T00:00:00.000Z',
  grantedByEmail: SA.email,
};

type Principal = 'anon' | 'customer' | 'store_admin' | 'inventory_operator' | 'fulfilment_operator' | 'priest_coordinator' | 'prohithar';
function as(p: Principal) {
  state.claims = p === 'anon' ? null : SA;
  state.roles = p === 'anon' || p === 'customer' ? [] : [p];
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = SITE;
  as('anon');
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockRejectedValue(new Error('getSession must not be used (NFR-P2)'));
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation(() => rolesQuery());
  service.listStaffRoles.mockResolvedValue([DTO]);
  service.listRecentRoleAudit.mockResolvedValue([]);
  service.grantStaffRole.mockResolvedValue({ row: DTO, created: true });
  service.revokeStaffRole.mockResolvedValue(undefined);
});

type Init = { body?: unknown; raw?: string; origin?: string | null; headers?: Record<string, string> };
function req(method: string, path: string, init: Init = {}): Request {
  const headers = new Headers(init.headers);
  const origin = init.origin === undefined ? SITE : init.origin;
  if (origin) headers.set('origin', origin);
  let body: string | undefined;
  if (init.raw !== undefined) body = init.raw;
  else if (init.body !== undefined) body = JSON.stringify(init.body);
  if (body !== undefined) headers.set('content-type', 'application/json');
  return new Request(`${SITE}${path}`, { method, headers, body });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const get = (query = '', init?: Init) => collection.GET(req('GET', `/api/v1/admin/staff-roles${query}`, init));
const post = (init: Init) => collection.POST(req('POST', '/api/v1/admin/staff-roles', init));
const del = (id: string, init: Init) => item.DELETE(req('DELETE', `/api/v1/admin/staff-roles/${id}`, init), ctx(id));

async function json(res: Response) {
  return (await res.json()) as { data?: unknown; error?: { code: string; message: string; details?: { fieldErrors?: Record<string, unknown>; requestId?: string } } };
}

const GOOD_GRANT = { email: 'e2e-grant-target-0@sannidhi.test', role: 'inventory_operator' };
const GOOD_REVOKE = { reason: 'Left the store team' };

const calls = () => service.listStaffRoles.mock.calls.length + service.grantStaffRole.mock.calls.length + service.revokeStaffRole.mock.calls.length;

describe('AC-10 / AC-14 anon → 401 UNAUTHENTICATED (before Origin or body checks)', () => {
  it('AC-10 GET', async () => {
    const res = await get();
    expect(res.status).toBe(401);
    expect((await json(res)).error?.code).toBe('UNAUTHENTICATED');
  });
  it('AC-10 POST (even from a foreign origin with a bad body)', async () => {
    const res = await post({ origin: 'https://evil.example', raw: '{nope' });
    expect(res.status).toBe(401);
    expect((await json(res)).error).toEqual({ code: 'UNAUTHENTICATED', message: messages.api.errors.unauthenticated });
  });
  it('AC-10 DELETE (even with an invalid id and no reason)', async () => {
    const res = await del('not-a-uuid', { origin: null });
    expect(res.status).toBe(401);
    expect((await json(res)).error?.code).toBe('UNAUTHENTICATED');
  });
  it('AC-14 the service is never reached', async () => {
    await get();
    await post({ body: GOOD_GRANT });
    await del(ROLE_ID, { body: GOOD_REVOKE });
    expect(calls()).toBe(0);
  });
});

describe('AC-11 / AC-14 / AC-22a signed in without store_admin → 403 FORBIDDEN', () => {
  for (const p of ['customer', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar'] as const) {
    it(`AC-14 ${p}: GET, POST and DELETE are 403 and the service is never called`, async () => {
      as(p);
      const results = [
        await get(),
        await post({ body: GOOD_GRANT }),
        await post({ origin: 'https://evil.example', raw: '{nope' }), // role check comes first
        await del(ROLE_ID, { body: GOOD_REVOKE }),
      ];
      for (const res of results) {
        expect(res.status).toBe(403);
        expect((await json(res)).error).toEqual({ code: 'FORBIDDEN', message: messages.api.errors.forbidden });
      }
      expect(calls()).toBe(0);
    });
  }

  it('AC-13 roles are read from Postgres on every request (a JWT role claim is ignored)', async () => {
    as('customer');
    state.claims = { ...SA, role: 'store_admin', app_metadata: { roles: ['store_admin'] } } as never;
    expect((await get()).status).toBe(403);
    expect(client.from).toHaveBeenCalledWith('staff_roles');
  });
});

describe('GET /api/v1/admin/staff-roles (store_admin)', () => {
  beforeEach(() => as('store_admin'));

  it('§5.2 200 { data: StaffRoleDto[] } from listStaffRoles(user-scoped client)', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await json(res)).toEqual({ data: [DTO] });
    expect(service.listStaffRoles).toHaveBeenCalledTimes(1);
    expect(service.listStaffRoles.mock.calls[0][0]).toBe(client);
    const filter = service.listStaffRoles.mock.calls[0][1] as { role?: string } | undefined;
    expect(filter?.role).toBeUndefined();
  });

  it('§5.2 ?role=<StaffRole> filters', async () => {
    await get('?role=prohithar');
    expect(service.listStaffRoles.mock.calls[0][1]).toEqual({ role: 'prohithar' });
  });

  it('AC-19 ?role=<unknown> → 400 VALIDATION_FAILED', async () => {
    const res = await get('?role=superuser');
    expect(res.status).toBe(400);
    expect((await json(res)).error?.code).toBe('VALIDATION_FAILED');
    expect(service.listStaffRoles).not.toHaveBeenCalled();
  });

  it('§5.1 GET needs no Origin header (read-only)', async () => {
    expect((await get('', { origin: null })).status).toBe(200);
  });

  it('§5.1 an unexpected service error → 500 INTERNAL with a request id, no stack or raw text', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    service.listStaffRoles.mockRejectedValueOnce(new Error('connection reset by e2e-store-admin@sannidhi.test'));
    const res = await get();
    expect(res.status).toBe(500);
    const body = await json(res);
    expect(body.error?.code).toBe('INTERNAL');
    expect(typeof body.error?.details?.requestId).toBe('string');
    expect(JSON.stringify(body)).not.toMatch(/connection reset|sannidhi\.test|at .*\.ts/);
    spy.mockRestore();
  });
});

describe('POST /api/v1/admin/staff-roles (store_admin)', () => {
  beforeEach(() => as('store_admin'));

  it('AC-16 201 { data } when the role is newly granted; actor = the caller', async () => {
    const res = await post({ body: GOOD_GRANT });
    expect(res.status).toBe(201);
    expect(await json(res)).toEqual({ data: DTO });
    expect(service.grantStaffRole).toHaveBeenCalledTimes(1);
    const [db, actor, input] = service.grantStaffRole.mock.calls[0];
    expect(db).toBe(client);
    expect(actor).toBe(SA.sub);
    expect(input).toEqual(GOOD_GRANT);
  });

  it('AC-16 the email is trimmed and lower-cased before the service sees it', async () => {
    await post({ body: { email: '  E2E-Grant-Target-0@Sannidhi.Test ', role: 'inventory_operator' } });
    expect(service.grantStaffRole.mock.calls[0][2]).toEqual(GOOD_GRANT);
  });

  it('AC-18 / C4 200 { data } with the existing row when the role is already held', async () => {
    service.grantStaffRole.mockResolvedValueOnce({ row: DTO, created: false });
    const res = await post({ body: GOOD_GRANT });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ data: DTO });
  });

  it('AC-17 USER_NOT_FOUND → 404 with the AC text', async () => {
    service.grantStaffRole.mockRejectedValueOnce(new AppError('USER_NOT_FOUND', 404, messages.staff.errors.userNotFound));
    const res = await post({ body: { ...GOOD_GRANT, email: 'e2e-nobody@sannidhi.test' } });
    expect(res.status).toBe(404);
    expect((await json(res)).error).toEqual({ code: 'USER_NOT_FOUND', message: messages.staff.errors.userNotFound });
  });

  it('AC-19 invalid email → 400 VALIDATION_FAILED with details.fieldErrors.email', async () => {
    const res = await post({ body: { email: 'not-an-email', role: 'store_admin' } });
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error?.code).toBe('VALIDATION_FAILED');
    expect(body.error?.details?.fieldErrors?.email).toBeTruthy();
    expect(service.grantStaffRole).not.toHaveBeenCalled();
  });

  it('AC-19 a role outside the five → 400 with details.fieldErrors.role', async () => {
    const res = await post({ body: { email: GOOD_GRANT.email, role: 'superuser' } });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.details?.fieldErrors?.role).toBeTruthy();
  });

  it('AC-19 a missing role → 400 with details.fieldErrors.role', async () => {
    const res = await post({ body: { email: GOOD_GRANT.email } });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.details?.fieldErrors?.role).toBeTruthy();
  });

  it('AC-19 unknown keys are refused (strict input: no granted_by smuggling)', async () => {
    const res = await post({ body: { ...GOOD_GRANT, grantedBy: SA.sub } });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.code).toBe('VALIDATION_FAILED');
    expect(service.grantStaffRole).not.toHaveBeenCalled();
  });

  it('§5.1 malformed JSON → 400 VALIDATION_FAILED (not 500)', async () => {
    const res = await post({ raw: '{"email": ' });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.code).toBe('VALIDATION_FAILED');
  });

  it('NFR-S5 no Origin → 403 FORBIDDEN_ORIGIN, nothing granted', async () => {
    const res = await post({ body: GOOD_GRANT, origin: null });
    expect(res.status).toBe(403);
    expect((await json(res)).error).toEqual({ code: 'FORBIDDEN_ORIGIN', message: messages.api.errors.forbiddenOrigin });
    expect(service.grantStaffRole).not.toHaveBeenCalled();
  });

  it('NFR-S5 a foreign Origin → 403 FORBIDDEN_ORIGIN', async () => {
    const res = await post({ body: GOOD_GRANT, origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect((await json(res)).error?.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('§5.1 Idempotency-Key up to 255 chars is accepted; longer → 400', async () => {
    expect((await post({ body: GOOD_GRANT, headers: { 'idempotency-key': 'k'.repeat(255) } })).status).toBe(201);
    const res = await post({ body: GOOD_GRANT, headers: { 'idempotency-key': 'k'.repeat(256) } });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.code).toBe('VALIDATION_FAILED');
  });

  it('AC-22 a Postgres RLS error from the service → 403 FORBIDDEN', async () => {
    service.grantStaffRole.mockRejectedValueOnce({ code: '42501', message: 'new row violates row-level security policy', details: null, hint: null });
    const res = await post({ body: GOOD_GRANT });
    expect(res.status).toBe(403);
    expect((await json(res)).error?.code).toBe('FORBIDDEN');
  });
});

describe('DELETE /api/v1/admin/staff-roles/{id} (store_admin)', () => {
  beforeEach(() => as('store_admin'));

  it('AC-20 204 with an empty body; revokeStaffRole(user-scoped client, id, trimmed reason)', async () => {
    const res = await del(ROLE_ID, { body: { reason: '  Left the store team  ' } });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(service.revokeStaffRole).toHaveBeenCalledWith(client, ROLE_ID, 'Left the store team');
  });

  it('AC-20 unknown or already-deleted id → 404 NOT_FOUND', async () => {
    service.revokeStaffRole.mockRejectedValueOnce(new AppError('NOT_FOUND', 404, messages.api.errors.notFound));
    const res = await del(ROLE_ID, { body: GOOD_REVOKE });
    expect(res.status).toBe(404);
    expect((await json(res)).error).toEqual({ code: 'NOT_FOUND', message: messages.api.errors.notFound });
  });

  it('AC-21 LAST_STORE_ADMIN (AppError or raw P0001) → 409', async () => {
    service.revokeStaffRole.mockRejectedValueOnce(new AppError('LAST_STORE_ADMIN', 409, messages.staff.errors.lastAdmin));
    expect((await del(ROLE_ID, { body: GOOD_REVOKE })).status).toBe(409);
    service.revokeStaffRole.mockRejectedValueOnce({ code: 'P0001', message: 'LAST_STORE_ADMIN', details: null, hint: null });
    const res = await del(ROLE_ID, { body: GOOD_REVOKE });
    expect(res.status).toBe(409);
    expect((await json(res)).error?.code).toBe('LAST_STORE_ADMIN');
  });

  it('§5.2 a path id that is not a uuid → 400 VALIDATION_FAILED', async () => {
    const res = await del('42', { body: GOOD_REVOKE });
    expect(res.status).toBe(400);
    expect((await json(res)).error?.code).toBe('VALIDATION_FAILED');
    expect(service.revokeStaffRole).not.toHaveBeenCalled();
  });

  for (const [label, body] of [
    ['no body', undefined],
    ['no reason', {}],
    ['a 4-character reason', { reason: 'abcd' }],
    ['a reason of spaces', { reason: '         ' }],
    ['a 501-character reason', { reason: 'r'.repeat(501) }],
  ] as const) {
    it(`C3 ${label} → 400 with details.fieldErrors.reason; nothing revoked`, async () => {
      const res = await del(ROLE_ID, body === undefined ? {} : { body });
      expect(res.status).toBe(400);
      const err = (await json(res)).error;
      expect(err?.code).toBe('VALIDATION_FAILED');
      if (body !== undefined) expect(err?.details?.fieldErrors?.reason).toBeTruthy();
      expect(service.revokeStaffRole).not.toHaveBeenCalled();
    });
  }

  it('C3 unknown keys in the body are refused (strict)', async () => {
    const res = await del(ROLE_ID, { body: { reason: GOOD_REVOKE.reason, force: true } });
    expect(res.status).toBe(400);
  });

  it('NFR-S5 no or foreign Origin → 403 FORBIDDEN_ORIGIN, nothing revoked', async () => {
    expect((await del(ROLE_ID, { body: GOOD_REVOKE, origin: null })).status).toBe(403);
    const res = await del(ROLE_ID, { body: GOOD_REVOKE, origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect((await json(res)).error?.code).toBe('FORBIDDEN_ORIGIN');
    expect(service.revokeStaffRole).not.toHaveBeenCalled();
  });

  it('§5.1 Idempotency-Key longer than 255 chars → 400', async () => {
    const res = await del(ROLE_ID, { body: GOOD_REVOKE, headers: { 'idempotency-key': 'k'.repeat(256) } });
    expect(res.status).toBe(400);
  });
});
