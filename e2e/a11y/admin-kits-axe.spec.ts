// 04a step 27b — A11Y-1 axe on the admin kit screens (spec Part B §8–§14, §17 A11Y-1; Part C §2.2 row A11Y-1
// "admin-kits-axe.spec.ts (lists, kit page, tier editor, price check read-only hosted-safe; validation, conflict,
// dialogs, each status panel @writes)"; plan step 27b, P11).
// Both projects (360 × 740 and 1280 × 800), wcag2a / 2aa / 21aa / 22aa, 0 violations of any impact, as the fixture
// store_admin.
// Split (Part C §1):
//   * hosted-safe (untagged): every ADMIN_SCREENS page (e2e/helpers/kits-a11y.ts) opened and never submitted — kits
//     list (bare, search, no match, inactive filter), add kit, kits A / B / C, add tier (empty and ?copy=), the tier
//     editor on the four fixture tiers that cover every price-check status plus "not priced", the price check (all,
//     filtered), poojas list / add / edit, pooja types; dialogs opened and cancelled under expectNoActionCall (kit A
//     deactivate, the kit C activation blocker, tier Basic deactivate, the 03a variant deactivate dialog with the kit
//     warning on SAM-CAMPHOR-10G);
//   * @writes (seedKitScenario, own rows): kit form validation errors, a kit conflict, tier validation errors, a tier
//     conflict, the A11Y-13 refusal, the activation dialog with "Also activate 2 tiers", item
//     search results, and a 40-line tier whose items have 60-character names.
// The admin empty lists ("No kits yet", "Every tier passes the price check") cannot exist on a stack holding the
// fixture kits; they are pinned by the page unit tests (tests/unit/admin/kits-*-page.test.tsx).
// Not red first (plan step 27b): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test, type Page } from '@playwright/test';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { KIT, TIER } from '../../tests/fixtures/admin-kits-copy';
import { EDITOR } from '../../tests/fixtures/admin-kits-editor';
import { KIT_A, KIT_C, SHARED_VARIANT } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectAxeClean } from '../helpers/admin-a11y';
import { expectNoActionCall, paths } from '../helpers/admin-catalogue';
import { kitPaths, seedKitScenario, touchRow, type KitScenario } from '../helpers/admin-kits';
import { A_BASIC, ADMIN_SCREENS, CAMPHOR_PRODUCT_ID, seedLongItems } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

test.describe('A11Y-1 admin kit screens, read only (hosted-safe)', () => {
  for (const screen of ADMIN_SCREENS) {
    test(`A11Y-1 ${screen.id}: 0 axe violations`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
      await expectAxeClean(page, `admin-${screen.id}`);
    });
  }

  test('A11Y-1 kit A deactivate dialog (pooja named): 0 axe violations; Cancel sends nothing', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.deactivateKit, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: KIT.deactivateTitle(KIT_A.name) });
      await expect(dialog).toBeVisible();
      await expectAxeClean(page, 'admin-kit-a-deactivate-dialog');
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });

  test('A11Y-1 kit C activation blocker (inline alert, no dialog): 0 axe violations', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_C.id));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: KIT.blocker })).toBeVisible();
      await expectAxeClean(page, 'admin-kit-c-blocker');
    });
  });

  test('A11Y-1 tier Basic deactivate dialog: 0 axe violations; Cancel sends nothing', async ({ page }) => {
    await page.goto(kitPaths.tier(KIT_A.id, A_BASIC.id));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: TIER.deactivateTier, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: TIER.deactivateTierTitle(A_BASIC.name) });
      await expect(dialog).toBeVisible();
      await expectAxeClean(page, 'admin-tier-basic-deactivate-dialog');
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });

  test('A11Y-1 03a variant deactivate dialog with the kit warning (SAM-CAMPHOR-10G): 0 axe violations; Cancel sends nothing', async ({ page }) => {
    await page.goto(paths.variants(CAMPHOR_PRODUCT_ID));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: COPY.deactivateVariant(SHARED_VARIANT.sku), exact: true }).click();
      const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(SHARED_VARIANT.sku) });
      await expect(dialog).toContainText(KIT_A.name);
      await expectAxeClean(page, 'admin-03a-variant-dialog-kit-warning');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });
});

