// 02 step 14 — Search on `/shop?q=` (AC-8, AC-9, A11Y-13; C2, C6; spec Part B §6 read with C2).
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract:
// - Search is the listing with `q` (C2): h1 `Results for "<q>"`, document.title `"<q>" search · Sannidhi`,
//   cards in the API order (default sort "Best match" = relevance, offered only with q).
// - Empty q = the plain listing. q of 1 character: the hint "Type at least 2 characters." (AC-9 text) and no
//   results heading. q longer than 100 characters is capped at 100 (trimmed) everywhere it is shown (C6).
// - No results: h1 `No results for "<q>"`, the no-results text, a <section aria-labelledby> whose h2 is
//   "Browse by category" holding a link to every visible top-level category, and a "Browse all products" link to /shop.
// - A card whose product has a Tamil name shows it with lang="ta" when the search matched the Tamil name (A11Y-13).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { KUMKUM, KUTHU_VILAKKU, SEARCH_ANCHORS, TOP_LEVEL_CATEGORIES } from '../../tests/fixtures/catalogue';
import { API, c, cardSlugs, cards } from '../helpers/catalogue';

const main = (page: Page) => page.getByRole('main');
const shopQ = (q: string) => `/shop?${new URLSearchParams({ q }).toString()}`;

async function apiSlugs(request: APIRequestContext, q: string): Promise<string[]> {
  const res = await request.get(`${API}/products?${new URLSearchParams({ q }).toString()}`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { data: { slug: string }[] }).data.map((p) => p.slug);
}

test.describe('AC-8 matching', () => {
  for (const { q, slug } of SEARCH_ANCHORS) {
    test(`AC-8 "${q}" finds ${slug}`, async ({ page }) => {
      const res = await page.goto(shopQ(q));
      expect(res?.status()).toBe(200);
      expect(await cardSlugs(main(page))).toContain(slug);
    });
  }

  test('AC-8 / C2 results page: h1 Results for "<q>", title "<q>" search · Sannidhi, API order', async ({ page, request }) => {
    await page.goto(shopQ('kumkum'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.search.resultsTitle('kumkum'));
    await expect(page).toHaveTitle(`${c.search.documentTitle('kumkum')} · Sannidhi`);
    expect(await cardSlugs(main(page))).toEqual(await apiSlugs(request, 'kumkum'));
  });

  test('C2 "Best match" is offered and selected by default only when searching', async ({ page }) => {
    await page.goto(shopQ('kumkum'));
    const sort = page.getByLabel(c.sort.label, { exact: true }).filter({ visible: true });
    await expect(sort).toHaveValue('relevance');
    await expect(sort.locator('option').first()).toHaveText(c.sort.options.relevance);
  });

  test('C2 search combines with filters: facet links keep q', async ({ page }) => {
    await page.goto(`${shopQ('brass')}&in_stock=1`);
    await expect(page).toHaveURL((u) => u.searchParams.get('q') === 'brass');
    const hrefs = await main(page).locator('a[href^="/shop/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    const facets = hrefs.filter((h) => TOP_LEVEL_CATEGORIES.some((t) => h.startsWith(`/shop/${t.slug}?`)));
    for (const h of facets) expect(new URL(h, 'http://placeholder.test').searchParams.get('q')).toBe('brass');
  });

  test('C2 an empty q is the plain listing', async ({ page }) => {
    await page.goto('/shop?q=');
    await expect(page.getByRole('heading', { level: 1, name: c.allProducts })).toBeVisible();
  });
});

test.describe('AC-9 safe input', () => {
  for (const q of ['%%', '__', '\\\\']) {
    test(`AC-9 "${q}" matches literally: no results, not every product`, async ({ page, request }) => {
      expect(await apiSlugs(request, q)).toEqual([]);
      const res = await page.goto(shopQ(q));
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.search.noResultsTitle(q));
      await expect(cards(main(page))).toHaveCount(0);
    });
  }

  test('AC-9 a 1-character q shows "Type at least 2 characters." and no results heading', async ({ page }) => {
    const res = await page.goto(shopQ('k'));
    expect(res?.status()).toBe(200);
    await expect(main(page).getByText(c.search.tooShort)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /Results for|No results for/ })).toHaveCount(0);
  });

  test('AC-9 / C6 a q over 100 characters is capped at 100 in the heading and title', async ({ page }) => {
    const long = `kumkum ${'x'.repeat(120)}`;
    const capped = long.slice(0, 100).trim();
    const res = await page.goto(shopQ(long));
    expect(res?.status()).toBe(200);
    const h1 = (await page.getByRole('heading', { level: 1 }).innerText()).trim();
    expect([c.search.resultsTitle(capped), c.search.noResultsTitle(capped)]).toContain(h1);
    await expect(page).toHaveTitle(`${c.search.documentTitle(capped)} · Sannidhi`);
  });

  test('AC-9 no results: message, "Browse by category" links and "Browse all products"', async ({ page }) => {
    await page.goto(shopQ('zzzzqqq'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.search.noResultsTitle('zzzzqqq'));
    await expect(main(page).getByText(c.search.noResultsText)).toBeVisible();
    await expect(main(page).getByRole('heading', { level: 2, name: c.browseByCategory })).toBeVisible();
    const region = main(page).getByRole('region', { name: c.browseByCategory });
    const hrefs = await region.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    for (const t of TOP_LEVEL_CATEGORIES) expect(hrefs).toContain(`/shop/${t.slug}`);
    await expect(main(page).getByRole('link', { name: c.listing.browseAll })).toHaveAttribute('href', '/shop');
  });
});

test.describe('A11Y-13 search accessibility', () => {
  test('A11Y-13 from any page, typing "kuthu vilaku" in the searchbox and pressing Enter shows the lamp at /shop?q=kuthu+vilaku', async ({ page }) => {
    await page.goto(`/products/${KUMKUM.slug}`);
    const box = page.getByRole('searchbox', { name: c.search.label });
    await box.focus();
    await page.keyboard.type('kuthu vilaku');
    await page.keyboard.press('Enter');
    await page.waitForURL((u) => u.pathname === '/shop');
    expect(new URL(page.url()).search).toBe('?q=kuthu+vilaku');
    expect(await cardSlugs(main(page))).toContain(KUTHU_VILAKKU.slug);
    await expect(page.getByRole('search').getByRole('searchbox', { name: c.search.label })).toHaveAttribute('type', 'search');
  });

  test('A11Y-13 the header searchbox keeps the current query', async ({ page }) => {
    await page.goto(shopQ('kumkum'));
    await expect(page.getByRole('searchbox', { name: c.search.label })).toHaveValue('kumkum');
  });

  test('A11Y-13 a Tamil-name match shows that name with lang="ta"', async ({ page }) => {
    await page.goto(shopQ(KUMKUM.nameTa));
    const card = main(page).locator(`article:has(a[href="/products/${KUMKUM.slug}"])`);
    await expect(card).toHaveCount(1);
    await expect(card.locator('[lang="ta"]')).toHaveText(KUMKUM.nameTa);
  });
});
