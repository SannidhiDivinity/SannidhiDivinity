// 04a step 27a — A11Y-18 (one h1, h2s in visual order, titles per Part B §16 and unique, the "Pooja types" nav with
// aria-current) and the storefront part of A11Y-15 (the "Choose your kit" group and its named radios) on the
// storefront kit and pooja screens (spec Part B §2, §4–§7, §16, §17 A11Y-15, A11Y-18; Part C §2.2 row A11Y-15/18
// "kits-landmarks.spec.ts"; plan step 27a, P11: heading order is also pinned by component tests, one e2e page each).
// Hosted-safe (untagged): GET-only guest visits to the fixture kits and poojas, both projects. Nothing submits.
// Builder contracts (Part B): exactly one <main>, a banner and a contentinfo landmark (02 shell); every nav landmark
// has a unique label; TypeFilter is <nav aria-label="Pooja types"> whose current chip has aria-current="page" ("All"
// when no type is chosen); kit pages: h2 "What's in the kit" then (when the tier has extras) h2 "Optional extras";
// pooja pages: h2 "Kits for {pooja}"; titles "{…} · Sannidhi" exactly as §16 (a kit page keeps one title whatever
// ?tier= says: one canonical page).
// Not red first (plan step 27a): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { KIT_A, KIT_B } from '../../tests/fixtures/kits';
import { expectHeadingOutline, expectUniqueNavLabels } from '../helpers/admin-a11y';
import { expectH2Order, STORE_SCREENS } from '../helpers/kits-a11y';

const chips = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: K.poojaTypes, exact: true });

test.describe('A11Y-18 headings, titles and landmarks (hosted-safe)', () => {
  for (const screen of STORE_SCREENS.filter((x) => x.title)) {
    test(`A11Y-18 ${screen.id}: title "${screen.title}", one h1, outline without skips, h2s in order, labelled landmarks`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      await expect(page).toHaveTitle(screen.title!);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1!);
      await expectHeadingOutline(page, screen.id);
      if (screen.h2Order) await expectH2Order(page, screen.h2Order, screen.id);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expectUniqueNavLabels(page, screen.id);
    });
  }

  test('A11Y-18 the page titles are unique per page; ?tier= never changes the kit title', async () => {
    const byPage = new Map<string, string>();
    for (const s of STORE_SCREENS) {
      if (!s.title) continue;
      const key = s.path.replace(/\?tier=.*$/, '');
      if (byPage.has(key)) expect(s.title, `${s.id} keeps the kit page title`).toBe(byPage.get(key));
      else byPage.set(key, s.title);
    }
    const titles = [...byPage.values()];
    expect(titles.filter((t, i) => titles.indexOf(t) !== i), 'duplicate titles across different pages').toEqual([]);
    expect(titles).toEqual(expect.arrayContaining([K.titles.poojas, K.titles.typePoojas('Homam'), K.titles.kits, K.titles.kit(KIT_A.name), K.titles.kit(KIT_B.name)]));
  });

  test('A11Y-18 "Pooja types" nav: "All" is the current chip on /poojas; Homam on ?type=homam', async ({ page }) => {
    await page.goto('/poojas');
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page).getByRole('link', { name: K.all, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(chips(page).locator('[aria-current="page"]')).toHaveCount(1);
    await page.goto('/poojas?type=homam');
    await expect(chips(page).getByRole('link', { name: 'Homam', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(chips(page).getByRole('link', { name: K.all, exact: true })).not.toHaveAttribute('aria-current', 'page');
    await expect(chips(page).locator('[aria-current="page"]')).toHaveCount(1);
  });

  test('A11Y-18 kit A on Standard: "What\'s in the kit" then "Optional extras" are h2s; on Basic there is no extras h2', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await expectH2Order(page, [K.whatsInTheKit, K.optionalExtras], 'kit A Standard');
    await page.goto(`/kits/${KIT_A.slug}?tier=basic`);
    await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 2, name: K.optionalExtras })).toHaveCount(0);
  });
});

test.describe('A11Y-15 storefront names (hosted-safe)', () => {
  test('A11Y-15 kit A: the group "Choose your kit" names each radio by its tier (Basic, Standard, Complete)', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const group = page.getByRole('group', { name: K.chooseYourKit, exact: true });
    await expect(group).toHaveCount(1);
    const radios = group.getByRole('radio');
    await expect(radios).toHaveCount(3);
    for (const [i, name] of ['Basic', 'Standard', 'Complete'].entries()) {
      await expect(radios.nth(i)).toHaveAccessibleName(new RegExp(`^${name}\\b`));
    }
    // every visible link, button and form control in main has an accessible name
    const controls = page.getByRole('main').locator('a[href], button, input:not([type=hidden]), select, textarea');
    for (const loc of await controls.all()) {
      if (await loc.isVisible()) await expect(loc).toHaveAccessibleName(/\S/);
    }
  });
});
