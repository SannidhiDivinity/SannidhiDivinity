// GET /api/v1/kits/{slug}?tier= (04a spec Part A AC-25, AC-24, §5.3): kit detail with its active tiers; 404 when the
// kit is unknown, inactive or has no active tier. Public and read-only: anon cookie-less client, CDN-cacheable 60 s.
import { messages } from '@/lib/i18n/messages/en';
import { Slug } from '@/lib/validation/catalogue';
import { KitPageQuery } from '@/lib/validation/kits';
import { AppError } from '@/server/http/errors';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { getKitBySlug } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const slug = parsePublic(Slug, (await ctx.params).slug, 'slug');
  const { tier } = parsePublic(KitPageQuery, Object.fromEntries(new URL(req.url).searchParams));
  const data = await getKitBySlug(createPublicClient(), slug, tier);
  if (data === null) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
  return publicJson({ data });
});
