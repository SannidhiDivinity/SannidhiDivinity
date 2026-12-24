// 04a step 27b — A11Y-2 (360 px, no sideways scroll, including a tier editor with 40 lines and 60-character names; the
// sub-nav wraps; admin tables are cards with an h3 each), A11Y-16 (targets ≥ 44 × 44 px, primary buttons 48 px tall,
// none overlapping) and A11Y-19 (Tamil values carry lang="ta" and wrap; the storefront shows English names only) for
// the admin kit screens (spec Part B §0, §1, §8–§13, §17 A11Y-2, A11Y-16, A11Y-19; Part C §2.2 rows A11Y-2,
// A11Y-16/17/21, A11Y-19; plan step 27b).
// Split (Part C §1):
//   * hosted-safe (untagged): GET-only visits as the fixture store_admin to ADMIN_SCREENS (e2e/helpers/kits-a11y.ts)
//     and guest visits to the storefront kit pages, measured in the mobile-360 project (skipped on desktop) except
//     the A11Y-19 checks, which run in both projects;
//   * @writes (seedKitScenario, own rows): the 40-line tier with 60-character item names; item search results and
//     the recipe lines with the scenario's Tamil product name; recipe and search targets.
// Builder contracts (Part B):
//   * at 360 × 740: documentElement.scrollWidth ≤ 360 and nothing in <main> is wider than its box unless that box
//     scrolls or clips itself;
//   * "Kit sections" (`nav`) is a 2 × 2 grid below 640 px: 4 links on 2 rows, inside the viewport, each link ≥ 48 px
//     tall and ≥ 44 px wide;
//   * below 1024 px no admin kit table shows as a table (kits list, poojas list, price check, pooja types): rows render
//     as cards (`display: contents` table, sr-only thead), each row holding one h3;
//   * targets ≥ 44 × 44 px, none overlapping: sub-nav links, the recipe line buttons "Decrease / Increase quantity of
//     {SKU}", "Make {SKU} an optional extra", "Remove {SKU} from this tier", and the search results' "Add …" buttons;
//     primary buttons 48 px tall: "Add kit", "Create kit", "Save changes", "Create tier", "Save tier", "Create pooja";
//   * every text node or input value in Tamil script sits inside (or is) an element with lang="ta"; storefront <main>
//     shows no Tamil text (02 rule: English UI at launch).
// Not red first (plan step 27b): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { H1, KIT, KITS_SUBNAV, KIT_LIST, POOJA, TIER } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, POOJAS } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectPrimaryHeight } from '../helpers/admin-a11y';
import { kitPaths, kitSections, seedKitScenario, type KitScenario } from '../helpers/admin-kits';
import { expectNavFits, expectStockTargets, tamilValuesTagged } from '../helpers/admin-stock-a11y';
import { expectNoHorizontalScroll, overflowingWithoutOwnScroll } from '../helpers/catalogue';
import { A_BASIC, A_STANDARD, ADMIN_SCREENS, at360, main, seedLongItems, tamilTexts } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

async function fits(page: Page, label: string) {
  await expectNoHorizontalScroll(page, label);
  expect(await overflowingWithoutOwnScroll(page), `${label}: elements overflowing without their own scroll`).toEqual([]);
}

/** Visible data tables in main (a `display: contents` / hidden table does not count). */
async function visibleTables(page: Page): Promise<number> {
  return main(page)
    .locator('table')
    .evaluateAll(
      (els) =>
        els.filter((t) => {
          const r = t.getBoundingClientRect();
          const cs = getComputedStyle(t);
          return cs.display !== 'contents' && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1;
        }).length,
    );
}

/** A11Y-16: the recipe line buttons of one tier editor (all SKUs on the page). */
function recipeButtons(page: Page): Locator {
  return main(page).getByRole('button', { name: /^(Decrease quantity of |Increase quantity of |Make .+ an optional extra$|Include .+ in the kit price$|Remove .+ from this tier$)/ });
}

/** Tamil-script input values that are not on an element with lang="ta" (the Tamil name fields). */
async function untaggedTamilInputs(scope: Locator): Promise<string[]> {
  return scope.locator('input, textarea').evaluateAll((els) =>
    els
      .filter((e) => /[\u0B80-\u0BFF]/.test((e as HTMLInputElement).value ?? '') && !e.closest('[lang="ta"]'))
      .map((e) => (e as HTMLInputElement).value.slice(0, 40)),
  );
}

