// User-scoped Supabase client for server components, server actions and route handlers (spec §5.5).
// RLS runs as the signed-in user; this is never the service-role client.
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { requireSupabaseEnv } from '@/lib/supabase/env';
import type { Database } from '@/types/database';

export type Db = SupabaseClient<Database>;

export async function createClient(): Promise<Db> {
  const { url, key } = requireSupabaseEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a server component, where cookies are read-only: the proxy refreshes the session.
        }
      },
    },
  });
}
