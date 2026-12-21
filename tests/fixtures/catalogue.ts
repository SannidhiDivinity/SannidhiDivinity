// Fixture catalogue contract (02-catalogue-inventory, spec Part A §6.1 + C11/C13, plan step 7).
// Tester-owned literal expectations. The builder writes the rows in supabase/seed.sql to satisfy these;
// tests import THIS file, never src/ (same rule as 01's role matrix). supabase/tests/17_fixture_contract
// repeats the same literals in SQL (pgTAP cannot import TS); keep the two in step.
//
// Seed rules the builder must follow (checked by 17_ and tests/db/seed-idempotency.test.ts):
// - Plain SQL only (no psql meta-commands such as \set or \i): the DBM test runs it through `pg`.
// - Fixed UUIDs, every insert `on conflict (id) do nothing`; a second run inserts 0 rows, 0 movements.
// - Stock only via private.receive_stock_core(variant, qty, 'fixture seed', 'seed:fixture-v1',
//   'seed-fixture-v1-<SKU>'); one reserve via public.reserve_stock(..., 'seed:fixture-v1',
//   'seed-fixture-v1-reserve') on RESERVED_SKU. stock_ledger_drift() returns 0 rows.
// - created_at set explicitly, one day apart (distinct for every product).
// - Invented names only; images are `fixtures/<name>.svg` (800 × 800) with a committed file at
//   public/catalogue-placeholders/<name>.svg. No slug starts with `tst-` (reserved for test rows).
//
// Only the e2e storefront specs (dev/staging, untagged) may import this file; `@smoke` tests must not
// (prod has no fixture catalogue; enforced by tests/unit/ci/smoke-tags.test.ts from step 13).

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type FixtureCategory = { slug: string; name: string; parent?: string };

/** Visible top-level categories, in rail order (sort_order, then name). */
export const TOP_LEVEL_CATEGORIES: readonly FixtureCategory[] = [
  { slug: 'lamps-diyas', name: 'Lamps & Diyas' },
  { slug: 'idols-murtis', name: 'Idols & Murtis' },
  { slug: 'pooja-utensils', name: 'Pooja Utensils' },
  { slug: 'pooja-samagri', name: 'Pooja Samagri' },
  { slug: 'incense-fragrances', name: 'Incense & Fragrances' },
  { slug: 'books-slokas', name: 'Books & Slokas' },
  { slug: 'flowers-garlands', name: 'Flowers & Garlands' },
  { slug: 'pooja-gifts', name: 'Pooja Gifts' },
] as const;

/** Visible sub-categories, in sort order under their parent. */
export const SUB_CATEGORIES: readonly FixtureCategory[] = [
  { slug: 'brass-lamps', name: 'Brass Lamps', parent: 'lamps-diyas' },
  { slug: 'clay-diyas', name: 'Clay Diyas', parent: 'lamps-diyas' },
] as const;

/** Inactive category holding one active product: never visible anywhere (AC-1, AC-7, AC-12). */
export const HIDDEN_CATEGORY = { slug: 'seasonal', name: 'Seasonal', product: 'fx-hidden-seasonal' } as const;

/** C13: a visible category with no products (empty state). */
export const EMPTY_CATEGORY = 'pooja-gifts';

/** Visible products per category, rolled up (a top-level count includes its sub-categories). */
export const VISIBLE_COUNTS: Readonly<Record<string, number>> = {
  'lamps-diyas': 5,
  'brass-lamps': 2,
  'clay-diyas': 2,
  'idols-murtis': 2,
  'pooja-utensils': 2,
  'pooja-samagri': 26,
  'incense-fragrances': 2,
  'books-slokas': 2,
  'flowers-garlands': 1,
  'pooja-gifts': 0,
};

/** Every visible product (sum of the top-level counts). */
export const VISIBLE_PRODUCT_COUNT = 40;
export const PAGE_SIZE = 24;
/** `pooja-samagri` has 26 visible products: page 2 shows 2. */
export const PAGINATED_CATEGORY = { slug: 'pooja-samagri', total: 26, page2Count: 2 } as const;

/** Product rows that exist but must never be visible (AC-12 404s). */
export const INVISIBLE_PRODUCTS = {
  inactive: 'fx-inactive-product',
  noActiveVariant: 'fx-no-active-variant',
  hiddenCategory: 'fx-hidden-seasonal',
} as const;

export type FixtureVariant = {
  sku: string;
  label: string;
  pricePaise: number;
  mrpPaise: number;
  status: StockStatus;
};

