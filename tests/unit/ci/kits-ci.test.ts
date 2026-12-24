// 04a step 3: CI and dev-apply infrastructure (plan.md step 3, P3, P10; spec Part C §3.4 G2, Part A §4.5, §4.3).
// Static guards plus two behaviour checks that run the real shell code against a fake `supabase` on PATH
// (no network, no database, temp dirs only).
//
// Builder contracts:
// 1. apply-dev-migrations.yml, post-check step (the step that runs "$CHECK_DIR/post.sql"):
//    - the after query writes the RAW list: `q scripts/dev-db/row-counts.sql > evidence/row-counts-after-all.json`
//      (kept as evidence; the upload path stays `evidence/`);
//    - `evidence/row-counts-after.json` is then built from row-counts-after-all.json, keeping only the tables
//      present in evidence/row-counts-before.json, in the same order and JSON layout as the CLI output
//      (2-space indent, keys as the CLI writes them, trailing newline: `jq` default output matches), so the
//      literal `diff evidence/row-counts-before.json evidence/row-counts-after.json` (pinned by
//      apply-dev-migrations.test.ts) still runs unchanged and still sets fail=1;
//    - result: a migration that only ADDS tables passes the diff; a changed count or a table that disappeared
//      still fails the step. Whether the new tables are empty is post.sql's job.
// 2. ci.yml perf filter (spec §4.5, plan step 3) also lists `src/app/admin/kits/**`, `src/app/api/v1/kits/**`,
//    `src/app/api/v1/poojas/**`, `src/components/kits/**`, `src/components/admin/kits/**`; earlier lines stay.
// 3. scripts/check-db-types.sh (P3) creates test-results/db and copies the generated types to
//    test-results/db/database.generated.ts BEFORE the diff, so the file exists (as generated) when the diff fails;
//    the diff and exit codes are unchanged. ci.yml db job uploads test-results/ with if: always() (unchanged).
// 4. sdlc/features/04a-poojas-kits/dev-checks/{pre,post}.sql: one read-only SELECT each (apply-dev-migrations.test.ts
//    rules); never call save_kit_tier / set_kit_tier_active (or any other write function); privileges are read
//    with has_*_privilege. pre.sql: the six kit tables are absent, the 03b baseline is on dev, ledger drift is 0.
//    post.sql: the six tables exist and are empty except exactly one store_settings row; the §4.3 grants
//    (tables and the 15 functions) are checked with has_table_privilege / has_function_privilege.
// Edits to this file need Raja's OK (tester rule). Written red-first, 2026-12-23.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const APPLY = join(ROOT, '.github/workflows/apply-dev-migrations.yml');
const CI = join(ROOT, '.github/workflows/ci.yml');
const TYPES_SCRIPT = join(ROOT, 'scripts/check-db-types.sh');
const DEV_CHECKS = join(ROOT, 'sdlc/features/04a-poojas-kits/dev-checks');

type Obj = { [key: string]: YamlValue };
type Step = Obj & { name?: string; uses?: string; run?: string; if?: string; with?: Obj; id?: string };
const asObj = (v: YamlValue | undefined): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const read = (p: string): string => readFileSync(p, 'utf8');

const KIT_TABLES = ['store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components'] as const;
const KIT_FUNCTIONS = [
  'save_kit_tier',
  'set_kit_tier_active',
  'admin_kits',
  'admin_kit_tiers',
  'admin_kit_tier_lines',
  'admin_kit_tier_preview',
  'admin_kit_price_check',
  'admin_kit_usage',
  'admin_kit_variant_search',
  'catalogue_offerings',
  'catalogue_pooja_types',
  'catalogue_poojas',
  'catalogue_pooja',
  'catalogue_kits',
  'catalogue_kit',
] as const;
const WRITE_FUNCTIONS = /\b(save_kit_tier|set_kit_tier_active|adjust_stock|bulk_price_apply|receive_stock|reserve_stock|release_stock)\s*\(/i;

const temps: string[] = [];
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'kits-ci-'));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

