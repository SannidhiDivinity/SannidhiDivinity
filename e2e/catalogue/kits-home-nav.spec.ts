// 04a step 25 — menu and home go live with data (spec Part A AC-20, AC-23 rail; Part B §1 storefront nav, §3; A11Y-3
// "3 taps", A11Y-9 data branch; Part C rows AC-20 "E kits-home-nav.spec.ts hosted-safe", A11Y-3, A11Y-9; plan step 25).
// Read-only on the fixture kits and poojas (both exist, so the data branch holds): hosted-safe, untagged, both
// projects. The no-data branch (no visible kit or pooja) is @writes @local-only in e2e/admin/kits-visibility.spec.ts.
// Builder contract: tests/unit/components/layout/main-nav-offerings.test.tsx (nav items, header, home card and rail)
// and tests/unit/components/kits/kit-rail.test.tsx. The rail is listKitRail(4) = the first 4 of /api/v1/kits (admin
// order, out of stock last); the fixture kits (sort 10, 20) are its first two, test kits (sort ≥ 9000) never precede
// them.
import { expect, test, type Page } from '@playwright/test';
import { KIT_A, KIT_B } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { isMobile, mainNav } from '../helpers/catalogue';
import { kitCard, kitCardSlugs } from '../helpers/kits-storefront';

const NAV = { kits: 'Pooja Kits', poojas: 'Poojas', priest: 'Book a Prohithar', festivals: 'Festivals', offers: 'Offers' };
const rail = (page: Page) => page.getByRole('region', { name: K.popularKits });
const offeringsCard = (page: Page, title: string) =>
  page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

test.describe('A11Y-9 nav links live with data', () => {
  test('A11Y-9 "Pooja Kits" → /kits and "Poojas" → /poojas are links with 200 targets; Prohithar, Festivals, Offers are not', async ({ page, request }) => {
    await page.goto('/');
    const nav = await mainNav(page);
    await expect(nav.getByRole('link', { name: NAV.kits, exact: true })).toHaveAttribute('href', '/kits');
    await expect(nav.getByRole('link', { name: NAV.poojas, exact: true })).toHaveAttribute('href', '/poojas');
    for (const name of [NAV.priest, NAV.festivals, NAV.offers]) await expect(nav.getByRole('link', { name: new RegExp(`^${name}`) }), name).toHaveCount(0);
    for (const href of ['/kits', '/poojas']) expect((await request.get(href)).status(), href).toBe(200);
  });

  test('A11Y-9 aria-current="page" on "Pooja Kits" across /kits pages and on "Poojas" across /poojas pages', async ({ page }) => {
    for (const [path, name] of [
      ['/kits', NAV.kits],
      [`/kits/${KIT_A.slug}`, NAV.kits],
      ['/poojas', NAV.poojas],
      ['/poojas/ganapathy-homam', NAV.poojas],
    ] as const) {
      await page.goto(path);
      const nav = await mainNav(page);
      await expect(nav.getByRole('link', { name, exact: true }), path).toHaveAttribute('aria-current', 'page');
      if (isMobile(page)) await page.keyboard.press('Escape');
    }
  });
});

test.describe('AC-20 home offerings card and AC-23 rail', () => {
  test('AC-20 the "Pooja Kits" offerings card: "Ready-made kits for all your poojas" and "Explore kits" → /kits, no badge', async ({ page }) => {
    await page.goto('/');
    const kitsCard = offeringsCard(page, 'Pooja Kits');
    await expect(kitsCard).toContainText(K.kitsText);
    await expect(kitsCard.getByRole('link', { name: K.exploreKits })).toHaveAttribute('href', '/kits');
    await expect(kitsCard).not.toContainText('Coming soon');
    const priest = offeringsCard(page, 'Book a Prohithar');
    await expect(priest).toContainText('Coming soon');
    await expect(priest.getByRole('link')).toHaveCount(0);
  });

  test('AC-23 "Popular Pooja Kits": ≤ 4 cards in admin order (fixture kits A then B first), "View all" → /kits', async ({ page, request }) => {
    const api = (await (await request.get('/api/v1/kits?pageSize=4')).json()) as { data: { slug: string }[] };
    expect(api.data.slice(0, 2).map((k) => k.slug)).toEqual([KIT_A.slug, KIT_B.slug]);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2, name: K.popularKits })).toBeVisible();
    const slugs = await kitCardSlugs(rail(page));
    expect(slugs.length).toBeGreaterThan(0);
    expect(slugs.length).toBeLessThanOrEqual(4);
    expect(slugs.slice(0, 2)).toEqual([KIT_A.slug, KIT_B.slug]);
    // Slots 3–4 belong to parallel test kits (sort ≥ 9000) when any exist, so only the fixture slots are pinned.
    await expect(rail(page).getByRole('link', { name: K.viewAll, exact: true })).toHaveAttribute('href', '/kits');
    await expect(kitCard(rail(page), KIT_A.slug)).toContainText(new RegExp(`${K.from}\\s+₹244`));
  });

  test('Part B §3 the rail sits after "Shop by Category" and before "New arrivals"', async ({ page }) => {
    await page.goto('/');
    const h2s = (await page.getByRole('main').getByRole('heading', { level: 2 }).allInnerTexts()).map((h) => h.trim());
    const at = (n: string) => h2s.indexOf(n);
    expect(at('Shop by Category')).toBeGreaterThanOrEqual(0);
    expect(at('Shop by Category')).toBeLessThan(at(K.popularKits));
    expect(at(K.popularKits)).toBeLessThan(at('New arrivals'));
  });

  test('A11Y-7 home shows no "customisable", wishlist or cart wording', async ({ page }) => {
    await page.goto('/');
    const body = (await page.getByRole('main').innerText()).replace(/\s+/g, ' ');
    expect(body).not.toMatch(/customi[sz]/i);
    await expect(page.getByRole('main').getByRole('button', { name: /add to cart|wishlist/i })).toHaveCount(0);
  });
});

test.describe('A11Y-3 three taps from home to a kit\'s contents and price', () => {
  test('A11Y-3 one tap on a rail card shows the default tier price and "What\'s in the kit"', async ({ page }) => {
    await page.goto('/');
    await kitCard(rail(page), KIT_A.slug).getByRole('link').click(); // tap 1
    await expect(page).toHaveURL((u) => u.pathname === `/kits/${KIT_A.slug}`);
    await expect(page.getByRole('main')).toContainText('₹716');
    await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeVisible();
  });

  test('A11Y-3 from the main nav: (Menu →) "Pooja Kits" → a kit card reaches the same in 3 taps or fewer', async ({ page }) => {
    await page.goto('/');
    const nav = await mainNav(page); // tap 1 below 1024 px: Menu
    await nav.getByRole('link', { name: NAV.kits, exact: true }).click(); // tap 2
    await expect(page).toHaveURL((u) => u.pathname === '/kits');
    await kitCard(page.getByRole('main'), KIT_A.slug).getByRole('link').click(); // tap 3
    await expect(page.getByRole('main')).toContainText('₹716');
    await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeVisible();
  });
});
