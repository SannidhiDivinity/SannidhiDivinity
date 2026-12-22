// 03a step 15 — AC-24 (pages), D3, C2, NFR-S1: every Part B §1 route checks access on the server itself.
// Same harness as tests/unit/admin/pages-require-role.test.ts (01): the Supabase client is mocked so the REAL
// requireRole() in '@/server/auth/session' runs; no proxy. Expected matrix copied from spec Part B §1 (not from
// permissions.ts). Modules are loaded by path at run time, so this file typechecks before the routes exist.
//
// Contracts (builder, plan steps 15–21):
//   Each route module below default-exports an async page component taking Next 16 props
//   ({ params: Promise<…>, searchParams: Promise<…> }) and calls requireRole('catalogue' | 'inventory') FIRST:
//     anon → redirect('/sign-in?next=<path>') (requireRole's section path is accepted: the proxy already sends the
//     full path over HTTP, e2e/admin/catalogue-access.spec.ts), signed in without the section → forbidden().
//     No table other than staff_roles is read and no rpc is called before the check.
//   store_admin-only routes (products/new, variants/new, categories/new, history): inventory_operator → forbidden()
//     after requireRole, before any catalogue read (D3; History: C2, audit_log is SA-only).
//   An allowed viewer never gets forbidden/redirect. With this mock every read returns { data: null } (or the
//   rpc resolves { data: null, error: null }): list pages render their error/empty state (never throw); id routes
//   may call notFound() (no such row) — both count as "allowed".
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Principal = 'anon' | 'customer' | 'store_admin' | 'inventory_operator' | 'fulfilment_operator' | 'priest_coordinator' | 'prohithar';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  roles: [] as string[],
  tables: [] as string[],
  rpcs: [] as string[],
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
  storage: { from: vi.fn() },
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
    usePathname: () => '/admin/catalogue',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-store-admin@sannidhi.test' };
const PID = '30000000-0000-4000-8000-000000000001';
const VID = '40000000-0000-4000-8000-000000000001';
const CID = '20000000-0000-4000-8000-000000000001';

function as(principal: Principal) {
  state.claims = principal === 'anon' ? null : USER;
  state.roles = principal === 'anon' || principal === 'customer' ? [] : [principal];
}

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.tables = [];
  state.rpcs = [];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation((t: string) => query(t));
  client.rpc.mockImplementation(async (fn: string) => {
    state.rpcs.push(fn);
    return { data: null, error: null };
  });
});

type PageModule = { default: (props: unknown) => unknown };
const load = (spec: string): Promise<PageModule> => import(/* @vite-ignore */ spec) as Promise<PageModule>;

async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return 'render';
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.startsWith('NEXT_REDIRECT:')) return `redirect ${msg.slice('NEXT_REDIRECT:'.length)}`;
    if (msg === 'NEXT_FORBIDDEN') return 'forbidden';
    if (msg === 'NEXT_NOT_FOUND') return 'not-found';
    throw e;
  }
}

const PRINCIPALS: Principal[] = ['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar', 'customer', 'anon'];

// Part B §1 route map: | Route | module | params | SA | IO |   (FO, PC, PR, customer → 403; anon → sign-in)
type Route = { path: string; module: string; params: Record<string, string>; io: boolean; section: 'catalogue' | 'inventory' };
const ROUTES: Route[] = [
  { path: '/admin/catalogue', module: '@/app/admin/catalogue/page', params: {}, io: true, section: 'catalogue' },
  { path: '/admin/catalogue/products/new', module: '@/app/admin/catalogue/products/new/page', params: {}, io: false, section: 'catalogue' },
  { path: `/admin/catalogue/products/${PID}`, module: '@/app/admin/catalogue/products/[id]/page', params: { id: PID }, io: true, section: 'catalogue' },
  { path: `/admin/catalogue/products/${PID}/variants`, module: '@/app/admin/catalogue/products/[id]/variants/page', params: { id: PID }, io: true, section: 'catalogue' },
  { path: `/admin/catalogue/products/${PID}/variants/new`, module: '@/app/admin/catalogue/products/[id]/variants/new/page', params: { id: PID }, io: false, section: 'catalogue' },
  {
    path: `/admin/catalogue/products/${PID}/variants/${VID}`,
    module: '@/app/admin/catalogue/products/[id]/variants/[variantId]/page',
    params: { id: PID, variantId: VID },
    io: true,
    section: 'catalogue',
  },
  { path: `/admin/catalogue/products/${PID}/images`, module: '@/app/admin/catalogue/products/[id]/images/page', params: { id: PID }, io: true, section: 'catalogue' },
  { path: `/admin/catalogue/products/${PID}/history`, module: '@/app/admin/catalogue/products/[id]/history/page', params: { id: PID }, io: false, section: 'catalogue' },
  { path: '/admin/catalogue/categories', module: '@/app/admin/catalogue/categories/page', params: {}, io: true, section: 'catalogue' },
  { path: '/admin/catalogue/categories/new', module: '@/app/admin/catalogue/categories/new/page', params: {}, io: false, section: 'catalogue' },
  { path: `/admin/catalogue/categories/${CID}`, module: '@/app/admin/catalogue/categories/[id]/page', params: { id: CID }, io: true, section: 'catalogue' },
  { path: '/admin/inventory', module: '@/app/admin/inventory/page', params: {}, io: true, section: 'inventory' },
  {
    path: `/admin/inventory/variants/${VID}/receive`,
    module: '@/app/admin/inventory/variants/[variantId]/receive/page',
    params: { variantId: VID },
    io: true,
    section: 'inventory',
  },
];

