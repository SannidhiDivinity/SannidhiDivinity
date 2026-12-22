// 03a step 23 — form accessibility on the 03a screens: A11Y-4 (labels, required/optional, fieldset legends, target
// names), A11Y-5 (ErrorSummary and inline errors), A11Y-7 (native file input), A11Y-14 (Tamil inputs and long
// Tamil values), A11Y-18 (money inputs incl. "1,799.50" without JavaScript, C14) and A11Y-19 (unsaved changes).
// Spec Part B §0, §4–§6, §11, §12, §14; Part C §2 rows A11Y-4, 5, 7, 14, 18, 19 and §5 "No-JS money".
// @writes: every test seeds a scenario on the local stack and opens or submits a form (ephemeral only, Part C §1).
// Rows stay under the scenario's inactive root category, so the storefront is unaffected.
// Builder contracts:
//   * every field below resolves by getByLabel(exact); required fields carry required or aria-required="true";
//     optional ones say "(optional)" in the visible label and are neither;
//   * forms validate on the server (or in the browser without the native bubble): a failed submit shows the Part B
//     inline errors with aria-invalid="true" and aria-describedby pointing at text plus an icon; 2+ errors add the
//     ErrorSummary (role="alert", "Fix {n} problems to save", one link per field); focus goes to the first invalid
//     field; activating a summary link focuses its field;
//   * the variant form works as a plain HTML form post when JavaScript is off (server strips the comma, C14).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectNoHorizontalScroll } from '../helpers/catalogue';
import { isNarrow } from '../helpers/admin-a11y';
import { paths, seedScenario, sql } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage, storageNames } from '../helpers/admin-images';

const c = messages.adminCatalogue;
const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

async function expectRequired(field: Locator, label: string) {
  const required = await field.evaluate((e) => (e as HTMLInputElement).required || e.getAttribute('aria-required') === 'true');
  expect(required, `${label} is marked required`).toBe(true);
}
async function expectOptional(field: Locator, label: string) {
  expect(label, `${label}: the visible label says (optional)`).toMatch(/\(optional\)/);
  const required = await field.evaluate((e) => (e as HTMLInputElement).required || e.getAttribute('aria-required') === 'true');
  expect(required, `${label} is not required`).toBe(false);
}
/** A11Y-5: field is aria-invalid and described by an element holding `text` and an icon. */
async function expectFieldError(page: Page, field: Locator, text: string) {
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const ids = ((await field.getAttribute('aria-describedby')) ?? '').split(/\s+/).filter(Boolean);
  const withIcon = await page.evaluate(
    ({ ids, text }) => ids.some((id) => {
      const el = document.getElementById(id);
      return !!el && (el.textContent ?? '').includes(text) && !!el.querySelector('svg, img, [data-icon]');
    }),
    { ids, text },
  );
  expect(withIcon, `the error "${text}" has an icon and text`).toBe(true);
}
const isFocused = (l: Locator) => l.evaluate((e) => e === document.activeElement);
async function chooseCategory(page: Page, name: string) {
  const select = page.getByLabel(COPY.category, { exact: true });
  const value = await select.locator('option', { hasText: name }).first().getAttribute('value');
  await select.selectOption(value ?? '');
}

test.describe('A11Y-4 labels', () => {
  test('A11Y-4 product form: every field by label; required and optional marked; spec rows are fieldsets with named buttons', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await expectRequired(page.getByLabel(COPY.productName, { exact: true }), COPY.productName);
    await expectRequired(page.getByLabel(COPY.category, { exact: true }), COPY.category);
    await expectOptional(page.getByLabel(COPY.tamilName, { exact: true }), COPY.tamilName);
    await expectOptional(page.getByLabel(COPY.description, { exact: true }), COPY.description);
    await expect(page.getByLabel(COPY.slug, { exact: true })).toBeVisible();
    await expect(page.getByLabel(COPY.displayOrder, { exact: true })).toBeVisible();
    await expect(page.getByLabel(COPY.tamilName, { exact: true })).toHaveAttribute('lang', 'ta');
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: c.specList.add }).click();
    for (const n of [1, 2, 3]) await expect(page.getByRole('group', { name: c.specList.legend(n), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: c.specList.remove(3), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: c.specList.up(2), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: c.specList.down(2), exact: true })).toBeVisible();
  });

  test('A11Y-4 variant form, category form and receive form: every field by label; required / optional', W, async ({ page }) => {
    await page.goto(paths.variantNew(s.products.upload.id));
    for (const label of [COPY.sku, COPY.variantLabel, COPY.price, COPY.mrp, COPY.lowStockAt]) {
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    }
    for (const label of [COPY.sku, COPY.variantLabel, COPY.price, COPY.mrp]) await expectRequired(page.getByLabel(label, { exact: true }), label);
    await expectOptional(page.getByLabel(COPY.tamilLabel, { exact: true }), COPY.tamilLabel);
    await expectOptional(page.getByLabel(COPY.weight, { exact: true }), COPY.weight);
    await expect(page.getByLabel(COPY.tamilLabel, { exact: true })).toHaveAttribute('lang', 'ta');

    await page.goto(paths.categoryNew);
    await expectRequired(page.getByLabel(COPY.categoryName, { exact: true }), COPY.categoryName);
    await expectOptional(page.getByLabel(COPY.tamilName, { exact: true }), COPY.tamilName);
    await expect(page.getByLabel(COPY.tamilName, { exact: true })).toHaveAttribute('lang', 'ta');
    await expect(page.getByLabel(COPY.parentCategory, { exact: true })).toBeVisible();

    await page.goto(paths.receive(s.variants.out.id));
    await expectRequired(page.getByLabel(COPY.quantity, { exact: true }), COPY.quantity);
    await expectRequired(page.getByLabel(COPY.note, { exact: true }), COPY.note);
    await expectOptional(page.getByLabel(COPY.reference, { exact: true }), COPY.reference);
  });

  test('A11Y-4 icon and row buttons name their target: variant toggles, image moves', W, async ({ page }) => {
    await page.goto(paths.variants(s.products.threeVariant.id));
    await expect(page.getByRole('button', { name: COPY.deactivateVariant(s.variants.low.sku), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: COPY.activateVariant(s.variants.off.sku), exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: COPY.editVariant(s.variants.low.sku), exact: true })).toBeVisible();
    await page.goto(paths.images(s.products.eightImages.id));
    await expect(page.getByRole('button', { name: c.images.up(2), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: c.images.down(2), exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: c.images.makeMain(2), exact: true })).toBeVisible();
  });
});

