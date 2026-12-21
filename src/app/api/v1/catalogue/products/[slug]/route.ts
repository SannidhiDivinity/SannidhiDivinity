// GET /api/v1/catalogue/products/{slug} (spec Part A §5.2, AC-14, AC-15): product detail; 404 when not visible.
// Public and read-only: anon cookie-less client, CDN-cacheable. Only GET is exported, so Next answers 405 otherwise.
import { messages } from '@/lib/i18n/messages/en';
import { Slug } from '@/lib/validation/catalogue';
import { AppError } from '@/server/http/errors';
import { parsePublic, publicGet, publicJson } from '@/server/http/public-get';
import { getProductBySlug } from '@/server/services/catalogue';
import { createPublicClient } from '@/server/supabase/public';

export const GET = publicGet(async (_req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const slug = parsePublic(Slug, (await ctx.params).slug, 'slug');
  const data = await getProductBySlug(createPublicClient(), slug);
  if (data === null) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
  return publicJson({ data });
});
