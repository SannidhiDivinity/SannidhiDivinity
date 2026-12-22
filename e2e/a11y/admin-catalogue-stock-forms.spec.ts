// 03b step 25 — A11Y-5 (labels and groups) and A11Y-6 (errors) on the adjust form, the price rule form and the
// history / low-stock filters, plus the SKU in every repeated name (Part B §2–§8, §12 A11Y-5, A11Y-6; Part C §2 rows
// A11Y-5, A11Y-6). @writes only: the forms are opened on seeded rows and the adjust form is submitted (refusals
// included: Part C §1, a validation bug would otherwise write on dev). Seeded rows live in inactive categories.
// Builder contracts (Part B §2 RadioGroup, §4, §5, §8):
//   * groups by role + accessible name: "Change", "Reason" (adjust), "Change type", "Direction" (rule form),
//     "Date range" (history); labels: "Quantity", "Note", "Percentage (%)", "Amount (₹)", "New price (₹)",
//     "Change MRP by the same rule", "Type", "From", "To", "Show", "Search", "Category", "Variant status";
//   * required radio groups: each radio `required` or `aria-required="true"` (or the fieldset aria-required);
//     each option hint is in its radio's accessible description (aria-describedby);
//   * empty adjust submit: ErrorSummary role="alert" "Fix 3 problems to continue" with 3 in-page links whose
//     targets are the first "Change" radio (or its group), "Quantity" and the first "Reason" radio (or its group);
//     focus on the first "Change" radio; every radio of both groups aria-invalid="true"; Quantity aria-invalid and
//     described by its error; each error shows text and an icon;
//   * reason Other without a note: the note error shows and the label reads "Note (required)".
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADJUST, ADJUST_TEXT, BULK, BULK_TEXT, HISTORY, LINKS, LOW_STOCK, REASON_HINTS, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { paths, seedStockScenario, type StockScenario } from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const main = (page: Page) => page.getByRole('main');
const group = (page: Page, name: string) => main(page).getByRole('group', { name, exact: true });

test.use({ storageState: storageStatePath('store_admin') });

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario();
});

/** The radio is required directly or through its fieldset. */
async function expectRequired(radio: Locator, label: string) {
  const req = await radio.evaluate((el) => {
    const input = el as HTMLInputElement;
    const fs = input.closest('fieldset');
    return input.required || input.getAttribute('aria-required') === 'true' || fs?.getAttribute('aria-required') === 'true';
  });
  expect(req, `${label} is required`).toBe(true);
}

/** Every error message referenced by aria-describedby of `control` (texts joined). */
async function describedText(control: Locator): Promise<string> {
  return control.evaluate((el) =>
    (el.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' '),
  );
}

