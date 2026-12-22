// 02 step 15 — AC-13 / A11Y-8: no storefront HTML (including the RSC flight payload) and no API JSON carries
// on_hand, reserved, available or low_stock_threshold values; stock is shown only as the three status texts.
// Read-only GETs on the fixture catalogue (it includes a reserved unit, the low-stock boundary and out-of-stock
// rows, so a leak would have real numbers to show): hosted-safe, untagged. The fixture-independent subset runs as
// @smoke in smoke.spec.ts.
import { expect, test } from '@playwright/test';
import {
  KUTHU_VILAKKU,
  LOW_STOCK_BOUNDARY,
  OUT_OF_STOCK_PRODUCT,
  PAGINATED_CATEGORY,
  TOP_LEVEL_CATEGORIES,
  TURMERIC,
} from '../../tests/fixtures/catalogue';
import { API, STOCK_COUNT_TEXT, STOCK_FIELD, STOCK_KEY_JSON, c } from '../helpers/catalogue';

const PRODUCTS = [KUTHU_VILAKKU.slug, LOW_STOCK_BOUNDARY.slug, OUT_OF_STOCK_PRODUCT, TURMERIC.slug];
const PAGES = [
  '/',
  '/shop',
  '/shop?in_stock=1',
  `/shop/${PAGINATED_CATEGORY.slug}`,
  `/shop/${PAGINATED_CATEGORY.slug}?page=2`,
  '/shop?q=kumkum',
  ...PRODUCTS.map((s) => `/products/${s}`),
  `/products/${LOW_STOCK_BOUNDARY.slug}?variant=${LOW_STOCK_BOUNDARY.atThreshold.sku}`,
];

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'server output is viewport-independent; scanned once, on desktop');
});

test.describe('AC-13 HTML', () => {
  for (const path of PAGES) {
    test(`AC-13 ${path}: the HTML and flight payload hold no stock fields`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).not.toMatch(STOCK_FIELD);
      expect(html).not.toMatch(/low_stock_threshold|lowStockThreshold|on_hand|onHand/);
    });
  }

  test('AC-13 client navigation (RSC) responses hold no stock fields either', async ({ page }) => {
    const bodies: string[] = [];
    page.on('response', async (r) => {
      const ct = r.headers()['content-type'] ?? '';
      if (r.request().resourceType() === 'fetch' && /text\/x-component|application\/json|text\/plain/.test(ct)) {
        bodies.push(await r.text().catch(() => ''));
      }
    });
    await page.goto('/shop');
    await page.locator(`a[href="/products/${KUTHU_VILAKKU.slug}"]`).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KUTHU_VILAKKU.name);
    await page.getByRole('main').getByRole('radio', { name: new RegExp(`^${KUTHU_VILAKKU.variants[2].label}`) }).check();
    for (const b of bodies) expect(b).not.toMatch(STOCK_FIELD);
  });
});

test.describe('A11Y-8 visible text', () => {
  for (const path of PAGES) {
    test(`A11Y-8 ${path}: stock is told only as "In stock" / "Only a few left" / "Out of stock", never a count`, async ({ page }) => {
      await page.goto(path);
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      expect(text).not.toMatch(STOCK_COUNT_TEXT);
      const labels = await page.getByRole('main').locator('[aria-label], [title]').evaluateAll((els) =>
        els.map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`),
      );
      for (const l of labels) expect(l).not.toMatch(STOCK_COUNT_TEXT);
    });
  }

  test('A11Y-8 every status in the fixture is shown as its text on the listing', async ({ page }) => {
    const texts: string[] = [];
    for (const path of ['/shop', '/shop?page=2']) {
      await page.goto(path);
      texts.push(...(await page.getByRole('main').locator('article').allInnerTexts()));
    }
    for (const s of ['in_stock', 'low_stock', 'out_of_stock'] as const) {
      expect(texts.filter((t) => t.includes(c.stock[s])).length, s).toBeGreaterThanOrEqual(3);
    }
  });
});

test.describe('AC-13 API JSON', () => {
  const urls = [
    `${API}/categories`,
    `${API}/products`,
    `${API}/products?pageSize=48`,
    `${API}/products?inStock=true`,
    ...TOP_LEVEL_CATEGORIES.map((t) => `${API}/products?category=${t.slug}`),
    ...PRODUCTS.map((s) => `${API}/products/${s}`),
  ];
  for (const url of urls) {
    test(`AC-13 ${url}: no stock keys`, async ({ request }) => {
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      const body = await res.text();
      expect(body).not.toMatch(STOCK_KEY_JSON);
      expect(body).not.toMatch(STOCK_FIELD);
    });
  }
});
