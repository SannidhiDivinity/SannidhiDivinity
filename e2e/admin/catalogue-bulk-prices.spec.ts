// 03b steps 21–22 — bulk price update end to end (spec Part A AC-17–AC-24, FR-4, FR-5, NFR-S4; Part B §8; A11Y-10,
// A11Y-11; D4–D6; G7). @writes only: every test seeds a fresh scenario (tests/fixtures/admin-stock.ts: an INACTIVE
// category `e2e3b-<run>-bulk` + sub-category with the 12 bulk variants, invented data, ≤ 500 rows) and builds
// previews / applies on those rows only, so it runs on ephemeral stacks only (zero growth; never hosted). Selections
// are isolated by the run's own category id (or its SKU prefix), so rows other parallel tests add never match.
// The hosted-safe view (no rule params) is catalogue-bulk-prices-readonly.spec.ts. The product History batch line
// (AC-23 on screen, Part B §9) is the "step 23" describe at the end of this file.
//
// The 12 bulk variants at +10 % (tests/fixtures/admin-stock.ts BULK_VARIANTS; rounding to whole rupees, halves up):
//   BA1 ₹100 / MRP ₹105 → ₹110 > MRP: PRICE_ABOVE_MRP ("Problem") unless MRP is ticked (MRP → ₹116)
//   BA2 ₹1 / MRP ₹2     → ₹1.10 → ₹1: "No change"
//   BB5 inactive variant → repriced (D6); BS1, BS2 in the sub-category; the other 8 plain → 10 rows "Will change".
//
// Builder contract: unit tests PriceRuleForm / PricePreview / BatchProblems / bulk-prices-page (file headers) plus:
//   * Preview rows are `tbody > tr` with the checkbox "Include {SKU}" (desktop table, cards below 1024 px).
//   * "Preview changes" navigates (GET) to /admin/catalogue/prices?<filters>&mode=…&direction=…&value=…[&mrp=1]; the
//     new page focuses the h2 "Preview".
//   * The apply request is the server action applyBulkPricesAction with FormData fields mode, direction, value,
//     applyToMrp, row (repeated "{id}:{oldPrice}:{oldMrp}"), idempotencyKey (React 19 sends them as `_<n>_<field>`).
// Pitfalls handled (03a lessons): alerts are always filtered by text (Next's route announcer is also role="alert");
// DB reads are polled; toasts are not used for these results.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BULK_VARIANTS, plusPercentRounded } from '../../tests/fixtures/admin-stock';
import { messages } from '../../src/lib/i18n/messages/en';
import { SA_EMAIL } from '../../tests/fixtures/admin-stock';
import { BATCH_LINE, BULK, BULK_ERRORS, BULK_TEXT, H1 } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import {
  actionErrorCode,
  actionFieldValue,
  batchAudit,
  captureAction,
  paths,
  replayAction,
  seedBulkTooMany,
  seedStockScenario,
  setPriceViaSql,
  sql,
  type StockScenario,
} from '../helpers/admin-catalogue';
import { storageClientAs } from '../helpers/admin-images';
import { rupees } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
type Code = (typeof BULK_VARIANTS)[number]['code'];
type Rule = { mode: 'percent' | 'amount' | 'set'; direction?: 'up' | 'down'; value: string; mrp?: boolean };
const PLUS_10: Rule = { mode: 'percent', direction: 'up', value: '10' };

let s: StockScenario;
// The 03a audit triggers log the seed's own inserts (one product_variant.created per bulk variant = 12 rows) and any
// setup write such as setPriceViaSql. auditCountOf() therefore counts only entries on the run's bulk variants written
// after the last markAudit(): taken after seeding here, and again after any in-test setup write. audit_log is
// append-only and the ids are this run's own, so "0 since the mark" proves the action under test wrote no entry.
let auditMark = 0;
test.beforeEach(async () => {
  s = await seedStockScenario();
  await markAudit();
});
test.use({ storageState: storageStatePath('store_admin') });

