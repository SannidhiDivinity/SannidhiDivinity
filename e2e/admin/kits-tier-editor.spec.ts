// 04a step 18 — the tier editor: details, contents, price and save (spec Part A AC-4, AC-5, AC-7, AC-9, FR-4; Part B
// §10.1–§10.3, §10.5 save; A11Y-8 tier editor part (no-JS price save and `?copy=`), A11Y-13; Part C §2 / §3; plan
// step 18, P12). Everything here seeds (seedKitScenario) and submits: @writes, ephemeral stacks only. Recipes use only
// the scenario's E2E4A- variants (P12).
// Contracts used (fixed by the component tests; restated so the builder needs nothing else):
//   * TierEditor (tests/unit/components/admin-kits/TierEditor.test.tsx): Input "Tier name"; Select "Start with the
//     contents of" + button "Copy" in a separate GET form (?copy=<tier id>); checkbox "Show the 'Popular' label";
//     submit "Create tier" / "Save tier"; toasts "Tier {name} created. …" / "Tier {name} saved."; a create lands on
//     /admin/kits/<kit>/tiers/<new id>; without JS the copied lines are a read-only list ("{product}, {label}",
//     "Qty {n}") with "Changing the contents needs JavaScript." and hidden line inputs, so a no-JS save keeps the recipe.
//   * RecipeEditor / ItemSearch: searchbox "Find an item" inside the search landmark "Find items to add"; an exact SKU
//     + Enter adds that item as an included line; per-line controls "Quantity for {SKU}", "Increase quantity of
//     {SKU}", "Remove {SKU} from this tier".
//   * PricingFields: radios "Fixed price" / "Calculated from the items"; "Kit price (₹)"; radios "No discount" /
//     "Percentage off" / "Rupees off".
//   * Save failures: a throw (here: the response is lost after the server ran) → role="alert" "We couldn't save the
//     tier. Please try again." with the SAME idempotency key on retry, so the retry is a replay (AC-5).
//   * KIT_PRICE_ABOVE_MRP → "Kit price (₹)" aria-invalid, its description the spec Part B message naming the MRP total,
//     focus on it (A11Y-13).
import { expect, test, type Page, type Route } from '@playwright/test';
import { TIER } from '../../tests/fixtures/admin-kits-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import { UUID } from '../helpers/admin-catalogue';
import { kitAudit, kitPaths, kitSql, seedKitScenario, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

/** Spec Part B §10.5 refusal text (literal copy; never imported from src/). */
const aboveMrpTotal = (mrp: string) =>
  `The kit price can't be more than the MRP total of its included items (${mrp}). Lower the price or change the items.`;

type TierDb = {
  name: string;
  slug: string;
  is_active: boolean;
  sort_order: number;
  pricing_mode: string;
  fixed_price_paise: string | null;
  discount_type: string;
  discount_value: string;
  updated_at: string;
};
const tierDb = async (id: string): Promise<TierDb | undefined> =>
  (
    await kitSql<TierDb>(
      'select name, slug, is_active, sort_order, pricing_mode, fixed_price_paise::text, discount_type, discount_value::text, updated_at::text from public.kit_tiers where id = $1',
      [id],
    )
  )[0];
type LineDb = { variant_id: string; role: string; quantity: number; sort_order: number };
const linesDb = (tierId: string) =>
  kitSql<LineDb>(
    'select variant_id::text, role, quantity, sort_order from public.kit_tier_components where tier_id = $1 order by sort_order, id',
    [tierId],
  );
const tiersNamed = (kitId: string, name: string) =>
  kitSql<{ id: string }>('select id::text from public.kit_tiers where kit_id = $1 and name = $2', [kitId, name]);
const popularOf = async (kitId: string) =>
  (await kitSql<{ p: string | null }>('select popular_tier_id::text as p from public.kits where id = $1', [kitId]))[0]?.p ?? null;
const actions = async (tierId: string) => (await kitAudit(tierId)).map((a) => a.action);
/** Audit actions written for a tier since `before` (the seed may have written its own entries). */
const newActions = async (tierId: string, before: string[]) => (await actions(tierId)).slice(before.length);

const tierIdFromUrl = (page: Page, kitId: string): string => {
  const m = new RegExp(`/admin/kits/${kitId}/tiers/(${UUID.source})$`).exec(new URL(page.url()).pathname);
  if (!m) throw new Error(`not on a tier page: ${page.url()}`);
  return m[1];
};

/** Adds an item by its exact SKU + Enter in the item search (the RecipeEditor adds it as an included line). */
async function addBySku(page: Page, sku: string) {
  const search = page.getByRole('search', { name: TIER.findItems, exact: true });
  const box = search.getByRole('searchbox', { name: TIER.findAnItem, exact: true });
  await box.fill(sku);
  await box.press('Enter');
  await expect(page.getByLabel(TIER.quantityFor(sku), { exact: true })).toBeVisible();
}

const kitPrice = (page: Page) => page.getByLabel(TIER.kitPrice, { exact: true });

let s: KitScenario;
test.beforeEach(async () => {
  s = await seedKitScenario();
});

test.describe('AC-4 one save per tier (@writes)', () => {
  test('AC-4 create via "Copy" (?copy=) plus a searched item: inactive tier, lines in order (sort_order 10·n), one kit_tier.created', W, async ({ page }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const { CAM, WCK, LMP } = s.variants;
    await page.goto(kitPaths.tierNew(k.id));
    await page.getByLabel(TIER.startWith, { exact: true }).selectOption({ label: TIER.copyOption('Basic', 2) });
    await page.getByRole('button', { name: TIER.copy, exact: true }).click();
    await expect(page).toHaveURL((u) => u.pathname === kitPaths.tierNew(k.id) && u.searchParams.get('copy') === basic.id);
    await expect(page.getByText(TIER.copied(2, 'Basic'), { exact: true })).toBeVisible();
    await expect(page.getByLabel(TIER.quantityFor(CAM.sku), { exact: true })).toHaveValue('1');
    await expect(page.getByLabel(TIER.quantityFor(WCK.sku), { exact: true })).toHaveValue('2');

    await page.getByLabel(TIER.tierName, { exact: true }).fill('Festival');
    await addBySku(page, LMP.sku);
    await page.getByRole('button', { name: TIER.increase(CAM.sku), exact: true }).click();
    await expect(page.getByLabel(TIER.quantityFor(CAM.sku), { exact: true })).toHaveValue('2');
    await page.getByRole('radio', { name: TIER.calculated, exact: true }).check();
    await page.getByRole('radio', { name: TIER.noDiscount, exact: true }).check();
    await page.getByRole('button', { name: TIER.createTier, exact: true }).click();

    await expect(page.getByText(TIER.tierCreated('Festival'), { exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/admin/kits/${k.id}/tiers/${UUID.source}$`));
    const tierId = tierIdFromUrl(page, k.id);
    expect(tierId).not.toBe(basic.id);
    const row = await tierDb(tierId);
    expect(row).toMatchObject({ name: 'Festival', slug: 'festival', is_active: false, pricing_mode: 'calculated', fixed_price_paise: null, discount_type: 'none', discount_value: '0' });
    expect(row!.sort_order).toBe(40); // new tier: max(display order of the kit's tiers) + 10 [tester]
    expect(await linesDb(tierId)).toEqual([
      { variant_id: CAM.id, role: 'included', quantity: 2, sort_order: 10 },
      { variant_id: WCK.id, role: 'included', quantity: 2, sort_order: 20 },
      { variant_id: LMP.id, role: 'included', quantity: 1, sort_order: 30 },
    ]);
    expect(await actions(tierId)).toEqual(['kit_tier.created']);
    // the source tier is untouched by the copy
    expect(await linesDb(basic.id)).toEqual([
      { variant_id: CAM.id, role: 'included', quantity: 1, sort_order: 10 },
      { variant_id: WCK.id, role: 'included', quantity: 2, sort_order: 20 },
    ]);
  });

  test('AC-4 edit replaces the whole recipe in one save; one kit_tier.updated; "Add another tier copying" appears', W, async ({ page }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const { CAM, WCK, LMP } = s.variants;
    const auditBefore = await actions(basic.id);
    await page.goto(kitPaths.tier(k.id, basic.id));
    await page.getByRole('button', { name: TIER.removeName(WCK.sku), exact: true }).click();
    await addBySku(page, LMP.sku);
    const save = page.getByRole('button', { name: TIER.saveTier, exact: true });
    await save.click();

    await expect(page.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
    await expect(save).toBeFocused();
    await expect(page.getByRole('link', { name: TIER.addAnotherCopying('Basic'), exact: true })).toHaveAttribute('href', kitPaths.tierNew(k.id, basic.id));
    expect(await linesDb(basic.id)).toEqual([
      { variant_id: CAM.id, role: 'included', quantity: 1, sort_order: 10 },
      { variant_id: LMP.id, role: 'included', quantity: 1, sort_order: 20 },
    ]);
    expect(await newActions(basic.id, auditBefore)).toEqual(['kit_tier.updated']);
    expect((await tierDb(basic.id))!.fixed_price_paise).toBe('10000');
  });
});

test.describe('AC-5 replays (@writes)', () => {
  async function fillNewTier(page: Page, name: string) {
    await page.goto(kitPaths.tierNew(s.kits.ready.id));
    await page.getByLabel(TIER.tierName, { exact: true }).fill(name);
    await addBySku(page, s.variants.CAM.sku);
    await page.getByRole('radio', { name: TIER.fixedPrice, exact: true }).check();
    await kitPrice(page).fill('40');
  }

  test('AC-5 double-click "Create tier" → one tier, one kit_tier.created', W, async ({ page }) => {
    const k = s.kits.ready;
    await fillNewTier(page, 'Twice');
    await page.getByRole('button', { name: TIER.createTier, exact: true }).dblclick();
    await expect(page.getByText(TIER.tierCreated('Twice'), { exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/admin/kits/${k.id}/tiers/${UUID.source}$`));
    const rows = await tiersNamed(k.id, 'Twice');
    expect(rows).toHaveLength(1);
    expect(await actions(rows[0].id)).toEqual(['kit_tier.created']);
    expect((await tierDb(rows[0].id))!.fixed_price_paise).toBe('4000');
  });

  test('AC-5 response lost after the server saved → "couldn\'t save" alert; the retry replays: one tier, one audit', W, async ({ page }) => {
    const k = s.kits.ready;
    await fillNewTier(page, 'Lost');
    let lost = 0;
    const loseFirstSave = async (route: Route) => {
      const req = route.request();
      const body = req.postData() ?? '';
      if (lost === 0 && req.method() === 'POST' && req.headers()['next-action'] && body.includes('idempotencyKey')) {
        lost++;
        await route.fetch(); // the server runs the save …
        return route.abort('failed'); // … and the browser never sees the answer
      }
      return route.continue();
    };
    await page.route('**/*', loseFirstSave);
    const create = page.getByRole('button', { name: TIER.createTier, exact: true });
    await create.click();
    await expect(page.getByRole('alert').filter({ hasText: TIER.saveFailed })).toBeVisible();
    await page.unroute('**/*', loseFirstSave);
    expect(lost).toBe(1);
    const saved = await tiersNamed(k.id, 'Lost');
    expect(saved).toHaveLength(1); // the lost save did happen
    await expect(page.getByLabel(TIER.tierName, { exact: true })).toHaveValue('Lost');

    await create.click();
    await expect(page.getByText(TIER.tierCreated('Lost'), { exact: true })).toBeVisible();
    // the toast can show before the client navigation to the new tier's page ends: wait for the URL, then read it
    await expect(page).toHaveURL(new RegExp(`/admin/kits/${k.id}/tiers/${saved[0].id}$`));
    expect(tierIdFromUrl(page, k.id)).toBe(saved[0].id);
    expect(await tiersNamed(k.id, 'Lost')).toHaveLength(1);
    expect(await actions(saved[0].id)).toEqual(['kit_tier.created']);
  });
});

test.describe('AC-7 / A11Y-13 refusal shows numbers (@writes)', () => {
  test('A11Y-13 fixed price above the MRP total: "Kit price (₹)" invalid with the MRP total, focused; nothing written', W, async ({ page }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const before = await tierDb(basic.id);
    const linesBefore = await linesDb(basic.id);
    const auditBefore = await actions(basic.id);
    await page.goto(kitPaths.tier(k.id, basic.id));
    await kitPrice(page).fill('150'); // MRP total ₹140 (CAM 1 × ₹60 + WCK 2 × ₹40)
    await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();

    const field = kitPrice(page);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(new RegExp(aboveMrpTotal('₹140').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('150');
    expect(await tierDb(basic.id)).toEqual(before);
    expect(await linesDb(basic.id)).toEqual(linesBefore);
    expect(await newActions(basic.id, auditBefore)).toEqual([]);
  });
});

test.describe('AC-9 Popular (@writes)', () => {
  test('AC-9 ticking Popular on one tier moves it from the other in the same save', W, async ({ page }) => {
    const k = s.kits.ready;
    const { basic, standard } = k.tiers;
    const popular = page.getByRole('checkbox', { name: TIER.popularCheckbox, exact: true });

    await page.goto(kitPaths.tier(k.id, standard.id));
    await popular.check();
    await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();
    await expect(page.getByText(TIER.tierSaved('Standard'), { exact: true })).toBeVisible();
    expect(await popularOf(k.id)).toBe(standard.id);

    await page.goto(kitPaths.tier(k.id, basic.id));
    await expect(popular).not.toBeChecked();
    await expect(popular).toHaveAccessibleDescription(TIER.popularHelper('Standard'));
    await popular.check();
    await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();
    await expect(page.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
    expect(await popularOf(k.id)).toBe(basic.id);

    await page.goto(kitPaths.tier(k.id, standard.id));
    await expect(popular).not.toBeChecked();
  });
});

test.describe('A11Y-8 tier editor without JavaScript (@writes)', () => {
  test('A11Y-8 the price fields save without JS; the recipe is kept', W, async ({ browser }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const linesBefore = await linesDb(basic.id);
    const auditBefore = await actions(basic.id);
    const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: storageStatePath('store_admin') });
    try {
      const page = await ctx.newPage();
      await page.goto(kitPaths.tier(k.id, basic.id));
      await expect(page.getByText(TIER.needsJs, { exact: true })).toBeVisible();
      await kitPrice(page).fill('90');
      await page.getByRole('button', { name: TIER.saveTier, exact: true }).click();
      await page.waitForLoadState('load');
      await expect.poll(async () => (await tierDb(basic.id))!.fixed_price_paise).toBe('9000');
      expect(await linesDb(basic.id)).toEqual(linesBefore);
      expect(await newActions(basic.id, auditBefore)).toEqual(['kit_tier.updated']);
    } finally {
      await ctx.close();
    }
  });

  test('A11Y-8 "Start with the contents of" works without JS via ?copy=: read-only list and the JS note', W, async ({ browser }) => {
    const k = s.kits.ready;
    const { CAM, WCK } = s.variants;
    const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: storageStatePath('store_admin') });
    try {
      const page = await ctx.newPage();
      await page.goto(kitPaths.tierNew(k.id));
      await page.getByLabel(TIER.startWith, { exact: true }).selectOption({ label: TIER.copyOption('Basic', 2) });
      await page.getByRole('button', { name: TIER.copy, exact: true }).click();
      await expect(page).toHaveURL((u) => u.pathname === kitPaths.tierNew(k.id) && u.searchParams.get('copy') === k.tiers.basic.id);
      const main = page.getByRole('main');
      await expect(main).toContainText(`${CAM.productName}, ${CAM.label}`);
      await expect(main).toContainText(`${WCK.productName}, ${WCK.label}`);
      await expect(main).toContainText('Qty 1');
      await expect(main).toContainText('Qty 2');
      await expect(page.getByText(TIER.needsJs, { exact: true })).toBeVisible();
      await expect(page.getByLabel(TIER.startWith, { exact: true })).toHaveValue(k.tiers.basic.id);
      // nothing was written by the copy (it is a GET)
      expect(await kitSql('select id from public.kit_tiers where kit_id = $1', [k.id])).toHaveLength(k.tierList.length);
    } finally {
      await ctx.close();
    }
  });
});
