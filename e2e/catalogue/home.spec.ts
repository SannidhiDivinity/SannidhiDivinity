// 02 step 13 — Home `/` with the catalogue (AC-1, AC-2 as C8; spec Part B §1–§3; header search C2; nav).
// Read-only GETs on the fixture catalogue (supabase/seed.sql; contract tests/fixtures/catalogue.ts): hosted-safe on
// dev/staging, NOT @smoke (prod has no fixture catalogue; the fixture-independent home check is in smoke.spec.ts).
// Builder contract (beyond the components' unit-test contracts):
// - `<section aria-labelledby>` per catalogue section, so each is a region named by its h2:
//   "Shop by Category" (CategoryRail: one tile link per visible top-level category, rail order) and
//   "New arrivals" (ProductGrid of catalogue_products(sort 'newest', limit 8); all 8 visible ≥ 1024 px,
//   exactly 4 visible below 1024 px).
// - "View all products" → /shop (under the rail); "View all" → /shop?sort=newest (New arrivals).
// - Hero CTA and the "Shop Products" main-nav item link to /shop; nav item gets aria-current="page" on /shop.
// - Header SearchBox (role="search", action="/shop") on every storefront page.
// - Offerings cards: Book a Prohithar carries a "Coming soon" badge and no link; Pooja Kits links to /kits ("Explore
//   kits", and the "Popular Pooja Kits" rail) only when a kit is visible, so there are no dead links (04a: spec Part C
//   §6 #4, approved by Raja 2026-12-23, S7).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { HIDDEN_CATEGORY, KUMKUM, NEW_ARRIVALS_LIMIT, PAGE_SIZE, SUB_CATEGORIES, TOP_LEVEL_CATEGORIES, VISIBLE_PRODUCT_COUNT } from '../../tests/fixtures/catalogue';
import { API, c, cardSlugs, cards, isMobile, mainNav, rupees } from '../helpers/catalogue';

