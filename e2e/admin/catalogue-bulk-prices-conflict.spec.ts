// 03b step 22 — a bulk price preview that no longer holds (spec Part A AC-22, AC-25, FR-6; Part B §8.3 stale banner,
// "Refusals at apply time" CONFLICT row; A11Y-12; D6; C6; G5). @writes only: every test seeds its own scenario
// (inactive category, invented data) and previews / applies on those 12 rows; "another admin" is a second SA
// browser context or setPriceViaSql (owner connection, local only). Never hosted.
// Builder contract: PricePreview.test.tsx header (stale banner + "Preview changes" focus, CONFLICT alert with SKUs from
// the preview rows and "Preview again" keeping the URL rule and, with JavaScript, the unticked rows), plus:
//   * the page passes `stale` to PricePreview as soon as any step 1 field (Search, Category, Variant status) or step 2
//     field changes after the preview was built; "Preview is out of date." is announced once (polite region).
//   * after "Preview again" the new preview's h2 takes focus.
// Pitfalls handled: alerts filtered by text (route announcer), DB reads polled.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { BULK_VARIANTS, plusPercentRounded } from '../../tests/fixtures/admin-stock';
import { BULK, BULK_TEXT } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { batchAudit, paths, seedStockScenario, setPriceViaSql, sql, type StockScenario } from '../helpers/admin-catalogue';
import { rupees } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
type Code = (typeof BULK_VARIANTS)[number]['code'];
const CHANGED_AT_10: Code[] = ['BA3', 'BA4', 'BA5', 'BB1', 'BB2', 'BB3', 'BB4', 'BB5', 'BS1', 'BS2'];

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario();
});
test.use({ storageState: storageStatePath('store_admin') });

const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];
const bulkIds = () => s.bulk.all.map((x) => x.id);
const previewUrl = () => `${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`;

const main = (page: Page) => page.getByRole('main');
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const include = (page: Page, code: Code) => main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v(code).sku), exact: true });
const rowOf = (page: Page, code: Code) => include(page, code).locator('xpath=ancestor::tr[1]');
const applyButtons = (page: Page, n: number) => main(page).getByRole('button', { name: BULK_TEXT.apply(n), exact: true });
const previewH2 = (page: Page) => main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true });
const resultBox = (page: Page) => page.getByRole('status').filter({ has: page.getByRole('heading', { name: BULK.pricesUpdated }) });

async function openPreview(page: Page) {
  const res = await page.goto(previewUrl());
  expect(res?.status()).toBe(200);
  await expect(previewH2(page)).toBeVisible();
}
async function confirmApply(page: Page, n: number): Promise<void> {
  await applyButtons(page, n).first().click();
  const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(n) });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: BULK.applyNewPrices, exact: true }).click();
}
async function priceOf(id: string): Promise<number> {
  return Number((await sql<{ p: string }>('select price_paise::text as p from public.product_variants where id = $1', [id]))[0].p);
}
async function batchIds(): Promise<string[]> {
  const rows = await sql<{ b: string }>(
    `select distinct details->>'batch_id' as b from public.audit_log where entity_id = any($1::uuid[]) and details ? 'batch_id'`,
    [bulkIds()],
  );
  return rows.map((r) => r.b);
}
/** How many times `text` appears across the page's polite live regions (aria-live="polite" and role="status"). */
async function announced(page: Page, text: string): Promise<number> {
  return page.evaluate((t) => {
    const regions = [...document.querySelectorAll('[aria-live="polite"], [role="status"]')];
    return regions.reduce((n, el) => n + ((el.textContent ?? '').split(t).length - 1), 0);
  }, text);
}
async function secondAdmin(browser: Browser): Promise<[Page, () => Promise<void>]> {
  const ctx = await browser.newContext({ storageState: storageStatePath('store_admin') });
  const page = await ctx.newPage();
  return [page, () => ctx.close()];
}
const focusInside = (box: Locator) => box.evaluate((el) => el.contains(document.activeElement));

test('A11Y-12 editing the percentage after a preview: banner, "Preview is out of date." once, Apply focuses "Preview changes"', W, async ({ page }) => {
  await openPreview(page);
  await expect(main(page)).not.toContainText(BULK.staleBanner);
  await main(page).getByLabel(BULK.percent, { exact: true }).fill('12');
  await expect(main(page)).toContainText(BULK.staleBanner);
  await expect.poll(() => announced(page, BULK.staleAnnounce)).toBe(1);
  await main(page).getByLabel(BULK.percent, { exact: true }).fill('13');
  await page.waitForTimeout(700);
  expect(await announced(page, BULK.staleAnnounce)).toBe(1);
  await include(page, 'BA1').uncheck();
  await applyButtons(page, 11).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: BULK.previewChanges, exact: true })).toBeFocused();
  expect(await batchIds()).toEqual([]);
});

