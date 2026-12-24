// 04a step 27b — A11Y-21 (reduced motion: transitions ≤ 0.01 s; busy states are static "Loading…" / "Checking…") and
// A11Y-17 (colour never alone, checked in forced-colors mode by text and icon, never pixels) on the admin kit screens
// (spec Part B §2 PriceCheckStatus, §8, §9, §10.4, §11, §17 A11Y-17, A11Y-21; Part C §2.2 row A11Y-16/17/21
// "*-motion.spec.ts"; plan step 27b, P8 "never opacity on text for busy / stale states").
// Split (Part C §1):
//   * hosted-safe (untagged): reduced motion on every ADMIN_SCREENS page (GET only); the kits list search held in
//     flight and the kit A deactivate dialog opened and cancelled, both inside expectNoActionCall; forced colors on the
//     fixture price-check rows, kit A's tiers list and checklist, and the kit C list row (GET only);
//   * @writes (seedKitScenario): the tier editor's live price check held in flight ("Checking…").
// Builder contracts (Part B):
//   * with prefers-reduced-motion: reduce, every transition / animation in <main> (and in an open dialog) computes to
//     ≤ 0.01 s;
//   * the kits list search in flight → a region with aria-busy="true" containing the text "Loading…" (03a BusyRegion);
//   * the live price check in flight → the region "Price check" shows the static text "Checking…" outside its result
//     line (role="status", which announces only settled results, A11Y-12), without motion, and no text in the panel
//     is faded with opacity < 1 (P8);
//   * forced colors: PriceCheckStatus shows its text with an icon; "Popular", "Shown first", "Active" and "Inactive"
//     are text; each checklist item shows its text with an icon (03a §7 rule: icon + text).
// Not red first (plan step 27b): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test, type Locator } from '@playwright/test';
import { STATUS } from '../../tests/fixtures/admin-catalogue-copy';
import { KIT, KIT_LIST, PRICE_CHECK, PRICE_CHECK_STATUS, TIER } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, KIT_B, KIT_C } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectNoActionCall } from '../helpers/admin-catalogue';
import { kitPaths, kitRow, seedKitScenario, tierCard, type KitScenario } from '../helpers/admin-kits';
import { maxMotionSeconds } from '../helpers/catalogue';
import { A_COMPLETE, ADMIN_SCREENS, B_STANDARD, C_OVER, expectTextAndIcon, fadedText, main } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };
const LOADING = 'Loading…';

test.use({ storageState: storageStatePath('store_admin') });

/**
 * The smallest element around `text` inside `scope` that also holds an <svg> (the status with its icon). The name test
 * is `local-name()`: <svg> is in the SVG namespace, so a plain `.//svg` step never matches it in an HTML document.
 */
const withIcon = (scope: Locator, text: string | RegExp) =>
  scope.getByText(text, { exact: typeof text === 'string' }).first().locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]');

test.describe('A11Y-21 reduced motion (hosted-safe)', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const screen of ADMIN_SCREENS) {
    test(`A11Y-21 ${screen.id}: nothing in main moves under reduced motion`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      expect(await maxMotionSeconds(main(page))).toBeLessThanOrEqual(0.01);
    });
  }

  test('A11Y-21 the kits list search in flight: aria-busy with the static text "Loading…", no motion (GET only, no action sent)', async ({ page }) => {
    await page.goto(kitPaths.kits);
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/admin/kits?*', async (route) => {
      if (new URL(route.request().url()).searchParams.get('q') === 'Navagraha') await held;
      await route.continue();
    });
    await expectNoActionCall(page, async () => {
      await main(page).getByLabel(KIT_LIST.searchKits, { exact: true }).fill('Navagraha');
      await main(page).getByRole('button', { name: KIT_LIST.search, exact: true }).click();
      const busy = main(page).locator('[aria-busy="true"]');
      await expect(busy.first()).toBeAttached();
      await expect(busy.first()).toContainText(LOADING);
      expect(await maxMotionSeconds(busy.first())).toBeLessThanOrEqual(0.01);
      release();
      await expect(page).toHaveURL((u) => u.searchParams.get('q') === 'Navagraha');
      await expect(main(page).locator('[aria-busy="true"]')).toHaveCount(0);
    });
    await expect(kitRow(page, KIT_B.name)).toHaveCount(1);
  });

  test('A11Y-21 the kit A deactivate dialog opens without motion; Cancel sends nothing', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.deactivateKit, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: KIT.deactivateTitle(KIT_A.name) });
      await expect(dialog).toBeVisible();
      expect(await maxMotionSeconds(dialog)).toBeLessThanOrEqual(0.01);
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });
});