/** Search anchor and gallery product (AC-8, AC-10, AC-11, A11Y-7, A11Y-10 with C11 = 3 images). */
export const KUTHU_VILAKKU = {
  slug: 'brass-kuthu-vilakku',
  name: 'Brass Kuthu Vilakku',
  nameTa: 'பித்தளை குத்து விளக்கு',
  category: 'brass-lamps',
  parentCategory: 'lamps-diyas',
  imageCount: 3,
  // in sort order; the default variant (C7) is the first not out of stock: 6 inch
  variants: [
    { sku: 'LMP-KUTHU-6IN', label: '6 inch', pricePaise: 89900, mrpPaise: 99900, status: 'in_stock' },
    { sku: 'LMP-KUTHU-9IN', label: '9 inch', pricePaise: 129900, mrpPaise: 149900, status: 'out_of_stock' },
    { sku: 'LMP-KUTHU-12IN', label: '12 inch', pricePaise: 179900, mrpPaise: 219900, status: 'in_stock' },
  ] as readonly FixtureVariant[],
  /** 12 inch: floor((2199 − 1799) × 100 / 2199) = 18 */
  percentOff12In: 18,
  specifications: [
    { label: 'Material', value: 'Brass' },
    { label: 'Height', value: '12 inch' },
    { label: 'Weight', value: 'Approx. 1.2 kg' },
  ],
} as const;

/** Single-variant product with a Tamil name (AC-8 anchor, Tamil substring search). */
export const KUMKUM = {
  slug: 'kumkum-100g',
  name: 'Kumkum (100 g)',
  nameTa: 'குங்குமம்',
  category: 'pooja-samagri',
  sku: 'SAM-KUM-100G',
} as const;

export const CAMPHOR = {
  slug: 'camphor-pachai-karpooram',
  name: 'Camphor (Pachai Karpooram)',
  nameTa: 'பச்சை கற்பூரம்',
  category: 'pooja-samagri',
} as const;

/** SKU-prefix anchor; also the one variant with reserved > 0 (seed reserve). Stays in stock. */
export const TURMERIC = {
  slug: 'turmeric-powder',
  name: 'Turmeric Powder',
  category: 'pooja-samagri',
  sku: 'SAM-TUR-100G',
  pricePaise: 4900,
  mrpPaise: 6000,
  status: 'in_stock' as StockStatus,
} as const;
export const RESERVED_SKU = TURMERIC.sku;
export const RESERVE_IDEMPOTENCY_KEY = 'seed-fixture-v1-reserve';

/** Cheapest variant in the catalogue; MRP = price, so no "% off" (AC-2, AC-10). */
export const NO_DISCOUNT = { slug: 'cotton-wicks', sku: 'SAM-WICK-100', pricePaise: 2000, mrpPaise: 2000 } as const;

/** C13: low-stock boundary. low_stock_threshold 5 on both. */
export const LOW_STOCK_BOUNDARY = {
  slug: 'pure-cow-ghee',
  atThreshold: { sku: 'SAM-GHEE-200ML', available: 5, threshold: 5, status: 'low_stock' as StockStatus },
  aboveThreshold: { sku: 'SAM-GHEE-500ML', available: 6, threshold: 5, status: 'in_stock' as StockStatus },
} as const;

/** C13: visible product with no images ("Image coming soon"). */
export const NO_IMAGE_PRODUCT = 'chandanam-paste';

/** A product whose every active variant is out of stock. */
export const OUT_OF_STOCK_PRODUCT = 'brass-panchapatra';

/** Catalogue-wide price bounds of active variants on visible products (₹20 – ₹5,000). */
export const PRICE_BOUNDS = { minPaise: 2000, maxPaise: 500000 } as const;

/** Search checks (AC-8, C13). Each query must return the product slug. */
export const SEARCH_ANCHORS: readonly { q: string; slug: string }[] = [
  { q: 'kumkum', slug: KUMKUM.slug },
  { q: 'camphr', slug: CAMPHOR.slug },
  { q: 'kutu vilakku', slug: KUTHU_VILAKKU.slug },
  { q: 'kuthu vilaku', slug: KUTHU_VILAKKU.slug },
  { q: 'SAM-TUR', slug: TURMERIC.slug },
  { q: 'sam-tur', slug: TURMERIC.slug },
  { q: 'குங்குமம்', slug: KUMKUM.slug },
];

/** At least this many visible products in each status (product status = best active variant). */
export const MIN_PRODUCTS_PER_STATUS = 3;
/** At least this many visible products carry a Tamil name. */
export const MIN_TAMIL_NAMES = 3;
/** Home "New arrivals" (C8): first 8 of sort=newest. The 8 newest by raw created_at include an out-of-stock product (17_), which AC-5 sorts after every in/low-stock product, so it is never on the home grid. */
export const NEW_ARRIVALS_LIMIT = 8;

/** Seed ledger conventions. */
export const SEED_LEDGER = {
  reason: 'fixture seed',
  reference: 'seed:fixture-v1',
  keyPrefix: 'seed-fixture-v1-',
} as const;

/** Tables the fixture seed writes (also the AC-32 growth-guard set). */
export const CATALOGUE_TABLES = [
  'categories',
  'products',
  'product_variants',
  'product_images',
  'inventory_levels',
  'stock_movements',
] as const;
