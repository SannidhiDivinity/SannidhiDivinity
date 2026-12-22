// 02 step 18 — A11Y-5 (labels and groups), A11Y-6 (result announcements, focus kept), A11Y-11 (cards are single
// links) on the real pages, both widths. Spec Part B §2/§8; C4 (category facets are links "<Category> (<n>)").
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract:
// - Filter groups are fieldsets with legends Category, Price, Availability (panel ≥ 1024 px, drawer < 1024 px).
// - getByLabel resolves "Sort by", "Min price (₹)", "Max price (₹)", "In stock only" (listing) and "Search products"
//   (every page); icon-only buttons are named (Search, Close filters, Previous/Next image, Previous/Next categories).
// - Category rail at 360 px: "Next categories" shown at the scroll start, "Previous categories" hidden at the start
//   and shown after scrolling right (Part B §2).
// - A filter or sort change leaves focus on the changed control and a role="status" region reads the new count
//   ("<n> products", messages.catalogue.productCount).
// - Each ProductCard has exactly one focusable element: a link whose name includes the product name; its image alt="".
import { expect, test, type Locator, type Page } from '@playwright/test';
import { KUTHU_VILAKKU, PAGINATED_CATEGORY, TOP_LEVEL_CATEGORIES } from '../../tests/fixtures/catalogue';
import { API, c, cards, isMobile, statusTexts } from '../helpers/catalogue';

const visibleLabel = (page: Page, text: string) => page.getByLabel(text, { exact: true }).filter({ visible: true });
const PATH = `/shop/${PAGINATED_CATEGORY.slug}`;

async function filtersScope(page: Page): Promise<Locator> {
  if (isMobile(page)) {
    await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
    const d = page.getByRole('dialog');
    await expect(d).toBeVisible();
    return d;
  }
  return page.getByRole('main');
}

async function apiTotal(page: Page, query: string): Promise<number> {
  const res = await page.request.get(`${API}/products?${query}`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { meta: { total: number } }).meta.total;
}

test.describe('A11Y-5 labels and groups', () => {
  test('A11Y-5 the filter groups are fieldsets with legends Category, Price, Availability', async ({ page }) => {
    await page.goto(PATH);
    const scope = await filtersScope(page);
    for (const legend of [c.filters.category, c.filters.price, c.filters.availability]) {
      const group = scope.locator('fieldset').filter({ has: page.locator('legend', { hasText: legend }) }).filter({ visible: true });
      await expect(group, legend).toHaveCount(1);
    }
  });

  test('A11Y-5 Min/Max price, In stock only and Sort by resolve by label; Search products on every page', async ({ page }) => {
    await page.goto(PATH);
    await expect(visibleLabel(page, c.sort.label)).toHaveCount(1);
    await expect(visibleLabel(page, c.search.label)).toHaveCount(1);
    await filtersScope(page);
    for (const l of [c.filters.minPrice, c.filters.maxPrice, c.filters.inStockOnly]) await expect(visibleLabel(page, l), l).toHaveCount(1);
    for (const path of ['/', `/products/${KUTHU_VILAKKU.slug}`]) {
      await page.goto(path);
      await expect(visibleLabel(page, c.search.label), path).toHaveCount(1);
    }
  });

  test('A11Y-5 / C4 category facets are links named "<Category> (<n>)"', async ({ page }) => {
    await page.goto('/shop');
    const scope = await filtersScope(page);
    const group = scope.locator('fieldset').filter({ has: page.locator('legend', { hasText: c.filters.category }) }).filter({ visible: true });
    const names = await group.getByRole('link').evaluateAll((as) => as.map((a) => (a.textContent ?? '').replace(/\s+/g, ' ').trim()));
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n).toMatch(/^.+ \(\d+\)$/);
    expect(names.some((n) => n.startsWith(`${TOP_LEVEL_CATEGORIES[0].name} (`))).toBe(true);
  });

  test('A11Y-5 icon-only buttons have names: Search, Close filters, Previous/Next image, Previous/Next categories', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('button', { name: c.search.submit, exact: true })).toHaveCount(1);
    if (isMobile(page)) {
      // the rail overflows at 360 px. Part B §2: at the scroll start only "Next categories" is shown ("Previous
      // categories" is hidden at the start, as in category-rail.test.tsx and catalogue-motion.spec.ts); after one
      // Next press "Previous categories" appears with its name.
      const rail = page.getByRole('region', { name: c.shopByCategory });
      const next = rail.getByRole('button', { name: c.rail.next, exact: true });
      await expect(next, c.rail.next).toHaveCount(1);
      await expect(rail.getByRole('button', { name: c.rail.previous, exact: true }), `${c.rail.previous} at start`).toHaveCount(0);
      await next.click();
      await expect(rail.getByRole('button', { name: c.rail.previous, exact: true }), c.rail.previous).toHaveCount(1);
    }
    await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
    for (const name of [c.product.previousImage, c.product.nextImage]) await expect(page.getByRole('button', { name, exact: true }), name).toHaveCount(1);
    if (isMobile(page)) {
      await page.goto(PATH);
      const d = await filtersScope(page);
      await expect(d.getByRole('button', { name: c.filters.close, exact: true })).toHaveCount(1);
    }
    // every visible button on these pages has an accessible name
    for (const path of ['/', PATH, `/products/${KUTHU_VILAKKU.slug}`]) {
      await page.goto(path);
      const unnamed = await page.getByRole('button').filter({ visible: true }).evaluateAll((bs) =>
        bs.filter((b) => !(b.getAttribute('aria-label') || (b.textContent ?? '').trim() || b.getAttribute('aria-labelledby') || b.getAttribute('title'))).length,
      );
      expect(unnamed, `${path}: unnamed buttons`).toBe(0);
    }
  });

  test('A11Y-5 the variant radios sit in a fieldset with a legend', async ({ page }) => {
    await page.goto(`/products/${KUTHU_VILAKKU.slug}`);
    const fs = page.locator('fieldset').filter({ has: page.getByRole('radio') });
    await expect(fs).toHaveCount(1);
    await expect(fs.locator('legend')).not.toHaveText('');
    await expect(fs.getByRole('radio')).toHaveCount(KUTHU_VILAKKU.variants.length);
  });
});

