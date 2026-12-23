// 03b step 25 — A11Y-17 (headings and titles) and the nav-landmark half of AC-37 / FR-10 for the 03b screens.
// Spec Part B §1, §5, §6, §8, §11, §12 A11Y-17; Part C §2 row A11Y-17.
// Hosted-safe (untagged): GET-only visits as the fixed fixture SA / IO on the 02 fixture catalogue. The bulk prices
// h2 order with the "Preview" section needs rule params (a preview build), so that one case is @writes.
// Builder contracts (Part B §11, §12):
//   * every 03b screen has exactly one h1, it is the first heading, and no h2 comes before it;
//   * bulk prices: h2s "Choose variants", "Choose the change" (and "Preview" once built) in that visual order;
//   * cards use h3: each history row and — below 1024 px — each low-stock card carries one h3 (the low-stock card's
//     h3 names the product; Part B §12 A11Y-17 "history and low-stock cards use h3");
//   * titles: "Adjust stock · {SKU} · Admin · Sannidhi", "Stock history · {SKU} · Admin · Sannidhi",
//     "Low stock · Admin · Sannidhi", "Bulk price update · Admin · Sannidhi", unique; the 03a receive title
//     "Receive stock · Admin · Sannidhi" unchanged (03a AC-41);
//   * nav landmarks have unique labels ("Inventory sections", "Stock actions for {SKU}", "Catalogue sections") and
//     the current link carries aria-current="page" (exactly one per nav).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BULK, CARD, H1, INVENTORY_SUBNAV, STOCK_NAV, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectUniqueNavLabels } from '../helpers/admin-a11y';
import { paths, seedStockScenario } from '../helpers/admin-catalogue';
import { belowDesktop, stockScreens, TUR, turVariantId } from '../helpers/admin-stock-a11y';

const W = { tag: ['@writes'] };
const main = (page: Page) => page.getByRole('main');

/** Visible headings in DOM order with their level, text and vertical position. */
async function headings(page: Page): Promise<{ level: number; text: string; top: number }[]> {
  return page
    .locator('h1, h2, h3, h4, h5, h6')
    .filter({ visible: true })
    .evaluateAll((els) => els.map((e) => ({ level: Number(e.tagName.slice(1)), text: (e.textContent ?? '').replace(/\s+/g, ' ').trim(), top: e.getBoundingClientRect().top + window.scrollY })));
}

async function expectOneH1First(page: Page, id: string) {
  await expect(page.getByRole('heading', { level: 1 }), `${id}: exactly one h1`).toHaveCount(1);
  const hs = await headings(page);
  expect(hs[0]?.level, `${id}: the h1 is the first heading`).toBe(1);
}

async function expectH2Order(page: Page, names: string[], id: string) {
  const h2 = (await headings(page)).filter((h) => h.level === 2 && names.includes(h.text));
  expect(h2.map((h) => h.text), `${id}: h2 sections in DOM order`).toEqual(names);
  const tops = h2.map((h) => h.top);
  expect(tops, `${id}: h2 sections in visual order`).toEqual([...tops].sort((a, b) => a - b));
}

async function expectOneCurrent(nav: Locator, current: string, label: string) {
  await expect(nav.locator('[aria-current="page"]'), `${label}: one current link`).toHaveCount(1);
  await expect(nav.getByRole('link', { name: current, exact: true })).toHaveAttribute('aria-current', 'page');
}