test('A11Y-12 editing a step 1 filter after a preview also makes it stale', W, async ({ page }) => {
  await openPreview(page);
  await main(page).getByRole('search', { name: BULK.chooseVariants }).getByLabel('Search', { exact: true }).fill('lamp');
  await expect(main(page)).toContainText(BULK.staleBanner);
  await include(page, 'BA1').uncheck();
  await applyButtons(page, 11).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: BULK.previewChanges, exact: true })).toBeFocused();
});

test('AC-22 / A11Y-12 / G5 another admin changed a previewed price: "Prices changed since your preview" names the SKU; nothing changes; "Preview again" keeps rule and exclusions', W, async ({ page }) => {
  await openPreview(page);
  await include(page, 'BA1').uncheck();
  await include(page, 'BB1').uncheck(); // an exclusion the user chose
  await setPriceViaSql(v('BA3').id, 21000); // "another admin": ₹200 → ₹210 after the preview
  await confirmApply(page, 10);
  const box = alertWith(page, BULK.pricesChangedTitle);
  await expect(box).toBeVisible();
  await expect(box.getByRole('heading', { level: 2, name: BULK.pricesChangedTitle })).toBeVisible();
  await expect(box).toContainText(BULK_TEXT.pricesChangedText([v('BA3').sku]));
  await expect(box).not.toContainText(v('BA3').id);
  await expect.poll(() => focusInside(box)).toBe(true);
  await page.waitForTimeout(500);
  expect(await batchIds()).toEqual([]);
  expect(await priceOf(v('BA3').id)).toBe(21000);
  expect(await priceOf(v('BB2').id)).toBe(v('BB2').pricePaise);

  await box.getByRole('button', { name: BULK.previewAgain, exact: true }).click();
  await expect(rowOf(page, 'BA3')).toContainText(rupees(plusPercentRounded(21000, 10)));
  const url = new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ category: s.bulkCategory.id, mode: 'percent', direction: 'up', value: '10' });
  await expect(include(page, 'BB1')).not.toBeChecked();
  await expect(include(page, 'BA1')).not.toBeChecked();
  await expect(include(page, 'BA3')).toBeChecked();
  await expect(previewH2(page)).toBeFocused();

  await confirmApply(page, 10);
  await expect(resultBox(page)).toContainText(BULK_TEXT.successText(9));
  expect(await priceOf(v('BA3').id)).toBe(plusPercentRounded(21000, 10));
  expect(await priceOf(v('BB1').id)).toBe(v('BB1').pricePaise);
});

test('AC-22 / C6 a deactivation alone after the preview is not stale: the apply succeeds', W, async ({ page }) => {
  await openPreview(page);
  await include(page, 'BA1').uncheck();
  await sql('update public.product_variants set is_active = false where id = $1', [v('BB2').id]);
  await confirmApply(page, 11);
  await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
  const [batch] = await batchIds();
  expect(await batchAudit(batch)).toHaveLength(10);
  expect(await priceOf(v('BB2').id)).toBe(plusPercentRounded(v('BB2').pricePaise, 10));
});

test('AC-25 a 03a variant edit form loaded before the batch gets the 03a conflict on save; the batch price stays', W, async ({ page, browser }) => {
  const target = v('BB2');
  const [editor, close] = await secondAdmin(browser);
  try {
    await editor.goto(paths.variant(target.productId, target.id));
    await expect(editor.getByLabel(COPY.price, { exact: true })).toBeVisible();

    await openPreview(page);
    await include(page, 'BA1').uncheck();
    await confirmApply(page, 11);
    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
    const batchPrice = plusPercentRounded(target.pricePaise, 10);
    await expect.poll(() => priceOf(target.id)).toBe(batchPrice);

    await editor.getByLabel(COPY.price, { exact: true }).fill('520');
    await editor.getByRole('button', { name: COPY.saveChanges }).click();
    const alert = alertWith(editor, messages.adminCatalogue.conflict.heading('variant'));
    await expect(alert).toBeVisible();
    await editor.waitForTimeout(500);
    expect(await priceOf(target.id)).toBe(batchPrice);
  } finally {
    await close();
  }
});

test('AC-25 two admins preview the same rows; the second apply gets "Prices changed since your preview" and writes nothing', W, async ({ page, browser }) => {
  const [other, close] = await secondAdmin(browser);
  try {
    await openPreview(page);
    await openPreview(other);
    await include(page, 'BA1').uncheck();
    await include(other, 'BA1').uncheck();
    await confirmApply(page, 11);
    await expect(resultBox(page)).toContainText(BULK_TEXT.successText(10));
    await expect.poll(() => batchIds()).toHaveLength(1);

    await confirmApply(other, 11);
    const box = alertWith(other, BULK.pricesChangedTitle);
    await expect(box).toBeVisible();
    for (const code of CHANGED_AT_10) await expect(box).toContainText(v(code).sku);
    await expect(box).not.toContainText(v('BA2').sku);
    await expect(box).not.toContainText(/and \d+ more/);
    await other.waitForTimeout(500);
    expect(await batchIds()).toHaveLength(1);
    for (const code of CHANGED_AT_10) expect(await priceOf(v(code).id)).toBe(plusPercentRounded(v(code).pricePaise, 10));
  } finally {
    await close();
  }
});
