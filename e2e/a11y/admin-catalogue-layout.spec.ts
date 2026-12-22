// 03a step 23 — A11Y-2 (no horizontal scroll at 360 px; tables become cards below 1024 px; product sub-nav 2 × 2
// below 640 px), A11Y-9 (targets ≥ 44 × 44 px at 360 px, primary 48 px tall, no overlaps) and A11Y-14 (Tamil
// values carry lang="ta" and wrap) for the 03a screens. Spec Part B §1, §2, §3, §5, §10, §14; Part C §2 rows
// A11Y-2, A11Y-9, A11Y-14.
// Hosted-safe (untagged): GET-only visits as the fixed fixture SA / IO users on the 02 fixture catalogue. The
// long-Tamil-value case needs a saved value, so it lives in admin-catalogue-forms.spec.ts (@writes).
// Builder contracts (Part B):
//   * at 360 × 740 every screen: documentElement.scrollWidth ≤ 360, and nothing in <main> is wider than its box
//     unless that box scrolls or clips itself (overflow-x auto/scroll/hidden/clip);
//   * below 1024 px no data table is shown as a table: any <table> in main is visually hidden or absent and the
//     rows are cards; at ≥ 1024 px the products list, the variants list and the inventory list are tables with the
//     Part B §3 / §5 / §10 caption and columns (StaffList pattern: <caption class="sr-only">);
//   * the product sub-nav at 360 px is a 2 × 2 grid (SA: Details, Variants, Images, History);
//   * every target in main ≥ 44 × 44 px (a visually hidden file input is measured by its <label>; inline links in
//     running text are exempt), no two overlap; primary actions ("Add product", "Search", "Review",
//     "Save changes") are ≥ 48 px tall.
import { expect, test, type Page } from '@playwright/test';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { KUMKUM, KUTHU_VILAKKU } from '../../tests/fixtures/catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectPrimaryHeight, expectTargets, fixtureIds, isNarrow, readOnlyScreens, type FixtureIds } from '../helpers/admin-a11y';
import { paths } from '../helpers/admin-catalogue';
import { expectNoHorizontalScroll, overflowingWithoutOwnScroll } from '../helpers/catalogue';

type Role = 'store_admin' | 'inventory_operator';
const ids: Partial<Record<Role, FixtureIds>> = {};
async function idsFor(page: Page, role: Role): Promise<FixtureIds> {
  ids[role] ??= await fixtureIds(page);
  return ids[role]!;
}
const EMPTY_IDS = { kuthu: '', kuthuVariant: '', brassLamps: '' };

/** Visible data tables in main (a sr-only or hidden table does not count). */
async function visibleTables(page: Page): Promise<number> {
  return page
    .getByRole('main')
    .locator('table')
    .evaluateAll((els) => els.filter((t) => {
      const r = t.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && getComputedStyle(t).visibility !== 'hidden';
    }).length);
}