for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`as ${role} (hosted-safe)`, () => {
    test.use({ storageState: storageStatePath(role) });

    for (const screen of stockScreens('')) {
      if (screen.saOnly && role !== 'store_admin') continue;
      test(`A11Y-17 ${role} ${screen.id}: one h1 first, unique nav labels${screen.title ? ', title per Part B §11' : ''}`, async ({ page }) => {
        const path = stockScreens(await turVariantId(page)).find((x) => x.id === screen.id)!.path;
        expect((await page.goto(path))?.status(), path).toBe(200);
        await expectOneH1First(page, screen.id);
        if (screen.h1) await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
        if (screen.title) await expect(page).toHaveTitle(screen.title);
        await expectUniqueNavLabels(page, screen.id);
      });
    }

    test(`A11Y-17 ${role}: titles of the 03b pages are unique and the 03a receive title is unchanged`, async ({ page }) => {
      const id = await turVariantId(page);
      const pages: [string, string][] = [
        [paths.lowStock, TITLES.lowStock],
        [paths.adjust(id), TITLES.adjust(TUR)],
        [paths.stockHistory(id), TITLES.history(TUR)],
        [paths.receive(id), 'Receive stock · Admin · Sannidhi'],
      ];
      if (role === 'store_admin') pages.push([paths.prices, TITLES.prices]);
      const seen: string[] = [];
      for (const [p, title] of pages) {
        await page.goto(p);
        await expect(page).toHaveTitle(title);
        seen.push(await page.title());
      }
      expect(new Set(seen).size, 'titles are unique').toBe(seen.length);
    });

    test(`A11Y-17 / FR-10 ${role}: "Inventory sections" and "Stock actions for {SKU}" navs with one aria-current each`, async ({ page }) => {
      const id = await turVariantId(page);
      await page.goto(paths.inventory);
      await expectOneCurrent(page.getByRole('navigation', { name: INVENTORY_SUBNAV.label }), INVENTORY_SUBNAV.all, 'inventory sub-nav on /admin/inventory');
      await page.goto(paths.lowStock);
      const sub = page.getByRole('navigation', { name: INVENTORY_SUBNAV.label });
      await expect(sub.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(sub.locator('[aria-current="page"]')).toHaveText(/^Low stock( \(\d+\))?$/);
      for (const [p, current] of [
        [paths.receive(id), STOCK_NAV.receive],
        [paths.adjust(id), STOCK_NAV.adjust],
        [paths.stockHistory(id), STOCK_NAV.history],
      ] as const) {
        await page.goto(p);
        await expectOneCurrent(page.getByRole('navigation', { name: STOCK_NAV.label(TUR) }), current, `stock nav on ${p}`);
        await expectUniqueNavLabels(page, p);
      }
    });

    test(`A11Y-17 ${role}: every history row is a card with one h3 "{Type} · {When}"`, async ({ page }) => {
      await page.goto(paths.stockHistory(await turVariantId(page)));
      const rows = main(page).locator('tbody > tr');
      const n = await rows.count();
      expect(n).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < n; i++) {
        const h3 = rows.nth(i).locator('h3');
        await expect(h3, `history row ${i + 1}`).toHaveCount(1);
        await expect(h3).toHaveText(/ · /);
      }
    });

    test(`A11Y-17 ${role}: below 1024 px each low-stock card has one h3 naming its product`, async ({ page }) => {
      test.skip(!belowDesktop(page), 'cards are the layout below 1024 px');
      await page.goto(paths.lowStock);
      const rows = main(page).locator('tbody > tr');
      const n = await rows.count();
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < Math.min(n, 25); i++) {
        const h3 = rows.nth(i).locator('h3').filter({ visible: true });
        await expect(h3, `low-stock card ${i + 1}: one visible h3`).toHaveCount(1);
        expect(((await h3.textContent()) ?? '').trim().length, `low-stock card ${i + 1}: the h3 names the product`).toBeGreaterThan(0);
      }
    });

    test(`A11Y-17 ${role}: the admin home "Stock to check" card is an h2 after the h1`, async ({ page }) => {
      await page.goto('/admin');
      await expectOneH1First(page, 'admin home');
      await expect(main(page).getByRole('heading', { level: 2, name: CARD.title, exact: true })).toHaveCount(1);
    });
  });
}

test.describe('bulk prices sections as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-17 bulk prices step 1 only (hosted-safe): h2 "Choose variants" then "Choose the change", no "Preview"', async ({ page }) => {
    await page.goto(paths.prices);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.prices);
    await expectH2Order(page, [BULK.chooseVariants, BULK.chooseChange], 'prices step 1');
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toHaveCount(0);
  });

  test('A11Y-17 bulk prices with a preview: h2 "Choose variants", "Choose the change", "Preview" in visual order', W, async ({ page }) => {
    const s = await seedStockScenario();
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
    await expectOneH1First(page, 'prices with preview');
    await expectH2Order(page, [BULK.chooseVariants, BULK.chooseChange, BULK.preview], 'prices with preview');
    await expectUniqueNavLabels(page, 'prices with preview');
  });
});
