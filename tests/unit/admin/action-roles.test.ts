// 03a step 8 — admin action roles (spec Part A FR-3, §5.3, C12, C16; Part C rows AC-25, FR-3).
// Contract ('@/lib/auth/permissions', pure):
//   export const ACTION_ROLES = { 'write.catalogue': ['store_admin'], 'write.stock': ['store_admin', 'inventory_operator'] } as const;
//   A NEW separate map: SECTION_ROLES and PAGE_SECTIONS are untouched (C12; tests/unit/lib/permissions.test.ts
//   stays unchanged and green).
// Contract ('@/server/auth/session', `import 'server-only'`):
//   requireActionRole(action: keyof typeof ACTION_ROLES): Promise<{ userId: string; roles: StaffRole[] }>
//   - identity from auth.getClaims() of the user-scoped client from createClient() (never getSession()).
//   - anon (no/invalid claims) → throws AppError UNAUTHENTICATED (401).
//   - roles read from Postgres (`staff_roles` where user_id = claims.sub) on EVERY call (01 AC-13): never from
//     JWT claims, never cached across calls; a role revoked between two calls applies to the second.
//   - caller holds none of ACTION_ROLES[action] → throws AppError FORBIDDEN (403).
//   - never calls redirect() or forbidden(): server actions return ActionResult, they never navigate (FR-3).
//   - a failed role lookup throws (AppError INTERNAL via fromPostgrest, as getMyRoles does); never "allowed".
//   Extra keys on the result (e.g. the client) are allowed; userId and roles are required.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string; role?: string; app_metadata?: Record<string, unknown> },
  roles: [] as string[],
  rolesError: null as null | { code: string; message: string; details: null; hint: null },
  roleQueries: 0,
  calls: [] as { table: string; chain: [string, unknown[]][] }[],
}));

function makeQuery(table: string) {
  const record = { table, chain: [] as [string, unknown[]][] };
  state.calls.push(record);
  if (table === 'staff_roles') state.roleQueries += 1;
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          const result = state.rolesError
            ? { data: null, error: state.rolesError }
            : { data: state.roles.map((role) => ({ role })), error: null };
          return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
        }
        return (...args: unknown[]) => {
          record.chain.push([String(prop), args]);
          return proxy;
        };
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
const permissions = await import('@/lib/auth/permissions');
const session = await import('@/server/auth/session');
const { AppError } = await import('@/server/http/errors');

const USER = { sub: '10000000-0000-4000-8000-0000000000a1', email: 'e2e-store-admin@sannidhi.test' };

type Principal = { name: string; roles: string[] };
const PRINCIPALS: Principal[] = [
  { name: 'store_admin', roles: ['store_admin'] },
  { name: 'inventory_operator', roles: ['inventory_operator'] },
  { name: 'fulfilment_operator', roles: ['fulfilment_operator'] },
  { name: 'priest_coordinator', roles: ['priest_coordinator'] },
  { name: 'prohithar', roles: ['prohithar'] },
  { name: 'customer (no role)', roles: [] },
];

/** Who may run each action (literal copy of spec §5.3 / C16; never imported from src). */
const ALLOWED: Record<'write.catalogue' | 'write.stock', string[]> = {
  'write.catalogue': ['store_admin'],
  'write.stock': ['store_admin', 'inventory_operator'],
};

function signedIn(roles: string[], claims: typeof state.claims = USER) {
  state.claims = claims;
  state.roles = roles;
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.rolesError = null;
  state.roleQueries = 0;
  state.calls = [];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims
      ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null }
      : { data: null, error: null },
  );
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => makeQuery(table));
  client.rpc.mockImplementation(() => {
    throw new Error('requireActionRole must not call rpc');
  });
});

describe('ACTION_ROLES map (C12, C16)', () => {
  it('FR-3 ACTION_ROLES is exactly write.catalogue → store_admin, write.stock → store_admin + inventory_operator', () => {
    expect(permissions.ACTION_ROLES).toEqual(ALLOWED);
  });

  it('C12 ACTION_ROLES is a separate map: SECTION_ROLES gains no write.* key and PAGE_SECTIONS is unchanged', () => {
    expect(Object.keys(permissions.SECTION_ROLES).filter((k) => k.startsWith('write.'))).toEqual([]);
    expect(permissions.PAGE_SECTIONS).toEqual(['dashboard', 'staff', 'catalogue', 'inventory', 'kits', 'orders', 'priests', 'bookings']);
  });

  it('C12 catalogue and inventory page sections keep SA + IO (pages stay readable by IO; writes are the action map)', () => {
    expect([...permissions.SECTION_ROLES.catalogue].sort()).toEqual(['inventory_operator', 'store_admin']);
    expect([...permissions.SECTION_ROLES.inventory].sort()).toEqual(['inventory_operator', 'store_admin']);
  });
});

