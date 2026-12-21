// Step 9 — auth layer (spec §5.4, FR-5, NFR-P2, AC-10/11/13/14).
// Contract ('@/server/auth/session', `import 'server-only'`):
//   getCurrentUser(): Promise<{ id: string; email: string | null } | null>   via supabase.auth.getClaims() only
//   getMyRoles(supabase): Promise<StaffRole[]>   from('staff_roles').select(...).eq('user_id', <claims.sub>)
//   requireUser(opts?: { next?: string }): Promise<Ctx>                 Ctx = { user: { id, email }, supabase }
//   requireStaff(): Promise<Ctx & { roles: StaffRole[] }>
//   requireRole(section: AdminSection): Promise<Ctx & { roles: StaffRole[] }>
// Page mode (every section except 'api.*'): anon → redirect('/sign-in?next=' + encodeURIComponent(path))
//   (requireUser without next → redirect('/sign-in'); requireStaff → next = /admin; section path = /admin or
//   /admin/<section>); signed in without the role → forbidden() from next/navigation.
// API mode (section 'api.*'): anon → throws AppError UNAUTHENTICATED 401; no role → AppError FORBIDDEN 403;
//   never calls redirect() or forbidden().
// The server client comes from `createClient()` in '@/server/supabase/server' (async). Roles are read from
// Postgres on every call (AC-13), never cached in a cookie or JWT claim.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Claims = { sub: string; email?: string; role?: string; app_metadata?: Record<string, unknown> };
type RolesResult = { data: { role: string }[] | null; error: { code: string; message: string } | null };

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string; role?: string; app_metadata?: Record<string, unknown> },
  claimsError: null as null | { message: string },
  throwOnClaims: false,
  roles: { data: [], error: null } as { data: { role: string }[] | null; error: { code: string; message: string } | null },
  calls: [] as { table: string; chain: [string, unknown[]][] }[],
}));

function makeQuery(table: string) {
  const record = { table, chain: [] as [string, unknown[]][] };
  state.calls.push(record);
  const target = {} as Record<string | symbol, unknown>;
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') {
        return (resolve: (v: RolesResult) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(state.roles).then(resolve, reject);
      }
      return (...args: unknown[]) => {
        record.chain.push([String(prop), args]);
        return proxy;
      };
    },
  });
  return proxy;
}

const client = vi.hoisted(() => ({
  auth: {
    getClaims: vi.fn(),
    getSession: vi.fn(),
    getUser: vi.fn(),
  },
  from: vi.fn(),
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
const session = await import('@/server/auth/session');
const { AppError } = await import('@/server/http/errors');

const USER = { sub: '11111111-1111-4111-8111-111111111111', email: 'e2e-customer@sannidhi.test' };
const signedIn = (roles: string[], claims: Claims = USER) => {
  state.claims = claims;
  state.roles = { data: roles.map((role) => ({ role })), error: null };
};

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.claimsError = null;
  state.throwOnClaims = false;
  state.roles = { data: [], error: null };
  state.calls = [];
  client.auth.getClaims.mockImplementation(async () => {
    if (state.throwOnClaims) throw new Error('network down');
    if (state.claimsError) return { data: null, error: state.claimsError };
    return state.claims
      ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null }
      : { data: null, error: null };
  });
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => makeQuery(table));
});

describe('getCurrentUser (NFR-P2)', () => {
  it('NFR-P2 returns id and email from auth.getClaims()', async () => {
    signedIn([]);
    await expect(session.getCurrentUser()).resolves.toEqual({ id: USER.sub, email: USER.email });
    expect(client.auth.getClaims).toHaveBeenCalled();
  });

  it('NFR-P2 never uses getSession() for authorisation', async () => {
    signedIn([]);
    await session.getCurrentUser();
    expect(client.auth.getSession).not.toHaveBeenCalled();
  });

  it('AC-10 returns null when there is no session', async () => {
    await expect(session.getCurrentUser()).resolves.toBeNull();
  });

  it('AC-10 returns null when claims verification fails', async () => {
    state.claimsError = { message: 'invalid JWT' };
    await expect(session.getCurrentUser()).resolves.toBeNull();
  });

  it('Part B §3 returns null (renders signed out) when the auth lookup throws', async () => {
    state.throwOnClaims = true;
    await expect(session.getCurrentUser()).resolves.toBeNull();
  });

  it('AC-7 email may be missing (null)', async () => {
    signedIn([], { sub: USER.sub });
    await expect(session.getCurrentUser()).resolves.toEqual({ id: USER.sub, email: null });
  });
});

describe('getMyRoles (AC-13)', () => {
  it('AC-13 reads the caller\'s roles from staff_roles filtered by user_id', async () => {
    signedIn(['inventory_operator', 'prohithar']);
    const roles = await session.getMyRoles(client as never);
    expect([...roles].sort()).toEqual(['inventory_operator', 'prohithar']);
    const q = state.calls.find((c) => c.table === 'staff_roles');
    expect(q, 'queried staff_roles').toBeDefined();
    expect(q?.chain).toContainEqual(['eq', ['user_id', USER.sub]]);
  });

  it('AC-13 ignores role claims in the JWT (roles come only from Postgres)', async () => {
    signedIn([], { ...USER, role: 'store_admin', app_metadata: { roles: ['store_admin'] } });
    await expect(session.getMyRoles(client as never)).resolves.toEqual([]);
  });

  it('AC-14 a database error never yields roles', async () => {
    state.claims = USER;
    state.roles = { data: null, error: { code: 'XX000', message: 'db down' } };
    let roles: string[] = [];
    try {
      roles = await session.getMyRoles(client as never);
    } catch {
      roles = [];
    }
    expect(roles).toEqual([]);
  });
});

