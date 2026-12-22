// 03b step 21 — /admin/catalogue/prices read-only (spec Part A AC-16, AC-17, AC-34, FR-4, NFR-S5; Part B §1, §8.1,
// §8.2; A11Y-5, A11Y-13, A11Y-17). HOSTED-SAFE (no tag): GET page loads and UI clicks as the fixed fixture users on
// the 02 fixture catalogue only. No rule params in any URL, so no preview is ever built (AC-34); "Find variants" is
// a GET with filters only and is wrapped in expectNoActionCall (no server action may run); radios are only clicked,
// never submitted. No SQL, no write helper, no seed. Fixture facts: SKU prefix "SAM-GHEE" = exactly SAM-GHEE-200ML
// and SAM-GHEE-500ML of "Pure Cow Ghee" (supabase/seed.sql; no e2e seed uses that prefix).
// Builder contract (also in plan.md, tester entry "steps 21–22 tests"):
//   * Step 1 GET form role="search" named "Choose variants": Input "Search" (type search, name q), Select "Category"
//     (name category; "All categories" + the admin tree incl. inactive categories, option value = category id),
//     Select "Variant status" (name status: "" All variants · active · inactive), button "Find variants". The step 1
//     form submits ONLY q / category / status (never empty rule keys: a `mode=` in the URL would show rule errors).
//   * Result line role="status": "{n} variants match." + "Including: {distinct product names, first 5}".
//   * h2s in order "Choose variants", "Choose the change" (no "Preview" without a rule); "Step 1 of 3", "Step 2 of 3".
//   * Products list (SA): link "Update prices for these products" → /admin/catalogue/prices with the list's q and
//     category only (G6); catalogue sub-nav "Bulk prices" on products and categories for SA only (C14).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { BULK, BULK_TEXT, H1, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { categoryIdFromTree, expectNoActionCall, paths } from '../helpers/admin-catalogue';

const GHEE_PREFIX = 'SAM-GHEE';
const GHEE_PRODUCT = 'Pure Cow Ghee';
const SAMAGRI = 'Pooja Samagri';

const main = (page: Page) => page.getByRole('main');
const subnav = (page: Page) => page.getByRole('navigation', { name: messages.adminCatalogue.catalogueSections });
const selectionForm = (page: Page) => main(page).getByRole('search', { name: BULK.chooseVariants });
const statusLine = (page: Page) => main(page).getByRole('status').filter({ hasText: /variants? match/ });
const group = (page: Page, name: string) => main(page).getByRole('group', { name, exact: true });

