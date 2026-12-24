// Request-scoped loaders for the 04a kit pages (spec Part A FR-1, FR-2, AC-23, AC-24; NFR-S5 per request). Reads go
// through the public kit service with the anon, cookie-less client; React cache shares one read between the page and
// its metadata.
import 'server-only';
import { cache } from 'react';
import { Slug } from '@/lib/validation/catalogue';
import type { ListKitsQuery } from '@/lib/validation/kits';
import { getKitBySlug, listKits } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

/** Unknown, inactive, tierless kit or malformed slug → null (404). */
export const getKitForRequest = cache(async (slug: string, tier: string | undefined) => {
  if (!Slug.safeParse(slug).success) return null;
  return getKitBySlug(createPublicClient(), slug, tier);
});

/** The kit list; a page past the last shows the last page (Part B §1 URL state). */
export async function loadKitList(q: ListKitsQuery) {
  const db = createPublicClient();
  const result = await listKits(db, q);
  if (result.items.length === 0 && result.meta.totalPages > 0 && q.page > result.meta.totalPages) {
    return listKits(db, { ...q, page: result.meta.totalPages });
  }
  return result;
}
