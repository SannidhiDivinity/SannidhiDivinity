// 02 step 18 — AC-34 storefront journey at 360 px: home → category → filter (price + in stock) → sort → page 2 →
// product → switch variant shows the right price and stock, with no horizontal scroll at any step. (The axe part of
// AC-34 is e2e/a11y/catalogue-axe.spec.ts, both widths, 0 violations.)
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Fixture notes: no fixture category has both > 24 filtered products and a multi-variant product on page 2, so the
// journey opens the page-2 product (checking card and page agree), then reaches the 3-variant lamp from the header
// search and switches variants there. min/max come from the API (cheapest/dearest in-stock product of the
// paginated category) so page 2 exists.
import { expect, test, type Page } from '@playwright/test';
import { KUTHU_VILAKKU, PAGE_SIZE, PAGINATED_CATEGORY, TOP_LEVEL_CATEGORIES } from '../../tests/fixtures/catalogue';
import { API, c, cardSlugs, expectNoHorizontalScroll, isMobile, rupees } from '../helpers/catalogue';

const samagri = TOP_LEVEL_CATEGORIES.find((x) => x.slug === PAGINATED_CATEGORY.slug)!;
type Card = { slug: string; name: string; pricePaise: number };

async function step(page: Page, label: string) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expectNoHorizontalScroll(page, label);
}

test('AC-34 home → category → filter → sort → page 2 → product → variant switch, no horizontal scroll at 360 px', async ({ page, request }) => {
  test.skip(!isMobile(page), 'AC-34 is the 360 px journey');
  const inStock = (await (await request.get(`${API}/products?category=${samagri.slug}&inStock=true&pageSize=48`)).json()) as {
    data: Card[];
    meta: { total: number };
  };
  expect(inStock.meta.total, 'fixture: > 24 in-stock products in the paginated category').toBeGreaterThan(PAGE_SIZE);
  const min = Math.floor(Math.min(...inStock.data.map((p) => p.pricePaise)) / 100);
  const max = Math.ceil(Math.max(...inStock.data.map((p) => p.pricePaise)) / 100);

  await page.goto('/');
  await step(page, 'home');
  await page.getByRole('region', { name: c.shopByCategory }).getByRole('link', { name: samagri.name, exact: true }).click();
  await expect(page).toHaveURL((u) => u.pathname === `/shop/${samagri.slug}`);
  await step(page, 'category');

  await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(c.filters.inStockOnly, { exact: true }).check();
  await dialog.getByLabel(c.filters.minPrice, { exact: true }).fill(String(min));
  await dialog.getByLabel(c.filters.maxPrice, { exact: true }).fill(String(max));
  await dialog.getByRole('button', { name: /^Show \d+ products?$/ }).click();
  await expect(page).toHaveURL((u) => u.searchParams.get('in_stock') === '1' && u.searchParams.get('min') === String(min));
  await expect(page.getByRole('main')).toContainText(c.productCount(inStock.meta.total));
  await step(page, 'filtered');

  await page.getByLabel(c.sort.label, { exact: true }).filter({ visible: true }).selectOption({ label: c.sort.options.price_asc });
  await expect(page).toHaveURL((u) => u.searchParams.get('sort') === 'price_asc');
  await step(page, 'sorted');

  await page.getByRole('navigation', { name: c.pagination.label }).getByRole('link', { name: c.pagination.next }).click();
  await expect(page).toHaveURL((u) => u.searchParams.get('page') === '2' && u.searchParams.get('sort') === 'price_asc' && u.searchParams.get('in_stock') === '1');
  const expected = (
    (await (
      await request.get(`${API}/products?category=${samagri.slug}&inStock=true&minPricePaise=${min * 100}&maxPricePaise=${max * 100}&sort=price_asc&page=2`)
    ).json()) as { data: Card[] }
  ).data;
  expect(expected.length).toBeGreaterThan(0);
  expect(await cardSlugs(page.getByRole('main'))).toEqual(expected.map((p) => p.slug));
  await step(page, 'page 2');

  const target = expected[0];
  await page.getByRole('main').locator(`article a[href="/products/${target.slug}"]`).click();
  await expect(page).toHaveURL((u) => u.pathname === `/products/${target.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: target.name })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(rupees(target.pricePaise));
  await step(page, 'product from page 2');

  const box = page.getByRole('banner').getByRole('searchbox', { name: c.search.label });
  await box.fill('kuthu vilakku');
  await box.press('Enter');
  await expect(page).toHaveURL((u) => u.pathname === '/shop' && u.searchParams.get('q') === 'kuthu vilakku');
  await page.getByRole('main').locator(`article a[href="/products/${KUTHU_VILAKKU.slug}"]`).click();
  await expect(page.getByRole('heading', { level: 1, name: KUTHU_VILAKKU.name })).toBeVisible();
  await step(page, 'lamp');

  const [, nine, twelve] = KUTHU_VILAKKU.variants;
  await page.getByRole('radio', { name: new RegExp(`^${twelve.label}`) }).check();
  await expect(page).toHaveURL((u) => u.searchParams.get('variant') === twelve.sku);
  const main = page.getByRole('main');
  await expect(main).toContainText(rupees(twelve.pricePaise));
  await expect(main).toContainText(c.price.percentOff(KUTHU_VILAKKU.percentOff12In));
  await expect(main).toContainText(c.stock.in_stock);
  await page.getByRole('radio', { name: new RegExp(`^${nine.label}`) }).check();
  await expect(page).toHaveURL((u) => u.searchParams.get('variant') === nine.sku);
  await expect(main).toContainText(rupees(nine.pricePaise));
  await expect(main).toContainText(c.stock.out_of_stock);
  await step(page, 'variant switched');
});