async function expectNoPreview(page: Page) {
  await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toHaveCount(0);
  await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(0);
  await expect(page.locator('input[name="idempotencyKey"]')).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: /^Apply new prices/ })).toHaveCount(0);
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-34 / AC-17 filters without a rule: steps 1 and 2, count and product name, no preview, no action, dynamic page', async ({ page }) => {
    let cacheControl = '';
    await expectNoActionCall(page, async () => {
      const res = await page.goto(`${paths.prices}?q=${GHEE_PREFIX}`);
      expect(res?.status()).toBe(200);
      cacheControl = res?.headers()['cache-control'] ?? '';
    });
    expect(cacheControl).not.toMatch(/s-maxage|\bpublic\b/); // NFR-S5
    await expect(page).toHaveTitle(TITLES.prices);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.prices);
    const h2 = await main(page).getByRole('heading', { level: 2 }).allInnerTexts();
    expect(h2.map((t) => t.trim()).filter((t) => ([BULK.chooseVariants, BULK.chooseChange, BULK.preview] as string[]).includes(t))).toEqual([BULK.chooseVariants, BULK.chooseChange]);
    await expect(main(page)).toContainText(BULK_TEXT.stepOf(1));
    await expect(main(page)).toContainText(BULK_TEXT.stepOf(2));
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(2));
    await expect(statusLine(page)).toContainText(BULK_TEXT.including([GHEE_PRODUCT]));
    await expect(selectionForm(page).getByLabel('Search', { exact: true })).toHaveValue(GHEE_PREFIX);
    await expectNoPreview(page);
    await expect(subnav(page).getByRole('link', { name: BULK.navLabel, exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('FR-4 / AC-34 "Find variants" is a GET carrying only q, category and status (no rule keys); no action runs', async ({ page }) => {
    await page.goto(paths.prices);
    const form = selectionForm(page);
    await form.getByLabel('Search', { exact: true }).fill(GHEE_PREFIX);
    await form.getByLabel(BULK.variantStatus, { exact: true }).selectOption({ label: BULK.activeOnly });
    await expectNoActionCall(page, async () => {
      await Promise.all([page.waitForURL(/[?&]q=SAM-GHEE/), form.getByRole('button', { name: BULK.findVariants, exact: true }).click()]);
    });
    const url = new URL(page.url());
    expect(url.pathname).toBe(paths.prices);
    expect(url.searchParams.get('q')).toBe(GHEE_PREFIX);
    expect(url.searchParams.get('status')).toBe('active');
    for (const key of ['mode', 'direction', 'value', 'mrp']) expect(url.searchParams.has(key), `no "${key}" in ${url.search}`).toBe(false);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(2));
    await expectNoPreview(page);
  });

  test('AC-17 the Category select lists the admin tree and narrows the selection (a top-level category includes its children)', async ({ page }) => {
    const samagri = await categoryIdFromTree(page, SAMAGRI);
    await page.goto(`${paths.prices}?category=${samagri}&q=${GHEE_PREFIX}`);
    const select = selectionForm(page).getByLabel('Category', { exact: true });
    await expect(select).toHaveValue(samagri);
    await expect(select.locator('option').first()).toHaveText('All categories');
    await expect(main(page)).toContainText(BULK.includesSub);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(2));
    await expectNoPreview(page);
  });

  test('AC-18 / D4 / A11Y-5 step 2 fields follow the change type (clicks only, nothing submitted)', async ({ page }) => {
    await page.goto(`${paths.prices}?q=${GHEE_PREFIX}`);
    const type = group(page, BULK.changeType);
    await expect(type.getByRole('radio')).toHaveCount(3);
    await type.getByRole('radio', { name: BULK.byPercent, exact: true }).check();
    await expect(group(page, BULK.direction).getByRole('radio', { name: BULK.increase, exact: true })).toBeVisible();
    await expect(main(page).getByLabel(BULK.percent, { exact: true })).toBeVisible();
    await expect(main(page).getByRole('checkbox', { name: BULK.applyToMrp })).toBeVisible();
    await type.getByRole('radio', { name: BULK.byRupees, exact: true }).check();
    await expect(main(page).getByLabel(BULK.amount, { exact: true })).toBeVisible();
    await expect(group(page, BULK.direction)).toBeVisible();
    await type.getByRole('radio', { name: BULK.setTo, exact: true }).check();
    await expect(main(page).getByLabel(BULK.newPrice, { exact: true })).toBeVisible();
    await expect(group(page, BULK.direction)).toHaveCount(0);
    await expect(main(page).getByRole('checkbox', { name: BULK.applyToMrp })).toHaveCount(0);
    await expect(main(page)).toContainText(BULK.setKeepsMrp);
    await expect(main(page)).toContainText(BULK.rounding);
    await expect(main(page).getByRole('button', { name: BULK.previewChanges, exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.has('mode')).toBe(false);
    await expectNoPreview(page);
  });

  test('AC-16 / C14 SA sees "Bulk prices" in the catalogue sub-nav on products and categories', async ({ page }) => {
    for (const url of [paths.products, paths.categories]) {
      await page.goto(url);
      const link = subnav(page).getByRole('link', { name: BULK.navLabel, exact: true });
      await expect(link).toHaveAttribute('href', paths.prices);
      await expect(link).not.toHaveAttribute('aria-current', 'page');
    }
  });

  test('AC-16 / G6 the products list links to bulk prices with its q and category only', async ({ page }) => {
    const samagri = await categoryIdFromTree(page, SAMAGRI);
    await page.goto(`${paths.products}?q=ghee&category=${samagri}&status=active`);
    const href = await main(page).getByRole('link', { name: BULK.fromProductsLink, exact: true }).getAttribute('href');
    const to = new URL(href ?? '', 'http://placeholder.test');
    expect(to.pathname).toBe(paths.prices);
    expect(Object.fromEntries(to.searchParams)).toEqual({ q: 'ghee', category: samagri });
  });
});

test.describe('as inventory_operator', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('A11Y-13 / AC-16 IO: no "Bulk prices" link, no "Update prices for these products", the prices page is the 403 page', async ({ page }) => {
    await page.goto(paths.products);
    await expect(subnav(page).getByRole('link')).toHaveCount(2);
    await expect(subnav(page).getByRole('link', { name: BULK.navLabel })).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: BULK.fromProductsLink })).toHaveCount(0);
    await page.goto(paths.categories);
    await expect(subnav(page).getByRole('link', { name: BULK.navLabel })).toHaveCount(0);
    const res = await page.goto(`${paths.prices}?q=${GHEE_PREFIX}`);
    expect(res?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
    await expect(page.getByText(BULK_TEXT.matches(2))).toHaveCount(0);
  });
});
