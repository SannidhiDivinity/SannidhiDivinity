// 03b step 25 — A11Y-3 (keyboard-only adjust journey at 360 px, intent metric 5; automated proxy of AC-38's
// "5 garlands spoiled in ≤ 1 minute") plus keyboard-only use of the history filters and the low-stock list.
// Spec Part B §3–§6, §10, §12 A11Y-3; Part C §2 row A11Y-3. @writes: seeded scenario (inactive category, invented
// data) and an adjust submitted (ephemeral stacks only).
// Keyboard only: every interaction is Tab / Shift+Tab / Enter / Space / arrow keys / typing. The address bar
// (page.goto) opens only the start page of each journey; a pointer spy (trusted pointerdown / mousedown /
// touchstart counted in the page) must stay at 0.
// Builder contracts: the journey works as written — search field, row link "Adjust stock for {SKU}", native
// radios (arrow keys move and select within a group), Quantity, Review, the dialog's "Remove from stock" button;
// ResultBox shows the server's on hand and takes focus on "Stock adjusted"; filters are native controls submitted
// with Enter / Space.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADJUST, ADJUST_TEXT, HISTORY, LINKS, LOW_STOCK, MOVEMENT_TYPES, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { drift, ledgerOf, paths, seedStockScenario, type StockScenario } from '../helpers/admin-catalogue';
import { installPointerSpy, pointerEvents } from '../helpers/admin-stock-a11y';
import { tabTo } from '../helpers/catalogue';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('inventory_operator'), viewport: { width: 360, height: 740 }, hasTouch: true });

let s: StockScenario;
test.beforeEach(async ({ page }) => {
  s = await seedStockScenario({ bulk: false }); // no bulk rows used here (fixture "Category tree hygiene")
  await installPointerSpy(page);
});
test.afterAll(async () => {
  expect(await drift()).toEqual([]);
});

const main = (page: Page) => page.getByRole('main');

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

/** Tab into a radio group and move with the arrow keys until `name` is checked. */
async function chooseRadio(page: Page, group: Locator, name: string) {
  const radios = group.getByRole('radio');
  await tabTo(page, radios.first(), 200);
  const target = group.getByRole('radio', { name, exact: true });
  const n = await radios.count();
  for (let i = 0; i < 2 * n && !(await target.isChecked()); i++) {
    await page.keyboard.press(i < n ? 'ArrowDown' : 'ArrowUp');
  }
  if (!(await target.isChecked())) await page.keyboard.press('Space');
  await expect(target).toBeChecked();
  await expect(target).toBeFocused();
}

test('A11Y-3 IO at 360 px, keyboard only: search GRL → "Adjust stock for {SKU}" → remove 5 "Expired or spoiled" → on hand 7, focus on "Stock adjusted", one adjust row', W, async ({ page }) => {
  const g = s.variants.grl; // 12 / 0, alert 5
  await page.goto(paths.inventory);
  const search = main(page).getByRole('searchbox', { name: 'Find a variant' });
  await typeInto(page, search, g.sku);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(g.sku)}`));

  await activate(page, main(page).getByRole('link', { name: LINKS.adjustName(g.sku), exact: true }));
  await expect(page).toHaveURL(new RegExp(`${paths.adjust(g.id)}(\\?|$)`));

  await chooseRadio(page, main(page).getByRole('group', { name: ADJUST.change, exact: true }), ADJUST.remove);
  await typeInto(page, main(page).getByLabel(ADJUST.quantity, { exact: true }), '5');
  await chooseRadio(page, main(page).getByRole('group', { name: ADJUST.reason, exact: true }), REASONS.expired);
  await activate(page, main(page).getByRole('button', { name: ADJUST.review, exact: true }));

  const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(5, g.sku) });
  await expect(dialog).toBeVisible();
  await activate(page, dialog.getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }));

  const heading = page.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('status').filter({ has: heading })).toContainText(ADJUST_TEXT.removedText(5, g.sku, REASONS.expired, 7, 7));
  const adjusts = (await ledgerOf(g.id)).filter((r) => r.movement_type === 'adjust');
  expect(adjusts).toHaveLength(1);
  expect(adjusts[0]).toMatchObject({ on_hand_delta: -5, on_hand_after: 7, reason_code: 'expired' });
  expect(await pointerEvents(page), 'no pointer event was needed').toBe(0);
});

test('A11Y-3 keyboard only: history filters (Type "Adjusted" + one IST day) and page 2; low stock "Show" filter', W, async ({ page }) => {
  await page.goto(paths.stockHistory(s.variants.hist.id));
  const type = main(page).getByLabel(HISTORY.type, { exact: true });
  await tabTo(page, type, 200);
  for (let i = 0; i < 6 && (await type.inputValue()) !== 'adjust'; i++) await page.keyboard.press('ArrowDown');
  await expect(type).toHaveValue('adjust');
  // Date inputs: focused with Tab, value set as typed text (fill sends no pointer event; the segment order of a
  // native date field depends on the browser locale, so the ISO value is entered directly).
  for (const label of [HISTORY.from, HISTORY.to]) {
    const field = main(page).getByLabel(label, { exact: true });
    await tabTo(page, field, 200);
    await field.fill('2026-12-21');
  }
  await activate(page, main(page).getByRole('button', { name: HISTORY.applyFilters, exact: true }));
  await expect(page).toHaveURL(/[?&]type=adjust\b/);
  await expect(page).toHaveURL(/[?&]from_date=2026-12-21\b/);
  const heads = await main(page).locator('tbody > tr h3').allTextContents();
  expect(heads.length).toBeGreaterThan(0);
  for (const h of heads) expect(h.trim().startsWith(`${MOVEMENT_TYPES.adjust} · `), h).toBe(true);

  await activate(page, main(page).getByRole('link', { name: HISTORY.clearFilters, exact: true }));
  await expect(page).not.toHaveURL(/[?&]type=/);
  await activate(page, main(page).getByRole('navigation', { name: 'Pagination' }).getByRole('link', { name: /Next/ }));
  await expect(page).toHaveURL(/[?&]page=2\b/);

  await page.goto(paths.lowStock);
  const show = main(page).getByLabel(LOW_STOCK.show, { exact: true });
  await tabTo(page, show, 200);
  for (let i = 0; i < 4 && (await show.inputValue()) !== 'out'; i++) await page.keyboard.press('ArrowDown');
  await expect(show).toHaveValue('out');
  await activate(page, main(page).getByRole('button', { name: LOW_STOCK.apply, exact: true }));
  await expect(page).toHaveURL(/[?&]show=out\b/);
  expect(await pointerEvents(page), 'no pointer event was needed').toBe(0);
});
