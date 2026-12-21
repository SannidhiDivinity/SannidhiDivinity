// 02 step 15 — Product page `/products/<slug>` (AC-10, AC-11, AC-12, A11Y-6, A11Y-7, R1, C7, C13; spec Part B §5).
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract (with the ProductDetails / Gallery unit-test contracts):
// - One h1 = product name; document.title "<Product> · Sannidhi"; breadcrumb nav (Home › Shop › parent ›
//   category on wide screens; at least a link to the category on narrow ones).
// - Default variant (C7): valid active `?variant=<SKU>`, else the first not out of stock, else the first.
// - Variant switch updates price / MRP / % off / stock / SKU without a reload and writes ?variant=<SKU> with
//   history.replaceState semantics (history.length unchanged); a role="status" region announces
//   "<label> selected. <price>. <stock>.".
// - "Inclusive of all taxes" is shown (R1). Unknown / inactive / no-active-variant / hidden-category → HTTP 404.
import { expect, test, type Page } from '@playwright/test';
import {
  INVISIBLE_PRODUCTS,
  KUMKUM,
  KUTHU_VILAKKU,
  LOW_STOCK_BOUNDARY,
  NO_DISCOUNT,
  NO_IMAGE_PRODUCT,
  OUT_OF_STOCK_PRODUCT,
} from '../../tests/fixtures/catalogue';
import { c, isMobile, randomSlug, rupees, statusTexts } from '../helpers/catalogue';

const PATH = `/products/${KUTHU_VILAKKU.slug}`;
const [V6, V9, V12] = KUTHU_VILAKKU.variants;
const main = (page: Page) => page.getByRole('main');
const radio = (page: Page, label: string) => main(page).getByRole('radio', { name: new RegExp(`^${label}`) });
const mainText = async (page: Page) => (await main(page).innerText()).replace(/\s+/g, ' ');

async function expectVariantShown(page: Page, v: (typeof KUTHU_VILAKKU.variants)[number], percent: number | null) {
  await expect(radio(page, v.label)).toBeChecked();
  await expect(main(page)).toContainText(rupees(v.pricePaise));
  await expect(main(page).locator('s, del').filter({ hasText: rupees(v.mrpPaise) }).first()).toBeVisible();
  if (percent !== null) await expect(main(page)).toContainText(c.price.percentOff(percent));
  await expect(main(page)).toContainText(c.stock[v.status]);
  await expect(main(page)).toContainText(c.product.sku(v.sku));
}
const pct = (v: { pricePaise: number; mrpPaise: number }) => Math.floor(((v.mrpPaise - v.pricePaise) * 100) / v.mrpPaise);

