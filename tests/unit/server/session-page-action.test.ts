// 03b step 11 — page action guard (spec Part A NFR-S1, AC-16, AC-27, §5.3 requirePageAction; plan step 11, P3;
// Part C rows AC-16, NFR-S1).
// Contract ('@/server/auth/session', addition; everything else in session.ts unchanged):
//   requirePageAction(section: AdminPageSection, action: AdminAction): Promise<StaffCtx>
//     1. requireRole(section) FIRST (same page behaviour: anon → redirect('/sign-in?next=<section path>'), signed in
//        without a section role → forbidden() from next/navigation);
//     2. then forbidden() unless the caller holds a role in ACTION_ROLES[action] (write.catalogue = store_admin,
//        write.stock = store_admin + inventory_operator);
//     3. returns the StaffCtx ({ user, supabase, roles }) from the shared cached staffContext.
//   It is a PAGE guard: it never throws AppError (that is requireActionRole's job for server actions), never calls
//   an rpc, and reads only staff_roles (roles from Postgres, never JWT claims).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string; app_metadata?: Record<string, unknown> },
  roles: [] as string[],
  tables: [] as string[],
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

const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error('NEXT_FORBIDDEN');
  }),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], get: () => undefined, set: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const { forbidden, redirect } = await import('next/navigation');
const session = (await import('@/server/auth/session')) as unknown as Record<string, unknown>;
const { AppError } = await import('@/server/http/errors');

type Guard = (section: string, action: string) => Promise<{ user: { id: string; email: string | null }; roles: string[]; supabase: unknown }>;
function requirePageAction(section: string, action: string) {
  const fn = session.requirePageAction;
  if (typeof fn !== 'function') throw new Error('missing export requirePageAction');
  return (fn as Guard)(section, action);
}

const USER = { sub: '10000000-0000-4000-8000-000000000003', email: 'e2e-inventory-operator@sannidhi.test' };

function as(claims: typeof state.claims, roles: string[]) {
  state.claims = claims;
  state.roles = roles;
}

async function outcome(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof AppError) return `AppError:${e.code}`;
    return e instanceof Error ? e.message : String(e);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.tables = [];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => {
    state.tables.push(table);
    if (table === 'staff_roles') return rolesQuery();
    throw new Error(`requirePageAction must not read ${table}`);
  });
  client.rpc.mockImplementation(() => {
    throw new Error('requirePageAction must not call rpc');
  });
});

describe('NFR-S1 requirePageAction exists', () => {
  it('NFR-S1 exported from session.ts', () => {
    expect(typeof session.requirePageAction).toBe('function');
  });
});

describe('AC-16 / NFR-S1 /admin/catalogue/prices guard: requirePageAction("catalogue", "write.catalogue")', () => {
  it('AC-27 anon → redirect to sign-in with the section path (from requireRole, not an AppError)', async () => {
    as(null, []);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe(`NEXT_REDIRECT:/sign-in?next=${encodeURIComponent('/admin/catalogue')}`);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(forbidden).not.toHaveBeenCalled();
  });

  it.each([
    ['fulfilment_operator', ['fulfilment_operator']],
    ['priest_coordinator', ['priest_coordinator']],
    ['prohithar', ['prohithar']],
    ['customer (no role)', []],
  ])('AC-27 %s → forbidden() from requireRole (no catalogue section role)', async (_n, roles) => {
    as(USER, roles);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('NEXT_FORBIDDEN');
    expect(forbidden).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('AC-16 inventory_operator passes requireRole("catalogue") but lacks write.catalogue → forbidden(), never an AppError, no rpc', async () => {
    as(USER, ['inventory_operator']);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('NEXT_FORBIDDEN');
    expect(forbidden).toHaveBeenCalledTimes(1);
    expect(client.rpc).not.toHaveBeenCalled();
    expect(state.tables.every((t) => t === 'staff_roles')).toBe(true);
    expect(state.tables.length).toBeGreaterThan(0);
  });

  it('AC-16 store_admin → the staff context (user, roles, user-scoped client)', async () => {
    as({ ...USER, email: 'e2e-store-admin@sannidhi.test' }, ['store_admin']);
    const ctx = await requirePageAction('catalogue', 'write.catalogue');
    expect(ctx.user).toEqual({ id: USER.sub, email: 'e2e-store-admin@sannidhi.test' });
    expect(ctx.roles).toEqual(['store_admin']);
    expect(ctx.supabase).toBe(client);
    expect(forbidden).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('AC-16 store_admin holding other roles too still passes', async () => {
    as(USER, ['inventory_operator', 'store_admin']);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('ok');
  });

  it('AC-13 roles come from staff_roles, never from JWT claims', async () => {
    as({ ...USER, app_metadata: { roles: ['store_admin'] } }, ['inventory_operator']);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('NEXT_FORBIDDEN');
  });
});

describe('NFR-S1 requirePageAction for other sections and actions', () => {
  it.each([
    ['inventory', 'write.stock', ['inventory_operator'], 'ok'],
    ['inventory', 'write.stock', ['store_admin'], 'ok'],
    ['inventory', 'write.stock', ['fulfilment_operator'], 'NEXT_FORBIDDEN'],
    ['inventory', 'write.catalogue', ['inventory_operator'], 'NEXT_FORBIDDEN'],
    ['orders', 'write.stock', ['fulfilment_operator'], 'NEXT_FORBIDDEN'],
    ['orders', 'write.stock', ['inventory_operator'], 'NEXT_FORBIDDEN'],
    ['dashboard', 'write.stock', ['prohithar'], 'NEXT_FORBIDDEN'],
    ['dashboard', 'write.stock', ['inventory_operator'], 'ok'],
  ])('NFR-S1 %s + %s as %j → %s', async (section, action, roles, expected) => {
    as(USER, roles);
    expect(await outcome(requirePageAction(section, action))).toBe(expected);
  });

  it('NFR-S1 anon on inventory → redirect with /admin/inventory', async () => {
    as(null, []);
    expect(await outcome(requirePageAction('inventory', 'write.stock'))).toBe(`NEXT_REDIRECT:/sign-in?next=${encodeURIComponent('/admin/inventory')}`);
  });

  it('NFR-S1 a role revoked between requests applies on the next call (no cross-request cache)', async () => {
    as(USER, ['store_admin']);
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('ok');
    state.roles = ['inventory_operator'];
    expect(await outcome(requirePageAction('catalogue', 'write.catalogue'))).toBe('NEXT_FORBIDDEN');
  });
});
