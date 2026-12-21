// 02 step 18 — A11Y-18 no-JS baseline (spec Part B §8), both widths: with JavaScript disabled, searching, a filter
// checkbox + "Apply", a sort + the <noscript> "Sort" button, and Pagination all render the right results (GET forms
// and links). Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract: below 1024 px the filter form must still be reachable without JS (the "Filters" button needs
// script to open the drawer), e.g. a <noscript> or <details> fallback holding the same GET form with "Apply".
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { KUMKUM, KUTHU_VILAKKU, PAGINATED_CATEGORY } from '../../tests/fixtures/catalogue';
import { API, c, cardSlugs, rupees } from '../helpers/catalogue';

test.use({ javaScriptEnabled: false });

const PATH = `/shop/${PAGINATED_CATEGORY.slug}`;
const visible = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

async function apiSlugs(request: APIRequestContext, query: string): Promise<string[]> {
  const res = await request.get(`${API}/products?${query}`);
  expect(res.status(), query).toBe(200);
  return ((await res.json()) as { data: { slug: string }[] }).data.map((p) => p.slug);
}

test('A11Y-18 the header search works without JavaScript', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('banner').getByRole('searchbox', { name: c.search.label });
  await box.fill('kumkum');
  await box.press('Enter');
  await expect(page).toHaveURL((u) => u.pathname === '/shop' && u.searchParams.get('q') === 'kumkum');
  expect(await cardSlugs(page.getByRole('main'))).toContain(KUMKUM.slug);
});

test('A11Y-18 "In stock only" + "Apply" filters without JavaScript', async ({ page, request }) => {
  await page.goto(PATH);
  await visible(page, c.filters.inStockOnly).check();
  await page.getByRole('button', { name: c.filters.apply, exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.searchParams.get('in_stock') === '1');
  expect(await cardSlugs(page.getByRole('main'))).toEqual(await apiSlugs(request, `category=${PAGINATED_CATEGORY.slug}&inStock=true`));
});

test('A11Y-18 a sort with the noscript "Sort" button works without JavaScript', async ({ page, request }) => {
  await page.goto(PATH);
  await visible(page, c.sort.label).selectOption({ label: c.sort.options.price_asc });
  await page.getByRole('button', { name: c.sort.submit, exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.searchParams.get('sort') === 'price_asc');
  expect(await cardSlugs(page.getByRole('main'))).toEqual(await apiSlugs(request, `category=${PAGINATED_CATEGORY.slug}&sort=price_asc`));
});

test('A11Y-18 Pagination links work without JavaScript', async ({ page, request }) => {
  await page.goto(PATH);
  await page.getByRole('navigation', { name: c.pagination.label }).getByRole('link', { name: c.pagination.next }).click();
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.searchParams.get('page') === '2');
  expect(await cardSlugs(page.getByRole('main'))).toEqual(await apiSlugs(request, `category=${PAGINATED_CATEGORY.slug}&page=2`));
});

test('A11Y-18 the product page renders its default variant without JavaScript', async ({ page }) => {
  await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: KUTHU_VILAKKU.name })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(rupees(KUTHU_VILAKKU.variants[0].pricePaise));
  await expect(page.getByRole('main')).toContainText(c.stock.in_stock);
});
