// 02 step 13 — A11Y-17 (spec Part B §0): out-of-scope mockup elements are not rendered at all on home, listing,
// search and product pages (header included): no Add to cart, Cart, Wishlist, quantity stepper, star rating /
// reviews, or "Ships in" line. Fixture-dependent pages (category, product) → untagged, hosted-safe (GET only).
// The fixture-independent subset (/, /shop, a live product) also runs as @smoke in smoke.spec.ts.
import { test } from '@playwright/test';
import { KUTHU_VILAKKU, OUT_OF_STOCK_PRODUCT, PAGINATED_CATEGORY } from '../../tests/fixtures/catalogue';
import { expectOutOfScopeAbsent, mainNav } from '../helpers/catalogue';

const PAGES = [
  { name: 'home', path: '/' },
  { name: 'listing', path: '/shop' },
  { name: 'category listing', path: `/shop/${PAGINATED_CATEGORY.slug}` },
  { name: 'search results', path: '/shop?q=kumkum' },
  { name: 'search no results', path: '/shop?q=zzzzqqq' },
  { name: 'product (3 variants)', path: `/products/${KUTHU_VILAKKU.slug}` },
  { name: 'product (out of stock)', path: `/products/${OUT_OF_STOCK_PRODUCT}` },
];

for (const p of PAGES) {
  test(`A11Y-17 ${p.name} (${p.path}): no Add to cart, cart, wishlist, quantity, rating or delivery estimate`, async ({ page }) => {
    await page.goto(p.path);
    await expectOutOfScopeAbsent(page);
  });
}

test('A11Y-17 the main nav / menu drawer has no Cart or Wishlist either', async ({ page }) => {
  await page.goto('/shop');
  await mainNav(page);
  await expectOutOfScopeAbsent(page);
});