function expected(route: Route, principal: Principal): 'allowed' | 'forbidden' | 'sign-in' {
  if (principal === 'anon') return 'sign-in';
  if (principal === 'store_admin') return 'allowed';
  if (principal === 'inventory_operator') return route.io ? 'allowed' : 'forbidden';
  return 'forbidden';
}

describe('AC-24 every 03a route calls requireRole itself (Part B §1 × 7 principals)', () => {
  it('AC-24 the matrix covers 13 routes × 7 principals; 4 routes are store_admin only', () => {
    expect(ROUTES).toHaveLength(13);
    expect(ROUTES.filter((r) => !r.io).map((r) => r.path.replace(PID, '<id>'))).toEqual([
      '/admin/catalogue/products/new',
      '/admin/catalogue/products/<id>/variants/new',
      '/admin/catalogue/products/<id>/history',
      '/admin/catalogue/categories/new',
    ]);
  });

  for (const route of ROUTES) {
    for (const principal of PRINCIPALS) {
      const want = expected(route, principal);
      it(`AC-24 ${route.path.replace(PID, '<id>').replace(VID, '<variantId>').replace(CID, '<id>')} as ${principal} → ${want}`, async () => {
        const { default: Page } = await load(route.module);
        as(principal);
        const got = await outcome(() => Page({ params: Promise.resolve(route.params), searchParams: Promise.resolve({}) }));
        if (want === 'allowed') {
          expect(['render', 'not-found']).toContain(got);
          return;
        }
        if (want === 'forbidden') {
          expect(got).toBe('forbidden');
        } else {
          expect(got.startsWith('redirect /sign-in?next=')).toBe(true);
          const next = decodeURIComponent(got.slice('redirect /sign-in?next='.length));
          expect(next.startsWith(`/admin/${route.section}`)).toBe(true);
          expect(route.path.startsWith(next.split('?')[0])).toBe(true);
        }
        // NFR-S1: the role check runs before any catalogue read.
        expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
        expect(state.rpcs).toEqual([]);
      });
    }
  }
});

describe('AC-5 / AC-39 list pages survive a failed list read (pages-require-role.test.ts stays green)', () => {
  it.each([
    ['/admin/catalogue', '@/app/admin/catalogue/page', 'admin_products'],
    ['/admin/inventory', '@/app/admin/inventory/page', 'admin_stock_variants'],
  ])('Part B §3/§10 %s renders (error state) when %s fails', async (_path, module, fn) => {
    client.rpc.mockImplementation(async (name: string) => {
      state.rpcs.push(name);
      return { data: null, error: { code: 'XX000', message: 'boom', details: '', hint: '' } };
    });
    const { default: Page } = await load(module);
    for (const principal of ['store_admin', 'inventory_operator'] as const) {
      as(principal);
      expect(await outcome(() => Page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }))).toBe('render');
    }
    expect(state.rpcs).toContain(fn);
  });

  it('C18 an invalid q in the URL never reaches the rpc (1-char q dropped by the URL parser)', async () => {
    const { default: Page } = await load('@/app/admin/catalogue/page');
    as('store_admin');
    const args: Record<string, unknown>[] = [];
    client.rpc.mockImplementation(async (name: string, a: Record<string, unknown>) => {
      state.rpcs.push(name);
      if (name === 'admin_products') args.push(a ?? {});
      return { data: [], error: null };
    });
    expect(await outcome(() => Page({ params: Promise.resolve({}), searchParams: Promise.resolve({ q: 'a' }) }))).toBe('render');
    expect(args).toHaveLength(1);
    expect(args[0].p_q ?? null).toBeNull();
  });
});