// ------------------------------------------------------------------------------------------------ hosted-safe
test.describe('A11Y-2 admin kit screens at 360 px (hosted-safe)', () => {
  for (const screen of ADMIN_SCREENS) {
    test(`A11Y-2 ${screen.id}: no sideways scroll at 360 px; the sub-nav fits`, async ({ page }) => {
      test.skip(!at360(page), 'A11Y-2 is measured at 360 px');
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      await fits(page, screen.id);
      await expectNavFits(page, kitSections(page), `${screen.id} "Kit sections"`);
    });
  }

  test('A11Y-2 / A11Y-16 "Kit sections" is a 2 × 2 grid at 360 px; each link ≥ 48 px tall and ≥ 44 px wide, none overlapping', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto(kitPaths.kits);
    const links = kitSections(page).getByRole('link');
    await expect(links).toHaveCount(4);
    await expect(links.nth(0)).toHaveText(KITS_SUBNAV.kits);
    const boxes = await links.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), height: r.height, width: r.width })));
    expect(new Set(boxes.map((b) => b.top)).size, '4 links on 2 rows').toBe(2);
    for (const [i, b] of boxes.entries()) {
      expect(b.height, `link ${i + 1} height`).toBeGreaterThanOrEqual(47.5);
      expect(b.width, `link ${i + 1} width`).toBeGreaterThanOrEqual(43.5);
    }
    await expectStockTargets(page, '"Kit sections"', kitSections(page));
  });

  for (const [path, label] of [
    [`${kitPaths.kits}?q=${encodeURIComponent(KIT_A.name)}`, 'kits list'],
    [kitPaths.poojas, 'poojas list'],
    [kitPaths.priceCheck, 'price check'],
    [kitPaths.types, 'pooja types'],
  ] as const) {
    test(`A11Y-2 ${label}: no table layout below 1024 px; every row is a card with one h3`, async ({ page }) => {
      test.skip(!at360(page), 'measured at 360 px');
      await page.goto(path);
      expect(await visibleTables(page), `${label}: visible tables at 360 px`).toBe(0);
      const rows = main(page).locator('tbody tr');
      const n = await rows.count();
      expect(n, `${label}: at least one row`).toBeGreaterThan(0);
      for (let i = 0; i < Math.min(n, 10); i++) await expect(rows.nth(i).locator('h3'), `${label} row ${i + 1}`).toHaveCount(1);
    });
  }

  test('A11Y-16 tier editor (kit A Basic): recipe buttons ≥ 44 × 44 px without overlap; "Save tier" 48 px tall', async ({ page }) => {
    test.skip(!at360(page), 'A11Y-16 is measured at 360 px');
    await page.goto(kitPaths.tier(KIT_A.id, A_BASIC.id));
    const buttons = recipeButtons(page);
    // 4 lines × (decrease, increase, make optional, remove)
    await expect(buttons).toHaveCount(4 * 4);
    await expectStockTargets(page, 'kit A Basic recipe buttons', main(page).getByRole('list', { name: TIER.includedHeading }));
    await expectPrimaryHeight(main(page).getByRole('button', { name: TIER.saveTier, exact: true }), '"Save tier"');
  });

  test('A11Y-16 primary buttons are 48 px tall: Add kit, Create kit, Save changes, Create tier, Create pooja', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto(kitPaths.kits);
    await expectPrimaryHeight(main(page).getByRole('link', { name: KIT_LIST.addKit, exact: true }), '"Add kit"');
    await page.goto(kitPaths.kitNew);
    await expectPrimaryHeight(main(page).getByRole('button', { name: KIT.createKit, exact: true }), '"Create kit"');
    await page.goto(kitPaths.kit(KIT_A.id));
    await expectPrimaryHeight(main(page).getByRole('button', { name: KIT.saveChanges, exact: true }), '"Save changes"');
    await page.goto(kitPaths.tierNew(KIT_A.id));
    await expectPrimaryHeight(main(page).getByRole('button', { name: TIER.createTier, exact: true }), '"Create tier"');
    await page.goto(kitPaths.poojaNew);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.poojaNew);
    await expectPrimaryHeight(main(page).getByRole('button', { name: POOJA.createPooja, exact: true }), '"Create pooja"');
  });
});

