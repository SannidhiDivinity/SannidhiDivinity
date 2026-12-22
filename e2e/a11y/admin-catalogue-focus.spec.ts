// 03a step 23 — A11Y-6 (focus after actions), A11Y-11 (confirm dialogs: focus in, background inert, title names
// the item, Escape = no change, focus returns to the trigger) and A11Y-16 (results announced through a polite live
// region; errors through role="alert"). Spec Part B §4–§7, §11, §12, §14; Part C §2 rows A11Y-6, A11Y-11, A11Y-16.
// @writes: every test seeds a scenario on the local stack and submits or confirms (ephemeral only). Rows stay under
// the scenario's inactive root category, so the storefront is unaffected.
// "No change" after Escape is proven by the row's updated_at and the audit/movement counts (Part C §2 A11Y-11).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectFocusNotOnBody, expectFocusTrapped, politeTexts } from '../helpers/admin-a11y';
import { auditCount, movementsOf, paths, seedScenario, sql, UUID } from '../helpers/admin-catalogue';
import { fixtureImage, uploadProductImage } from '../helpers/admin-images';

const c = messages.adminCatalogue;
const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

const updatedAt = async (table: 'products' | 'product_variants' | 'product_images' | 'categories', id: string) =>
  (await sql<{ t: string }>(`select updated_at::text as t from public.${table} where id = $1`, [id]))[0].t;

async function expectPolite(page: Page, text: string) {
  await expect.poll(async () => (await politeTexts(page)).some((t) => t.includes(text)), { message: `"${text}" in a polite live region` }).toBe(true);
}

/** A11Y-11 for one dialog: opened from `trigger`, titled `title`; Escape closes it, nothing changes, focus returns. */
async function checkDialog(page: Page, trigger: Locator, title: string, unchanged: () => Promise<unknown>) {
  const before = await unchanged();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  await expectFocusTrapped(page, dialog);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await unchanged(), `${title}: Escape changed nothing`).toEqual(before);
}

test.describe('A11Y-6 focus after actions', () => {
  test('A11Y-6 product created → variants page with focus on the h1 and the toast in a polite region', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await page.getByLabel(COPY.productName, { exact: true }).fill(`E2E3A ${s.runId} Focus Lamp`);
    const select = page.getByLabel(COPY.category, { exact: true });
    await select.selectOption((await select.locator('option', { hasText: s.child.name }).first().getAttribute('value')) ?? '');
    await page.getByRole('button', { name: COPY.createProduct }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/products/${UUID.source}/variants$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expectPolite(page, COPY.productCreated);
  });

  test('A11Y-6 an edit saved keeps focus on "Save changes"', W, async ({ page }) => {
    await page.goto(paths.product(s.products.upload.id));
    await page.getByLabel(COPY.description, { exact: true }).fill('Focus check.');
    const save = page.getByRole('button', { name: COPY.saveChanges });
    await save.click();
    await expectPolite(page, COPY.changesSaved);
    await expect(save).toBeFocused();
  });

  test('A11Y-6 a variant created → focus on "Activate variant {SKU}"', W, async ({ page }) => {
    const sku = `${s.skuPrefix}FOC`;
    await page.goto(paths.variantNew(s.products.upload.id));
    await page.getByLabel(COPY.sku, { exact: true }).fill(sku);
    await page.getByLabel(COPY.variantLabel, { exact: true }).fill('Focus');
    await page.getByLabel(COPY.price, { exact: true }).fill('100');
    await page.getByLabel(COPY.mrp, { exact: true }).fill('100');
    await page.getByRole('button', { name: COPY.createVariant }).click();
    await expect(page.getByRole('button', { name: COPY.activateVariant(sku), exact: true })).toBeFocused();
    await expectPolite(page, COPY.variantCreated(sku));
  });

  test('A11Y-6 a product activated, then deactivated → focus on "Shop status" each time', W, async ({ page }) => {
    const p = s.products.ready;
    await page.goto(paths.product(p.id));
    await page.getByRole('button', { name: c.activation.activate }).click();
    await page.getByRole('dialog').getByRole('button', { name: c.activation.confirmActivate, exact: true }).click();
    await expect(page.getByRole('heading', { name: c.activation.heading })).toBeFocused();
    await expectPolite(page, COPY.productActivated(p.name));
    await page.getByRole('button', { name: c.activation.deactivate }).click();
    await page.getByRole('dialog').getByRole('button', { name: c.activation.confirmDeactivate, exact: true }).click();
    await expect(page.getByRole('heading', { name: c.activation.heading })).toBeFocused();
    await expectFocusNotOnBody(page, 'after deactivate');
  });

  test('A11Y-6 an image hidden → focus on the next image heading', W, async ({ page }) => {
    await page.goto(paths.images(s.products.eightImages.id));
    const list = page.getByRole('list', { name: c.images.listLabel });
    const card = list.getByRole('listitem').filter({ has: page.getByRole('heading', { name: c.images.heading(2), exact: true }) });
    await card.getByRole('button', { name: c.images.hide }).click();
    await page.getByRole('dialog', { name: c.images.hideTitle(2) }).getByRole('button', { name: c.images.confirmHide, exact: true }).click();
    // the old image 3 is now image 2: focus moves to that next image's heading
    await expect(list.getByRole('heading', { name: c.images.heading(2), exact: true })).toBeFocused();
    await expect(page.getByRole('main')).toContainText(COPY.imagesCounter(7));
  });

  test('A11Y-6 / A11Y-16 stock received → focus on "Stock received"; the result is a status message', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await page.getByLabel(COPY.quantity, { exact: true }).fill('3');
    await page.getByLabel(COPY.note, { exact: true }).fill('E2E focus receipt');
    await page.getByRole('button', { name: COPY.review }).click();
    await page.getByRole('dialog', { name: COPY.receiveTitle(3, v.sku) }).getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeFocused();
    await expectPolite(page, COPY.receivedText(3, v.sku, 3));
  });
});

