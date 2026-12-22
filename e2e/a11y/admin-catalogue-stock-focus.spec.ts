// 03b step 25 — A11Y-8 (focus after actions, Part B §10), A11Y-9 (confirm dialogs: focus in, background inert,
// titles name item and amount, sr-only "changes to", Escape = no write, focus returns) and A11Y-16 (live regions:
// one announcement per event; 5 quick include toggles announce once). Spec Part B §10, §12; Part C §2 rows A11Y-8,
// A11Y-9, A11Y-16. @writes only: every test seeds a scenario (inactive categories, invented data) and submits,
// confirms or builds a preview on seeded rows (ephemeral stacks only).
// Builder contracts (Part B §10; no action leaves focus on <body>):
//   * adjust confirmed → ResultBox h2 "Stock adjusted"; "Adjust again" → first "Change" radio; refused (below
//     reserved, stock changed) → the FormAlert heading (role="alert"); "Go back" → Quantity; Escape → "Review";
//     changing direction with a reason chosen → focus stays on the radio and "Reason cleared. Choose a reason for
//     {adding|removing} stock." is announced exactly once;
//   * history / low-stock filter applied → focus stays on the control used ("Apply filters" / "Apply"); history page
//     change → focus on the summary line (`role="status"`, programmatically focusable);
//   * preview built → h2 "Preview"; include / exclude → focus stays on the checkbox and the updated counts are
//     announced once, debounced (5 quick toggles → 1 announcement after ~500 ms); "Show" filter → one announcement;
//     apply with problems → BatchProblems; stale → "Preview changes"; any dialog cancel → its trigger;
//   * dialogs are native modals (:modal, so the background is inert), titled "Remove 5 from {SKU}?" /
//     "Change prices for 11 variants?", show before → after with sr-only "changes to".
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BULK_VARIANTS } from '../../tests/fixtures/admin-stock';
import { ADJUST, ADJUST_TEXT, BEFORE_AFTER, BULK, BULK_TEXT, HISTORY, LOW_STOCK, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectFocusNotOnBody, expectFocusTrapped } from '../helpers/admin-a11y';
import { drift, ledgerOf, paths, receiveViaSql, reserveViaSql, seedStockScenario, sql, type StockScenario } from '../helpers/admin-catalogue';
import { startAnnouncementLog } from '../helpers/admin-stock-a11y';

const W = { tag: ['@writes'] };
type Code = (typeof BULK_VARIANTS)[number]['code'];

test.use({ storageState: storageStatePath('store_admin') });

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario();
});
test.afterAll(async () => {
  expect(await drift()).toEqual([]);
});

const main = (page: Page) => page.getByRole('main');
const changeGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.change, exact: true });
const reasonGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.reason, exact: true });
const quantity = (page: Page) => main(page).getByLabel(ADJUST.quantity, { exact: true });
const reviewButton = (page: Page) => main(page).getByRole('button', { name: ADJUST.review, exact: true });
const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];
const include = (page: Page, code: Code) => main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v(code).sku), exact: true });
const applyButtons = (page: Page, n: number) => main(page).getByRole('button', { name: BULK_TEXT.apply(n), exact: true });
const adjustsOf = async (id: string) => (await ledgerOf(id)).filter((r) => r.movement_type === 'adjust').length;

async function fill(page: Page, dir: 'down' | 'up', qty: string, code: keyof typeof REASONS) {
  await changeGroup(page).getByRole('radio', { name: dir === 'down' ? ADJUST.remove : ADJUST.add, exact: true }).check();
  await quantity(page).fill(qty);
  await reasonGroup(page).getByRole('radio', { name: REASONS[code], exact: true }).check();
}

async function openPreview(page: Page) {
  await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
  await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeVisible();
}

/** The focused element is inside `scope` (or is it). */
const focusInside = (scope: Locator) => scope.evaluate((el) => el === document.activeElement || el.contains(document.activeElement));

