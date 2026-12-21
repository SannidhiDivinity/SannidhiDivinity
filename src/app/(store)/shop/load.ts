// Shared server loader for /shop and /shop/<category> (plan step 14). Reads go through the catalogue service
// with the anon, cookie-less client (FR-1); the category tree is the request-cached read shared with metadata.
import 'server-only';
import { parseShopParams, normaliseQuery, type ShopSearchParams } from '@/lib/catalogue/search-params';
import { Slug, type CategoryDto } from '@/lib/validation/catalogue';
import { getCategoryTreeForRequest, listProducts } from '@/server/services/catalogue';
import { createPublicClient } from '@/server/supabase/public';
import type { ListingViewProps } from '@/components/catalogue/listing-view';

export type CategoryMatch = { category: CategoryDto; parent: CategoryDto | null };

/** A visible category (top-level or sub-category) by slug; null for unknown, inactive or malformed slugs. */
export async function findCategory(slug: string): Promise<CategoryMatch | null> {
  if (!Slug.safeParse(slug).success) return null;
  const tree = await getCategoryTreeForRequest();
  for (const top of tree) {
    if (top.slug === slug) return { category: top, parent: null };
    const child = top.children.find((ch) => ch.slug === slug);
    if (child) return { category: child, parent: top };
  }
  return null;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The search text as typed, for the header search field. */
export function rawQuery(params: ShopSearchParams): string {
  return first(params.q) ?? '';
}

/** The search text as shown in titles (trimmed, capped at 100, C6), or undefined. */
export function shownQuery(params: ShopSearchParams): string | undefined {
  return normaliseQuery(first(params.q));
}

export async function loadListing(params: ShopSearchParams, match: CategoryMatch | null): Promise<ListingViewProps> {
  const state = parseShopParams(params, match?.category.slug);
  const [tree, result] = await Promise.all([getCategoryTreeForRequest(), listProducts(createPublicClient(), state)]);
  const rawQ = first(params.q)?.trim() ?? '';
  return {
    state,
    category: match?.category ?? null,
    parent: match?.parent ?? null,
    items: result.items,
    meta: result.meta,
    topCategories: tree,
    tooShort: rawQ.length === 1,
  };
}
