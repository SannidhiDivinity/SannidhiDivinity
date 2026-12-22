// Perf session helpers for 03b `tests/perf/stock-ops-speed.test.ts` (AC-35). Same method as the 03a
// `tests/perf/admin-speed.test.ts` (which keeps its own copy, unchanged): a perf-only store_admin signs up through the
// LOCAL GoTrue (`enable_confirmations = false` returns a session at once), @supabase/ssr writes the app's auth cookies,
// the owner connection grants store_admin, and SQL runs as that user (role authenticated + JWT sub, like PostgREST).
// Host guard: the Supabase URL must be 127.0.0.1/localhost; DB connections go through pg-local (assertLocalDbUrl).
// No secrets: the local demo anon key comes from the environment; the password is random per run, never stored.
import { randomBytes } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { connectOwner, type PgClient } from './pg-local';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

export function localSupabase(env: Record<string, string | undefined> = process.env): { url: string; anon: string } {
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  if (!url) throw new Error('perf: NEXT_PUBLIC_SUPABASE_URL is not set');
  if (!anon) throw new Error('perf: NEXT_PUBLIC_SUPABASE_ANON_KEY is not set');
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) throw new Error(`perf: refusing non-local Supabase host "${host}" (only 127.0.0.1/localhost)`);
  return { url, anon };
}

/** Signs up `e2e-perf-<run>-<tag>@sannidhi.test` on the local stack; returns its id and a Cookie header for the app. */
export async function signUpPerfUser(run: string, tag: string): Promise<{ userId: string; email: string; cookie: string }> {
  const { url, anon } = localSupabase();
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const email = `e2e-perf-${run}-${tag}@sannidhi.test`;
  const password = `Pf-${randomBytes(18).toString('base64url')}`;
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw new Error(`perf: sign-up failed: ${error.message}`);
  if (!data.user || !data.session) throw new Error('perf: sign-up returned no session (are email confirmations off locally?)');
  if (jar.size === 0) throw new Error('perf: no auth cookie was written');
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  return { userId: data.user.id, email, cookie };
}

/** A new owner connection that then acts as `userId` for the whole session (role authenticated + JWT claims). */
export async function connectAsUser(userId: string): Promise<PgClient> {
  const client = await connectOwner();
  await client.query(`select set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
  ]);
  await client.query('set role authenticated');
  return client;
}

/** The server's "Execution Time" of `explain (analyze, format json) <sql>` on `client`, in ms. */
export async function executionMs(client: PgClient, sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await client.query<{ 'QUERY PLAN': { 'Execution Time': number }[] }>(`explain (analyze, format json) ${sql}`, params);
  const ms = rows[0]?.['QUERY PLAN']?.[0]?.['Execution Time'];
  if (typeof ms !== 'number') throw new Error(`perf: no Execution Time for ${sql}`);
  return ms;
}