test.describe('A11Y-5 errors and summary', () => {
  test('A11Y-5 empty name and no category: summary "Fix 2 problems to save" links both fields; focus on the first', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await page.getByRole('button', { name: COPY.createProduct }).click();
    const summary = page.getByRole('alert').filter({ hasText: c.errorSummary.title(2) });
    await expect(summary).toBeVisible();
    await expect(summary.getByRole('link')).toHaveCount(2);
    const name = page.getByLabel(COPY.productName, { exact: true });
    const category = page.getByLabel(COPY.category, { exact: true });
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(category).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => isFocused(name), { message: 'focus on the first invalid field' }).toBe(true);
    // each error is linked to its field, with text and an icon
    const nameError = await name.evaluate((e) => {
      const ids = (e.getAttribute('aria-describedby') ?? '').split(/\s+/);
      return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    });
    expect(nameError.length, 'the name field is described by its error text').toBeGreaterThan(0);
    await expectFieldError(page, category, c.fields.categoryId);
    // activating the second summary link focuses its field
    await summary.getByRole('link').nth(1).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => isFocused(category)).toBe(true);
  });

  test('A11Y-5 a single error shows no summary and focuses that field', W, async ({ page }) => {
    await page.goto(paths.productNew);
    await chooseCategory(page, s.child.name);
    await page.getByRole('button', { name: COPY.createProduct }).click();
    const name = page.getByLabel(COPY.productName, { exact: true });
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert').filter({ hasText: /Fix \d+ problems to save/ })).toHaveCount(0);
    await expect.poll(() => isFocused(name)).toBe(true);
  });

  test('A11Y-5 price ₹500 and MRP ₹400: the error is on Price and both fields are aria-invalid', W, async ({ page }) => {
    await page.goto(paths.variantNew(s.products.upload.id));
    await page.getByLabel(COPY.sku, { exact: true }).fill(`${s.skuPrefix}A5`);
    await page.getByLabel(COPY.variantLabel, { exact: true }).fill('A5');
    await page.getByLabel(COPY.price, { exact: true }).fill('500');
    await page.getByLabel(COPY.mrp, { exact: true }).fill('400');
    await page.getByRole('button', { name: COPY.createVariant }).click();
    const price = page.getByLabel(COPY.price, { exact: true });
    await expectFieldError(page, price, COPY.priceAboveMrp);
    await expect(page.getByLabel(COPY.mrp, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    expect(await sql('select 1 from public.product_variants where product_id = $1', [s.products.upload.id])).toEqual([]);
  });
});

test.describe('A11Y-7 file input', () => {
  test('A11Y-7 native file input: Tab-reachable, named "Choose an image", described by the helper, focus ring on its label', W, async ({ page }) => {
    await page.goto(paths.images(s.products.upload.id));
    const input = page.getByLabel(COPY.chooseImage, { exact: true });
    await expect(input).toHaveAttribute('type', 'file');
    await expect(input).toHaveAccessibleDescription(new RegExp(COPY.imageHelper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    expect(await input.evaluate((e) => getComputedStyle(e).display), 'not display:none').not.toBe('none');
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await isFocused(input);
    }
    expect(reached, 'Tab reaches the file input').toBe(true);
    const ring = await input.evaluate((e) => {
      const label = (e as HTMLInputElement).labels?.[0];
      const cs = getComputedStyle(label ?? e);
      return { outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, shadow: cs.boxShadow !== 'none' };
    });
    expect(ring.outline || ring.shadow, 'a visible focus ring on the styled label').toBe(true);
  });

  test('A11Y-7 a .gif shows the wrong-type error linked to the input; alt text under 3 characters blocks the upload', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    await chooseImage(page, fixtureImage('anim.gif'));
    await expectFieldError(page, page.getByLabel(COPY.chooseImage, { exact: true }), COPY.wrongType);
    await chooseImage(page, fixtureImage('ok-1200x900.png'), 'ab');
    await page.getByRole('button', { name: COPY.uploadImage }).click();
    await expectFieldError(page, page.getByLabel(COPY.altText, { exact: true }), COPY.altShort);
    expect(await sql('select 1 from public.product_images where product_id = $1', [p.id])).toEqual([]);
    expect(await storageNames(`products/${p.id}`)).toEqual([]);
  });
});

