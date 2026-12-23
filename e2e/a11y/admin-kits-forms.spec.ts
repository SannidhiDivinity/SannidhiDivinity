// 04a step 27b — A11Y-15 labels and names on the admin kit screens (spec Part B §8–§13, §17 A11Y-15; Part C §2.2 row
// A11Y-15/18 "admin-kits-forms.spec.ts: labels, groups, item-named controls"; plan step 27b, P11: labels are also pinned
// by component tests, one e2e page each).
// Split (Part C §1):
//   * hosted-safe (untagged): GET-only visits as the fixture store_admin to add kit, add pooja, the price check and the
//     tier editor on fixture tiers (kit B Standard: fixed price; kit A Standard: percentage off; kit A Basic: recipe
//     lines), and kit A's tiers list. Nothing is typed or submitted;
//   * @writes (seedKitScenario): "Discount (₹)" after choosing "Rupees off" (a change runs the live price check), and
//     the item search results' "Add {product}, {label} ({SKU})" buttons.
// Builder contracts (Part B, A11Y-15): getByLabel resolves each field by its exact visible label; the pricing radios
// sit in fieldsets with legends "Pricing" and "Discount" (role group); every repeated control names its item, so no
// button or link in a repeated list is named only "Edit", "Fix", "Add", "Remove", "Make optional", "Make included",
// "Increase" or "Decrease"; every visible form control in main has an accessible name.
// Not red first (plan step 27b): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test, type Page } from '@playwright/test';
import { KIT, POOJA, PRICE_CHECK, TIER } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, KIT_B, KIT_C } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { kitPaths, seedKitScenario, type KitScenario } from '../helpers/admin-kits';
import { A_BASIC, A_COMPLETE, A_STANDARD, B_STANDARD, C_OVER, main } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };
const GENERIC = ['Edit', 'Fix', 'Add', 'Remove', 'Make optional', 'Make included', 'Increase', 'Decrease', '+', '−', '-'];

test.use({ storageState: storageStatePath('store_admin') });

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

/** Every visible control in main has a non-empty accessible name; no button or link carries only a generic name. */
async function expectNamedControls(page: Page, label: string) {
  const controls = main(page).locator('a[href], button, input:not([type=hidden]), select, textarea');
  for (const loc of await controls.all()) {
    if (await loc.isVisible()) await expect(loc, `${label}: ${await loc.evaluate((e) => e.outerHTML.slice(0, 80))}`).toHaveAccessibleName(/\S/);
  }
  for (const name of GENERIC) {
    await expect(main(page).getByRole('button', { name, exact: true }), `${label}: a button named only "${name}"`).toHaveCount(0);
    await expect(main(page).getByRole('link', { name, exact: true }), `${label}: a link named only "${name}"`).toHaveCount(0);
  }
}

