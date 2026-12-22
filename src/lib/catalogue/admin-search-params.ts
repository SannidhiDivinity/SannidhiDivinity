// /admin/catalogue products list URL state (03a spec Part A AC-5, §5.2 ProductListQuery, C18, C19). Pure.
// Lenient: each key is checked on its own with its ProductListQuery field schema; an invalid value drops only
// that key (never an error page), so SQL never sees a 1- or 101-character q.
import { ProductListQuery } from '@/lib/validation/admin-catalogue';

export type AdminSearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Parses `keys` from `params` with the matching field of `shape`, keeping only the valid ones. */
export function parseLenient<T extends Record<string, unknown>>(
  params: AdminSearchParams,
  shape: { [K in keyof T]: { safeParse(v: unknown): { success: true; data: T[K] } | { success: false } } },
  keys: readonly (keyof T & string)[],
): T {
  const out: Partial<T> = {};
  for (const key of keys) {
    const raw = first(params[key]);
    if (raw === undefined) continue;
    const parsed = shape[key].safeParse(raw);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as T;
}

/** Builds `path?…` in canonical `keys` order; omits absent keys and page 1; a non-page patch resets page. */
export function toListHref<T extends { page?: number }>(
  path: string,
  keys: readonly (keyof T & string)[],
  state: T,
  patch?: Partial<T>,
): string {
  const s: Partial<T> = { ...state, ...patch };
  if (patch && Object.keys(patch).some((k) => k !== 'page')) delete s.page;

  const params = new URLSearchParams();
  for (const key of keys) {
    const v = s[key];
    if (v === undefined || v === null || v === '') continue;
    if (key === 'page' && v === 1) continue;
    params.set(key, String(v));
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

const PRODUCT_LIST_KEYS = ['q', 'category', 'status', 'stock', 'page'] as const;

export function parseProductListParams(params: AdminSearchParams): ProductListQuery {
  return parseLenient<ProductListQuery>(params, ProductListQuery.shape, PRODUCT_LIST_KEYS);
}

export function toProductListHref(state: ProductListQuery, patch?: Partial<ProductListQuery>): string {
  return toListHref<ProductListQuery>('/admin/catalogue', PRODUCT_LIST_KEYS, state, patch);
}
