// 02-catalogue-inventory step 11 — public catalogue API route handlers (spec Part A §5.1, §5.2, AC-14, AC-15, FR-1).
// Handlers are imported directly; the service is mocked (its behaviour is in tests/unit/server/catalogue-service.test.ts)
// and createPublicClient returns a sentinel, so these tests pin the HTTP contract only.
// Contracts:
//   '@/app/api/v1/catalogue/categories/route'       export GET(req: Request)
//   '@/app/api/v1/catalogue/products/route'         export GET(req: Request)
//   '@/app/api/v1/catalogue/products/[slug]/route'  export GET(req: Request, ctx: { params: Promise<{ slug: string }> })
//   Each: withErrors → Zod (ListProductsQuery from the query string / Slug for the path) → service with
//   createPublicClient() (anon, cookie-less: signed-in callers get the same data; never the cookie client) →
//   200 JSON with Cache-Control exactly 'public, s-maxage=60, stale-while-revalidate=300'.
//     categories → { data: CategoryDto[] } (listCategoryTree)
//     products   → { data: ProductCardDto[], meta: ListMeta } (listProducts(client, parsedQuery))
//     [slug]     → { data: ProductDetailDto } (getProductBySlug(client, slug)); null → 404 NOT_FOUND
//   Errors: { error: { code, message, details? } } with Cache-Control no-store (never cached by the CDN).
//     Invalid query/slug → 400 VALIDATION_FAILED, details.fieldErrors keyed by the offending field (an unknown
//     param is keyed by its own name), each a non-empty string[]; the service is not called.
//     Service AppError NOT_FOUND → 404; unexpected error → 500 INTERNAL with no raw text.
//   Only GET is exported (no POST/PUT/PATCH/DELETE), so Next answers other methods with 405 (AC-15; proven
//   end to end in e2e/api/catalogue-methods.spec.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const PUBLIC_CLIENT = vi.hoisted(() => ({ marker: 'public-client' }));
const service = vi.hoisted(() => ({
  listCategoryTree: vi.fn(),
  listProducts: vi.fn(),
  listNewArrivals: vi.fn(),
  getProductBySlug: vi.fn(),
}));
const cookieClient = vi.hoisted(() => vi.fn());
const cookiesSpy = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/services/catalogue', () => service);
vi.mock('@/server/supabase/public', () => ({ createPublicClient: vi.fn(() => PUBLIC_CLIENT) }));
vi.mock('@/server/supabase/server', () => ({
  createClient: cookieClient.mockImplementation(async () => {
    throw new Error('catalogue routes must use the public (anon, cookie-less) client');
  }),
}));
vi.mock('next/headers', () => ({ cookies: cookiesSpy, headers: vi.fn(async () => new Headers()) }));

const categoriesRoute = await import('@/app/api/v1/catalogue/categories/route');
const productsRoute = await import('@/app/api/v1/catalogue/products/route');
const productRoute = await import('@/app/api/v1/catalogue/products/[slug]/route');
const { AppError } = await import('@/server/http/errors');

const SITE = 'http://127.0.0.1:3000';
const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
type ErrorBody = { error: { code: string; message: string; details?: { fieldErrors?: Record<string, unknown> } } };

const getCategories = () => (categoriesRoute.GET as (r: Request) => Promise<Response>)(new Request(`${SITE}/api/v1/catalogue/categories`));
const getProducts = (qs = '') =>
  (productsRoute.GET as (r: Request) => Promise<Response>)(new Request(`${SITE}/api/v1/catalogue/products${qs ? `?${qs}` : ''}`));
const getProduct = (slug: string) =>
  (productRoute.GET as (r: Request, c: { params: Promise<{ slug: string }> }) => Promise<Response>)(
    new Request(`${SITE}/api/v1/catalogue/products/${encodeURIComponent(slug)}`),
    { params: Promise.resolve({ slug }) },
  );

const TREE = [{ id: 'c1', slug: 'lamps-diyas', name: 'Lamps & Diyas', nameTa: null, imageUrl: null, productCount: 5, children: [] }];
const CARD = {
  id: 'p1',
  slug: 'kumkum-100g',
  name: 'Kumkum (100 g)',
  nameTa: 'குங்குமம்',
  category: { slug: 'pooja-samagri', name: 'Pooja Samagri' },
  pricePaise: 4900,
  mrpPaise: 6000,
  discountPercent: 18,
  variantCount: 1,
  stockStatus: 'in_stock',
  image: null,
};
const META = { page: 1, pageSize: 24, total: 1, totalPages: 1, facets: { categories: [], price: { minPaise: 4900, maxPaise: 4900 } } };
const DETAIL = {
  id: 'p1',
  slug: 'kumkum-100g',
  name: 'Kumkum (100 g)',
  nameTa: null,
  description: null,
  specifications: [],
  breadcrumb: [{ slug: 'pooja-samagri', name: 'Pooja Samagri' }],
  images: [],
  variants: [],
  defaultVariantId: 'v1',
};

async function expectValidation(res: Response, field: string) {
  expect(res.status).toBe(400);
  expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
  const body = (await res.json()) as ErrorBody;
  expect(body.error.code).toBe('VALIDATION_FAILED');
  expect(body.error.message).toBe(messages.api.errors.validation);
  const fe = body.error.details?.fieldErrors ?? {};
  expect(Object.keys(fe), JSON.stringify(fe)).toContain(field);
  const msgs = fe[field] as unknown[];
  expect(Array.isArray(msgs) && msgs.length > 0 && msgs.every((m) => typeof m === 'string' && m.length > 0)).toBe(true);
}

