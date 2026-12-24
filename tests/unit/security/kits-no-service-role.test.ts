// 04a step 14 — FR-1 / NFR-S1 / NFR-S3: 04a code uses the caller's user-scoped client (admin) or the 02 public client
// (storefront), never a service-role key; layers stay apart (spec Part A FR-1 "No service-role key in 04a", FR-2,
// FR-3, NFR-S3 "public reads only through the six definer functions"; Part C §2.3 row FR-1/NFR-S1). Static scan of
// the 04a source set in tests/fixtures/kits-sources.ts (comments ignored).
// Contract for the builder:
//   - no 04a file imports '@/server/supabase/admin' (or a relative path to supabase/admin) or calls createAdminClient;
//   - no 04a file builds its own Supabase client (no value import from '@supabase/supabase-js' or '@supabase/ssr';
//     `import type` is fine) or names a service-role / secret key env var;
//   - src/server/services/admin-kits.ts and catalogue-kits.ts start with `import 'server-only'`;
//   - admin-kits.ts touches tables only through `.from('pooja_types' | 'poojas' | 'kits' | 'store_settings')` and names
//     (in `.rpc(` or any quoted database-function-like literal, so a helper around rpc is fine) only the 04a admin functions (admin_kits, admin_kit_tiers, admin_kit_tier_lines, admin_kit_tier_preview,
//     admin_kit_price_check, admin_kit_usage, admin_kit_variant_search, save_kit_tier, set_kit_tier_active); raw
//     kit_tiers / kit_tier_components are never read or written from TypeScript (only the definer functions do);
//   - the public side (catalogue-kits.ts, storefront kit/pooja pages, the four /api/v1 routes) never calls `.from(`
//     and calls only the six public read functions (catalogue_offerings, catalogue_pooja_types, catalogue_poojas,
//     catalogue_pooja, catalogue_kits, catalogue_kit); catalogue-kits.ts never imports the user-scoped createClient
//     (the 02 public client: createPublicClient);
//   - src/app/admin/kits/actions.ts never calls `.from(` or `.rpc(` itself (one service call per action, FR-3).
import { describe, expect, it } from 'vitest';
import { KITS_PUBLIC, KITS_REQUIRED, kitsSources, missingRequired, sourcesUnder, stripComments } from '../../fixtures/kits-sources';

