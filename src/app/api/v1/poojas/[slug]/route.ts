// GET /api/v1/poojas/{slug} (04a spec Part A AC-25, AC-22, §5.3): pooja detail with its active kits; 404 when unknown or
// inactive. Public and read-only: anon cookie-less client, CDN-cacheable 60 s. Only GET is exported (405 otherwise).
import { messages } from '@/lib/i18n/messages/en';
import { Slug } from '@/lib/validation/catalogue';
import { AppError } from '@/server/http/errors';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { getPoojaBySlug } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (_req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const slug = parsePublic(Slug, (await ctx.params).slug, 'slug');
  const data = await getPoojaBySlug(createPublicClient(), slug);
  if (data === null) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
  return publicJson({ data });
});
