// 02 step 18 — A11Y-3 keyboard browse journey at 360 px (spec Part B §8): home → category tile (Enter) → "Filters"
// → "In stock only" (Space) → "Min price (₹)" / "Max price (₹)" (typed) → "Show N products" → "Sort by" →
// "Price: low to high" → Pagination "Next" → a product card, with every step reflected in the URL and no pointer.
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Fixture note: the designer's example prices (₹100 / ₹2,000) leave no page 2 in any fixture category, so min/max
// are the cheapest and dearest in-stock "from" prices of the paginated category (read from the API), which keeps
// > 24 matches and a page 2. The sort select is changed with the keyboard focus on it (selectOption, no pointer).
import { expect, test } from '@playwright/test';
import { PAGE_SIZE, PAGINATED_CATEGORY, TOP_LEVEL_CATEGORIES } from '../../tests/fixtures/catalogue';
import { API, c, isMobile, tabTo } from '../helpers/catalogue';

const samagri = TOP_LEVEL_CATEGORIES.find((x) => x.slug === PAGINATED_CATEGORY.slug)!;

test('A11Y-3 the whole browse journey works from the keyboard alone at 360 px', async ({ page, request }) => {
  test.skip(!isMobile(page), 'A11Y-3 is the 360 px journey (the drawer exists below 1024 px)');
  const inStock = (await (await request.get(`${API}/products?category=${samagri.slug}&inStock=true&pageSize=48`)).json()) as {
    data: { pricePaise: number }[];
    meta: { total: number };
  };
  expect(inStock.meta.total, 'fixture: > 24 in-stock products in the paginated category').toBeGreaterThan(PAGE_SIZE);
  const min = Math.floor(Math.min(...inStock.data.map((p) => p.pricePaise)) / 100);
  const max = Math.ceil(Math.max(...inStock.data.map((p) => p.pricePaise)) / 100);

  await page.goto('/');
  const tile = page.getByRole('region', { name: c.shopByCategory }).getByRole('link', { name: samagri.name, exact: true });
  await tabTo(page, tile);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL((u) => u.pathname === `/shop/${samagri.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: samagri.name })).toBeVisible();

  const filters = page.getByRole('button', { name: /^Filters( \(\d+\))?$/ });
  await tabTo(page, filters);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await tabTo(page, dialog.getByLabel(c.filters.inStockOnly, { exact: true }));
  await page.keyboard.press('Space');
  await expect(dialog.getByLabel(c.filters.inStockOnly, { exact: true })).toBeChecked();
  await tabTo(page, dialog.getByLabel(c.filters.minPrice, { exact: true }));
  await page.keyboard.type(String(min));
  await tabTo(page, dialog.getByLabel(c.filters.maxPrice, { exact: true }));
  await page.keyboard.type(String(max));
  await tabTo(page, dialog.getByRole('button', { name: /^Show \d+ products?$/ }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(
    (u) => u.searchParams.get('in_stock') === '1' && u.searchParams.get('min') === String(min) && u.searchParams.get('max') === String(max),
  );

  const sort = page.getByLabel(c.sort.label, { exact: true }).filter({ visible: true });
  await tabTo(page, sort);
  await sort.selectOption({ label: c.sort.options.price_asc });
  await expect(page).toHaveURL((u) => u.searchParams.get('sort') === 'price_asc');

  const next = page.getByRole('navigation', { name: c.pagination.label }).getByRole('link', { name: c.pagination.next });
  await tabTo(page, next);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(
    (u) =>
      u.pathname === `/shop/${samagri.slug}` &&
      u.searchParams.get('page') === '2' &&
      u.searchParams.get('sort') === 'price_asc' &&
      u.searchParams.get('in_stock') === '1' &&
      u.searchParams.get('min') === String(min) &&
      u.searchParams.get('max') === String(max),
  );

  const card = page.getByRole('main').locator('article a[href^="/products/"]').first();
  const href = await card.getAttribute('href');
  await tabTo(page, card);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL((u) => u.pathname === new URL(href ?? '', 'http://x.test').pathname);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});