test.describe('AC-10 content', () => {
  test('AC-10 a visible product: 200, one h1, title, breadcrumb, gallery, default variant price/MRP/% off/stock/SKU', async ({ page }) => {
    const res = await page.goto(PATH);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KUTHU_VILAKKU.name);
    await expect(page).toHaveTitle(`${KUTHU_VILAKKU.name} · Sannidhi`);
    const crumbs = page.getByRole('navigation', { name: c.breadcrumb.label });
    await expect(crumbs.locator(`a[href="/shop/${KUTHU_VILAKKU.category}"]`).first()).toBeAttached();
    if (!isMobile(page)) await expect(crumbs.locator(`a[href="/shop/${KUTHU_VILAKKU.parentCategory}"]`)).toBeVisible();
    await expect(page.getByRole('group', { name: c.product.galleryLabel })).toBeVisible();
    await expectVariantShown(page, V6, pct(V6));
  });

  test('AC-10 (R1) shows "Inclusive of all taxes"', async ({ page }) => {
    await page.goto(PATH);
    await expect(main(page).getByText(c.price.taxInclusive)).toBeVisible();
  });

  test('AC-10 specifications in stored order', async ({ page }) => {
    await page.goto(PATH);
    await expect(main(page).getByRole('heading', { level: 2, name: c.product.specifications })).toBeVisible();
    const dl = main(page).locator('dl').last();
    await expect(dl.locator('dt')).toHaveText(KUTHU_VILAKKU.specifications.map((s) => s.label));
    await expect(dl.locator('dd')).toHaveText(KUTHU_VILAKKU.specifications.map((s) => s.value));
  });

  test('AC-10 the variant radios list the active variants in sort order in a labelled group', async ({ page }) => {
    await page.goto(PATH);
    const radios = main(page).getByRole('radio');
    await expect(radios).toHaveCount(3);
    const names = await radios.evaluateAll((rs) => rs.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim() ?? ''));
    KUTHU_VILAKKU.variants.forEach((v, i) => expect(names[i].startsWith(v.label)).toBe(true));
    await expect(main(page).locator('fieldset:has(input[type="radio"]) > legend')).toHaveCount(1);
  });

  test('AC-10 / C7 ?variant=<SKU> preselects that variant', async ({ page }) => {
    await page.goto(`${PATH}?variant=${V12.sku}`);
    await expectVariantShown(page, V12, KUTHU_VILAKKU.percentOff12In);
  });

  test('C7 ?variant=<out-of-stock SKU> is honoured and shows the out-of-stock option line', async ({ page }) => {
    await page.goto(`${PATH}?variant=${V9.sku}`);
    await expectVariantShown(page, V9, pct(V9));
    await expect(main(page)).toContainText(c.product.optionOutOfStock);
    await expect(main(page)).toContainText(c.product.anotherOptionAvailable);
  });

  test('Part B §5 an unknown ?variant= is ignored: default variant, still 200', async ({ page }) => {
    const res = await page.goto(`${PATH}?variant=NOT-A-SKU`);
    expect(res?.status()).toBe(200);
    await expectVariantShown(page, V6, pct(V6));
  });

  test('Part B §5 a single-variant product has no variant selector', async ({ page }) => {
    await page.goto(`/products/${KUMKUM.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KUMKUM.name);
    await expect(main(page).getByRole('radio')).toHaveCount(0);
    await expect(main(page)).toContainText(c.product.sku(KUMKUM.sku));
  });

  test('AC-10 MRP = price: no struck MRP and no % off', async ({ page }) => {
    await page.goto(`/products/${NO_DISCOUNT.slug}`);
    await expect(main(page)).toContainText(rupees(NO_DISCOUNT.pricePaise));
    await expect(main(page).locator('s, del')).toHaveCount(0);
    expect(await mainText(page)).not.toMatch(/% off/);
  });

  test('C13 low-stock boundary: available = threshold says "Only a few left", threshold + 1 says "In stock"', async ({ page }) => {
    await page.goto(`/products/${LOW_STOCK_BOUNDARY.slug}?variant=${LOW_STOCK_BOUNDARY.atThreshold.sku}`);
    await expect(main(page)).toContainText(c.product.sku(LOW_STOCK_BOUNDARY.atThreshold.sku));
    await expect(main(page)).toContainText(c.stock.low_stock);
    await page.goto(`/products/${LOW_STOCK_BOUNDARY.slug}?variant=${LOW_STOCK_BOUNDARY.aboveThreshold.sku}`);
    await expect(main(page)).toContainText(c.product.sku(LOW_STOCK_BOUNDARY.aboveThreshold.sku));
    await expect(main(page)).toContainText(c.stock.in_stock);
  });

  test('Part B §5 a fully out-of-stock product: "Out of stock right now. Check back soon." and a link to its category', async ({ page }) => {
    await page.goto(`/products/${OUT_OF_STOCK_PRODUCT}`);
    await expect(main(page)).toContainText(c.stock.out_of_stock);
    await expect(main(page)).toContainText(c.product.productOutOfStock);
    await expect(main(page).locator('a[href^="/shop/"]').first()).toBeVisible();
  });

  test('Part B §5 a product with no images shows "Image coming soon" and no gallery controls', async ({ page }) => {
    await page.goto(`/products/${NO_IMAGE_PRODUCT}`);
    await expect(main(page).getByText(c.product.imageComingSoon)).toBeVisible();
    await expect(main(page).getByRole('button', { name: /Show image|Next image|Previous image/ })).toHaveCount(0);
  });
});

test.describe('AC-11 / A11Y-7 variant switch', () => {
  test('AC-11 picking another variant updates price, MRP, % off, stock and SKU without a reload; URL replaced', async ({ page }) => {
    await page.goto(PATH);
    await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
    const before = await page.evaluate(() => history.length);
    await radio(page, V12.label).check();
    await expectVariantShown(page, V12, KUTHU_VILAKKU.percentOff12In);
    await expect(page).toHaveURL((u) => u.pathname === PATH && u.searchParams.get('variant') === V12.sku);
    expect(await page.evaluate(() => history.length)).toBe(before);
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  });

  test('A11Y-7 arrow keys move through the radios: one checked, values follow, history length unchanged', async ({ page }) => {
    await page.goto(PATH);
    const before = await page.evaluate(() => history.length);
    await radio(page, V6.label).focus();
    await page.keyboard.press('ArrowDown');
    await expectVariantShown(page, V9, pct(V9));
    await expect(page).toHaveURL((u) => u.searchParams.get('variant') === V9.sku);
    await page.keyboard.press('ArrowDown');
    await expectVariantShown(page, V12, KUTHU_VILAKKU.percentOff12In);
    await expect(page).toHaveURL((u) => u.searchParams.get('variant') === V12.sku);
    await expect(main(page).getByRole('radio', { checked: true })).toHaveCount(1);
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test('A11Y-6 the change is announced: "12 inch selected. ₹1,799. In stock."', async ({ page }) => {
    await page.goto(PATH);
    await radio(page, V12.label).check();
    const expected = c.product.variantSelected(V12.label, rupees(V12.pricePaise), c.stock[V12.status]);
    await expect.poll(() => statusTexts(page)).toContain(expected);
    await expect(radio(page, V12.label)).toBeFocused();
  });

  test('AC-11 Back after switching variants leaves the product page (no history entry per switch)', async ({ page }) => {
    await page.goto('/shop');
    await page.goto(PATH);
    await radio(page, V12.label).check();
    await expect(page).toHaveURL((u) => u.searchParams.get('variant') === V12.sku);
    await page.goBack();
    await expect(page).toHaveURL((u) => u.pathname === '/shop');
  });
});

test.describe('AC-12 404', () => {
  for (const [why, slug] of Object.entries(INVISIBLE_PRODUCTS)) {
    test(`AC-12 ${why} (${slug}) returns 404`, async ({ request }) => {
      expect((await request.get(`/products/${slug}`)).status()).toBe(404);
    });
  }

  test('AC-12 an unknown slug returns 404 and shows the 404 page', async ({ page }) => {
    const res = await page.goto(`/products/${randomSlug('zz-unknown')}`);
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  });

  test('AC-12 a malformed slug returns 404', async ({ request }) => {
    expect((await request.get('/products/Not_A_Slug')).status()).toBe(404);
  });
});