async function columnHeaders(page: Page, caption: string): Promise<string[]> {
  const table = page.getByRole('main').getByRole('table', { name: caption });
  await expect(table).toBeVisible();
  return (await table.getByRole('columnheader').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
}

for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`as ${role}`, () => {
    test.use({ storageState: storageStatePath(role) });

    for (const screen of readOnlyScreens(EMPTY_IDS, role)) {
      test(`A11Y-2 ${role} ${screen.id}: no horizontal scroll at 360 px; wide content scrolls in its own box`, async ({ page }) => {
        test.skip(!isNarrow(page), 'A11Y-2 is measured at 360 px');
        const path = readOnlyScreens(await idsFor(page, role), role).find((x) => x.id === screen.id)!.path;
        await page.goto(path);
        await expectNoHorizontalScroll(page, `${role} ${screen.id}`);
        expect(await overflowingWithoutOwnScroll(page), `${screen.id}: elements overflowing without their own scroll`).toEqual([]);
        expect(await visibleTables(page), `${screen.id}: tables become cards below 1024 px`).toBe(0);
      });

      test(`A11Y-9 ${role} ${screen.id}: targets ≥ 44 × 44 px at 360 px and none overlap`, async ({ page }) => {
        test.skip(!isNarrow(page), 'A11Y-9 is measured at 360 px');
        const path = readOnlyScreens(await idsFor(page, role), role).find((x) => x.id === screen.id)!.path;
        await page.goto(path);
        await expectTargets(page, `${role} ${screen.id}`);
      });
    }

    test(`A11Y-9 ${role} primary actions are at least 48 px tall at 360 px`, async ({ page }) => {
      test.skip(!isNarrow(page), 'measured at 360 px');
      const i = await idsFor(page, role);
      await page.goto(paths.products);
      if (role === 'store_admin') await expectPrimaryHeight(page.getByRole('main').getByRole('link', { name: COPY.addProduct }), 'Add product');
      await expectPrimaryHeight(page.getByRole('main').getByRole('button', { name: 'Search', exact: true }), 'products Search');
      await page.goto(paths.inventory);
      await expectPrimaryHeight(page.getByRole('main').getByRole('button', { name: 'Search', exact: true }), 'inventory Search');
      await page.goto(paths.receive(i.kuthuVariant));
      await expectPrimaryHeight(page.getByRole('button', { name: COPY.review }), 'Review');
      if (role === 'store_admin') {
        await page.goto(paths.product(i.kuthu));
        await expectPrimaryHeight(page.getByRole('button', { name: COPY.saveChanges }), 'Save changes');
      }
    });

    test(`A11Y-2 ${role} the product sub-nav is a 2 × 2 grid of 48 px links below 640 px`, async ({ page }) => {
      test.skip((page.viewportSize()?.width ?? 1280) >= 640, 'the grid applies below 640 px');
      test.skip(role !== 'store_admin', 'IO has three tabs (no History), so no 2 × 2 grid to check');
      const i = await idsFor(page, role);
      await page.goto(paths.variants(i.kuthu));
      const links = page.getByRole('navigation', { name: COPY.productSections }).getByRole('link');
      await expect(links).toHaveCount(4);
      const boxes = await links.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.left), y: Math.round(r.top), h: r.height })));
      expect(new Set(boxes.map((b) => b.x)).size, 'two columns').toBe(2);
      expect(new Set(boxes.map((b) => b.y)).size, 'two rows').toBe(2);
      for (const b of boxes) expect(b.h).toBeGreaterThanOrEqual(47.5);
    });
  });
}

test.describe('desktop tables (≥ 1024 px) as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-2 / Part B §3 products list is a table with caption "Products" and the Part B columns', async ({ page }) => {
    test.skip(isNarrow(page), 'tables show from 1024 px');
    await page.goto(`${paths.products}?q=brass`);
    expect(await columnHeaders(page, 'Products')).toEqual(['Image', 'Product', 'Category', 'Variants', 'Price', 'Stock', 'Status']);
  });

  test('A11Y-2 / Part B §5 variants list is a table "Variants of {product}" with the Part B columns', async ({ page }) => {
    test.skip(isNarrow(page), 'tables show from 1024 px');
    const i = await idsFor(page, 'store_admin');
    await page.goto(paths.variants(i.kuthu));
    expect(await columnHeaders(page, `Variants of ${KUTHU_VILAKKU.name}`)).toEqual([
      'SKU',
      'Label',
      'Price',
      'MRP',
      'On hand',
      'Available',
      'Stock status',
      'Low-stock at',
      'Status',
      'Actions',
    ]);
  });

  test('A11Y-2 / Part B §10 inventory list is a table with the Part B columns', async ({ page }) => {
    test.skip(isNarrow(page), 'tables show from 1024 px');
    await page.goto(paths.inventory);
    expect(await columnHeaders(page, 'Variants')).toEqual(['Product', 'Variant', 'SKU', 'On hand', 'Reserved', 'Available', 'Stock', 'Status', 'Action']);
  });
});

test.describe('A11Y-14 Tamil values (fixture data, read-only)', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('A11Y-14 Tamil product names carry lang="ta" in the list, the product page and the inventory list, and fit at 360 px', async ({ page }) => {
    await page.goto(`${paths.products}?q=brass`);
    await expect(page.getByRole('main').locator('[lang="ta"]', { hasText: KUTHU_VILAKKU.nameTa }).first()).toBeVisible();
    await page.goto(`${paths.products}?q=${encodeURIComponent(KUMKUM.nameTa)}`);
    await expect(page.getByRole('main').locator('[lang="ta"]', { hasText: KUMKUM.nameTa }).first()).toBeVisible();
    const i = await idsFor(page, 'inventory_operator');
    await page.goto(paths.product(i.kuthu));
    await expect(page.getByRole('main').locator('[lang="ta"]', { hasText: KUTHU_VILAKKU.nameTa }).first()).toBeVisible();
    if (isNarrow(page)) await expectNoHorizontalScroll(page, 'product page with Tamil name');
    await page.goto(`${paths.inventory}?q=kuthu`);
    await expect(page.getByRole('main').locator('[lang="ta"]', { hasText: KUTHU_VILAKKU.nameTa }).first()).toBeVisible();
    if (isNarrow(page)) await expectNoHorizontalScroll(page, 'inventory with Tamil names');
  });
});
