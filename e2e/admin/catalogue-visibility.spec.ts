// 03a step 17 — storefront effect of admin activation (AC-4, AC-8, AC-9, AC-13, AC-37(a), AC-28 incl. 02 AC-13:
// no stock numbers in public HTML/JSON after admin edits). These tests make scenario rows visible on /shop, which
// would change the counts the parallel 02 storefront specs assert, so they are `@writes @local-only`: they run
// alone in the Playwright project `exclusive` (after mobile-360 and desktop) and deactivate their own root
// category in `finally`. HTML is checked on the next request (02 FR-2); the API only through its JSON shape here
// (the 60 s cache header stays asserted by the 02 e2e/api/catalogue.spec.ts).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { deactivateCategory, paths, seedScenario, sql } from '../helpers/admin-catalogue';
import { API, STOCK_FIELD, STOCK_KEY_JSON } from '../helpers/catalogue';

const WL = { tag: ['@writes', '@local-only'] };
const c = messages.adminCatalogue;

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});
test.afterEach(async () => {
  if (s) await deactivateCategory(s.root.id);
});

const status = async (request: import('@playwright/test').APIRequestContext, url: string) => (await request.get(url, { maxRedirects: 0 })).status();

test('AC-4 / AC-8 activating the root category through the UI puts its live products on the storefront; no stock numbers leak', WL, async ({ page }) => {
  const three = s.products.threeVariant;
  expect(await status(page.request, `/products/${three.slug}`)).toBe(404);

  await page.goto(paths.category(s.root.id));
  await page.getByRole('button', { name: COPY.activateCategory }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Activate$/ }).click();
  await expect.poll(async () => (await sql<{ a: boolean }>('select is_active as a from public.categories where id = $1', [s.root.id]))[0].a).toBe(true);

  const product = await page.request.get(`/products/${three.slug}`);
  expect(product.status()).toBe(200);
  const html = await product.text();
  expect(html).toContain(three.name);
  expect(html).not.toMatch(STOCK_FIELD);
  const shop = await page.request.get(`/shop/${s.child.slug}`);
  expect(shop.status()).toBe(200);
  expect(await shop.text()).toContain(three.name);
  // inactive products of the same category stay hidden
  expect(await shop.text()).not.toContain(s.products.upload.name);

  const api = await page.request.get(`${API}/products/${three.slug}`);
  expect(api.status()).toBe(200);
  const json = await api.text();
  expect(json).not.toMatch(STOCK_KEY_JSON);
  expect(json).not.toContain('low_stock_threshold');
});

test('AC-9 deactivating a live product: /products/<slug> is 404 on the next request', WL, async ({ page }) => {
  await sql('update public.categories set is_active = true where id = $1', [s.root.id]);
  const p = s.products.threeVariant;
  expect(await status(page.request, `/products/${p.slug}`)).toBe(200);
  await page.goto(paths.product(p.id));
  await page.getByRole('button', { name: c.activation.deactivate }).click();
  await page.getByRole('dialog').getByRole('button', { name: c.activation.confirmDeactivate, exact: true }).click();
  await expect(page.getByText(COPY.productDeactivated(p.name))).toBeVisible();
  expect(await status(page.request, `/products/${p.slug}`)).toBe(404);
});

test('AC-13 / AC-37(b) deactivating the last active variant warns, keeps the product active and hides it from the shop', WL, async ({ page }) => {
  await sql('update public.categories set is_active = true where id = $1', [s.root.id]);
  const v = s.variants.one;
  const p = s.products.singleVariant;
  expect(await status(page.request, `/products/${p.slug}`)).toBe(200);
  await page.goto(paths.variants(p.id));
  await page.getByRole('button', { name: COPY.deactivateVariant(v.sku) }).click();
  const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(v.sku) });
  await expect(dialog).toContainText(COPY.lastVariantWarning);
  await dialog.getByRole('button', { name: /^Deactivate$/ }).click();
  await expect.poll(async () => (await sql<{ a: boolean }>('select is_active as a from public.product_variants where id = $1', [v.id]))[0].a).toBe(false);
  expect((await sql<{ a: boolean }>('select is_active as a from public.products where id = $1', [p.id]))[0].a).toBe(true);
  expect(await status(page.request, `/products/${p.slug}`)).toBe(404);
});

test('AC-4 / AC-37(a) deactivating a category with live products: the dialog counts them, confirm hides them', WL, async ({ page }) => {
  await sql('update public.categories set is_active = true where id = $1', [s.root.id]);
  // live in child: threeVariant, singleVariant, images (active, ≥ 1 active variant, path active)
  await page.goto(paths.category(s.child.id));
  await page.getByRole('button', { name: COPY.deactivateCategory }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(COPY.liveProductsHidden(3));
  await dialog.getByRole('button', { name: /^Deactivate$/ }).click();
  await expect.poll(async () => (await sql<{ a: boolean }>('select is_active as a from public.categories where id = $1', [s.child.id]))[0].a).toBe(false);
  expect(await status(page.request, `/products/${s.products.threeVariant.slug}`)).toBe(404);
  // the root (top level) counts its sub-categories' live products: none left now
  await page.goto(paths.category(s.root.id));
  await page.getByRole('button', { name: COPY.deactivateCategory }).click();
  await expect(page.getByRole('dialog')).not.toContainText(/live products? in this category/);
});

test('AC-8 activating a ready product in a visible category makes it appear on the shop', WL, async ({ page }) => {
  await sql('update public.categories set is_active = true where id = $1', [s.root.id]);
  const p = s.products.ready;
  expect(await status(page.request, `/products/${p.slug}`)).toBe(404);
  await page.goto(paths.product(p.id));
  await page.getByRole('button', { name: c.activation.activate }).click();
  await page.getByRole('dialog').getByRole('button', { name: c.activation.confirmActivate, exact: true }).click();
  await expect(page.getByText(COPY.productActivated(p.name))).toBeVisible();
  await expect(page.getByRole('main')).toContainText(c.visibility.live);
  expect(await status(page.request, `/products/${p.slug}`)).toBe(200);
});