test.describe('A11Y-8 focus after actions: adjust', () => {
  test('A11Y-8 confirmed → "Stock adjusted"; "Adjust again" → first "Change" radio', W, async ({ page }) => {
    const g = s.variants.grl;
    await page.goto(paths.adjust(g.id));
    await fill(page, 'down', '1', 'damaged');
    await reviewButton(page).click();
    await page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, g.sku) }).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted })).toBeFocused();
    await main(page).getByRole('button', { name: ADJUST.adjustAgain, exact: true }).or(main(page).getByRole('link', { name: ADJUST.adjustAgain, exact: true })).click();
    await expect(changeGroup(page).getByRole('radio').first()).toBeFocused();
  });

  test('A11Y-8 refused below reserved (server) and stock changed → focus on the alert heading', W, async ({ page }) => {
    const r = s.variants.res;
    await page.goto(paths.adjust(r.id));
    await fill(page, 'down', '2', 'damaged');
    await reserveViaSql(r.id, 1);
    await reviewButton(page).click();
    await page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(2, r.sku) }).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    const refused = page.getByRole('alert').filter({ hasText: ADJUST.nothingRemoved });
    await expect(refused).toBeVisible();
    await expect.poll(() => focusInside(refused)).toBe(true);

    const g = s.variants.grl;
    await page.goto(paths.adjust(g.id));
    await fill(page, 'down', '1', 'damaged');
    await receiveViaSql(g.id, 2);
    await reviewButton(page).click();
    await page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, g.sku) }).getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click();
    const changed = page.getByRole('alert').filter({ hasText: ADJUST.nothingChanged });
    await expect(changed).toBeVisible();
    await expect.poll(() => focusInside(changed)).toBe(true);
    await expectFocusNotOnBody(page, 'after the stock-changed refusal');
  });

  test('A11Y-8 / A11Y-16 changing direction clears the reason: focus stays on the radio, one "Reason cleared…" announcement', W, async ({ page }) => {
    await page.goto(paths.adjust(s.variants.grl.id));
    await fill(page, 'down', '1', 'damaged');
    const log = await startAnnouncementLog(page);
    const add = changeGroup(page).getByRole('radio', { name: ADJUST.add, exact: true });
    await add.check();
    await expect(add).toBeFocused();
    await page.waitForTimeout(800);
    const cleared = (await log()).filter((e) => e.text.includes(ADJUST_TEXT.reasonCleared('up')));
    expect(cleared, '"Reason cleared…" announced once').toHaveLength(1);
  });
});

test.describe('A11Y-9 dialogs', () => {
  test('A11Y-9 adjust dialog: :modal, title "Remove 5 from {SKU}?", sr-only "changes to", focus trapped; Escape → no write, focus on "Review"; "Go back" → Quantity', W, async ({ page }) => {
    const g = s.variants.grl;
    await page.goto(paths.adjust(g.id));
    await fill(page, 'down', '5', 'expired');
    await reviewButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(5, g.sku) });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((d) => d.matches(':modal')), 'native modal: the background is inert').toBe(true);
    await expect(dialog).toContainText(BEFORE_AFTER.changesTo);
    await expect(dialog).toContainText(/12\D*changes to\D*7/);
    await expectFocusTrapped(page, dialog);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(reviewButton(page)).toBeFocused();
    expect(await adjustsOf(g.id)).toBe(0);

    await reviewButton(page).click();
    await dialog.getByRole('button', { name: ADJUST.goBack, exact: true }).click();
    await expect(quantity(page)).toBeFocused();
    expect(await adjustsOf(g.id)).toBe(0);
  });

  test('A11Y-9 apply dialog: :modal, title "Change prices for 11 variants?", before → after with "changes to"; Escape → no write, focus on the Apply used', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck();
    const updated = async () => (await sql<{ t: string }>('select max(updated_at)::text as t from public.product_variants where id = any($1::uuid[])', [s.bulk.all.map((b) => b.id)]))[0].t;
    const before = await updated();
    await expect(main(page)).toContainText(BEFORE_AFTER.changesTo);
    const trigger = applyButtons(page, 11).last();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((d) => d.matches(':modal'))).toBe(true);
    await expectFocusTrapped(page, dialog);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await updated()).toBe(before);
  });
});

