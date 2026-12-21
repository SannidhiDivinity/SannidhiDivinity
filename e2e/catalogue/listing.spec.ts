// 02 step 14 — Listing `/shop` and `/shop/<category>` (AC-3–AC-7, A11Y-12; C3, C4, C5, C9, C10; spec Part B §4).
// Read-only GETs on the fixture catalogue (contract tests/fixtures/catalogue.ts): hosted-safe, untagged.
// The page is checked against the public API for the same query (same service, same read functions), so the test
// does not re-derive sort order; the API itself is proven by e2e/api/catalogue.spec.ts and pgTAP 14_.
// Builder contract:
// - h1 = category name, or "All products" on /shop; the count "<n> products" (messages.catalogue.productCount)
//   near the h1; document.title "<Category> · Sannidhi" / "All products · Sannidhi".
// - ProductGrid of ProductCards (24 per page) in the API order; Pagination + "Showing a–b of n products".
// - Breadcrumb (C9): /shop → Home › Shop; /shop/<cat> → Home › Shop › <Category>; sub-category adds its parent.
// - URL params (C3): q, min, max (whole rupees), in_stock=1, sort, page. Invalid/unknown params are ignored.
// - Page past the last (C5): HTTP 200, "There are no more products on this page" + link "Go to page 1".
// - Unknown/inactive category → HTTP 404 (notFound()).
// - ≥ 1024 px the FilterPanel is visible beside the results and no "Filters" button shows; < 1024 px the
//   "Filters" button opens the drawer (C10; drawer behaviour in e2e/a11y/catalogue-drawer.spec.ts).
// - Desktop: ticking "In stock only" applies at once (URL gets in_stock=1).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  EMPTY_CATEGORY,
  HIDDEN_CATEGORY,
  PAGE_SIZE,
  PAGINATED_CATEGORY,
  PRICE_BOUNDS,
  SUB_CATEGORIES,
  TOP_LEVEL_CATEGORIES,
  VISIBLE_COUNTS,
  VISIBLE_PRODUCT_COUNT,
} from '../../tests/fixtures/catalogue';
import { API, c, cardSlugs, cards, isMobile, randomSlug } from '../helpers/catalogue';

type Card = { slug: string; pricePaise: number; stockStatus: string };
type Meta = { total: number; totalPages: number; facets: { categories: { slug: string; name: string; count: number }[] } };

async function api(request: APIRequestContext, query: string): Promise<{ data: Card[]; meta: Meta }> {
  const res = await request.get(`${API}/products?${query}`);
  expect(res.status(), query).toBe(200);
  return (await res.json()) as { data: Card[]; meta: Meta };
}
const main = (page: Page) => page.getByRole('main');
/** The visible control with this label (the drawer may hold a second, hidden copy of the filter form). */
const label = (page: Page, text: string) => page.getByLabel(text, { exact: true }).filter({ visible: true });
const lamps = TOP_LEVEL_CATEGORIES.find((x) => x.slug === 'lamps-diyas')!;
const brass = SUB_CATEGORIES.find((x) => x.slug === 'brass-lamps')!;
const samagri = TOP_LEVEL_CATEGORIES.find((x) => x.slug === PAGINATED_CATEGORY.slug)!;
const gifts = TOP_LEVEL_CATEGORIES.find((x) => x.slug === EMPTY_CATEGORY)!;