beforeEach(() => {
  vi.clearAllMocks();
  service.listCategoryTree.mockResolvedValue(TREE);
  service.listProducts.mockResolvedValue({ items: [CARD], meta: META });
  service.getProductBySlug.mockResolvedValue(DETAIL);
});

describe('GET /api/v1/catalogue/categories (AC-14)', () => {
  it('AC-14 200 { data: tree } from listCategoryTree(public client), CDN-cacheable 60 s', async () => {
    const res = await getCategories();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: TREE });
    expect(service.listCategoryTree).toHaveBeenCalledTimes(1);
    expect(service.listCategoryTree.mock.calls[0][0]).toBe(PUBLIC_CLIENT);
  });

  it('NFR-S6 a service failure → 500 INTERNAL, no-store, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    service.listCategoryTree.mockRejectedValueOnce({ code: 'XX000', message: 'boom 10.0.0.5', details: null, hint: null });
    const res = await getCategories();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
    const text = await res.text();
    expect((JSON.parse(text) as ErrorBody).error.code).toBe('INTERNAL');
    expect(text).not.toContain('10.0.0.5');
  });
});

describe('GET /api/v1/catalogue/products (AC-14, AC-15)', () => {
  it('AC-14 200 { data, meta } with the cache header; defaults page 1 / pageSize 24', async () => {
    const res = await getProducts();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: [CARD], meta: META });
    expect(service.listProducts).toHaveBeenCalledWith(PUBLIC_CLIENT, { page: 1, pageSize: 24 });
  });

  it('AC-14 passes the parsed, coerced query to listProducts', async () => {
    await getProducts('category=pooja-samagri&q=%20kumkum%20&minPricePaise=1000&maxPricePaise=50000&inStock=true&sort=price_asc&page=2&pageSize=12');
    expect(service.listProducts).toHaveBeenCalledWith(PUBLIC_CLIENT, {
      category: 'pooja-samagri',
      q: 'kumkum',
      minPricePaise: 1000,
      maxPricePaise: 50000,
      inStock: true,
      sort: 'price_asc',
      page: 2,
      pageSize: 12,
    });
  });

  it.each([
    ['q', 'q=a'],
    ['q', `q=${'k'.repeat(101)}`],
    ['foo', 'foo=1'],
    ['in_stock', 'in_stock=1'],
    ['category', 'category=Bad_Slug'],
    ['maxPricePaise', 'minPricePaise=50000&maxPricePaise=1000'],
    ['minPricePaise', 'minPricePaise=-5'],
    ['page', 'page=418&pageSize=24'],
    ['page', 'page=0'],
    ['pageSize', 'pageSize=49'],
    ['sort', 'sort=relevance'],
    ['sort', 'sort=featured'],
    ['inStock', 'inStock=1'],
  ])('AC-15 400 VALIDATION_FAILED with fieldErrors.%s (%s); service not called', async (field, qs) => {
    await expectValidation(await getProducts(qs), field);
    expect(service.listProducts).not.toHaveBeenCalled();
  });

  it('AC-15 unknown category (service NOT_FOUND) → 404 NOT_FOUND, no-store', async () => {
    service.listProducts.mockRejectedValueOnce(new AppError('NOT_FOUND', 404, messages.api.errors.notFound));
    const res = await getProducts('category=no-such-category');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: messages.api.errors.notFound } });
  });

  it('NFR-S6 unexpected error → 500 INTERNAL, no-store', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    service.listProducts.mockRejectedValueOnce(new Error('secret detail'));
    const res = await getProducts();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
    expect(await res.text()).not.toContain('secret detail');
  });
});

describe('GET /api/v1/catalogue/products/{slug} (AC-14, AC-15)', () => {
  it('AC-14 200 { data } from getProductBySlug(public client, slug), cache header', async () => {
    const res = await getProduct('kumkum-100g');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: DETAIL });
    expect(service.getProductBySlug).toHaveBeenCalledTimes(1);
    expect(service.getProductBySlug.mock.calls[0].slice(0, 2)).toEqual([PUBLIC_CLIENT, 'kumkum-100g']);
  });

  it('AC-15 not visible (null) → 404 NOT_FOUND, no-store', async () => {
    service.getProductBySlug.mockResolvedValueOnce(null);
    const res = await getProduct('fx-inactive-product');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: messages.api.errors.notFound } });
  });

  it.each(['Bad_Slug', 'UPPER', 'a--b', 'x'.repeat(81), 'விளக்கு'])('AC-15 bad slug %j → 400 fieldErrors.slug; service not called', async (slug) => {
    await expectValidation(await getProduct(slug), 'slug');
    expect(service.getProductBySlug).not.toHaveBeenCalled();
  });
});

describe('AC-15 GET only; same data for every caller (FR-1)', () => {
  it.each([
    ['categories', categoriesRoute],
    ['products', productsRoute],
    ['products/[slug]', productRoute],
  ])('AC-15 %s exports GET and no write method (Next answers 405)', (_name, mod) => {
    const m = mod as Record<string, unknown>;
    expect(typeof m.GET).toBe('function');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(m[method], method).toBeUndefined();
  });

  it('AC-14 no route reads cookies or builds the cookie (user-scoped) client', async () => {
    await getCategories();
    await getProducts('q=kumkum');
    await getProduct('kumkum-100g');
    expect(cookieClient).not.toHaveBeenCalled();
    expect(cookiesSpy).not.toHaveBeenCalled();
  });
});
