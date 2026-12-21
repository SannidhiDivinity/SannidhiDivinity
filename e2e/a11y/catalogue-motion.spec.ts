// 02 step 18 — A11Y-16 reduced motion on the storefront (spec Part B §4/§8). With prefers-reduced-motion: reduce,
// the filter drawer, gallery image change and loading results show no motion (computed transition/animation
// durations ≤ 0.01 s), the category rail scrolls by button with behavior 'auto' (jumps, no smooth scroll), and
// results that are loading say so in text.
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract (Part B §4 "Loading"): while a filter/sort/page change is in flight the results keep the old
// cards with aria-busy="true" on the results region and a (visually hidden) "Loading…" (messages.common.loading)
// inside it; the indicator does not animate under reduced motion.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { KUTHU_VILAKKU, PAGINATED_CATEGORY } from '../../tests/fixtures/catalogue';
import { c, isMobile, maxMotionSeconds } from '../helpers/catalogue';

test.use({ reducedMotion: 'reduce' });

test('A11Y-16 the filter drawer opens without motion (< 1024 px)', async ({ page }) => {
  test.skip(!isMobile(page), 'the drawer exists below 1024 px');
  await page.goto(`/shop/${PAGINATED_CATEGORY.slug}`);
  await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(await maxMotionSeconds(dialog)).toBeLessThanOrEqual(0.01);
});

test('A11Y-16 the category rail scrolls by button without smooth scrolling (< 1024 px)', async ({ page }) => {
  test.skip(!isMobile(page), 'the rail overflows (and shows its arrows) at 360 px');
  await page.goto('/');
  const rail = page.getByRole('region', { name: c.shopByCategory });
  const list = rail.getByRole('list').first();
  const position = () =>
    list.evaluate((el) => {
      let n: HTMLElement | null = el as HTMLElement;
      while (n && n.scrollWidth <= n.clientWidth + 1) n = n.parentElement;
      return n ? n.scrollLeft : -1;
    });
  expect(await position()).toBe(0);
  await rail.getByRole('button', { name: c.rail.next, exact: true }).click();
  await page.waitForTimeout(40);
  const early = await position();
  await page.waitForTimeout(800);
  const late = await position();
  expect(late, 'the rail moved').toBeGreaterThan(0);
  expect(early, 'no smooth scroll: already at the final position after 40 ms').toBe(late);
});

test('A11Y-16 changing the gallery image shows no motion', async ({ page }) => {
  await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
  const gallery = page.getByRole('group', { name: c.product.galleryLabel });
  await gallery.getByRole('button', { name: c.product.nextImage, exact: true }).click();
  await expect(gallery.getByRole('button', { name: c.product.showImage(2, KUTHU_VILAKKU.imageCount) })).toHaveAttribute('aria-pressed', 'true');
  expect(await maxMotionSeconds(gallery)).toBeLessThanOrEqual(0.01);
});

test('A11Y-16 / Part B §4 loading results: aria-busy with the text "Loading…", no motion', async ({ page }) => {
  await page.goto(`/shop/${PAGINATED_CATEGORY.slug}`);
  // Hold the client navigation (RSC) request so the in-flight state can be inspected.
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/*', async (route) => {
    const req = route.request();
    const isRsc = req.headers()['rsc'] === '1' || new URL(req.url()).searchParams.has('_rsc');
    if (isRsc && new URL(req.url()).searchParams.get('page') === '2') await held;
    await route.continue();
  });
  await page.getByRole('navigation', { name: c.pagination.label }).getByRole('link', { name: c.pagination.next }).click();
  const busy = page.getByRole('main').locator('[aria-busy="true"]');
  await expect(busy.first()).toBeAttached();
  await expect(busy.first()).toContainText(messages.common.loading);
  expect(await maxMotionSeconds(busy.first())).toBeLessThanOrEqual(0.01);
  release();
  await expect(page).toHaveURL((u) => u.searchParams.get('page') === '2');
  await expect(page.getByRole('main').locator('[aria-busy="true"]')).toHaveCount(0);
});
