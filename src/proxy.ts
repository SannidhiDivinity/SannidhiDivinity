// Next 16 proxy (formerly middleware): session refresh, anon /admin redirect, security headers.
import type { NextRequest } from 'next/server';
import { updateSession } from '@/server/supabase/proxy';

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static assets and image files (spec §5.5).
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)',
  ],
};
