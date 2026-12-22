// 03b step 25 — A11Y-2 (no horizontal scroll at 360 px; tables become cards below 1024 px; the three sub-navs fit),
// A11Y-14 (targets ≥ 44 × 44 px at 360 px, the three stock action links and primary buttons 48 px tall, half-width
// Adjust / History ≥ 44 px wide, no overlaps) and A11Y-18 (Tamil values carry lang="ta" and wrap) for the 03b
// screens. Spec Part B §0, §1, §3–§8, §12; Part C §2 rows A11Y-2, A11Y-14, A11Y-18.
// Split (Part C §1):
//   * hosted-safe (untagged): GET-only visits as the fixed fixture SA / IO on the 02 fixture catalogue (stockScreens
//     in e2e/helpers/admin-stock-a11y.ts), measured at 360 px (the mobile-360 project; skipped on desktop).
//   * @writes: a seeded scenario — a 500-row preview, the 200-character note / 40-character SKU history, targets
//     inside the preview and inside both confirm dialogs, and the seeded Tamil product / label on adjust, history
//     and low stock (A11Y-18; the bulk price preview is out of its scope, Part B amendment 2026-12-22).
// Builder contracts (Part B):
//   * at 360 × 740: documentElement.scrollWidth ≤ 360; nothing in <main> is wider than its box unless that box
//     scrolls or clips itself; the inventory sub-nav (2 links), the catalogue sub-nav (SA: 3 links) and the variant
//     stock nav (3 links) fit without their own scroll;
//   * below 1024 px no 03b data table shows as a table: the low-stock list, the history and the preview render as
//     cards (`display: contents` tables, sr-only thead); history cards carry an h3 and dt/dd pairs (Part B §5);
//   * every target in main ≥ 44 × 44 px (a labelled radio / checkbox measured by its label row; inline links in
//     running text exempt), none overlap; the row links
//     "Receive stock" / "Adjust" / "History" and the variant stock nav links ≥ 48 px tall, the half-width Adjust /
//     History ≥ 44 px wide; "Review", "Preview changes", "Find variants" ≥ 48 px tall; date inputs ≥ 44 px tall.
import { expect, test, type Page } from '@playwright/test';
import { BULK_VARIANTS } from '../../tests/fixtures/admin-stock';
import { ADJUST, ADJUST_TEXT, BULK, BULK_TEXT, HISTORY, INVENTORY_SUBNAV, LINKS, REASONS, STOCK_NAV } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectPrimaryHeight } from '../helpers/admin-a11y';
import { paths, seedBulkTooMany, seedStockScenario, sql, type StockScenario } from '../helpers/admin-catalogue';
import { belowDesktop, expectNavFits, expectStockTargets, stockScreens, tamilValuesTagged, TUR, turVariantId } from '../helpers/admin-stock-a11y';
import { expectNoHorizontalScroll, overflowingWithoutOwnScroll } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
const narrow = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 360;
const main = (page: Page) => page.getByRole('main');

async function expectFits(page: Page, label: string) {
  await expectNoHorizontalScroll(page, label);
  expect(await overflowingWithoutOwnScroll(page), `${label}: elements overflowing without their own scroll`).toEqual([]);
}

/** Visible data tables in main (a `display: contents` / sr-only / hidden table does not count). */
async function visibleTables(page: Page): Promise<number> {
  return main(page)
    .locator('table')
    .evaluateAll((els) => els.filter((t) => {
      const r = t.getBoundingClientRect();
      return getComputedStyle(t).display !== 'contents' && r.width > 1 && r.height > 1 && getComputedStyle(t).visibility !== 'hidden';
    }).length);
}

/**
 * Column headers a sighted user can see. A header is hidden when it, or any ancestor up to <main>, is not rendered,
 * is clipped away (`clip: rect(0 0 0 0)` or Tailwind 4's sr-only `clip-path: inset(50%)`) or is a ≤ 1 px box that
 * clips its overflow. The sr-only class sits on the <thead> (Part B §5 "sr-only thead"), so the <th> boxes themselves
 * keep their size; CI 2860e02 counted them as visible when only the th's own `clip` was read.
 */
