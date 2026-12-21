// Catalogue domain service (spec Part A §5.2 DTOs, §5.3; FR-1–FR-3, FR-9, NFR-P2, AC-13, C7, C8).
// Reads go only through the four SECURITY DEFINER read functions (rpc); never .from() and never stock functions.
// Every function takes the Db so tests can pass a fake. DTOs are built field by field, so a stock number in a
// row (on_hand, reserved, available, low_stock_threshold) can never reach a client (AC-13).
import 'server-only';
import { cache } from 'react';
import { discountPercent } from '@/lib/catalogue/money';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { defaultSort } from '@/lib/catalogue/search-params';
import { supabaseUrl } from '@/lib/supabase/env';
import type {
  CategoryDto,
  FacetCategory,
  ImageDto,
  ListMeta,
  ListProductsQuery,
  ProductCardDto,
  ProductDetailDto,
  StockStatus,
  VariantDto,
} from '@/lib/validation/catalogue';
import { fromPostgrest, type PostgrestLikeError } from '@/server/http/errors';
import { createPublicClient, type PublicDb } from '@/server/supabase/public';

/** The only part of the Supabase client the service uses. */
type RpcResult = { data: unknown; error: PostgrestLikeError | null };
export type CatalogueDb = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult> };

type ProductRow = {
  product_id: string;
  slug: string;
  name: string;
  name_ta: string | null;
  category_slug: string;
  category_name: string;
  price_paise: number;
  mrp_paise: number;
  variant_count: number;
  stock_status: StockStatus;
  image_path: string | null;
  image_alt: string | null;
  image_width: number | null;
  image_height: number | null;
  total_count: number;
};

type CategoryCountRow = {
  category_id: string;
  parent_id: string | null;
  slug: string;
  name: string;
  name_ta: string | null;
  image_path: string | null;
  sort_order: number;
  product_count: number;
};

type PriceRangeRow = { min_price_paise: number | null; max_price_paise: number | null };

type DetailJson = {
  id: string;
  slug: string;
  name: string;
  name_ta: string | null;
  description: string | null;
  specifications: { label: string; value: string }[] | null;
  category: { slug: string; name: string };
  parent_category: { slug: string; name: string } | null;
  images: { path: string; alt: string; width: number; height: number }[] | null;
  variants:
    | {
        id: string;
        sku: string;
        label: string;
        label_ta: string | null;
        price_paise: number;
        mrp_paise: number;
        weight_grams: number | null;
        stock_status: StockStatus;
      }[]
    | null;
};

function asDb(db: PublicDb | CatalogueDb): CatalogueDb {
  return db as unknown as CatalogueDb;
}

/** Drops absent values so rpc() sends only the filters that are set (the SQL defaults apply otherwise). */
function args(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
}

async function call<T>(db: CatalogueDb, fn: string, a?: Record<string, unknown>): Promise<T> {
  const { data, error } = await (a === undefined ? db.rpc(fn) : db.rpc(fn, a));
  if (error) throw fromPostgrest(error);
  return data as T;
}

function imageUrl(path: string): string {
  return catalogueImageUrl(path, supabaseUrl() ?? '');
}

function toCard(r: ProductRow): ProductCardDto {
  const image: ImageDto | null =
    r.image_path === null
      ? null
      : { url: imageUrl(r.image_path), alt: r.image_alt ?? '', width: r.image_width ?? 0, height: r.image_height ?? 0 };
  return {
    id: r.product_id,
    slug: r.slug,
    name: r.name,
    nameTa: r.name_ta,
    category: { slug: r.category_slug, name: r.category_name },
    pricePaise: r.price_paise,
    mrpPaise: r.mrp_paise,
    discountPercent: discountPercent(r.price_paise, r.mrp_paise),
    variantCount: r.variant_count,
    stockStatus: r.stock_status,
    image,
  };
}

function toCategory(r: CategoryCountRow, children: CategoryDto[]): CategoryDto {
  return {
    id: r.category_id,
    slug: r.slug,
    name: r.name,
    nameTa: r.name_ta,
    imageUrl: r.image_path === null ? null : imageUrl(r.image_path),
    productCount: r.product_count,
    children,
  };
}

export async function listCategoryTree(db: PublicDb | CatalogueDb): Promise<CategoryDto[]> {
  const rows = (await call<CategoryCountRow[] | null>(asDb(db), 'catalogue_category_counts')) ?? [];
  return rows
    .filter((r) => r.parent_id === null)
    .map((top) =>
      toCategory(
        top,
        rows.filter((r) => r.parent_id === top.category_id).map((child) => toCategory(child, [])),
      ),
    );
}

