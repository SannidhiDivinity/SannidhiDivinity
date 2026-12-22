// 03a steps 15 and 17 — products list paging (AC-5) and product create / edit / activation (AC-6, AC-7, AC-8,
// AC-36; D6; Part B §3, §4, §7). @writes: every test seeds a scenario on the local stack or submits a form
// (ephemeral only, spec Part C §1). Rows stay under the scenario's inactive root category, so nothing here changes
// the storefront (the storefront effects are catalogue-visibility.spec.ts, @local-only).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, SCENARIO, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { auditRows, paths, productListNames, seedScenario, sql, UUID } from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const c = messages.adminCatalogue;

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

async function productRow(id: string) {
  const [row] = await sql<{ name: string; slug: string; is_active: boolean; updated_by: string | null; category_id: string; description: string | null; specifications: unknown }>(
    'select name, slug, is_active, updated_by, category_id, description, specifications from public.products where id = $1',
    [id],
  );
  return row;
}

async function chooseCategory(page: Page, name: string) {
  const select = page.getByLabel(COPY.category, { exact: true });
  const value = await select.locator('option', { hasText: name }).first().getAttribute('value');
  await select.selectOption(value ?? '');
}

test.describe('AC-5 paging (step 15)', () => {
  test('AC-5 26 matching products → page 1 shows 25, page 2 shows 1, both A–Z', W, async ({ page }) => {
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.pagingQ)}`);
    const main = page.getByRole('main');
    await expect(main).toContainText(COPY.showing(1, 25, SCENARIO.pagingCount, 'products'));
    const names = () => productListNames(main);
    const page1 = await names();
    expect(page1).toEqual(s.products.paging.slice(0, 25).map((p) => p.name));
    const next = page.getByRole('navigation', { name: 'Pagination' }).locator('a[href*="page=2"]').first();
    await expect(next).toBeVisible();
    await page.goto((await next.getAttribute('href')) ?? '');
    await expect(page).toHaveURL(/[?&]page=2\b/);
    await expect(main).toContainText(COPY.showing(26, 26, SCENARIO.pagingCount, 'products'));
    expect(await names()).toEqual([s.products.paging[25].name]);
  });

  test('AC-5 a page beyond the last renders the last page (Part B §1)', W, async ({ page }) => {
    const res = await page.goto(`${paths.products}?q=${encodeURIComponent(s.pagingQ)}&page=9`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('main')).toContainText(COPY.showing(26, 26, SCENARIO.pagingCount, 'products'));
  });

  test('AC-5 the run query lists every scenario product; a top-level filter includes its sub-category', W, async ({ page }) => {
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.q)}&category=${s.root.id}`);
    await expect(page.getByRole('main')).toContainText(COPY.showing(1, 25, SCENARIO.productCount, 'products'));
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.q)}&category=${s.child.id}`);
    await expect(page.getByRole('main')).toContainText(COPY.showing(1, 25, SCENARIO.productCount - 1, 'products'));
  });

  test('AC-5 a product with no variants shows "No variants" and leaves the list under a stock filter', W, async ({ page }) => {
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.products.noVariant.name)}`);
    await expect(page.getByRole('main')).toContainText('No variants');
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.products.noVariant.name)}&stock=out_of_stock`);
    await expect(page.getByRole('main').getByRole('link', { name: s.products.noVariant.name })).toHaveCount(0);
  });

  test('AC-5 stock status = best active variant (low beats out; the inactive in-stock variant does not count)', W, async ({ page }) => {
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.products.threeVariant.name)}&stock=low_stock`);
    await expect(page.getByRole('main').getByRole('link', { name: s.products.threeVariant.name, exact: true })).toBeVisible();
    await page.goto(`${paths.products}?q=${encodeURIComponent(s.products.threeVariant.name)}&stock=in_stock`);
    await expect(page.getByRole('main').getByRole('link', { name: s.products.threeVariant.name, exact: true })).toHaveCount(0);
  });
});

