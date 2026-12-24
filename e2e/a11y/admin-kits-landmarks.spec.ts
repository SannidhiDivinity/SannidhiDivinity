// 04a step 27b — A11Y-18 headings, titles and landmarks on the admin kit screens (spec Part B §1, §8–§13, §16, §17
// A11Y-18; Part C §2.2 row A11Y-15/18 "admin-kits-landmarks.spec.ts: one h1, h2 order, titles per Part B §16 unique,
// 'Kit sections' navs"; plan step 27b, P11).
// Hosted-safe (untagged): GET-only visits as the fixture store_admin to every ADMIN_SCREENS page
// (e2e/helpers/kits-a11y.ts), both projects. Nothing submits.
// Builder contracts (Part B): exactly one h1 (as H1 in tests/fixtures/admin-kits-copy.ts) and no skipped heading level;
// kit page h2s "Shop status", "Tiers", "Kit details", "Image" in that order; tier editor h2s "Tier details",
// "Contents", "Price", "Price check" in that order; document titles exactly as §16 (TITLES), different for different
// pages; every /admin/kits* page has the `nav` "Kit sections" (4 links), and on the four section roots the matching
// link carries aria-current="page" (the only one that does); every nav landmark has a unique label; one <main>.
// Price check page (second review 2026-12-24): the row h3s ("{kit} · {tier}") sit under their OWN h2, visually hidden,
// whose text is the table caption's text (PRICE_CHECK.caption, "Tiers needing a price check"), never under the
// "Discount warning" h2 of the limit form; that h2 comes after the form's h2 and before the first row.
// Not red first (plan step 27b): the screens exist when this runs; the negative control is logged in the handoff.
import { expect, test } from '@playwright/test';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectHeadingOutline, expectUniqueNavLabels } from '../helpers/admin-a11y';
import { PRICE_CHECK } from '../../tests/fixtures/admin-kits-copy';
import { kitSections } from '../helpers/admin-kits';
import { ADMIN_SCREENS, expectH2Order, SUBNAV_LINK } from '../helpers/kits-a11y';

test.use({ storageState: storageStatePath('store_admin') });

test.describe('A11Y-18 admin kit headings, titles and landmarks (hosted-safe)', () => {
  for (const screen of ADMIN_SCREENS) {
    test(`A11Y-18 ${screen.id}: title "${screen.title}", one h1, outline without skips${screen.h2Order ? ', h2 order' : ''}, "Kit sections" nav`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      await expect(page).toHaveTitle(screen.title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
      await expectHeadingOutline(page, screen.id);
      if (screen.h2Order) await expectH2Order(page, screen.h2Order, screen.id);
      await expect(page.getByRole('main')).toHaveCount(1);
      const nav = kitSections(page);
      await expect(nav).toHaveCount(1);
      await expect(nav.getByRole('link')).toHaveCount(4);
      if (screen.current) {
        const current = nav.locator('[aria-current="page"]');
        await expect(current).toHaveCount(1);
        await expect(current).toHaveText(SUBNAV_LINK[screen.current]);
      }
      await expectUniqueNavLabels(page, screen.id);
    });
  }

  for (const screen of ADMIN_SCREENS.filter((s) => s.current === 'priceCheck')) {
    test(`A11Y-18 ${screen.id}: price-check rows sit under their own visually hidden h2 named as the table caption`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status(), screen.path).toBe(200);
      const caption = page.getByRole('main').locator('table caption');
      await expect(caption).toHaveCount(1);
      await expect(caption).toHaveText(PRICE_CHECK.caption);
      const outline = await page
        .getByRole('main')
        .locator('h1, h2, h3, h4, h5, h6')
        .evaluateAll((els) =>
          els.map((e) => {
            const r = e.getBoundingClientRect();
            return { level: Number(e.tagName.slice(1)), text: (e.textContent ?? '').replace(/\s+/g, ' ').trim(), inTable: e.closest('table') !== null, w: r.width, h: r.height };
          }),
        );
      const rows = outline.filter((h) => h.inTable && h.level === 3);
      expect(rows.length, `${screen.id}: the fixture tiers give at least one price-check row`).toBeGreaterThan(0);
      outline.forEach((h, i) => {
        if (!(h.inTable && h.level === 3)) return;
        const parent = outline.slice(0, i).reverse().find((x) => x.level < 3);
        expect(parent?.level, `${screen.id}: "${h.text}" sits under an h2`).toBe(2);
        expect(parent?.text, `${screen.id}: "${h.text}" sits under the caption h2, not "${parent?.text}"`).toBe(PRICE_CHECK.caption);
      });
      const own = outline.filter((h) => h.level === 2 && h.text === PRICE_CHECK.caption);
      expect(own, `${screen.id}: exactly one h2 "${PRICE_CHECK.caption}"`).toHaveLength(1);
      expect(own[0]!.w <= 1 && own[0]!.h <= 1, `${screen.id}: the caption h2 is visually hidden (${own[0]!.w}x${own[0]!.h})`).toBe(true);
      const h2s = outline.filter((h) => h.level === 2).map((h) => h.text);
      expect(h2s.indexOf(PRICE_CHECK.discountWarning), `${screen.id}: the limit form h2 comes before the rows' h2`).toBeLessThan(h2s.indexOf(PRICE_CHECK.caption));
    });
  }

  test('A11Y-18 titles are unique per page (query strings and ?copy= keep their page title)', async () => {
    const byPage = new Map<string, string>();
    for (const s of ADMIN_SCREENS) {
      const key = s.path.replace(/\?.*$/, '');
      if (byPage.has(key)) expect(s.title, `${s.id} keeps its page title`).toBe(byPage.get(key));
      else byPage.set(key, s.title);
    }
    const titles = [...byPage.values()];
    expect(titles.filter((t, i) => titles.indexOf(t) !== i), 'duplicate titles across different pages').toEqual([]);
  });
});