test.describe('A11Y-8 / A11Y-16 lists and the preview', () => {
  test('A11Y-8 history: "Apply filters" keeps focus; a page change focuses the summary line', W, async ({ page }) => {
    const id = s.variants.hist.id;
    await page.goto(paths.stockHistory(id));
    await main(page).getByLabel(HISTORY.type, { exact: true }).selectOption('adjust');
    const apply = main(page).getByRole('button', { name: HISTORY.applyFilters, exact: true });
    await apply.click();
    await expect(page).toHaveURL(/[?&]type=adjust\b/);
    await expect(apply).toBeFocused();

    await page.goto(paths.stockHistory(id));
    await main(page).getByRole('navigation', { name: 'Pagination' }).getByRole('link', { name: /Next/ }).click();
    await expect(page).toHaveURL(/[?&]page=2\b/);
    const summary = main(page).getByRole('status').filter({ hasText: /^Showing 26–30 of 30 changes$/ });
    await expect(summary).toBeFocused();
  });

  test('A11Y-8 low stock: "Apply" keeps focus on the control used', W, async ({ page }) => {
    await page.goto(paths.lowStock);
    await main(page).getByLabel(LOW_STOCK.show, { exact: true }).selectOption({ label: LOW_STOCK.showOut });
    const apply = main(page).getByRole('button', { name: LOW_STOCK.apply, exact: true });
    await apply.click();
    await expect(page).toHaveURL(/[?&]show=out\b/);
    await expect(apply).toBeFocused();
  });

  test('A11Y-8 preview built → h2 "Preview"; include toggles keep focus; 5 quick toggles announce the counts once (debounced)', W, async ({ page }) => {
    await openPreview(page);
    await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeFocused();
    const log = await startAnnouncementLog(page);
    for (const code of ['BA3', 'BA4', 'BA5', 'BB1', 'BB2'] as const) await include(page, code).uncheck();
    await expect(include(page, 'BB2')).toBeFocused();
    await page.waitForTimeout(1_200);
    const counts = (await log()).filter((e) => / will change · /.test(e.text));
    expect(counts.map((e) => e.text), 'one counts announcement for 5 quick toggles').toHaveLength(1);
    expect(counts[0].text).toContain(BULK_TEXT.counts(5, 1, 1));
  });

  test('A11Y-16 the "Show" filter announces "Showing {n} rows: …" once and keeps focus on the select', W, async ({ page }) => {
    await openPreview(page);
    const log = await startAnnouncementLog(page);
    const show = main(page).getByLabel(BULK_TEXT.show, { exact: true });
    // Playwright's selectOption() sets the value and fires input/change but never focuses the select (CI 2860e02:
    // toBeFocused timed out). A user changes it while it has focus, so focus it first; the check below still
    // proves the change itself does not move focus away (no re-mount, no programmatic focus).
    await show.focus();
    await show.selectOption({ label: 'Problems only' });
    await expect(show).toBeFocused();
    await page.waitForTimeout(800);
    const shown = (await log()).filter((e) => e.text.startsWith('Showing '));
    expect(shown.map((e) => e.text)).toEqual([BULK_TEXT.showing(1, 'Problems only')]);
  });

  test('A11Y-8 apply with problems → BatchProblems; stale preview → "Preview changes" with one "Preview is out of date."', W, async ({ page }) => {
    await openPreview(page);
    await applyButtons(page, 12).first().click();
    const problems = page.getByRole('alert').filter({ hasText: v('BA1').sku }).first();
    await expect.poll(() => focusInside(problems)).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await openPreview(page);
    const log = await startAnnouncementLog(page);
    await main(page).getByLabel(BULK.percent, { exact: true }).fill('11');
    await main(page).getByLabel(BULK.percent, { exact: true }).fill('12');
    await applyButtons(page, 12).first().click();
    await expect(page.locator(`#${BULK_TEXT.previewButtonId}`)).toBeFocused();
    await page.waitForTimeout(500);
    expect((await log()).filter((e) => e.text === BULK.staleAnnounce), '"Preview is out of date." once').toHaveLength(1);
  });

  test('A11Y-8 prices applied → "Prices updated" focused, never the body', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await applyButtons(page, 11).first().click();
    await page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) }).getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeFocused();
    await expectFocusNotOnBody(page, 'after the apply');
  });
});
