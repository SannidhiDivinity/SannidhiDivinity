// GET /api/v1/kits (04a spec Part A AC-25, AC-23, §5.3): active kits as cards, admin order, out of stock last.
// Public and read-only: anon cookie-less client, CDN-cacheable 60 s. Only GET is exported, so Next answers 405 otherwise.
import { ListKitsQuery } from '@/lib/validation/kits';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { listKits } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (req: Request) => {
  const query = parsePublic(ListKitsQuery, Object.fromEntries(new URL(req.url).searchParams));
  const { items, meta } = await listKits(createPublicClient(), query);
  return publicJson({ data: items, meta });
});
