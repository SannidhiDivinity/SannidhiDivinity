// 02-catalogue-inventory step 10 — public client + catalogue domain service (spec Part A §5.2 DTOs, §5.3, FR-1–FR-3,
// FR-9, NFR-P2, AC-2, AC-3, AC-4, AC-10, AC-12, AC-13, AC-15, C7, C8).
// Contract ('@/server/supabase/public', import 'server-only'):
//   createPublicClient(): Db — createClient(NEXT_PUBLIC_SUPABASE_URL, public anon/publishable key,
//     { auth: { persistSession: false, autoRefreshToken: false } }); no cookies, never the service-role key.
// Contract ('@/server/services/catalogue', import 'server-only'; every function takes the Db so tests pass a fake;
//   reads only through rpc() of the four read functions — never .from(), never stock functions):
//   listCategoryTree(db): Promise<CategoryDto[]>
//     one rpc('catalogue_category_counts') with no filters; top-level rows (parent_id null) in row order, each with
//     `children` = its rows in row order; imageUrl = catalogueImageUrl(image_path, NEXT_PUBLIC_SUPABASE_URL) or null.
//   listProducts(db, q: ListProductsQuery): Promise<{ items: ProductCardDto[]; meta: ListMeta }>
//     exactly three rpcs started together (one Promise.all, NFR-P2):
//       catalogue_products { p_category_slug, p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only,
//         p_sort (q.sort ?? (q.q ? 'relevance' : 'popular')), p_limit = pageSize, p_offset = (page − 1) × pageSize }
//       catalogue_category_counts { p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only } (NO category: AC-4
//         facet counts ignore the category choice)
//       catalogue_price_range { p_category_slug, p_q }
//     (absent values may be omitted or null; p_in_stock_only may be omitted/false when not set.)
//     meta = { page, pageSize, total (= total_count of the rows, 0 when none on page 1), totalPages = ceil(total /
//       pageSize), facets: { categories: [{ slug, name, parentSlug, count }] in row order, price: { minPaise, maxPaise } } }.
//     P0001 CATEGORY_NOT_FOUND → AppError NOT_FOUND 404; other DB errors → AppError via fromPostgrest (no raw text).
//   listNewArrivals(db, limit = 8): Promise<ProductCardDto[]> — one rpc('catalogue_products') with p_sort 'newest',
//     p_limit = limit, p_offset 0 and no category/q/price/stock filter (C8).
//   getProductBySlug(db, slug, variantSku?: string): Promise<ProductDetailDto | null>
//     one rpc('catalogue_product', { p_slug: slug }); null → null (the caller 404s, AC-12).
//     breadcrumb = [parent_category?, category] as { slug, name }; images/variants in the order returned;
//     defaultVariantId (C7) = the variant whose sku === variantSku, else the first not out_of_stock (low_stock
//     counts), else the first.
//   DTO keys are exactly those in spec §5.2 (camelCase). No DTO ever carries on_hand, reserved, available or
//   low_stock_threshold, even if a row had them (AC-13). discountPercent per money.ts (floor, 0 → null).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import {
  createFakeCatalogueDb,
  pgError,
  type CategoryCountRow,
  type FakeCatalogueDb,
  type ProductRow,
} from '../../fixtures/fake-catalogue-db';

vi.mock('server-only', () => ({}));

const created = vi.hoisted(() => ({ calls: [] as { url: string; key: string; options: Record<string, unknown> }[] }));
const cookiesSpy = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', async (orig) => ({
  ...(await orig<typeof import('@supabase/supabase-js')>()),
  createClient: vi.fn((url: string, key: string, options: Record<string, unknown>) => {
    created.calls.push({ url, key, options });
    return { marker: 'public-client' };
  }),
}));
vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => {
    throw new Error('the public catalogue client must not be a cookie (SSR) client');
  }),
}));
vi.mock('next/headers', () => ({ cookies: cookiesSpy, headers: vi.fn(async () => new Headers()) }));

const svc = await import('@/server/services/catalogue');
const { createPublicClient } = await import('@/server/supabase/public');
const { AppError } = await import('@/server/http/errors');

