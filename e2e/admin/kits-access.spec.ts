// 04a step 15 — AC-27 over HTTP: the ten /admin/kits routes (unit twin: tests/unit/admin/kits-pages-require-role.test.ts;
// spec Part A AC-27, Part B §1 sub-nav, §8 list shell, §15 states, §16 titles; plan step 15, P5, P12).
// Hosted-safe (AC-33, zero-growth rule 1): GET only, the fixed fixture users, the fixture kits by their seeded UUIDs
// (tests/fixtures/kits.ts, supabase/seed.sql kit section), no SQL, no submit, no @writes. Desktop project only.
//   * store_admin: every route renders 200 with its h1 (H1), its tab title (TITLES) and the "Kit sections" sub-nav with
//     the right item marked aria-current="page". The "Price check" item text is "Price check" or "Price check (n)": the
//     count is not pinned here because other specs' fixtures may add attention rows (pinned in the unit twin).
//   * one route per other role → 403, the 01 AccessDenied page naming nothing about kits; anon → 307 sign-in.
//   * bad ids (malformed, missing, a tier of another kit, a missing pooja) → the admin 404, never a 500.
//   * admin pages are private: no `s-maxage` (Part B §16 "never cached").
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { H1, KITS_SUBNAV, TITLES } from '../../tests/fixtures/admin-kits-copy';
import { storageStatePath, type Principal } from '../../tests/fixtures/users';
import { contextAs, expectAccessDenied, MISSING_ID } from '../helpers/admin-catalogue';
import { expectAdminNotFound, FIXTURE, kitPaths, kitSections } from '../helpers/admin-kits';

const KIT_A = FIXTURE.kitA;
const STANDARD = FIXTURE.standardA;
const POOJA = FIXTURE.ganapathy;

type Current = 'kits' | 'poojas' | 'types' | 'price-check';
const SA_ROUTES: { name: string; path: string; h1: string; title: string; current: Current }[] = [
  { name: '/admin/kits', path: kitPaths.kits, h1: H1.kits, title: TITLES.kits, current: 'kits' },
  { name: '/admin/kits/new', path: kitPaths.kitNew, h1: H1.kitNew, title: TITLES.kitNew, current: 'kits' },
  { name: '/admin/kits/<A>', path: kitPaths.kit(KIT_A.id), h1: H1.kit(KIT_A.name), title: TITLES.kit(KIT_A.name), current: 'kits' },
  { name: '/admin/kits/<A>/tiers/new', path: kitPaths.tierNew(KIT_A.id), h1: H1.tierNew, title: TITLES.tierNew(KIT_A.name), current: 'kits' },
  {
    name: '/admin/kits/<A>/tiers/<Standard>',
    path: kitPaths.tier(KIT_A.id, STANDARD.id),
    h1: H1.tier(STANDARD.name, KIT_A.name),
    title: TITLES.tier(STANDARD.name, KIT_A.name),
    current: 'kits',
  },
  { name: '/admin/kits/price-check', path: kitPaths.priceCheck, h1: H1.priceCheck, title: TITLES.priceCheck, current: 'price-check' },
  { name: '/admin/kits/poojas', path: kitPaths.poojas, h1: H1.poojas, title: TITLES.poojas, current: 'poojas' },
  { name: '/admin/kits/poojas/new', path: kitPaths.poojaNew, h1: H1.poojaNew, title: TITLES.poojaNew, current: 'poojas' },
  { name: '/admin/kits/poojas/<Ganapathy>', path: kitPaths.pooja(POOJA.id), h1: H1.pooja(POOJA.name), title: TITLES.pooja(POOJA.name), current: 'poojas' },
  { name: '/admin/kits/types', path: kitPaths.types, h1: H1.types, title: TITLES.types, current: 'types' },
];

const SUBNAV_ITEMS: { current: Current; href: string; name: RegExp }[] = [
  { current: 'kits', href: '/admin/kits', name: new RegExp(`^${KITS_SUBNAV.kits}$`) },
  { current: 'poojas', href: '/admin/kits/poojas', name: new RegExp(`^${KITS_SUBNAV.poojas}$`) },
  { current: 'types', href: '/admin/kits/types', name: new RegExp(`^${KITS_SUBNAV.types}$`) },
  { current: 'price-check', href: '/admin/kits/price-check', name: new RegExp(`^${KITS_SUBNAV.priceCheck}( \\(\\d+\\))?$`) },
];

