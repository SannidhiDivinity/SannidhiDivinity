// 03b steps 17–18 — every new 03b route checks access on the server itself (spec Part A AC-27, AC-16, NFR-S1; Part B
// §1 route map, §11 titles; plan steps 17 and 18), and the /admin card and /admin/inventory count (AC-14, FR-2).
// Same harness as tests/unit/admin/catalogue-pages-require-role.test.ts (03a): the Supabase client is mocked so the REAL
// requireRole() / requirePageAction() / staffViewer() in '@/server/auth/session' run; no proxy. Expected matrix copied
// from spec Part A AC-27 (not from permissions.ts). Modules are loaded by path at run time, so this file typechecks
// before the routes exist.
//
// Contracts (builder):
//   Step 17 — route shells:
//     '@/app/admin/inventory/low-stock/page', '@/app/admin/inventory/variants/[variantId]/adjust/page',
//     '@/app/admin/inventory/variants/[variantId]/history/page': default async page ({ params, searchParams }) that
//     calls requireRole('inventory') FIRST (anon → redirect('/sign-in?next=…'), no inventory section → forbidden());
//     no table other than staff_roles and no rpc before the check. Variant pages: a malformed id → notFound() after
//     the guard (no variant read); a well-formed id with no row → notFound(). The variant header is the 03a
//     getVariantForReceive read (P6 alias getVariantForStock; `from('product_variants')…maybeSingle()`).
//     '@/app/admin/catalogue/prices/page': requirePageAction('catalogue', 'write.catalogue') FIRST, so IO →
//     forbidden() after requireRole and before any read or rpc (AC-16).
//     Allowed viewers never get forbidden / redirect; with every read returning { data: null } (or the rpc
//     resolving { data: null, error: null }) the pages render; a failed rpc renders the page's error state (never
//     a throw).
//     generateMetadata({ params, searchParams }) per Part B §11 (via catalogueTitle / staffViewer, never throws):
//       "Low stock · Admin", "Bulk price update · Admin", "Adjust stock · {SKU} · Admin", "Stock history · {SKU} ·
//       Admin"; a viewer the page refuses gets messages.accessDenied.metaTitle and the variant is never read (a
//       refused page names nothing); a missing variant gets messages.notFound.metaTitle (or the bare page title).
//   Step 18 — counts:
//     '@/app/admin/page' (dashboard): for store_admin / inventory_operator it awaits ONE rpc
//       admin_low_stock({ p_status: null, p_limit: 1, p_offset: 0 }) (lowStockCounts) in the page component itself and
//       renders <LowStockCard counts={{ out, low }} /> ('@/components/admin/low-stock-card') directly in its returned
//       tree, before the 01 placeholder card (messages.admin.dashboardEmpty stays); `{ data: null }` → counts
//       { out: 0, low: 0 }; an rpc error → counts null; never a throw. For FO / PC / PR: no rpc call at all, no
//       LowStockCard element.
//     '@/app/admin/inventory/page': exactly one admin_low_stock count call (p_limit 1) besides its list read, and
//       <InventorySubnav current="all" lowCount={out + low} /> ('@/components/admin/inventory/inventory-subnav') in its
//       returned tree; a failed count → lowCount null and the list still renders.
//     '@/app/admin/inventory/low-stock/page': <InventorySubnav current="low-stock" lowCount=…/>; list read
//       admin_low_stock(p_status, 25, offset) with show=out → 'out_of_stock', show=low → 'low_stock', none → null.
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { META_TITLES } from '../../fixtures/admin-stock-copy';
import { loadExport } from '../../fixtures/load-component';

type Principal = 'anon' | 'customer' | 'store_admin' | 'inventory_operator' | 'fulfilment_operator' | 'priest_coordinator' | 'prohithar';
type RpcResult = { data: unknown; error: unknown };

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  roles: [] as string[],
  tables: [] as string[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  variant: null as null | Record<string, unknown>,
  rpcImpl: null as null | ((fn: string, args: Record<string, unknown>) => RpcResult),
}));

