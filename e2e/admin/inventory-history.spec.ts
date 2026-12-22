// 03b step 20 — stock history page (spec Part A AC-8, AC-9, AC-10, AC-34, NFR-S5; Part B §5, §10; A11Y-19; D3).
// Two parts:
//   1. hosted-safe (no tag): GET-only visits as the fixed fixture SA / IO on the 02 fixture variant SAM-TUR-100G
//      (seed receive + seed reserve, both with actor null → "System"); navigation by link or URL (`?type=`), never a
//      form submit; structure and fixture facts only, never totals.
//   2. @writes: a seeded scenario (tests/fixtures/admin-stock.ts) with the HIST variant's 30 ledger rows of all four
//      types over 3 IST dates (histPlan): 25 + 5 paging, order, actors, filters through the form, empty states.
// Builder contract (also in plan.md, tester entry "steps 19–20 tests"):
//   * Page order (Part B §5): header (VariantSummary + VariantStockFigures) → variant stock nav (History current) →
//     filter form (GET, role="search", aria-label "Filter stock history": Select "Type" with options All types ·
//     Received · Adjusted · Reserved for an order · Released → URL `type`; fieldset "Date range" with date inputs
//     "From" / "To" → URL `from_date` / `to_date`; button "Apply filters"; link "Clear filters" only when a filter is
//     set) → summary "Showing {a}–{b} of {n} change(s)" in role="status" → MovementList (one <table>, rows =
//     tbody > tr, unit contract in MovementList.test.tsx) → AdminPagination (nav "Pagination", "Next"/"Previous"
//     links keeping every filter param and `from`).
//   * Inverted range with JS: the "To" input gets aria-invalid + "The 'To' date must be on or after the 'From'
//     date." and the URL does not change (no navigation). Without JS / crafted URL: the server drops both dates.
//   * Empty (no movements at all): h2 "No stock changes yet", text, link "Receive stock" (`from` kept); no results:
//     h2 "No changes match these filters", "Try another type or a wider date range.", "Clear filters".
import { expect, test, type Locator, type Page } from '@playwright/test';
import { HIST_DATES, SA_EMAIL, type HistRow } from '../../tests/fixtures/admin-stock';
import { H1, HISTORY, HISTORY_TEXT, istWhen, LINKS, MOVEMENT_TYPES, REASONS, SIGNED, STOCK_NAV, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { drift, MISSING_ID, paths, seedStockScenario, variantIdFromInventory, type StockScenario } from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const TUR = 'SAM-TUR-100G';
const PAGE_SIZE = 25;

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => main(page).getByRole('table').locator('tbody > tr');
const rowHeadings = (page: Page) => rows(page).locator('h3').allTextContents().then((t) => t.map((s) => s.replace(/\s+/g, ' ').trim()));
const summary = (page: Page) => page.getByRole('status').filter({ hasText: /^Showing / });
const filterForm = (page: Page) => page.getByRole('search', { name: HISTORY.filterLabel });
const pagination = (page: Page) => page.getByRole('navigation', { name: 'Pagination' });
const heading = (r: HistRow) => `${MOVEMENT_TYPES[r.type]} · ${istWhen(r.createdAt)}`;

async function openHistory(page: Page, variantId: string, search = '') {
  const res = await page.goto(`${paths.stockHistory(variantId)}${search}`);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.history);
  return res;
}

async function expectNoRowButtons(page: Page) {
  await expect(main(page).getByRole('table').getByRole('button')).toHaveCount(0);
}