/** Writes an executable fake `supabase` into <dir>/bin and returns that bin dir. */
function fakeSupabase(dir: string, body: string): string {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const f = join(bin, 'supabase');
  writeFileSync(f, `#!/usr/bin/env bash\nset -euo pipefail\n${body}\n`);
  chmodSync(f, 0o755);
  return bin;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. apply-dev-migrations.yml: row counts filtered to the tables present before (G2)
// ---------------------------------------------------------------------------------------------------------------
type Row = { row_count: number; table_name: string };
/** The exact layout `supabase db query -o json` writes (checked against CLI 3.7.0 on the local stack). */
const cliJson = (rows: Row[]): string => `${JSON.stringify(rows, null, 2)}\n`;

const BEFORE: Row[] = [
  { row_count: 1132, table_name: 'audit_log' },
  { row_count: 339, table_name: 'categories' },
  { row_count: 763, table_name: 'inventory_levels' },
  { row_count: 166, table_name: 'product_images' },
  { row_count: 763, table_name: 'product_variants' },
  { row_count: 371, table_name: 'products' },
  { row_count: 4, table_name: 'profiles' },
  { row_count: 0, table_name: 'stock_movements' },
];
/** After 04a: the six new tables appear (sorted in among the old ones), store_settings holds its one row. */
const withKitTables = (rows: Row[]): Row[] =>
  [...rows, ...KIT_TABLES.map((t) => ({ row_count: t === 'store_settings' ? 1 : 0, table_name: t }))].sort((a, b) =>
    a.table_name < b.table_name ? -1 : 1,
  );

const applySteps = (): Step[] => (asObj(asObj(asObj(parseYaml(read(APPLY))).jobs).apply).steps ?? []) as Step[];
const postStep = (): Step => {
  const s = applySteps().find((x) => /CHECK_DIR\/post\.sql/.test(String(x.run ?? '')));
  expect(s, 'post-check step (runs "$CHECK_DIR/post.sql")').toBeDefined();
  return s as Step;
};
const postRun = (): string => String(postStep().run ?? '');
/** Lines of the post-check script, comments dropped, backslash continuations joined. */
const postLines = (): string[] =>
  postRun()
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .filter((l) => !/^\s*#/.test(l));

type StepResult = { status: number; out: string; dir: string };
/** Runs the real post-check script in a temp dir with a fake `supabase` that returns `afterAll` for row-counts.sql. */
function runPostStep(before: Row[], after: Row[]): StepResult {
  const dir = tempDir();
  mkdirSync(join(dir, 'evidence'));
  mkdirSync(join(dir, 'src/types'), { recursive: true });
  mkdirSync(join(dir, 'scripts/dev-db'), { recursive: true });
  mkdirSync(join(dir, 'checks'));
  writeFileSync(join(dir, 'checks/post.sql'), 'select 1 where false;\n');
  copyFileSync(join(ROOT, 'scripts/dev-db/strip-hosted-types-header.awk'), join(dir, 'scripts/dev-db/strip-hosted-types-header.awk'));
  const types = 'export type Database = {\n  \n  public: {}\n}\n';
  writeFileSync(join(dir, 'src/types/database.ts'), types);
  writeFileSync(join(dir, 'fake-types.ts'), types);
  writeFileSync(join(dir, 'fake-row-counts.json'), cliJson(after));
  writeFileSync(join(dir, 'evidence/row-counts-before.json'), cliJson(before));
  const bin = fakeSupabase(
    dir,
    [
      'case "$1 $2" in',
      '  "migration list")',
      '    printf "  %s\\n" "Local          | Remote         | Time (UTC)" "---------------|----------------|--------------------" "20261225000100 | 20261225000100 | 2026-12-25 00:01:00" ;;',
      '  "db query")',
      '    f=""; prev=""; for a in "$@"; do [ "$prev" = "-f" ] && f="$a"; prev="$a"; done',
      '    case "$f" in',
      '      *row-counts.sql) cat "$FAKE_DIR/fake-row-counts.json" ;;',
      '      *) printf "[]\\n" ;;',
      '    esac ;;',
      '  "gen types") cat "$FAKE_DIR/fake-types.ts" ;;',
      '  *) echo "fake supabase: unexpected call: $*" >&2; exit 97 ;;',
      'esac',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'post-step.sh'), postRun());
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'post-step.sh')], {
    cwd: dir,
    env: { NODE_ENV: 'test', PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: dir, FAKE_DIR: dir, CHECK_DIR: 'checks' },
    encoding: 'utf8',
  });
  return { status: r.status ?? -1, out: `${r.stdout}\n${r.stderr}`, dir };
}

