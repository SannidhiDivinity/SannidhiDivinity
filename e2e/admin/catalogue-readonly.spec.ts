// 03a step 15 — read-only catalogue screens (AC-1, AC-5, AC-36 list form, AC-41, A11Y-13, C18; D3).
// Hosted-safe (AC-31): GET-only visits as the fixed fixture SA and IO users against the 02 fixture catalogue
// (tests/fixtures/catalogue.ts). Assertions use fixture facts that also hold on dev, never totals that need new
// rows; CI's parallel @writes specs only add rows named "E2E3A …" under inactive categories, which no query here
// matches. Navigation is by URL (GET forms), never by submitting, so nothing here needs @writes.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { HIDDEN_CATEGORY, KUMKUM, KUTHU_VILAKKU, SUB_CATEGORIES, TOP_LEVEL_CATEGORIES } from '../../tests/fixtures/catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { categoryIdFromTree, expectAccessDenied, paths, productIdFromList } from '../helpers/admin-catalogue';
import { rupees } from '../helpers/catalogue';

const c = messages.adminCatalogue;
const BRASS_A_TO_Z = ['Brass Agal Vilakku', 'Brass Ganesha Idol', 'Brass Kuthu Vilakku', 'Brass Panchapatra Set', 'Brass Pooja Bell'];
const FORBIDDEN_BUTTONS = /^(Save|Create|Activate|Deactivate|Upload|Hide|Move|Edit|Make|Remove|Replace|Add)\b/;

/** The product links of the list, in DOM order (one link per card / row, Part B §3). */
async function productNames(page: Page): Promise<string[]> {
  const links = page.getByRole('main').locator('a[href^="/admin/catalogue/products/"]');
  return (await links.allTextContents()).map((t) => t.trim()).filter((t, i, a) => t && a.indexOf(t) === i);
}

/** The card or table row holding a product link. */
function rowOf(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .locator('li, tr, article')
    .filter({ has: page.getByRole('link', { name, exact: true }) })
    .last();
}