test('A11Y-5 adjust form: groups "Change" and "Reason", labels "Quantity" and "Note", required radios, option hints described', W, async ({ page }) => {
  await page.goto(paths.adjust(s.variants.grl.id));
  const change = group(page, ADJUST.change);
  await expect(change).toBeVisible();
  for (const [name, hint] of [
    [ADJUST.remove, ADJUST.removeHint],
    [ADJUST.add, ADJUST.addHint],
  ] as const) {
    const radio = change.getByRole('radio', { name, exact: true });
    await expectRequired(radio, `"${name}"`);
    await expect(radio).toHaveAccessibleDescription(new RegExp(hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  await expect(main(page).getByLabel(ADJUST.quantity, { exact: true })).toBeVisible();
  await expect(main(page).getByRole('textbox', { name: /^Note/ })).toBeVisible();

  await change.getByRole('radio', { name: ADJUST.remove, exact: true }).check();
  const reason = group(page, ADJUST.reason);
  await expectRequired(reason.getByRole('radio').first(), 'the first reason');
  await expect(reason.getByRole('radio', { name: REASONS.count_correction, exact: true })).toHaveAccessibleDescription(new RegExp(REASON_HINTS.countCorrectionDown));
  await change.getByRole('radio', { name: ADJUST.add, exact: true }).check();
  await expect(reason.getByRole('radio', { name: REASONS.found, exact: true })).toHaveAccessibleDescription(new RegExp(REASON_HINTS.found));
  await expect(reason.getByRole('radio', { name: REASONS.count_correction, exact: true })).toHaveAccessibleDescription(new RegExp(REASON_HINTS.countCorrectionUp));
});

test('A11Y-6 adjust submitted empty: "Fix 3 problems to continue" links to Change, Quantity and Reason; focus on the first "Change" radio; aria-invalid + linked errors', W, async ({ page }) => {
  await page.goto(paths.adjust(s.variants.grl.id));
  await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
  const summary = page.getByRole('alert').filter({ hasText: ADJUST_TEXT.errorSummary(3) });
  await expect(summary).toBeVisible();
  const links = summary.getByRole('link');
  await expect(links).toHaveCount(3);
  const targets = await links.evaluateAll((as) =>
    as.map((a) => {
      const id = (a.getAttribute('href') ?? '').replace(/^#/, '');
      const el = document.getElementById(id);
      const fs = el?.closest('fieldset');
      const legend = fs?.querySelector('legend')?.textContent?.trim() ?? '';
      const label = el && 'labels' in el ? ((el as HTMLInputElement).labels?.[0]?.textContent ?? '').trim() : '';
      return { found: !!el, legend, label };
    }),
  );
  expect(targets.every((t) => t.found), 'every summary link points at an element on the page').toBe(true);
  expect(targets[0].legend.startsWith(ADJUST.change), 'first link → the Change group').toBe(true);
  expect(targets[1].label.startsWith(ADJUST.quantity), 'second link → Quantity').toBe(true);
  expect(targets[2].legend.startsWith(ADJUST.reason), 'third link → the Reason group').toBe(true);

  const change = group(page, ADJUST.change);
  await expect(change.getByRole('radio').first()).toBeFocused();
  for (const r of await change.getByRole('radio').all()) await expect(r).toHaveAttribute('aria-invalid', 'true');
  for (const r of await group(page, ADJUST.reason).getByRole('radio').all()) await expect(r).toHaveAttribute('aria-invalid', 'true');
  const qty = main(page).getByLabel(ADJUST.quantity, { exact: true });
  await expect(qty).toHaveAttribute('aria-invalid', 'true');
  expect(await describedText(qty), 'Quantity is described by its error').toMatch(/Enter how many to (remove|add)\./);
  await expect(change).toContainText(ADJUST.chooseChange);
  await expect(group(page, ADJUST.reason)).toContainText(ADJUST.chooseReason);
  // each field error has text and an icon
  for (const text of [ADJUST.chooseChange, ADJUST.chooseReason]) {
    const err = main(page).getByText(text, { exact: true }).locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]');
    expect(await err.locator('svg').count(), `"${text}" has an icon`).toBeGreaterThan(0);
  }
});

test('A11Y-6 reason "Other" without a note: the note error shows, the label reads "Note (required)"', W, async ({ page }) => {
  await page.goto(paths.adjust(s.variants.grl.id));
  await group(page, ADJUST.change).getByRole('radio', { name: ADJUST.remove, exact: true }).check();
  await main(page).getByLabel(ADJUST.quantity, { exact: true }).fill('1');
  await group(page, ADJUST.reason).getByRole('radio', { name: REASONS.other, exact: true }).check();
  const note = main(page).getByRole('textbox', { name: ADJUST.noteRequired });
  await expect(note).toBeVisible();
  await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
  await expect(note).toHaveAttribute('aria-invalid', 'true');
  expect(await describedText(note)).toContain(ADJUST.otherNote);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('A11Y-5 price rule form: groups "Change type" / "Direction", labels per type, MRP checkbox, step 1 labels', W, async ({ page }) => {
  await page.goto(`${paths.prices}?category=${s.bulkCategory.id}`);
  for (const label of ['Search', 'Category', BULK.variantStatus]) await expect(main(page).getByLabel(label, { exact: true })).toBeVisible();
  const type = group(page, BULK.changeType);
  await expectRequired(type.getByRole('radio').first(), 'the first change type');
  await type.getByRole('radio', { name: BULK.byPercent, exact: true }).check();
  await expect(group(page, BULK.direction)).toBeVisible();
  await expect(main(page).getByLabel(BULK.percent, { exact: true })).toBeVisible();
  await expect(main(page).getByRole('checkbox', { name: BULK.applyToMrp, exact: true })).toBeVisible();
  await type.getByRole('radio', { name: BULK.byRupees, exact: true }).check();
  await expect(main(page).getByLabel(BULK.amount, { exact: true })).toBeVisible();
  await type.getByRole('radio', { name: BULK.setTo, exact: true }).check();
  await expect(main(page).getByLabel(BULK.newPrice, { exact: true })).toBeVisible();
  await expect(main(page).getByRole('checkbox', { name: BULK.applyToMrp, exact: true })).toHaveCount(0);
});

test('A11Y-5 history filters: "Type", group "Date range" with "From" / "To"; low stock: "Show"', W, async ({ page }) => {
  await page.goto(paths.stockHistory(s.variants.hist.id));
  await expect(main(page).getByLabel(HISTORY.type, { exact: true })).toBeVisible();
  const range = group(page, HISTORY.dateRange);
  await expect(range).toBeVisible();
  await expect(range.getByLabel(HISTORY.from, { exact: true })).toBeVisible();
  await expect(range.getByLabel(HISTORY.to, { exact: true })).toBeVisible();
  await page.goto(paths.lowStock);
  await expect(main(page).getByLabel(LOW_STOCK.show, { exact: true })).toBeVisible();
});

test('A11Y-5 repeated names carry the SKU: "Include {SKU}", "Adjust stock for {SKU}", "Stock history for {SKU}", "Change low-stock alert for {SKU}"', W, async ({ page }) => {
  await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
  for (const b of s.bulk.all) await expect(main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(b.sku), exact: true })).toHaveCount(1);
  const v = s.variants.res;
  await page.goto(`${paths.inventory}?q=${encodeURIComponent(v.sku)}`);
  await expect(main(page).getByRole('link', { name: LINKS.adjustName(v.sku), exact: true })).toHaveCount(1);
  await expect(main(page).getByRole('link', { name: LINKS.historyName(v.sku), exact: true })).toHaveCount(1);
  // the low-stock page that lists RES, paged by URL (parallel seeds add rows ahead of it)
  let found = false;
  for (let n = 1; n <= 400 && !found; n++) {
    await page.goto(`${paths.lowStock}?show=low${n > 1 ? `&page=${n}` : ''}`);
    found = (await main(page).getByRole('link', { name: LINKS.changeAlertName(v.sku), exact: true }).count()) === 1;
    if (!found && (await main(page).getByRole('link', { name: /^Adjust stock for / }).count()) < 25) break;
  }
  expect(found, '"Change low-stock alert for {SKU}" on the low-stock page listing RES').toBe(true);
});
