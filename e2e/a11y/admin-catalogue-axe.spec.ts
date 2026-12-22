// 03a step 23 — A11Y-1 (axe clean) / AC-33 / C10 / A11Y-10 contrast for every 03a screen and state, at 360 and
// 1280 px (the mobile-360 and desktop projects). Threshold: 0 violations of ANY impact (C10). Each result is
// attached as JSON. Spec Part B §14, Part C §2 A11Y-1 row.
// Split (Part C §1):
//   * read-only states (lists, no-match, page 2, categories, category, product details/variants/images/history,
//     variant edit form untouched, inventory, receive form untouched; the IO views): GET-only visits as the fixed
//     fixture SA / IO users on the 02 fixture catalogue → hosted-safe, untagged.
//   * write states (new forms, validation errors shown, conflict alert, upload error, every confirm dialog open,
//     success box, empty states, 8-image note, history with entries, Recent changes): seeded scenario on the local
//     stack → @writes (ephemeral only). Dialogs are cancelled after the scan; nothing is confirmed except where the
//     state needs it (receive success, conflict).
// Builder contract: fix every reported violation (colour contrast with ui-reference tokens only, names, ARIA).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectAxeClean, fixtureIds, readOnlyScreens, type FixtureIds } from '../helpers/admin-a11y';
import { contextAs, paths, seedScenario } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage } from '../helpers/admin-images';

const c = messages.adminCatalogue;
const W = { tag: ['@writes'] };

const ids: Partial<Record<'store_admin' | 'inventory_operator', FixtureIds>> = {};
async function idsFor(page: Page, role: 'store_admin' | 'inventory_operator'): Promise<FixtureIds> {
  ids[role] ??= await fixtureIds(page);
  return ids[role]!;
}

for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`read-only screens as ${role} (hosted-safe)`, () => {
    test.use({ storageState: storageStatePath(role) });
    const ids0 = { kuthu: '', kuthuVariant: '', brassLamps: '' };
    for (const screen of readOnlyScreens(ids0, role)) {
      test(`A11Y-1 / AC-33 ${role} ${screen.id}: 0 axe violations`, async ({ page }) => {
        const resolved = readOnlyScreens(await idsFor(page, role), role).find((s) => s.id === screen.id)!;
        const res = await page.goto(resolved.path);
        expect(res?.status(), resolved.path).toBe(200);
        await expectAxeClean(page, `${role}-${screen.id}`);
      });
    }
  });
}

