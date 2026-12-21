// 02 step 18 — A11Y-2 (no horizontal scroll; rail and thumbnails scroll inside their own box) and A11Y-14 (touch
// targets ≥ 44 × 44 px at 360 px). Spec Part B §8. Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract: at 360 × 740 every screen in e2e/helpers/catalogue-screens.ts has
// documentElement.scrollWidth ≤ 360, and any element in <main> wider than its box has overflow-x auto/scroll/hidden.
// Targets measured (visible ones only; a labelled input is measured by its <label>): category tiles, "Previous/Next
// categories", the "Filters" button, "Sort by", the drawer's checkboxes and "Close filters"/"Show N products", chip
// remove links, pagination links, variant radios (pills), gallery thumbnails and arrows.
import { expect, test, type Locator } from '@playwright/test';
import { KUTHU_VILAKKU, PAGINATED_CATEGORY } from '../../tests/fixtures/catalogue';
import { c, expectNoHorizontalScroll, isMobile, overflowingWithoutOwnScroll, targetBox } from '../helpers/catalogue';
import { CATALOGUE_SCREENS } from '../helpers/catalogue-screens';

for (const screen of CATALOGUE_SCREENS) {
  test(`A11Y-2 ${screen.id}: no horizontal scroll; wide content scrolls inside its own box`, async ({ page }) => {
    await page.goto(screen.path);
    await screen.prepare?.(page);
    await expectNoHorizontalScroll(page, screen.id);
    expect(await overflowingWithoutOwnScroll(page), `${screen.id}: elements overflowing without their own scroll`).toEqual([]);
  });
}

async function expectTargets(list: Locator, label: string) {
  const n = await list.count();
  expect(n, `${label}: at least one visible target`).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const box = await targetBox(list.nth(i));
    const name = (await list.nth(i).getAttribute('aria-label')) ?? (await list.nth(i).innerText().catch(() => '')) ?? '';
    expect(box.width, `${label} #${i} "${name.trim()}" width`).toBeGreaterThanOrEqual(43.5);
    expect(box.height, `${label} #${i} "${name.trim()}" height`).toBeGreaterThanOrEqual(43.5);
  }
}
const visible = (l: Locator) => l.filter({ visible: true });

test.describe('A11Y-14 touch targets at 360 px', () => {
  test.beforeEach(({ page }) => {
    test.skip(!isMobile(page), 'A11Y-14 is measured at 360 px');
  });

  test('A11Y-14 home: category tiles and the rail arrows', async ({ page }) => {
    await page.goto('/');
    const rail = page.getByRole('region', { name: c.shopByCategory });
    await expectTargets(visible(rail.getByRole('list').first().getByRole('link')), 'category tiles');
    const arrows = visible(rail.getByRole('button', { name: new RegExp(`^(${c.rail.previous}|${c.rail.next})$`) }));
    if ((await arrows.count()) > 0) await expectTargets(arrows, 'rail arrows');
  });

  test('A11Y-14 listing: Filters, Sort by, pagination links and chip remove links', async ({ page }) => {
    await page.goto(`/shop/${PAGINATED_CATEGORY.slug}?in_stock=1&min=20`);
    await expectTargets(visible(page.getByRole('button', { name: /^Filters( \(\d+\))?$/ })), 'Filters button');
    await expectTargets(visible(page.getByLabel(c.sort.label, { exact: true })), 'Sort by');
    await expectTargets(visible(page.getByRole('link', { name: new RegExp(`^${c.filters.removeFilter('')}`) })), 'chip remove links');
    await page.goto(`/shop/${PAGINATED_CATEGORY.slug}`);
    await expectTargets(visible(page.getByRole('navigation', { name: c.pagination.label }).getByRole('link')), 'pagination links');
  });

  test('A11Y-14 filter drawer: checkboxes with their labels, Close filters, Show N products', async ({ page }) => {
    await page.goto(`/shop/${PAGINATED_CATEGORY.slug}`);
    await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expectTargets(visible(dialog.getByRole('checkbox')), 'drawer checkboxes');
    await expectTargets(visible(dialog.getByRole('button', { name: c.filters.close })), 'Close filters');
    await expectTargets(visible(dialog.getByRole('button', { name: /^Show \d+ products?$/ })), 'Show N products');
    const presets = visible(dialog.getByRole('link', { name: new RegExp(Object.values(c.filters.presets).join('|')) }));
    if ((await presets.count()) > 0) await expectTargets(presets, 'price presets');
  });

  test('A11Y-14 product page: variant pills, gallery thumbnails and arrows', async ({ page }) => {
    await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
    await expectTargets(visible(page.getByRole('radio')), 'variant pills');
    const gallery = page.getByRole('group', { name: c.product.galleryLabel });
    await expectTargets(visible(gallery.getByRole('button', { name: /^Show image \d+ of \d+$/ })), 'thumbnails');
    await expectTargets(visible(gallery.getByRole('button', { name: new RegExp(`^(${c.product.previousImage}|${c.product.nextImage})$`) })), 'gallery arrows');
  });
});

test('A11Y-2 the open filter drawer itself has no horizontal scroll at 360 px', async ({ page }) => {
  test.skip(!isMobile(page), 'the drawer exists below 1024 px');
  await page.goto(`/shop/${PAGINATED_CATEGORY.slug}`);
  await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const { scroll, client } = await dialog.evaluate((d) => ({ scroll: d.scrollWidth, client: d.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client + 1);
  await expectNoHorizontalScroll(page, 'drawer open');
});
