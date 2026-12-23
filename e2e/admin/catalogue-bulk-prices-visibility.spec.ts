// 03b step 22 — bulk prices reach the storefront (spec Part A AC-26, AC-31; 02 AC-13 no stock leak; principle 4).
// `@writes @local-only`: the test makes its own seeded bulk category ACTIVE so its products appear on /products/<slug>,
// which would change the totals the parallel 02 storefront specs assert; it therefore runs alone in the Playwright
// project `exclusive` and deactivates the category in afterEach (spec Part C §1). Ephemeral stacks only.
// HTML is checked on the next request (02 FR-2: storefront pages are not cached by the app); the 60 s API cache is
// checked through its header only (no sleep).
import { expect, test } from '@playwright/test';
import { BULK_VARIANTS, plusPercentRounded } from '../../tests/fixtures/admin-stock';
import { BULK, BULK_TEXT } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { adjustViaSql, deactivateCategory, paths, seedStockScenario, sql, type StockScenario } from '../helpers/admin-catalogue';
import { API, rupees, STOCK_FIELD, STOCK_KEY_JSON } from '../helpers/catalogue';

const WL = { tag: ['@writes', '@local-only'] };
type Code = (typeof BULK_VARIANTS)[number]['code'];

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario();
});
test.afterEach(async () => {
  if (s) await deactivateCategory(s.bulkCategory.id);
});
test.use({ storageState: storageStatePath('store_admin') });

const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];

test('AC-26 / AC-31 a bulk +10 % shows on the storefront on the next request; the API keeps its 60 s cache; no stock numbers leak', WL, async ({ page }) => {
  await sql('update public.categories set is_active = true where id = $1', [s.bulkCategory.id]);
  const beta = s.products.beta;
  const before = await page.request.get(`/products/${beta.slug}`);
  expect(before.status()).toBe(200);
  const oldPrice = rupees(v('BB1').pricePaise);
  const newPrice = rupees(plusPercentRounded(v('BB1').pricePaise, 10));
  expect(await before.text()).toContain(oldPrice);

  await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
  await page.getByRole('main').getByRole('checkbox', { name: BULK_TEXT.includeName(v('BA1').sku), exact: true }).uncheck();
  await page.getByRole('main').getByRole('button', { name: BULK_TEXT.apply(11), exact: true }).first().click();
  await page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) }).getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeVisible();
  await expect
    .poll(async () => Number((await sql<{ p: string }>('select price_paise::text as p from public.product_variants where id = $1', [v('BB1').id]))[0].p))
    .toBe(plusPercentRounded(v('BB1').pricePaise, 10));

  await adjustViaSql(v('BB1').id, -2, 'damaged'); // a stock change too: still no numbers in public output
  const after = await page.request.get(`/products/${beta.slug}`);
  expect(after.status()).toBe(200);
  const html = await after.text();
  expect(html).toContain(newPrice);
  expect(html).not.toMatch(STOCK_FIELD);

  const api = await page.request.get(`${API}/products/${beta.slug}`);
  expect(api.status()).toBe(200);
  const cache = api.headers()['cache-control'] ?? '';
  const maxAge = Number(/s-maxage=(\d+)/.exec(cache)?.[1] ?? 'NaN');
  expect(maxAge).toBeLessThanOrEqual(60);
  const json = await api.text();
  expect(json).not.toMatch(STOCK_KEY_JSON);
  expect(json).not.toContain('low_stock_threshold');
});