test.describe('write states as store_admin @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  let s: AdminScenario;
  test.beforeEach(async () => {
    s = await seedScenario();
  });

  test('A11Y-1 new forms untouched: Add product, Add category, Add variant', W, async ({ page }) => {
    for (const [id, path] of [
      ['product-new', paths.productNew],
      ['category-new', paths.categoryNew],
      ['variant-new', paths.variantNew(s.products.upload.id)],
    ] as const) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await expectAxeClean(page, id);
    }
  });

  test('A11Y-1 empty states: product with no variants, product with no images, empty history', W, async ({ page }) => {
    await page.goto(paths.variants(s.products.noVariant.id));
    await expect(page.getByRole('heading', { name: c.variant.emptyTitle })).toBeVisible();
    await expectAxeClean(page, 'variants-empty');
    await page.goto(paths.images(s.products.upload.id));
    await expect(page.getByRole('heading', { name: c.imageManager.emptyTitle })).toBeVisible();
    await expectAxeClean(page, 'images-empty');
    await page.goto(paths.history(s.products.noVariant.id));
    await expect(page.getByText(c.history.empty)).toBeVisible();
    await expectAxeClean(page, 'history-empty');
  });

  test('A11Y-1 seeded detail states: 3-variant table/cards, hidden images, 8-image note, history list, Recent changes', W, async ({ page }) => {
    await page.goto(paths.variants(s.products.threeVariant.id));
    await expectAxeClean(page, 'variants-three');
    await page.goto(paths.images(s.products.images.id));
    await expectAxeClean(page, 'images-with-hidden');
    await page.goto(paths.images(s.products.eightImages.id));
    await expect(page.getByText(COPY.limitNote)).toBeVisible();
    await expectAxeClean(page, 'images-eight');
    await page.goto(paths.history(s.products.history.id));
    await expectAxeClean(page, 'history-entries');
    await page.goto(paths.category(s.child.id));
    await expect(page.getByRole('heading', { name: COPY.recentChanges })).toBeVisible();
    await expectAxeClean(page, 'category-recent-changes');
    await page.goto(paths.product(s.products.ready.id));
    await expectAxeClean(page, 'product-warnings-checklist');
  });

  test('A11Y-1 validation errors shown: product form (summary + 2 fields) and variant form (price above MRP)', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await page.getByRole('button', { name: COPY.createProduct }).click();
    await expect(page.getByRole('alert').filter({ hasText: c.errorSummary.title(2) })).toBeVisible();
    await expectAxeClean(page, 'product-new-errors');

    await page.goto(paths.variantNew(s.products.upload.id));
    await page.getByLabel(COPY.sku, { exact: true }).fill(`${s.skuPrefix}AXE`);
    await page.getByLabel(COPY.variantLabel, { exact: true }).fill('Axe');
    await page.getByLabel(COPY.price, { exact: true }).fill('500');
    await page.getByLabel(COPY.mrp, { exact: true }).fill('400');
    await page.getByRole('button', { name: COPY.createVariant }).click();
    await expect(page.getByText(COPY.priceAboveMrp)).toBeVisible();
    await expectAxeClean(page, 'variant-new-errors');
  });

  test('A11Y-1 conflict alert on the variant form (two SA sessions)', W, async ({ page, browser }) => {
    const v = s.variants.out;
    const p = s.products.threeVariant;
    const other = await contextAs(browser, 'store_admin');
    try {
      const a = await other.newPage();
      await page.goto(paths.variant(p.id, v.id));
      await a.goto(paths.variant(p.id, v.id));
      await a.getByLabel(COPY.price, { exact: true }).fill('95');
      await a.getByRole('button', { name: COPY.saveChanges }).click();
      await expect(a).toHaveURL(new RegExp(`${paths.variants(p.id)}$`));
      await page.getByLabel(COPY.price, { exact: true }).fill('96');
      await page.getByRole('button', { name: COPY.saveChanges }).click();
      await expect(page.getByRole('heading', { name: c.conflict.heading('variant') })).toBeVisible();
      await expectAxeClean(page, 'variant-conflict');
    } finally {
      await other.close();
    }
  });

  test('A11Y-1 upload error on the file input (.gif) and the uploader with a chosen valid file', W, async ({ page }) => {
    await page.goto(paths.images(s.products.upload.id));
    await chooseImage(page, fixtureImage('anim.gif'));
    await expect(page.getByText(COPY.wrongType)).toBeVisible();
    await expectAxeClean(page, 'upload-error');
    await chooseImage(page, fixtureImage('ok-1200x900.png'), 'E2E axe preview');
    await expect(page.getByText(/Preview of ok-1200x900\.png/)).toBeVisible();
    await expectAxeClean(page, 'upload-preview');
  });

  test('A11Y-1 confirm dialogs open: activate product, deactivate last variant, hide image, deactivate category, leave unsaved', W, async ({ page }) => {
    const dialogScan = async (id: string, open: () => Promise<void>) => {
      await open();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectAxeClean(page, id);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    await page.goto(paths.product(s.products.ready.id));
    await dialogScan('dialog-activate-product', () => page.getByRole('button', { name: c.activation.activate }).click());

    await page.goto(paths.variants(s.products.singleVariant.id));
    await dialogScan('dialog-deactivate-last-variant', () => page.getByRole('button', { name: COPY.deactivateVariant(s.variants.one.sku) }).click());

    await page.goto(paths.images(s.products.images.id));
    await dialogScan('dialog-hide-image', () => page.getByRole('button', { name: c.images.hide }).first().click());

    await page.goto(paths.category(s.child.id));
    await dialogScan('dialog-deactivate-category', () => page.getByRole('button', { name: COPY.deactivateCategory }).click());

    await page.goto(paths.product(s.products.upload.id));
    await page.getByLabel(COPY.productName, { exact: true }).fill(`${s.products.upload.name} edited`);
    await dialogScan('dialog-unsaved', () =>
      page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: /^Variants/ }).click(),
    );
  });

  test('A11Y-1 receive: confirm dialog (large quantity) and the success box', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await page.getByLabel(COPY.quantity, { exact: true }).fill('1500');
    await page.getByLabel(COPY.note, { exact: true }).fill('E2E axe receipt');
    await page.getByRole('button', { name: COPY.review }).click();
    const dialog = page.getByRole('dialog', { name: COPY.receiveTitle(1500, v.sku) });
    await expect(dialog).toContainText(COPY.largeQuantity);
    await expectAxeClean(page, 'receive-dialog');
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeVisible();
    await expectAxeClean(page, 'receive-success');
  });
});