export async function listProducts(
  db: PublicDb | CatalogueDb,
  q: ListProductsQuery,
): Promise<{ items: ProductCardDto[]; meta: ListMeta }> {
  const d = asDb(db);
  const filters = {
    p_q: q.q,
    p_min_price_paise: q.minPricePaise,
    p_max_price_paise: q.maxPricePaise,
    p_in_stock_only: q.inStock === true ? true : undefined,
  };
  // NFR-P2: the three reads start together.
  const [rows, counts, range] = await Promise.all([
    call<ProductRow[] | null>(
      d,
      'catalogue_products',
      args({
        p_category_slug: q.category,
        ...filters,
        p_sort: q.sort ?? defaultSort(q.q),
        p_limit: q.pageSize,
        p_offset: (q.page - 1) * q.pageSize,
      }),
    ),
    call<CategoryCountRow[] | null>(d, 'catalogue_category_counts', args(filters)), // AC-4: no category
    call<PriceRangeRow[] | PriceRangeRow | null>(d, 'catalogue_price_range', args({ p_category_slug: q.category, p_q: q.q })),
  ]);

  const items = (rows ?? []).map(toCard);
  let total = rows && rows.length > 0 ? Number(rows[0].total_count) : 0;
  if (items.length === 0 && q.page > 1) {
    // C5/AC-6: a page past the last stays empty, but meta reports the real total of the same filtered set.
    const first = await call<ProductRow[] | null>(
      d,
      'catalogue_products',
      args({ p_category_slug: q.category, ...filters, p_sort: q.sort ?? defaultSort(q.q), p_limit: 1, p_offset: 0 }),
    );
    total = first && first.length > 0 ? Number(first[0].total_count) : 0;
  }
  const countRows = counts ?? [];
  const slugById = new Map(countRows.map((r) => [r.category_id, r.slug]));
  const categories: FacetCategory[] = countRows.map((r) => ({
    slug: r.slug,
    name: r.name,
    parentSlug: r.parent_id === null ? null : (slugById.get(r.parent_id) ?? null),
    count: r.product_count,
  }));
  const priceRow = Array.isArray(range) ? range[0] : range;

  return {
    items,
    meta: {
      page: q.page,
      pageSize: q.pageSize,
      total,
      totalPages: Math.ceil(total / q.pageSize),
      facets: {
        categories,
        price: { minPaise: priceRow?.min_price_paise ?? null, maxPaise: priceRow?.max_price_paise ?? null },
      },
    },
  };
}

/** Home new-arrivals rail (C8): newest visible products, no filters. */
export async function listNewArrivals(db: PublicDb | CatalogueDb, limit = 8): Promise<ProductCardDto[]> {
  const rows = await call<ProductRow[] | null>(asDb(db), 'catalogue_products', { p_sort: 'newest', p_limit: limit, p_offset: 0 });
  return (rows ?? []).map(toCard);
}

/** Product page / API detail; null when the product is unknown or not visible (caller 404s, AC-12). */
export async function getProductBySlug(
  db: PublicDb | CatalogueDb,
  slug: string,
  variantSku?: string,
): Promise<ProductDetailDto | null> {
  const p = await call<DetailJson | null>(asDb(db), 'catalogue_product', { p_slug: slug });
  if (p === null || p === undefined) return null;

  const variants: VariantDto[] = (p.variants ?? []).map((v) => ({
    id: v.id,
    sku: v.sku,
    label: v.label,
    labelTa: v.label_ta,
    pricePaise: v.price_paise,
    mrpPaise: v.mrp_paise,
    discountPercent: discountPercent(v.price_paise, v.mrp_paise),
    weightGrams: v.weight_grams,
    stockStatus: v.stock_status,
  }));
  // C7: a valid ?variant=<SKU>, else the first not out of stock (low_stock counts), else the first.
  const chosen =
    (variantSku !== undefined ? variants.find((v) => v.sku === variantSku) : undefined) ??
    variants.find((v) => v.stockStatus !== 'out_of_stock') ??
    variants[0];

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    nameTa: p.name_ta,
    description: p.description,
    specifications: (p.specifications ?? []).map((s) => ({ label: s.label, value: s.value })),
    breadcrumb: [
      ...(p.parent_category ? [{ slug: p.parent_category.slug, name: p.parent_category.name }] : []),
      { slug: p.category.slug, name: p.category.name },
    ],
    images: (p.images ?? []).map((i) => ({ url: imageUrl(i.path), alt: i.alt, width: i.width, height: i.height })),
    variants,
    defaultVariantId: chosen?.id ?? '',
  };
}

// Request-scoped, de-duplicated reads for server components: generateMetadata and the page share one rpc.
export const getCategoryTreeForRequest = cache(() => listCategoryTree(createPublicClient()));
export const getProductForRequest = cache((slug: string, variantSku?: string) =>
  getProductBySlug(createPublicClient(), slug, variantSku),
);
