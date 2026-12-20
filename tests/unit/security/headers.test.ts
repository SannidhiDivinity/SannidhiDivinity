// Step 8 — security headers (NFR-S4) and service-role isolation (NFR-S3).
// Contract ('@/server/security/headers'):
//   export function buildCsp(nonce: string, supabaseUrl: string, isDev: boolean): string
//   export const STATIC_SECURITY_HEADERS: Readonly<Record<string, string>>   // every header except CSP
// The proxy sets STATIC_SECURITY_HEADERS + Content-Security-Policy on every response.
// supabaseUrl may carry a trailing slash or path; only its origin is used. SUPABASE_WSS is the same
// host with ws(s)://. `upgrade-insecure-requests` is required in prod for an https Supabase URL; with a
// local http Supabase (CI e2e on 127.0.0.1) the builder may leave it out.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCsp, STATIC_SECURITY_HEADERS } from '@/server/security/headers';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SUPABASE = 'https://abcdefghijklmnop.supabase.co';
const NONCE = 'bm9uY2UtdGVzdC0xMjM0NQ==';

function directives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [name, ...values] = part.split(/\s+/);
    expect(map.has(name), `directive ${name} appears once`).toBe(false);
    map.set(name, values);
  }
  return map;
}

describe('buildCsp (NFR-S4)', () => {
  const prod = () => directives(buildCsp(NONCE, SUPABASE, false));

  it('NFR-S4 prod policy has exactly the spec directives and sources', () => {
    const d = prod();
    expect(d.get('default-src')).toEqual(["'self'"]);
    expect(d.get('script-src')).toEqual(["'self'", `'nonce-${NONCE}'`, "'strict-dynamic'"]);
    expect(d.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d.get('img-src')).toEqual(["'self'", 'data:', 'blob:', SUPABASE]);
    expect(d.get('font-src')).toEqual(["'self'"]);
    expect(d.get('connect-src')).toEqual(["'self'", SUPABASE, 'wss://abcdefghijklmnop.supabase.co']);
    expect(d.get('frame-ancestors')).toEqual(["'none'"]);
    expect(d.get('base-uri')).toEqual(["'self'"]);
    expect(d.get('form-action')).toEqual(["'self'"]);
    expect(d.get('object-src')).toEqual(["'none'"]);
    expect(d.get('upgrade-insecure-requests')).toEqual([]);
  });

  it('NFR-S4 prod script-src never allows eval or inline script', () => {
    const script = prod().get('script-src') ?? [];
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).not.toContain("'unsafe-inline'");
  });

  it("NFR-S4 dev adds 'unsafe-eval' to script-src only", () => {
    const d = directives(buildCsp(NONCE, SUPABASE, true));
    expect(d.get('script-src')).toEqual(expect.arrayContaining(["'self'", `'nonce-${NONCE}'`, "'strict-dynamic'", "'unsafe-eval'"]));
    expect(d.get('script-src')).not.toContain("'unsafe-inline'");
    for (const [name, values] of d) if (name !== 'script-src') expect(values, name).not.toContain("'unsafe-eval'");
  });

  it('NFR-S4 the nonce is the one passed in, so each request gets its own', () => {
    const a = buildCsp('nonceA', SUPABASE, false);
    const b = buildCsp('nonceB', SUPABASE, false);
    expect(a).toContain("'nonce-nonceA'");
    expect(b).toContain("'nonce-nonceB'");
    expect(a).not.toContain('nonceB');
  });

  it('NFR-S4 uses only the Supabase origin (trailing slash and path dropped)', () => {
    const d = directives(buildCsp(NONCE, `${SUPABASE}/`, false));
    expect(d.get('img-src')).toContain(SUPABASE);
    expect(d.get('connect-src')).toEqual(["'self'", SUPABASE, 'wss://abcdefghijklmnop.supabase.co']);
    const d2 = directives(buildCsp(NONCE, `${SUPABASE}/rest/v1`, false));
    expect(d2.get('connect-src')).toContain(SUPABASE);
  });

  it('NFR-S4 a local http Supabase (CI stack) gets a ws:// realtime source', () => {
    const d = directives(buildCsp(NONCE, 'http://127.0.0.1:54321', false));
    expect(d.get('connect-src')).toEqual(["'self'", 'http://127.0.0.1:54321', 'ws://127.0.0.1:54321']);
    expect(d.get('img-src')).toContain('http://127.0.0.1:54321');
  });
});

describe('STATIC_SECURITY_HEADERS (NFR-S4)', () => {
  const lower = () =>
    Object.fromEntries(Object.entries(STATIC_SECURITY_HEADERS).map(([k, v]) => [k.toLowerCase(), v]));

  it('NFR-S4 holds the exact static header values', () => {
    expect(lower()).toMatchObject({
      'strict-transport-security': 'max-age=63072000; includeSubDomains', // no preload until 08-launch-hardening (architect decision, review fixes)
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-frame-options': 'DENY',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    });
  });

  it('NFR-S4 the CSP is not static (it carries a per-request nonce)', () => {
    expect(Object.keys(lower())).not.toContain('content-security-policy');
  });
});

describe('service-role isolation (NFR-S3, AC-36)', () => {
  const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, name);
      if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel));
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) out.push(rel);
    }
    return out;
  }

  it("NFR-S3 src/server/supabase/admin.ts imports 'server-only'", () => {
    expect(read('src/server/supabase/admin.ts')).toMatch(/^\s*import ['"]server-only['"];?/m);
  });

  it('NFR-S3 no app code imports the admin (service-role) client in 01', () => {
    const offenders = walk('src')
      .filter((f) => !f.endsWith(join('server', 'supabase', 'admin.ts')))
      .filter((f) => /from ['"](@\/server\/supabase\/admin|\.{1,2}\/[^'"]*supabase\/admin)['"]/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('NFR-S3 the service-role / secret key env var is read only in admin.ts', () => {
    const offenders = walk('src')
      .filter((f) => !f.endsWith(join('server', 'supabase', 'admin.ts')))
      .filter((f) => /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('NFR-S3 the browser client uses only NEXT_PUBLIC_ env vars', () => {
    const browser = read('src/lib/supabase/browser.ts');
    const envVars = [...browser.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    expect(envVars.length).toBeGreaterThan(0);
    for (const v of envVars) expect(v).toMatch(/^NEXT_PUBLIC_/);
  });
});