test.describe('AC-3 scope, count, title, breadcrumb', () => {
  test('AC-3 /shop lists every visible product, 24 on page 1, titled "All products"', async ({ page, request }) => {
    const res = await page.goto('/shop');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: c.allProducts })).toBeVisible();
    await expect(page).toHaveTitle(`${c.allProducts} · Sannidhi`);
    await expect(main(page).getByText(c.productCount(VISIBLE_PRODUCT_COUNT), { exact: true }).first()).toBeVisible();
    await expect(cards(main(page))).toHaveCount(PAGE_SIZE);
    const expected = await api(request, '');
    expect(await cardSlugs(main(page))).toEqual(expected.data.map((p) => p.slug));
    await expect(main(page).getByText(c.pagination.showing(1, PAGE_SIZE, VISIBLE_PRODUCT_COUNT)).first()).toBeAttached();
  });

  test('AC-3 /shop/<top-level> includes its sub-categories, with "<Category> · Sannidhi"', async ({ page, request }) => {
    const res = await page.goto(`/shop/${lamps.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: lamps.name })).toBeVisible();
    await expect(page).toHaveTitle(`${lamps.name} · Sannidhi`);
    await expect(main(page).getByText(c.productCount(VISIBLE_COUNTS[lamps.slug]), { exact: true }).first()).toBeVisible();
    const expected = await api(request, `category=${lamps.slug}`);
    expect(expected.data).toHaveLength(VISIBLE_COUNTS[lamps.slug]);
    expect(await cardSlugs(main(page))).toEqual(expected.data.map((p) => p.slug));
  });

  test('AC-3 / C9 breadcrumb Home › Shop › <Category>, last crumb current', async ({ page }) => {
    await page.goto(`/shop/${lamps.slug}`);
    const nav = page.getByRole('navigation', { name: c.breadcrumb.label });
    await expect(nav).toBeAttached();
    if (isMobile(page)) {
      await expect(nav.getByRole('link', { name: new RegExp(c.breadcrumb.shop) })).toHaveAttribute('href', '/shop');
      return;
    }
    await expect(nav.getByRole('link', { name: c.breadcrumb.home, exact: true })).toHaveAttribute('href', '/');
    await expect(nav.getByRole('link', { name: c.breadcrumb.shop, exact: true })).toHaveAttribute('href', '/shop');
    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText(lamps.name);
    await expect(nav.getByRole('link', { name: lamps.name, exact: true })).toHaveCount(0);
  });

  test('AC-3 / C9 a sub-category page: breadcrumb adds the parent, count is its own', async ({ page }) => {
    const res = await page.goto(`/shop/${brass.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: brass.name })).toBeVisible();
    await expect(main(page).getByText(c.productCount(VISIBLE_COUNTS[brass.slug]), { exact: true }).first()).toBeVisible();
    await expect(cards(main(page))).toHaveCount(VISIBLE_COUNTS[brass.slug]);
    const nav = page.getByRole('navigation', { name: c.breadcrumb.label });
    await expect(nav.getByRole('link', { name: new RegExp(lamps.name) }).first()).toHaveAttribute('href', `/shop/${lamps.slug}`);
    if (!isMobile(page)) await expect(nav.locator('[aria-current="page"]')).toHaveText(brass.name);
  });

  test('Part B §4 a category with children links to its sub-categories', async ({ page }) => {
    await page.goto(`/shop/${lamps.slug}`);
    for (const sub of SUB_CATEGORIES.filter((s) => s.parent === lamps.slug)) {
      await expect(main(page).locator(`a[href^="/shop/${sub.slug}"]`).first()).toBeAttached();
    }
  });
});

