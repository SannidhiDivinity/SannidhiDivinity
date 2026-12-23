// 04a step 25 — menu and home go live only with data (spec Part A AC-20, FR-8, §6 rows nav-items / main-nav / site header
// / home; Part B §1 "Storefront nav", §3; A11Y-9; Part C row AC-20 "U main-nav-offerings: 4 combinations, never linked
// Festivals/Offers/Prohithar, once per request, rpc error or missing function → {false,false}, page renders", §3.4;
// plan P4, step 25).
// Contracts (builder):
//   '@/components/layout/nav-items'
//     export type NavItem = { label: string; href?: string };
//     export function mainNavItems(offerings: OfferingsDto): NavItem[]  — replaces the old constant (P4). Order and labels
//       unchanged (messages.nav.*): Home → '/', Shop Products → '/shop', Pooja Kits → '/kits' ONLY when
//       offerings.hasKits, Book a Prohithar (never an href), Poojas → '/poojas' ONLY when offerings.hasPoojas,
//       Festivals, Offers (never an href). An item without href keeps the "Coming soon" badge and no link.
//   '@/components/layout/main-nav'      MainNav({ layout, currentPath?, items: NavItem[] }) renders `items` (no import of
//       a constant); aria-current="page" on the link whose href equals currentPath.
//   '@/components/layout/main-nav-drawer'  MainNavDrawer({ currentPath?, items: NavItem[] }) passes items to its MainNav.
//   '@/components/layout/header'        Header({ currentPath?, account?, searchQuery?, navItems?: NavItem[] }) passes
//       navItems to both MainNavs; when navItems is absent (the client error page, catalogue-error) it uses
//       mainNavItems({ hasKits: false, hasPoojas: false }), so nothing links to a kit page from an error screen.
//   '@/components/layout/site-header'   async SiteHeader({ currentPath?, searchQuery? }) awaits getAccountSummary() and
//       getOfferingsForRequest() (from '@/server/services/catalogue-kits'; never getOfferings or an rpc of its own) and
//       renders <Header navItems={mainNavItems(offerings)} …/>. Any failure there renders the no-kits header (the
//       service is fail-soft; SiteHeader adds no throw path).
//   '@/app/(store)/page' (home) default async HomePage():
//       - awaits getOfferingsForRequest() once (the same cached loader as the header: one catalogue_offerings per request);
//       - Offerings "Pooja Kits" card: text catalogue.home.offerings.kitsText ("Ready-made kits for all your poojas");
//         when hasKits, a link messages.kits.exploreKits ("Explore kits", secondary button + arrow icon) → /kits and NO
//         "Coming soon" badge on that card; otherwise the "Coming soon" badge and no link (as today). "Book a Prohithar"
//         is unchanged (badge, no link).
//       - "Popular Pooja Kits": only when hasKits, one listKitRail(createPublicClient(), 4) call inside its own
//         try/catch; rendered as <KitRail kits={…}/> (tests/unit/components/kits/kit-rail.test.tsx), placed after the
//         "Shop by Category" section and before "New arrivals"; a failed rail read logs one console.error line and
//         renders no rail while the rest of the page renders; hasKits false → listKitRail is not called, no rail.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfferingsDto } from '@/lib/validation/kits';
import { card, category } from '../../../fixtures/catalogue-dtos';
import { K } from '../../../fixtures/kits-copy';
import { kitCard } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const account = vi.hoisted(() => ({ getAccountSummary: vi.fn(async () => null as { email: string; isStaff: boolean } | null) }));
vi.mock('@/server/auth/account', () => account);

/** The public client the real catalogue-kits service gets: rpc() behaviour is set per test. */
const pub = vi.hoisted(() => ({
  rpc: vi.fn<(fn: string, args?: unknown) => Promise<{ data: unknown; error: unknown }>>(async () => ({ data: [{ has_kits: false, has_poojas: false }], error: null })),
  create: vi.fn(),
}));
vi.mock('@/server/supabase/public', () => ({
  createPublicClient: pub.create.mockImplementation(() => ({ rpc: pub.rpc })),
}));

// The real service, with its exports spied so the tests can see who calls what (and override the home rail).
vi.mock('@/server/services/catalogue-kits', async (importOriginal) => {
  const real = await importOriginal<Record<string, (...a: unknown[]) => unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(real)) wrapped[k] = typeof v === 'function' ? vi.fn(v) : v;
  return wrapped;
});

const catalogue = vi.hoisted(() => ({
  getCategoryTreeForRequest: vi.fn(async () => [] as unknown[]),
  listNewArrivals: vi.fn(async () => [] as unknown[]),
}));
vi.mock('@/server/services/catalogue', async (importOriginal) => ({ ...(await importOriginal<object>()), ...catalogue }));

