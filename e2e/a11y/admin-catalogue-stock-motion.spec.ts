// 03b step 25 — A11Y-16 (reduced motion; static busy texts) and A11Y-15 (no colour alone, checked in forced-colors
// mode) for the 03b screens. Spec Part B §2, §4–§8, §12 A11Y-15, A11Y-16; Part C §2 rows A11Y-15, A11Y-16.
// Split (Part C §1):
//   * hosted-safe (untagged): reduced motion on the read-only screens (GET only); the history filter's busy state is
//     a GET form held in flight inside expectNoActionCall (no server action can run); forced-colors on the low-stock
//     statuses (GET only).
//   * @writes: "Building preview…" (a preview GET with rule params, held in flight), "Applying…" (the apply action
//     held in flight), the adjust confirm held in flight, and forced-colors on preview row results and adjust
//     dialog warnings (seeded rows).
// Builder contracts:
//   * with prefers-reduced-motion: reduce, every transition / animation in main (and in an open dialog) computes to
//     ≤ 0.01 s;
//   * busy states are static text: history / low-stock filter in flight → aria-busy="true" region containing
//     "Loading…" (messages.common.loading); preview in flight → the "Preview changes" button reads
//     "Building preview…"; apply in flight → the dialog's confirm button reads "Applying…" and focus stays inside
//     the dialog;
//   * in forced-colors mode each stock status, signed change, row result and warning still shows its text and an
//     icon (an <svg> that is rendered, not display:none / zero-size) — the test asserts text and icon, not pixels.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { BULK_VARIANTS } from '../../tests/fixtures/admin-stock';
import { ADJUST, ADJUST_TEXT, BULK, BULK_TEXT, HISTORY, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectNoActionCall, paths, seedStockScenario, type StockScenario } from '../helpers/admin-catalogue';
import { stockScreens, turVariantId } from '../helpers/admin-stock-a11y';
import { maxMotionSeconds } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
const main = (page: Page) => page.getByRole('main');

/** A11Y-15: `el` shows non-empty text and holds a rendered svg icon. */
async function expectTextAndIcon(el: Locator, label: string) {
  await expect(el, label).toBeVisible();
  expect(((await el.innerText()) ?? '').trim().length, `${label}: has text`).toBeGreaterThan(0);
  const icons = await el.locator('svg').evaluateAll((svgs) => svgs.filter((s) => {
    const r = s.getBoundingClientRect();
    return r.width >= 8 && r.height >= 8 && getComputedStyle(s).display !== 'none' && getComputedStyle(s).visibility !== 'hidden';
  }).length);
  expect(icons, `${label}: a rendered icon`).toBeGreaterThan(0);
}

