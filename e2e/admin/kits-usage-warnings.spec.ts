// 04a step 21 — "used in kits" on the 03a screens (spec Part A AC-16, AC-27; Part B §14; A11Y-20; Part C §2; plan
// step 21, P12 / K6).
//   * Hosted-safe (no tag): the fixture variant SAM-CAMPHOR-10G sits in 2 active kits (Ganapathy Homam Kit: Basic,
//     Standard, Complete; Navagraha Shanti Kit: Standard). Its deactivate dialog names both kits and tiers and says they
//     will show "Out of stock" (open + cancel under expectNoActionCall); the variant edit form shows the "Used in 2
//     kits" note with "See price check"; the variants list says "In 2 kits"; the inventory operator sees none of it.
//   * @writes (K6: own rows only): the confirm still deactivates — on the scenario's camphor variant, used by its two
//     live kits.
// Contracts: tests/unit/components/admin-catalogue/KitUsageNotice.test.tsx (grouping "{Kit} ({Tier}, {Tier})", kits in
// the read's order = kit name, then tier display order) and tests/unit/admin/catalogue-kit-usage-pages.test.tsx.
import { expect, test } from '@playwright/test';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { USAGE } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, KIT_B, SHARED_VARIANT } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { contextAs, expectNoActionCall, paths } from '../helpers/admin-catalogue';
import { kitSql, seedKitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };

/** supabase/seed.sql: product "Camphor (Pachai Karpooram)" and its variant SAM-CAMPHOR-10G (asserted by pgTAP 45). */
const CAMPHOR_PRODUCT_ID = '5eed0a00-0000-4000-8000-000000000016';
const CAMPHOR_10G_ID = '5eed0b00-0000-4000-8000-000000000031';
const SKU = SHARED_VARIANT.sku;
const LIST = `${KIT_A.name} (Basic, Standard, Complete), ${KIT_B.name} (Standard)`;
const SEE_PRICE_CHECK = 'See price check';

test.use({ storageState: storageStatePath('store_admin') });

test.describe('A11Y-20 confirming still works (@writes, own rows)', () => {
  test('A11Y-20 the scenario camphor variant (2 live kits): the dialog names them; "Deactivate" still deactivates', W, async ({ page }) => {
    const s = await seedKitScenario();
    const cam = s.variants.CAM;
    const list = `${s.kits.live.name} (Main), ${s.kits.live2.name} (Main)`;
    await page.goto(paths.variants(cam.productId));
    // all four scenario kits use CAM (ready, dormant, live, live2)
    const row = page.getByRole('main').getByRole('row').filter({ hasText: cam.sku });
    await expect(row.first()).toContainText(USAGE.inKits(4));

    await page.getByRole('button', { name: COPY.deactivateVariant(cam.sku), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(cam.sku) });
    await expect(dialog).toContainText(USAGE.productIncluded(2, list));
    await dialog.getByRole('button', { name: /^Deactivate$/ }).click();
    await expect
      .poll(async () => (await kitSql<{ a: boolean }>('select is_active as a from public.product_variants where id = $1', [cam.id]))[0].a)
      .toBe(false);
  });
});

test.describe('A11Y-20 fixture variant in 2 active kits (hosted-safe)', () => {
  test('A11Y-20 the deactivate dialog names both kits and tiers and says "Out of stock"; cancel sends nothing', async ({ page }) => {
    await page.goto(paths.variants(CAMPHOR_PRODUCT_ID));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: COPY.deactivateVariant(SKU), exact: true }).click();
      const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(SKU) });
      await expect(dialog).toContainText(COPY.deactivateVariantBody);
      await expect(dialog).toContainText(USAGE.productIncluded(SHARED_VARIANT.activeKits, LIST));
      await expect(dialog.getByRole('button', { name: /^Deactivate$/ })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toBeHidden();
    });
    await expect(page.getByRole('button', { name: COPY.deactivateVariant(SKU), exact: true })).toBeVisible();
  });

  test('AC-16 the variants list marks the variant "In 2 kits"', async ({ page }) => {
    await page.goto(paths.variants(CAMPHOR_PRODUCT_ID));
    const row = page.getByRole('main').getByRole('row').filter({ hasText: SKU });
    await expect(row.first()).toContainText(USAGE.inKits(2));
  });

  test('A11Y-20 the variant edit form shows the "Used in 2 kits" note with "See price check"', async ({ page }) => {
    await page.goto(paths.variant(CAMPHOR_PRODUCT_ID, CAMPHOR_10G_ID));
    const note = page.getByRole('note').filter({ hasText: USAGE.usedIn(2, LIST) });
    await expect(note).toHaveCount(1);
    await expect(note.getByRole('link', { name: SEE_PRICE_CHECK, exact: true })).toHaveAttribute('href', '/admin/kits/price-check');
  });

  test('AC-16 / AC-27 the inventory operator sees no kit usage on the same screens', async ({ browser }) => {
    const ctx = await contextAs(browser, 'inventory_operator');
    try {
      const page = await ctx.newPage();
      await page.goto(paths.variants(CAMPHOR_PRODUCT_ID));
      await expect(page.getByRole('main')).toContainText(SKU);
      await expect(page.getByRole('main')).not.toContainText(USAGE.inKits(2));
      await expect(page.getByRole('main')).not.toContainText(KIT_A.name);
      await page.goto(paths.product(CAMPHOR_PRODUCT_ID));
      await expect(page.getByRole('main')).not.toContainText(KIT_A.name);
      await expect(page.getByRole('main')).not.toContainText(USAGE.failed);
    } finally {
      await ctx.close();
    }
  });
});