test.describe('AC-4 filters and URL state', () => {
  test('AC-4 in_stock=1 hides out-of-stock products and matches the API', async ({ page, request }) => {
    await page.goto('/shop?in_stock=1');
    const expected = await api(request, 'inStock=true');
    expect(expected.meta.total).toBeLessThan(VISIBLE_PRODUCT_COUNT);
    await expect(main(page).getByText(c.productCount(expected.meta.total), { exact: true }).first()).toBeVisible();
    expect(await cardSlugs(main(page))).toEqual(expected.data.map((p) => p.slug));
    await expect(cards(main(page)).filter({ hasText: c.stock.out_of_stock })).toHaveCount(0);
  });

  test('AC-4 min/max (whole rupees) filter on the card price; combined with category and in stock', async ({ page, request }) => {
    await page.goto(`/shop/${samagri.slug}?min=40&max=500&in_stock=1`);
    const expected = await api(request, `category=${samagri.slug}&minPricePaise=4000&maxPricePaise=50000&inStock=true`);
    expect(expected.data.length).toBeGreaterThan(0);
    for (const p of expected.data) expect(p.pricePaise).toBeGreaterThanOrEqual(4000);
    expect(await cardSlugs(main(page))).toEqual(expected.data.map((p) => p.slug));
    await expect(main(page).getByText(c.productCount(expected.meta.total), { exact: true }).first()).toBeVisible();
  });

  test('AC-4 / C4 desktop: category facets are links "<Category> (<n>)" with counts that respect the other filters', async ({ page, request }) => {
    test.skip(isMobile(page), 'facets live in the drawer below 1024 px (catalogue-drawer.spec.ts)');
    await page.goto('/shop?in_stock=1&min=40');
    const expected = await api(request, 'inStock=true&minPricePaise=4000');
    const panel = page.getByRole('group', { name: c.filters.category });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    for (const f of expected.meta.facets.categories.filter((x) => x.count > 0).slice(0, 4)) {
      const link = panel.getByRole('link', { name: c.filters.facetLabel(f.name, f.count), exact: true });
      await expect(link).toBeVisible();
      const u = new URL((await link.getAttribute('href'))!, 'http://placeholder.test');
      expect(u.pathname).toBe(`/shop/${f.slug}`);
      expect(u.searchParams.get('in_stock')).toBe('1');
      expect(u.searchParams.get('min')).toBe('40');
    }
  });

  test('AC-4 desktop: ticking "In stock only" applies at once and is kept in the URL', async ({ page }) => {
    test.skip(isMobile(page), 'below 1024 px filters apply from the drawer');
    await page.goto(`/shop/${samagri.slug}`);
    await label(page, c.filters.inStockOnly).check();
    await expect(page).toHaveURL((u) => u.pathname === `/shop/${samagri.slug}` && u.searchParams.get('in_stock') === '1');
    await expect(cards(main(page)).filter({ hasText: c.stock.out_of_stock })).toHaveCount(0);
  });

  test('AC-4 reload and Back restore the same results', async ({ page }) => {
    await page.goto('/shop');
    const first = await cardSlugs(main(page));
    await page.goto('/shop?sort=price_desc&in_stock=1');
    const filtered = await cardSlugs(main(page));
    expect(filtered).not.toEqual(first);
    await page.reload();
    expect(await cardSlugs(main(page))).toEqual(filtered);
    await page.goBack();
    await expect(page).toHaveURL((u) => u.pathname === '/shop' && u.search === '');
    expect(await cardSlugs(main(page))).toEqual(first);
  });

  test('Part B §4 an active filter shows a chip whose remove link drops only that filter', async ({ page }) => {
    await page.goto(`/shop/${samagri.slug}?in_stock=1&sort=newest`);
    const remove = main(page).getByRole('link', { name: c.filters.removeFilter(c.filters.inStockOnly) });
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(page).toHaveURL((u) => u.pathname === `/shop/${samagri.slug}` && !u.searchParams.has('in_stock') && u.searchParams.get('sort') === 'newest');
  });

  test('Part B §4 no results for the filters: "No products match these filters" with "Clear all filters"', async ({ page }) => {
    const over = PRICE_BOUNDS.maxPaise / 100 + 1;
    const res = await page.goto(`/shop?min=${over}`);
    expect(res?.status()).toBe(200);
    await expect(main(page).getByRole('heading', { name: c.listing.noMatchTitle })).toBeVisible();
    await expect(main(page).getByText(c.listing.noMatchText)).toBeVisible();
    const clear = main(page).getByRole('link', { name: c.filters.clearAllFilters }).or(main(page).getByRole('button', { name: c.filters.clearAllFilters }));
    await expect(clear.first()).toBeVisible();
    await expect(cards(main(page))).toHaveCount(0);
  });
});

test.describe('AC-5 sort', () => {
  for (const sort of ['price_asc', 'price_desc', 'newest'] as const) {
    test(`AC-5 sort=${sort}: same order as the API, out-of-stock last`, async ({ page, request }) => {
      await page.goto(`/shop?sort=${sort}`);
      const expected = await api(request, `sort=${sort}`);
      expect(await cardSlugs(main(page))).toEqual(expected.data.map((p) => p.slug));
      await expect(label(page, c.sort.label)).toHaveValue(sort);
    });
  }

  test('AC-5 the default sort is Popularity (no sort param)', async ({ page }) => {
    await page.goto('/shop');
    await expect(label(page, c.sort.label)).toHaveValue('popular');
    await expect(label(page, c.sort.label).locator('option', { hasText: c.sort.options.relevance })).toHaveCount(0);
  });

  test('AC-5 choosing a sort updates the URL and resets the page', async ({ page }) => {
    await page.goto(`/shop/${samagri.slug}?page=2`);
    await label(page, c.sort.label).selectOption('price_asc');
    await expect(page).toHaveURL((u) => u.pathname === `/shop/${samagri.slug}` && u.searchParams.get('sort') === 'price_asc' && !u.searchParams.has('page'));
    await expect(label(page, c.sort.label)).toHaveValue('price_asc');
    await expect(label(page, c.sort.label)).toBeFocused();
  });

  test('AC-5 walking pages 1..n of /shop returns every visible product exactly once', async ({ page }) => {
    const seen: string[] = [];
    for (let n = 1; n <= Math.ceil(VISIBLE_PRODUCT_COUNT / PAGE_SIZE); n++) {
      await page.goto(`/shop?sort=price_asc&page=${n}`);
      seen.push(...(await cardSlugs(main(page))));
    }
    expect(seen).toHaveLength(VISIBLE_PRODUCT_COUNT);
    expect(new Set(seen).size).toBe(VISIBLE_PRODUCT_COUNT);
  });
});