test.describe('AC-6 create (step 17)', () => {
  test('AC-6 a valid product is created inactive, then the variants page opens with the toast', W, async ({ page }) => {
    await page.goto(paths.productNew);
    const name = `E2E3A ${s.runId} Created Lamp`;
    await page.getByLabel(COPY.productName, { exact: true }).fill(name);
    await page.getByLabel(COPY.tamilName, { exact: true }).fill('புதிய விளக்கு');
    await expect(page.getByLabel(COPY.slug, { exact: true })).toHaveValue(`e2e3a-${s.runId}-created-lamp`);
    await chooseCategory(page, s.child.name);
    await page.getByLabel(COPY.description, { exact: true }).fill('Invented e2e lamp.');
    await page.getByRole('button', { name: c.specList.add }).click();
    await page.getByRole('group', { name: c.specList.legend(1) }).getByLabel(c.specList.label).fill('Material');
    await page.getByRole('group', { name: c.specList.legend(1) }).getByLabel(c.specList.value).fill('Brass');
    await page.getByRole('button', { name: COPY.createProduct }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/products/(${UUID.source})/variants$`));
    await expect(page.getByText(COPY.productCreated)).toBeVisible();
    const id = new URL(page.url()).pathname.split('/')[4];
    const row = await productRow(id);
    expect(row).toMatchObject({ name, slug: `e2e3a-${s.runId}-created-lamp`, is_active: false, updated_by: s.saId, category_id: s.child.id });
    expect(row.specifications).toEqual([{ label: 'Material', value: 'Brass' }]);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('AC-6 a duplicate slug → SLUG_TAKEN on the slug field, nothing written', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await page.getByLabel(COPY.productName, { exact: true }).fill(`E2E3A ${s.runId} Duplicate`);
    await page.getByLabel(COPY.slug, { exact: true }).fill(s.products.upload.slug);
    await chooseCategory(page, s.child.name);
    const before = await sql<{ n: string }>('select count(*)::text as n from public.products where name like $1', [`E2E3A ${s.runId} Duplicate%`]);
    await page.getByRole('button', { name: COPY.createProduct }).click();
    const slug = page.getByLabel(COPY.slug, { exact: true });
    await expect(slug).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(COPY.slugTakenProduct)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${paths.productNew}$`));
    const after = await sql<{ n: string }>('select count(*)::text as n from public.products where name like $1', [`E2E3A ${s.runId} Duplicate%`]);
    expect(after).toEqual(before);
  });

  test('AC-6 choosing an inactive category warns that the product stays hidden', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await chooseCategory(page, s.root.name);
    await expect(page.getByText(COPY.inactiveCategoryWarning)).toBeVisible();
  });
});

test.describe('AC-7 edit (step 17)', () => {
  test('AC-7 editing the name saves, toasts "Changes saved." and keeps focus on Save changes', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.product(p.id));
    await page.getByLabel(COPY.productName, { exact: true }).fill(`${p.name} Renamed`);
    const save = page.getByRole('button', { name: COPY.saveChanges });
    await save.click();
    await expect(page.getByText(COPY.changesSaved)).toBeVisible();
    await expect(save).toBeFocused();
    expect((await productRow(p.id)).name).toBe(`${p.name} Renamed`);
    // a second save from the same page works: the page refreshed its expectedUpdatedAt token (Part B §4)
    await page.getByLabel(COPY.description, { exact: true }).fill('Second edit.');
    await save.click();
    // any alert except Next's always-present route announcer (#__next-route-announcer__, role="alert") fails the save
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
    await expect.poll(async () => (await productRow(p.id)).description).toBe('Second edit.');
  });

  test('AC-7 an active product shows the broken-links warning on its slug; an inactive one does not', W, async ({ page }) => {
    await page.goto(paths.product(s.products.singleVariant.id));
    await expect(page.getByText(COPY.slugLiveWarning)).toBeVisible();
    await page.goto(paths.product(s.products.upload.id));
    await expect(page.getByText(COPY.slugLiveWarning)).toHaveCount(0);
  });

  test('AC-7 no slug redirects: after a slug change the old /products/<slug> is 404', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.product(p.id));
    await page.getByLabel(COPY.slug, { exact: true }).fill(`${p.slug}-new`);
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.changesSaved)).toBeVisible();
    expect((await productRow(p.id)).slug).toBe(`${p.slug}-new`);
    const old = await page.request.get(`/products/${p.slug}`, { maxRedirects: 0 });
    expect(old.status()).toBe(404);
  });
});