describe('G2 apply-dev-migrations.yml: row counts compared only for tables present before', () => {
  it('G2 the after query writes the raw list to evidence/row-counts-after-all.json', () => {
    const lines = postLines();
    const raw = lines.filter((l) => /row-counts\.sql[^\n]*>\s*evidence\/row-counts-after-all\.json/.test(l));
    expect(raw, 'q scripts/dev-db/row-counts.sql > evidence/row-counts-after-all.json').toHaveLength(1);
    expect(raw[0]).toMatch(/^\s*q scripts\/dev-db\/row-counts\.sql\s*>\s*evidence\/row-counts-after-all\.json\s*$/);
  });

  it('G2 no query writes row-counts-after.json directly; it is derived from the raw list and the before list', () => {
    const lines = postLines();
    expect(lines.filter((l) => /row-counts\.sql[^\n]*>\s*evidence\/row-counts-after\.json/.test(l))).toEqual([]);
    const writers = lines.filter((l) => />\s*evidence\/row-counts-after\.json\b/.test(l));
    expect(writers, 'exactly one line builds evidence/row-counts-after.json').toHaveLength(1);
    expect(writers[0]).not.toMatch(/supabase|\bq\s/);
    expect(writers[0]).toContain('evidence/row-counts-before.json');
    expect(writers[0]).toContain('evidence/row-counts-after-all.json');
  });

  it('G2 the literal diff line is still there, after the filter, and still sets fail=1', () => {
    const lines = postLines();
    const diffAt = lines.findIndex((l) => /diff evidence\/row-counts-before\.json evidence\/row-counts-after\.json/.test(l));
    expect(diffAt).toBeGreaterThanOrEqual(0);
    expect(lines[diffAt]).toMatch(/\|\|\s*\{[^}]*fail=1;?\s*\}/);
    const rawAt = lines.findIndex((l) => />\s*evidence\/row-counts-after-all\.json/.test(l));
    const filterAt = lines.findIndex((l) => />\s*evidence\/row-counts-after\.json\b/.test(l));
    expect(rawAt).toBeGreaterThanOrEqual(0);
    expect(rawAt).toBeLessThan(filterAt);
    expect(filterAt).toBeLessThan(diffAt);
  });

  it('G2 the evidence upload keeps the whole evidence/ folder (raw list included), 90 days, always', () => {
    const up = applySteps().find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(String(asObj(up?.with).path).trim()).toBe('evidence/');
    expect(up?.if).toBe('always()');
  });

  it('G2 run: a migration that only adds tables (the six kit tables, store_settings = 1) passes the row-count check', () => {
    const after = withKitTables(BEFORE);
    const r = runPostStep(BEFORE, after);
    expect(r.out).not.toContain('row counts changed');
    expect(r.status, r.out).toBe(0);
    expect(read(join(r.dir, 'evidence/row-counts-after.json'))).toBe(cliJson(BEFORE));
    // The raw list is kept unfiltered as evidence, new tables included.
    expect(read(join(r.dir, 'evidence/row-counts-after-all.json'))).toBe(cliJson(after));
  });

  it('G2 run: a changed count in an existing table still fails the step', () => {
    const after = withKitTables(BEFORE.map((x) => (x.table_name === 'products' ? { ...x, row_count: 372 } : x)));
    const r = runPostStep(BEFORE, after);
    expect(r.out).toContain('::error::row counts changed');
    expect(r.status).not.toBe(0);
  });

  it('G2 run: a table present before and missing after still fails the step', () => {
    const after = withKitTables(BEFORE.filter((x) => x.table_name !== 'product_images'));
    const r = runPostStep(BEFORE, after);
    expect(r.out).toContain('::error::row counts changed');
    expect(r.status).not.toBe(0);
  });

  it('G2 run: unchanged tables and no new table pass (the 03b case stays green)', () => {
    const r = runPostStep(BEFORE, BEFORE);
    expect(r.status, r.out).toBe(0);
    expect(read(join(r.dir, 'evidence/row-counts-after.json'))).toBe(cliJson(BEFORE));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 2. ci.yml perf path filter (spec §4.5, plan step 3)
// ---------------------------------------------------------------------------------------------------------------
const perfPatterns = (): string[] => {
  const changes = asObj(asObj(asObj(parseYaml(read(CI))).jobs).changes);
  const step = ((changes.steps ?? []) as Step[]).find((s) => s.id === 'perf-filter');
  expect(step, 'changes job step id perf-filter').toBeDefined();
  const filters = String(asObj(step?.with).filters ?? '');
  return filters
    .split('\n')
    .map((l) => l.match(/^\s*-\s*'([^']+)'\s*$/)?.[1] ?? l.match(/^\s*-\s*"?([^"\s]+)"?\s*$/)?.[1])
    .filter((p): p is string => !!p);
};
/** picomatch subset used by dorny/paths-filter for these patterns: `**` any depth, `*` within one segment. */
const globMatch = (pattern: string, path: string): boolean => {
  const re = pattern
    .split(/(\*\*|\*)/)
    .map((part) => (part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${re}$`).test(path);
};

describe('AC-34 ci.yml perf filter covers the 04a code it measures', () => {
  const NEW_LINES = [
    'src/app/admin/kits/**',
    'src/app/api/v1/kits/**',
    'src/app/api/v1/poojas/**',
    'src/components/kits/**',
    'src/components/admin/kits/**',
  ];
  const KEPT_LINES = [
    'supabase/**',
    'src/server/services/catalogue*',
    'src/app/(store)/**',
    'src/app/api/v1/catalogue/**',
    'src/app/admin/catalogue/**',
    'src/app/admin/inventory/**',
    'src/server/services/admin-*',
    'src/server/services/stock*',
  ];

  it.each(NEW_LINES)('AC-34 perf filter lists %s', (p) => {
    expect(perfPatterns()).toContain(p);
  });

  it('AC-34 the earlier perf filter lines are all kept, and none is a negation', () => {
    const pats = perfPatterns();
    for (const p of KEPT_LINES) expect(pats).toContain(p);
    expect(pats.filter((p) => p.startsWith('!'))).toEqual([]);
  });

  it.each([
    'supabase/migrations/20261225000100_poojas_kits.sql',
    'src/server/services/catalogue-kits.ts',
    'src/server/services/admin-kits.ts',
    'src/app/(store)/kits/[slug]/page.tsx',
    'src/app/(store)/poojas/page.tsx',
    'src/app/admin/kits/[id]/tiers/[tierId]/page.tsx',
    'src/app/admin/kits/price-check/page.tsx',
    'src/app/api/v1/kits/[slug]/route.ts',
    'src/app/api/v1/poojas/route.ts',
    'src/components/kits/kit-card.tsx',
    'src/components/admin/kits/tier-editor.tsx',
  ])('AC-34 a change to %s triggers the perf job', (file) => {
    expect(perfPatterns().some((p) => globMatch(p, file))).toBe(true);
  });

  it('glob helper self-check: * stays within one segment, ** crosses segments', () => {
    expect(globMatch('src/server/services/admin-*', 'src/server/services/admin-kits.ts')).toBe(true);
    expect(globMatch('src/server/services/admin-*', 'src/server/services/x/admin-kits.ts')).toBe(false);
    expect(globMatch('src/components/kits/**', 'src/components/kits/a/b.tsx')).toBe(true);
    expect(globMatch('src/components/kits/**', 'src/components/kitsx/b.tsx')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3. scripts/check-db-types.sh keeps the generated types as evidence (P3)
// ---------------------------------------------------------------------------------------------------------------
function runTypesScript(committed: string, generated: string): StepResult {
  const dir = tempDir();
  mkdirSync(join(dir, 'src/types'), { recursive: true });
  writeFileSync(join(dir, 'src/types/database.ts'), committed);
  writeFileSync(join(dir, 'generated.ts'), generated);
  const bin = fakeSupabase(
    dir,
    [
      'if [ "$1 $2 $3" = "gen types typescript" ] && [ "${4:-}" = "--local" ]; then cat "$FAKE_DIR/generated.ts"; exit 0; fi',
      'echo "fake supabase: unexpected call: $*" >&2; exit 97',
    ].join('\n'),
  );
  const r = spawnSync('bash', [TYPES_SCRIPT], {
    cwd: dir,
    env: { NODE_ENV: 'test', PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: dir, FAKE_DIR: dir },
    encoding: 'utf8',
  });
  return { status: r.status ?? -1, out: `${r.stdout}\n${r.stderr}`, dir };
}

describe('P3 check-db-types.sh copies the generated types to test-results/db/database.generated.ts before the diff', () => {
  const GENERATED = 'export type Database = {\n  public: { Tables: { kits: {} } }\n}\n';
  const OLD = 'export type Database = {\n  public: { Tables: {} }\n}\n';

  it('P3 static: the copy to test-results/db/database.generated.ts comes before the diff', () => {
    const lines = read(TYPES_SCRIPT)
      .split('\n')
      .filter((l) => !/^\s*#/.test(l));
    const copyAt = lines.findIndex((l) => l.includes('test-results/db/database.generated.ts'));
    const diffAt = lines.findIndex((l) => /diff -u src\/types\/database\.ts/.test(l));
    expect(copyAt, 'a line writing test-results/db/database.generated.ts').toBeGreaterThanOrEqual(0);
    expect(diffAt).toBeGreaterThanOrEqual(0);
    expect(copyAt).toBeLessThan(diffAt);
  });

  it('P3 run: types differ → exit 1, and the generated file is kept exactly as generated', () => {
    const r = runTypesScript(OLD, GENERATED);
    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain('differs from the migrations');
    const kept = join(r.dir, 'test-results/db/database.generated.ts');
    expect(existsSync(kept), 'test-results/db/database.generated.ts exists after a failed check').toBe(true);
    expect(read(kept)).toBe(GENERATED);
  });

  it('P3 run: types match → exit 0, the generated file is kept too, and the committed file is untouched', () => {
    const r = runTypesScript(GENERATED, GENERATED);
    expect(r.status, r.out).toBe(0);
    expect(read(join(r.dir, 'test-results/db/database.generated.ts'))).toBe(GENERATED);
    expect(read(join(r.dir, 'src/types/database.ts'))).toBe(GENERATED);
  });

  it('P3 ci.yml db job: the types check runs before the evidence upload, which always runs and holds test-results/', () => {
    const db = asObj(asObj(asObj(parseYaml(read(CI))).jobs).db);
    const steps = (db.steps ?? []) as Step[];
    const typesAt = steps.findIndex((s) => /bash scripts\/check-db-types\.sh/.test(String(s.run ?? '')));
    const upAt = steps.findIndex((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(typesAt).toBeGreaterThanOrEqual(0);
    expect(upAt).toBeGreaterThan(typesAt);
    expect(steps[upAt].if).toBe('always()');
    expect(String(asObj(steps[upAt].with).path)).toContain('test-results/');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4. 04a dev-checks: pre.sql and post.sql
// ---------------------------------------------------------------------------------------------------------------
/** SQL without comments and with single-quoted literals blanked (so names in strings are not "calls"). */
const sqlCode = (sql: string): string =>
  sql
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n')
    .trim();
const withoutStrings = (sql: string): string => sql.replace(/'(?:[^']|'')*'/g, "''");
const devCheck = (f: 'pre.sql' | 'post.sql'): string => {
  const p = join(DEV_CHECKS, f);
  expect(existsSync(p), `sdlc/features/04a-poojas-kits/dev-checks/${f} exists`).toBe(true);
  return sqlCode(read(p));
};

describe('G2 04a dev-checks are read-only and never call a write function', () => {
  it.each(['pre.sql', 'post.sql'] as const)('G2 %s is one SELECT with no write, grant or do keyword', (f) => {
    const sql = devCheck(f);
    expect(sql).toMatch(/^(select|with)\b/i);
    expect(sql.replace(/;\s*$/, '')).not.toContain(';');
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|alter|create|drop|grant|revoke|do|call|copy|set)\b\s/i);
  });

  // Every feature's dev-check SQL (03b today, 04a from step 3): the kit write functions join the forbidden list.
  const allDevChecks = readdirSync(join(ROOT, 'sdlc/features'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const dir = join(ROOT, 'sdlc/features', d.name, 'dev-checks');
      return existsSync(dir) ? readdirSync(dir).map((f) => `sdlc/features/${d.name}/dev-checks/${f}`) : [];
    });

  it('G2 the 04a pre and post checks are among the dev-check files', () => {
    expect(allDevChecks).toContain('sdlc/features/04a-poojas-kits/dev-checks/pre.sql');
    expect(allDevChecks).toContain('sdlc/features/04a-poojas-kits/dev-checks/post.sql');
  });

  it.each(['scripts/dev-db/row-counts.sql', 'scripts/dev-db/ledger-drift.sql', ...allDevChecks])(
    'G2 %s calls no write function (save_kit_tier, set_kit_tier_active, stock and price writes)',
    (f) => {
      expect(withoutStrings(sqlCode(read(join(ROOT, f))))).not.toMatch(WRITE_FUNCTIONS);
    },
  );

  it('forbidden-call self-check: a call is caught, a name in a string or a regprocedure literal is not', () => {
    expect(withoutStrings('select public.save_kit_tier (null)')).toMatch(WRITE_FUNCTIONS);
    expect(withoutStrings('select set_kit_tier_active(null, true, now())')).toMatch(WRITE_FUNCTIONS);
    expect(withoutStrings("select 1 where p.proname in ('save_kit_tier', 'set_kit_tier_active')")).not.toMatch(WRITE_FUNCTIONS);
    expect(withoutStrings("select 'public.save_kit_tier(uuid)'::regprocedure")).not.toMatch(WRITE_FUNCTIONS);
  });
});

describe('G2 04a pre.sql: kit tables absent, 03b baseline present, ledger drift 0', () => {
  it.each(KIT_TABLES)('G2 pre.sql checks that %s does not exist yet', (t) => {
    expect(devCheck('pre.sql')).toMatch(new RegExp(`'${t}'|public\\.${t}\\b`));
  });

  it('G2 pre.sql checks the 03b objects are already on dev (03a/03b applied first)', () => {
    expect(devCheck('pre.sql')).toMatch(/adjust_stock|bulk_price_apply|bulk_price_preview|admin_low_stock|admin_stock_history/);
  });

  it('G2 pre.sql checks stock ledger drift is 0 rows', () => {
    expect(devCheck('pre.sql')).toMatch(/stock_ledger_drift\s*\(\s*\)/);
  });
});

describe('G2 04a post.sql: six tables present and empty except one store_settings row, §4.3 grants', () => {
  it.each(KIT_TABLES)('G2 post.sql reads %s', (t) => {
    expect(devCheck('post.sql')).toMatch(new RegExp(`from\\s+public\\.${t}\\b`, 'i'));
  });

  it('G2 post.sql expects exactly one store_settings row', () => {
    expect(devCheck('post.sql')).toMatch(/public\.store_settings[\s\S]{0,40}?(<>|!=|=)\s*1\b/i);
  });

  it.each(KIT_FUNCTIONS)('G2 post.sql checks the grants of %s', (fn) => {
    expect(devCheck('post.sql')).toMatch(new RegExp(`\\b${fn}\\b`));
  });

  it('G2 post.sql reads privileges with has_table_privilege and has_function_privilege for the API roles', () => {
    const sql = devCheck('post.sql');
    expect(sql).toMatch(/has_table_privilege\s*\(/i);
    expect(sql).toMatch(/has_function_privilege\s*\(/i);
    for (const role of ['anon', 'authenticated', 'service_role']) expect(sql).toContain(`'${role}'`);
  });
});

describe('kits-ci helpers self-check', () => {
  it('fake supabase and bash are runnable here (otherwise the run cases above prove nothing)', () => {
    expect(execFileSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' }).trim()).toBe('ok');
    expect(execFileSync('jq', ['-n', '1'], { encoding: 'utf8' }).trim()).toBe('1');
  });
});
