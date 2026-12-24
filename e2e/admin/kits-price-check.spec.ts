// 04a step 20 — /admin/kits/price-check and the discount limit (spec Part A AC-13, AC-15, FR-5; Part B §11; Part C §2,
// §3 fixture rows; plan step 20, P12).
//   * Hosted-safe (no tag, GET only): the three fixture problem tiers in the AC-15 order — Navagraha Shanti Kit ·
//     Standard (above items, active), Ganapathy Homam Kit · Complete (discount over 15 %, active), Fixture Inactive Kit ·
//     Over MRP (above MRP, inactive kit and tier) — with their figures, mode, badges and "Fix" links; `?show=` filters.
//     Rows are matched by the fixture kit names only and the total is never pinned (P12: parallel @writes rows may
//     appear on a local stack).
//   * @writes @local-only (project `exclusive`): the store-wide limit edit with its token (save 25 → A·Complete leaves
//     the list; save 15 again with the next token → it returns; a stale token → the 03a reload alert). The limit is
//     restored to 1500 in `finally`.
//   * The empty and no-result states are pinned in tests/unit/admin/kits-price-check-page.test.tsx: a hosted or shared
//     stack always holds the fixture problem tiers, and emptying the list would mean rewriting fixture rows.
// Page contract: tests/unit/admin/kits-price-check-page.test.tsx header (table caption "Tiers needing a price check",
// one tbody row per tier with an h3 "{kit} · {tier}", figures line, mode, badges, link "Fix price for {kit}, {tier}";
// GET form Select "Show" + "Apply"); DiscountLimitForm: tests/unit/components/admin-kits/DiscountLimitForm.test.tsx.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { CONFLICT } from '../../tests/fixtures/admin-catalogue-copy';
import { PRICE_CHECK, PRICE_CHECK_STATUS } from '../../tests/fixtures/admin-kits-copy';
import { rupees } from '../../tests/fixtures/admin-kits-editor';
import { DEFAULT_DISCOUNT_LIMIT_BP, KIT_A, KIT_B, KIT_C } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { kitPaths, kitSql } from '../helpers/admin-kits';

const LOCAL = { tag: ['@writes', '@local-only'] };

test.use({ storageState: storageStatePath('store_admin') });

const B_STD = KIT_B.tiers[0];
const A_COMPLETE = KIT_A.tiers[2];
const C_OVER = KIT_C.tiers[1];
const FIXTURE_ROWS = [
  { kit: KIT_B, tier: B_STD, status: PRICE_CHECK_STATUS.above_items_total, mode: PRICE_CHECK.modeFixed, kitInactive: false, tierInactive: false },
  { kit: KIT_A, tier: A_COMPLETE, status: PRICE_CHECK_STATUS.discount_over_limit('15'), mode: PRICE_CHECK.modeCalc('20'), kitInactive: false, tierInactive: false },
  { kit: KIT_C, tier: C_OVER, status: PRICE_CHECK_STATUS.above_mrp_total, mode: PRICE_CHECK.modeFixed, kitInactive: true, tierInactive: true },
] as const;
const FIXTURE_KIT_NAMES: string[] = [KIT_A.name, KIT_B.name, KIT_C.name];
const title = (r: (typeof FIXTURE_ROWS)[number]) => PRICE_CHECK.rowTitle(r.kit.name, r.tier.name);

const table = (page: Page) => page.getByRole('table', { name: PRICE_CHECK.caption, exact: true });
const rowOf = (page: Page, kit: string, tier: string): Locator =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('heading', { level: 3, name: PRICE_CHECK.rowTitle(kit, tier), exact: true }) });

/** The h3 titles of the listed rows that belong to the fixture kits, in page order. */
async function fixtureTitles(page: Page): Promise<string[]> {
  const all = await table(page).getByRole('heading', { level: 3 }).allInnerTexts();
  return all.map((t) => t.trim()).filter((t) => FIXTURE_KIT_NAMES.some((k) => t.startsWith(`${k} · `)));
}

const restore = () => kitSql('update public.store_settings set kit_discount_warn_bp = $1 where kit_discount_warn_bp <> $1', [DEFAULT_DISCOUNT_LIMIT_BP]);
const limitBp = async () => (await kitSql<{ bp: number }>('select kit_discount_warn_bp as bp from public.store_settings'))[0].bp;
const LIMIT_SAVED = /^Limit saved\. \d+ tiers need attention\.$/;