test.describe('A11Y-11 dialogs', () => {
  test('A11Y-11 activate product: focus in, trapped, title names it, Escape = no change, focus back on the trigger', W, async ({ page }) => {
    const p = s.products.ready;
    await page.goto(paths.product(p.id));
    await checkDialog(page, page.getByRole('button', { name: c.activation.activate }), c.activation.activateTitle(p.name), async () => [
      await updatedAt('products', p.id),
      await auditCount(p.id),
    ]);
  });

  test('A11Y-11 deactivate variant "Deactivate {SKU}?" and hide image "Hide image {n}?"', W, async ({ page }) => {
    const v = s.variants.one;
    await page.goto(paths.variants(s.products.singleVariant.id));
    await checkDialog(page, page.getByRole('button', { name: COPY.deactivateVariant(v.sku), exact: true }), COPY.deactivateVariantTitle(v.sku), async () => [
      await updatedAt('product_variants', v.id),
      await auditCount(v.id),
    ]);
    const img = s.images.active[0];
    await page.goto(paths.images(s.products.images.id));
    const card = page.getByRole('list', { name: c.images.listLabel }).getByRole('listitem').first();
    await checkDialog(page, card.getByRole('button', { name: c.images.hide }), c.images.hideTitle(1), async () => [await updatedAt('product_images', img.id)]);
  });

  test('A11Y-11 receive "Add {qty} to {SKU}?": Escape adds nothing and focus returns to Review', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await page.getByLabel(COPY.quantity, { exact: true }).fill('4');
    await page.getByLabel(COPY.note, { exact: true }).fill('E2E dialog check');
    await checkDialog(page, page.getByRole('button', { name: COPY.review }), COPY.receiveTitle(4, v.sku), async () => (await movementsOf(v.id)).length);
  });

  test('A11Y-11 deactivate category and leave-unsaved dialogs', W, async ({ page }) => {
    await page.goto(paths.category(s.child.id));
    await checkDialog(page, page.getByRole('button', { name: COPY.deactivateCategory }), c.category.deactivateTitle(s.child.name), async () => [
      await updatedAt('categories', s.child.id),
      await auditCount(s.child.id),
    ]);
    const p = s.products.upload;
    await page.goto(paths.product(p.id));
    await page.getByLabel(COPY.productName, { exact: true }).fill(`${p.name} dirty`);
    const link = page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: /^Variants/ });
    await checkDialog(page, link, c.unsaved.title, async () => [await updatedAt('products', p.id)]);
    await expect(page).toHaveURL(new RegExp(`${paths.product(p.id)}$`));
  });
});

test.describe('A11Y-16 live regions', () => {
  test('A11Y-16 a products-list filter change announces the new result summary politely', W, async ({ page }) => {
    await page.goto(paths.products);
    await page.getByRole('searchbox', { name: COPY.searchProducts }).fill(s.pagingQ);
    await page.getByRole('main').getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/[?&]q=/);
    await expectPolite(page, COPY.showing(1, 25, 26, 'products'));
  });

  test('A11Y-16 an image move and an upload are announced politely', W, async ({ page }) => {
    await page.goto(paths.images(s.products.eightImages.id));
    await page.getByRole('button', { name: c.images.up(3), exact: true }).click();
    await expectPolite(page, c.images.moved(3, 2));
    await page.goto(paths.images(s.products.upload.id));
    await uploadProductImage(page, fixtureImage('ok-1200x900.png'), 'E2E announced upload');
    await expectPolite(page, COPY.imageAdded);
  });

  test('A11Y-16 a failed upload is announced with role="alert" (FormAlert); file and alt text are kept', W, async ({ page }) => {
    await page.goto(paths.images(s.products.upload.id));
    await page.route('**/storage/v1/object/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort('failed')));
    await page.getByLabel(COPY.chooseImage, { exact: true }).setInputFiles(fixtureImage('ok-1200x900.png'));
    await page.getByLabel(COPY.altText, { exact: true }).fill('E2E failed upload');
    await page.getByRole('button', { name: COPY.uploadImage }).click();
    await expect(page.getByRole('alert').filter({ hasText: COPY.uploadFailed })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel(COPY.altText, { exact: true })).toHaveValue('E2E failed upload');
    await expectFocusNotOnBody(page, 'after a failed upload');
    expect(await sql('select 1 from public.product_images where product_id = $1', [s.products.upload.id])).toEqual([]);
  });
});