test.describe('A11Y-18 money inputs', () => {
  test('A11Y-18 Price and MRP use inputmode="decimal" and 16 px text', W, async ({ page }) => {
    await page.goto(paths.variantNew(s.products.upload.id));
    for (const label of [COPY.price, COPY.mrp]) {
      const field = page.getByLabel(label, { exact: true });
      await expect(field).toHaveAttribute('inputmode', 'decimal');
      expect(await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), `${label} font size`).toBeGreaterThanOrEqual(16);
    }
  });

  test('A11Y-18 / C14 without JavaScript "1,799.50" saves as 179950 paise; "abc" shows the rupee error', W, async ({ browser }) => {
    const context = await browser.newContext({ storageState: storageStatePath('store_admin'), javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      const p = s.products.upload;
      const sku = `${s.skuPrefix}NOJS`;
      await page.goto(paths.variantNew(p.id));
      await page.getByLabel(COPY.sku, { exact: true }).fill(sku);
      await page.getByLabel(COPY.variantLabel, { exact: true }).fill('No JS');
      await page.getByLabel(COPY.price, { exact: true }).fill('abc');
      await page.getByLabel(COPY.mrp, { exact: true }).fill('2,199');
      await page.getByRole('button', { name: COPY.createVariant }).click();
      await expect(page.getByText(COPY.pricePattern)).toBeVisible();
      expect(await sql('select 1 from public.product_variants where sku = $1', [sku])).toEqual([]);

      await page.goto(paths.variantNew(p.id));
      await page.getByLabel(COPY.sku, { exact: true }).fill(sku);
      await page.getByLabel(COPY.variantLabel, { exact: true }).fill('No JS');
      await page.getByLabel(COPY.price, { exact: true }).fill('1,799.50');
      await page.getByLabel(COPY.mrp, { exact: true }).fill('2,199');
      await page.getByRole('button', { name: COPY.createVariant }).click();
      await expect
        .poll(async () => (await sql<{ p: string; m: string }>('select price_paise::text as p, mrp_paise::text as m from public.product_variants where sku = $1', [sku]))[0])
        .toEqual({ p: '179950', m: '219900' });
    } finally {
      await context.close();
    }
  });
});

test.describe('A11Y-19 unsaved changes', () => {
  test('A11Y-19 a dirty product form: the "Variants" sub-nav link opens "Leave without saving?" with focus on Stay', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.product(p.id));
    const name = page.getByLabel(COPY.productName, { exact: true });
    await name.fill(`${p.name} unsaved`);
    const variantsLink = page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: /^Variants/ });
    await variantsLink.click();
    const dialog = page.getByRole('dialog', { name: c.unsaved.title });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(c.unsaved.body);
    await expect(dialog.getByRole('button', { name: c.unsaved.stay, exact: true })).toBeFocused();
    await dialog.getByRole('button', { name: c.unsaved.stay, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${paths.product(p.id)}$`));
    await expect(name).toHaveValue(`${p.name} unsaved`);

    await variantsLink.click();
    await page.getByRole('dialog', { name: c.unsaved.title }).getByRole('button', { name: c.unsaved.leave, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${paths.variants(p.id)}$`));
    expect((await sql<{ name: string }>('select name from public.products where id = $1', [p.id]))[0].name).toBe(p.name);
  });
});

test.describe('A11Y-14 long Tamil values', () => {
  test('A11Y-14 a 120-character Tamil name is saved with lang="ta" and wraps without horizontal scroll', W, async ({ page }) => {
    const p = s.products.upload;
    const longTa = 'பித்தளை குத்து விளக்கு ஐந்து முகம் '.repeat(4).trim().slice(0, 120);
    await page.goto(paths.product(p.id));
    await page.getByLabel(COPY.tamilName, { exact: true }).fill(longTa);
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.changesSaved)).toBeVisible();
    for (const path of [`${paths.products}?q=${encodeURIComponent(p.name)}`, paths.product(p.id), `${paths.inventory}?q=${encodeURIComponent(p.name)}`]) {
      await page.goto(path);
      if (isNarrow(page)) await expectNoHorizontalScroll(page, path);
    }
    await page.goto(`${paths.products}?q=${encodeURIComponent(p.name)}`);
    const shown = page.getByRole('main').locator('[lang="ta"]', { hasText: longTa.slice(0, 20) }).first();
    await expect(shown).toBeVisible();
    const box = await shown.boundingBox();
    expect(box!.x + box!.width, 'the Tamil value fits the viewport').toBeLessThanOrEqual((page.viewportSize()?.width ?? 1280) + 1);
  });
});