test.describe('AC-13 the store-wide discount limit (@writes @local-only)', () => {
  test('AC-13 save 25 → Ganapathy · Complete leaves the list and the toast counts; save 15 again with the next token → it returns', LOCAL, async ({ page }) => {
    try {
      await page.goto(kitPaths.priceCheck);
      const field = page.getByLabel(PRICE_CHECK.limitLabel, { exact: true });
      const save = page.getByRole('button', { name: PRICE_CHECK.saveLimit, exact: true });

      await field.fill('25');
      await save.click();
      await expect(page.getByText(LIMIT_SAVED)).toBeVisible();
      await expect.poll(limitBp).toBe(2500);
      await expect(rowOf(page, KIT_A.name, A_COMPLETE.name)).toHaveCount(0);
      expect(await fixtureTitles(page)).toEqual([title(FIXTURE_ROWS[0]), title(FIXTURE_ROWS[2])]);
      await expect(field).toHaveValue('25');

      // same page, no reload: the form sends the token it got back
      await field.fill('15');
      await save.click();
      await expect.poll(limitBp).toBe(1500);
      await expect(rowOf(page, KIT_A.name, A_COMPLETE.name)).toHaveCount(1);
      await expect(rowOf(page, KIT_A.name, A_COMPLETE.name)).toContainText(PRICE_CHECK_STATUS.discount_over_limit('15'));
      // Scoped to main: Next's route announcer (role="alert", outside main) is always in the page.
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    } finally {
      await restore();
    }
  });

  test('FR-5 a stale limit token → "We\'ve loaded the latest version…", nothing written', LOCAL, async ({ page }) => {
    try {
      await page.goto(kitPaths.priceCheck);
      const [{ updated_at: other }] = await kitSql<{ updated_at: string }>(
        'update public.store_settings set updated_at = clock_timestamp() returning updated_at::text',
      );
      await page.getByLabel(PRICE_CHECK.limitLabel, { exact: true }).fill('30');
      await page.getByRole('button', { name: PRICE_CHECK.saveLimit, exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: CONFLICT.reload })).toBeVisible();
      expect(await limitBp()).toBe(DEFAULT_DISCOUNT_LIMIT_BP);
      expect((await kitSql<{ u: string }>('select updated_at::text as u from public.store_settings'))[0].u).toBe(other);
    } finally {
      await restore();
    }
  });

  test('Part B §11 limit validation: 95 → "Enter a percentage from 0.1 to 90.", focus, nothing sent', LOCAL, async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    const field = page.getByLabel(PRICE_CHECK.limitLabel, { exact: true });
    await field.fill('95');
    await page.getByRole('button', { name: PRICE_CHECK.saveLimit, exact: true }).click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(/Enter a percentage from 0\.1 to 90\./);
    await expect(field).toBeFocused();
    expect(await limitBp()).toBe(DEFAULT_DISCOUNT_LIMIT_BP);
  });
});

test.describe('AC-15 fixture rows (hosted-safe)', () => {
  test('AC-15 the three fixture problem tiers in order: active first, then above MRP, above items, over the limit', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    await expect(table(page)).toBeVisible();
    expect(await fixtureTitles(page)).toEqual(FIXTURE_ROWS.map(title));
    // the other fixture tiers pass (or are not priced yet) and never appear
    for (const t of [...KIT_A.tiers.slice(0, 2), KIT_C.tiers[0]]) {
      const kit = KIT_A.tiers.some((x) => x.id === t.id) ? KIT_A.name : KIT_C.name;
      await expect(rowOf(page, kit, t.name)).toHaveCount(0);
    }
    await expect(page.getByRole('status').filter({ hasText: /^\d+ tiers need attention$/ })).toHaveCount(1);
  });

  test('AC-13 / AC-15 each fixture row: status, figures, mode, inactive badges and its "Fix" link', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    for (const r of FIXTURE_ROWS) {
      const row = rowOf(page, r.kit.name, r.tier.name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(r.status);
      await expect(row).toContainText(PRICE_CHECK.figures(rupees(r.tier.expected.pricePaise), rupees(r.tier.expected.itemsPaise), rupees(r.tier.expected.mrpPaise)));
      await expect(row).toContainText(r.mode);
      if (r.kitInactive) await expect(row).toContainText(PRICE_CHECK.kitInactive);
      else await expect(row).not.toContainText(PRICE_CHECK.kitInactive);
      if (r.tierInactive) await expect(row).toContainText(PRICE_CHECK.tierInactive);
      else await expect(row).not.toContainText(PRICE_CHECK.tierInactive);
      const fix = row.getByRole('link', { name: PRICE_CHECK.fixName(r.kit.name, r.tier.name), exact: true });
      await expect(fix).toHaveText(PRICE_CHECK.fix);
      await expect(fix).toHaveAttribute('href', kitPaths.tier(r.kit.id, r.tier.id));
    }
  });

  test('AC-15 ?show=above_mrp_total lists only the above-MRP fixture tier; the Show select keeps the choice', async ({ page }) => {
    await page.goto(`${kitPaths.priceCheck}?show=above_mrp_total`);
    expect(await fixtureTitles(page)).toEqual([title(FIXTURE_ROWS[2])]);
    await expect(page.getByLabel(PRICE_CHECK.show, { exact: true })).toHaveValue('above_mrp_total');
  });

  test('AC-15 ?show=discount_over_limit and ?show=above_items_total each list their one fixture tier', async ({ page }) => {
    await page.goto(`${kitPaths.priceCheck}?show=discount_over_limit`);
    expect(await fixtureTitles(page)).toEqual([title(FIXTURE_ROWS[1])]);
    await page.goto(`${kitPaths.priceCheck}?show=above_items_total`);
    expect(await fixtureTitles(page)).toEqual([title(FIXTURE_ROWS[0])]);
  });

  test('AC-15 an unknown ?show= value is ignored: all problems, select on "All problems"', async ({ page }) => {
    await page.goto(`${kitPaths.priceCheck}?show=everything`);
    expect(await fixtureTitles(page)).toEqual(FIXTURE_ROWS.map(title));
    await expect(page.getByLabel(PRICE_CHECK.show, { exact: true })).toHaveValue('');
  });

  test('Part B §11 the limit form shows the current limit (15 %)', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    await expect(page.getByRole('region', { name: PRICE_CHECK.discountWarning, exact: true })).toBeVisible();
    await expect(page.getByLabel(PRICE_CHECK.limitLabel, { exact: true })).toHaveValue('15');
  });
});