async function expectNoEditControls(scope: Locator) {
  await expect(scope.locator('input:not([type=hidden]), textarea, select')).toHaveCount(0);
  const buttons = await scope.getByRole('button').allTextContents();
  expect(buttons.map((b) => b.trim()).filter((b) => FORBIDDEN_BUTTONS.test(b))).toEqual([]);
  await expect(scope.getByRole('link', { name: /^Edit\b/ })).toHaveCount(0);
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-5 /admin/catalogue: h1, catalogue sub-nav (Products current), "Add product", search field', async ({ page }) => {
    const res = await page.goto(paths.products);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.admin.sections.catalogue);
    const nav = page.getByRole('navigation', { name: COPY.catalogueSections });
    await expect(nav.getByRole('link', { name: 'Products', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Categories', exact: true })).toHaveAttribute('href', paths.categories);
    await expect(page.getByRole('main').getByRole('link', { name: COPY.addProduct })).toHaveAttribute('href', paths.productNew);
    await expect(page.getByRole('searchbox', { name: COPY.searchProducts })).toBeVisible();
  });

  test('AC-5 a row shows name, Tamil name (lang="ta"), category, variant counts, price range, stock and status', async ({ page }) => {
    await page.goto(`${paths.products}?q=kuthu`);
    const row = rowOf(page, KUTHU_VILAKKU.name);
    await expect(row.getByRole('link', { name: KUTHU_VILAKKU.name, exact: true })).toHaveAttribute('href', /^\/admin\/catalogue\/products\/[0-9a-f-]{36}$/);
    await expect(row.locator('[lang="ta"]')).toHaveText(KUTHU_VILAKKU.nameTa);
    await expect(row).toContainText('Brass Lamps');
    await expect(row).toContainText(COPY.variantsCount(3, 3));
    const prices = KUTHU_VILAKKU.variants.map((v) => v.pricePaise);
    await expect(row).toContainText(`${rupees(Math.min(...prices))} – ${rupees(Math.max(...prices))}`);
    await expect(row).toContainText(messages.catalogue.stock.in_stock);
    await expect(row).toContainText(COPY.outOfStockVariants(1));
    await expect(row).toContainText(c.status.active);
  });

  test('AC-5 C6 results are A–Z by name, with the "Showing" summary', async ({ page }) => {
    await page.goto(`${paths.products}?q=brass`);
    expect(await productNames(page)).toEqual(BRASS_A_TO_Z);
    await expect(page.getByRole('main')).toContainText(COPY.showing(1, 5, 5, 'products'));
  });

  test('AC-5 q matches a SKU prefix, case-insensitively', async ({ page }) => {
    await page.goto(`${paths.products}?q=lmp-kuthu`);
    expect(await productNames(page)).toEqual([KUTHU_VILAKKU.name]);
  });

  test('AC-5 q matches the Tamil name', async ({ page }) => {
    await page.goto(`${paths.products}?q=${encodeURIComponent(KUMKUM.nameTa)}`);
    expect(await productNames(page)).toContain(KUMKUM.name);
  });

  test('AC-5 C18 ?q=a is ignored: unfiltered list, empty search box, no error', async ({ page }) => {
    const res = await page.goto(`${paths.products}?q=a`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('searchbox', { name: COPY.searchProducts })).toHaveValue('');
    await expect(page.getByRole('main')).toContainText(/Showing 1–25 of \d+ products/);
    expect((await productNames(page)).length).toBe(25);
    await expect(page.getByRole('main')).not.toContainText(c.errors.queryLength);
  });

  test('AC-5 stock filter: out of stock among the brass products is only the Panchapatra set', async ({ page }) => {
    await page.goto(`${paths.products}?q=brass&stock=out_of_stock`);
    expect(await productNames(page)).toEqual(['Brass Panchapatra Set']);
  });

  test('AC-5 status filter: inactive vs active fixture products', async ({ page }) => {
    await page.goto(`${paths.products}?q=fixture&status=inactive`);
    let names = await productNames(page);
    expect(names).toContain('Fixture Inactive Product');
    expect(names).not.toContain('Fixture Product Without Active Variant');
    await page.goto(`${paths.products}?q=fixture&status=active`);
    names = await productNames(page);
    expect(names).toContain('Fixture Product Without Active Variant');
    expect(names).not.toContain('Fixture Inactive Product');
  });

  test('AC-5 a top-level category filter includes its sub-categories', async ({ page }) => {
    const lamps = await categoryIdFromTree(page, TOP_LEVEL_CATEGORIES[0].name);
    await page.goto(`${paths.products}?q=brass&category=${lamps}`);
    expect(await productNames(page)).toEqual(['Brass Agal Vilakku', 'Brass Kuthu Vilakku']);
  });

  test('AC-5 filter state lives in the URL: a page reload keeps it', async ({ page }) => {
    await page.goto(`${paths.products}?q=brass&stock=out_of_stock`);
    await page.reload();
    await expect(page.getByRole('searchbox', { name: COPY.searchProducts })).toHaveValue('brass');
    expect(await productNames(page)).toEqual(['Brass Panchapatra Set']);
  });

  test('AC-1 categories: 2-level tree in display order, Seasonal inactive, product counts, "Add category"', async ({ page }) => {
    const res = await page.goto(paths.categories);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('navigation', { name: COPY.catalogueSections }).getByRole('link', { name: 'Categories', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const tree = page.getByRole('list', { name: 'Categories' });
    const top = tree.locator(':scope > li');
    const topNames: string[] = [];
    for (const li of await top.all()) topNames.push(((await li.getByRole('link').first().textContent()) ?? '').trim());
    const fixtureOrder = [...TOP_LEVEL_CATEGORIES.map((x) => x.name), HIDDEN_CATEGORY.name];
    expect(topNames.filter((n) => fixtureOrder.includes(n))).toEqual(fixtureOrder);
    const lamps = top.filter({ has: page.getByRole('link', { name: TOP_LEVEL_CATEGORIES[0].name, exact: true }) });
    const children = lamps.locator('ul > li');
    expect((await children.allTextContents()).map((t) => t.trim())).toEqual([
      expect.stringContaining(SUB_CATEGORIES[0].name),
      expect.stringContaining(SUB_CATEGORIES[1].name),
    ]);
    const seasonal = top.filter({ has: page.getByRole('link', { name: HIDDEN_CATEGORY.name, exact: true }) });
    await expect(seasonal).toContainText(c.status.inactive);
    await expect(top.filter({ has: page.getByRole('link', { name: 'Pooja Gifts', exact: true }) })).toContainText(COPY.productsCount(0));
    await expect(page.getByRole('main').getByRole('link', { name: COPY.addCategory })).toHaveAttribute('href', paths.categoryNew);
  });

  test('AC-36 / Part B §4 SA product page: form, Shop status panel, "Live on the shop"', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    const res = await page.goto(paths.product(id));
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KUTHU_VILAKKU.name);
    await expect(page.getByLabel(COPY.productName, { exact: true })).toHaveValue(KUTHU_VILAKKU.name);
    await expect(page.getByRole('heading', { name: c.activation.heading })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(c.visibility.live);
    await expect(page.getByRole('button', { name: c.activation.deactivate })).toBeVisible();
  });

  test('AC-41 titles: product sub-pages "{Product} · {Tab} · Admin · Sannidhi", new pages "{Page} · Admin · Sannidhi"', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    for (const [url, tab] of [
      [paths.product(id), 'Details'],
      [paths.variants(id), 'Variants'],
      [paths.images(id), 'Images'],
      [paths.history(id), 'History'],
    ] as const) {
      await page.goto(url);
      await expect(page).toHaveTitle(`${KUTHU_VILAKKU.name} · ${tab} · ${COPY.titleSuffix}`);
    }
    await page.goto(paths.productNew);
    await expect(page).toHaveTitle(`${COPY.addProduct} · ${COPY.titleSuffix}`);
    await page.goto(paths.categoryNew);
    await expect(page).toHaveTitle(`${COPY.addCategory} · ${COPY.titleSuffix}`);
    await page.goto(paths.categories);
    await expect(page).toHaveTitle(`Categories · ${COPY.titleSuffix}`);
  });
});