function query(table: string) {
  state.tables.push(table);
  const result =
    table === 'staff_roles'
      ? { data: state.roles.map((role) => ({ role })), error: null }
      : table === 'product_variants' && state.variant
        ? { data: state.variant, error: null }
        : { data: null, error: null, count: 0 };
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
    usePathname: () => '/admin/inventory',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-store-admin@sannidhi.test' };
const VID = '40000000-0000-4000-8000-000000000001';
const PID = '30000000-0000-4000-8000-000000000001';
const SKU = 'TST-03B-GRL';
const BOOM = { code: 'XX000', message: 'boom', details: '', hint: '' };

/** The row getVariantForReceive reads (03a select shape). */
const VARIANT_ROW = {
  id: VID,
  sku: SKU,
  label: '1 m',
  label_ta: null,
  is_active: true,
  low_stock_threshold: 5,
  product: { id: PID, name: 'Test Garland', name_ta: null, is_active: true },
  inventory_levels: [{ on_hand: 12, reserved: 0 }],
};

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
  state.variant = VARIANT_ROW;
  state.rpcImpl = null;
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation((t: string) => query(t));
  client.rpc.mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    state.rpcs.push({ fn, args: args ?? {} });
    return state.rpcImpl ? state.rpcImpl(fn, args ?? {}) : { data: null, error: null };
  });
});

type PageModule = { default: (props: unknown) => unknown; generateMetadata?: (props: unknown) => Promise<{ title?: unknown }> };
const load = (spec: string): Promise<PageModule> => import(/* @vite-ignore */ spec) as Promise<PageModule>;
/**
 * Loads a page, THEN a component it renders, never both at once (AC-14 flake, CI 2026-12-23). The identity checks
 * below (`e.type === LowStockCard`) need the page and the test to share one module instance. Importing both in
 * parallel on a cold module graph asks Vite's module runner for the component under two URLs at once (the
 * '@/…' alias from here, '/src/….tsx' from the page). If both fetches arrive before the transform is cached, each
 * carries `invalidate: true`, and the later one resets the half-evaluated module and runs it a second time: two
 * different LowStockCard functions, so a correctly rendered card matched 0 times. Loading in sequence leaves the
 * module evaluated and transformed before the second request, so it resolves to the same instance.
 */
async function pageThen<T>(page: () => Promise<PageModule>, component: () => Promise<T>): Promise<[PageModule, T]> {
  const mod = await page();
  return [mod, await component()];
}
const props = (params: Record<string, string>, search: Record<string, string> = {}) => ({
  params: Promise.resolve(params),
  searchParams: Promise.resolve(search),
});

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

/** Depth-first list of every React element in a returned tree (props walked, components never called). */
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const n of node) elements(n, out);
  } else if (isValidElement(node)) {
    out.push(node);
    for (const v of Object.values((node.props ?? {}) as Record<string, unknown>)) elements(v, out);
  }
  return out;
}
/** Depth-first position of the first string leaf equal to `text` among all nodes (elements and strings), or -1. */
function positionOf(node: unknown, match: (n: unknown) => boolean): number {
  let i = 0;
  let found = -1;
  const walk = (n: unknown) => {
    if (found >= 0) return;
    if (match(n)) {
      found = i;
      return;
    }
    i++;
    if (Array.isArray(n)) n.forEach(walk);
    else if (isValidElement(n)) Object.values((n.props ?? {}) as Record<string, unknown>).forEach(walk);
  };
  walk(node);
  return found;
}

const PRINCIPALS: Principal[] = ['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar', 'customer', 'anon'];

// Part A AC-27: | Route | SA | IO | FO | PC | PR | customer | anon |
type Route = { name: string; path: string; module: string; params: Record<string, string>; io: boolean; section: 'catalogue' | 'inventory' };
const ROUTES: Route[] = [
  { name: '/admin/inventory/low-stock', path: '/admin/inventory/low-stock', module: '@/app/admin/inventory/low-stock/page', params: {}, io: true, section: 'inventory' },
  {
    name: '/admin/inventory/variants/<id>/adjust',
    path: `/admin/inventory/variants/${VID}/adjust`,
    module: '@/app/admin/inventory/variants/[variantId]/adjust/page',
    params: { variantId: VID },
    io: true,
    section: 'inventory',
  },
  {
    name: '/admin/inventory/variants/<id>/history',
    path: `/admin/inventory/variants/${VID}/history`,
    module: '@/app/admin/inventory/variants/[variantId]/history/page',
    params: { variantId: VID },
    io: true,
    section: 'inventory',
  },
  { name: '/admin/catalogue/prices', path: '/admin/catalogue/prices', module: '@/app/admin/catalogue/prices/page', params: {}, io: false, section: 'catalogue' },
];
const VARIANT_ROUTES = ROUTES.filter((r) => r.params.variantId);

