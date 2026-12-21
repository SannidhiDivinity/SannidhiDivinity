// Public (anon) Supabase client for catalogue reads (spec Part A §5.3, FR-1, NFR-S3). No session, no cookies:
// every caller, signed in or not, gets the same data, so responses can be CDN-cached. Never the service-role key.
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseEnv } from '@/lib/supabase/env';
import type { Database } from '@/types/database';

export type PublicDb = SupabaseClient<Database>;

export function createPublicClient(): PublicDb {
  const { url, key } = requireSupabaseEnv();
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