test.describe('as inventory_operator (D3, A11Y-13)', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-5 / A11Y-13 product list: rows, view-only note, no "Add product"', async ({ page }) => {
    const res = await page.goto(`${paths.products}?q=brass`);
    expect(res?.status()).toBe(200);
    expect(await productNames(page)).toEqual(BRASS_A_TO_Z);
    await expect(page.getByRole('note')).toHaveText(COPY.viewOnly);
    await expect(page.getByRole('main').getByRole('link', { name: COPY.addProduct })).toHaveCount(0);
  });

  test('AC-1 / A11Y-13 categories: the tree as text, no create, edit or activate controls', async ({ page }) => {
    await page.goto(paths.categories);
    const main = page.getByRole('main');
    await expect(main).toContainText(SUB_CATEGORIES[0].name);
    await expect(page.getByRole('note')).toHaveText(COPY.viewOnly);
    await expect(main.getByRole('link', { name: COPY.addCategory })).toHaveCount(0);
    await expectNoEditControls(main);
  });

  test('A11Y-13 category page: values as text, no inputs, no Recent changes', async ({ page }) => {
    const id = await categoryIdFromTree(page, SUB_CATEGORIES[0].name);
    const res = await page.goto(paths.category(id));
    expect(res?.status()).toBe(200);
    const main = page.getByRole('main');
    await expectNoEditControls(main);
    await expect(main).toContainText(SUB_CATEGORIES[0].name);
    await expect(main.getByRole('heading', { name: COPY.recentChanges })).toHaveCount(0);
  });

  test('A11Y-13 product details: dl text, view-only note, no edit controls, no History link', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    const res = await page.goto(paths.product(id));
    expect(res?.status()).toBe(200);
    const main = page.getByRole('main');
    await expect(page.getByRole('note')).toHaveText(COPY.viewOnly);
    await expect(main.locator('dl').first()).toContainText(KUTHU_VILAKKU.name);
    await expectNoEditControls(main);
    const sub = page.getByRole('navigation', { name: COPY.productSections });
    await expect(sub.getByRole('link', { name: 'Details', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(sub.getByRole('link', { name: 'History' })).toHaveCount(0);
    // AC-36: the checklist still shows as information, without buttons
    await expect(main.getByRole('list', { name: c.activation.checklist })).toBeVisible();
  });

  test('A11Y-13 variants: figures as text, "Receive stock for {SKU}" links to the receive page, no edit links', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    await page.goto(paths.variants(id));
    const main = page.getByRole('main');
    await expectNoEditControls(main);
    for (const v of KUTHU_VILAKKU.variants) {
      await expect(main).toContainText(v.sku);
      await expect(main.getByRole('link', { name: COPY.receiveFor(v.sku), exact: true })).toHaveAttribute(
        'href',
        /^\/admin\/inventory\/variants\/[0-9a-f-]{36}\/receive/,
      );
    }
  });

  test('A11Y-13 images: alt text shown, no buttons, no hidden-images section', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    await page.goto(paths.images(id));
    const main = page.getByRole('main');
    await expect(main.getByRole('button')).toHaveCount(0);
    await expect(main.locator('input[type=file]')).toHaveCount(0);
    await expect(main.getByRole('list', { name: c.images.listLabel }).getByRole('img')).toHaveCount(KUTHU_VILAKKU.imageCount);
    await expect(main.getByRole('heading', { name: c.images.hidden })).toHaveCount(0);
  });

  test('A11Y-13 / C2 /history and the /new pages return the 403 page', async ({ page }) => {
    const id = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
    for (const url of [paths.history(id), paths.productNew, paths.variantNew(id), paths.categoryNew]) {
      const res = await page.goto(url);
      await expectAccessDenied(page, res?.status());
    }
  });
});