// ------------------------------------------------------------------------------------------------ hosted-safe
test.describe('reduced motion (hosted-safe)', () => {
  test.use({ reducedMotion: 'reduce', storageState: storageStatePath('store_admin') });

  for (const screen of stockScreens('')) {
    test(`A11Y-16 ${screen.id}: nothing in main moves under reduced motion`, async ({ page }) => {
      const path = stockScreens(await turVariantId(page)).find((x) => x.id === screen.id)!.path;
      await page.goto(path);
      expect(await maxMotionSeconds(main(page))).toBeLessThanOrEqual(0.01);
    });
  }

  test('A11Y-16 a history filter change shows aria-busy with the text "Loading…", without motion (GET only, no action sent)', async ({ page }) => {
    const id = await turVariantId(page);
    await page.goto(paths.stockHistory(id));
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/admin/inventory/variants/*/history?*', async (route) => {
      if (new URL(route.request().url()).searchParams.get('type') === 'reserve') await held;
      await route.continue();
    });
    await expectNoActionCall(page, async () => {
      await main(page).getByLabel(HISTORY.type, { exact: true }).selectOption('reserve');
      await main(page).getByRole('button', { name: HISTORY.applyFilters, exact: true }).click();
      const busy = main(page).locator('[aria-busy="true"]');
      await expect(busy.first()).toBeAttached();
      await expect(busy.first()).toContainText(messages.common.loading);
      expect(await maxMotionSeconds(busy.first())).toBeLessThanOrEqual(0.01);
      release();
      await expect(page).toHaveURL(/[?&]type=reserve\b/);
      await expect(main(page).locator('[aria-busy="true"]')).toHaveCount(0);
    });
  });
});

test.describe('forced colors (hosted-safe)', () => {
  test.use({ forcedColors: 'active', storageState: storageStatePath('inventory_operator') });

  test('A11Y-15 low-stock statuses keep their text and icon in forced-colors mode', async ({ page }) => {
    await page.goto(paths.lowStock);
    const badges = main(page).locator('tbody > tr').getByText(/^(Out of stock|Low stock)$/).filter({ visible: true });
    const n = await badges.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(n, 10); i++) {
      const badge = badges.nth(i).locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]');
      await expectTextAndIcon(badge, `status badge ${i + 1}`);
    }
  });

  test('A11Y-15 history changes keep sign, word and icon in forced-colors mode', async ({ page }) => {
    await page.goto(paths.stockHistory(await turVariantId(page)));
    const signed = main(page).locator('tbody > tr').getByText(/^(added|removed)$/);
    expect(await signed.count(), 'sr-only "added" / "removed" words').toBeGreaterThan(0);
    const firstChange = signed.first().locator('xpath=ancestor::*[.//*[local-name()="svg"]][1]');
    await expectTextAndIcon(firstChange, 'signed change');
    await expect(firstChange).toContainText(/[+\u2212]\d/);
  });
});

// ------------------------------------------------------------------------------------------------ @writes
test.describe('busy texts and forced colors on seeded rows @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  let s: StockScenario;
  test.beforeEach(async () => {
    s = await seedStockScenario();
  });
  type Code = (typeof BULK_VARIANTS)[number]['code'];
  const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('A11Y-16 "Preview changes" reads "Building preview…" while the preview loads, without motion', W, async ({ page }) => {
      await page.goto(`${paths.prices}?category=${s.bulkCategory.id}`);
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/admin/catalogue/prices?*', async (route) => {
        if (new URL(route.request().url()).searchParams.has('mode')) await held;
        await route.continue();
      });
      await main(page).getByRole('group', { name: BULK.changeType, exact: true }).getByRole('radio', { name: BULK.byPercent, exact: true }).check();
      await main(page).getByRole('group', { name: BULK.direction, exact: true }).getByRole('radio', { name: BULK.increase, exact: true }).check();
      await main(page).getByLabel(BULK.percent, { exact: true }).fill('10');
      await main(page).getByRole('button', { name: BULK.previewChanges, exact: true }).click();
      await expect(page.locator(`#${BULK_TEXT.previewButtonId}`)).toContainText(BULK.buildingPreview);
      expect(await maxMotionSeconds(main(page))).toBeLessThanOrEqual(0.01);
      release();
      await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
    });

    test('A11Y-16 / A11Y-9 the apply dialog reads "Applying…" while sending, focus stays in it, no motion', W, async ({ page }) => {
      await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
      await main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v('BA1').sku), exact: true }).uncheck();
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/*', async (route) => {
        const req = route.request();
        if (req.method() === 'POST' && req.headers()['next-action']) await held;
        await route.continue();
      });
      await main(page).getByRole('button', { name: BULK_TEXT.apply(11), exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
      expect(await maxMotionSeconds(dialog)).toBeLessThanOrEqual(0.01);
      await dialog.getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
      await expect(dialog).toContainText(BULK.applying);
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      release();
      await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeVisible();
    });

    test('A11Y-16 / A11Y-9 the adjust dialog stays open with focus inside while the action is in flight', W, async ({ page }) => {
      const g = s.variants.grl;
      await page.goto(paths.adjust(g.id));
      await main(page).getByRole('group', { name: ADJUST.change, exact: true }).getByRole('radio', { name: ADJUST.remove, exact: true }).check();
      await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill('1');
      await main(page).getByRole('group', { name: ADJUST.reason, exact: true }).getByRole('radio', { name: REASONS.damaged, exact: true }).check();
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/*', async (route) => {
        const req = route.request();
        if (req.method() === 'POST' && req.headers()['next-action']) await held;
        await route.continue();
      });
      await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, g.sku) });
      await dialog.getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
      await page.waitForTimeout(300);
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((d) => d.contains(document.activeElement)), 'focus stays inside the dialog while loading').toBe(true);
      expect(await maxMotionSeconds(dialog)).toBeLessThanOrEqual(0.01);
      release();
      await expect(page.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted })).toBeVisible();
    });
  });

  test.describe('forced colors', () => {
    test.use({ forcedColors: 'active' });

    test('A11Y-15 preview row results ("Will change", "No change", "Problem", "Not included") keep text and icon', W, async ({ page }) => {
      await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
      await main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v('BB1').sku), exact: true }).uncheck();
      const rowOf = (code: Code) => main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v(code).sku), exact: true }).locator('xpath=ancestor::tr[1]');
      for (const [code, text] of [
        ['BA3', BULK.willChange],
        ['BA2', BULK.noChange],
        ['BA1', 'Problem'],
        ['BB1', BULK.notIncluded],
      ] as const) {
        const result = rowOf(code).getByText(new RegExp(`^${text}`)).filter({ visible: true }).first().locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]');
        await expectTextAndIcon(result, `${code} result "${text}"`);
      }
    });

    test('A11Y-15 adjust dialog warnings (low stock, out of stock) keep text and icon', W, async ({ page }) => {
      const g = s.variants.grl;
      await page.goto(paths.adjust(g.id));
      for (const [qty, warning] of [
        ['7', ADJUST_TEXT.warnLow(g.sku)],
        ['12', ADJUST_TEXT.warnOut(g.sku)],
      ] as const) {
        await main(page).getByRole('group', { name: ADJUST.change, exact: true }).getByRole('radio', { name: ADJUST.remove, exact: true }).check();
        await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill(qty);
        await main(page).getByRole('group', { name: ADJUST.reason, exact: true }).getByRole('radio', { name: REASONS.count_correction, exact: true }).check();
        await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
        const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(Number(qty), g.sku) });
        const box = dialog.getByText(warning).locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]');
        await expectTextAndIcon(box, `warning "${warning}"`);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }
    });
  });
});