// ------------------------------------------------------------------------------------------------------------
// 1. Hosted-safe (GET only, fixed fixture users, 02 fixture catalogue)
// ------------------------------------------------------------------------------------------------------------
for (const principal of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`hosted-safe as ${principal}`, () => {
    test.use({ storageState: storageStatePath(principal) });

    test(`AC-8 / AC-9 ${TUR} history (via "Stock history for ${TUR}"): title, nav, table; the reserve row names no person`, async ({ page }) => {
      await page.goto(`${paths.inventory}?q=${encodeURIComponent(TUR)}`);
      await main(page).getByRole('link', { name: LINKS.historyName(TUR), exact: true }).first().click();
      await expect(page).toHaveURL(/\/admin\/inventory\/variants\/[0-9a-f-]{36}\/history$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.history);
      await expect(page).toHaveTitle(TITLES.history(TUR));
      await expect(page.getByRole('navigation', { name: STOCK_NAV.label(TUR) }).getByRole('link', { name: STOCK_NAV.history, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(main(page).getByRole('table').locator('caption')).toHaveText(HISTORY_TEXT.caption(TUR));
      await expect(summary(page)).toBeVisible();
      const heads = await rowHeadings(page);
      expect(heads.length).toBeGreaterThanOrEqual(2);
      expect(heads.some((h) => h.startsWith(`${MOVEMENT_TYPES.receive} · `))).toBe(true);
      expect(heads.some((h) => h.startsWith(`${MOVEMENT_TYPES.reserve} · `))).toBe(true);
      const reserveRow = rows(page).filter({ has: page.locator('h3', { hasText: MOVEMENT_TYPES.reserve }) }).first();
      await expect(reserveRow).not.toContainText('@');
      await expect(reserveRow).toContainText(new RegExp(`${HISTORY.system}|${HISTORY.order}`));
      await expect(reserveRow).toContainText(new RegExp(`${HISTORY_TEXT.reserved}\\s*${SIGNED.added}\\s*\\+`));
      await expectNoRowButtons(page);
      await expect(filterForm(page)).toBeVisible();
    });

    test(`AC-10 ${TUR} ?type=reserve lists only "Reserved for an order" rows; invalid params are ignored, never an error page`, async ({ page }) => {
      const id = await variantIdFromInventory(page, TUR);
      await openHistory(page, id, '?type=reserve');
      const heads = await rowHeadings(page);
      expect(heads.length).toBeGreaterThanOrEqual(1);
      for (const h of heads) expect(h.startsWith(`${MOVEMENT_TYPES.reserve} · `), h).toBe(true);
      await expect(main(page).getByRole('link', { name: HISTORY.clearFilters, exact: true }).first()).toBeVisible();
      await openHistory(page, id, '?type=bogus&from_date=2026-13-45&to_date=nope&page=abc');
      expect((await rowHeadings(page)).length).toBeGreaterThanOrEqual(2);
      await expect(main(page).getByRole('link', { name: HISTORY.clearFilters, exact: true })).toHaveCount(0);
    });

    test('AC-8 an unknown variant id → the admin 404', async ({ page }) => {
      const res = await page.goto(paths.stockHistory(MISSING_ID));
      expect(res?.status()).toBe(404);
    });
  });
}

// ------------------------------------------------------------------------------------------------------------
// 2. @writes: seeded 30-row ledger (ephemeral stacks only)
// ------------------------------------------------------------------------------------------------------------
test.describe('seeded history (@writes)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  let s: StockScenario;
  let newestFirst: HistRow[];
  test.beforeAll(async () => {
    s = await seedStockScenario({ bulk: false }); // no bulk rows used here (fixture "Category tree hygiene")
    newestFirst = [...s.hist].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
  test.afterAll(async () => {
    expect(await drift()).toEqual([]);
  });

  test('AC-8 / A11Y-19 30 rows: page 1 shows the 25 newest, page 2 the other 5; summary per page; no row button', W, async ({ page }) => {
    const v = s.variants.hist;
    await openHistory(page, v.id);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
    expect(await rowHeadings(page)).toEqual(newestFirst.slice(0, PAGE_SIZE).map(heading));
    await expect(summary(page)).toHaveText(HISTORY_TEXT.showing(1, 25, 30));
    await expectNoRowButtons(page);
    await pagination(page).getByRole('link', { name: 'Next' }).click();
    await expect(page).toHaveURL(/[?&]page=2\b/);
    await expect(rows(page)).toHaveCount(5);
    expect(await rowHeadings(page)).toEqual(newestFirst.slice(PAGE_SIZE).map(heading));
    await expect(summary(page)).toHaveText(HISTORY_TEXT.showing(26, 30, 30));
    // a page past the last renders the last page (Part B §1)
    await openHistory(page, v.id, '?page=9');
    await expect(rows(page)).toHaveCount(5);
  });

  test('AC-8 / A11Y-19 row content: "On hand −1" with sr-only "removed", reason label + note, after figures, reference', W, async ({ page }) => {
    const v = s.variants.hist;
    await openHistory(page, v.id);
    const adjust = newestFirst.find((r) => r.type === 'adjust' && r.actor === 'sa')!;
    const row = rows(page).filter({ has: page.locator('h3', { hasText: heading(adjust) }) });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(new RegExp(`${HISTORY_TEXT.onHand}\\s*${SIGNED.removed}\\s*${SIGNED.minus}1`));
    await expect(row.getByText(SIGNED.removed, { exact: true })).toHaveCount(1);
    await expect(row).toContainText(REASONS.count_correction);
    await expect(row).toContainText(adjust.note!);
    await expect(row).toContainText(HISTORY_TEXT.afterLine(adjust.onHandAfter, adjust.reservedAfter));
    await expect(row).toContainText(SA_EMAIL);
    const receive = newestFirst.find((r) => r.type === 'receive' && r.actor === 'sa')!;
    const rrow = rows(page).filter({ has: page.locator('h3', { hasText: heading(receive) }) });
    await expect(rrow).toContainText(new RegExp(`${HISTORY_TEXT.onHand}\\s*${SIGNED.added}\\s*\\+3`));
    await expect(rrow).toContainText(`INV-E2E3B-${receive.i}`);
  });

  test('AC-9 / D3 actors: staff email, "Former staff member", "System", "Order"; the customer email never appears', W, async ({ page }) => {
    const v = s.variants.hist;
    const expectActor = async (r: HistRow, text: string) => {
      const row = rows(page).filter({ has: page.locator('h3', { hasText: heading(r) }) });
      await expect(row, heading(r)).toContainText(text);
      if (r.type === 'reserve' || r.type === 'release') await expect(row).not.toContainText('@');
    };
    const byI = (i: number) => s.hist.find((r) => r.i === i)!;
    await openHistory(page, v.id); // i = 30 … 6
    await expectActor(byI(8), HISTORY.system); // adjust with null actor
    await expectActor(byI(6), HISTORY.order); // reserve by the customer
    await expectActor(byI(7), HISTORY.order); // release by the customer
    await expectActor(byI(9), SA_EMAIL); // receive by the fixture SA
    await expect(main(page)).not.toContainText('e2e-customer@sannidhi.test');
    await openHistory(page, v.id, '?page=2'); // i = 5 … 1
    await expectActor(byI(5), HISTORY.formerStaff);
    await expectActor(byI(2), HISTORY.system);
    await expectActor(byI(3), HISTORY.system);
    await expect(main(page)).not.toContainText('e2e-customer@sannidhi.test');
  });

  test('AC-10 / A11Y-19 Type "Adjusted" + one IST day through the form: URL state, matching rows only, summary in role="status", Clear filters', W, async ({ page }) => {
    const v = s.variants.hist;
    await openHistory(page, v.id);
    const day = HIST_DATES[1];
    const expected = newestFirst.filter((r) => r.type === 'adjust' && r.createdAt.startsWith(day)); // 10:xx IST = 04:xx UTC, same date
    expect(expected.length).toBe(3);
    await filterForm(page).getByLabel(HISTORY.type, { exact: true }).selectOption({ label: MOVEMENT_TYPES.adjust });
    const range = filterForm(page).getByRole('group', { name: HISTORY.dateRange });
    await range.getByLabel(HISTORY.from, { exact: true }).fill(day);
    await range.getByLabel(HISTORY.to, { exact: true }).fill(day);
    await filterForm(page).getByRole('button', { name: HISTORY.applyFilters, exact: true }).click();
    await expect(page).toHaveURL(/[?&]type=adjust\b/);
    await expect(page).toHaveURL(new RegExp(`[?&]from_date=${day}\\b`));
    await expect(page).toHaveURL(new RegExp(`[?&]to_date=${day}\\b`));
    await expect(rows(page)).toHaveCount(expected.length);
    expect(await rowHeadings(page)).toEqual(expected.map(heading));
    await expect(summary(page)).toHaveText(HISTORY_TEXT.showing(1, 3, 3));
    await expect(filterForm(page).getByLabel(HISTORY.type, { exact: true })).toHaveValue('adjust');

    await main(page).getByRole('link', { name: HISTORY.clearFilters, exact: true }).first().click();
    await expect(page).not.toHaveURL(/type=|from_date=|to_date=/);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
  });

  test('AC-10 paging keeps the filters (all three dates → 30 rows → page 2 keeps from_date / to_date)', W, async ({ page }) => {
    const v = s.variants.hist;
    await openHistory(page, v.id, `?from_date=${HIST_DATES[0]}&to_date=${HIST_DATES[2]}&from=low-stock`);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
    const next = pagination(page).getByRole('link', { name: 'Next' });
    const href = new URL((await next.getAttribute('href')) ?? '', 'http://placeholder.test');
    expect(href.searchParams.get('from_date')).toBe(HIST_DATES[0]);
    expect(href.searchParams.get('to_date')).toBe(HIST_DATES[2]);
    expect(href.searchParams.get('from')).toBe('low-stock');
    expect(href.searchParams.get('page')).toBe('2');
    await next.click();
    await expect(rows(page)).toHaveCount(5);
    // a range of one day before the first row: 0 rows → the no-results state
    await openHistory(page, v.id, '?from_date=2026-12-01&to_date=2026-12-01');
    await expect(rows(page)).toHaveCount(0);
    await expect(main(page).getByRole('heading', { name: HISTORY.noResultsTitle })).toBeVisible();
    await expect(main(page)).toContainText(HISTORY.noResultsText);
  });

  test('AC-10 / A11Y-19 inverted range: the "To" error shows and the URL does not change; the same range in the URL is dropped by the server', W, async ({ page }) => {
    const v = s.variants.hist;
    await openHistory(page, v.id);
    const before = page.url();
    const range = filterForm(page).getByRole('group', { name: HISTORY.dateRange });
    await range.getByLabel(HISTORY.from, { exact: true }).fill(HIST_DATES[2]);
    await range.getByLabel(HISTORY.to, { exact: true }).fill(HIST_DATES[0]);
    await filterForm(page).getByRole('button', { name: HISTORY.applyFilters, exact: true }).click();
    const to: Locator = range.getByLabel(HISTORY.to, { exact: true });
    await expect(to).toHaveAttribute('aria-invalid', 'true');
    await expect(range).toContainText(HISTORY.dateRangeError);
    await page.waitForTimeout(300); // nothing may navigate
    expect(page.url()).toBe(before);

    await openHistory(page, v.id, `?from_date=${HIST_DATES[2]}&to_date=${HIST_DATES[0]}`);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
    await expect(summary(page)).toHaveText(HISTORY_TEXT.showing(1, 25, 30));
  });

  test('Part B §5 empty: a variant with no movements → "No stock changes yet" and "Receive stock" keeping `from`', W, async ({ page }) => {
    const v = s.variants.out; // never received
    await openHistory(page, v.id, '?from=low-stock');
    await expect(rows(page)).toHaveCount(0);
    await expect(main(page).getByRole('heading', { name: HISTORY.emptyTitle })).toBeVisible();
    await expect(main(page)).toContainText(HISTORY_TEXT.emptyText(v.sku));
    const receive = main(page).getByRole('link', { name: HISTORY_TEXT.receiveStock, exact: true });
    await expect(receive).toHaveAttribute('href', `${paths.receive(v.id)}?from=low-stock`);
  });

  test('Part B §1 back link per `from`; the history is also open to inventory_operator', W, async ({ browser }) => {
    const v = s.variants.hist;
    const ctx = await browser.newContext({ storageState: storageStatePath('inventory_operator') });
    try {
      const page = await ctx.newPage();
      await openHistory(page, v.id, '?from=low-stock');
      await expect(main(page).getByRole('link', { name: /Low stock/ }).first()).toHaveAttribute('href', paths.lowStock);
      await expect(rows(page)).toHaveCount(PAGE_SIZE);
      await expect(page).toHaveTitle(TITLES.history(v.sku));
    } finally {
      await ctx.close();
    }
  });
});