const SUPABASE_URL = 'http://127.0.0.1:54321';
const ANON = ['anon', 'key', 'for', 'tests'].join('-');
const SERVICE = ['svc', 'role', 'key', 'for', 'tests'].join('-');
const ENV: Record<string, string | undefined> = {
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
  SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ANON,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE,
  SUPABASE_SECRET_KEY: SERVICE,
};
const saved: Record<string, string | undefined> = {};

const CARD_KEYS = ['category', 'discountPercent', 'id', 'image', 'mrpPaise', 'name', 'nameTa', 'pricePaise', 'slug', 'stockStatus', 'variantCount'];
const CATEGORY_KEYS = ['children', 'id', 'imageUrl', 'name', 'nameTa', 'productCount', 'slug'];
const DETAIL_KEYS = ['breadcrumb', 'defaultVariantId', 'description', 'id', 'images', 'name', 'nameTa', 'slug', 'specifications', 'variants'];
const VARIANT_KEYS = ['discountPercent', 'id', 'label', 'labelTa', 'mrpPaise', 'pricePaise', 'sku', 'stockStatus', 'weightGrams'];
const STOCK_KEYS = /"(on_hand|onHand|reserved|available|low_stock_threshold|lowStockThreshold)"\s*:/;

const id = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UUID = '0d2a3b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b';

function productRow(n: number, over: Partial<ProductRow> = {}): ProductRow {
  return {
    product_id: id(n),
    slug: `fx-product-${n}`,
    name: `Product ${n}`,
    name_ta: null,
    category_slug: 'pooja-samagri',
    category_name: 'Pooja Samagri',
    price_paise: 4900,
    mrp_paise: 6000,
    variant_count: 1,
    stock_status: 'in_stock',
    image_path: `fixtures/product-${n}.svg`,
    image_alt: `Product ${n} photo`,
    image_width: 800,
    image_height: 800,
    total_count: 26,
    ...over,
  };
}

const CATEGORY_ROWS: CategoryCountRow[] = [
  { category_id: id(101), parent_id: null, slug: 'lamps-diyas', name: 'Lamps & Diyas', name_ta: 'விளக்குகள்', image_path: 'fixtures/lamps.svg', sort_order: 1, product_count: 5 },
  { category_id: id(102), parent_id: null, slug: 'pooja-samagri', name: 'Pooja Samagri', name_ta: null, image_path: `categories/${UUID}/samagri.webp`, sort_order: 2, product_count: 26 },
  { category_id: id(103), parent_id: null, slug: 'pooja-gifts', name: 'Pooja Gifts', name_ta: null, image_path: null, sort_order: 3, product_count: 0 },
  { category_id: id(104), parent_id: id(101), slug: 'brass-lamps', name: 'Brass Lamps', name_ta: null, image_path: null, sort_order: 1, product_count: 2 },
  { category_id: id(105), parent_id: id(101), slug: 'clay-diyas', name: 'Clay Diyas', name_ta: null, image_path: 'fixtures/clay.svg', sort_order: 2, product_count: 2 },
];

const DETAIL = {
  id: id(1),
  slug: 'brass-kuthu-vilakku',
  name: 'Brass Kuthu Vilakku',
  name_ta: 'பித்தளை குத்து விளக்கு',
  description: 'A traditional lamp.',
  specifications: [
    { label: 'Material', value: 'Brass' },
    { label: 'Height', value: '12 inch' },
  ],
  category: { id: id(104), slug: 'brass-lamps', name: 'Brass Lamps' },
  parent_category: { id: id(101), slug: 'lamps-diyas', name: 'Lamps & Diyas' },
  images: [
    { path: 'fixtures/kuthu-vilakku-1.svg', alt: 'Brass kuthu vilakku, front', width: 800, height: 800 },
    { path: `products/${UUID}/side.webp`, alt: 'Brass kuthu vilakku, side', width: 1200, height: 900 },
  ],
  variants: [
    { id: id(11), sku: 'LMP-KUTHU-6IN', label: '6 inch', label_ta: null, price_paise: 89900, mrp_paise: 99900, weight_grams: 600, stock_status: 'out_of_stock' },
    { id: id(12), sku: 'LMP-KUTHU-9IN', label: '9 inch', label_ta: null, price_paise: 129900, mrp_paise: 129900, weight_grams: null, stock_status: 'low_stock' },
    { id: id(13), sku: 'LMP-KUTHU-12IN', label: '12 inch', label_ta: '12 அங்குலம்', price_paise: 179900, mrp_paise: 219900, weight_grams: 1200, stock_status: 'in_stock' },
  ],
};