test.describe('A11Y-6 announcements keep focus on the changed control', () => {
  test('A11Y-6 choosing a sort announces the count and focus stays on "Sort by"', async ({ page }) => {
    await page.goto(PATH);
    const total = await apiTotal(page, `category=${PAGINATED_CATEGORY.slug}`);
    const sort = visibleLabel(page, c.sort.label);
    await sort.focus();
    await sort.selectOption({ label: c.sort.options.price_asc });
    await expect(page).toHaveURL((u) => u.searchParams.get('sort') === 'price_asc');
    await expect(sort).toBeFocused();
    await expect.poll(() => statusTexts(page)).toContainEqual(expect.stringContaining(c.productCount(total)));
  });

  test('A11Y-6 desktop: ticking "In stock only" announces the new count and keeps focus on the checkbox', async ({ page }) => {
    test.skip(isMobile(page), 'below 1024 px filters apply from the drawer (A11Y-4 covers focus there)');
    await page.goto(PATH);
    const total = await apiTotal(page, `category=${PAGINATED_CATEGORY.slug}&inStock=true`);
    const box = visibleLabel(page, c.filters.inStockOnly);
    await box.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL((u) => u.searchParams.get('in_stock') === '1');
    await expect(box).toBeFocused();
    await expect(box).toBeChecked();
    await expect.poll(() => statusTexts(page)).toContainEqual(expect.stringContaining(c.productCount(total)));
  });
});

test.describe('A11Y-11 cards are single links', () => {
  test('A11Y-11 every card on /shop has one focusable element, a link named with the product, image alt=""', async ({ page, request }) => {
    const api = (await (await request.get(`${API}/products`)).json()) as { data: { slug: string; name: string }[] };
    await page.goto('/shop');
    const list = cards(page.getByRole('main'));
    await expect(list).toHaveCount(api.data.length);
    for (const p of api.data) {
      const card = page.getByRole('main').locator(`article:has(a[href="/products/${p.slug}"])`);
      const focusables = card.locator('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
      await expect(focusables, p.slug).toHaveCount(1);
      await expect(card.getByRole('link'), p.slug).toHaveAccessibleName(new RegExp(p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      for (const alt of await card.locator('img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('alt')))) expect(alt, p.slug).toBe('');
    }
  });
});