const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];
const CHANGED_AT_10: Code[] = ['BA3', 'BA4', 'BA5', 'BB1', 'BB2', 'BB3', 'BB4', 'BB5', 'BS1', 'BS2'];
const bulkIds = () => s.bulk.all.map((x) => x.id);

const main = (page: Page) => page.getByRole('main');
const group = (page: Page, name: string) => main(page).getByRole('group', { name, exact: true });
const statusLine = (page: Page) => main(page).getByRole('status').filter({ hasText: /variants? match/ });
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const include = (page: Page, code: Code) => main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v(code).sku), exact: true });
const rowOf = (page: Page, code: Code) => include(page, code).locator('xpath=ancestor::tr[1]');
const applyButtons = (page: Page, n: number) => main(page).getByRole('button', { name: BULK_TEXT.apply(n), exact: true });
const keyField = (page: Page) => page.locator('input[type="hidden"][name="idempotencyKey"]');
const resultBox = (page: Page) => page.getByRole('status').filter({ has: page.getByRole('heading', { name: BULK.pricesUpdated }) });
const previewH2 = (page: Page) => main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true });

function previewUrl(rule: Rule, filter: Record<string, string> = { category: s.bulkCategory.id }): string {
  const p = new URLSearchParams(filter);
  p.set('mode', rule.mode);
  if (rule.direction) p.set('direction', rule.direction);
  p.set('value', rule.value);
  if (rule.mrp) p.set('mrp', '1');
  return `${paths.prices}?${p.toString()}`;
}

async function openPreview(page: Page, rule: Rule = PLUS_10, filter?: Record<string, string>) {
  const res = await page.goto(previewUrl(rule, filter));
  expect(res?.status()).toBe(200);
  await expect(previewH2(page)).toBeVisible();
}

type PriceRow = { id: string; price_paise: number; mrp_paise: number; updated_at: string };
async function prices(ids: string[] = bulkIds()): Promise<Map<string, PriceRow>> {
  const rows = await sql<PriceRow>(
    'select id, price_paise::int as price_paise, mrp_paise::int as mrp_paise, updated_at::text from public.product_variants where id = any($1::uuid[])',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}
async function batchIdsOf(ids: string[] = bulkIds()): Promise<string[]> {
  const rows = await sql<{ b: string }>(
    `select distinct details->>'batch_id' as b from public.audit_log where entity_id = any($1::uuid[]) and details ? 'batch_id'`,
    [ids],
  );
  return rows.map((r) => r.b);
}
async function auditTotalOf(ids: string[] = bulkIds()): Promise<number> {
  const rows = await sql<{ n: string }>('select count(*)::text as n from public.audit_log where entity_id = any($1::uuid[])', [ids]);
  return Number(rows[0]?.n ?? 0);
}
/** Snapshot the bulk variants' audit count after setup; auditCountOf() then counts only entries written since. */
async function markAudit(): Promise<void> {
  auditMark = await auditTotalOf();
}
/** Audit entries on the run's bulk variants written since the last markAudit() (setup and seed excluded). */
async function auditCountOf(): Promise<number> {
  return (await auditTotalOf()) - auditMark;
}

async function openConfirm(page: Page, n: number): Promise<Locator> {
  await applyButtons(page, n).first().click();
  const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(n) });
  await expect(dialog).toBeVisible();
  return dialog;
}
const confirmButton = (dialog: Locator) => dialog.getByRole('button', { name: BULK.applyNewPrices, exact: true });