test.describe('A11Y-1 admin kit write states (@writes, own rows)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });
  const editorFor = async (page: Page, kitId: string, tierId: string) => {
    const res = await page.goto(kitPaths.tier(kitId, tierId));
    expect(res?.status()).toBe(200);
  };

  test('A11Y-1 kit form: blank name refused on the field; 0 axe violations', W, async ({ page }) => {
    await page.goto(kitPaths.kit(s.kits.ready.id));
    await page.getByLabel(KIT.kitName, { exact: true }).fill('');
    await page.getByRole('button', { name: KIT.saveChanges, exact: true }).click();
    await expect(page.getByLabel(KIT.kitName, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expectAxeClean(page, 'admin-kit-validation');
  });

  test('A11Y-1 kit conflict alert: 0 axe violations', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.kit(k.id));
    await touchRow('kits', k.id, { column: 'name', value: `E2E4A ${s.runId} Their Kit` });
    await page.getByLabel(KIT.kitName, { exact: true }).fill(`E2E4A ${s.runId} My Kit`);
    await page.getByRole('button', { name: KIT.saveChanges, exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Someone else changed this kit' })).toBeVisible();
    await expectAxeClean(page, 'admin-kit-conflict');
  });

  test('A11Y-1 activation dialog with "Also activate 2 tiers": 0 axe violations; Cancel', W, async ({ page }) => {
    const k = s.kits.dormant;
    await page.goto(kitPaths.kit(k.id));
    await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: KIT.activateTitle(k.name) });
    await expect(dialog.getByRole('checkbox', { name: KIT.alsoActivate(2), exact: true })).toBeVisible();
    await expectAxeClean(page, 'admin-kit-activate-dialog');
    await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
  });

  test('A11Y-1 tier editor validation errors (create with nothing filled in): 0 axe violations', W, async ({ page }) => {
    await page.goto(kitPaths.tierNew(s.kits.ready.id));
    await page.getByRole('button', { name: TIER.createTier, exact: true }).click();
    await expect(page.getByLabel(TIER.tierName, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(TIER.enterTierName).first()).toBeVisible();
    await expectAxeClean(page, 'admin-tier-validation');
  });

  test('A11Y-1 tier editor conflict ("Someone else changed this tier"): 0 axe violations', W, async ({ page }) => {
    const k = s.kits.ready;
    await editorFor(page, k.id, k.tiers.basic.id);
    await touchRow('kit_tiers', k.tiers.basic.id, { column: 'name', value: 'Theirs' });
    await page.getByLabel(TIER.tierName, { exact: true }).fill('Mine');
    await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();
    await expect(page.getByRole('heading', { name: EDITOR.conflictHeading })).toBeVisible();
    await expectAxeClean(page, 'admin-tier-conflict');
  });

  test('A11Y-1 / A11Y-13 tier editor refusal above the MRP total: 0 axe violations', W, async ({ page }) => {
    const k = s.kits.ready;
    await editorFor(page, k.id, k.tiers.basic.id);
    await page.getByRole('radio', { name: TIER.fixedPrice, exact: true }).check();
    await page.getByLabel(TIER.kitPrice, { exact: true }).fill('500');
    await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();
    await expect(page.getByLabel(TIER.kitPrice, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expectAxeClean(page, 'admin-tier-above-mrp');
  });

  test('A11Y-1 item search results (the scenario items, one Tamil name, one inactive): 0 axe violations', W, async ({ page }) => {
    await editorFor(page, s.kits.ready.id, s.kits.ready.tiers.standard.id);
    const box = page.getByRole('search', { name: TIER.findItems, exact: true }).getByRole('searchbox', { name: TIER.findAnItem, exact: true });
    await box.fill(s.q);
    await box.press('Enter');
    await expect(page.getByRole('button', { name: TIER.addItem(s.variants.LMP.productName, s.variants.LMP.label, s.variants.LMP.sku), exact: true })).toBeVisible();
    await expectAxeClean(page, 'admin-item-search-results');
  });

  test('A11Y-1 / A11Y-2 a 40-line tier with 60-character item names: 0 axe violations', W, async ({ page }) => {
    const k = s.kits.ready;
    const items = await seedLongItems(s, { kitId: k.id, tierId: k.tiers.standard.id, tierName: 'Standard', tierSlug: 'standard', n: 40, nameLength: 60 });
    await editorFor(page, k.id, k.tiers.standard.id);
    await expect(page.getByText(TIER.counter(40, 0, 40), { exact: true })).toBeVisible();
    await expect(page.getByText(TIER.atLimit, { exact: true })).toBeVisible();
    await expect(page.getByLabel(TIER.quantityFor(items[39].sku), { exact: true })).toBeVisible();
    await expectAxeClean(page, 'admin-tier-40-lines');
  });
});
