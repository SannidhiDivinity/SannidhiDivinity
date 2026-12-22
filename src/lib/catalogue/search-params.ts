// Storefront URL state for /shop and /shop/<category> (spec Part A §5.2 "Storefront URL params"; C2–C6). Pure.
// The storefront uses human-friendly names (q, min/max in whole rupees, in_stock=1, sort, page); the API keeps
// ListProductsQuery names. Parsing is lenient: each field on its own, an invalid value is treated as absent.
import {
  CATALOGUE_SORTS,
  MAX_OFFSET,
  PAGE_SIZE,
  Paise,
  Q_MAX,
  Q_MIN,
  Slug,
  type CatalogueSort,
  type ListProductsQuery,
} from '@/lib/validation/catalogue';

export type ShopSearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Whole rupees ("^\d+$") → paise, within the API's Paise bounds; anything else → undefined. */
function rupeesToPaise(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d+$/.test(raw)) return undefined;
  const parsed = Paise.safeParse(Number(raw) * 100);
  return parsed.success ? parsed.data : undefined;
}

/** Trimmed q of 2–100 characters (longer text is capped at 100, C6); shorter → undefined. */
export function normaliseQuery(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const q = raw.trim().slice(0, Q_MAX).trim();
  return q.length >= Q_MIN ? q : undefined;
}

function isSort(v: string | undefined): v is CatalogueSort {
  return v !== undefined && (CATALOGUE_SORTS as readonly string[]).includes(v);
}

function parsePage(raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw)) return 1;
  const page = Number(raw);
  return page >= 1 && (page - 1) * PAGE_SIZE <= MAX_OFFSET ? page : 1;
}

export function parseShopParams(params: ShopSearchParams, category?: string): ListProductsQuery {
  const out: ListProductsQuery = { page: parsePage(first(params.page)), pageSize: PAGE_SIZE };

  if (category !== undefined && Slug.safeParse(category).success) out.category = category;

  const q = normaliseQuery(first(params.q));
  if (q !== undefined) out.q = q;

  const min = rupeesToPaise(first(params.min));
  const max = rupeesToPaise(first(params.max));
  if (!(min !== undefined && max !== undefined && min > max)) {
    if (min !== undefined) out.minPricePaise = min;
    if (max !== undefined) out.maxPricePaise = max;
  }

  if (first(params.in_stock) === '1') out.inStock = true;

  const sort = first(params.sort);
  if (isSort(sort) && (sort !== 'relevance' || q !== undefined)) out.sort = sort;

  return out;
}

/** The sort used when none is chosen: relevance with a search, else popular. */
export function defaultSort(q: string | undefined): CatalogueSort {
  return q ? 'relevance' : 'popular';
}

export function toShopHref(state: Partial<ListProductsQuery>, patch?: Partial<ListProductsQuery>): string {
  const s: Partial<ListProductsQuery> = { ...state, ...patch };
  if (patch && Object.keys(patch).some((k) => k !== 'page')) s.page = 1;

  const params = new URLSearchParams();
  if (s.q) params.set('q', s.q);
  if (s.minPricePaise !== undefined) params.set('min', String(Math.floor(s.minPricePaise / 100)));
  if (s.maxPricePaise !== undefined) params.set('max', String(Math.floor(s.maxPricePaise / 100)));
  if (s.inStock) params.set('in_stock', '1');
  if (s.sort && s.sort !== defaultSort(s.q)) params.set('sort', s.sort);
  if (s.page !== undefined && s.page > 1) params.set('page', String(s.page));

  const path = s.category ? `/shop/${s.category}` : '/shop';
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