// One route per refused principal (Part A AC-27 table: SA only; everyone else 403, anon → sign-in).
const REFUSED: { principal: Principal; path: string }[] = [
  { principal: 'inventory_operator', path: kitPaths.kits },
  { principal: 'fulfilment_operator', path: kitPaths.kitNew },
  { principal: 'priest_coordinator', path: kitPaths.kit(KIT_A.id) },
  { principal: 'prohithar', path: kitPaths.poojas },
  { principal: 'customer', path: kitPaths.types },
];

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'the access matrix runs once, on desktop');
});

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  for (const r of SA_ROUTES) {
    test(`AC-27 ${r.name} as store_admin → 200, h1 "${r.h1}", title and Kit sections sub-nav (${r.current} current)`, async ({ page }) => {
      const res = await page.goto(r.path);
      expect(res?.status()).toBe(200);
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1).toHaveCount(1);
      await expect(h1).toHaveText(r.h1);
      await expect(page).toHaveTitle(r.title);
      const nav = kitSections(page);
      await expect(nav).toHaveCount(1);
      await expect(nav.getByRole('link')).toHaveCount(4);
      for (const item of SUBNAV_ITEMS) {
        const link = nav.getByRole('link', { name: item.name });
        await expect(link).toHaveAttribute('href', item.href);
        if (item.current === r.current) await expect(link).toHaveAttribute('aria-current', 'page');
        else await expect(link).not.toHaveAttribute('aria-current', 'page');
      }
      // Part B §16: admin pages are never cached publicly.
      expect(res?.headers()['cache-control'] ?? '').not.toMatch(/s-maxage/);
    });
  }

  test('Part B §1 the Admin nav marks "Poojas & kits" current on a kit sub-page', async ({ page }) => {
    await page.goto(kitPaths.types);
    const nav = page.getByRole('navigation', { name: messages.admin.navLabel });
    await expect(nav.getByRole('link', { name: messages.admin.sections.kits })).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('unknown and malformed ids (store_admin) → admin 404', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  const BAD: { name: string; path: string }[] = [
    { name: 'kit id not a uuid', path: kitPaths.kit('not-a-uuid') },
    { name: 'missing kit', path: kitPaths.kit(MISSING_ID) },
    { name: 'tiers/new of a missing kit', path: kitPaths.tierNew(MISSING_ID) },
    { name: 'tier id not a uuid', path: kitPaths.tier(KIT_A.id, 'not-a-uuid') },
    { name: 'missing tier', path: kitPaths.tier(KIT_A.id, MISSING_ID) },
    { name: "kit B's tier under kit A", path: kitPaths.tier(KIT_A.id, FIXTURE.kitB.tiers[0].id) },
    { name: 'pooja id not a uuid', path: kitPaths.pooja('not-a-uuid') },
    { name: 'missing pooja', path: kitPaths.pooja(MISSING_ID) },
  ];

  for (const b of BAD) {
    test(`AC-27 ${b.name} → 404 inside the admin shell`, async ({ page }) => {
      const res = await page.goto(b.path);
      await expectAdminNotFound(page, res?.status(), messages.notFound.title);
      await expect(page).toHaveTitle(`${messages.notFound.metaTitle} · Sannidhi`);
      await expect(page.getByRole('main')).not.toContainText(KIT_A.name);
    });
  }
});

for (const { principal, path } of REFUSED) {
  test(`AC-27 ${path.replace(KIT_A.id, '<A>')} as ${principal} → 403 Access denied, naming nothing`, async ({ browser }) => {
    const ctx = await contextAs(browser, principal);
    const page = await ctx.newPage();
    try {
      const res = await page.goto(path);
      await expectAccessDenied(page, res?.status());
      await expect(page).toHaveTitle(`${messages.accessDenied.metaTitle} · Sannidhi`);
      const main = page.getByRole('main');
      await expect(main).not.toContainText(KIT_A.name);
      await expect(main).not.toContainText(KITS_SUBNAV.priceCheck);
      await expect(kitSections(page)).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
}

test('AC-27 /admin/kits/<A>/tiers/<Standard> as anon → 307 /sign-in?next=<path>', async ({ browser }) => {
  const ctx = await contextAs(browser, 'anon');
  try {
    const path = kitPaths.tier(KIT_A.id, STANDARD.id);
    const res = await ctx.request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(path)}`);
  } finally {
    await ctx.close();
  }
});
