// Request-scoped loaders for the 04a pooja pages (spec Part A FR-1, FR-2, AC-21, AC-22; NFR-S5 per request). Reads go
// through the public kit service with the anon, cookie-less client; React cache shares one read between the page and
// its metadata.
import 'server-only';
import { cache } from 'react';
import { Slug } from '@/lib/validation/catalogue';
import { parsePoojaListParams, type ListPoojasQuery, type PageParams, type PoojaTypeDto } from '@/lib/validation/kits';
import { getPoojaBySlug, listPoojaTypes, listPoojas } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

/** Active pooja types with a visible pooja (the chips), once per request. */
export const getPoojaTypesForRequest = cache(() => listPoojaTypes(createPublicClient()));

/** Unknown, inactive or malformed slug → null (404). */
export const getPoojaForRequest = cache(async (slug: string) => {
  if (!Slug.safeParse(slug).success) return null;
  return getPoojaBySlug(createPublicClient(), slug);
});

/** ?type= counts only when it names one of the chips; anything else is ignored (Part B §4). */
export async function poojaListState(params: PageParams): Promise<{ q: ListPoojasQuery; types: PoojaTypeDto[]; type: PoojaTypeDto | null }> {
  const parsed = parsePoojaListParams(params);
  const types = await getPoojaTypesForRequest();
  const type = parsed.type === undefined ? null : (types.find((t) => t.slug === parsed.type) ?? null);
  const q: ListPoojasQuery = { page: parsed.page, pageSize: parsed.pageSize };
  if (type) q.type = type.slug;
  return { q, types, type };
}

/** The pooja list; a page past the last shows the last page (Part B §1 URL state). */
export async function loadPoojaList(q: ListPoojasQuery) {
  const db = createPublicClient();
  const result = await listPoojas(db, q);
  if (result.items.length === 0 && result.meta.totalPages > 0 && q.page > result.meta.totalPages) {
    return listPoojas(db, { ...q, page: result.meta.totalPages });
  }
  return result;
}
