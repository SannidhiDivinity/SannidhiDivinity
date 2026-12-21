// Public catalogue API end to end (02 plan step 11): AC-8, AC-9, AC-13, AC-14, AC-15 (400/404 via GET).
// Read-only GETs against the fixture catalogue (supabase/seed.sql, contract in tests/fixtures/catalogue.ts), so the
// file is hosted-safe on dev/staging but NOT @smoke (prod has no fixture catalogue; the fixture-independent smoke
// set lives in e2e/smoke/smoke.spec.ts from step 13). 405 probes are in catalogue-methods.spec.ts.
// API behaviour is viewport-independent: every test runs once, on the desktop project.
import { expect, test, type APIResponse } from '@playwright/test';
import {
  HIDDEN_CATEGORY,
  INVISIBLE_PRODUCTS,
  KUTHU_VILAKKU,
  PAGE_SIZE,
  PAGINATED_CATEGORY,
  PRICE_BOUNDS,
  SEARCH_ANCHORS,
  SUB_CATEGORIES,
  TOP_LEVEL_CATEGORIES,
  VISIBLE_COUNTS,
  VISIBLE_PRODUCT_COUNT,
} from '../../tests/fixtures/catalogue';
import { stateFor } from '../helpers/auth';

const API = '/api/v1/catalogue';
const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
const CARD_KEYS = ['category', 'discountPercent', 'id', 'image', 'mrpPaise', 'name', 'nameTa', 'pricePaise', 'slug', 'stockStatus', 'variantCount'];
const CATEGORY_KEYS = ['children', 'id', 'imageUrl', 'name', 'nameTa', 'productCount', 'slug'];
const DETAIL_KEYS = ['breadcrumb', 'defaultVariantId', 'description', 'id', 'images', 'name', 'nameTa', 'slug', 'specifications', 'variants'];
const VARIANT_KEYS = ['discountPercent', 'id', 'label', 'labelTa', 'mrpPaise', 'pricePaise', 'sku', 'stockStatus', 'weightGrams'];
const META_KEYS = ['facets', 'page', 'pageSize', 'total', 'totalPages'];
const STOCK_KEYS = /"(on_hand|onHand|reserved|available|low_stock_threshold|lowStockThreshold|quantity)"\s*:/;

type Category = { id: string; slug: string; name: string; nameTa: string | null; imageUrl: string | null; productCount: number; children: Category[] };
type Card = { slug: string; pricePaise: number; stockStatus: string } & Record<string, unknown>;
type Meta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  facets: { categories: { slug: string; name: string; parentSlug: string | null; count: number }[]; price: { minPaise: number | null; maxPaise: number | null } };
};
type Variant = { id: string; sku: string; label: string; pricePaise: number; mrpPaise: number; discountPercent: number | null; stockStatus: string };
type Detail = { defaultVariantId: string; images: unknown[]; variants: Variant[]; breadcrumb: { slug: string }[]; specifications: unknown[] } & Record<string, unknown>;
type ErrorBody = { error: { code: string; message: string; details?: { fieldErrors?: Record<string, unknown> } } };

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'API behaviour is viewport-independent; runs once, on desktop');
});

async function okJson<T>(res: APIResponse): Promise<T> {
  expect(res.status(), res.url()).toBe(200);
  expect(res.headers()['cache-control']).toBe(CACHE);
  const text = await res.text();
  expect(text, 'AC-13 no stock numbers in API JSON').not.toMatch(STOCK_KEYS);
  return JSON.parse(text) as T;
}

async function expectError(res: APIResponse, status: number, code: string) {
  expect(res.status(), res.url()).toBe(status);
  expect(res.headers()['cache-control'] ?? '').toMatch(/no-store/);
  const body = (await res.json()) as ErrorBody;
  expect(body.error.code).toBe(code);
  expect(body.error.message.length).toBeGreaterThan(0);
  return body;
}

test.describe('GET /api/v1/catalogue/categories', () => {
  test('AC-14 visible top-level categories in rail order, sub-categories nested, rolled-up counts, cache header', async ({ request }) => {
    const { data } = await okJson<{ data: Category[] }>(await request.get(`${API}/categories`));
    expect(data.map((c) => c.slug)).toEqual(TOP_LEVEL_CATEGORIES.map((c) => c.slug));
    expect(data.map((c) => c.name)).toEqual(TOP_LEVEL_CATEGORIES.map((c) => c.name));
    for (const c of data) {
      expect(Object.keys(c).sort()).toEqual(CATEGORY_KEYS);
      expect(c.productCount, c.slug).toBe(VISIBLE_COUNTS[c.slug]);
    }
    const lamps = data.find((c) => c.slug === 'lamps-diyas')!;
    expect(lamps.children.map((c) => c.slug)).toEqual(SUB_CATEGORIES.filter((s) => s.parent === 'lamps-diyas').map((s) => s.slug));
    for (const child of lamps.children) expect(child.productCount, child.slug).toBe(VISIBLE_COUNTS[child.slug]);
    expect(JSON.stringify(data)).not.toContain(`"${HIDDEN_CATEGORY.slug}"`);
  });
});

