// 03a step 21 — inventory list, read-only (AC-21 list, AC-39, AC-24, AC-31, C9, C18; Part B §10, §11 form shown).
// Hosted-safe: GET-only visits as the fixed fixture SA and IO users against the 02 fixture catalogue; navigation by
// URL (GET form state), never a submit. Receiving is inventory-receive.spec.ts (@writes).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { KUTHU_VILAKKU, LOW_STOCK_BOUNDARY } from '../../tests/fixtures/catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { paths, UUID } from '../helpers/admin-catalogue';

const k = KUTHU_VILAKKU.variants;

/** SKUs in list order: each row / card has one "Receive stock for {SKU}" link (Part B §10). */
async function skusInOrder(page: Page): Promise<string[]> {
  const names = await page.getByRole('main').getByRole('link', { name: /^Receive stock for / }).evaluateAll((els) =>
    els.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/^Receive stock for /, '').trim()),
  );
  return names.filter((n, i, a) => a.indexOf(n) === i);
}

for (const principal of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`as ${principal}`, () => {
    test.use({ storageState: storageStatePath(principal) });

    test('AC-21 /admin/inventory: h1, intro, "Find a variant" search and Stock filter', async ({ page }) => {
      const res = await page.goto(paths.inventory);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.admin.sections.inventory);
      await expect(page).toHaveTitle(`${messages.admin.sections.inventory} · Sannidhi`);
      await expect(page.getByRole('main')).toContainText(COPY.inventoryIntro);
      await expect(page.getByRole('searchbox', { name: COPY.findVariant })).toBeVisible();
      await expect(page.getByLabel(COPY.stock, { exact: true })).toBeVisible();
      await expect(page.getByRole('main')).toContainText(/Showing 1–25 of \d+ variants/);
    });

    test('AC-39 order: out of stock first, then in stock by display order; rows show SKU, figures and receive links', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=LMP-KUTHU`);
      // 9 inch is out of stock; 6 and 12 inch are in stock, in variant sort order
      expect(await skusInOrder(page)).toEqual([k[1].sku, k[0].sku, k[2].sku]);
      const main = page.getByRole('main');
      await expect(main).toContainText(KUTHU_VILAKKU.name);
      await expect(main).toContainText(k[0].label);
      for (const v of k) {
        await expect(main.getByRole('link', { name: COPY.receiveFor(v.sku), exact: true })).toHaveAttribute(
          'href',
          new RegExp(`^/admin/inventory/variants/${UUID.source}/receive`),
        );
      }
      await expect(main).toContainText(messages.catalogue.stock.out_of_stock);
      await expect(main).toContainText('On hand');
      await expect(main).toContainText('Available');
    });

    test('AC-39 an exact SKU match is listed first, in any case', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=${k[2].sku.toLowerCase()}`);
      expect((await skusInOrder(page))[0]).toBe(k[2].sku);
    });

    test('AC-39 low-stock boundary: at the threshold is "low", one above is "in stock"; stock filter', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=SAM-GHEE&stock=low_stock`);
      expect(await skusInOrder(page)).toEqual([LOW_STOCK_BOUNDARY.atThreshold.sku]);
      await page.goto(`${paths.inventory}?q=SAM-GHEE&stock=in_stock`);
      expect(await skusInOrder(page)).toEqual([LOW_STOCK_BOUNDARY.aboveThreshold.sku]);
    });

    test('AC-39 C18 ?q=a is ignored: unfiltered list, empty search box, no error', async ({ page }) => {
      const res = await page.goto(`${paths.inventory}?q=a`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('searchbox', { name: COPY.findVariant })).toHaveValue('');
      expect((await skusInOrder(page)).length).toBe(25);
      await expect(page.getByRole('main')).not.toContainText(messages.adminCatalogue.errors.queryLength);
    });

    test('Part B §10 no results: the "No variants match" message names the query', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=zz-no-such-sku-e2e`);
      await expect(page.getByRole('main')).toContainText(COPY.noVariantsMatch('zz-no-such-sku-e2e'));
    });

    test('AC-21 the receive page opens with its form (not submitted): fields, helper text, figures', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=${k[0].sku}`);
      const href = await page.getByRole('main').getByRole('link', { name: COPY.receiveFor(k[0].sku), exact: true }).getAttribute('href');
      const res = await page.goto(href!);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.adminInventory.receiveStock);
      const main = page.getByRole('main');
      await expect(main).toContainText(k[0].sku);
      await expect(main).toContainText(KUTHU_VILAKKU.name);
      await expect(page.getByLabel(COPY.quantity, { exact: true })).toHaveAttribute('inputmode', 'numeric');
      await expect(page.getByLabel(COPY.note, { exact: true })).toBeVisible();
      await expect(main).toContainText(COPY.noteHelper);
      await expect(page.getByLabel(COPY.reference, { exact: true })).toBeVisible();
      await expect(main).toContainText(COPY.referenceHelper);
      await expect(page.getByRole('button', { name: COPY.review })).toBeVisible();
      await expect(main.locator('input[type=hidden][name="idempotencyKey"]')).toHaveAttribute('value', /.+/);
    });
  });
}
