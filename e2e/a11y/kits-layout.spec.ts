// 04a step 27a — A11Y-2 (360 px, no sideways scroll; the type chips wrap) and A11Y-16 (targets ≥ 44 × 44 px, none
// overlapping) on the storefront kit and pooja screens (spec Part B §2 TypeFilter / TierChooser / KitCard / PoojaCard,
// §4–§7, §17 A11Y-2, A11Y-16; Part C §2.2 rows A11Y-2, A11Y-16/17/21; plan step 27a).
// Hosted-safe (untagged): GET-only guest visits to the fixture kits and poojas, measured in the mobile-360 project
// (skipped on desktop). Nothing submits.
// Builder contracts (Part B):
//   * at 360 × 740: documentElement.scrollWidth ≤ 360 and nothing in <main> is wider than its box unless that box
//     scrolls or clips itself (02 helper overflowingWithoutOwnScroll);
//   * TypeFilter (`nav` "Pooja types") wraps its chips: it never scrolls sideways and fits inside the viewport at
//     360 px (3 fixture chips; a local stack may hold more from @writes scenarios, which must wrap too);
//   * targets ≥ 44 × 44 px: each type chip, each tier card (the <label> of a native radio is the click target), each
//     KitCard and PoojaCard link; no two of them overlap.
// Not red first (plan step 27a): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { KIT_A } from '../../tests/fixtures/kits';
import { expectNavFits } from '../helpers/admin-stock-a11y';
import { expectNoHorizontalScroll, overflowingWithoutOwnScroll } from '../helpers/catalogue';
import { at360, STORE_SCREENS } from '../helpers/kits-a11y';
import { kitCards, poojaCards } from '../helpers/kits-storefront';

type Box = { name: string; x: number; y: number; width: number; height: number };

async function fits(page: Page, label: string) {
  await expectNoHorizontalScroll(page, label);
  expect(await overflowingWithoutOwnScroll(page), `${label}: elements overflowing without their own scroll`).toEqual([]);
}

/** Boxes of the click targets in `loc`: a labelled radio by its <label>, anything else by itself. */
async function boxesOf(loc: Locator): Promise<Box[]> {
  return loc.evaluateAll((els) =>
    els.map((el) => {
      const input = el as HTMLInputElement;
      const target = el.tagName === 'INPUT' && input.labels && input.labels.length > 0 ? input.labels[0] : el;
      const r = target.getBoundingClientRect();
      return { name: (target.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 50), x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    }),
  );
}

function expectTargets(boxes: Box[], label: string, min: number) {
  expect(boxes.length, `${label}: at least ${min} targets`).toBeGreaterThanOrEqual(min);
  const small = boxes.filter((b) => b.width < 43.5 || b.height < 43.5).map((b) => `"${b.name}" ${Math.round(b.width)}×${Math.round(b.height)}`);
  expect(small, `${label}: targets under 44 × 44 px`).toEqual([]);
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > 0.5 && h > 0.5) overlaps.push(`"${a.name}" ∩ "${b.name}"`);
    }
  }
  expect(overlaps, `${label}: overlapping targets`).toEqual([]);
}

test.describe('A11Y-2 storefront kit screens at 360 px (hosted-safe)', () => {
  for (const screen of STORE_SCREENS) {
    test(`A11Y-2 ${screen.id}: no sideways scroll at 360 px`, async ({ page }) => {
      test.skip(!at360(page), 'A11Y-2 is measured at 360 px');
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      await fits(page, screen.id);
    });
  }

  test('A11Y-2 kit A after choosing the out-of-stock tier (JS): still no sideways scroll', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto(`/kits/${KIT_A.slug}`);
    await page.getByRole('group', { name: K.chooseYourKit }).getByRole('radio', { name: /^Complete/ }).check();
    await expect(page.getByText(K.tierOutOfStock, { exact: true })).toBeVisible();
    await fits(page, 'kit A, Complete selected');
  });

  test('A11Y-2 the type chips wrap: the "Pooja types" nav fits at 360 px on /poojas and on a filtered list', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    for (const path of ['/poojas', '/poojas?type=vratam']) {
      await page.goto(path);
      const nav = page.getByRole('navigation', { name: K.poojaTypes, exact: true });
      await expectNavFits(page, nav, `type chips on ${path}`);
      // All, Homam, Vratam (fixture); a local stack may add @writes scenario types after them (sort_order 9000)
      for (const chip of [K.all, 'Homam', 'Vratam']) await expect(nav.getByRole('link', { name: chip, exact: true })).toHaveCount(1);
    }
  });
});

test.describe('A11Y-16 storefront targets at 360 px (hosted-safe)', () => {
  test('A11Y-16 /poojas: each type chip and each pooja card ≥ 44 × 44 px, none overlapping', async ({ page }) => {
    test.skip(!at360(page), 'A11Y-16 is measured at 360 px');
    await page.goto('/poojas');
    const chips = page.getByRole('navigation', { name: K.poojaTypes, exact: true }).getByRole('link');
    const cards = poojaCards(page.getByRole('main')).locator('a[href^="/poojas/"]');
    expectTargets([...(await boxesOf(chips)), ...(await boxesOf(cards))], '/poojas chips and cards', 3 + 3);
  });

  test('A11Y-16 /kits and a pooja page: each KitCard link ≥ 44 × 44 px, none overlapping', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto('/kits');
    expectTargets(await boxesOf(kitCards(page.getByRole('main')).locator('a[href^="/kits/"]')), '/kits cards', 2);
    await page.goto('/poojas/ganapathy-homam');
    expectTargets(await boxesOf(kitCards(page.getByRole('main')).locator('a[href^="/kits/"]')), 'pooja page kit cards', 1);
  });

  test('A11Y-16 kit A: each tier card (radio label) ≥ 44 × 44 px, none overlapping', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto(`/kits/${KIT_A.slug}`);
    const radios = page.getByRole('group', { name: K.chooseYourKit }).getByRole('radio');
    await expect(radios).toHaveCount(3);
    expectTargets(await boxesOf(radios), 'kit A tier cards', 3);
  });

  test('A11Y-16 home: the "Popular Pooja Kits" cards ≥ 44 × 44 px, none overlapping', async ({ page }) => {
    test.skip(!at360(page), 'measured at 360 px');
    await page.goto('/');
    const rail = page.getByRole('region', { name: K.popularKits });
    expectTargets(await boxesOf(kitCards(rail).locator('a[href^="/kits/"]')), 'home rail cards', 1);
  });
});