// --------------------------------------------------------------------------------------------- step 21: selection
test.describe('step 1 "Choose variants" (AC-17, G2)', () => {
  test('AC-17 a category includes its sub-category: "12 variants match." and the first product names', W, async ({ page }) => {
    await page.goto(paths.prices);
    const form = main(page).getByRole('search', { name: BULK.chooseVariants });
    await form.getByLabel('Category', { exact: true }).selectOption(s.bulkCategory.id);
    await Promise.all([page.waitForURL(/[?&]category=/), form.getByRole('button', { name: BULK.findVariants, exact: true }).click()]);
    expect(new URL(page.url()).searchParams.get('category')).toBe(s.bulkCategory.id);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(12));
    await expect(statusLine(page)).toContainText(BULK_TEXT.including([s.products.alpha.name, s.products.beta.name, s.products.gamma.name]));
    await expect(previewH2(page)).toHaveCount(0);
  });

  test('AC-17 the sub-category alone, variant status and an SKU prefix narrow the count', W, async ({ page }) => {
    await page.goto(`${paths.prices}?category=${s.bulkSubCategory.id}`);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(2));
    await expect(statusLine(page)).toContainText(BULK_TEXT.including([s.products.gamma.name]));
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&status=inactive`);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(1));
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&status=active`);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(11));
    await page.goto(`${paths.prices}?q=${encodeURIComponent(`${s.skuPrefix}BB`)}`);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(5));
    await expect(statusLine(page)).toContainText(BULK_TEXT.including([s.products.beta.name]));
  });

  test('AC-17 0 matches: "No variants match", "Clear search and filters" goes back to the bare page', W, async ({ page }) => {
    await page.goto(`${paths.prices}?q=${encodeURIComponent(`${s.skuPrefix}ZZZ`)}`);
    await expect(main(page)).toContainText(BULK.noMatchTitle);
    await expect(main(page)).toContainText(BULK.noMatchText);
    await expect(main(page).getByRole('link', { name: BULK.clearSearch, exact: true })).toHaveAttribute('href', paths.prices);
  });

  test('AC-17 over 500: the count and the narrow-the-search line; with a rule, the over-limit alert and no preview', W, async ({ page }) => {
    const many = await seedBulkTooMany();
    await page.goto(`${paths.prices}?category=${many.category.id}`);
    await expect(statusLine(page)).toContainText(BULK_TEXT.matches(501));
    await expect(main(page)).toContainText(BULK.over500);
    await page.goto(previewUrl(PLUS_10, { category: many.category.id }));
    await expect(main(page)).toContainText(BULK_TEXT.overLimit(501));
    await expect(previewH2(page)).toHaveCount(0);
    await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(0);
    const untouched = await sql<{ n: string }>(
      `select count(*)::text as n from public.product_variants where sku like $1 and price_paise <> 10000`,
      [`${many.skuPrefix}%`],
    );
    expect(Number(untouched[0].n)).toBe(0);
  });
});

