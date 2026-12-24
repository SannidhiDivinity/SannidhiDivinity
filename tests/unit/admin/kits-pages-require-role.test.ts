// 04a step 15 — every /admin/kits/** route checks access on the server itself (spec Part A AC-27, NFR-S1, FR-1, FR-2;
// Part B §1 route map and sub-nav, §8 list URL state, §16 titles; plan step 15, P11: this file covers every route ×
// principal pair, e2e/admin/kits-access.spec.ts samples them over HTTP).
// Harness (03a/03b pattern): the Supabase client is mocked so the REAL requireRole() / staffViewer() in
// '@/server/auth/session' run (roles read from staff_roles). Unlike 03a/03b, the kit services are mocked
// ('@/server/services/admin-kits'; their DB contract is pinned by tests/unit/server/admin-kits-service.test.ts), so this
// file pins the page ↔ service contract. Modules are loaded by path at run time, so the file typechecks before the
// routes exist. tests/unit/admin/pages-require-role.test.ts (01) still loads /admin/kits with the REAL services and an
// rpc answering { data: null }: the list page must render then too.
//
// Contracts (builder, plan steps 15–20; shells may arrive at step 15 and grow later, these rules hold from step 15):
//   Routes (default-exported async page components taking Next 16 props { params: Promise, searchParams: Promise }):
//     '@/app/admin/kits/page'                              /admin/kits
//     '@/app/admin/kits/new/page'                          /admin/kits/new
//     '@/app/admin/kits/[id]/page'                         /admin/kits/<id>
//     '@/app/admin/kits/[id]/tiers/new/page'               /admin/kits/<id>/tiers/new
//     '@/app/admin/kits/[id]/tiers/[tierId]/page'          /admin/kits/<id>/tiers/<tierId>
//     '@/app/admin/kits/price-check/page'                  /admin/kits/price-check
//     '@/app/admin/kits/poojas/page'                       /admin/kits/poojas
//     '@/app/admin/kits/poojas/new/page'                   /admin/kits/poojas/new
//     '@/app/admin/kits/poojas/[id]/page'                  /admin/kits/poojas/<id>
//     '@/app/admin/kits/types/page'                        /admin/kits/types
//   1. requireRole('kits') FIRST: anon → redirect('/sign-in?next=…') (the section path is accepted, as 03a), every
//      signed-in principal except store_admin → forbidden(). Before it: no table but staff_roles, no rpc, no service call.
//   2. Ids after the guard: a malformed id / tierId (not a uuid) → notFound() with NO service call; getKitAdmin /
//      getTierAdmin / getPoojaAdmin returning null → notFound() (admin 404; a tier of another kit is null too).
//      Kit pages read getKitAdmin(db, id); the tier page reads getTierAdmin(db, id, tierId) (≤ 3 round trips inside);
//      tiers/new reads getKitAdmin(db, id); the pooja edit page reads getPoojaAdmin(db, id). `db` is the caller's
//      user-scoped client from createClient() (FR-1).
//   3. Sub-nav: every page returns <KitsSubnav current=… attentionCount=… /> ('@/components/admin/kits/kits-subnav')
//      DIRECTLY in its returned tree (not inside another component's render; no layout reads data). current: kits
//      pages and tier pages 'kits'; poojas pages 'poojas'; types 'types'; price check 'price-check'.
//      attentionCount = `total` of listPriceCheck(db, q) with q.show absent and page 1 (the unfiltered first page); a
//      rejected count → null (and the page still renders). Every page except /admin/kits/price-check makes exactly one
//      listPriceCheck call; the price-check page may serve the count from its own unfiltered first-page list read.
//   4. /admin/kits: ONE listKitsAdmin(db, q) where q = KitListQuery parsed leniently from the URL (invalid keys
//      dropped: `q` under 2 characters, `status` not active|inactive, `pooja` not a uuid or 'none', `page` not 1–401);
//      ONE listPoojasAdmin(db) for the "Pooja" filter; a rejected list read renders the error state (no throw).
//   5. /admin/kits/<id>: ONE getKitAdmin, ONE listPoojasAdmin (Kit details "Pooja (optional)" select and the checklist),
//      and <KitActivationPanel kit tiers pooja /> ('@/components/admin/kits/kit-activation-panel') directly in the tree
//      with kit = getKitAdmin().kit, tiers = getKitAdmin().tiers (same objects, same order), pooja = { name, isActive }
//      of the listPoojasAdmin row whose id is kit.poojaId, or null (no pooja, or not in the list).
//   6. generateMetadata({ params, searchParams }) (never throws, via staffViewer / adminPageTitle): titles of
//      tests/fixtures/admin-kits-copy.ts META_TITLES; a refused viewer gets messages.accessDenied.metaTitle and NO
//      service is called (a refused page names nothing); a missing or malformed kit / tier / pooja →
//      messages.notFound.metaTitle.
//   FR-2 note (open in the spec, see the handoff): the sub-nav count and the pooja select are reads FR-2 does not list.
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { META_TITLES } from '../../fixtures/admin-kits-copy';
import { loadExport } from '../../fixtures/load-component';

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
const svc = vi.hoisted(() => ({
  listPoojaTypesAdmin: vi.fn(),
  createPoojaType: vi.fn(),
  updatePoojaType: vi.fn(),
  setPoojaTypeActive: vi.fn(),
  listPoojasAdmin: vi.fn(),
  getPoojaAdmin: vi.fn(),
  createPooja: vi.fn(),
  updatePooja: vi.fn(),
  setPoojaActive: vi.fn(),
  listKitsAdmin: vi.fn(),
  getKitAdmin: vi.fn(),
  createKit: vi.fn(),
  updateKit: vi.fn(),
  setKitActive: vi.fn(),
  getTierAdmin: vi.fn(),
  saveTier: vi.fn(),
  setTierActive: vi.fn(),
  previewTier: vi.fn(),
  listPriceCheck: vi.fn(),
  getKitDiscountLimit: vi.fn(),
  setKitDiscountLimit: vi.fn(),
  kitUsage: vi.fn(),
  searchKitVariants: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/admin-kits', () => svc);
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
    usePathname: () => '/admin/kits',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-store-admin@sannidhi.test' };
const KID = 'a4a00000-0000-4000-8000-000000000001';
const TID = 'a4b00000-0000-4000-8000-000000000001';
const TID_OTHER = 'a4b00000-0000-4000-8000-0000000000f9';
const PID = 'a4c00000-0000-4000-8000-000000000001';
const POOJA_TYPE = 'a4f00000-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-0000000e4a00';
const T = '2026-12-23T10:00:01.000123+00:00';
const BOOM = new Error('boom');

const KIT = {
  id: KID,
  poojaId: PID,
  slug: 'ganapathy-homam-kit',
  name: 'Ganapathy Homam Kit',
  nameTa: null,
  description: null,
  imagePath: null,
  sortOrder: 10,
  isActive: false,
  defaultTierId: TID,
  popularTierId: null,
  updatedAt: T,
};
const TIER = {
  id: TID,
  slug: 'standard',
  name: 'Standard',
  nameTa: null,
  description: null,
  sortOrder: 20,
  isActive: true,
  isDefault: true,
  isPopular: false,
  pricingMode: 'calculated',
  fixedPricePaise: null,
  discountType: 'percent',
  discountValue: 1000,
  includedCount: 2,
  optionalCount: 0,
  itemsTotalPaise: 16000,
  mrpTotalPaise: 20000,
  pricePaise: 14400,
  savingPaise: 1600,
  discountBp: 1000,
  priceCheck: 'ok',
  availableKits: 5,
  limitingSku: 'E2E4A-X-CAM',
  stockStatus: 'in_stock',
  updatedAt: T,
};
const TIER_B = { ...TIER, id: 'a4b00000-0000-4000-8000-000000000002', slug: 'basic', name: 'Basic', sortOrder: 10, isDefault: false };
const POOJA_ROW = {
  id: PID,
  poojaTypeId: POOJA_TYPE,
  slug: 'ganapathy-homam',
  name: 'Ganapathy Homam',
  nameTa: null,
  description: null,
  imagePath: null,
  sortOrder: 10,
  isActive: true,
  updatedAt: T,
  typeName: 'Homam',
  kitCount: 1,
  activeKitCount: 0,
};

function as(principal: Principal) {
  state.claims = principal === 'anon' ? null : USER;
  state.roles = principal === 'anon' || principal === 'customer' ? [] : [principal];
}
const serviceCalls = () => Object.entries(svc).flatMap(([name, f]) => f.mock.calls.map((args) => ({ name, args })));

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
  for (const f of Object.values(svc)) f.mockReset();
  svc.listKitsAdmin.mockResolvedValue({ items: [], total: 0 });
  svc.listPriceCheck.mockResolvedValue({ items: [], total: 0 });
  svc.listPoojasAdmin.mockResolvedValue([]);
  svc.listPoojaTypesAdmin.mockResolvedValue([]);
  svc.getKitAdmin.mockResolvedValue(null);
  svc.getTierAdmin.mockResolvedValue(null);
  svc.getPoojaAdmin.mockResolvedValue(null);
  svc.getKitDiscountLimit.mockResolvedValue({ limitBp: 1500, updatedAt: T });
});

type PageModule = { default: (props: unknown) => unknown; generateMetadata?: (props: unknown) => Promise<{ title?: unknown }> };
const load = (spec: string): Promise<PageModule> => import(/* @vite-ignore */ spec) as Promise<PageModule>;
/** Page first, then a component it renders (never in parallel: cold-import double evaluation, plan P8). */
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

const PRINCIPALS: Principal[] = ['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar', 'customer', 'anon'];

// Part B §1 route map / Part A AC-27: SA ✓ everywhere; IO, FO, PC, PR, customer 403; anon → sign-in.
type Route = {
  name: string;
  path: string;
  module: string;
  params: Record<string, string>;
  current: 'kits' | 'poojas' | 'types' | 'price-check';
  /** what the page needs to render for store_admin (beyond the defaults) */
  seed?: () => void;
};
const seedKit = () => svc.getKitAdmin.mockResolvedValue({ kit: KIT, tiers: [TIER_B, TIER] });
const seedTier = () => svc.getTierAdmin.mockResolvedValue({ kit: KIT, tiers: [TIER_B, TIER], tier: TIER, lines: [] });
const seedPooja = () => svc.getPoojaAdmin.mockResolvedValue(POOJA_ROW);
const ROUTES: Route[] = [
  { name: '/admin/kits', path: '/admin/kits', module: '@/app/admin/kits/page', params: {}, current: 'kits' },
  { name: '/admin/kits/new', path: '/admin/kits/new', module: '@/app/admin/kits/new/page', params: {}, current: 'kits' },
  { name: '/admin/kits/<id>', path: `/admin/kits/${KID}`, module: '@/app/admin/kits/[id]/page', params: { id: KID }, current: 'kits', seed: seedKit },
  {
    name: '/admin/kits/<id>/tiers/new',
    path: `/admin/kits/${KID}/tiers/new`,
    module: '@/app/admin/kits/[id]/tiers/new/page',
    params: { id: KID },
    current: 'kits',
    seed: seedKit,
  },
  {
    name: '/admin/kits/<id>/tiers/<tierId>',
    path: `/admin/kits/${KID}/tiers/${TID}`,
    module: '@/app/admin/kits/[id]/tiers/[tierId]/page',
    params: { id: KID, tierId: TID },
    current: 'kits',
    seed: seedTier,
  },
  { name: '/admin/kits/price-check', path: '/admin/kits/price-check', module: '@/app/admin/kits/price-check/page', params: {}, current: 'price-check' },
  { name: '/admin/kits/poojas', path: '/admin/kits/poojas', module: '@/app/admin/kits/poojas/page', params: {}, current: 'poojas' },
  { name: '/admin/kits/poojas/new', path: '/admin/kits/poojas/new', module: '@/app/admin/kits/poojas/new/page', params: {}, current: 'poojas' },
  {
    name: '/admin/kits/poojas/<id>',
    path: `/admin/kits/poojas/${PID}`,
    module: '@/app/admin/kits/poojas/[id]/page',
    params: { id: PID },
    current: 'poojas',
    seed: seedPooja,
  },
  { name: '/admin/kits/types', path: '/admin/kits/types', module: '@/app/admin/kits/types/page', params: {}, current: 'types' },
];
const route = (name: string) => ROUTES.find((r) => r.name === name)!;

function expected(principal: Principal): 'render' | 'forbidden' | 'sign-in' {
  if (principal === 'anon') return 'sign-in';
  return principal === 'store_admin' ? 'render' : 'forbidden';
}

describe('AC-27 every /admin/kits/** route calls requireRole("kits") itself (10 routes × 7 principals)', () => {
  it('AC-27 the matrix covers the 10 routes of Part B §1', () => {
    expect(ROUTES).toHaveLength(10);
    expect(new Set(ROUTES.map((r) => r.module)).size).toBe(10);
  });

  for (const r of ROUTES) {
    for (const principal of PRINCIPALS) {
      const want = expected(principal);
      it(`AC-27 ${r.name} as ${principal} → ${want}`, async () => {
        const { default: Page } = await load(r.module);
        r.seed?.();
        as(principal);
        const got = await outcome(() => Page(props(r.params)));
        if (want === 'render') {
          expect(got).toBe('render');
          return;
        }
        if (want === 'forbidden') {
          expect(got).toBe('forbidden');
        } else {
          expect(got.startsWith('redirect /sign-in?next=')).toBe(true);
          const next = decodeURIComponent(got.slice('redirect /sign-in?next='.length));
          expect(next.startsWith('/admin/kits')).toBe(true);
          expect(r.path.startsWith(next.split('?')[0])).toBe(true);
        }
        // NFR-S1: the guard runs before any kit read.
        expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
        expect(state.rpcs).toEqual([]);
        expect(serviceCalls()).toEqual([]);
      });
    }
  }
});

describe('AC-27 / Part B §1 unknown, foreign and malformed ids → admin 404 after the guard', () => {
  const ID_ROUTES: [string, Record<string, string>, Record<string, string>][] = [
    ['/admin/kits/<id>', { id: MISSING }, { id: 'not-a-uuid' }],
    ['/admin/kits/<id>/tiers/new', { id: MISSING }, { id: 'not-a-uuid' }],
    ['/admin/kits/<id>/tiers/<tierId>', { id: KID, tierId: MISSING }, { id: KID, tierId: 'not-a-uuid' }],
    ['/admin/kits/poojas/<id>', { id: MISSING }, { id: '123' }],
  ];

  for (const [name, missing, malformed] of ID_ROUTES) {
    it(`Part B §1 ${name}: a well-formed id the service does not find → notFound()`, async () => {
      const { default: Page } = await load(route(name).module);
      as('store_admin');
      expect(await outcome(() => Page(props(missing)))).toBe('not-found');
    });

    it(`Part B §1 ${name}: a malformed id → notFound() with no service call`, async () => {
      const { default: Page } = await load(route(name).module);
      as('store_admin');
      expect(await outcome(() => Page(props(malformed)))).toBe('not-found');
      expect(serviceCalls().filter((c) => /^(get|list)(Kit|Tier|Pooja)/.test(c.name) && c.name !== 'listPriceCheck')).toEqual([]);
    });

    it(`NFR-S1 ${name}: a malformed id as fulfilment_operator → forbidden; as anon → sign-in (guard before the id check)`, async () => {
      const { default: Page } = await load(route(name).module);
      as('fulfilment_operator');
      expect(await outcome(() => Page(props(malformed)))).toBe('forbidden');
      as('anon');
      expect((await outcome(() => Page(props(malformed)))).startsWith('redirect /sign-in?next=')).toBe(true);
    });
  }

  it('Part B §1 a malformed kit id on the tier page → notFound() with no service call', async () => {
    const { default: Page } = await load(route('/admin/kits/<id>/tiers/<tierId>').module);
    as('store_admin');
    expect(await outcome(() => Page(props({ id: 'nope', tierId: TID })))).toBe('not-found');
    expect(svc.getTierAdmin).not.toHaveBeenCalled();
  });

  it('FR-2 the tier page reads getTierAdmin(db, kitId, tierId) once; a tier of another kit (null) → notFound()', async () => {
    const { default: Page } = await load(route('/admin/kits/<id>/tiers/<tierId>').module);
    as('store_admin');
    expect(await outcome(() => Page(props({ id: KID, tierId: TID_OTHER })))).toBe('not-found');
    expect(svc.getTierAdmin).toHaveBeenCalledTimes(1);
    expect(svc.getTierAdmin).toHaveBeenCalledWith(client, KID, TID_OTHER);
  });

  it('FR-1 the kit page reads getKitAdmin(db, id) with the caller\'s user-scoped client', async () => {
    const { default: Page } = await load(route('/admin/kits/<id>').module);
    as('store_admin');
    expect(await outcome(() => Page(props({ id: MISSING })))).toBe('not-found');
    expect(svc.getKitAdmin).toHaveBeenCalledWith(client, MISSING);
  });

  it('FR-1 the pooja page reads getPoojaAdmin(db, id) once', async () => {
    const { default: Page } = await load(route('/admin/kits/poojas/<id>').module);
    as('store_admin');
    await outcome(() => Page(props({ id: MISSING })));
    expect(svc.getPoojaAdmin).toHaveBeenCalledTimes(1);
    expect(svc.getPoojaAdmin).toHaveBeenCalledWith(client, MISSING);
  });
});

describe('Part B §1 "Kit sections" sub-nav on every page, with the price-check count', () => {
  const subnav = () => loadExport<unknown>('@/components/admin/kits/kits-subnav', 'KitsSubnav');

  for (const r of ROUTES) {
    it(`Part B §1 ${r.name} renders KitsSubnav current="${r.current}" attentionCount = the unfiltered total`, async () => {
      svc.listPriceCheck.mockResolvedValue({ items: [], total: 7 });
      const [{ default: Page }, KitsSubnav] = await pageThen(() => load(r.module), subnav);
      r.seed?.();
      as('store_admin');
      const tree = await Page(props(r.params));
      const navs = elements(tree).filter((e) => e.type === KitsSubnav);
      expect(navs).toHaveLength(1);
      expect(navs[0].props).toMatchObject({ current: r.current, attentionCount: 7 });
      const countCalls = svc.listPriceCheck.mock.calls.filter(([, q]) => (q as { show?: string } | undefined)?.show === undefined);
      expect(countCalls.length).toBeGreaterThanOrEqual(1);
      for (const [db, q] of countCalls) {
        expect(db).toBe(client);
        expect(Number((q as { page?: number } | undefined)?.page ?? 1)).toBe(1);
      }
      if (r.current !== 'price-check') expect(svc.listPriceCheck).toHaveBeenCalledTimes(1);
    });
  }

  it.each(['/admin/kits', '/admin/kits/<id>', '/admin/kits/types'])('FR-2 %s: a failed count → attentionCount null; the page still renders', async (name) => {
    svc.listPriceCheck.mockRejectedValue(BOOM);
    const r = route(name);
    const [{ default: Page }, KitsSubnav] = await pageThen(() => load(r.module), subnav);
    r.seed?.();
    as('store_admin');
    const tree = await Page(props(r.params));
    const navs = elements(tree).filter((e) => e.type === KitsSubnav);
    expect((navs[0]?.props as { attentionCount?: unknown } | undefined)?.attentionCount).toBeNull();
  });

  it('Part B §1 a zero count is passed as 0 (KitsSubnav shows plain "Price check")', async () => {
    const [{ default: Page }, KitsSubnav] = await pageThen(() => load('@/app/admin/kits/page'), subnav);
    as('store_admin');
    const tree = await Page(props({}));
    expect((elements(tree).find((e) => e.type === KitsSubnav)?.props as { attentionCount?: unknown } | undefined)?.attentionCount).toBe(0);
  });
});

describe('Part B §8 /admin/kits list read (URL state, lenient)', () => {
  const listArg = () => {
    expect(svc.listKitsAdmin).toHaveBeenCalledTimes(1);
    const [db, q] = svc.listKitsAdmin.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(db).toBe(client);
    return q;
  };

  it('Part B §8 q, status, pooja and page reach listKitsAdmin as the KitListQuery output', async () => {
    const { default: Page } = await load('@/app/admin/kits/page');
    as('store_admin');
    await Page(props({}, { q: 'ganapathy', status: 'active', pooja: PID, page: '2' }));
    const q = listArg();
    expect(q).toMatchObject({ q: 'ganapathy', status: 'active', pooja: PID });
    expect(Number(q.page)).toBe(2);
  });

  it("Part B §8 pooja=none (kits without a pooja) and status=inactive", async () => {
    const { default: Page } = await load('@/app/admin/kits/page');
    as('store_admin');
    await Page(props({}, { pooja: 'none', status: 'inactive' }));
    expect(listArg()).toMatchObject({ pooja: 'none', status: 'inactive' });
  });

  it('Part B §1 invalid values are ignored: 1-character q, unknown status, bad pooja, page 0', async () => {
    const { default: Page } = await load('@/app/admin/kits/page');
    as('store_admin');
    expect(await outcome(() => Page(props({}, { q: 'a', status: 'bogus', pooja: 'bad', page: '0' })))).toBe('render');
    const q = listArg();
    expect(q.q).toBeUndefined();
    expect(q.status).toBeUndefined();
    expect(q.pooja).toBeUndefined();
    expect(Number(q.page ?? 1)).toBe(1);
  });

  it('Part B §8 the "Pooja" filter reads listPoojasAdmin(db) once; nothing else but the count', async () => {
    const { default: Page } = await load('@/app/admin/kits/page');
    as('store_admin');
    await Page(props({}));
    expect(svc.listPoojasAdmin).toHaveBeenCalledTimes(1);
    expect(svc.listPoojasAdmin).toHaveBeenCalledWith(client);
    expect(serviceCalls().map((c) => c.name).sort()).toEqual(['listKitsAdmin', 'listPoojasAdmin', 'listPriceCheck']);
    expect(state.rpcs).toEqual([]);
    expect(state.tables.filter((t) => t !== 'staff_roles')).toEqual([]);
  });

  it('Part B §8 a failed list read renders the error state (no throw)', async () => {
    svc.listKitsAdmin.mockRejectedValue(BOOM);
    const { default: Page } = await load('@/app/admin/kits/page');
    as('store_admin');
    expect(await outcome(() => Page(props({})))).toBe('render');
    // non-vacuous: the list was actually read (the 01 "Coming soon" page renders without any read)
    expect(svc.listKitsAdmin).toHaveBeenCalledTimes(1);
  });
});

describe('Part B §9 /admin/kits/<id>: reads and the Shop status panel', () => {
  const panel = () => loadExport<unknown>('@/components/admin/kits/kit-activation-panel', 'KitActivationPanel');

  it('FR-2 one getKitAdmin, one listPoojasAdmin, one count; KitActivationPanel gets the kit, its tiers and the pooja', async () => {
    seedKit();
    svc.listPoojasAdmin.mockResolvedValue([{ ...POOJA_ROW, id: 'a4c00000-0000-4000-8000-0000000000aa', name: 'Other' }, POOJA_ROW]);
    const [{ default: Page }, KitActivationPanel] = await pageThen(() => load('@/app/admin/kits/[id]/page'), panel);
    as('store_admin');
    const tree = await Page(props({ id: KID }));
    expect(serviceCalls().map((c) => c.name).sort()).toEqual(['getKitAdmin', 'listPoojasAdmin', 'listPriceCheck']);
    expect(state.rpcs).toEqual([]);
    const panels = elements(tree).filter((e) => e.type === KitActivationPanel);
    expect(panels).toHaveLength(1);
    const p = panels[0].props as { kit: unknown; tiers: unknown[]; pooja: unknown };
    expect(p.kit).toBe(KIT);
    expect(p.tiers).toEqual([TIER_B, TIER]);
    expect(p.pooja).toEqual({ name: POOJA_ROW.name, isActive: POOJA_ROW.isActive });
  });

  it('Part B §9 a kit without a pooja (or whose pooja is not listed) → pooja null', async () => {
    svc.getKitAdmin.mockResolvedValue({ kit: { ...KIT, poojaId: null }, tiers: [] });
    svc.listPoojasAdmin.mockResolvedValue([POOJA_ROW]);
    const [{ default: Page }, KitActivationPanel] = await pageThen(() => load('@/app/admin/kits/[id]/page'), panel);
    as('store_admin');
    const tree = await Page(props({ id: KID }));
    expect((elements(tree).find((e) => e.type === KitActivationPanel)?.props as { pooja?: unknown } | undefined)?.pooja).toBeNull();
  });
});

describe('Part B §16 titles (a refused page names nothing)', () => {
  const title = async (module: string, params: Record<string, string> = {}) => {
    const mod = await load(module);
    expect(typeof mod.generateMetadata, `${module} exports generateMetadata`).toBe('function');
    return (await mod.generateMetadata!(props(params))).title;
  };

  it.each([
    ['/admin/kits', META_TITLES.kits],
    ['/admin/kits/new', META_TITLES.kitNew],
    ['/admin/kits/price-check', META_TITLES.priceCheck],
    ['/admin/kits/poojas', META_TITLES.poojas],
    ['/admin/kits/poojas/new', META_TITLES.poojaNew],
    ['/admin/kits/types', META_TITLES.types],
  ])('A11Y-18 %s as store_admin → "%s"', async (name, want) => {
    as('store_admin');
    expect(await title(route(name).module)).toBe(want);
  });

  it('A11Y-18 kit page → "{kit} · Admin"; add tier → "Add tier · {kit} · Admin"', async () => {
    seedKit();
    as('store_admin');
    expect(await title(route('/admin/kits/<id>').module, { id: KID })).toBe(META_TITLES.kit(KIT.name));
    expect(await title(route('/admin/kits/<id>/tiers/new').module, { id: KID })).toBe(META_TITLES.tierNew(KIT.name));
  });

  it('A11Y-18 tier page → "{tier} · {kit} · Admin"', async () => {
    seedTier();
    as('store_admin');
    expect(await title(route('/admin/kits/<id>/tiers/<tierId>').module, { id: KID, tierId: TID })).toBe(META_TITLES.tier(TIER.name, KIT.name));
  });

  it('A11Y-18 pooja page → "{pooja} · Admin"', async () => {
    seedPooja();
    as('store_admin');
    expect(await title(route('/admin/kits/poojas/<id>').module, { id: PID })).toBe(META_TITLES.pooja(POOJA_ROW.name));
  });

  for (const r of ROUTES) {
    it.each(['inventory_operator', 'customer', 'anon'] as const)(`AC-27 ${r.name} as %s → the 403 title and no service call`, async (p) => {
      r.seed?.();
      as(p);
      expect(await title(r.module, r.params)).toBe(messages.accessDenied.metaTitle);
      expect(serviceCalls()).toEqual([]);
    });
  }

  it.each([
    ['/admin/kits/<id>', { id: MISSING }],
    ['/admin/kits/<id>', { id: 'not-a-uuid' }],
    ['/admin/kits/<id>/tiers/new', { id: MISSING }],
    ['/admin/kits/<id>/tiers/<tierId>', { id: KID, tierId: MISSING }],
    ['/admin/kits/<id>/tiers/<tierId>', { id: KID, tierId: 'not-a-uuid' }],
    ['/admin/kits/poojas/<id>', { id: MISSING }],
  ] as const)('Part B §1 %s %j missing or malformed → the 404 title', async (name, params) => {
    as('store_admin');
    expect(await title(route(name).module, params)).toBe(messages.notFound.metaTitle);
  });
});