async function visibleColumnHeaders(page: Page): Promise<number> {
  return main(page)
    .locator('thead th')
    .evaluateAll((els) => els.filter((th) => {
      for (let el: Element | null = th; el && el.tagName !== 'MAIN'; el = el.parentElement) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return false;
        if (cs.overflow !== 'visible' && cs.display !== 'contents' && (r.width <= 1 || r.height <= 1)) return false;
      }
      const r = th.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    }).length);
}

/** The stock action links of every row in main: "Receive stock for", "Adjust stock for", "Stock history for". */
async function expectStockLinks(page: Page, label: string) {
  for (const name of [/^Receive stock for /, /^Adjust stock for /, /^Stock history for /]) {
    const links = main(page).getByRole('link', { name });
    const n = await links.count();
    expect(n, `${label}: ${name} links`).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(n, 5); i++) await expectPrimaryHeight(links.nth(i), `${label} ${name.source} #${i + 1}`);
    if (name.source.includes('Receive')) continue;
    for (let i = 0; i < Math.min(n, 5); i++) {
      const box = await links.nth(i).boundingBox();
      expect(box!.width, `${label}: half-width ${name.source} #${i + 1} width`).toBeGreaterThanOrEqual(43.5);
    }
  }
}

// ------------------------------------------------------------------------------------------------ hosted-safe
for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`as ${role} (hosted-safe, 360 px)`, () => {
    test.use({ storageState: storageStatePath(role) });

    for (const screen of stockScreens('')) {
      if (screen.saOnly && role !== 'store_admin') continue;
      test(`A11Y-2 / A11Y-14 ${role} ${screen.id}: no horizontal scroll, targets ≥ 44 × 44 px without overlap`, async ({ page }) => {
        test.skip(!narrow(page), 'A11Y-2 / A11Y-14 are measured at 360 px');
        const path = stockScreens(await turVariantId(page)).find((x) => x.id === screen.id)!.path;
        expect((await page.goto(path))?.status(), path).toBe(200);
        await expectFits(page, `${role} ${screen.id}`);
        await expectStockTargets(page, `${role} ${screen.id}`);
      });
    }

    test(`A11Y-2 / A11Y-17 ${role}: the inventory sub-nav, the variant stock nav${role === 'store_admin' ? ' and the 3-link catalogue sub-nav' : ''} fit at 360 px`, async ({ page }) => {
      test.skip(!narrow(page), 'measured at 360 px');
      const id = await turVariantId(page);
      await page.goto(paths.inventory);
      await expectNavFits(page, page.getByRole('navigation', { name: INVENTORY_SUBNAV.label }), 'inventory sub-nav');
      await page.goto(paths.lowStock);
      await expectNavFits(page, page.getByRole('navigation', { name: INVENTORY_SUBNAV.label }), 'inventory sub-nav (low stock)');
      for (const p of [paths.adjust(id), paths.stockHistory(id), paths.receive(id)]) {
        await page.goto(p);
        const nav = page.getByRole('navigation', { name: STOCK_NAV.label(TUR) });
        await expectNavFits(page, nav, `variant stock nav on ${p}`);
        for (const link of [STOCK_NAV.receive, STOCK_NAV.adjust, STOCK_NAV.history]) {
          await expectPrimaryHeight(nav.getByRole('link', { name: link, exact: true }), `stock nav "${link}"`);
        }
      }
      if (role === 'store_admin') {
        await page.goto(paths.products);
        const nav = page.getByRole('navigation', { name: 'Catalogue sections' });
        await expect(nav.getByRole('link')).toHaveCount(3);
        await expectNavFits(page, nav, 'catalogue sub-nav (3 links)');
      }
    });

    test(`A11Y-14 ${role}: stock action links 48 px tall, half-width Adjust / History ≥ 44 px wide (inventory and low stock)`, async ({ page }) => {
      test.skip(!narrow(page), 'measured at 360 px');
      await page.goto(`${paths.inventory}?q=${encodeURIComponent(TUR)}`);
      await expectStockLinks(page, 'inventory');
      await page.goto(paths.lowStock);
      await expectStockLinks(page, 'low stock');
    });

    test(`A11Y-14 ${role}: primary buttons 48 px tall and the history date inputs ≥ 44 px tall`, async ({ page }) => {
      test.skip(!narrow(page), 'measured at 360 px');
      const id = await turVariantId(page);
      await page.goto(paths.adjust(id));
      await expectPrimaryHeight(main(page).getByRole('button', { name: ADJUST.review, exact: true }), '"Review"');
      await page.goto(paths.stockHistory(id));
      await expectPrimaryHeight(main(page).getByRole('button', { name: HISTORY.applyFilters, exact: true }), '"Apply filters"');
      for (const label of [HISTORY.from, HISTORY.to]) {
        const box = await main(page).getByLabel(label, { exact: true }).boundingBox();
        expect(box, `date input "${label}"`).not.toBeNull();
        expect(box!.height, `date input "${label}" height`).toBeGreaterThanOrEqual(43.5);
      }
      if (role === 'store_admin') {
        await page.goto(paths.prices);
        await expectPrimaryHeight(main(page).getByRole('button', { name: BULK.findVariants, exact: true }), '"Find variants"');
        await expectPrimaryHeight(main(page).getByRole('button', { name: BULK.previewChanges, exact: true }), '"Preview changes"');
      }
    });

    test(`A11Y-2 ${role}: below 1024 px the low-stock list and the history are cards (no visible table or column header); history cards have an h3 and dt/dd`, async ({ page }) => {
      test.skip(!belowDesktop(page), 'cards are the layout below 1024 px');
      await page.goto(paths.lowStock);
      expect(await visibleTables(page), 'low stock: visible tables').toBe(0);
      expect(await visibleColumnHeaders(page), 'low stock: visible column headers').toBe(0);
      await page.goto(paths.stockHistory(await turVariantId(page)));
      expect(await visibleTables(page), 'history: visible tables').toBe(0);
      expect(await visibleColumnHeaders(page), 'history: visible column headers').toBe(0);
      const rows = main(page).locator('tbody > tr');
      const n = await rows.count();
      expect(n).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < n; i++) {
        await expect(rows.nth(i).locator('h3'), `history card ${i + 1}: one h3`).toHaveCount(1);
        expect(await rows.nth(i).locator('dt').count(), `history card ${i + 1}: labelled values`).toBeGreaterThan(0);
        expect(await rows.nth(i).locator('dt').count()).toBe(await rows.nth(i).locator('dd').count());
      }
    });

    test(`A11Y-2 ${role}: at 1024 px and wider the low-stock list and the history are tables with their captions`, async ({ page }) => {
      test.skip(belowDesktop(page), 'tables are the layout from 1024 px');
      await page.goto(paths.lowStock);
      await expect(main(page).getByRole('table', { name: 'Low-stock variants' })).toBeVisible();
      await page.goto(paths.stockHistory(await turVariantId(page)));
      await expect(main(page).getByRole('table', { name: `Stock history for ${TUR}` })).toBeVisible();
    });
  });
}