test.describe('AC-8 / AC-36 activation (step 17, D6)', () => {
  test('AC-8 no active variant: inline alert, focus to "Go to variants", nothing changes', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.product(p.id));
    const before = await auditRows(p.id);
    await page.getByRole('button', { name: c.activation.activate }).click();
    await expect(page.getByRole('alert').filter({ hasText: c.activation.blocker })).toBeVisible();
    await expect(page.getByRole('link', { name: c.activation.goToVariants })).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await productRow(p.id)).is_active).toBe(false);
    expect(await auditRows(p.id)).toEqual(before);
  });

  test('AC-36 warnings only (no image, hidden category, no stock): the dialog lists them and activation succeeds', W, async ({ page }) => {
    const p = s.products.ready;
    await page.goto(paths.product(p.id));
    const panel = page.getByRole('main');
    await expect(panel).toContainText(c.activation.imageNotMet);
    await expect(panel).toContainText(c.activation.parentNotMet(s.root.name));
    await expect(panel).toContainText(c.activation.stockNotMet);
    await page.getByRole('button', { name: c.activation.activate }).click();
    const dialog = page.getByRole('dialog', { name: c.activation.activateTitle(p.name) });
    await expect(dialog).toContainText(c.activation.activateBody);
    await expect(dialog).toContainText(c.activation.warnNoImage);
    await expect(dialog).toContainText(c.activation.warnCategory);
    await expect(dialog).toContainText(c.activation.warnNoStock);
    await dialog.getByRole('button', { name: c.activation.confirmActivate, exact: true }).click();
    await expect(page.getByText(COPY.productActivated(p.name))).toBeVisible();
    await expect(page.getByRole('heading', { name: c.activation.heading })).toBeFocused();
    expect((await productRow(p.id)).is_active).toBe(true);
    const entries = (await auditRows(p.id)).filter((r) => r.action === 'product.activated');
    expect(entries).toHaveLength(1);
    expect(entries[0].actor_id).toBe(s.saId);
    // still hidden: its parent category is inactive (Part B §7 VisibilityLine)
    await expect(page.getByRole('main')).toContainText(c.visibility.category_inactive);
  });

  test('AC-9 deactivating is always allowed after the confirm step and writes one product.deactivated', W, async ({ page }) => {
    const p = s.products.singleVariant;
    await page.goto(paths.product(p.id));
    await page.getByRole('button', { name: c.activation.deactivate }).click();
    const dialog = page.getByRole('dialog', { name: c.activation.deactivateTitle(p.name) });
    await expect(dialog).toContainText(c.activation.deactivateBody);
    await dialog.getByRole('button', { name: c.activation.confirmDeactivate, exact: true }).click();
    await expect(page.getByText(COPY.productDeactivated(p.name))).toBeVisible();
    expect((await productRow(p.id)).is_active).toBe(false);
    expect((await auditRows(p.id)).filter((r) => r.action === 'product.deactivated')).toHaveLength(1);
  });

  test('A11Y-11 Escape cancels the activation dialog with no change', W, async ({ page }) => {
    const p = s.products.singleVariant;
    await page.goto(paths.product(p.id));
    await page.getByRole('button', { name: c.activation.deactivate }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await productRow(p.id)).is_active).toBe(true);
    await expect(page.getByRole('button', { name: c.activation.deactivate })).toBeFocused();
  });
});
