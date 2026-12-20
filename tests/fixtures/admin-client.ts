// Service-role Supabase client for the e2e harness only (spec §5.5: "scripts and the test harness use their
// own copy, which reads env directly"; NFR-S3). Never imported by src/**.
// Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY).
// The key is never logged or written to disk.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';

export type AdminClient = SupabaseClient<Database>;

export function supabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || undefined;
}

function serviceKey(env: NodeJS.ProcessEnv): string | undefined {
  return env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || undefined;
}

function anonKey(env: NodeJS.ProcessEnv): string | undefined {
  return (
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    undefined
  );
}

/** True when the harness can manage fixture users (prod smoke runs have no service key, by design). */
export function hasAdminEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!supabaseUrl(env) && !!serviceKey(env);
}

/** Refuse to touch the production project (architecture: no data-writing tests ever run against prod). */
export function assertNotProd(url: string, env: NodeJS.ProcessEnv = process.env): void {
  const prodRef = env.SANNIDHI_PROD_REF?.trim();
  if (prodRef && url.includes(prodRef)) {
    throw new Error('Refusing to run the e2e harness against the production Supabase project (SANNIDHI_PROD_REF).');
  }
}

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

export function createAdminClient(env: NodeJS.ProcessEnv = process.env): AdminClient {
  const url = supabaseUrl(env);
  const key = serviceKey(env);
  if (!url) throw new Error('e2e harness: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is not set');
  if (!key) throw new Error('e2e harness: SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is not set');
  assertNotProd(url, env);
  return createClient<Database>(url, key, NO_SESSION);
}

/** A throwaway client with no stored session, used to open and then revoke a user's sessions. */
export function createBareClient(env: NodeJS.ProcessEnv = process.env): AdminClient {
  const url = supabaseUrl(env);
  const key = anonKey(env) ?? serviceKey(env);
  if (!url || !key) throw new Error('e2e harness: Supabase URL/key not set');
  assertNotProd(url, env);
  return createClient<Database>(url, key, NO_SESSION);
}

/** Profile id for an email (profiles mirror auth.users; lookup by lower(email)). */
export async function findUserId(admin: AdminClient, email: string): Promise<string | null> {
  const { data, error } = await admin.from('profiles').select('id').eq('email', email.toLowerCase()).maybeSingle();
  if (error) throw new Error(`profiles lookup failed: ${error.message}`);
  return data?.id ?? null;
}

/**
 * Insert-only-missing (zero-growth rule 2): creates the auth user (confirmed, no email sent) only when no
 * profile exists; sets display_name only when it differs. Returns the user id.
 */
export async function ensureUser(admin: AdminClient, email: string, displayName: string): Promise<string> {
  let id = await findUserId(admin, email);
  if (!id) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error(`createUser ${email} failed: ${error?.message ?? 'no user'}`);
    id = data.user.id;
  }
  const { data: profile, error } = await admin.from('profiles').select('display_name').eq('id', id).single();
  if (error) throw new Error(`profile ${email} missing after create: ${error.message}`);
  if (profile.display_name !== displayName) {
    const { error: upd } = await admin.from('profiles').update({ display_name: displayName }).eq('id', id);
    if (upd) throw new Error(`profile ${email} update failed: ${upd.message}`);
  }
  return id;
}

export async function rolesOf(admin: AdminClient, userId: string): Promise<{ id: string; role: string }[]> {
  const { data, error } = await admin.from('staff_roles').select('id, role').eq('user_id', userId);
  if (error) throw new Error(`staff_roles lookup failed: ${error.message}`);
  return data ?? [];
}

/**
 * Brings a fixture user's staff roles to `baseline`.
 * - local (ephemeral): inserts missing roles and deletes extra ones.
 * - hosted: inserts missing roles only (first-ever run); extra roles are reported, never deleted,
 *   so a hosted run writes no audit rows after the first one.
 */
export async function ensureRoles(
  admin: AdminClient,
  userId: string,
  baseline: readonly string[],
  mode: 'local' | 'hosted',
): Promise<void> {
  const current = await rolesOf(admin, userId);
  const missing = baseline.filter((r) => !current.some((c) => c.role === r));
  const extra = current.filter((c) => !baseline.includes(c.role));
  if (missing.length > 0) {
    const rows = missing.map((role) => ({ user_id: userId, role: role as Database['public']['Enums']['staff_role'] }));
    const { error } = await admin.from('staff_roles').upsert(rows, { onConflict: 'user_id,role', ignoreDuplicates: true });
    if (error) throw new Error(`granting fixture roles failed: ${error.message}`);
  }
  if (extra.length === 0) return;
  if (mode === 'hosted') {
    throw new Error(
      `fixture user ${userId} holds roles outside its baseline (${extra.map((e) => e.role).join(', ')}); ` +
        'hosted runs never revoke. Fix by hand with Raja\'s OK.',
    );
  }
  const { error } = await admin.from('staff_roles').delete().in('id', extra.map((e) => e.id));
  if (error) throw new Error(`removing extra fixture roles failed: ${error.message}`);
}

/**
 * One-time sign-in token for an existing user via the admin API: sends no email (NFR-PR3).
 * Open `/auth/confirm?token_hash=<hash>&type=email` to sign in.
 */
export async function magicLinkTokenHash(admin: AdminClient, email: string): Promise<string> {
  if (!(await findUserId(admin, email))) {
    // generateLink('magiclink') would create a missing user: never let it grow the user table.
    throw new Error(`generateLink refused: ${email} is not an existing fixture user`);
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const hash = data?.properties?.hashed_token;
  if (error || !hash) throw new Error(`generateLink ${email} failed: ${error?.message ?? 'no token'}`);
  return hash;
}

export function confirmPath(tokenHash: string): string {
  return `/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=email`;
}

/**
 * Revokes every session of a user (zero-growth rule 3): opens one session from an admin-generated token,
 * then signs out with scope 'global', which deletes all of the user's sessions and refresh tokens.
 */
export async function revokeAllSessions(admin: AdminClient, email: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const hash = await magicLinkTokenHash(admin, email);
  const bare = createBareClient(env);
  const { data, error } = await bare.auth.verifyOtp({ token_hash: hash, type: 'email' });
  if (error || !data.session) throw new Error(`session for ${email} could not be opened: ${error?.message ?? 'none'}`);
  const { error: out } = await bare.auth.signOut({ scope: 'global' });
  if (out) throw new Error(`global sign-out for ${email} failed: ${out.message}`);
}
