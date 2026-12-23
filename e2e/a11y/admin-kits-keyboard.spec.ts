// 04a step 27b — A11Y-10 (keyboard-only recipe journey at 360 px) and A11Y-11 (copy a tier) on the tier editor (spec
// Part A AC-4; Part B §10.1–§10.5, §15 focus and announcements, §17 A11Y-10, A11Y-11; Part C §2.2 row A11Y-10/11
// "admin-kits-keyboard.spec.ts: full keyboard journey, page.mouse spied unused, saved tier equals input; copy-a-tier";
// plan step 27b). Everything here seeds (seedKitScenario) and saves: @writes, ephemeral stacks only; recipes use only
// the scenario's E2E4A- variants (P12).
// Method: no page.mouse, no locator.click / fill / check — only page.keyboard (Tab, typing, Enter on buttons and
// links, Space and arrows on radios). A capture-phase listener counts trusted pointer events from before the first
// navigation (installPointerSpy) and must read 0 at the end. Announcements are read from every polite region
// (startAnnouncementLog) and each must occur exactly once.
// Builder contracts (Part B §15; component tests RecipeEditor / ItemSearch / TierEditor):
//   * an exact SKU + Enter in "Find an item" adds that item as an included line; any other text + Enter lists results
//     with item-named "Add {product}, {label} ({SKU})" buttons; after an add, focus is back in "Find an item";
//     announcement "Added {product}, {label}. {n} included items.";
//   * "Make {SKU} an optional extra" → focus on that line's "Include {SKU} in the kit price"; announcement
//     "{product}, {label} moved to optional extras.";
//   * "Remove {SKU} from this tier" → focus on the next line's Remove (included lines, then extras); announcement
//     "Removed {product}, {label}. Not saved yet.";
//   * create success → the new tier's URL, toast "Tier {name} created. …", focus on the h1;
//   * "Add a tier copying {tier}" on the kit page → tiers/new?copy=<id>: the same lines and quantities, no price,
//     "Copied {n} items from {tier}." announced, focus on the counter line, nothing saved until Save.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { KIT, TIER } from '../../tests/fixtures/admin-kits-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { UUID } from '../helpers/admin-catalogue';
import { kitAudit, kitPaths, kitSql, seedKitScenario, type KitScenario } from '../helpers/admin-kits';
import { installPointerSpy, pointerEvents, startAnnouncementLog } from '../helpers/admin-stock-a11y';
import { tabTo } from '../helpers/catalogue';
import { at360, chooseRadioByKeyboard, main, seedLongItems } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

const item = (v: { productName: string; label: string }) => `${v.productName}, ${v.label}`;
const searchbox = (page: Page) => page.getByRole('search', { name: TIER.findItems, exact: true }).getByRole('searchbox', { name: TIER.findAnItem, exact: true });

/** Tab to `target`, then press `key` on it (Enter for buttons and links). */
async function activate(page: Page, target: Locator, key: 'Enter' | 'Space' = 'Enter') {
  await tabTo(page, target);
  await page.keyboard.press(key);
}

/** Every expected announcement occurred exactly once in the log. */
async function expectAnnouncedOnce(read: () => Promise<{ region: number; text: string }[]>, expected: string[]) {
  for (const text of expected) {
    await expect.poll(async () => (await read()).filter((e) => e.text === text).length, `announced once: "${text}"`).toBe(1);
  }
}

