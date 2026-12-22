// 03a step 23 — A11Y-3 (keyboard-only journey at 360 px, intent metric 5: from nothing to a live product) and
// A11Y-8 (image reorder without drag). Spec Part B §5–§7, §11, §12, §14; Part C §2 rows A11Y-3, A11Y-8 [D4][D6].
// A11Y-3 is `@writes @local-only`: it activates a new top-level category and a product in it, which changes the
// storefront counts the 02 specs assert, so it runs alone in the `exclusive` project (after the parallel projects)
// and deactivates its category in `finally`. It uploads to local Storage (e2e/helpers/admin-images.ts refuses any
// non-local Supabase URL). A11Y-8 is `@writes` (seeded scenario under an inactive root category).
// Keyboard only: every interaction is Tab / Shift+Tab / Enter / Space / arrow keys / typing. The address bar
// (page.goto) is used only to open a section's start page; no pointer event (click, tap, hover) is ever sent.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { runId } from '../../tests/fixtures/pg-local';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectFocusNotOnBody, politeTexts } from '../helpers/admin-a11y';
import { deactivateCategory, paths, seedScenario, sql, UUID } from '../helpers/admin-catalogue';
import { fixtureImage } from '../helpers/admin-images';
import { tabTo } from '../helpers/catalogue';

const c = messages.adminCatalogue;
const inv = messages.adminInventory;

test.use({ storageState: storageStatePath('store_admin'), viewport: { width: 360, height: 740 }, hasTouch: true });

/** Tab to `target` and activate it with Enter. */
async function activate(page: Page, target: Locator) {
  await tabTo(page, target.first(), 200);
  await page.keyboard.press('Enter');
}

/** Tab to a text field and type into it (replacing what is there). */
async function typeInto(page: Page, field: Locator, text: string) {
  await tabTo(page, field, 200);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
}

/** In a dialog that has focus, Tab to its confirm button and press Enter. */
async function confirmDialog(page: Page, title: string | RegExp, button: string) {
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  await activate(page, dialog.getByRole('button', { name: button, exact: true }));
}

