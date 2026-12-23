// 03b step 14 — FR-1: 03b uses the caller's user-scoped client everywhere, never a service-role key (spec Part A FR-1,
// D7 "adjust_stock is granted to signed-in staff only, not to service_role", §7 "No new env vars"; Part C row FR-1).
// Static scan of the 03b source set in tests/fixtures/stock-ops-sources.ts (comments ignored).
// Contract for the builder: no 03b file
//   - imports '@/server/supabase/admin' (or a relative path to supabase/admin) or calls createAdminClient;
//   - builds its own Supabase client (no value import from '@supabase/supabase-js' or '@supabase/ssr'; `import type` ok);
//   - names a service-role or secret key env var (SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY, SERVICE_ROLE).
// The 03b services call only rpc (adjust_stock, admin_stock_history, admin_low_stock, bulk_price_preview,
// bulk_price_apply) with the client they are given.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, STOCK_OPS_REQUIRED, stockOpsSources, stripComments } from '../../fixtures/stock-ops-sources';

const ADMIN_IMPORT = /from\s+['"](@\/server\/supabase\/admin|(\.{1,2}\/)+[^'"]*supabase\/admin)['"]|import\(\s*['"][^'"]*supabase\/admin['"]\s*\)/;
const OWN_CLIENT = /import\s+(?!type\b)[^;]*?from\s+['"]@supabase\/(supabase-js|ssr)['"]/;
const SECRET_ENV = /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SERVICE_ROLE/;

const offenders = (re: RegExp) =>
  stockOpsSources()
    .filter((f) => re.test(stripComments(f.text)))
    .map((f) => f.path);

describe('FR-1 no service-role access in 03b code', () => {
  it.each(STOCK_OPS_REQUIRED)('FR-1 the scan covers %s (it exists)', (p) => {
    expect(existsSync(join(ROOT, p)), p).toBe(true);
  });

  it('FR-1 no 03b file imports the admin (service-role) client', () => {
    expect(offenders(ADMIN_IMPORT)).toEqual([]);
  });

  it('FR-1 no 03b file calls createAdminClient', () => {
    expect(offenders(/\bcreateAdminClient\b/)).toEqual([]);
  });

  it('FR-1 no 03b file builds its own Supabase client', () => {
    expect(offenders(OWN_CLIENT)).toEqual([]);
  });

  it('FR-1 no 03b file names a service-role or secret key env var', () => {
    expect(offenders(SECRET_ENV)).toEqual([]);
  });

  it('FR-1 / FR-7 the pricing service reaches the database only through rpc (no table read or write)', () => {
    const svc = stockOpsSources().find((f) => f.path === 'src/server/services/admin-pricing.ts');
    expect(svc, 'src/server/services/admin-pricing.ts').toBeDefined();
    const code = stripComments(svc?.text ?? '');
    expect(code).toMatch(/\.rpc\(\s*['"]bulk_price_preview['"]/);
    expect(code).toMatch(/\.rpc\(\s*['"]bulk_price_apply['"]/);
    expect(code).not.toMatch(/\.from\(\s*['"]/);
    expect(code).toMatch(/^\s*import\s+['"]server-only['"]/m);
  });

  it('FR-1 the scan is not vacuous: the patterns catch what they should', () => {
    const t = (re: RegExp, s: string) => re.test(stripComments(s));
    expect(t(ADMIN_IMPORT, "import { createAdminClient } from '@/server/supabase/admin';")).toBe(true);
    expect(t(ADMIN_IMPORT, "import x from '../../supabase/admin';")).toBe(true);
    expect(t(OWN_CLIENT, "import { createClient } from '@supabase/supabase-js';")).toBe(true);
    expect(t(OWN_CLIENT, "import type { SupabaseClient } from '@supabase/supabase-js';")).toBe(false);
    expect(t(SECRET_ENV, 'process.env.SUPABASE_SERVICE_ROLE_KEY')).toBe(true);
    expect(t(SECRET_ENV, '// mentions SUPABASE_SERVICE_ROLE_KEY in a comment only')).toBe(false);
    expect(stockOpsSources().length).toBeGreaterThanOrEqual(STOCK_OPS_REQUIRED.length);
  });
});
