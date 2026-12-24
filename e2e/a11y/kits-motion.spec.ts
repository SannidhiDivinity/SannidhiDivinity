// 04a step 27a — A11Y-21 (reduced motion: transitions ≤ 0.01 s, busy states as static text) and A11Y-17 (colour
// never alone, checked in forced-colors mode by text and icon, never pixels) on the storefront kit and pooja screens
// (spec Part B §2, §4, §7.2–§7.4, §17 A11Y-17, A11Y-21; Part C §2.2 row A11Y-16/17/21 "*-motion.spec.ts"; plan step
// 27a).
// Hosted-safe (untagged): GET-only guest visits to the fixture kits and poojas, both projects. The type-chip change is
// a GET navigation held in flight (no server action exists on these pages).
// Builder contracts (Part B):
//   * with prefers-reduced-motion: reduce, every transition / animation in <main> computes to ≤ 0.01 s, before and
//     after a JS tier change;
//   * a type-chip change in flight (02 pattern, §4 "Loading"): the grid region has aria-busy="true" and contains the
//     static text "Loading…", with no motion;
//   * forced colors: the out-of-stock tier card shows the text "Out of stock" with its icon (§7.2 BanIcon); "Popular"
//     is text; the price block's stock badge is text; the included items and the optional extras are told apart by
//     their h2 texts and the extras intro sentence (§7.4), never by colour or border alone; KitCards carry a stock text.
// Not red first (plan step 27a): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { KIT_A, KIT_B } from '../../tests/fixtures/kits';
import { maxMotionSeconds } from '../helpers/catalogue';
import { expectTextAndIcon, main, STORE_SCREENS } from '../helpers/kits-a11y';
import { kitCard } from '../helpers/kits-storefront';

const LOADING = 'Loading…';

test.describe('A11Y-21 reduced motion (hosted-safe)', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const screen of STORE_SCREENS) {
    test(`A11Y-21 ${screen.id}: nothing in main moves under reduced motion`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      expect(await maxMotionSeconds(main(page))).toBeLessThanOrEqual(0.01);
    });
  }

  test('A11Y-21 a tier change with JavaScript shows no motion (price, stock and contents swap in place)', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await page.getByRole('group', { name: K.chooseYourKit }).getByRole('radio', { name: /^Basic/ }).check();
    await expect(page).toHaveURL((u) => u.searchParams.get('tier') === 'basic');
    expect(await maxMotionSeconds(main(page))).toBeLessThanOrEqual(0.01);
  });

  test('A11Y-21 / Part B §4 a type-chip change in flight: aria-busy with the static text "Loading…", no motion', async ({ page }) => {
    await page.goto('/poojas');
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const isRsc = req.headers()['rsc'] === '1' || url.searchParams.has('_rsc');
      if (isRsc && url.pathname === '/poojas' && url.searchParams.get('type') === 'vratam') await held;
      await route.continue();
    });
    await page.getByRole('navigation', { name: K.poojaTypes, exact: true }).getByRole('link', { name: 'Vratam', exact: true }).click();
    const busy = main(page).locator('[aria-busy="true"]');
    await expect(busy.first()).toBeAttached();
    await expect(busy.first()).toContainText(LOADING);
    expect(await maxMotionSeconds(busy.first())).toBeLessThanOrEqual(0.01);
    release();
    await expect(page).toHaveURL((u) => u.searchParams.get('type') === 'vratam');
    await expect(main(page).locator('[aria-busy="true"]')).toHaveCount(0);
  });
});

test.describe('A11Y-17 colour never alone, forced colors (hosted-safe)', () => {
  test.use({ forcedColors: 'active' });

  test('A11Y-17 kit A: the out-of-stock tier card says "Out of stock" with an icon; "Popular" is text; the stock badge is text', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const group = page.getByRole('group', { name: K.chooseYourKit });
    const complete = group.locator('label').filter({ hasText: /^\s*Complete/ });
    await expect(complete).toHaveCount(1);
    const oos = complete.getByText(K.stock.out_of_stock, { exact: true });
    await expect(oos).toBeVisible();
    // the "Out of stock" line carries its icon (its own element or the line that holds it)
    await expectTextAndIcon(oos.locator('xpath=ancestor-or-self::*[.//*[local-name()="svg"]][1]'), 'Complete tier "Out of stock" line');
    await expect(group.locator('label').filter({ hasText: /^\s*Standard/ }).getByText(K.popular, { exact: true })).toBeVisible();
    await expect(main(page).getByText(K.stock.in_stock, { exact: true }).first()).toBeVisible();
  });

  test('A11Y-17 kit A Standard: included items and optional extras are told apart by headings and the intro text', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeVisible();
    await expect(page.getByText(K.includedSummary(12), { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: K.optionalExtras })).toBeVisible();
    await expect(page.getByText(K.optionalExtrasIntro, { exact: true })).toBeVisible();
    // the out-of-stock extra (UTN-PANCHA-SMALL) says so in text inside the extras region (Part B §7.4; kits-chooser
    // contract: region named by its h2)
    const extras = page.getByRole('region', { name: K.optionalExtras });
    await expect(extras).toContainText(K.optionalExtrasIntro);
    await expect(extras.getByText(K.stock.out_of_stock, { exact: true })).toHaveCount(1);
  });

  test('A11Y-17 /kits: each fixture kit card carries its stock as text (kit B "Only a few left")', async ({ page }) => {
    await page.goto('/kits');
    await expect(kitCard(main(page), KIT_A.slug)).toContainText(K.stock.in_stock);
    await expect(kitCard(main(page), KIT_B.slug)).toContainText(K.stock.low_stock);
  });
});
