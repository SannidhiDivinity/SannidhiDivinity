// Step 12 — AC-14 "independent of the proxy": the admin layout and every admin page check access
// themselves. Modules are imported directly (no proxy); the Supabase client is mocked so the REAL
// requireStaff()/requireRole() in '@/server/auth/session' run.
// Expected table copied literally from spec AC-12 + C2 (not from permissions.ts).
// Contracts:
//   '@/app/admin/layout' default export async ({ children }) → requireStaff(): anon → redirect('/sign-in?next=%2Fadmin'),
//     signed in with no staff role → forbidden() (403 Access denied)
//   '@/app/admin/<section>/page' and '@/app/admin/page' default export async () → requireRole(<section>) FIRST:
//     anon → redirect('/sign-in?next=<encoded page path>'), signed in without the role → forbidden(); no other
//     table is read before the check. '@/app/admin/staff/page' must exist from step 12 (filled in step 14).
//   '@/app/forbidden' (AccessDenied with storefront header) and '@/app/admin/not-found' exist.
//   next.config.ts sets experimental.authInterrupts: true (forbidden() needs it in Next 16.5.3).
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Principal = 'anon' | 'customer' | 'store_admin' | 'inventory_operator' | 'fulfilment_operator' | 'priest_coordinator' | 'prohithar';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  roles: [] as string[],
  tables: [] as string[],
}));

function query(table: string) {
  state.tables.push(table);
  const result = table === 'staff_roles' ? { data: state.roles.map((role) => ({ role })), error: null } : { data: null, error: null, count: 0 };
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
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => {
  const redirect = vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  });
  const forbidden = vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  });
  const notFound = vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  });
  return {
    redirect,
    permanentRedirect: redirect,
    forbidden,
    notFound,
    unauthorized: vi.fn(),
    usePathname: () => '/admin',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-store-admin@sannidhi.test' };

function as(principal: Principal) {
  state.claims = principal === 'anon' ? null : USER;
  state.roles = principal === 'anon' || principal === 'customer' ? [] : [principal];
}

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.tables = [];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation((t: string) => query(t));
  client.rpc.mockResolvedValue({ data: null, error: null });
});

async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return 'render';
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.startsWith('NEXT_REDIRECT:')) return `redirect ${msg.slice('NEXT_REDIRECT:'.length)}`;
    if (msg === 'NEXT_FORBIDDEN') return 'forbidden';
    throw e;
  }
}

const PRINCIPALS: Principal[] = ['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar', 'customer', 'anon'];

// | Route | SA | IO | FO | PC | PR | customer |   (anon → sign-in everywhere)
const MATRIX: [path: string, load: () => Promise<{ default: (props?: unknown) => unknown }>, ...allowed: boolean[]][] = [
  ['/admin', () => import('@/app/admin/page'), true, true, true, true, true, false],
  ['/admin/staff', () => import('@/app/admin/staff/page'), true, false, false, false, false, false],
  ['/admin/catalogue', () => import('@/app/admin/catalogue/page'), true, true, false, false, false, false],
  ['/admin/inventory', () => import('@/app/admin/inventory/page'), true, true, false, false, false, false],
  ['/admin/kits', () => import('@/app/admin/kits/page'), true, false, false, false, false, false],
  ['/admin/orders', () => import('@/app/admin/orders/page'), true, false, true, false, false, false],
  ['/admin/priests', () => import('@/app/admin/priests/page'), true, false, false, true, false, false],
  ['/admin/bookings', () => import('@/app/admin/bookings/page'), true, false, false, true, true, false],
];

const pageProps = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

describe('admin pages call requireRole themselves (AC-14, AC-12)', () => {
  it('AC-14 the matrix covers 8 pages × 7 principals', () => {
    expect(MATRIX).toHaveLength(8);
    expect(MATRIX.flatMap(([, , ...a]) => [...a, 'anon'])).toHaveLength(56);
  });

  for (const [path, load, ...allowed] of MATRIX) {
    for (const principal of PRINCIPALS) {
      const idx = PRINCIPALS.indexOf(principal);
      const expected =
        principal === 'anon' ? `redirect /sign-in?next=${encodeURIComponent(path)}` : allowed[idx] ? 'render' : 'forbidden';
      // The staff page's allowed render loads data (step 14) and is proven by e2e; its denials are proven here.
      if (path === '/admin/staff' && expected === 'render') continue;

      it(`AC-14 ${path} as ${principal} → ${expected}`, async () => {
        const { default: Page } = await load();
        as(principal);
        expect(await outcome(() => Page(pageProps))).toBe(expected);
        if (expected !== 'render') {
          // The role check runs before anything else is read.
          expect(state.tables.every((t) => t === 'staff_roles')).toBe(true);
        }
      });
    }
  }
});

describe('admin layout calls requireStaff (AC-11, FR-5)', () => {
  it('AC-10 anon → redirect to /sign-in?next=%2Fadmin', async () => {
    const { default: Layout } = await import('@/app/admin/layout');
    as('anon');
    expect(await outcome(() => Layout({ children: null } as never))).toBe('redirect /sign-in?next=%2Fadmin');
  });

  it('AC-11 customer (no staff role) → forbidden (403), nothing else read', async () => {
    const { default: Layout } = await import('@/app/admin/layout');
    as('customer');
    expect(await outcome(() => Layout({ children: null } as never))).toBe('forbidden');
    expect(state.tables.every((t) => t === 'staff_roles')).toBe(true);
  });

  it.each(PRINCIPALS.filter((p) => p !== 'anon' && p !== 'customer'))('AC-12 %s renders the admin shell', async (principal) => {
    const { default: Layout } = await import('@/app/admin/layout');
    as(principal);
    expect(await outcome(() => Layout({ children: null } as never))).toBe('render');
  });
});

describe('403 and 404 plumbing (AC-11, Part B §8–9)', () => {
  it('AC-11 forbidden() is enabled: next.config.ts sets experimental.authInterrupts', async () => {
    const mod = await import('../../../next.config');
    const config = (typeof mod.default === 'function' ? await (mod.default as (p: string, o: unknown) => unknown)('phase-production-build', {}) : mod.default) as {
      experimental?: { authInterrupts?: boolean };
    };
    expect(config.experimental?.authInterrupts).toBe(true);
  });

  it('AC-11 src/app/forbidden.tsx exists and exports a component', async () => {
    const mod = await import('@/app/forbidden');
    expect(typeof mod.default).toBe('function');
  });

  it('Part B §9 src/app/admin/not-found.tsx exists and exports a component', async () => {
    const mod = await import('@/app/admin/not-found');
    expect(typeof mod.default).toBe('function');
  });
});
