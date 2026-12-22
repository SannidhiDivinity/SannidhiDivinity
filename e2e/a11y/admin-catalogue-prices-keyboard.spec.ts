// 03b step 25 — A11Y-4 (keyboard-only bulk price journey at 360 px, intent metric 5; automated proxy of AC-38's
// "10 % rise on one category in ≤ 2 minutes"). Spec Part B §8, §10, §12 A11Y-4; Part C §2 row A11Y-4.
// @writes: seeded 12-variant bulk category (inactive category, invented data; tests/fixtures/admin-stock.ts) and a
// batch applied (ephemeral stacks only).
// Keyboard only: Tab / Shift+Tab / Enter / Space / arrow keys / typing. page.goto opens only /admin/catalogue; a
// pointer spy (trusted pointerdown / mousedown / touchstart) must stay at 0.
// Journey: catalogue sub-nav "Bulk prices" → Category (type-ahead, then arrow keys) → "Find variants" →
// "Change by percentage", "Increase", 10 → "Preview changes" (focus on h2 "Preview") → the BatchProblems link for
// the MRP-breaking row focuses "Include {SKU}" → Space unticks it → "Apply new prices to 11 variants" → confirm →
// focus on "Prices updated". DB: the 10 changed variants are +10 % rounded to whole rupees (halves up), BA1 (unticked)
// and BA2 ("No change") untouched, 10 audit entries under one batch_id.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BULK_VARIANTS, plusPercentRounded } from '../../tests/fixtures/admin-stock';
import { BULK, BULK_TEXT } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { batchAudit, paths, seedStockScenario, sql, type StockScenario } from '../helpers/admin-catalogue';
import { installPointerSpy, pointerEvents } from '../helpers/admin-stock-a11y';
import { tabTo } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
type Code = (typeof BULK_VARIANTS)[number]['code'];

test.use({ storageState: storageStatePath('store_admin'), viewport: { width: 360, height: 740 }, hasTouch: true });

let s: StockScenario;
test.beforeEach(async ({ page }) => {
  s = await seedStockScenario();
  await installPointerSpy(page);
});

const main = (page: Page) => page.getByRole('main');
const v = (code: Code) => s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === code)];

async function activate(page: Page, target: Locator) {
  await tabTo(page, target.first(), 300);
  await page.keyboard.press('Enter');
}

async function chooseRadio(page: Page, group: Locator, name: string) {
  const radios = group.getByRole('radio');
  await tabTo(page, radios.first(), 300);
  const target = group.getByRole('radio', { name, exact: true });
  const n = await radios.count();
  for (let i = 0; i < 2 * n && !(await target.isChecked()); i++) await page.keyboard.press(i < n ? 'ArrowDown' : 'ArrowUp');
  if (!(await target.isChecked())) await page.keyboard.press('Space');
  await expect(target).toBeChecked();
}

test('A11Y-4 SA at 360 px, keyboard only: one category +10 %, untick the problem row via BatchProblems, apply → "Prices updated"', W, async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(paths.products);
  await activate(page, page.getByRole('navigation', { name: 'Catalogue sections' }).getByRole('link', { name: BULK.navLabel, exact: true }));
  await expect(page).toHaveURL(new RegExp(`${paths.prices}$`));

  // Category: type-ahead on the focused native select, then arrow keys until this run's category is selected.
  const category = main(page).getByLabel('Category', { exact: true });
  await tabTo(page, category, 300);
  await page.keyboard.type(s.bulkCategory.name);
  if ((await category.inputValue()) !== s.bulkCategory.id) await page.keyboard.press('Home');
  for (let i = 0; i < 5000 && (await category.inputValue()) !== s.bulkCategory.id; i++) await page.keyboard.press('ArrowDown');
  await expect(category).toHaveValue(s.bulkCategory.id);
  await activate(page, main(page).getByRole('button', { name: BULK.findVariants, exact: true }));
  await expect(page).toHaveURL(new RegExp(`[?&]category=${s.bulkCategory.id}`));
  await expect(main(page).getByRole('status').filter({ hasText: BULK_TEXT.matches(12) })).toBeVisible();

  await chooseRadio(page, main(page).getByRole('group', { name: BULK.changeType, exact: true }), BULK.byPercent);
  await chooseRadio(page, main(page).getByRole('group', { name: BULK.direction, exact: true }), BULK.increase);
  const pct = main(page).getByLabel(BULK.percent, { exact: true });
  await tabTo(page, pct, 300);
  await page.keyboard.type('10');
  await activate(page, main(page).getByRole('button', { name: BULK.previewChanges, exact: true }));
  await expect(main(page).getByRole('heading', { level: 2, name: BULK.preview, exact: true })).toBeFocused();

  // The one problem row (BA1: +10 % breaks its MRP): its BatchProblems link focuses "Include BA1"; Space unticks it.
  const problems = page.getByRole('alert').filter({ hasText: v('BA1').sku }).first();
  await activate(page, problems.getByRole('link', { name: new RegExp(`^${v('BA1').sku}:`) }));
  const ba1 = main(page).getByRole('checkbox', { name: BULK_TEXT.includeName(v('BA1').sku), exact: true });
  await expect(ba1).toBeFocused();
  await page.keyboard.press('Space');
  await expect(ba1).not.toBeChecked();

  await activate(page, main(page).getByRole('button', { name: BULK_TEXT.apply(11), exact: true }));
  const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
  await expect(dialog).toBeVisible();
  await activate(page, dialog.getByRole('button', { name: BULK.applyNewPrices, exact: true }));
  await expect(page.getByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeFocused();

  // Database: 10 changed (+10 %, whole rupees), BA1 and BA2 untouched, one batch of 10 audit entries.
  const rows = await sql<{ id: string; price_paise: number; mrp_paise: number }>(
    'select id, price_paise::int as price_paise, mrp_paise::int as mrp_paise from public.product_variants where id = any($1::uuid[])',
    [s.bulk.all.map((b) => b.id)],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const b of BULK_VARIANTS) {
    const want = b.code === 'BA1' || b.code === 'BA2' ? b.pricePaise : plusPercentRounded(b.pricePaise, 10);
    expect(byId.get(v(b.code).id), b.code).toMatchObject({ price_paise: want, mrp_paise: b.mrpPaise });
  }
  const batches = await sql<{ b: string }>(
    `select distinct details->>'batch_id' as b from public.audit_log where entity_id = any($1::uuid[]) and details ? 'batch_id'`,
    [s.bulk.all.map((b) => b.id)],
  );
  expect(batches).toHaveLength(1);
  expect(await batchAudit(batches[0].b)).toHaveLength(10);
  expect(await pointerEvents(page), 'no pointer event was needed').toBe(0);
});