function expected(route: Route, principal: Principal): 'render' | 'forbidden' | 'sign-in' {
  if (principal === 'anon') return 'sign-in';
  if (principal === 'store_admin') return 'render';
  if (principal === 'inventory_operator') return route.io ? 'render' : 'forbidden';
  return 'forbidden';
}

describe('AC-27 every 03b route calls its guard itself (4 routes × 7 principals)', () => {
  it('AC-27 the matrix covers 4 routes × 7 principals; only /admin/catalogue/prices refuses inventory_operator', () => {
    expect(ROUTES).toHaveLength(4);
    expect(ROUTES.filter((r) => !r.io).map((r) => r.name)).toEqual(['/admin/catalogue/prices']);
  });

  for (const route of ROUTES) {
    for (const principal of PRINCIPALS) {
      const want = expected(route, principal);
      it(`AC-27 ${route.name} as ${principal} → ${want}`, async () => {
        const { default: Page } = await load(route.module);
        as(principal);
        const got = await outcome(() => Page(props(route.params)));
        if (want === 'render') {
          expect(got).toBe('render');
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
        // NFR-S1: the guard runs before any catalogue / stock read.
        expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
        expect(state.rpcs).toEqual([]);
      });
    }
  }

  it('AC-16 inventory_operator on /admin/catalogue/prices: forbidden after the role read, before any rpc or table read', async () => {
    const { default: Page } = await load('@/app/admin/catalogue/prices/page');
    as('inventory_operator');
    expect(await outcome(() => Page(props({}, { q: 'lamp', mode: 'percent', direction: 'up', value: '10' })))).toBe('forbidden');
    expect(state.tables).toContain('staff_roles');
    expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
    expect(state.rpcs).toEqual([]);
  });
});

describe('AC-27 variant pages: unknown or malformed ids → admin 404 after the guard', () => {
  for (const route of VARIANT_ROUTES) {
    it(`Part B §1 ${route.name}: a well-formed id with no row → notFound()`, async () => {
      const { default: Page } = await load(route.module);
      state.variant = null;
      as('store_admin');
      expect(await outcome(() => Page(props({ variantId: '00000000-0000-4000-8000-0000000e3b00' })))).toBe('not-found');
    });

    it(`Part B §1 ${route.name}: a malformed id → notFound() with no variant read`, async () => {
      const { default: Page } = await load(route.module);
      as('inventory_operator');
      expect(await outcome(() => Page(props({ variantId: 'not-a-uuid' })))).toBe('not-found');
      expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
    });

    it(`NFR-S1 ${route.name}: a malformed id as fulfilment_operator → forbidden (guard before the id check)`, async () => {
      const { default: Page } = await load(route.module);
      as('fulfilment_operator');
      expect(await outcome(() => Page(props({ variantId: 'not-a-uuid' })))).toBe('forbidden');
    });

    it(`NFR-S1 ${route.name}: a malformed id as anon → sign-in (guard before the id check)`, async () => {
      const { default: Page } = await load(route.module);
      as('anon');
      expect((await outcome(() => Page(props({ variantId: 'not-a-uuid' })))).startsWith('redirect /sign-in?next=')).toBe(true);
    });
  }
});

describe('AC-27 pages survive { data: null } and a failed rpc (error state, never a throw)', () => {
  it.each([
    ['/admin/inventory/low-stock', '@/app/admin/inventory/low-stock/page', {}],
    ['/admin/inventory/variants/<id>/history', '@/app/admin/inventory/variants/[variantId]/history/page', { variantId: VID }],
    ['/admin/inventory/variants/<id>/adjust', '@/app/admin/inventory/variants/[variantId]/adjust/page', { variantId: VID }],
    ['/admin/catalogue/prices', '@/app/admin/catalogue/prices/page', {}],
  ])('Part B §4–§8 %s renders when every rpc fails', async (_name, module, params) => {
    state.rpcImpl = () => ({ data: null, error: BOOM });
    const { default: Page } = await load(module);
    for (const principal of ['store_admin', 'inventory_operator'] as const) {
      if (module.includes('prices') && principal === 'inventory_operator') continue;
      as(principal);
      expect(await outcome(() => Page(props(params as Record<string, string>)))).toBe('render');
    }
  });

  it('Part B §8 /admin/catalogue/prices as store_admin renders with filter and rule params and { data: null }', async () => {
    const { default: Page } = await load('@/app/admin/catalogue/prices/page');
    as('store_admin');
    expect(await outcome(() => Page(props({}, { q: 'lamp', status: 'active', mode: 'percent', direction: 'up', value: '10', mrp: '1' })))).toBe('render');
  });

  it('Part B §6 /admin/inventory/low-stock renders with show=out / show=low / page=999 and { data: null }', async () => {
    const { default: Page } = await load('@/app/admin/inventory/low-stock/page');
    as('inventory_operator');
    for (const search of [{ show: 'out' }, { show: 'low' }, { page: '999' }, { show: 'bogus' }] as Record<string, string>[]) {
      expect(await outcome(() => Page(props({}, search)))).toBe('render');
    }
  });
});

describe('Part B §11 titles (AC-41 pattern; a refused page names nothing)', () => {
  const title = async (module: string, params: Record<string, string> = {}) => {
    const mod = await load(module);
    expect(typeof mod.generateMetadata, `${module} exports generateMetadata`).toBe('function');
    return (await mod.generateMetadata!(props(params))).title;
  };

  it.each(['store_admin', 'inventory_operator'] as const)('A11Y-17 low stock as %s → "Low stock · Admin"', async (p) => {
    as(p);
    expect(await title('@/app/admin/inventory/low-stock/page')).toBe(META_TITLES.lowStock);
  });

  it.each(['fulfilment_operator', 'customer', 'anon'] as const)('A11Y-13 low stock as %s → the 403 title', async (p) => {
    as(p);
    expect(await title('@/app/admin/inventory/low-stock/page')).toBe(messages.accessDenied.metaTitle);
  });

  it('A11Y-17 bulk prices as store_admin → "Bulk price update · Admin"', async () => {
    as('store_admin');
    expect(await title('@/app/admin/catalogue/prices/page')).toBe(META_TITLES.prices);
  });

  it.each(['inventory_operator', 'fulfilment_operator', 'anon'] as const)('AC-16 bulk prices as %s → the 403 title', async (p) => {
    as(p);
    expect(await title('@/app/admin/catalogue/prices/page')).toBe(messages.accessDenied.metaTitle);
  });

  for (const [kind, module] of [
    ['adjust', '@/app/admin/inventory/variants/[variantId]/adjust/page'],
    ['history', '@/app/admin/inventory/variants/[variantId]/history/page'],
  ] as const) {
    it.each(['store_admin', 'inventory_operator'] as const)(`A11Y-17 ${kind} as %s → "${META_TITLES[kind]('{SKU}')}"`, async (p) => {
      as(p);
      expect(await title(module, { variantId: VID })).toBe(META_TITLES[kind](SKU));
    });

    it.each(['fulfilment_operator', 'customer', 'anon'] as const)(`A11Y-13 ${kind} as %s → the 403 title, the variant is never read`, async (p) => {
      as(p);
      expect(await title(module, { variantId: VID })).toBe(messages.accessDenied.metaTitle);
      expect(state.tables).not.toContain('product_variants');
    });

    it(`Part B §1 ${kind} for a missing or malformed variant → the 404 title (or the bare page title), never the SKU`, async () => {
      as('store_admin');
      state.variant = null;
      const allowed = [messages.notFound.metaTitle, messages.adminCatalogue.pageTitle(kind === 'adjust' ? 'Adjust stock' : 'Stock history')];
      expect(allowed).toContain(await title(module, { variantId: '00000000-0000-4000-8000-0000000e3b00' }));
      expect(allowed).toContain(await title(module, { variantId: 'not-a-uuid' }));
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Step 18 (plan P7: these cases land with the card and the inventory sub-nav count).
// ---------------------------------------------------------------------------------------------------------------
const LOW_ROW = (over: Record<string, unknown> = {}) => ({
  variant_id: VID,
  sku: SKU,
  label: '1 m',
  label_ta: null,
  product_id: PID,
  product_name: 'Test Garland',
  product_name_ta: null,
  on_hand: 0,
  reserved: 0,
  available: 0,
  low_stock_threshold: 5,
  stock_status: 'out_of_stock',
  total_count: 12,
  out_count: 3,
  low_count: 9,
  ...over,
});
const lowStockCalls = () => state.rpcs.filter((c) => c.fn === 'admin_low_stock');

describe('AC-14 /admin "Stock to check" card (step 18)', () => {
  const dashboard = () => load('@/app/admin/page');
  const card = () => loadExport<unknown>('@/components/admin/low-stock-card', 'LowStockCard');

  it.each(['store_admin', 'inventory_operator'] as const)(
    'AC-14 as %s: exactly one admin_low_stock call (p_status null, p_limit 1, p_offset 0) and a LowStockCard with the counts',
    async (p) => {
      state.rpcImpl = (fn) => (fn === 'admin_low_stock' ? { data: [LOW_ROW()], error: null } : { data: null, error: null });
      const [{ default: Page }, LowStockCard] = await pageThen(dashboard, card);
      as(p);
      const tree = await Page(props({}));
      expect(state.rpcs).toEqual([{ fn: 'admin_low_stock', args: { p_status: null, p_limit: 1, p_offset: 0 } }]);
      const cards = elements(tree).filter((e) => e.type === LowStockCard);
      expect(cards).toHaveLength(1);
      expect((cards[0].props as { counts: unknown }).counts).toEqual({ out: 3, low: 9 });
    },
  );

  it.each(['fulfilment_operator', 'priest_coordinator', 'prohithar'] as const)('AC-14 as %s: no low-stock rpc at all and no card', async (p) => {
    const [{ default: Page }, LowStockCard] = await pageThen(dashboard, card);
    as(p);
    const tree = await Page(props({}));
    expect(state.rpcs).toEqual([]);
    expect(elements(tree).filter((e) => e.type === LowStockCard)).toHaveLength(0);
  });

  it('AC-14 { data: null } → the card shows zero counts; the page never throws', async () => {
    const [{ default: Page }, LowStockCard] = await pageThen(dashboard, card);
    as('store_admin');
    const tree = await Page(props({}));
    const cards = elements(tree).filter((e) => e.type === LowStockCard);
    expect(cards).toHaveLength(1);
    expect((cards[0].props as { counts: unknown }).counts).toEqual({ out: 0, low: 0 });
  });

  it('AC-14 an rpc error → the card\'s "couldn\'t check" state (counts null); the rest of the page renders', async () => {
    state.rpcImpl = () => ({ data: null, error: BOOM });
    const [{ default: Page }, LowStockCard] = await pageThen(dashboard, card);
    as('inventory_operator');
    const tree = await Page(props({}));
    const cards = elements(tree).filter((e) => e.type === LowStockCard);
    expect(cards).toHaveLength(1);
    expect((cards[0].props as { counts: unknown }).counts).toBeNull();
    expect(positionOf(tree, (n) => n === messages.admin.dashboardEmpty)).toBeGreaterThanOrEqual(0);
  });

  it('Part B §7 the card sits before the 01 placeholder card, which keeps messages.admin.dashboardEmpty', async () => {
    const [{ default: Page }, LowStockCard] = await pageThen(dashboard, card);
    as('store_admin');
    const tree = await Page(props({}));
    const cardAt = positionOf(tree, (n) => isValidElement(n) && n.type === LowStockCard);
    const emptyAt = positionOf(tree, (n) => n === messages.admin.dashboardEmpty);
    expect(cardAt).toBeGreaterThanOrEqual(0);
    expect(emptyAt).toBeGreaterThan(cardAt);
  });
});

describe('FR-2 /admin/inventory sub-nav count (step 18)', () => {
  const subnav = () => loadExport<unknown>('@/components/admin/inventory/inventory-subnav', 'InventorySubnav');

  it.each(['store_admin', 'inventory_operator'] as const)('AC-14 as %s: one count call (p_limit 1) and InventorySubnav lowCount = out + low', async (p) => {
    state.rpcImpl = (fn, args) =>
      fn === 'admin_low_stock' && args.p_limit === 1 ? { data: [LOW_ROW({ out_count: 2, low_count: 5 })], error: null } : { data: [], error: null };
    const [{ default: Page }, InventorySubnav] = await pageThen(() => load('@/app/admin/inventory/page'), subnav);
    as(p);
    const tree = await Page(props({}));
    const counts = lowStockCalls();
    expect(counts).toHaveLength(1);
    expect(counts[0].args).toEqual({ p_status: null, p_limit: 1, p_offset: 0 });
    const navs = elements(tree).filter((e) => e.type === InventorySubnav);
    expect(navs).toHaveLength(1);
    expect(navs[0].props).toMatchObject({ current: 'all', lowCount: 7 });
  });

  it('FR-2 a failed count → "Low stock" with no number (lowCount null); the list read still happens and the page renders', async () => {
    state.rpcImpl = (fn) => (fn === 'admin_low_stock' ? { data: null, error: BOOM } : { data: [], error: null });
    const [{ default: Page }, InventorySubnav] = await pageThen(() => load('@/app/admin/inventory/page'), subnav);
    as('inventory_operator');
    const tree = await Page(props({}));
    expect(state.rpcs.map((c) => c.fn)).toContain('admin_stock_variants');
    const navs = elements(tree).filter((e) => e.type === InventorySubnav);
    expect(navs).toHaveLength(1);
    expect((navs[0].props as { lowCount: unknown }).lowCount).toBeNull();
  });

  it('FR-2 { data: null } count → lowCount 0', async () => {
    const [{ default: Page }, InventorySubnav] = await pageThen(() => load('@/app/admin/inventory/page'), subnav);
    as('store_admin');
    const tree = await Page(props({}));
    const navs = elements(tree).filter((e) => e.type === InventorySubnav);
    expect((navs[0]?.props as { lowCount: unknown } | undefined)?.lowCount).toBe(0);
  });
});

describe('AC-12 /admin/inventory/low-stock list read and sub-nav (step 18)', () => {
  const subnav = () => loadExport<unknown>('@/components/admin/inventory/inventory-subnav', 'InventorySubnav');

  it.each([
    [{}, null],
    [{ show: 'out' }, 'out_of_stock'],
    [{ show: 'low' }, 'low_stock'],
    [{ show: 'bogus' }, null],
  ] as const)('AC-12 search %j → list read admin_low_stock(p_status %s, p_limit 25, p_offset 0)', async (search, status) => {
    state.rpcImpl = () => ({ data: [LOW_ROW()], error: null });
    const { default: Page } = await load('@/app/admin/inventory/low-stock/page');
    as('store_admin');
    await Page(props({}, search as Record<string, string>));
    const list = lowStockCalls().filter((c) => c.args.p_limit === 25);
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list[0].args).toEqual({ p_status: status, p_limit: 25, p_offset: 0 });
  });

  it('A11Y-20 the sub-nav on the low-stock page is current="low-stock" with lowCount = out_count + low_count (whole list)', async () => {
    state.rpcImpl = () => ({ data: [LOW_ROW({ out_count: 3, low_count: 9 })], error: null });
    const [{ default: Page }, InventorySubnav] = await pageThen(() => load('@/app/admin/inventory/low-stock/page'), subnav);
    as('inventory_operator');
    const tree = await Page(props({}, { show: 'out' }));
    const navs = elements(tree).filter((e) => e.type === InventorySubnav);
    expect(navs).toHaveLength(1);
    expect(navs[0].props).toMatchObject({ current: 'low-stock', lowCount: 12 });
    expect(state.rpcs.length).toBeLessThanOrEqual(3);
  });

  it('FR-2 every low-stock read failing → the error state with "Low stock" and no number (lowCount null)', async () => {
    state.rpcImpl = () => ({ data: null, error: BOOM });
    const [{ default: Page }, InventorySubnav] = await pageThen(() => load('@/app/admin/inventory/low-stock/page'), subnav);
    as('store_admin');
    const tree = await Page(props({}));
    const navs = elements(tree).filter((e) => e.type === InventorySubnav);
    expect((navs[0]?.props as { lowCount: unknown } | undefined)?.lowCount).toBeNull();
  });
});
