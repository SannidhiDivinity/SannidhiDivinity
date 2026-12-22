// GET /api/v1/catalogue/products (spec Part A §5.2, AC-14, AC-15): listing, search, filters, facets.
// Public and read-only: anon cookie-less client, CDN-cacheable. Only GET is exported, so Next answers 405 otherwise.
import { ListProductsQuery } from '@/lib/validation/catalogue';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { listProducts } from '@/server/services/catalogue';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (req: Request) => {
  const query = parsePublic(ListProductsQuery, Object.fromEntries(new URL(req.url).searchParams));
  const { items, meta } = await listProducts(createPublicClient(), query);
  return publicJson({ data: items, meta });
});