describe('requireUser / requireStaff (page mode, FR-5)', () => {
  it('AC-10 requireUser redirects anon to /sign-in with the next path', async () => {
    await expect(session.requireUser({ next: '/admin' })).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/sign-in?next=%2Fadmin');
  });

  it('AC-10 requireUser without next redirects to /sign-in', async () => {
    await expect(session.requireUser()).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/sign-in');
  });

  it('FR-5 requireUser returns the user and a server client when signed in', async () => {
    signedIn([]);
    const ctx = await session.requireUser();
    expect(ctx.user).toEqual({ id: USER.sub, email: USER.email });
    expect(ctx.supabase).toBe(client);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('AC-10 requireStaff redirects anon to /sign-in?next=%2Fadmin', async () => {
    await expect(session.requireStaff()).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/sign-in?next=%2Fadmin');
  });

  it('AC-11 requireStaff renders 403 (forbidden()) for a signed-in user with no role', async () => {
    signedIn([]);
    await expect(session.requireStaff()).rejects.toThrow('NEXT_FORBIDDEN');
    expect(forbidden).toHaveBeenCalled();
  });

  it('FR-5 requireStaff returns the roles for staff', async () => {
    signedIn(['prohithar']);
    const ctx = await session.requireStaff();
    expect(ctx.roles).toEqual(['prohithar']);
    expect(ctx.user.id).toBe(USER.sub);
  });
});

describe('requireRole page sections (AC-11, AC-12, AC-14)', () => {
  it.each([
    ['dashboard', '/sign-in?next=%2Fadmin'],
    ['staff', '/sign-in?next=%2Fadmin%2Fstaff'],
    ['kits', '/sign-in?next=%2Fadmin%2Fkits'],
    ['bookings', '/sign-in?next=%2Fadmin%2Fbookings'],
  ] as const)('AC-10 anon on %s redirects to %s', async (section, url) => {
    await expect(session.requireRole(section)).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith(url);
  });

  it('AC-11 a customer gets 403 on the dashboard', async () => {
    signedIn([]);
    await expect(session.requireRole('dashboard')).rejects.toThrow('NEXT_FORBIDDEN');
  });

  it('AC-12 inventory_operator gets 403 on staff and access to catalogue', async () => {
    signedIn(['inventory_operator']);
    await expect(session.requireRole('staff')).rejects.toThrow('NEXT_FORBIDDEN');
    await expect(session.requireRole('catalogue')).resolves.toMatchObject({ roles: ['inventory_operator'] });
  });

  it('AC-12 prohithar reaches bookings but not priests (C2)', async () => {
    signedIn(['prohithar']);
    await expect(session.requireRole('bookings')).resolves.toMatchObject({ roles: ['prohithar'] });
    await expect(session.requireRole('priests')).rejects.toThrow('NEXT_FORBIDDEN');
  });

  it('AC-12 store_admin reaches staff', async () => {
    signedIn(['store_admin']);
    const ctx = await session.requireRole('staff');
    expect(ctx.roles).toEqual(['store_admin']);
    expect(ctx.user.id).toBe(USER.sub);
  });

  it('AC-13 roles are re-read on every call (a revoke applies to the next request)', async () => {
    signedIn(['store_admin']);
    await expect(session.requireRole('staff')).resolves.toBeDefined();
    state.roles = { data: [], error: null };
    await expect(session.requireRole('staff')).rejects.toThrow('NEXT_FORBIDDEN');
    expect(state.calls.filter((c) => c.table === 'staff_roles').length).toBeGreaterThanOrEqual(2);
  });

  it('AC-14 a role lookup failure never shows admin content', async () => {
    state.claims = USER;
    state.roles = { data: null, error: { code: 'XX000', message: 'db down' } };
    await expect(session.requireRole('dashboard')).rejects.toThrow();
  });
});

describe('requireRole API sections (AC-10, AC-11, AC-14)', () => {
  it('AC-10 anon → AppError UNAUTHENTICATED 401 (no redirect)', async () => {
    const err = await session.requireRole('api.staffRoles').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([[[]], [['inventory_operator']], [['fulfilment_operator']], [['priest_coordinator']], [['prohithar']]])(
    'AC-14 roles %j → AppError FORBIDDEN 403 (no forbidden() page)',
    async (roles) => {
      signedIn(roles);
      const err = await session.requireRole('api.staffRoles').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: 'FORBIDDEN', status: 403 });
      expect(forbidden).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    },
  );

  it('AC-16 store_admin passes the API check', async () => {
    signedIn(['store_admin']);
    await expect(session.requireRole('api.staffRoles')).resolves.toMatchObject({
      user: { id: USER.sub, email: USER.email },
      roles: ['store_admin'],
    });
  });
});