type NavItem = { label: string; href?: string };
type Kits = {
  getOfferings: ReturnType<typeof vi.fn>;
  getOfferingsForRequest: ReturnType<typeof vi.fn>;
  listKitRail: ReturnType<typeof vi.fn>;
};
let mainNavItems: (o: OfferingsDto) => NavItem[];
let MainNav: ComponentType<{ layout: 'inline' | 'stacked'; currentPath?: string; items: NavItem[] }>;
let Header: ComponentType<{ currentPath?: string; navItems?: NavItem[]; account?: { email: string; isStaff: boolean } | null }>;
let SiteHeader: (p: { currentPath?: string; searchQuery?: string }) => Promise<ReactElement>;
let kits: Kits;

beforeAll(async () => {
  // One after the other (plan P8: no Promise.all for cold imports).
  mainNavItems = await loadExport('@/components/layout/nav-items', 'mainNavItems');
  MainNav = await loadExport('@/components/layout/main-nav', 'MainNav');
  Header = await loadExport('@/components/layout/header', 'Header');
  SiteHeader = await loadExport('@/components/layout/site-header', 'SiteHeader');
  kits = (await import('@/server/services/catalogue-kits')) as unknown as Kits;
});

let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  pub.create.mockImplementation(() => ({ rpc: pub.rpc }));
  pub.rpc.mockImplementation(async () => ({ data: [{ has_kits: false, has_poojas: false }], error: null }));
  account.getAccountSummary.mockResolvedValue(null);
  logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

const NAV = { home: 'Home', shop: 'Shop Products', kits: 'Pooja Kits', priest: 'Book a Prohithar', poojas: 'Poojas', festivals: 'Festivals', offers: 'Offers' };
const COMING_SOON = 'Coming soon';
const offerRow = (hasKits: boolean, hasPoojas: boolean) => ({ data: [{ has_kits: hasKits, has_poojas: hasPoojas }], error: null });

// ------------------------------------------------------------------------------------------------ nav items (FR-8)

describe('AC-20 / FR-8 mainNavItems(offerings)', () => {
  it.each([
    [false, false, undefined, undefined],
    [true, false, '/kits', undefined],
    [false, true, undefined, '/poojas'],
    [true, true, '/kits', '/poojas'],
  ])('AC-20 hasKits=%s hasPoojas=%s → Pooja Kits %s, Poojas %s', (hasKits, hasPoojas, kitsHref, poojasHref) => {
    const items = mainNavItems({ hasKits, hasPoojas });
    expect(items.map((i) => i.label)).toEqual([NAV.home, NAV.shop, NAV.kits, NAV.priest, NAV.poojas, NAV.festivals, NAV.offers]);
    const href = (label: string) => items.find((i) => i.label === label)?.href;
    expect(href(NAV.home)).toBe('/');
    expect(href(NAV.shop)).toBe('/shop');
    expect(href(NAV.kits)).toBe(kitsHref);
    expect(href(NAV.poojas)).toBe(poojasHref);
    for (const never of [NAV.priest, NAV.festivals, NAV.offers]) expect(href(never), never).toBeUndefined();
  });
});

describe('AC-20 MainNav renders the items it is given', () => {
  it('A11Y-9 linked items are links (aria-current on the current one); the others carry "Coming soon" and no link', () => {
    render(<MainNav layout="inline" currentPath="/kits" items={mainNavItems({ hasKits: true, hasPoojas: false })} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: NAV.kits })).toHaveAttribute('href', '/kits');
    expect(within(nav).getByRole('link', { name: NAV.kits })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('link', { name: new RegExp(`^${NAV.poojas}`) })).toBeNull();
    const poojasItem = within(nav)
      .getAllByRole('listitem')
      .find((li) => (li.textContent ?? '').startsWith(NAV.poojas))!;
    expect(poojasItem.textContent).toContain(COMING_SOON);
    expect(within(nav).getByRole('link', { name: NAV.home })).not.toHaveAttribute('aria-current');
  });

  it('A11Y-9 /poojas is current on the pooja pages', () => {
    render(<MainNav layout="stacked" currentPath="/poojas" items={mainNavItems({ hasKits: true, hasPoojas: true })} />);
    expect(screen.getByRole('link', { name: NAV.poojas })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: NAV.kits })).not.toHaveAttribute('aria-current');
  });
});

