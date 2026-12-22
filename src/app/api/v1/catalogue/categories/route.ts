// GET /api/v1/catalogue/categories (spec Part A §5.2, AC-14): visible category tree with rolled-up counts.
// Public and read-only: anon cookie-less client, CDN-cacheable. Only GET is exported, so Next answers 405 otherwise.
import { publicGet, publicJson } from '@/server/http/public-get';
import { listCategoryTree } from '@/server/services/catalogue';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async () => {
  const data = await listCategoryTree(createPublicClient());
  return publicJson({ data });
});