let db: FakeCatalogueDb;
const asDb = () => db.client as never;

/** Drop absent/default args so "omitted" and "null" (and p_in_stock_only false) compare equal. */
function norm(args: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    if (v === undefined || v === null) continue;
    if (k === 'p_in_stock_only' && v === false) continue;
    out[k] = v;
  }
  return out;
}
const callsTo = (fn: string) => db.rpcCalls.filter((c) => c.fn === fn);

async function caught(p: Promise<unknown>): Promise<InstanceType<typeof AppError>> {
  try {
    await p;
  } catch (e) {
    return e as InstanceType<typeof AppError>;
  }
  throw new Error('expected a rejection');
}

function scriptListing(rows: ProductRow[] = [productRow(1), productRow(2)]) {
  db.respond('catalogue_products', { data: rows, error: null });
  db.respond('catalogue_category_counts', { data: CATEGORY_ROWS, error: null });
  db.respond('catalogue_price_range', { data: [{ min_price_paise: 2000, max_price_paise: 500000 }], error: null });
}

beforeEach(() => {
  db = createFakeCatalogueDb();
  created.calls.length = 0;
  cookiesSpy.mockClear();
  for (const [k, v] of Object.entries(ENV)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.restoreAllMocks();
});

describe('createPublicClient (FR-1, NFR-S3)', () => {
  it('FR-1 anon key, URL from env, no session persistence or refresh, no cookies', () => {
    const c = createPublicClient();
    expect(c).toEqual({ marker: 'public-client' });
    expect(created.calls).toHaveLength(1);
    const [call] = created.calls;
    expect(call.url).toBe(SUPABASE_URL);
    expect(call.key).toBe(ANON);
    expect(call.options).toMatchObject({ auth: { persistSession: false, autoRefreshToken: false } });
    expect(cookiesSpy).not.toHaveBeenCalled();
  });

  it('NFR-S3 never the service-role key, even when only the publishable key name is set', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    createPublicClient();
    expect(created.calls.map((c) => c.key)).toEqual([ANON]);
    expect(JSON.stringify(created.calls)).not.toContain(SERVICE);
  });
});

describe('listCategoryTree (AC-1, AC-14)', () => {
  it('AC-14 one rpc, nested tree in row order, rolled-up counts, image URLs (FR-9)', async () => {
    db.respond('catalogue_category_counts', { data: CATEGORY_ROWS, error: null });
    const tree = await svc.listCategoryTree(asDb());
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(['catalogue_category_counts']);
    expect(norm(db.rpcCalls[0].args)).toEqual({});
    expect(tree.map((c) => c.slug)).toEqual(['lamps-diyas', 'pooja-samagri', 'pooja-gifts']);
    for (const c of tree) expect(Object.keys(c).sort()).toEqual(CATEGORY_KEYS);
    expect(tree[0]).toMatchObject({ id: id(101), name: 'Lamps & Diyas', nameTa: 'விளக்குகள்', productCount: 5, imageUrl: '/catalogue-placeholders/lamps.svg' });
    expect(tree[0].children.map((c) => c.slug)).toEqual(['brass-lamps', 'clay-diyas']);
    expect(tree[0].children[0]).toEqual({ id: id(104), slug: 'brass-lamps', name: 'Brass Lamps', nameTa: null, imageUrl: null, productCount: 2, children: [] });
    expect(tree[0].children[1].imageUrl).toBe('/catalogue-placeholders/clay.svg');
    expect(tree[1].imageUrl).toBe(`${SUPABASE_URL}/storage/v1/object/public/product-images/categories/${UUID}/samagri.webp`);
    expect(tree[1].children).toEqual([]);
    expect(tree[2]).toMatchObject({ productCount: 0, imageUrl: null, children: [] });
  });

  it('AC-1 no categories → []', async () => {
    db.respond('catalogue_category_counts', { data: [], error: null });
    expect(await svc.listCategoryTree(asDb())).toEqual([]);
  });

  it('NFR-S6 a DB error becomes an AppError with no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_category_counts', { data: null, error: pgError('XX000', 'internal detail 10.0.0.5') });
    const e = await caught(svc.listCategoryTree(asDb()));
    expect(e).toBeInstanceOf(AppError);
    expect(e.status).toBe(500);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('10.0.0.5');
  });
});

