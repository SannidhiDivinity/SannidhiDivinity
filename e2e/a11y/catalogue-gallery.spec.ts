// 02 step 15 — A11Y-10 product gallery (C11: the fixture Kuthu Vilakku has 3 images). Spec Part B §2/§5.
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract: see tests/unit/components/catalogue/gallery.test.tsx (role="group",
// aria-roledescription="carousel", aria-label "Product images"; thumbnails "Show image n of 3" with aria-pressed;
// "Previous image" / "Next image" (always visible below 1024 px, on hover/focus above); polite "Image n of 3";
// Left/Right arrows on the focused group).
import { expect, test, type Page } from '@playwright/test';
import { KUTHU_VILAKKU, NO_IMAGE_PRODUCT } from '../../tests/fixtures/catalogue';
import { c, statusTexts } from '../helpers/catalogue';

const p = c.product;
const N = KUTHU_VILAKKU.imageCount;
const group = (page: Page) => page.getByRole('group', { name: p.galleryLabel });

/** src of the gallery's main image (the one image in the group with alt text). */
async function mainSrc(page: Page): Promise<string> {
  return group(page).evaluate((g) => {
    const img = Array.from(g.querySelectorAll('img')).find((i) => (i.getAttribute('alt') ?? '') !== '' && i.getBoundingClientRect().width > 0);
    return img?.currentSrc || img?.getAttribute('src') || '';
  });
}
async function announced(page: Page): Promise<string[]> {
  const polite = await page.locator('[aria-live="polite"]').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));
  return [...(await statusTexts(page)), ...polite];
}

test.beforeEach(async ({ page }) => {
  await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
  await expect(group(page)).toBeVisible();
});

test('A11Y-10 the gallery is a carousel group with one thumbnail per image, the first pressed', async ({ page }) => {
  await expect(group(page)).toHaveAttribute('aria-roledescription', 'carousel');
  for (let n = 1; n <= N; n++) {
    await expect(page.getByRole('button', { name: p.showImage(n, N) })).toHaveAttribute('aria-pressed', n === 1 ? 'true' : 'false');
  }
});

test('A11Y-10 every gallery image has alt text from data, except decorative thumbnails (alt="")', async ({ page }) => {
  const alts = await page.locator('main img').evaluateAll((imgs) =>
    imgs.map((i) => ({ alt: i.getAttribute('alt'), inButton: !!i.closest('button') })),
  );
  expect(alts.length).toBeGreaterThan(0);
  for (const a of alts) {
    expect(a.alt, 'every img has an alt attribute').not.toBeNull();
    if (!a.inButton) expect((a.alt ?? '').length).toBeGreaterThan(0);
  }
});

test('A11Y-10 activating "Show image 3 of 3" changes the main image, presses it and announces "Image 3 of 3"', async ({ page }) => {
  const before = await mainSrc(page);
  await page.getByRole('button', { name: p.showImage(3, N) }).click();
  await expect.poll(() => mainSrc(page)).not.toBe(before);
  await expect(page.getByRole('button', { name: p.showImage(3, N) })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: p.showImage(1, N) })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => announced(page)).toContain(p.imageOf(3, N));
});

test('A11Y-10 Right Arrow on the focused group shows the next image and announces it', async ({ page }) => {
  const before = await mainSrc(page);
  await group(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => mainSrc(page)).not.toBe(before);
  await expect(page.getByRole('button', { name: p.showImage(2, N) })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => announced(page)).toContain(p.imageOf(2, N));
});

test('A11Y-10 "Next image" moves forward and "Previous image" back', async ({ page }) => {
  await group(page).hover();
  await page.getByRole('button', { name: p.nextImage }).click();
  await expect(page.getByRole('button', { name: p.showImage(2, N) })).toHaveAttribute('aria-pressed', 'true');
  await group(page).hover();
  await page.getByRole('button', { name: p.previousImage }).click();
  await expect(page.getByRole('button', { name: p.showImage(1, N) })).toHaveAttribute('aria-pressed', 'true');
});

test('A11Y-10 a product with no images shows "Image coming soon" and no gallery controls', async ({ page }) => {
  await page.goto(`/products/${NO_IMAGE_PRODUCT}`);
  await expect(page.getByRole('main').getByText(p.imageComingSoon)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Show image|^Next image$|^Previous image$/ })).toHaveCount(0);
});
