// NFR-S5: mutating /api/v1/** requests must come from the site's own origin.
import { messages } from '@/lib/i18n/messages/en';
import { AppError } from '@/server/http/errors';

export function assertSameOrigin(req: Request): void {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (!site) throw new Error('NEXT_PUBLIC_SITE_URL is not set'); // fails closed (500), never allows
  const expected = new URL(site).origin;
  const origin = req.headers.get('origin');
  if (!origin || origin !== expected) {
    throw new AppError('FORBIDDEN_ORIGIN', 403, messages.api.errors.forbiddenOrigin);
  }
}
