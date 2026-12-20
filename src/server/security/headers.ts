// NFR-S4 security headers. The proxy sets STATIC_SECURITY_HEADERS and a per-request nonce CSP on every response.

// HSTS without `preload` until 08-launch-hardening decides on preload-list submission.
export const STATIC_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
});

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function buildCsp(nonce: string, supabaseUrl: string, isDev: boolean): string {
  const supabase = originOf(supabaseUrl);
  const realtime = supabase ? supabase.replace(/^http/, 'ws') : null; // https → wss, http → ws
  const supabaseSources = supabase ? [supabase] : [];

  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...supabaseSources]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...supabaseSources, ...(realtime ? [realtime] : [])]],
    ['frame-ancestors', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['object-src', ["'none'"]],
  ];
  // Only in prod against an https Supabase: with a local http stack (CI e2e) it would rewrite
  // the Supabase calls to https and break them.
  if (!isDev && supabase?.startsWith('https://')) directives.push(['upgrade-insecure-requests', []]);

  return directives.map(([name, values]) => [name, ...values].join(' ')).join('; ');
}