test.describe('A11Y-19 Tamil-ready (hosted-safe)', () => {
  test('A11Y-19 admin lists: the fixture Tamil names carry lang="ta" (kits list, poojas list); no Tamil text is untagged', async ({ page }) => {
    await page.goto(`${kitPaths.kits}?q=${encodeURIComponent(KIT_A.name)}`);
    await expect(main(page).locator('[lang="ta"]').filter({ hasText: KIT_A.nameTa })).toHaveCount(1);
    let t = await tamilValuesTagged(main(page));
    expect(t.count).toBeGreaterThan(0);
    expect(t.untagged, 'kits list: Tamil text without lang="ta"').toEqual([]);

    await page.goto(kitPaths.poojas);
    await expect(main(page).locator('[lang="ta"]').filter({ hasText: POOJAS.ganapathy.nameTa })).toHaveCount(1);
    t = await tamilValuesTagged(main(page));
    expect(t.untagged, 'poojas list: Tamil text without lang="ta"').toEqual([]);
  });

  test('A11Y-19 kit A page and its Standard tier editor: every Tamil value (text or field) carries lang="ta"', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    expect((await tamilValuesTagged(main(page))).untagged, 'kit A page text').toEqual([]);
    expect(await untaggedTamilInputs(main(page)), 'kit A Tamil name field').toEqual([]);
    await expect(main(page).locator('input[lang="ta"]').first()).toHaveValue(KIT_A.nameTa);
    await page.goto(kitPaths.tier(KIT_A.id, A_STANDARD.id));
    expect((await tamilValuesTagged(main(page))).untagged, 'tier editor text').toEqual([]);
    expect(await untaggedTamilInputs(main(page)), 'tier editor fields').toEqual([]);
  });

  test('A11Y-19 the storefront renders English names only (no Tamil text on kit and pooja pages)', async ({ page }) => {
    for (const path of ['/kits', `/kits/${KIT_A.slug}`, '/poojas', `/poojas/${POOJAS.ganapathy.slug}`]) {
      await page.goto(path);
      expect(await tamilTexts(main(page)), `${path}: Tamil text on the storefront`).toEqual([]);
    }
  });
});

// ------------------------------------------------------------------------------------------------ @writes
test.describe('A11Y-2 / A11Y-16 / A11Y-19 seeded tier editor states (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });
  test('A11Y-2 a 40-line tier with 60-character item names: no sideways scroll at 360 px; recipe targets ≥ 44 px, no overlap', W, async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    const k = s.kits.ready;
    const items = await seedLongItems(s, { kitId: k.id, tierId: k.tiers.standard.id, tierName: 'Standard', tierSlug: 'standard', n: 40, nameLength: 60 });
    expect(items.every((it) => it.productName.length === 60)).toBe(true);
    await page.goto(kitPaths.tier(k.id, k.tiers.standard.id));
    await expect(page.getByText(TIER.counter(40, 0, 40), { exact: true })).toBeVisible();
    // a recipe line names its item "{product}, {label}" (Part B §10.2; recipe-editor itemText)
    await expect(main(page).getByText(`${items[0].productName}, ${items[0].label}`, { exact: true })).toBeVisible();
    await fits(page, '40-line tier editor');
    await expect(recipeButtons(page)).toHaveCount(40 * 4);
    await expectStockTargets(page, '40-line recipe', main(page).getByRole('list', { name: TIER.includedHeading }));
  });

  test('A11Y-19 / A11Y-16 item search results and recipe lines show the scenario Tamil product name with lang="ta"; "Add" targets ≥ 44 px', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
    // the Basic line for the camphor variant shows its Tamil product name
    expect((await tamilValuesTagged(main(page))).untagged, 'recipe lines').toEqual([]);
    await expect(main(page).locator('[lang="ta"]').filter({ hasText: 'கற்பூரம்' }).first()).toBeVisible();

    const search = page.getByRole('search', { name: TIER.findItems, exact: true });
    const box = search.getByRole('searchbox', { name: TIER.findAnItem, exact: true });
    await box.fill(s.q);
    await box.press('Enter');
    const add = search.getByRole('button', { name: TIER.addItem(s.variants.LMP.productName, s.variants.LMP.label, s.variants.LMP.sku), exact: true });
    await expect(add).toBeVisible();
    expect((await tamilValuesTagged(search)).untagged, 'search results').toEqual([]);
    await expect(search.locator('[lang="ta"]').filter({ hasText: 'கற்பூரம்' })).toHaveCount(1);
    if (at360(page)) {
      await fits(page, 'tier editor with search results');
      await expectStockTargets(page, 'search result Add buttons', search.getByRole('list').first());
    }
  });
});