// --------------------------------------------------------------------------------------------- step 21: the rule
test.describe('step 2 "Choose the change" (AC-18, AC-19, FR-4, P4)', () => {
  test('FR-4 "Preview changes" is a GET: the rule goes into the URL with the step 1 filters; the preview h2 takes focus', W, async ({ page }) => {
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}`);
    await group(page, BULK.changeType).getByRole('radio', { name: BULK.byPercent, exact: true }).check();
    await group(page, BULK.direction).getByRole('radio', { name: BULK.increase, exact: true }).check();
    await main(page).getByLabel(BULK.percent, { exact: true }).fill('10');
    await Promise.all([page.waitForURL(/[?&]mode=percent/), main(page).getByRole('button', { name: BULK.previewChanges, exact: true }).click()]);
    const url = new URL(page.url());
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ category: s.bulkCategory.id, mode: 'percent', direction: 'up', value: '10' });
    expect(url.searchParams.has('mrp')).toBe(false);
    await expect(previewH2(page)).toBeFocused();
    await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(12);
  });

  test('Part B §8.2 client validation: errors in Part B words, ErrorSummary for two, no navigation, focus on the first', W, async ({ page }) => {
    await page.goto(`${paths.prices}?category=${s.bulkCategory.id}`);
    const before = page.url();
    await group(page, BULK.changeType).getByRole('radio', { name: BULK.byPercent, exact: true }).check();
    await main(page).getByRole('button', { name: BULK.previewChanges, exact: true }).click();
    await expect(alertWith(page, BULK_TEXT.errorSummary(2))).toBeVisible();
    await expect(main(page)).toContainText(BULK_ERRORS.chooseDirection);
    await expect(main(page)).toContainText(BULK_ERRORS.percentUp);
    await expect(group(page, BULK.direction).getByRole('radio').first()).toBeFocused();
    expect(page.url()).toBe(before);
    await group(page, BULK.direction).getByRole('radio', { name: BULK.decrease, exact: true }).check();
    await main(page).getByLabel(BULK.percent, { exact: true }).fill('95');
    await main(page).getByRole('button', { name: BULK.previewChanges, exact: true }).click();
    await expect(main(page).getByLabel(BULK.percent, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(main(page)).toContainText(BULK_ERRORS.percentDown);
    await expect(main(page).getByLabel(BULK.percent, { exact: true })).toBeFocused();
    expect(page.url()).toBe(before);
    await expect(main(page)).not.toContainText(BULK_ERRORS.generic);
  });

  test('FR-4 / builder open item: without JavaScript a preview URL renders the preview, a bad rule the Part B sentence', W, async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: storageStatePath('store_admin') });
    const page = await ctx.newPage();
    try {
      await page.goto(previewUrl(PLUS_10));
      await expect(previewH2(page)).toBeVisible();
      await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(12);
      await expect(rowOf(page, 'BB1')).toContainText(rupees(plusPercentRounded(v('BB1').pricePaise, 10)));

      await page.goto(previewUrl({ mode: 'percent', direction: 'down', value: '95' }));
      await expect(main(page)).toContainText(BULK_ERRORS.percentDown);
      await expect(main(page).locator('input[name="value"][aria-invalid="true"]')).toHaveCount(1);
      await expect(main(page)).not.toContainText(BULK_ERRORS.generic);
      await expect(previewH2(page)).toHaveCount(0);

      await page.goto(previewUrl({ mode: 'amount', value: '49.50' }));
      await expect(main(page)).toContainText(BULK_ERRORS.chooseDirection);
      await expect(main(page)).toContainText(BULK_ERRORS.wholeRupees);
      await expect(main(page)).toContainText(BULK_TEXT.errorSummary(2));
      await expect(main(page)).not.toContainText(BULK_ERRORS.generic);

      await page.goto(previewUrl({ mode: 'set', value: '10,00,001' }));
      await expect(main(page)).toContainText(BULK_ERRORS.setPrice);
      await expect(previewH2(page)).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});

// --------------------------------------------------------------------------------------------- step 22: preview
test.describe('step 3 "Preview" (AC-17–AC-20)', () => {
  test('AC-18 / AC-20 server prices rounded to whole rupees, the problem row first, counts and row results', W, async ({ page }) => {
    await openPreview(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.prices);
    const firstRow = main(page).locator('tbody tr').first();
    await expect(firstRow.getByRole('checkbox')).toHaveAccessibleName(BULK_TEXT.includeName(v('BA1').sku));
    await expect(main(page).getByRole('status').filter({ hasText: BULK_TEXT.ruleWordsExample })).toContainText(BULK_TEXT.counts(10, 1, 1));
    await expect(alertWith(page, BULK_TEXT.problemsTitle(1))).toContainText(BULK_TEXT.rowError.PRICE_ABOVE_MRP(v('BA1').sku, '₹110', '₹105'));
    await expect(rowOf(page, 'BA1')).toContainText(BULK_TEXT.problem(BULK_TEXT.rowError.PRICE_ABOVE_MRP(v('BA1').sku, '₹110', '₹105')));
    await expect(rowOf(page, 'BA2')).toContainText(BULK.noChange);
    for (const code of CHANGED_AT_10) {
      const row = rowOf(page, code);
      await expect(row).toContainText(BULK.willChange);
      await expect(row).toContainText(rupees(plusPercentRounded(v(code).pricePaise, 10)));
      await expect(row).toContainText(`${rupees(v(code).mrpPaise)} (unchanged)`);
    }
    await expect(rowOf(page, 'BB5')).toContainText('Inactive');
    await expect(applyButtons(page, 12)).toHaveCount(2);
    expect(await auditCountOf()).toBe(0); // AC-17 preview writes nothing
  });

  test('AC-19 / D4 "Change MRP by the same rule": MRP old → new and the MRP-break row becomes valid', W, async ({ page }) => {
    await openPreview(page, { ...PLUS_10, mrp: true });
    await expect(main(page).getByRole('status').filter({ hasText: BULK_TEXT.counts(11, 1, 0) })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: "can't take this change" })).toHaveCount(0);
    await expect(rowOf(page, 'BA1')).toContainText('₹116');
    await expect(rowOf(page, 'BA1')).not.toContainText('(unchanged)');
    const dialog = await openConfirm(page, 12);
    await confirmButton(dialog).click();
    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(11));
    await expect.poll(async () => (await prices()).get(v('BA1').id)?.mrp_paise).toBe(11600);
    const after = await prices();
    for (const b of BULK_VARIANTS) {
      if (b.code === 'BA2') continue;
      expect(after.get(v(b.code).id)).toMatchObject({ price_paise: plusPercentRounded(b.pricePaise, 10), mrp_paise: plusPercentRounded(b.mrpPaise, 10) });
    }
    expect(after.get(v('BA2').id)).toMatchObject({ price_paise: 100, mrp_paise: 200 });
    const [batch] = await batchIdsOf();
    const audit = await batchAudit(batch);
    expect(audit).toHaveLength(11);
    for (const a of audit) expect(a.details.batch_rule).toEqual({ mode: 'percent', value: 1000, apply_to_mrp: true });
  });

  test('Part B §8.3 counts follow the ticks; Include none / all; Show "Problems only"', W, async ({ page }) => {
    await openPreview(page);
    const summary = main(page).getByRole('status').filter({ hasText: BULK_TEXT.ruleWordsExample });
    await include(page, 'BB1').uncheck();
    await expect(summary).toContainText(BULK_TEXT.counts(9, 1, 1));
    await expect(rowOf(page, 'BB1')).toContainText(BULK.notIncluded);
    await main(page).getByRole('button', { name: BULK.includeNone, exact: true }).click();
    await expect(summary).toContainText(BULK_TEXT.counts(0, 0, 0));
    await main(page).getByRole('button', { name: BULK.includeAll, exact: true }).click();
    await expect(summary).toContainText(BULK_TEXT.counts(10, 1, 1));
    await main(page).getByLabel(BULK_TEXT.show, { exact: true }).selectOption({ label: 'Problems only' });
    await expect(main(page).locator('tbody tr:visible')).toHaveCount(1);
    await expect(summary).toContainText(BULK_TEXT.counts(10, 1, 1));
    expect(await auditCountOf()).toBe(0);
  });
});

// --------------------------------------------------------------------------------------------- step 22: apply
test.describe('apply (AC-21–AC-24, A11Y-10, A11Y-11, FR-5)', () => {
  test('A11Y-11 / AC-21 two included problem rows: no dialog, BatchProblems names both, its link focuses the row; nothing changes', W, async ({ page }) => {
    await setPriceViaSql(v('BA3').id, 29000, 30000); // +10 % → ₹319 > MRP ₹300
    await markAudit(); // the setup update above is audited (03a trigger); only what follows must write nothing
    await openPreview(page);
    const before = await prices();
    await applyButtons(page, 12).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const box = alertWith(page, BULK_TEXT.problemsTitle(2));
    await expect(box).toContainText(BULK_TEXT.rowError.PRICE_ABOVE_MRP(v('BA1').sku, '₹110', '₹105'));
    await expect(box).toContainText(BULK_TEXT.rowError.PRICE_ABOVE_MRP(v('BA3').sku, '₹319', '₹300'));
    await expect.poll(() => box.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await box.getByRole('link', { name: new RegExp(`^${v('BA3').sku}:`) }).click();
    await expect(include(page, 'BA3')).toBeFocused();
    await page.waitForTimeout(500);
    expect(await prices()).toEqual(before);
    expect(await auditCountOf()).toBe(0);
  });

  test('Part B §8.3 nothing would change: "No prices would change. …", no dialog, nothing written', W, async ({ page }) => {
    await openPreview(page);
    await main(page).getByRole('button', { name: BULK.includeNone, exact: true }).click();
    await include(page, 'BA2').check(); // the one "No change" row
    await applyButtons(page, 1).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(alertWith(page, BULK.noPricesWouldChange)).toBeVisible();
    await expect(applyButtons(page, 1).first()).toBeFocused();
    expect(await auditCountOf()).toBe(0);
  });

  test('AC-21 / AC-23 / A11Y-10 untick the problem, double-click confirm: one batch, one audit entry per changed variant', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await expect(main(page).getByRole('status').filter({ hasText: BULK_TEXT.ruleWordsExample })).toContainText(BULK_TEXT.counts(10, 1, 0));
    const dialog = await openConfirm(page, 11);
    await expect(dialog).toContainText(BULK_TEXT.ruleWordsExample);
    await expect(dialog).toContainText(BULK_TEXT.together(11));
    await expect(dialog).toContainText(BULK_TEXT.customers);
    await expect(dialog).toContainText(BULK_TEXT.inactive(1));
    await confirmButton(dialog).dblclick();

    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
    await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeFocused();
    await expect(resultBox(page)).toContainText(BULK.inHistory);
    await expect(resultBox(page)).not.toContainText(BULK.replayed);

    await expect.poll(() => batchIdsOf()).toHaveLength(1);
    const [batch] = await batchIdsOf();
    await expect(resultBox(page)).toContainText(`${BULK_TEXT.reference}`);
    await expect(resultBox(page).locator('code, .font-mono').filter({ hasText: batch.slice(0, 8) })).toHaveCount(1);

    const audit = await batchAudit(batch);
    expect(audit.map((a) => a.entity_id).sort()).toEqual(CHANGED_AT_10.map((c) => v(c).id).sort());
    for (const a of audit) {
      const b = BULK_VARIANTS.find((x) => v(x.code).id === a.entity_id)!;
      expect(a).toMatchObject({ action: 'product_variant.updated', actor_id: s.saId, entity_type: 'product_variants' });
      expect(a.details).toMatchObject({
        batch_id: batch,
        batch_rule: { mode: 'percent', value: 1000, apply_to_mrp: false },
        changes: { price_paise: { old: b.pricePaise, new: plusPercentRounded(b.pricePaise, 10) } },
      });
      expect(Object.keys((a.details as { changes: object }).changes)).toEqual(['price_paise']);
    }
    const after = await prices();
    for (const b of BULK_VARIANTS) {
      const want = CHANGED_AT_10.includes(b.code) ? plusPercentRounded(b.pricePaise, 10) : b.pricePaise;
      expect(after.get(v(b.code).id), b.code).toMatchObject({ price_paise: want, mrp_paise: b.mrpPaise });
    }
    await expect(main(page).getByRole('checkbox', { name: /^Include / })).toHaveCount(0);
    const back = new URL((await resultBox(page).getByRole('link', { name: BULK.backToProducts }).getAttribute('href')) ?? '', 'http://placeholder.test');
    expect(back.pathname).toBe(paths.products);
    expect(back.searchParams.get('category')).toBe(s.bulkCategory.id);
  });

  test('A11Y-10 / AC-24 / FR-5 a lost response, "Try again" with the same key: one batch; a replay writes nothing; a new page has a new key', W, async ({ page }) => {
    await openPreview(page);
    const key = await keyField(page).inputValue();
    await include(page, 'BA1').uncheck();
    const dialog = await openConfirm(page, 11);
    const captured = await captureAction(page, () => confirmButton(dialog).click(), { abort: true });
    expect(actionFieldValue(captured.body, 'idempotencyKey')).toBe(key);
    const box = alertWith(page, BULK_TEXT.unconfirmed);
    await expect(box).toBeVisible();
    expect(await auditCountOf()).toBe(0);
    await box.getByRole('button', { name: BULK_TEXT.tryAgain, exact: true }).click();
    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
    await expect.poll(() => auditCountOf()).toBe(10);
    expect(await batchIdsOf()).toHaveLength(1);

    // the aborted request never ran; sending it now is a replay of the same batch (AC-24)
    const replay = await replayAction(page.request, captured);
    expect(actionErrorCode(replay.text)).toBeNull();
    await page.waitForTimeout(500);
    expect(await auditCountOf()).toBe(10);
    expect(await batchIdsOf()).toHaveLength(1);

    await resultBox(page).getByRole('link', { name: BULK.startAnother }).click();
    await page.waitForURL((u) => u.pathname === paths.prices && !u.searchParams.has('mode'));
    expect(new URL(page.url()).searchParams.get('category')).toBe(s.bulkCategory.id);
    await openPreview(page, { mode: 'amount', direction: 'up', value: '5' });
    expect(await keyField(page).inputValue()).not.toBe(key);
  });

  test('A11Y-11 / AC-21 server-side BULK_PRICE_INVALID: "No prices were changed" names the SKU; 0 prices, 0 audit entries', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck(); // the client sends 11 valid rows ...
    const dialog = await openConfirm(page, 11);
    const ba1 = `${v('BA1').id}:${v('BA1').pricePaise}:${v('BA1').mrpPaise}`;
    const ba2 = `${v('BA2').id}:${v('BA2').pricePaise}:${v('BA2').mrpPaise}`;
    // ... and the request is rewritten in flight so the server receives BA1 (invalid at +10 %) instead of BA2: the
    // server's own all-or-nothing check must refuse the batch (a price change after preview would be PRICES_CHANGED,
    // which the database checks first, so it cannot produce this refusal).
    await page.route('**/*', async (route) => {
      const req = route.request();
      const body = req.postDataBuffer()?.toString('latin1') ?? '';
      if (req.method() === 'POST' && req.headers()['next-action'] && body.includes(ba2)) {
        return route.continue({ postData: Buffer.from(body.replace(ba2, ba1), 'latin1') });
      }
      return route.continue();
    });
    const before = await prices();
    await confirmButton(dialog).click();
    const box = alertWith(page, BULK.noPricesChanged);
    await expect(box).toBeVisible();
    await expect(box).toContainText(BULK_TEXT.invalidText(1));
    await expect(box).toContainText(v('BA1').sku);
    await expect.poll(() => box.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.unroute('**/*');
    await page.waitForTimeout(500);
    expect(await prices()).toEqual(before);
    expect(await auditCountOf()).toBe(0);
  });

  test('Part B §8 "Leaving with a preview": an in-app link asks "Leave without applying?"; Stay keeps the preview', W, async ({ page }) => {
    await openPreview(page);
    await page.getByRole('navigation', { name: 'Catalogue sections' }).getByRole('link', { name: 'Products', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: BULK.leaveTitle });
    await expect(dialog).toContainText(BULK.leaveBody);
    await dialog.getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('mode')).toBe('percent');
    await expect(previewH2(page)).toBeVisible();
  });

  test('NFR-S4 / G7 the batch marker cannot be set over REST: POST /rest/v1/rpc/set_config as the store admin is refused', W, async () => {
    const client = await storageClientAs('store_admin');
    const { error } = await client.rpc('set_config', { setting_name: 'sannidhi.price_batch', new_value: '00000000-0000-4000-8000-000000000b01', is_local: true });
    expect(error, 'PostgREST must not expose set_config').not.toBeNull();
    expect(await auditCountOf()).toBe(0);
  });
});


// --------------------------------------------------------------------------------------------- step 23: History
// Builder contract (unit: tests/unit/server/product-history-batch.test.ts, AuditList-batch.test.tsx): each entry of
// the product History page (`main ol > li`) written by a batch shows the second line "Bulk price update · ref
// {first 8 of batch_id}" with the ref in <code> / .font-mono; other entries show no such line. Selection is this
// run's beta product only (BB1–BB5 all change at +10 %), so rows written by parallel tests never appear here.
test.describe('step 23 product History batch line (AC-23 on screen, Part B §9)', () => {
  const hist = messages.adminCatalogue.history;
  const BETA: Code[] = ['BB1', 'BB2', 'BB3', 'BB4', 'BB5'];

  test('AC-23 / Part B §9 after an apply, History shows each batch entry with "Bulk price update · ref {8}"; a later single edit has no batch line', W, async ({ page }) => {
    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await confirmButton(await openConfirm(page, 11)).click();
    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
    await expect.poll(() => batchIdsOf()).toHaveLength(1);
    const [batch] = await batchIdsOf();
    const ref = batch.slice(0, 8);
    const betaAudit = (await batchAudit(batch)).filter((a) => (a.details as { product_id?: string }).product_id === s.products.beta.id);
    expect(betaAudit.map((a) => a.entity_id).sort()).toEqual(BETA.map((c) => v(c).id).sort());

    const res = await page.goto(paths.history(s.products.beta.id));
    expect(res?.status()).toBe(200);
    const entries = main(page).locator('ol > li');
    const batchEntries = entries.filter({ hasText: BATCH_LINE(ref) });
    await expect(batchEntries).toHaveCount(BETA.length);
    for (const code of BETA) {
      const sku = v(code).sku;
      const entry = batchEntries.filter({ hasText: `${hist.price(sku)} ` });
      await expect(entry, code).toHaveCount(1);
      await expect(entry).toContainText(rupees(v(code).pricePaise));
      await expect(entry).toContainText(rupees(plusPercentRounded(v(code).pricePaise, 10)));
      await expect(entry).toContainText(SA_EMAIL);
      await expect(entry.locator('code, .font-mono').filter({ hasText: new RegExp(`^\\s*${ref}\\s*$`) })).toHaveCount(1);
    }
    await expect(main(page)).not.toContainText(batch); // the full id is never shown
    await expect(entries.filter({ hasText: 'Bulk price update' })).toHaveCount(BETA.length);

    // a single edit by the same SA (PostgREST, the 03a single-edit path's table write) → newest entry, no batch line
    const bb1 = v('BB1');
    const single = plusPercentRounded(bb1.pricePaise, 10) + 100;
    const client = await storageClientAs('store_admin');
    const { error } = await client.from('product_variants').update({ price_paise: single }).eq('id', bb1.id);
    expect(error).toBeNull();
    await page.reload();
    const newest = entries.first();
    await expect(newest).toContainText(`${hist.price(bb1.sku)} `);
    await expect(newest).toContainText(rupees(single));
    await expect(newest).toContainText(SA_EMAIL);
    await expect(newest).not.toContainText('Bulk price update');
    await expect(entries.filter({ hasText: 'Bulk price update' })).toHaveCount(BETA.length);
    // alpha: only its 3 changed variants carry the batch line (BA1 was unticked, BA2 had "No change")
    await page.goto(paths.history(s.products.alpha.id));
    await expect(main(page).locator('ol > li').filter({ hasText: BATCH_LINE(ref) })).toHaveCount(3);
    const alphaBatch = main(page).locator('ol > li').filter({ hasText: BATCH_LINE(ref) });
    for (const code of ['BA1', 'BA2'] as const) await expect(alphaBatch.filter({ hasText: `${hist.price(v(code).sku)} ` }), code).toHaveCount(0);
  });
});