describe('listProducts (AC-3, AC-4, AC-5, NFR-P2)', () => {
  it('NFR-P2 exactly three rpcs, all started before any resolves (one Promise.all)', async () => {
    scriptListing();
    db.hold();
    const pending = svc.listProducts(asDb(), { page: 1, pageSize: 24 });
    await new Promise((r) => setTimeout(r, 0));
    expect(db.rpcCalls.map((c) => c.fn).sort()).toEqual(['catalogue_category_counts', 'catalogue_price_range', 'catalogue_products']);
    db.release();
    await pending;
    expect(db.rpcCalls).toHaveLength(3);
  });

  it('AC-4 passes every filter; offset = (page − 1) × pageSize; facets ignore the category choice', async () => {
    scriptListing();
    await svc.listProducts(asDb(), {
      category: 'pooja-samagri',
      q: 'kumkum',
      minPricePaise: 1000,
      maxPricePaise: 50000,
      inStock: true,
      sort: 'price_asc',
      page: 3,
      pageSize: 12,
    });
    expect(norm(callsTo('catalogue_products')[0].args)).toEqual({
      p_category_slug: 'pooja-samagri',
      p_q: 'kumkum',
      p_min_price_paise: 1000,
      p_max_price_paise: 50000,
      p_in_stock_only: true,
      p_sort: 'price_asc',
      p_limit: 12,
      p_offset: 24,
    });
    expect(norm(callsTo('catalogue_category_counts')[0].args)).toEqual({
      p_q: 'kumkum',
      p_min_price_paise: 1000,
      p_max_price_paise: 50000,
      p_in_stock_only: true,
    });
    expect(norm(callsTo('catalogue_price_range')[0].args)).toEqual({ p_category_slug: 'pooja-samagri', p_q: 'kumkum' });
  });

  it('AC-5 default sort is popular without q and relevance with q', async () => {
    scriptListing();
    await svc.listProducts(asDb(), { page: 1, pageSize: 24 });
    expect(norm(callsTo('catalogue_products')[0].args)).toEqual({ p_sort: 'popular', p_limit: 24, p_offset: 0 });
    db = createFakeCatalogueDb();
    scriptListing();
    await svc.listProducts(asDb(), { q: 'diya', page: 1, pageSize: 24 });
    expect(norm(callsTo('catalogue_products')[0].args)).toMatchObject({ p_q: 'diya', p_sort: 'relevance' });
  });

  it('AC-14 maps rows to ProductCardDto (camelCase, image URL, discount floor, no extra keys)', async () => {
    scriptListing([
      productRow(1, { name_ta: 'குங்குமம்', price_paise: 179900, mrp_paise: 219900, variant_count: 3, stock_status: 'low_stock' }),
      productRow(2, { image_path: null, image_alt: null, image_width: null, image_height: null, price_paise: 2000, mrp_paise: 2000 }),
      productRow(3, { image_path: `products/${UUID}/front.webp`, image_width: 1200, image_height: 900, stock_status: 'out_of_stock' }),
    ]);
    const { items } = await svc.listProducts(asDb(), { page: 1, pageSize: 24 });
    for (const card of items) expect(Object.keys(card).sort()).toEqual(CARD_KEYS);
    expect(items[0]).toEqual({
      id: id(1),
      slug: 'fx-product-1',
      name: 'Product 1',
      nameTa: 'குங்குமம்',
      category: { slug: 'pooja-samagri', name: 'Pooja Samagri' },
      pricePaise: 179900,
      mrpPaise: 219900,
      discountPercent: 18,
      variantCount: 3,
      stockStatus: 'low_stock',
      image: { url: '/catalogue-placeholders/product-1.svg', alt: 'Product 1 photo', width: 800, height: 800 },
    });
    expect(items[1]).toMatchObject({ image: null, discountPercent: null, pricePaise: 2000, mrpPaise: 2000 });
    expect(items[2]).toMatchObject({
      stockStatus: 'out_of_stock',
      image: { url: `${SUPABASE_URL}/storage/v1/object/public/product-images/products/${UUID}/front.webp`, width: 1200, height: 900 },
    });
  });

  it('AC-3 meta: page, pageSize, total from total_count, totalPages, facets in row order', async () => {
    scriptListing([productRow(25, { total_count: 26 }), productRow(26, { total_count: 26 })]);
    const { meta } = await svc.listProducts(asDb(), { category: 'pooja-samagri', page: 2, pageSize: 24 });
    expect(meta).toEqual({
      page: 2,
      pageSize: 24,
      total: 26,
      totalPages: 2,
      facets: {
        categories: [
          { slug: 'lamps-diyas', name: 'Lamps & Diyas', parentSlug: null, count: 5 },
          { slug: 'pooja-samagri', name: 'Pooja Samagri', parentSlug: null, count: 26 },
          { slug: 'pooja-gifts', name: 'Pooja Gifts', parentSlug: null, count: 0 },
          { slug: 'brass-lamps', name: 'Brass Lamps', parentSlug: 'lamps-diyas', count: 2 },
          { slug: 'clay-diyas', name: 'Clay Diyas', parentSlug: 'lamps-diyas', count: 2 },
        ],
        price: { minPaise: 2000, maxPaise: 500000 },
      },
    });
  });

  it('AC-9 no matches on page 1 → items [], total 0, totalPages 0, price bounds null', async () => {
    db.respond('catalogue_products', { data: [], error: null });
    db.respond('catalogue_category_counts', { data: CATEGORY_ROWS.map((r) => ({ ...r, product_count: 0 })), error: null });
    db.respond('catalogue_price_range', { data: [{ min_price_paise: null, max_price_paise: null }], error: null });
    const { items, meta } = await svc.listProducts(asDb(), { q: 'zzzz', page: 1, pageSize: 24 });
    expect(items).toEqual([]);
    expect(meta).toMatchObject({ page: 1, pageSize: 24, total: 0, totalPages: 0, facets: { price: { minPaise: null, maxPaise: null } } });
  });

  it('C5 a page past the last → items [] and the requested page (no error, no clamp)', async () => {
    scriptListing([]);
    const { items, meta } = await svc.listProducts(asDb(), { page: 9, pageSize: 24 });
    expect(items).toEqual([]);
    expect(meta.page).toBe(9);
  });

  it('AC-15 CATEGORY_NOT_FOUND → AppError NOT_FOUND 404', async () => {
    scriptListing();
    db.respond('catalogue_products', { data: null, error: pgError('P0001', 'CATEGORY_NOT_FOUND') });
    const e = await caught(svc.listProducts(asDb(), { category: 'no-such-category', page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('NOT_FOUND');
    expect(e.status).toBe(404);
    expect(e.message).toBe(messages.api.errors.notFound);
  });

  it('AC-15 a 22023 from the read function → AppError VALIDATION_FAILED 400', async () => {
    scriptListing();
    db.respond('catalogue_products', { data: null, error: pgError('22023', 'INVALID_QUERY') });
    const e = await caught(svc.listProducts(asDb(), { q: 'x'.repeat(2), page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
  });

  it('NFR-S6 a failing facet query fails the listing with an AppError (no partial result, no raw text)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    scriptListing();
    db.respond('catalogue_price_range', { data: null, error: pgError('XX000', 'boom at host 10.0.0.5') });
    const e = await caught(svc.listProducts(asDb(), { page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(e.status).toBe(500);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('10.0.0.5');
  });
});

describe('listNewArrivals (AC-2, C8)', () => {
  it('AC-2 one rpc: newest, limit 8, offset 0, no filters', async () => {
    db.respond('catalogue_products', { data: [productRow(1), productRow(2)], error: null });
    const items = await svc.listNewArrivals(asDb());
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(['catalogue_products']);
    expect(norm(db.rpcCalls[0].args)).toEqual({ p_sort: 'newest', p_limit: 8, p_offset: 0 });
    expect(items.map((i) => i.slug)).toEqual(['fx-product-1', 'fx-product-2']);
    for (const card of items) expect(Object.keys(card).sort()).toEqual(CARD_KEYS);
  });

  it('AC-2 a custom limit is passed through', async () => {
    db.respond('catalogue_products', { data: [], error: null });
    await svc.listNewArrivals(asDb(), 4);
    expect(norm(db.rpcCalls[0].args)).toEqual({ p_sort: 'newest', p_limit: 4, p_offset: 0 });
  });
});

describe('getProductBySlug (AC-10, AC-12, C7)', () => {
  it('AC-10 one rpc with p_slug; maps to ProductDetailDto with breadcrumb [parent, category]', async () => {
    db.respond('catalogue_product', { data: DETAIL, error: null });
    const p = await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    expect(db.rpcCalls).toEqual([{ fn: 'catalogue_product', args: { p_slug: 'brass-kuthu-vilakku' } }]);
    expect(p).not.toBeNull();
    expect(Object.keys(p!).sort()).toEqual(DETAIL_KEYS);
    expect(p).toMatchObject({
      id: id(1),
      slug: 'brass-kuthu-vilakku',
      name: 'Brass Kuthu Vilakku',
      nameTa: 'பித்தளை குத்து விளக்கு',
      description: 'A traditional lamp.',
      specifications: DETAIL.specifications,
      breadcrumb: [
        { slug: 'lamps-diyas', name: 'Lamps & Diyas' },
        { slug: 'brass-lamps', name: 'Brass Lamps' },
      ],
    });
    expect(p!.images).toEqual([
      { url: '/catalogue-placeholders/kuthu-vilakku-1.svg', alt: 'Brass kuthu vilakku, front', width: 800, height: 800 },
      { url: `${SUPABASE_URL}/storage/v1/object/public/product-images/products/${UUID}/side.webp`, alt: 'Brass kuthu vilakku, side', width: 1200, height: 900 },
    ]);
  });

  it('AC-10 variants in returned order with camelCase keys and discount floor (0 → null)', async () => {
    db.respond('catalogue_product', { data: DETAIL, error: null });
    const p = await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    for (const v of p!.variants) expect(Object.keys(v).sort()).toEqual(VARIANT_KEYS);
    expect(p!.variants).toEqual([
      { id: id(11), sku: 'LMP-KUTHU-6IN', label: '6 inch', labelTa: null, pricePaise: 89900, mrpPaise: 99900, discountPercent: 10, weightGrams: 600, stockStatus: 'out_of_stock' },
      { id: id(12), sku: 'LMP-KUTHU-9IN', label: '9 inch', labelTa: null, pricePaise: 129900, mrpPaise: 129900, discountPercent: null, weightGrams: null, stockStatus: 'low_stock' },
      { id: id(13), sku: 'LMP-KUTHU-12IN', label: '12 inch', labelTa: '12 அங்குலம்', pricePaise: 179900, mrpPaise: 219900, discountPercent: 18, weightGrams: 1200, stockStatus: 'in_stock' },
    ]);
  });

  it('AC-10 a category without a parent → breadcrumb of one', async () => {
    db.respond('catalogue_product', { data: { ...DETAIL, parent_category: null, category: { id: id(102), slug: 'pooja-samagri', name: 'Pooja Samagri' } }, error: null });
    const p = await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    expect(p!.breadcrumb).toEqual([{ slug: 'pooja-samagri', name: 'Pooja Samagri' }]);
  });

  it('AC-10 no images, no description, no specifications → [], null, []', async () => {
    db.respond('catalogue_product', { data: { ...DETAIL, images: [], description: null, specifications: [] }, error: null });
    const p = await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    expect(p).toMatchObject({ images: [], description: null, specifications: [] });
  });

  it('C7 default variant = first not out of stock (low_stock counts) when no SKU is asked', async () => {
    db.respond('catalogue_product', { data: DETAIL, error: null });
    expect((await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku'))!.defaultVariantId).toBe(id(12));
  });

  it('C7 a valid active ?variant=<SKU> wins, even when that variant is out of stock', async () => {
    db.respond('catalogue_product', { data: DETAIL, error: null });
    expect((await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku', 'LMP-KUTHU-12IN'))!.defaultVariantId).toBe(id(13));
    expect((await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku', 'LMP-KUTHU-6IN'))!.defaultVariantId).toBe(id(11));
  });

  it('C7 an unknown SKU is ignored (rule applies, no error)', async () => {
    db.respond('catalogue_product', { data: DETAIL, error: null });
    expect((await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku', 'NOPE-NOPE-1'))!.defaultVariantId).toBe(id(12));
  });

  it('C7 every variant out of stock → the first', async () => {
    const variants = DETAIL.variants.map((v) => ({ ...v, stock_status: 'out_of_stock' }));
    db.respond('catalogue_product', { data: { ...DETAIL, variants }, error: null });
    expect((await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku'))!.defaultVariantId).toBe(id(11));
  });

  it('AC-12 not visible (rpc returns null) → null', async () => {
    db.respond('catalogue_product', { data: null, error: null });
    expect(await svc.getProductBySlug(asDb(), 'fx-inactive-product')).toBeNull();
  });

  it('NFR-S6 a DB error → AppError, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_product', { data: null, error: pgError('XX000', 'secret 10.0.0.5') });
    const e = await caught(svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku'));
    expect(e).toBeInstanceOf(AppError);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('10.0.0.5');
  });
});

describe('AC-13 no stock numbers in any DTO, even if a row carried them', () => {
  const leaky = { on_hand: 7, reserved: 2, available: 5, low_stock_threshold: 5 };

  it('AC-13 listProducts / listNewArrivals cards', async () => {
    scriptListing([{ ...productRow(1), ...leaky } as ProductRow]);
    const out = await svc.listProducts(asDb(), { page: 1, pageSize: 24 });
    expect(JSON.stringify(out)).not.toMatch(STOCK_KEYS);
    db = createFakeCatalogueDb();
    db.respond('catalogue_products', { data: [{ ...productRow(1), ...leaky }], error: null });
    expect(JSON.stringify(await svc.listNewArrivals(asDb()))).not.toMatch(STOCK_KEYS);
  });

  it('AC-13 listCategoryTree', async () => {
    db.respond('catalogue_category_counts', { data: CATEGORY_ROWS.map((r) => ({ ...r, ...leaky })), error: null });
    expect(JSON.stringify(await svc.listCategoryTree(asDb()))).not.toMatch(STOCK_KEYS);
  });

  it('AC-13 getProductBySlug (product and variants)', async () => {
    db.respond('catalogue_product', { data: { ...DETAIL, ...leaky, variants: DETAIL.variants.map((v) => ({ ...v, ...leaky })) }, error: null });
    const p = await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    expect(JSON.stringify(p)).not.toMatch(STOCK_KEYS);
  });
});

describe('FR-1 reads only through the read functions', () => {
  it('FR-1 the service never touches tables, sessions or stock functions', async () => {
    scriptListing();
    db.respond('catalogue_product', { data: DETAIL, error: null });
    await svc.listCategoryTree(asDb());
    await svc.listProducts(asDb(), { page: 1, pageSize: 24 });
    await svc.listNewArrivals(asDb());
    await svc.getProductBySlug(asDb(), 'brass-kuthu-vilakku');
    const fns = new Set(db.rpcCalls.map((c) => c.fn));
    expect([...fns].sort()).toEqual(['catalogue_category_counts', 'catalogue_price_range', 'catalogue_product', 'catalogue_products']);
  });
});