const ADMIN_IMPORT = /from\s+['"](@\/server\/supabase\/admin|(\.{1,2}\/)+[^'"]*supabase\/admin)['"]|import\(\s*['"][^'"]*supabase\/admin['"]\s*\)/;
const OWN_CLIENT = /import\s+(?!type\b)[^;]*?from\s+['"]@supabase\/(supabase-js|ssr)['"]/;
const SECRET_ENV = /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SERVICE_ROLE/;
const FROM_CALL = /\.from\(\s*['"`]([a-z_]+)['"`]/g;
const RPC_CALL = /\.rpc\(\s*['"`]([a-z_]+)['"`]/g;
/** A quoted database-function-like name (a helper may wrap .rpc, so names are checked wherever they are quoted). */
const FN_LITERAL = /['"`]((?:admin|catalogue|bulk|save|set|reserve|release|receive|adjust)_[a-z_]+)['"`]/g;
const fnNames = (text: string) => [...new Set([...names(RPC_CALL, text), ...names(FN_LITERAL, text)])];
const ANY_FROM = /\.from\(\s*(?!['"`]product-images['"`])/;
const USER_CLIENT_IMPORT = /import\s+(?!type\b)\{[^}]*\bcreateClient\b[^}]*\}\s*from\s+['"]@\/server\/supabase\/server['"]/;

const ADMIN_TABLES = ['pooja_types', 'poojas', 'kits', 'store_settings'];
const ADMIN_FUNCTIONS = [
  'admin_kits',
  'admin_kit_tiers',
  'admin_kit_tier_lines',
  'admin_kit_tier_preview',
  'admin_kit_price_check',
  'admin_kit_usage',
  'admin_kit_variant_search',
  'save_kit_tier',
  'set_kit_tier_active',
];
const PUBLIC_FUNCTIONS = ['catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_pooja', 'catalogue_kits', 'catalogue_kit'];

const code = (path: string) => {
  const f = kitsSources().find((s) => s.path === path);
  expect(f, path).toBeDefined();
  return stripComments(f?.text ?? '');
};
const names = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1] as string);
const offenders = (re: RegExp) =>
  kitsSources()
    .filter((f) => re.test(stripComments(f.text)))
    .map((f) => f.path);

describe('FR-1 / NFR-S1 no service-role access in 04a code', () => {
  it('FR-1 every step-14 file exists and holds code (the scans are not vacuous)', () => {
    expect(missingRequired()).toEqual([]);
  });

  it.each(KITS_REQUIRED)('FR-1 the scan covers %s', (p) => {
    expect(kitsSources().map((f) => f.path)).toContain(p);
  });

  it('FR-1 no 04a file imports the admin (service-role) client', () => {
    expect(offenders(ADMIN_IMPORT)).toEqual([]);
  });

  it('FR-1 no 04a file calls createAdminClient', () => {
    expect(offenders(/\bcreateAdminClient\b/)).toEqual([]);
  });

  it('FR-1 no 04a file builds its own Supabase client', () => {
    expect(offenders(OWN_CLIENT)).toEqual([]);
  });

  it('FR-1 no 04a file names a service-role or secret key env var', () => {
    expect(offenders(SECRET_ENV)).toEqual([]);
  });

  it.each(['src/server/services/admin-kits.ts', 'src/server/services/catalogue-kits.ts'])("FR-1 %s starts with import 'server-only'", (p) => {
    expect(code(p)).toMatch(/^\s*import\s+['"]server-only['"]/);
  });
});

describe('FR-1 / AC-30 layers: admin service tables and functions', () => {
  it('AC-30 admin-kits.ts reads / writes only pooja_types, poojas, kits and store_settings through PostgREST', () => {
    const used = names(FROM_CALL, code('src/server/services/admin-kits.ts'));
    expect(used.filter((t) => !ADMIN_TABLES.includes(t))).toEqual([]);
  });

  it('AC-30 admin-kits.ts names only the 04a admin functions, and at least the two write functions and the preview', () => {
    const used = fnNames(code('src/server/services/admin-kits.ts'));
    expect(used.filter((f) => !ADMIN_FUNCTIONS.includes(f))).toEqual([]);
    expect(used).toEqual(expect.arrayContaining(['save_kit_tier', 'set_kit_tier_active', 'admin_kit_tier_preview']));
  });

  it('AC-30 no 04a file reads or writes kit_tiers or kit_tier_components directly', () => {
    expect(offenders(/\.from\(\s*['"`](kit_tiers|kit_tier_components)['"`]/)).toEqual([]);
  });

  it('FR-3 the kit actions never call .from( or .rpc( themselves (one service call each)', () => {
    const c = code('src/app/admin/kits/actions.ts');
    expect(c).not.toMatch(/\.from\(/);
    expect(c).not.toMatch(/\.rpc\(/);
  });
});

describe('NFR-S3 public kit reads only through the six definer functions, with the 02 public client', () => {
  const pub = () => sourcesUnder(KITS_PUBLIC).map((f) => ({ path: f.path, code: stripComments(f.text) }));

  it('NFR-S3 no public kit file calls .from( (raw kit tables are SA-only)', () => {
    expect(pub().filter((f) => ANY_FROM.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('NFR-S3 public kit files call only the six catalogue read functions', () => {
    const bad = pub().flatMap((f) => fnNames(f.code).filter((n) => !PUBLIC_FUNCTIONS.includes(n)).map((n) => `${f.path}: ${n}`));
    expect(bad).toEqual([]);
  });

  it('FR-1 catalogue-kits.ts uses the public client, never the user-scoped createClient', () => {
    expect(code('src/server/services/catalogue-kits.ts')).not.toMatch(USER_CLIENT_IMPORT);
  });
});

describe('the patterns are not vacuous', () => {
  it('each pattern catches what it should and ignores comments and type imports', () => {
    const t = (re: RegExp, s: string) => re.test(stripComments(s));
    expect(t(ADMIN_IMPORT, "import { createAdminClient } from '@/server/supabase/admin';")).toBe(true);
    expect(t(ADMIN_IMPORT, "import x from '../../supabase/admin';")).toBe(true);
    expect(t(OWN_CLIENT, "import { createClient } from '@supabase/supabase-js';")).toBe(true);
    expect(t(OWN_CLIENT, "import type { SupabaseClient } from '@supabase/supabase-js';")).toBe(false);
    expect(t(SECRET_ENV, 'process.env.SUPABASE_SERVICE_ROLE_KEY')).toBe(true);
    expect(t(SECRET_ENV, '// SUPABASE_SERVICE_ROLE_KEY only in a comment')).toBe(false);
    expect(names(FROM_CALL, "db.from('kit_tiers').select('*'); db.from(\"kits\")")).toEqual(['kit_tiers', 'kits']);
    expect(names(RPC_CALL, "loose(db).rpc('save_kit_tier', {}); db.rpc(`admin_kits`)")).toEqual(['save_kit_tier', 'admin_kits']);
    expect(fnNames("rpc(db, 'bulk_price_apply', {}); const x = 'reserve_stock'; db.rpc('admin_kits')")).toEqual(['admin_kits', 'bulk_price_apply', 'reserve_stock']);
    expect(fnNames("db.from('kits').select('sort_order, updated_at')")).toEqual([]);
    expect(ANY_FROM.test("db.from('kits')")).toBe(true);
    expect(ANY_FROM.test("db.storage.from('product-images')")).toBe(false);
    expect(USER_CLIENT_IMPORT.test("import { createClient } from '@/server/supabase/server';")).toBe(true);
    expect(USER_CLIENT_IMPORT.test("import type { Db } from '@/server/supabase/server';")).toBe(false);
  });
});
