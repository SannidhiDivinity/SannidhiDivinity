// GET /api/v1/poojas?type= (04a spec Part A AC-25, AC-21, §5.3): active poojas as cards, optionally of one type.
// Public and read-only: anon cookie-less client, CDN-cacheable 60 s. Only GET is exported, so Next answers 405 otherwise.
import { ListPoojasQuery } from '@/lib/validation/kits';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { listPoojas } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (req: Request) => {
  const query = parsePublic(ListPoojasQuery, Object.fromEntries(new URL(req.url).searchParams));
  const { items, meta } = await listPoojas(createPublicClient(), query);
  return publicJson({ data: items, meta });
});