test.describe('A11Y-17 colour never alone, forced colors (hosted-safe)', () => {
  test.use({ forcedColors: 'active' });

  test('A11Y-17 price check: each fixture row shows its status as text with an icon; "Kit inactive" / "Tier inactive" are text', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    const table = page.getByRole('table', { name: PRICE_CHECK.caption, exact: true });
    const row = (kit: string, tier: string) =>
      table.getByRole('row').filter({ has: page.getByRole('heading', { level: 3, name: PRICE_CHECK.rowTitle(kit, tier), exact: true }) });
    for (const [kit, tier, status] of [
      [KIT_B.name, B_STANDARD.name, PRICE_CHECK_STATUS.above_items_total],
      [KIT_A.name, A_COMPLETE.name, PRICE_CHECK_STATUS.discount_over_limit('15')],
      [KIT_C.name, C_OVER.name, PRICE_CHECK_STATUS.above_mrp_total],
    ] as const) {
      await expectTextAndIcon(withIcon(row(kit, tier), status), `${kit} · ${tier}: "${status}"`);
    }
    await expect(row(KIT_C.name, C_OVER.name).getByText(PRICE_CHECK.kitInactive, { exact: true })).toBeVisible();
    await expect(row(KIT_C.name, C_OVER.name).getByText(PRICE_CHECK.tierInactive, { exact: true })).toBeVisible();
  });

  test('A11Y-17 kit A tiers list: PriceCheckStatus text + icon; "Popular", "Shown first", "Active" as text; checklist items text + icon', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    await expectTextAndIcon(withIcon(tierCard(page, 'Basic'), PRICE_CHECK_STATUS.ok), 'Basic "Price check OK"');
    await expectTextAndIcon(withIcon(tierCard(page, 'Complete'), PRICE_CHECK_STATUS.discount_over_limit('15')), 'Complete "Discount over 15%"');
    const standard = tierCard(page, 'Standard');
    for (const text of [KIT.popular, KIT.shownFirst, STATUS.active]) await expect(standard.getByText(text, { exact: true }).first()).toBeVisible();
    const items = page.getByRole('list', { name: KIT.checklist, exact: true }).getByRole('listitem');
    const n = await items.count();
    expect(n).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < n; i++) await expectTextAndIcon(items.nth(i), `checklist item ${i + 1}`);
  });

  test('A11Y-17 kits list: kit C says "Inactive" in text and its price check summary is text', async ({ page }) => {
    await page.goto(`${kitPaths.kits}?q=${encodeURIComponent(KIT_C.name)}`);
    const row = kitRow(page, KIT_C.name);
    await expect(row.getByText(STATUS.inactive, { exact: true }).first()).toBeVisible();
    await expect(row).toContainText(KIT_LIST.attention(1));
  });
});

test.describe('A11Y-21 live price check in flight (@writes)', () => {
  test.use({ reducedMotion: 'reduce' });
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('A11Y-21 / P8 a quantity change: the result line reads "Checking…" while the preview is held, without motion or faded text; then settles', W, async ({ page }) => {
    const k = s.kits.ready;
    const cam = s.variants.CAM;
    await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
    const region = page.getByRole('region', { name: TIER.priceCheck, exact: true });
    const result = region.getByRole('status');
    await expect(result).not.toHaveText(TIER.checking);

    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    let heldOnce = false;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (!heldOnce && req.method() === 'POST' && req.headers()['next-action']) {
        heldOnce = true;
        await held;
      }
      await route.continue();
    });
    await page.getByRole('button', { name: TIER.increase(cam.sku), exact: true }).click();
    // Part B §10.4 "Updating: … 'Checking…'": the static text sits in the panel, outside the result line, so the line
    // (role="status") announces only the settled result once (A11Y-12, admin-kits-focus.spec.ts "settles once").
    const checking = region.getByText(TIER.checking, { exact: true });
    await expect(checking).toBeVisible();
    await expect(result).not.toHaveText(TIER.checking);
    expect(await maxMotionSeconds(region)).toBeLessThanOrEqual(0.01);
    expect(await fadedText(region), 'no text in the price check panel is faded while checking').toEqual([]);
    release();
    await expect(checking).toHaveCount(0);
    await expect(result).not.toHaveText(TIER.checking);
    expect(heldOnce, 'the preview request was held').toBe(true);
    expect(await fadedText(region)).toEqual([]);
  });
});
