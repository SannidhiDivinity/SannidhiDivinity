// 02 step 18 — A11Y-15 (headings and titles) on every storefront screen and state, both widths. Spec Part B §8.
// Read-only GETs on the fixture catalogue: hosted-safe, untagged (live-page h1/title checks are in smoke).
// Builder contract: exactly one h1 (category name / "All products" / `Results for "<q>"` / no-results heading /
// product name); h2 section headings in visual order (DOM order = top-to-bottom); no heading level skipped
// (no h3 before the first h2, no h4 without an h3 …); document.title "<Category> · Sannidhi",
// "All products · Sannidhi", "\"<q>\" search · Sannidhi" or "<Product> · Sannidhi"; one banner, one main,
// one contentinfo; listing and product pages have nav "Breadcrumb".
import { expect, test } from '@playwright/test';
import { c } from '../helpers/catalogue';
import { CATALOGUE_SCREENS } from '../helpers/catalogue-screens';

for (const screen of CATALOGUE_SCREENS.filter((s) => !s.prepare)) {
  test(`A11Y-15 ${screen.id}: one h1, ordered headings, title, landmarks`, async ({ page }) => {
    await page.goto(screen.path);
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveCount(1);
    if (screen.h1) await expect(h1).toHaveText(screen.h1);
    if (screen.title) await expect(page).toHaveTitle(screen.title);
    else await expect(page).toHaveTitle(/ · Sannidhi$|^Sannidhi$/);

    const headings = await page.locator('h1, h2, h3, h4, h5, h6').filter({ visible: true }).evaluateAll((els) =>
      els.map((e) => ({ level: Number(e.tagName.slice(1)), top: e.getBoundingClientRect().top + window.scrollY, text: (e.textContent ?? '').trim() })),
    );
    let prev = 0;
    for (const h of headings) {
      expect(h.level, `"${h.text}" skips a level after h${prev}`).toBeLessThanOrEqual(Math.max(prev, 1) + 1);
      prev = h.level;
    }
    const h2Tops = headings.filter((h) => h.level === 2).map((h) => h.top);
    expect(h2Tops, 'h2 headings in visual order').toEqual([...h2Tops].sort((a, b) => a - b));

    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    if (screen.path.startsWith('/shop/') || screen.path.startsWith('/products/')) {
      await expect(page.getByRole('navigation', { name: c.breadcrumb.label })).toHaveCount(1);
    }
  });
}