test.describe('A11Y-15 labels, groups and item-named controls (hosted-safe)', () => {
  test('A11Y-15 add kit: "Kit name" and "Pooja (optional)" resolve; every control named', async ({ page }) => {
    await page.goto(kitPaths.kitNew);
    await expect(field(page, KIT.kitName)).toBeEditable();
    await expect(field(page, KIT.poojaOptional)).toBeVisible();
    await expectNamedControls(page, 'add kit');
  });

  test('A11Y-15 add pooja: "Pooja type (optional)" resolves; every control named', async ({ page }) => {
    await page.goto(kitPaths.poojaNew);
    await expect(field(page, POOJA.poojaType)).toBeVisible();
    await expect(field(page, POOJA.poojaName)).toBeEditable();
    await expectNamedControls(page, 'add pooja');
  });

  test('A11Y-15 kit A tiers list: "Edit tier {name}" for each tier; no bare "Edit"', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    for (const t of KIT_A.tiers) await expect(main(page).getByRole('link', { name: KIT.editTier(t.name), exact: true })).toHaveCount(1);
    await expectNamedControls(page, 'kit A page');
  });

  test('A11Y-15 tier editor, fixed price (kit B Standard): "Tier name", "Find an item", "Kit price (₹)", group "Pricing"', async ({ page }) => {
    await page.goto(kitPaths.tier(KIT_B.id, B_STANDARD.id));
    await expect(field(page, TIER.tierName)).toHaveValue(B_STANDARD.name);
    await expect(page.getByRole('searchbox', { name: TIER.findAnItem, exact: true })).toBeVisible();
    await expect(field(page, TIER.kitPrice)).toHaveValue('499');
    const pricing = page.getByRole('group', { name: TIER.pricing, exact: true });
    await expect(pricing.getByRole('radio', { name: TIER.fixedPrice, exact: true })).toBeChecked();
    await expect(pricing.getByRole('radio', { name: TIER.calculated, exact: true })).not.toBeChecked();
    await expectNamedControls(page, 'tier editor kit B Standard');
  });

  test('A11Y-15 tier editor, percentage off (kit A Standard): group "Discount" and "Discount (%)" = 10', async ({ page }) => {
    await page.goto(kitPaths.tier(KIT_A.id, A_STANDARD.id));
    const discount = page.getByRole('group', { name: TIER.discount, exact: true });
    await expect(discount.getByRole('radio', { name: TIER.percentOff, exact: true })).toBeChecked();
    await expect(field(page, TIER.discountPercent)).toHaveValue('10');
    await expect(page.getByRole('group', { name: TIER.pricing, exact: true }).getByRole('radio', { name: TIER.calculated, exact: true })).toBeChecked();
    await expectNamedControls(page, 'tier editor kit A Standard');
  });

  test('A11Y-15 tier editor recipe (kit A Basic): each line\'s quantity, −, +, move and remove name its SKU', async ({ page }) => {
    await page.goto(kitPaths.tier(KIT_A.id, A_BASIC.id));
    for (const line of A_BASIC.included) {
      await expect(field(page, TIER.quantityFor(line.sku))).toHaveValue(String(line.qty));
      for (const name of [TIER.decrease(line.sku), TIER.increase(line.sku), TIER.makeOptionalName(line.sku), TIER.removeName(line.sku)]) {
        await expect(main(page).getByRole('button', { name, exact: true }), name).toHaveCount(1);
      }
    }
    await expectNamedControls(page, 'tier editor kit A Basic');
  });

  test('A11Y-15 price check: "Warn when a kit\'s discount is more than (%)" and "Fix price for {kit}, {tier}" on each fixture row', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    await expect(field(page, PRICE_CHECK.limitLabel)).toHaveValue('15');
    for (const [kit, tier] of [
      [KIT_B.name, B_STANDARD.name],
      [KIT_A.name, A_COMPLETE.name],
      [KIT_C.name, C_OVER.name],
    ] as const) {
      await expect(main(page).getByRole('link', { name: PRICE_CHECK.fixName(kit, tier), exact: true })).toHaveCount(1);
    }
    await expectNamedControls(page, 'price check');
  });
});

test.describe('A11Y-15 names that need an interaction (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });
  test('A11Y-15 "Rupees off" reveals "Discount (₹)"; the search results name each "Add {product}, {label} ({SKU})"', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.tier(k.id, k.tiers.standard.id));
    const discount = page.getByRole('group', { name: TIER.discount, exact: true });
    await discount.getByRole('radio', { name: TIER.rupeesOff, exact: true }).check();
    await expect(field(page, TIER.discountRupees)).toBeEditable();
    await expect(field(page, TIER.discountPercent)).toHaveCount(0);

    const search = page.getByRole('search', { name: TIER.findItems, exact: true });
    const box = search.getByRole('searchbox', { name: TIER.findAnItem, exact: true });
    await box.fill(s.q);
    await box.press('Enter');
    // LMP is not in the Standard tier yet: it has an item-named "Add" button (visible text "Add")
    const lmp = s.variants.LMP;
    const add = search.getByRole('button', { name: TIER.addItem(lmp.productName, lmp.label, lmp.sku), exact: true });
    await expect(add).toHaveText(TIER.add);
    await expectNamedControls(page, 'tier editor with search results');
  });
});