test('A11Y-3 keyboard-only at 360 px: category → product → 2 variants → image → receive 10 → product live', { tag: ['@writes', '@local-only'] }, async ({ page }) => {
  test.setTimeout(180_000);
  const run = runId();
  const RUN = run.toUpperCase();
  const categoryName = `E2E3A ${run} Journey`;
  const productName = `E2E3A ${run} Journey Lamp`;
  const skus = [`E2E3A-${RUN}-J1`, `E2E3A-${RUN}-J2`];
  let categoryId: string | undefined;
  try {
    // 1. Create a category and activate it.
    await page.goto(paths.categoryNew);
    await typeInto(page, page.getByLabel(COPY.categoryName, { exact: true }), categoryName);
    await activate(page, page.getByRole('button', { name: COPY.createCategory }));
    await expect.poll(async () => (await sql<{ id: string }>('select id from public.categories where name = $1', [categoryName]))[0]?.id).toMatch(UUID);
    categoryId = (await sql<{ id: string }>('select id from public.categories where name = $1', [categoryName]))[0].id;
    if (!page.url().endsWith(paths.category(categoryId))) await page.goto(paths.category(categoryId));
    await activate(page, page.getByRole('button', { name: COPY.activateCategory }));
    await confirmDialog(page, c.category.activateTitle(categoryName), c.category.confirmActivate);
    await expect.poll(async () => (await sql<{ a: boolean }>('select is_active as a from public.categories where id = $1', [categoryId]))[0].a).toBe(true);
    await expectFocusNotOnBody(page, 'after activating the category');

    // 2. Create a product in it (the Category select is driven with the arrow keys).
    await page.goto(paths.productNew);
    await typeInto(page, page.getByLabel(COPY.productName, { exact: true }), productName);
    const select = page.getByLabel(COPY.category, { exact: true });
    await tabTo(page, select, 200);
    for (let i = 0; i < 500 && (await select.inputValue()) !== categoryId; i++) await page.keyboard.press('ArrowDown');
    await expect(select).toHaveValue(categoryId);
    await activate(page, page.getByRole('button', { name: COPY.createProduct }));
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/products/(${UUID.source})/variants$`));
    const productId = new URL(page.url()).pathname.split('/')[4];

    // 3. Add two variants with price and MRP; activate each from the focused "Activate variant {SKU}" button.
    for (const [i, sku] of skus.entries()) {
      await activate(page, page.getByRole('main').getByRole('link', { name: COPY.addVariant }));
      await expect(page).toHaveURL(new RegExp(`${paths.variantNew(productId)}$`));
      await typeInto(page, page.getByLabel(COPY.sku, { exact: true }), sku);
      await typeInto(page, page.getByLabel(COPY.variantLabel, { exact: true }), i === 0 ? '12 inch' : '6 inch');
      await typeInto(page, page.getByLabel(COPY.price, { exact: true }), i === 0 ? '1,799.50' : '499');
      await typeInto(page, page.getByLabel(COPY.mrp, { exact: true }), i === 0 ? '2,199' : '499');
      await activate(page, page.getByRole('button', { name: COPY.createVariant }));
      const toggle = page.getByRole('button', { name: COPY.activateVariant(sku), exact: true });
      await expect(toggle).toBeFocused();
      await page.keyboard.press('Enter');
      await confirmDialog(page, COPY.activateVariantTitle(sku), c.variant.activate);
      await expect(page.getByRole('button', { name: COPY.deactivateVariant(sku), exact: true })).toBeVisible();
    }
    expect(
      await sql<{ sku: string; price: string; mrp: string; a: boolean }>(
        'select sku, price_paise::text as price, mrp_paise::text as mrp, is_active as a from public.product_variants where product_id = $1 order by sku',
        [productId],
      ),
    ).toEqual([
      { sku: skus[0], price: '179950', mrp: '219900', a: true },
      { sku: skus[1], price: '49900', mrp: '49900', a: true },
    ]);

    // 4. Upload one image with alt text: the native file input is reached by Tab and opened with Space.
    await activate(page, page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: /^Images/ }));
    await expect(page).toHaveURL(new RegExp(`${paths.images(productId)}$`));
    const fileInput = page.getByLabel(COPY.chooseImage, { exact: true });
    await tabTo(page, fileInput, 200);
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Space');
    await (await chooser).setFiles(fixtureImage('ok-1200x900.png'));
    await typeInto(page, page.getByLabel(COPY.altText, { exact: true }), 'Brass journey lamp, front view');
    await activate(page, page.getByRole('button', { name: COPY.uploadImage }));
    await expect(page.getByText(COPY.imageAdded, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expectFocusNotOnBody(page, 'after the upload');

    // 5. Receive 10 units for the first variant.
    await activate(page, page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: /^Variants/ }));
    await activate(page, page.getByRole('main').getByRole('link', { name: COPY.receiveFor(skus[0]), exact: true }));
    await expect(page).toHaveURL(/\/admin\/inventory\/variants\/[0-9a-f-]{36}\/receive/);
    await typeInto(page, page.getByLabel(COPY.quantity, { exact: true }), '10');
    await typeInto(page, page.getByLabel(COPY.note, { exact: true }), 'E2E journey delivery');
    await activate(page, page.getByRole('button', { name: COPY.review }));
    await confirmDialog(page, COPY.receiveTitle(10, skus[0]), inv.addToStock);
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeFocused();

    // 6. Activate the product: it shows "Active" and "Live on the shop".
    await page.goto(paths.product(productId));
    await activate(page, page.getByRole('button', { name: c.activation.activate }));
    await confirmDialog(page, c.activation.activateTitle(productName), c.activation.confirmActivate);
    await expect(page.getByRole('heading', { name: c.activation.heading })).toBeFocused();
    const main = page.getByRole('main');
    await expect(main).toContainText(c.status.active);
    await expect(main).toContainText(c.visibility.live);
    const [row] = await sql<{ a: boolean; visible: boolean }>('select is_active as a, public.product_visible(id) as visible from public.products where id = $1', [productId]);
    expect(row).toEqual({ a: true, visible: true });
  } finally {
    if (categoryId) await deactivateCategory(categoryId);
  }
});

test.describe('A11Y-8 reorder without drag @writes', () => {
  let s: AdminScenario;
  test.beforeEach(async () => {
    s = await seedScenario();
  });

  const activeOrder = async (productId: string) =>
    (await sql<{ id: string }>('select id from public.product_images where product_id = $1 and is_active order by sort_order, id', [productId])).map((r) => r.id);

  test('A11Y-8 "Move image 3 up" by keyboard saves, is announced, and keeps focus on that image\'s button', { tag: ['@writes'] }, async ({ page }) => {
    const p = s.products.eightImages;
    const before = await activeOrder(p.id);
    await page.goto(paths.images(p.id));
    const list = page.getByRole('list', { name: c.images.listLabel });
    await expect(list.locator('[draggable="true"]'), 'no drag handles (WCAG 2.5.7)').toHaveCount(0);
    await tabTo(page, page.getByRole('button', { name: c.images.up(3), exact: true }), 200);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await politeTexts(page)).some((t) => t.includes(c.images.moved(3, 2)))).toBe(true);
    await expect(page.getByRole('button', { name: c.images.up(2), exact: true })).toBeFocused();
    expect(await activeOrder(p.id)).toEqual([before[0], before[2], before[1], ...before.slice(3)]);
  });

  test('A11Y-8 "Make image 2 the main image" moves it to position 1 with "Main image"; no Move up on the first, no Move down on the last', { tag: ['@writes'] }, async ({ page }) => {
    const p = s.products.eightImages;
    const before = await activeOrder(p.id);
    await page.goto(paths.images(p.id));
    const list = page.getByRole('list', { name: c.images.listLabel });
    await tabTo(page, page.getByRole('button', { name: c.images.makeMain(2), exact: true }), 200);
    await page.keyboard.press('Enter');
    await expect.poll(() => activeOrder(p.id)).toEqual([before[1], before[0], ...before.slice(2)]);
    const first = list.getByRole('listitem').first();
    await expect(first).toContainText(c.images.main);
    await expect(first.getByRole('img', { name: s.images.eight[1].altText })).toBeVisible();
    await expect(page.getByRole('button', { name: c.images.up(1), exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: c.images.makeMain(1), exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: c.images.down(8), exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: c.images.down(1), exact: true })).toBeVisible();
    await expectFocusNotOnBody(page, 'after Make main image');
  });
});