test.describe('AC-6 pagination and bad params; A11Y-12', () => {
  test('AC-6 / A11Y-12 page 2 of a 26-product category shows 2 cards; nav and current page are marked', async ({ page }) => {
    await page.goto(`/shop/${samagri.slug}?page=2`);
    await expect(cards(main(page))).toHaveCount(PAGINATED_CATEGORY.page2Count);
    await expect(main(page).getByText(c.pagination.showing(25, 26, 26)).first()).toBeAttached();
    const nav = page.getByRole('navigation', { name: c.pagination.label });
    await expect(nav).toBeVisible();
    await expect(nav.locator('a[aria-current]')).toHaveCount(0);
    await expect(nav.getByRole('link', { name: c.pagination.previous, exact: true }).first()).toHaveAttribute('href', `/shop/${samagri.slug}`);
    await expect(nav.getByRole('link', { name: c.pagination.next, exact: true })).toHaveCount(0);
    if (!isMobile(page)) await expect(nav.locator('[aria-current="page"]')).toHaveText('2');
    await expect(page.getByRole('navigation', { name: c.breadcrumb.label })).toBeAttached();
  });

  test('A11Y-12 on page 1 "Previous" is not a link; "Next" goes to page 2 keeping the filters', async ({ page }) => {
    await page.goto(`/shop/${samagri.slug}?sort=price_asc`);
    const nav = page.getByRole('navigation', { name: c.pagination.label });
    await expect(nav.getByRole('link', { name: c.pagination.previous, exact: true })).toHaveCount(0);
    const next = nav.getByRole('link', { name: c.pagination.next, exact: true }).first();
    await expect(next).toHaveAttribute('href', `/shop/${samagri.slug}?sort=price_asc&page=2`);
    await next.click();
    await expect(page).toHaveURL((u) => u.searchParams.get('page') === '2' && u.searchParams.get('sort') === 'price_asc');
    await expect(cards(main(page))).toHaveCount(PAGINATED_CATEGORY.page2Count);
  });

  test('AC-6 / C5 a page past the last renders 200 with the empty state and a link to page 1', async ({ page }) => {
    const res = await page.goto(`/shop/${samagri.slug}?page=9`);
    expect(res?.status()).toBe(200);
    await expect(main(page).getByText(c.listing.pastLastTitle)).toBeVisible();
    await expect(main(page).getByRole('link', { name: c.listing.firstPage })).toHaveAttribute('href', `/shop/${samagri.slug}`);
    await expect(cards(main(page))).toHaveCount(0);
  });

  test('AC-6 invalid and unknown params are ignored (same as the plain listing)', async ({ page }) => {
    await page.goto('/shop');
    const plain = await cardSlugs(main(page));
    const res = await page.goto('/shop?sort=bogus&min=abc&max=-5&in_stock=yes&page=-3&colour=red&category=pooja-gifts');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: c.allProducts })).toBeVisible();
    expect(await cardSlugs(main(page))).toEqual(plain);
  });
});

test.describe('AC-7 category 404 and empty category', () => {
  test('AC-7 an unknown category slug returns 404', async ({ request }) => {
    expect((await request.get(`/shop/${randomSlug('zz-unknown')}`)).status()).toBe(404);
  });

  test('AC-7 the inactive category returns 404', async ({ request }) => {
    expect((await request.get(`/shop/${HIDDEN_CATEGORY.slug}`)).status()).toBe(404);
  });

  test('AC-7 a malformed slug returns 404, not an error page', async ({ request }) => {
    expect((await request.get('/shop/Not_A_Slug')).status()).toBe(404);
  });

  test('Part B §4 an empty category: "Nothing in <Category> yet", a link to all products, no sort', async ({ page }) => {
    const res = await page.goto(`/shop/${gifts.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: gifts.name })).toBeVisible();
    await expect(main(page).getByRole('heading', { level: 2, name: c.listing.emptyCategoryTitle(gifts.name) })).toBeVisible();
    await expect(main(page).getByRole('link', { name: c.listing.browseAll })).toHaveAttribute('href', '/shop');
    await expect(label(page, c.sort.label)).toHaveCount(0);
    await expect(cards(main(page))).toHaveCount(0);
  });
});

test.describe('C10 filters layout', () => {
  test('C10 ≥ 1024 px the filter panel is beside the results; < 1024 px a "Filters" button instead', async ({ page }) => {
    await page.goto('/shop');
    const trigger = page.getByRole('button', { name: /^Filters/ });
    if (isMobile(page)) {
      await expect(trigger).toBeVisible();
      await expect(page.getByRole('group', { name: c.filters.category })).toBeHidden();
    } else {
      await expect(trigger).toBeHidden();
      for (const name of [c.filters.category, c.filters.price, c.filters.availability]) {
        await expect(page.getByRole('group', { name })).toBeVisible();
      }
    }
  });
});