test.describe('GET /api/v1/catalogue/products', () => {
  test('AC-14 default listing: 24 cards, meta total 40 / 2 pages, price facet bounds, cache header', async ({ request }) => {
    const { data, meta } = await okJson<{ data: Card[]; meta: Meta }>(await request.get(`${API}/products`));
    expect(data).toHaveLength(PAGE_SIZE);
    for (const card of data) expect(Object.keys(card).sort()).toEqual(CARD_KEYS);
    expect(Object.keys(meta).sort()).toEqual(META_KEYS);
    expect(meta).toMatchObject({ page: 1, pageSize: PAGE_SIZE, total: VISIBLE_PRODUCT_COUNT, totalPages: 2 });
    // FR-3: facet bounds are over listing ("from") prices; the cheapest product is single-variant cotton wicks.
    expect(meta.facets.price.minPaise).toBe(PRICE_BOUNDS.minPaise);
    expect(meta.facets.price.maxPaise).toBeLessThanOrEqual(PRICE_BOUNDS.maxPaise);
    for (const [slug, count] of Object.entries(VISIBLE_COUNTS)) {
      expect(meta.facets.categories.find((f) => f.slug === slug)?.count, slug).toBe(count);
    }
    expect(meta.facets.categories.find((f) => f.slug === 'brass-lamps')?.parentSlug).toBe('lamps-diyas');
  });

  test('AC-5 walking both pages returns every visible product once, out of stock last; FR-3 price facet = card price range', async ({ request }) => {
    const p1 = await okJson<{ data: Card[]; meta: Meta }>(await request.get(`${API}/products?page=1`));
    const p2 = await okJson<{ data: Card[] }>(await request.get(`${API}/products?page=2`));
    const all = [...p1.data, ...p2.data];
    expect(all).toHaveLength(VISIBLE_PRODUCT_COUNT);
    expect(new Set(all.map((c) => c.slug)).size).toBe(VISIBLE_PRODUCT_COUNT);
    const firstOos = all.findIndex((c) => c.stockStatus === 'out_of_stock');
    expect(firstOos).toBeGreaterThan(-1);
    expect(all.slice(firstOos).every((c) => c.stockStatus === 'out_of_stock')).toBe(true);
    const prices = all.map((c) => c.pricePaise);
    expect(p1.meta.facets.price).toEqual({ minPaise: Math.min(...prices), maxPaise: Math.max(...prices) });
  });

  test('AC-3 category scope with pagination: pooja-samagri page 2 holds 2 of 26', async ({ request }) => {
    const { data, meta } = await okJson<{ data: Card[]; meta: Meta }>(
      await request.get(`${API}/products?category=${PAGINATED_CATEGORY.slug}&page=2`),
    );
    expect(data).toHaveLength(PAGINATED_CATEGORY.page2Count);
    expect(meta).toMatchObject({ page: 2, total: PAGINATED_CATEGORY.total, totalPages: 2 });
  });

  test('AC-3 a top-level category includes its sub-categories', async ({ request }) => {
    const { data, meta } = await okJson<{ data: Card[]; meta: Meta }>(await request.get(`${API}/products?category=lamps-diyas`));
    expect(meta.total).toBe(VISIBLE_COUNTS['lamps-diyas']);
    expect(data.map((c) => c.slug)).toContain(KUTHU_VILAKKU.slug);
  });

  test('AC-4 inStock=true hides out-of-stock products; price filter applies to the "from" price', async ({ request }) => {
    const { data } = await okJson<{ data: Card[] }>(
      await request.get(`${API}/products?inStock=true&minPricePaise=10000&maxPricePaise=200000&pageSize=48`),
    );
    expect(data.length).toBeGreaterThan(0);
    for (const c of data) {
      expect(c.stockStatus).not.toBe('out_of_stock');
      expect(c.pricePaise).toBeGreaterThanOrEqual(10000);
      expect(c.pricePaise).toBeLessThanOrEqual(200000);
    }
  });

  test('AC-5 sort=price_asc orders in-stock cards by price', async ({ request }) => {
    const { data } = await okJson<{ data: Card[] }>(await request.get(`${API}/products?sort=price_asc&inStock=true&pageSize=48`));
    const prices = data.map((c) => c.pricePaise);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  for (const { q, slug } of SEARCH_ANCHORS) {
    test(`AC-8 q=${q} finds ${slug}`, async ({ request }) => {
      const { data } = await okJson<{ data: Card[] }>(await request.get(`${API}/products?q=${encodeURIComponent(q)}&pageSize=48`));
      expect(data.map((c) => c.slug)).toContain(slug);
    });
  }

  test('AC-9 LIKE wildcards match literally: q=%% and q=__ return nothing', async ({ request }) => {
    for (const q of ['%%', '__']) {
      const { data, meta } = await okJson<{ data: Card[]; meta: Meta }>(await request.get(`${API}/products?q=${encodeURIComponent(q)}`));
      expect(data, q).toEqual([]);
      expect(meta.total, q).toBe(0);
    }
  });

  test('AC-14 a signed-in customer gets exactly the anon data', async ({ request, browser }) => {
    const anon = await okJson<unknown>(await request.get(`${API}/products?pageSize=48`));
    const ctx = await browser.newContext({ storageState: stateFor('customer') });
    try {
      const signedIn = await okJson<unknown>(await ctx.request.get(`${API}/products?pageSize=48`));
      expect(signedIn).toEqual(anon);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('GET /api/v1/catalogue/products/{slug}', () => {
  test('AC-14 product detail: variants in order with prices and statuses, C7 default, 3 images, breadcrumb', async ({ request }) => {
    const { data } = await okJson<{ data: Detail }>(await request.get(`${API}/products/${KUTHU_VILAKKU.slug}`));
    expect(Object.keys(data).sort()).toEqual(DETAIL_KEYS);
    expect(data).toMatchObject({ slug: KUTHU_VILAKKU.slug, name: KUTHU_VILAKKU.name, nameTa: KUTHU_VILAKKU.nameTa });
    for (const v of data.variants) expect(Object.keys(v).sort()).toEqual(VARIANT_KEYS);
    expect(data.variants.map((v) => ({ sku: v.sku, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, status: v.stockStatus }))).toEqual(
      KUTHU_VILAKKU.variants.map((v) => ({ sku: v.sku, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, status: v.status })),
    );
    expect(data.variants.find((v) => v.sku === 'LMP-KUTHU-12IN')?.discountPercent).toBe(KUTHU_VILAKKU.percentOff12In);
    const firstInStock = KUTHU_VILAKKU.variants.find((v) => v.status !== 'out_of_stock')!;
    expect(data.defaultVariantId).toBe(data.variants.find((v) => v.sku === firstInStock.sku)!.id);
    expect(data.images).toHaveLength(KUTHU_VILAKKU.imageCount);
    expect(data.breadcrumb.map((b) => b.slug)).toEqual([KUTHU_VILAKKU.parentCategory, KUTHU_VILAKKU.category]);
    expect(data.specifications).toEqual(KUTHU_VILAKKU.specifications);
  });
});

test.describe('AC-15 400 / 404 (GET)', () => {
  const BAD: [string, string][] = [
    ['q', 'q=a'],
    ['q', `q=${'k'.repeat(101)}`],
    ['foo', 'foo=1'],
    ['maxPricePaise', 'minPricePaise=50000&maxPricePaise=100'],
    ['page', 'page=418&pageSize=24'],
    ['sort', 'sort=relevance'],
    ['inStock', 'inStock=1'],
    ['category', 'category=Bad_Slug'],
  ];
  for (const [field, qs] of BAD) {
    test(`AC-15 products?${qs.slice(0, 40)} → 400 VALIDATION_FAILED (fieldErrors.${field})`, async ({ request }) => {
      const body = await expectError(await request.get(`${API}/products?${qs}`), 400, 'VALIDATION_FAILED');
      expect(Object.keys(body.error.details?.fieldErrors ?? {})).toContain(field);
    });
  }

  test('AC-15 unknown or hidden category → 404 NOT_FOUND', async ({ request }) => {
    await expectError(await request.get(`${API}/products?category=no-such-category`), 404, 'NOT_FOUND');
    await expectError(await request.get(`${API}/products?category=${HIDDEN_CATEGORY.slug}`), 404, 'NOT_FOUND');
  });

  test('AC-15 unknown or invisible product → 404 NOT_FOUND', async ({ request }) => {
    for (const slug of ['no-such-product', ...Object.values(INVISIBLE_PRODUCTS)]) {
      await expectError(await request.get(`${API}/products/${slug}`), 404, 'NOT_FOUND');
    }
  });

  test('AC-15 malformed product slug → 400 VALIDATION_FAILED', async ({ request }) => {
    const body = await expectError(await request.get(`${API}/products/Bad_Slug`), 400, 'VALIDATION_FAILED');
    expect(Object.keys(body.error.details?.fieldErrors ?? {})).toContain('slug');
  });
});