describe('requireActionRole (FR-3, AC-25, C16)', () => {
  for (const action of ['write.catalogue', 'write.stock'] as const) {
    it(`AC-25 anon → UNAUTHENTICATED (401) for ${action}, no redirect, no role query`, async () => {
      const e = await caught(session.requireActionRole(action));
      expect(e).toBeInstanceOf(AppError);
      expect((e as InstanceType<typeof AppError>).code).toBe('UNAUTHENTICATED');
      expect((e as InstanceType<typeof AppError>).status).toBe(401);
      expect(redirect).not.toHaveBeenCalled();
      expect(forbidden).not.toHaveBeenCalled();
      expect(state.roleQueries).toBe(0);
    });

    for (const p of PRINCIPALS) {
      const allowed = p.roles.some((r) => ALLOWED[action].includes(r));
      it(`AC-25 ${p.name} on ${action} → ${allowed ? 'allowed' : 'FORBIDDEN (403)'}`, async () => {
        signedIn(p.roles);
        if (allowed) {
          const ctx = await session.requireActionRole(action);
          expect(ctx).toMatchObject({ userId: USER.sub });
          expect([...ctx.roles].sort()).toEqual([...p.roles].sort());
        } else {
          const e = await caught(session.requireActionRole(action));
          expect(e).toBeInstanceOf(AppError);
          expect((e as InstanceType<typeof AppError>).code).toBe('FORBIDDEN');
          expect((e as InstanceType<typeof AppError>).status).toBe(403);
        }
        expect(redirect).not.toHaveBeenCalled();
        expect(forbidden).not.toHaveBeenCalled();
      });
    }
  }

  it('FR-3 a store_admin who also holds other roles passes both actions', async () => {
    signedIn(['fulfilment_operator', 'store_admin']);
    await expect(session.requireActionRole('write.catalogue')).resolves.toMatchObject({ userId: USER.sub });
    await expect(session.requireActionRole('write.stock')).resolves.toMatchObject({ userId: USER.sub });
  });

  it('01 AC-13 roles come from staff_roles filtered by the caller id (claims.sub)', async () => {
    signedIn(['inventory_operator']);
    await session.requireActionRole('write.stock');
    const q = state.calls.find((c) => c.table === 'staff_roles');
    expect(q, 'queried staff_roles').toBeDefined();
    expect(q?.chain).toContainEqual(['eq', ['user_id', USER.sub]]);
  });

  it('01 AC-13 role claims in the JWT are ignored (a "store_admin" claim without a row is FORBIDDEN)', async () => {
    signedIn([], { ...USER, role: 'store_admin', app_metadata: { roles: ['store_admin'] } });
    const e = await caught(session.requireActionRole('write.catalogue'));
    expect((e as InstanceType<typeof AppError>).code).toBe('FORBIDDEN');
  });

  it('01 AC-13 roles are read on every call: a role revoked between two calls refuses the second', async () => {
    signedIn(['store_admin']);
    await expect(session.requireActionRole('write.catalogue')).resolves.toMatchObject({ userId: USER.sub });
    state.roles = [];
    const e = await caught(session.requireActionRole('write.catalogue'));
    expect((e as InstanceType<typeof AppError>).code).toBe('FORBIDDEN');
    expect(state.roleQueries).toBe(2);
  });

  it('NFR-P2 identity comes from getClaims(), never getSession()', async () => {
    signedIn(['store_admin']);
    await session.requireActionRole('write.catalogue');
    expect(client.auth.getClaims).toHaveBeenCalled();
    expect(client.auth.getSession).not.toHaveBeenCalled();
  });

  it('NFR-S6 a failed role lookup refuses the action (throws, never treated as allowed)', async () => {
    signedIn(['store_admin']);
    state.rolesError = { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null };
    const e = await caught(session.requireActionRole('write.catalogue'));
    expect(e).toBeInstanceOf(AppError);
    expect((e as InstanceType<typeof AppError>).code).toBe('INTERNAL');
    expect(redirect).not.toHaveBeenCalled();
  });
});
