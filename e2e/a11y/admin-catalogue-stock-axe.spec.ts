// 03b step 25 — A11Y-1 (axe clean) / AC-37 / A11Y-15 contrast for every 03b screen and state, at 360 and 1280 px
// (the mobile-360 and desktop projects). Threshold: 0 violations of ANY impact (wcag2a, wcag2aa, wcag21aa,
// wcag22aa; 03a C10). Each result is attached as JSON. Spec Part B §12 A11Y-1; Part C §2 row A11Y-1.
// Split (Part C §1):
//   * read-only states (hosted-safe, untagged): GET-only visits as the fixed fixture SA and IO on the 02 fixture
//     catalogue — admin home card, inventory sub-nav + row links, low-stock list (both / out only / low only),
//     history of SAM-TUR-100G and its filtered no-result state (?type=adjust), adjust form untouched, receive with the
//     variant stock nav; SA: bulk prices step 1 only (bare, and a search — never rule params); IO: the 403 page on
//     bulk prices. The low-stock empty / no-result states are unit-tested (orchestrator decision at the plan gate:
//     no shared stack can reach them).
//   * write states (@writes, ephemeral only): a seeded scenario (tests/fixtures/admin-stock.ts, inactive categories,
//     invented data) — adjust validation errors, dialog open, client and server below-reserved refusals, stale-count
//     refusal, success, replayed; seeded history pages 1 and 2; bulk prices over-500, rule validation errors, preview
//     with problems, BatchProblems after Apply, confirm dialog, stale-preview banner, apply refused (prices changed),
//     success.
// Builder contract: fix every reported violation (ui-reference tokens only for colour, names, ARIA); no test change.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { BULK_VARIANTS } from '../../tests/fixtures/admin-stock';
import { ADJUST, ADJUST_TEXT, BULK, BULK_TEXT, H1, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectAxeClean } from '../helpers/admin-a11y';
import { drift, paths, receiveViaSql, reserveViaSql, seedBulkTooMany, seedStockScenario, setPriceViaSql, type StockScenario } from '../helpers/admin-catalogue';
import { stockScreens, turVariantId } from '../helpers/admin-stock-a11y';

const W = { tag: ['@writes'] };

// ------------------------------------------------------------------------------------------------ hosted-safe
for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`read-only 03b screens as ${role} (hosted-safe)`, () => {
    test.use({ storageState: storageStatePath(role) });
    for (const screen of stockScreens('')) {
      if (screen.saOnly && role !== 'store_admin') continue;
      test(`A11Y-1 / AC-37 ${role} ${screen.id}: 0 axe violations`, async ({ page }) => {
        const path = stockScreens(await turVariantId(page)).find((x) => x.id === screen.id)!.path;
        const res = await page.goto(path);
        expect(res?.status(), path).toBe(200);
        if (screen.h1) await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
        await expectAxeClean(page, `${role}-${screen.id}`);
      });
    }
  });
}

test.describe('IO on bulk prices (hosted-safe)', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });
  test('A11Y-1 / A11Y-13 IO /admin/catalogue/prices: the 403 page has 0 axe violations', async ({ page }) => {
    const res = await page.goto(paths.prices);
    expect(res?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
    await expectAxeClean(page, 'io-prices-403');
  });
});

// ------------------------------------------------------------------------------------------------ write states
type Code = (typeof BULK_VARIANTS)[number]['code'];
const main = (page: Page) => page.getByRole('main');
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });

test.describe('adjust write states as store_admin @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  let s: StockScenario;
  test.beforeEach(async () => {
    s = await seedStockScenario();
  });
  test.afterAll(async () => {
    expect(await drift()).toEqual([]);
  });

  const changeGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.change, exact: true });
  const reasonGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.reason, exact: true });
  const reviewButton = (page: Page) => main(page).getByRole('button', { name: ADJUST.review, exact: true });
  async function fill(page: Page, dir: 'down' | 'up', qty: string, code: keyof typeof REASONS) {
    await changeGroup(page).getByRole('radio', { name: dir === 'down' ? ADJUST.remove : ADJUST.add, exact: true }).check();
    await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill(qty);
    await reasonGroup(page).getByRole('radio', { name: REASONS[code], exact: true }).check();
  }
  async function open(page: Page, id: string) {
    expect((await page.goto(paths.adjust(id)))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.adjust);
  }
  async function confirmRemove(page: Page, qty: number, sku: string): Promise<Locator> {
    await reviewButton(page).click();
    const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(qty, sku) });
    await expect(dialog).toBeVisible();
    return dialog;
  }

  test('A11Y-1 adjust: empty submit (ErrorSummary + 3 field errors), then Other without a note', W, async ({ page }) => {
    await open(page, s.variants.grl.id);
    await reviewButton(page).click();
    await expect(alertWith(page, ADJUST_TEXT.errorSummary(3))).toBeVisible();
    await expectAxeClean(page, 'adjust-errors');
    await fill(page, 'down', '1', 'other');
    await reviewButton(page).click();
    await expect(main(page).getByText(ADJUST.otherNote)).toBeVisible();
    await expectAxeClean(page, 'adjust-other-no-note');
  });

  test('A11Y-1 adjust: confirm dialog open (with the low-stock warning), cancelled', W, async ({ page }) => {
    const v = s.variants.grl;
    await open(page, v.id);
    await fill(page, 'down', '7', 'expired');
    const dialog = await confirmRemove(page, 7, v.sku);
    await expect(dialog).toContainText(ADJUST_TEXT.warnLow(v.sku));
    await expectAxeClean(page, 'adjust-dialog');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('A11Y-1 adjust: client below-reserved check (10 on hand, 8 reserved, remove 5) and the server refusal', W, async ({ page }) => {
    const v = s.variants.res;
    await open(page, v.id);
    await fill(page, 'down', '5', 'damaged');
    await reviewButton(page).click();
    await expect(main(page).getByText(ADJUST_TEXT.moreThanAvailable(2, v.sku, 10, 8))).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectAxeClean(page, 'adjust-below-reserved-client');

    await reserveViaSql(v.id, 1); // another session reserves after the page loaded: 10 / 9
    await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill('2');
    await (await confirmRemove(page, 2, v.sku)).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    await expect(alertWith(page, ADJUST.nothingRemoved)).toBeVisible();
    await expectAxeClean(page, 'adjust-below-reserved-server');
  });

  test('A11Y-1 adjust: stale count refusal ("Nothing was changed")', W, async ({ page }) => {
    const v = s.variants.grl;
    await open(page, v.id);
    await fill(page, 'down', '1', 'damaged');
    await receiveViaSql(v.id, 4);
    await (await confirmRemove(page, 1, v.sku)).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    await expect(alertWith(page, ADJUST.nothingChanged)).toBeVisible();
    await expectAxeClean(page, 'adjust-stale');
  });

  test('A11Y-1 adjust: success box, then the replayed success after a lost response', W, async ({ page }) => {
    const v = s.variants.grl;
    await open(page, v.id);
    await fill(page, 'down', '1', 'damaged');
    await (await confirmRemove(page, 1, v.sku)).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted })).toBeVisible();
    await expectAxeClean(page, 'adjust-success');

    await open(page, v.id);
    await fill(page, 'down', '2', 'lost');
    let dropped = false;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (!dropped && req.method() === 'POST' && req.headers()['next-action'] && (req.postData() ?? '').includes('reasonCode')) {
        dropped = true;
        await route.fetch();
        return route.abort('failed');
      }
      return route.continue();
    });
    await (await confirmRemove(page, 2, v.sku)).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    await expect(page.getByText(ADJUST.unconfirmed)).toBeVisible();
    await expectAxeClean(page, 'adjust-unconfirmed');
    await main(page).getByRole('button', { name: ADJUST.tryAgain, exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: ADJUST.replayed })).toBeVisible();
    await expectAxeClean(page, 'adjust-replayed');
  });

  test('A11Y-1 history: seeded 30 rows, page 1 and page 2, and a filtered list', W, async ({ page }) => {
    const id = s.variants.hist.id;
    await page.goto(paths.stockHistory(id));
    await expectAxeClean(page, 'history-page-1');
    await page.goto(`${paths.stockHistory(id)}?page=2`);
    await expectAxeClean(page, 'history-page-2');
    await page.goto(`${paths.stockHistory(id)}?type=adjust&from_date=2026-12-21&to_date=2026-12-21`);
    await expectAxeClean(page, 'history-filtered');
    await page.goto(paths.stockHistory(s.variants.long.id));
    await expectAxeClean(page, 'history-long-note');
  });
});

test.describe('bulk prices write states as store_admin @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  let s: StockScenario;
  test.beforeEach(async () => {
    s = await seedStockScenario();
  });
  const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];
  const include = (page: Page, code: Code) => main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v(code).sku), exact: true });
  const applyButtons = (page: Page, n: number) => main(page).getByRole('button', { name: BULK_TEXT.apply(n), exact: true });
  const previewUrl = (q = 'mode=percent&direction=up&value=10') => `${paths.prices}?category=${s.bulkCategory.id}&${q}`;
  async function openPreview(page: Page, q?: string) {
    expect((await page.goto(previewUrl(q)))?.status()).toBe(200);
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
  }

  test('A11Y-1 bulk prices: over-500 selection and rule validation errors (no-JS path from the URL)', W, async ({ page }) => {
    const many = await seedBulkTooMany();
    await page.goto(`${paths.prices}?category=${many.category.id}`);
    await expect(main(page).getByText(BULK.over500)).toBeVisible();
    await expectAxeClean(page, 'prices-over-500');
    await page.goto(previewUrl('mode=percent&value=0'));
    await expect(main(page).getByRole('group', { name: BULK.direction, exact: true })).toBeVisible();
    await expectAxeClean(page, 'prices-rule-errors');
  });

  test('A11Y-1 bulk prices: preview with a problem row, BatchProblems after Apply, the confirm dialog', W, async ({ page }) => {
    await openPreview(page);
    await expect(include(page, 'BA1')).toBeChecked();
    await expectAxeClean(page, 'preview-with-problems');
    await applyButtons(page, 12).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert').filter({ hasText: v('BA1').sku }).first()).toBeVisible();
    await expectAxeClean(page, 'preview-batch-problems');
    await include(page, 'BA1').uncheck();
    await applyButtons(page, 11).first().click();
    const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
    await expect(dialog).toBeVisible();
    await expectAxeClean(page, 'preview-confirm-dialog');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('A11Y-1 bulk prices: stale-preview banner after editing the percentage', W, async ({ page }) => {
    await openPreview(page);
    await main(page).getByLabel(BULK.percent, { exact: true }).fill('12');
    await expect(main(page).getByText(BULK.staleBanner)).toBeVisible();
    await expectAxeClean(page, 'preview-stale');
  });

  test('A11Y-1 bulk prices: apply refused (prices changed since the preview), then success', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await setPriceViaSql(v('BB2').id, v('BB2').pricePaise + 100);
    await applyButtons(page, 11).first().click();
    await page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) }).getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
    await expect(page.getByRole('heading', { name: BULK.pricesChangedTitle })).toBeVisible();
    await expectAxeClean(page, 'apply-refused-conflict');

    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await applyButtons(page, 11).first().click();
    await page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) }).getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeVisible();
    await expectAxeClean(page, 'apply-success');
  });
});