describe('AC-20 Header passes the items to both navs; without items nothing kit-related links', () => {
  const kitLinks = (c: HTMLElement) => Array.from(c.querySelectorAll('nav[aria-label="Main"] a[href="/kits"]'));

  it('P4 navItems reach the inline nav and the Menu drawer nav', () => {
    const { container } = render(<Header currentPath="/kits" navItems={mainNavItems({ hasKits: true, hasPoojas: true })} />);
    expect(container.querySelectorAll('nav[aria-label="Main"]').length).toBe(2);
    expect(kitLinks(container)).toHaveLength(2);
    expect(container.querySelectorAll('nav[aria-label="Main"] a[href="/poojas"]')).toHaveLength(2);
  });

  it('§3.4 no navItems (client error page) → Pooja Kits and Poojas are "Coming soon", not links', () => {
    const { container } = render(<Header />);
    expect(kitLinks(container)).toHaveLength(0);
    expect(container.querySelectorAll('a[href="/poojas"]')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------ SiteHeader (P4)

async function renderSiteHeader(currentPath = '/') {
  const el = await SiteHeader({ currentPath });
  return render(el);
}
const mainLinks = (c: HTMLElement) =>
  Array.from(c.querySelectorAll('nav[aria-label="Main"] a')).map((a) => a.getAttribute('href'));

describe('AC-20 / P4 SiteHeader decides the links on the server, once per request', () => {
  it.each([
    [false, false, [] as string[]],
    [true, false, ['/kits']],
    [false, true, ['/poojas']],
    [true, true, ['/kits', '/poojas']],
  ])('AC-20 offerings %s / %s → kit links %j in the header', async (hasKits, hasPoojas, expected) => {
    pub.rpc.mockImplementation(async () => offerRow(hasKits, hasPoojas));
    const { container } = await renderSiteHeader('/kits');
    const hrefs = [...new Set(mainLinks(container))];
    expect(hrefs.filter((h) => h === '/kits' || h === '/poojas')).toEqual(expected);
    expect(hrefs).toEqual(expect.arrayContaining(['/', '/shop']));
  });

  it('P4 SiteHeader uses the shared cached loader once and never getOfferings or an rpc of its own', async () => {
    pub.rpc.mockImplementation(async () => offerRow(true, true));
    await renderSiteHeader();
    expect(kits.getOfferingsForRequest).toHaveBeenCalledTimes(1);
    expect(kits.getOfferings).not.toHaveBeenCalled();
    expect(pub.rpc.mock.calls.map((c) => c[0])).toEqual(['catalogue_offerings']);
    expect(account.getAccountSummary).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing function (dev before the migration)', async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.catalogue_offerings', details: null, hint: null } })],
    ['database error', async () => ({ data: null, error: { code: 'XX000', message: 'boom', details: null, hint: null } })],
    ['rpc throws', async () => {
      throw new Error('network down');
    }],
  ])('AC-20 / §3.4 %s → the header renders with no kit links', async (_name, impl) => {
    pub.rpc.mockImplementation(impl as never);
    const { container } = await renderSiteHeader('/');
    expect(pub.rpc, 'the header asked for the offerings').toHaveBeenCalledWith('catalogue_offerings');
    expect(container.querySelector('header')).not.toBeNull();
    expect(mainLinks(container)).not.toContain('/kits');
    expect(mainLinks(container)).not.toContain('/poojas');
    expect(container.textContent).toContain(COMING_SOON);
  });

  it('P4 creating the public client throws (missing env) → the header still renders, no kit links', async () => {
    pub.create.mockImplementation(() => {
      throw new Error('NEXT_PUBLIC_SUPABASE_URL must be set');
    });
    const { container } = await renderSiteHeader('/');
    expect(pub.create, 'the header tried to build the public client').toHaveBeenCalled();
    expect(container.querySelector('header')).not.toBeNull();
    expect(mainLinks(container)).not.toContain('/kits');
  });
});

// ------------------------------------------------------------------------------------------------ Home (Part B §3)

describe('AC-20 / AC-23 home: offerings card and "Popular Pooja Kits"', () => {
  type HomeModule = { default: () => Promise<ReactElement> };
  let HomePage: () => Promise<ReactElement>;

  beforeAll(async () => {
    vi.doMock('@/components/layout/site-header', () => ({ SiteHeader: () => <header data-testid="site-header-stub" /> }));
    HomePage = ((await import(/* @vite-ignore */ '@/app/(store)/page')) as HomeModule).default;
  });

  beforeEach(() => {
    catalogue.getCategoryTreeForRequest.mockResolvedValue([category()]);
    catalogue.listNewArrivals.mockResolvedValue([card()]);
  });

  async function renderHome(): Promise<HTMLElement> {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(await HomePage());
    document.body.replaceChildren(host);
    return host;
  }
  const offeringsCard = (host: HTMLElement, title: string) =>
    Array.from(host.querySelectorAll('li')).find((li) => li.querySelector('h3')?.textContent?.trim() === title) as HTMLElement;
  const region = (host: HTMLElement, name: string) => {
    const h2 = Array.from(host.querySelectorAll('h2')).find((h) => h.textContent?.trim() === name);
    return h2 ? (h2.closest('section') as HTMLElement | null) : null;
  };

  it('AC-20 with a visible kit: "Explore kits" → /kits on the Pooja Kits card, no badge there; Prohithar unchanged', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: true, hasPoojas: true });
    kits.listKitRail.mockResolvedValueOnce([kitCard()]);
    const host = await renderHome();
    const kitCardEl = offeringsCard(host, 'Pooja Kits');
    expect(kitCardEl).toBeDefined();
    expect(kitCardEl.textContent).toContain(K.kitsText);
    const links = Array.from(kitCardEl.querySelectorAll('a'));
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([[K.exploreKits, '/kits']]);
    expect(kitCardEl.textContent).not.toContain(COMING_SOON);
    const priest = offeringsCard(host, 'Book a Prohithar');
    expect(priest.textContent).toContain(COMING_SOON);
    expect(priest.querySelectorAll('a')).toHaveLength(0);
  });

  it('AC-23 the rail: one listKitRail(public client, 4) call, a "Popular Pooja Kits" section between Shop by Category and New arrivals', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: true, hasPoojas: false });
    kits.listKitRail.mockResolvedValueOnce([kitCard(), kitCard({ slug: 'navagraha-shanti-kit', name: 'Navagraha Shanti Kit', priceVaries: false })]);
    const host = await renderHome();
    expect(kits.listKitRail).toHaveBeenCalledTimes(1);
    expect(kits.listKitRail.mock.calls[0][1]).toBe(4);
    const rail = region(host, K.popularKits);
    expect(rail, 'rail section').not.toBeNull();
    expect(Array.from(rail!.querySelectorAll('article a')).map((a) => a.getAttribute('href'))).toEqual([
      '/kits/ganapathy-homam-kit',
      '/kits/navagraha-shanti-kit',
    ]);
    const h2s = Array.from(host.querySelectorAll('h2')).map((h) => h.textContent?.trim());
    const at = (n: string) => h2s.indexOf(n);
    expect(at('Shop by Category')).toBeGreaterThanOrEqual(0);
    expect(at('Shop by Category')).toBeLessThan(at(K.popularKits));
    expect(at(K.popularKits)).toBeLessThan(at('New arrivals'));
  });

  it('A11Y-9 no visible kit: the card keeps "Coming soon" and no link; no rail and no rail read', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: false, hasPoojas: false });
    const host = await renderHome();
    const kitCardEl = offeringsCard(host, 'Pooja Kits');
    expect(kitCardEl.textContent).toContain(COMING_SOON);
    expect(kitCardEl.textContent).toContain(K.kitsText);
    expect(kitCardEl.querySelectorAll('a')).toHaveLength(0);
    expect(region(host, K.popularKits)).toBeNull();
    expect(kits.listKitRail).not.toHaveBeenCalled();
    expect(host.querySelector('main a[href^="/kits"]')).toBeNull();
  });

  it('Part B §3 a failed rail read: no rail, logged, and the rest of home renders', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: true, hasPoojas: true });
    kits.listKitRail.mockRejectedValueOnce(new Error('rail down'));
    const host = await renderHome();
    expect(region(host, K.popularKits)).toBeNull();
    expect(region(host, 'New arrivals')).not.toBeNull();
    expect(offeringsCard(host, 'Pooja Kits').querySelector('a[href="/kits"]')).not.toBeNull();
    expect(logSpy).toHaveBeenCalled();
  });

  it('AC-20 / P4 home uses the shared offerings loader once and never getOfferings', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: false, hasPoojas: false });
    await renderHome();
    expect(kits.getOfferingsForRequest).toHaveBeenCalledTimes(1);
    expect(kits.getOfferings).not.toHaveBeenCalled();
  });

  it('AC-20 offerings fail soft (real loader, rpc error): home renders with the badge and no rail', async () => {
    pub.rpc.mockImplementation(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function', details: null, hint: null } }));
    const host = await renderHome();
    expect(pub.rpc, 'home asked for the offerings').toHaveBeenCalledWith('catalogue_offerings');
    expect(offeringsCard(host, 'Pooja Kits').textContent).toContain(COMING_SOON);
    expect(region(host, K.popularKits)).toBeNull();
    expect(region(host, 'New arrivals')).not.toBeNull();
  });

  it('FR-10 the offerings text no longer promises customisable kits', async () => {
    kits.getOfferingsForRequest.mockResolvedValueOnce({ hasKits: false, hasPoojas: false });
    const host = await renderHome();
    expect(host.textContent).not.toMatch(/customi[sz]/i);
  });
});