type Card = { slug: string; name: string; pricePaise: number; mrpPaise: number; discountPercent: number | null; stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock'; variantCount: number };

const rail = (page: import('@playwright/test').Page) => page.getByRole('region', { name: c.shopByCategory });
const arrivals = (page: import('@playwright/test').Page) => page.getByRole('region', { name: c.newArrivals });

test.describe('home catalogue sections', () => {
  test('AC-1 "Shop by Category" is an h2 section listing every visible top-level category in rail order', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 2, name: c.shopByCategory })).toBeVisible();
    const links = rail(page).getByRole('list').first().getByRole('link');
    await expect(links).toHaveCount(TOP_LEVEL_CATEGORIES.length);
    const got = await links.evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href'), name: (a.textContent ?? '').replace(/\s+/g, ' ').trim() })));
    expect(got).toEqual(TOP_LEVEL_CATEGORIES.map((cat) => ({ href: `/shop/${cat.slug}`, name: cat.name })));
  });

  test('AC-1 the rail never shows the inactive category or sub-categories', async ({ page }) => {
    await page.goto('/');
    const hrefs = await rail(page).getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).not.toContain(`/shop/${HIDDEN_CATEGORY.slug}`);
    for (const sub of SUB_CATEGORIES) expect(hrefs).not.toContain(`/shop/${sub.slug}`);
    await expect(page.getByText(HIDDEN_CATEGORY.name, { exact: true })).toHaveCount(0);
  });

  test('AC-1 a category tile opens /shop/<slug>', async ({ page }) => {
    await page.goto('/');
    const first = TOP_LEVEL_CATEGORIES[0];
    await rail(page).getByRole('link', { name: first.name, exact: true }).click();
    await expect(page).toHaveURL((u) => u.pathname === `/shop/${first.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: first.name })).toBeVisible();
  });

  test('AC-1 "View all products" under the rail goes to /shop', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('main').getByRole('link', { name: c.viewAllProducts })).toHaveAttribute('href', '/shop');
  });

  test('AC-2 / C8 "New arrivals" shows the first 8 of sort=newest (4 below 1024 px), in API order', async ({ page, request }) => {
    const api = (await (await request.get(`${API}/products?sort=newest&pageSize=${NEW_ARRIVALS_LIMIT}`)).json()) as { data: Card[] };
    expect(api.data).toHaveLength(NEW_ARRIVALS_LIMIT);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2, name: c.newArrivals })).toBeVisible();
    const section = arrivals(page);
    const visible = cards(section).filter({ visible: true });
    const expectedVisible = isMobile(page) ? 4 : NEW_ARRIVALS_LIMIT;
    await expect(visible).toHaveCount(expectedVisible);
    const slugs = await cardSlugs(section);
    expect(slugs.slice(0, expectedVisible)).toEqual(api.data.slice(0, expectedVisible).map((p) => p.slug));
  });

  // Fixed 2026-12-21 (tester, unmerged 02 test; builder logged Blocked - needs tester): the earlier version required an
  // out-of-stock card among the first 8 of sort=newest. AC-5 sorts out-of-stock after every in/low-stock product in
  // every sort, and the fixture has far more than 8 in/low-stock products, so that could never hold. The C8 rule
  // "newest first, out of stock last" is now checked on the whole newest order, and the badge where an OOS card is reachable.
  test('AC-2 / AC-5 newest order puts out-of-stock products after every in/low-stock one, so New arrivals never shows OOS ahead of stock', async ({ page, request }) => {
    const all = (await (await request.get(`${API}/products?sort=newest&pageSize=48`)).json()) as { data: Card[] };
    expect(all.data).toHaveLength(VISIBLE_PRODUCT_COUNT);
    const statuses = all.data.map((p) => p.stockStatus);
    const firstOos = statuses.indexOf('out_of_stock');
    expect(firstOos, 'fixture has out-of-stock products').toBeGreaterThan(-1);
    expect(statuses.slice(firstOos).every((s) => s === 'out_of_stock'), 'OOS only after all in/low-stock').toBe(true);
    // The fixture has ≥ 8 in/low-stock products, so the home grid (first 8) holds none out of stock.
    expect(firstOos).toBeGreaterThanOrEqual(NEW_ARRIVALS_LIMIT);
    await page.goto('/');
    const section = arrivals(page);
    await expect(section.getByText(c.stock.out_of_stock, { exact: true })).toHaveCount(0);
    // An out-of-stock card is reachable on the last page of /shop?sort=newest, last in the grid, with its text badge.
    const lastPage = Math.ceil(VISIBLE_PRODUCT_COUNT / PAGE_SIZE);
    await page.goto(`/shop?sort=newest&page=${lastPage}`);
    const pageSlugs = await cardSlugs(page.getByRole('main'));
    const expected = all.data.slice((lastPage - 1) * PAGE_SIZE).map((p) => p.slug);
    expect(pageSlugs).toEqual(expected);
    const lastOos = all.data[all.data.length - 1];
    expect(lastOos.stockStatus).toBe('out_of_stock');
    const card = page.getByRole('main').locator(`article:has(a[href="/products/${lastOos.slug}"])`);
    await expect(card).toContainText(c.stock.out_of_stock);
  });

  test('AC-2 each New arrivals card shows name, price ("From" for several variants), MRP + % off only when discounted, and a stock badge', async ({ page, request }) => {
    const api = (await (await request.get(`${API}/products?sort=newest&pageSize=${NEW_ARRIVALS_LIMIT}`)).json()) as { data: Card[] };
    await page.goto('/');
    const section = arrivals(page);
    const shown = isMobile(page) ? 4 : NEW_ARRIVALS_LIMIT;
    for (const p of api.data.slice(0, shown)) {
      const card = section.locator(`article:has(a[href="/products/${p.slug}"])`);
      await expect(card).toHaveCount(1);
      const text = (await card.innerText()).replace(/\s+/g, ' ');
      expect(text, p.slug).toContain(p.name);
      expect(text, p.slug).toContain(rupees(p.pricePaise));
      if (p.variantCount > 1) expect(text, p.slug).toMatch(new RegExp(`${c.price.from}\\s+${rupees(p.pricePaise).replace(/[.]/g, '\\.')}`));
      if (p.discountPercent) {
        expect(text, p.slug).toContain(rupees(p.mrpPaise));
        expect(text, p.slug).toContain(c.price.percentOff(p.discountPercent));
        await expect(card.locator('s, del')).toContainText(rupees(p.mrpPaise));
      } else {
        expect(text, p.slug).not.toMatch(/% off/);
      }
      expect(text, p.slug).toContain(c.stock[p.stockStatus]);
    }
  });

  test('AC-2 "View all" next to New arrivals goes to /shop?sort=newest', async ({ page }) => {
    await page.goto('/');
    await expect(arrivals(page).getByRole('link', { name: c.viewAll, exact: true })).toHaveAttribute('href', '/shop?sort=newest');
  });

  test('Part B §3 the hero CTA "Shop products" goes to /shop', async ({ page }) => {
    await page.goto('/');
    const cta = page.getByRole('main').getByRole('link', { name: new RegExp(`^${c.shopProducts}`) }).first();
    await expect(cta).toHaveAttribute('href', '/shop');
  });

  test('Part B §3 every link in main leads somewhere real (Prohithar is not a link; Pooja Kits links only when a kit is visible)', async ({ page, request }) => {
    // 04a approved edit (spec Part C §6 #4, Raja S7 2026-12-23): with a visible fixture kit the Pooja Kits card and rail link to /kits.
    const kitsRes = await request.get('/api/v1/kits?pageSize=1');
    const kitVisible = kitsRes.ok() && ((await kitsRes.json()) as { data: unknown[] }).data.length > 0;
    await page.goto('/');
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: /prohithar/i })).toHaveCount(0);
    if (kitVisible) await expect(main.getByRole('link', { name: /explore kits/i })).toHaveAttribute('href', '/kits');
    else await expect(main.locator('a[href^="/kits"]')).toHaveCount(0);
    const hrefs = [...new Set(await main.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')))];
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href, 'internal link').toMatch(/^\//);
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });
});

test.describe('header and nav', () => {
  test('Part B §1 "Shop Products" in the main nav is a live link to /shop, current on /shop', async ({ page }) => {
    await page.goto('/');
    let nav = await mainNav(page);
    await expect(nav.getByRole('link', { name: messages.nav.shop })).toHaveAttribute('href', '/shop');
    await page.goto('/shop');
    nav = await mainNav(page);
    await expect(nav.getByRole('link', { name: messages.nav.shop })).toHaveAttribute('aria-current', 'page');
  });

  test('C2 the header search is a role="search" GET form to /shop with a "Search products" searchbox', async ({ page }) => {
    await page.goto('/');
    const banner = page.getByRole('banner');
    const search = banner.getByRole('search');
    await expect(search).toBeVisible();
    await expect(search).toHaveAttribute('action', '/shop');
    const box = search.getByRole('searchbox', { name: c.search.label });
    await expect(box).toBeVisible();
    await expect(box).toHaveAttribute('type', 'search');
    await expect(box).toHaveAttribute('name', 'q');
    await expect(search.getByRole('button', { name: c.search.submit })).toBeVisible();
  });

  test('C2 searching from the header lands on /shop?q=… with the matching product', async ({ page }) => {
    await page.goto('/');
    const box = page.getByRole('banner').getByRole('searchbox', { name: c.search.label });
    await box.fill('kumkum');
    await box.press('Enter');
    await expect(page).toHaveURL((u) => u.pathname === '/shop' && u.searchParams.get('q') === 'kumkum');
    await expect(page.getByRole('heading', { level: 1, name: c.search.resultsTitle('kumkum') })).toBeVisible();
    expect(await cardSlugs(page.getByRole('main'))).toContain(KUMKUM.slug);
  });
});
