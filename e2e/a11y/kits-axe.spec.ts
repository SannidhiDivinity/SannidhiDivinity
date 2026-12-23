// 04a step 27a — A11Y-1 axe on the storefront kit and pooja screens (spec Part B §3–§7, §17 A11Y-1; Part C §2.2 row
// A11Y-1 "kits-axe.spec.ts (storefront states on fixtures; empty states @local-only)"; plan step 27a, P12).
// Both projects (360 × 740 and 1280 × 800), wcag2a / 2aa / 21aa / 22aa, 0 violations of any impact.
// Split (Part C §1):
//   * hosted-safe (untagged, GET only, guests): every STORE_SCREENS state (e2e/helpers/kits-a11y.ts) — home with the
//     rail, pooja list (all, filtered), the three pooja page states, kit list, kit A on its default / Basic /
//     out-of-stock tier, kit B (one tier) — plus kit A after a JS tier change (a radio, no request);
//   * @writes: "all tiers out" on the scenario's own live kit (its one tier re-saved with the out-of-stock E2E4A- lamp);
//   * @writes @local-only (project `exclusive`): the empty states of /kits and /poojas and home without the rail, with
//     every active kit and pooja deactivated by the owner and restored in `finally` (A11Y-9 pattern).
// The error boundaries (Part B §4–§7 "Error") cannot be reached without breaking the database; they are covered by the
// page unit tests.
// Not red first (plan step 27a): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { KIT_A } from '../../tests/fixtures/kits';
import { expectAxeClean } from '../helpers/admin-a11y';
import { deactivateAllKitsLocalOnly, kitSql, saveTierViaSql, seedKitScenario, type KitScenario } from '../helpers/admin-kits';
import { STORE_SCREENS } from '../helpers/kits-a11y';

const W = { tag: ['@writes'] };
const LOCAL = { tag: ['@writes', '@local-only'] };

test.describe('A11Y-1 storefront kit screens (hosted-safe)', () => {
  for (const screen of STORE_SCREENS) {
    test(`A11Y-1 ${screen.id}: 0 axe violations`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      if (screen.h1) await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
      await expectAxeClean(page, `store-${screen.id}`);
    });
  }

  test('A11Y-1 kit A after a tier change with JavaScript (Complete, out of stock): 0 axe violations', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const group = page.getByRole('group', { name: K.chooseYourKit });
    await group.getByRole('radio', { name: /^Complete/ }).check();
    await expect(page.getByText(K.tierOutOfStock, { exact: true })).toBeVisible();
    await expectAxeClean(page, 'store-kit-a-after-change');
  });
});

test.describe('A11Y-1 every tier out of stock (@writes, own kit)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });
  test('A11Y-1 a kit whose every tier is out of stock: "Out of stock right now. Check back soon." and 0 axe violations', W, async ({ page }) => {
    const k = s.kits.live;
    const main = k.tiers.main;
    const token = (await kitSql<{ u: string }>('select updated_at::text as u from public.kit_tiers where id = $1', [main.id]))[0].u;
    // the scenario lamp has 0 on hand: the kit's only tier is out of stock
    await saveTierViaSql({
      tierId: main.id,
      kitId: k.id,
      expectedUpdatedAt: token,
      slug: main.slug,
      name: main.name,
      pricing: { mode: 'fixed', pricePaise: 7500 },
      lines: [{ variantId: s.variants.LMP.id, role: 'included', quantity: 1 }],
    });
    const res = await page.goto(`/kits/${k.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByText(K.allOutOfStock, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: K.seeOtherKits, exact: true })).toHaveAttribute('href', '/kits');
    await expectAxeClean(page, 'store-kit-all-out');
  });
});

test.describe('A11Y-1 empty storefront states (@writes @local-only)', () => {
  test('A11Y-1 no visible kit or pooja: /kits and /poojas empty states and home without the rail have 0 axe violations', LOCAL, async ({ page }) => {
    const restore = await deactivateAllKitsLocalOnly();
    try {
      let res = await page.goto('/kits');
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 2, name: K.kitListEmptyTitle })).toBeVisible();
      await expectAxeClean(page, 'store-kits-empty');

      res = await page.goto('/poojas');
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 2, name: K.poojaListEmptyTitle })).toBeVisible();
      await expectAxeClean(page, 'store-poojas-empty');

      await page.goto('/');
      await expect(page.getByRole('heading', { name: K.popularKits })).toHaveCount(0);
      await expectAxeClean(page, 'store-home-no-rail');
    } finally {
      await restore();
    }
  });
});