test.describe('A11Y-10 keyboard-only recipe journey at 360 px (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('A11Y-10 create a tier by keyboard only: SKU + Enter, 2 × "Add", +1, make optional, remove, calculated 10 % off, Create; focus and announcements per §15; saved tier equals input', W, async ({ page }) => {
    test.skip(!at360(page), 'A11Y-10 is the 360 px journey');
    const k = s.kits.ready;
    const { CAM, WCK, LMP } = s.variants;
    await installPointerSpy(page);
    await page.goto(kitPaths.tierNew(k.id));
    const read = await startAnnouncementLog(page);

    // details
    await tabTo(page, page.getByLabel(TIER.tierName, { exact: true }));
    await page.keyboard.type('Keyboard');

    // 1. exact SKU + Enter adds CAM; focus stays in the search
    await tabTo(page, searchbox(page));
    await page.keyboard.type(CAM.sku);
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(TIER.quantityFor(CAM.sku), { exact: true })).toHaveValue('1');
    await expect(searchbox(page)).toBeFocused();

    // 2. search the scenario, add WCK and LMP with their "Add" buttons; focus returns to the search each time
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(s.q);
    await page.keyboard.press('Enter');
    const addWck = page.getByRole('button', { name: TIER.addItem(WCK.productName, WCK.label, WCK.sku), exact: true });
    await expect(addWck).toBeVisible();
    await activate(page, addWck);
    await expect(page.getByLabel(TIER.quantityFor(WCK.sku), { exact: true })).toHaveValue('1');
    await expect(searchbox(page)).toBeFocused();
    await activate(page, page.getByRole('button', { name: TIER.addItem(LMP.productName, LMP.label, LMP.sku), exact: true }));
    await expect(page.getByLabel(TIER.quantityFor(LMP.sku), { exact: true })).toHaveValue('1');
    await expect(searchbox(page)).toBeFocused();
    await expect(page.getByText(TIER.counter(3, 0, 3), { exact: true })).toBeVisible();

    // 3. raise WCK to 2 with its + button (focus stays on the button)
    const plusWck = page.getByRole('button', { name: TIER.increase(WCK.sku), exact: true });
    await activate(page, plusWck);
    await expect(page.getByLabel(TIER.quantityFor(WCK.sku), { exact: true })).toHaveValue('2');
    await expect(plusWck).toBeFocused();

    // 4. make LMP optional → focus on its renamed move button
    await activate(page, page.getByRole('button', { name: TIER.makeOptionalName(LMP.sku), exact: true }));
    await expect(page.getByRole('button', { name: TIER.includeName(LMP.sku), exact: true })).toBeFocused();
    await expect(page.getByText(TIER.counter(2, 1, 3), { exact: true })).toBeVisible();

    // 5. remove CAM → focus on the next line's Remove (WCK)
    await activate(page, page.getByRole('button', { name: TIER.removeName(CAM.sku), exact: true }));
    await expect(page.getByLabel(TIER.quantityFor(CAM.sku), { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: TIER.removeName(WCK.sku), exact: true })).toBeFocused();

    // 6. pricing: calculated, percentage off, 10
    await chooseRadioByKeyboard(page, page.getByRole('group', { name: TIER.pricing, exact: true }), TIER.calculated);
    await chooseRadioByKeyboard(page, page.getByRole('group', { name: TIER.discount, exact: true }), TIER.percentOff);
    await tabTo(page, page.getByLabel(TIER.discountPercent, { exact: true }));
    await page.keyboard.type('10');

    // 7. Create → new URL, toast, focus on the h1
    await activate(page, page.getByRole('button', { name: TIER.createTier, exact: true }));
    await expect(page.getByText(TIER.tierCreated('Keyboard'), { exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/admin/kits/${k.id}/tiers/${UUID.source}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

    // announcements (§15), each exactly once
    await expectAnnouncedOnce(read, [
      TIER.added(item(CAM), 1),
      TIER.added(item(WCK), 2),
      TIER.added(item(LMP), 3),
      TIER.movedToOptional(item(LMP)),
      TIER.removed(item(CAM)),
    ]);

    // the saved tier equals the input
    const tierId = new URL(page.url()).pathname.split('/').pop()!;
    const tier = (
      await kitSql<{ name: string; is_active: boolean; pricing_mode: string; discount_type: string; discount_value: string }>(
        'select name, is_active, pricing_mode, discount_type, discount_value::text from public.kit_tiers where id = $1',
        [tierId],
      )
    )[0];
    expect(tier).toEqual({ name: 'Keyboard', is_active: false, pricing_mode: 'calculated', discount_type: 'percent', discount_value: '1000' });
    expect(
      await kitSql('select variant_id::text, role, quantity, sort_order from public.kit_tier_components where tier_id = $1 order by sort_order', [tierId]),
    ).toEqual([
      { variant_id: WCK.id, role: 'included', quantity: 2, sort_order: 10 },
      { variant_id: LMP.id, role: 'optional', quantity: 1, sort_order: 20 },
    ]);
    expect((await kitAudit(tierId)).map((a) => a.action)).toEqual(['kit_tier.created']);
    expect(await pointerEvents(page), 'no pointer event during the journey').toBe(0);
  });
});

test.describe('A11Y-11 copy a tier (@writes)', () => {
  test('A11Y-11 "Add a tier copying Basic" (10 lines) by keyboard: same lines and quantities, no price, "Copied 10 items from Basic." once, nothing saved', W, async ({ page }) => {
    const s = await seedKitScenario();
    const k = s.kits.live;
    // the live kit's only tier becomes "Basic" with 10 lines, quantities 1–10 (its last tier, so the kit page offers
    // "Add a tier copying Basic")
    const items = await seedLongItems(s, { kitId: k.id, tierId: k.tiers.main.id, tierName: 'Basic', tierSlug: 'basic', n: 10, nameLength: 40, qtyByLine: true });
    const tiersBefore = (await kitSql<{ n: number }>('select count(*)::int as n from public.kit_tiers where kit_id = $1', [k.id]))[0].n;
    const auditBefore = (await kitAudit(k.tiers.main.id)).length;

    await installPointerSpy(page);
    await page.goto(kitPaths.kit(k.id));
    const copyLink = main(page).getByRole('link', { name: KIT.addTierCopying('Basic'), exact: true });
    await expect(copyLink).toHaveAttribute('href', kitPaths.tierNew(k.id, k.tiers.main.id));
    await activate(page, copyLink);
    await expect(page).toHaveURL((u) => u.pathname === kitPaths.tierNew(k.id) && u.searchParams.get('copy') === k.tiers.main.id);

    for (const [i, it] of items.entries()) {
      await expect(page.getByLabel(TIER.quantityFor(it.sku), { exact: true })).toHaveValue(String(i + 1));
    }
    const counter = page.getByText(TIER.counter(10, 0, 10), { exact: true });
    await expect(counter).toBeFocused();
    await expect(page.locator('[data-announcer="recipe"]')).toHaveText(TIER.copied(10, 'Basic'));
    const read = await startAnnouncementLog(page);
    // no price is copied: no pricing radio is chosen and no price field holds a value
    const pricing = page.getByRole('group', { name: TIER.pricing, exact: true });
    for (const r of await pricing.getByRole('radio').all()) await expect(r).not.toBeChecked();
    for (const label of [TIER.kitPrice, TIER.discountPercent, TIER.discountRupees]) {
      const f = page.getByLabel(label, { exact: true });
      if ((await f.count()) > 0) await expect(f, `${label} is empty`).toHaveValue('');
    }
    // the announcement is not repeated while the page settles
    await page.waitForTimeout(1_000);
    expect((await read()).filter((e) => e.text === TIER.copied(10, 'Basic'))).toEqual([]);

    // nothing saved
    expect((await kitSql<{ n: number }>('select count(*)::int as n from public.kit_tiers where kit_id = $1', [k.id]))[0].n).toBe(tiersBefore);
    expect((await kitAudit(k.tiers.main.id)).length).toBe(auditBefore);
    expect(await pointerEvents(page), 'no pointer event').toBe(0);
  });
});