// ------------------------------------------------------------------------------------------------ @writes
test.describe('seeded layouts as store_admin @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  let s: StockScenario;
  test.beforeEach(async () => {
    s = await seedStockScenario();
  });
  type Code = (typeof BULK_VARIANTS)[number]['code'];
  const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];

  test('A11Y-2 a 500-row preview at 360 px: no horizontal scroll, rows are cards', W, async ({ page }) => {
    test.skip(!narrow(page), 'measured at 360 px');
    test.setTimeout(120_000);
    const many = await seedBulkTooMany(); // 501 active variants; one deactivated → exactly 500 active
    await sql('update public.product_variants set is_active = false where sku = $1', [`${many.skuPrefix}501`]);
    const url = `${paths.prices}?q=${encodeURIComponent(many.skuPrefix)}&status=active&mode=percent&direction=up&value=10`;
    expect((await page.goto(url))?.status()).toBe(200);
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
    await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(500);
    await expectFits(page, '500-row preview');
    expect(await visibleTables(page), '500-row preview: visible tables').toBe(0);
  });

  test('A11Y-2 a 40-character SKU and a 200-character note at 360 px: history, adjust and receive fit', W, async ({ page }) => {
    test.skip(!narrow(page), 'measured at 360 px');
    const long = s.variants.long;
    expect(long.sku).toHaveLength(40);
    await page.goto(paths.stockHistory(long.id));
    await expect(main(page)).toContainText(s.longNote);
    await expectFits(page, 'history with the long note');
    await expectNavFits(page, page.getByRole('navigation', { name: STOCK_NAV.label(long.sku) }), 'stock nav with a 40-char SKU');
    await page.goto(paths.adjust(long.id));
    await expectFits(page, 'adjust with the long SKU');
    await page.goto(paths.receive(long.id));
    await expectFits(page, 'receive with the long SKU');
  });

  test('A11Y-14 targets inside the preview (12 rows) and inside both confirm dialogs at 360 px', W, async ({ page }) => {
    test.skip(!narrow(page), 'measured at 360 px');
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
    await expectFits(page, 'preview');
    await expectStockTargets(page, 'preview');
    await main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v('BA1').sku), exact: true }).uncheck();
    await main(page).getByRole('button', { name: BULK_TEXT.apply(11), exact: true }).first().click();
    const apply = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
    await expect(apply).toBeVisible();
    await expectStockTargets(page, 'apply dialog', apply);
    await page.keyboard.press('Escape');

    const g = s.variants.grl;
    await page.goto(paths.adjust(g.id));
    await main(page).getByRole('group', { name: ADJUST.change, exact: true }).getByRole('radio', { name: ADJUST.remove, exact: true }).check();
    await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill('1');
    await main(page).getByRole('group', { name: ADJUST.reason, exact: true }).getByRole('radio', { name: REASONS.damaged, exact: true }).check();
    await expectStockTargets(page, 'adjust form');
    await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, g.sku) });
    await expect(dialog).toBeVisible();
    await expectStockTargets(page, 'adjust dialog', dialog);
    await page.keyboard.press('Escape');
  });

  test('A11Y-18 Tamil product name and label carry lang="ta" and wrap on adjust, history and low stock', W, async ({ page }) => {
    const check = async (label: string, min: number) => {
      const r = await tamilValuesTagged(main(page));
      expect(r.untagged, `${label}: Tamil text outside lang="ta"`).toEqual([]);
      expect(r.count, `${label}: Tamil values shown`).toBeGreaterThanOrEqual(min);
      if (narrow(page)) await expectFits(page, label);
    };
    await page.goto(paths.adjust(s.variants.grl.id));
    await check('adjust (Tamil name + label)', 2);
    await page.goto(paths.stockHistory(s.variants.hist.id));
    await check('history (Tamil product name)', 1);

    // the low-stock page that lists RES (available 2, alert 5), paged by URL: parallel seeds add rows ahead of it
    let found = false;
    for (let n = 1; n <= 400 && !found; n++) {
      await page.goto(`${paths.lowStock}?show=low${n > 1 ? `&page=${n}` : ''}`);
      found = (await main(page).getByRole('link', { name: LINKS.adjustName(s.variants.res.sku), exact: true }).count()) > 0;
      if (!found && (await main(page).getByRole('link', { name: /^Adjust stock for / }).count()) < 25) break;
    }
    expect(found, 'a low-stock page lists RES').toBe(true);
    await check('low stock (Tamil product name)', 1);
    // The bulk price preview is out of A11Y-18's scope (spec Part B §8.3 / A11Y-18 amendment, review 2026-12-22):
    // it shows English names plus SKU only, so a Tamil check there would pass vacuously.
  });
});
