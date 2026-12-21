// Public Supabase settings (safe in the browser). The anon key and the newer publishable key
// (sb_publishable_…) are interchangeable here; .env.example uses the publishable name.
export function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || undefined;
}

export function supabasePublicKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined;
}

export function requireSupabaseEnv(): { url: string; key: string } {
  const url = supabaseUrl();
  const key = supabasePublicKey();
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or _PUBLISHABLE_KEY) must be set');
  }
  return { url, key };
}
