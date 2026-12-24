// 04a step 19 — tier editor conflicts (spec Part A AC-5, AC-8, FR-5; Part B §10.5 PRICES_CHANGED and ConflictAlert;
// A11Y-14 stale edit; Part C §2; plan step 19, P8). Seeds and submits: @writes, ephemeral stacks only.
// Contracts used (tests/unit/components/admin-kits/TierEditor.test.tsx header; copy in tests/fixtures/admin-kits-editor.ts):
//   * AC-8: a save whose seen item prices are stale → role="alert" EDITOR.pricesChanged("{SKU}, …"); nothing written;
//     the editor re-reads those items (ItemSearch by SKU), so the next "Save tier" sends today's prices and saves.
//   * A11Y-14: the second of two sessions to save gets the 03a ConflictAlert for a tier: heading "Someone else changed
//     this tier" (focused), "Another staff member saved this tier at {time}, after you opened it. Your changes are not
//     saved yet.", difference lines "Contents — theirs: {n} items · yours: {m} items" and "Kit price — theirs: {₹} ·
//     yours: {₹}" (yours = the latest settled price check); their row is untouched until "Save my version", which saves
//     the draft with their token.
import { expect, test, type Page } from '@playwright/test';
import { CONFLICT } from '../../tests/fixtures/admin-catalogue-copy';
import { TIER } from '../../tests/fixtures/admin-kits-copy';
import { EDITOR, rupees } from '../../tests/fixtures/admin-kits-editor';
import { storageStatePath } from '../../tests/fixtures/users';
import { contextAs, setPriceViaSql } from '../helpers/admin-catalogue';
import { kitAudit, kitPaths, kitSql, seedKitScenario, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

type TierDb = { fixed_price_paise: string | null; updated_at: string };
const tierDb = async (id: string) =>
  (await kitSql<TierDb>('select fixed_price_paise::text, updated_at::text from public.kit_tiers where id = $1', [id]))[0];
const linesDb = (tierId: string) =>
  kitSql<{ variant_id: string; role: string; quantity: number }>(
    'select variant_id::text, role, quantity from public.kit_tier_components where tier_id = $1 order by sort_order, id',
    [tierId],
  );
const auditCount = async (tierId: string) => (await kitAudit(tierId)).length;

const kitPrice = (page: Page) => page.getByLabel(TIER.kitPrice, { exact: true });
const priceCheck = (page: Page) => page.getByRole('region', { name: TIER.priceCheck, exact: true });
const saveTier = (page: Page) => page.getByRole('button', { name: TIER.saveTier, exact: true });

let s: KitScenario;
test.beforeEach(async () => {
  s = await seedKitScenario();
});

test.describe('AC-8 prices the admin saw (@writes)', () => {
  test('AC-8 an item price changes after the editor opened: "prices changed" alert, nothing saved; the next save uses today\'s prices', W, async ({ page }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const { WCK } = s.variants;
    await page.goto(kitPaths.tier(k.id, basic.id));
    await kitPrice(page).fill('95');
    const before = await tierDb(basic.id);
    const linesBefore = await linesDb(basic.id);
    const auditBefore = await auditCount(basic.id);

    await setPriceViaSql(WCK.id, 3500, WCK.mrpPaise); // ₹30 → ₹35 while the editor is open
    await saveTier(page).click();

    await expect(page.getByRole('alert').filter({ hasText: EDITOR.pricesChanged(WCK.sku) })).toBeVisible();
    expect(await tierDb(basic.id)).toEqual(before);
    expect(await linesDb(basic.id)).toEqual(linesBefore);
    expect(await auditCount(basic.id)).toBe(auditBefore);
    await expect(kitPrice(page)).toHaveValue('95');
    // the price check now uses today's prices: items total CAM ₹50 + 2 × WCK ₹35 = ₹120
    await expect(priceCheck(page)).toContainText(rupees(12000));

    await saveTier(page).click();
    await expect(page.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
    expect((await tierDb(basic.id)).fixed_price_paise).toBe('9500');
    expect(await auditCount(basic.id)).toBe(auditBefore + 1);
  });
});

test.describe('A11Y-14 stale edit (@writes)', () => {
  test('A11Y-14 two sessions: the second sees ConflictAlert (focused) with contents and price differences; theirs kept until "Save my version"', W, async ({ browser }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const { CAM, WCK } = s.variants;
    const ctxA = await contextAs(browser, 'store_admin');
    const ctxB = await contextAs(browser, 'store_admin');
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();
      await a.goto(kitPaths.tier(k.id, basic.id));
      await b.goto(kitPaths.tier(k.id, basic.id));

      // A: price only → ₹90
      await kitPrice(a).fill('90');
      await saveTier(a).click();
      await expect(a.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
      const theirs = await tierDb(basic.id);
      expect(theirs.fixed_price_paise).toBe('9000');
      const auditAfterA = await auditCount(basic.id);

      // B (opened before A saved): removes the wicks and asks ₹45 (Camphor alone: items ₹50, MRP total ₹60, so the
      // price passes AC-7); waits for its price check to settle on ₹45
      await b.getByRole('button', { name: TIER.removeName(WCK.sku), exact: true }).click();
      await kitPrice(b).fill('45');
      await expect(priceCheck(b).getByRole('definition').filter({ hasText: rupees(4500) })).toHaveCount(1);
      await saveTier(b).click();

      const heading = b.getByRole('heading', { name: EDITOR.conflictHeading, exact: true });
      await expect(heading).toBeFocused();
      const alert = b.getByRole('alert').filter({ has: heading });
      await expect(alert).toContainText(`${EDITOR.someone} saved this tier at `);
      await expect(alert).toContainText('after you opened it. Your changes are not saved yet.');
      await expect(alert).toContainText(CONFLICT.difference(TIER.contents, EDITOR.itemsCount(2), EDITOR.itemsCount(1)));
      await expect(alert).toContainText(CONFLICT.difference(TIER.kitPriceLabel, rupees(9000), rupees(4500)));
      // nothing of theirs is overwritten yet
      expect(await tierDb(basic.id)).toEqual(theirs);
      expect(await linesDb(basic.id)).toEqual([
        { variant_id: CAM.id, role: 'included', quantity: 1 },
        { variant_id: WCK.id, role: 'included', quantity: 2 },
      ]);
      expect(await auditCount(basic.id)).toBe(auditAfterA);
      await expect(kitPrice(b)).toHaveValue('45');

      await alert.getByRole('button', { name: CONFLICT.saveMine, exact: true }).click();
      await expect(b.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
      expect((await tierDb(basic.id)).fixed_price_paise).toBe('4500');
      expect(await linesDb(basic.id)).toEqual([{ variant_id: CAM.id, role: 'included', quantity: 1 }]);
      expect(await auditCount(basic.id)).toBe(auditAfterA + 1);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('A11Y-14 "Load their version" takes their values and sends nothing', W, async ({ browser }) => {
    const k = s.kits.ready;
    const basic = k.tiers.basic;
    const ctxA = await contextAs(browser, 'store_admin');
    const ctxB = await contextAs(browser, 'store_admin');
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();
      await a.goto(kitPaths.tier(k.id, basic.id));
      await b.goto(kitPaths.tier(k.id, basic.id));
      await kitPrice(a).fill('90');
      await saveTier(a).click();
      await expect(a.getByText(TIER.tierSaved('Basic'), { exact: true })).toBeVisible();
      const theirs = await tierDb(basic.id);

      await kitPrice(b).fill('95');
      await saveTier(b).click();
      const heading = b.getByRole('heading', { name: EDITOR.conflictHeading, exact: true });
      await expect(heading).toBeFocused();
      await b.getByRole('button', { name: CONFLICT.loadTheirs, exact: true }).click();
      await expect(heading).toBeHidden();
      await expect(kitPrice(b)).toHaveValue('90');
      expect(await tierDb(basic.id)).toEqual(theirs);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
