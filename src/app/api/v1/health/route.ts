// GET /api/v1/health (spec §5.2, FR-9): public, read-only. The db probe is rpc('health') with the
// public (anon/publishable) key, never the service-role key and never a session.
import { createClient } from '@supabase/supabase-js';
import { supabasePublicKey, supabaseUrl } from '@/lib/supabase/env';
import type { Database } from '@/types/database';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

async function dbIsUp(): Promise<boolean> {
  const url = supabaseUrl();
  const key = supabasePublicKey();
  if (!url || !key) return false;
  try {
    const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db.rpc('health');
    return !error && data === 'ok';
  } catch {
    return false;
  }
}

export async function GET(): Promise<Response> {
  const version = process.env.VERCEL_GIT_COMMIT_SHA || 'local';
  if (await dbIsUp()) {
    return Response.json({ status: 'ok', db: 'ok', version }, { headers: NO_STORE });
  }
  // Only the outcome is logged: database text can carry hosts or other details.
  console.error('[health] database probe failed');
  return Response.json({ status: 'degraded', db: 'down', version }, { status: 503, headers: NO_STORE });
}
