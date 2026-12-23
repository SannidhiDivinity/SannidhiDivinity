// 04a step 7 (whole file; plan "Deviations from plan": the migration lands whole) — scope of the 04a migration and its
// rollback (spec Part A §4.2–§4.4; AC-31, AC-32, NFR-S2; plan P1, P2). Static check, no database.
//   File = spec §4.2 and rollback = spec §4.4, whitespace-normalised (read from sdlc/features/04a-poojas-kits/spec.md,
//   so a change to either side without the other fails; the architect owns both).
//   AC-32 only adds objects: the only statements outside function bodies are create table / domain / index / trigger /
//         function / policy, the two `alter table public.kits add constraint …_fk`, `enable row level security` on the six
//         new tables, one `insert into public.store_settings default values`, and revoke / grant; never `create or
//         replace`, `drop`, `alter` of an existing object, `update`, `delete` or `truncate`; triggers only on the six new
//         tables; every 01–03b migration and rollback file is byte-for-byte unchanged (sha256 pinned below).
//   AC-31 each new table and each public function is revoked from public, anon, authenticated and service_role before
//         its grants; the grants are exactly the §4.3 matrix (anon never on a table; no DELETE; no column-level grant);
//         every private helper is revoked from the four roles and never granted.
//   NFR-S2 every created function sets search_path = ''; SECURITY DEFINER exactly on the fifteen public functions and
//         the two guards and the audit trigger.
//   Rollback: one begin … commit; the ROLLBACK_BLOCKED guard first; drops every created function, table and the domain,
//         `if exists`, the two kits FKs before kit_tiers; nothing else; no cascade.
// Red first (today's repo): the migration and rollback files do not exist, so every case fails on its existence check.
// Parsing: comments, quoted strings and dollar-quoted bodies are removed before splitting on `;` (as migration-grants).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const MIGRATION = 'supabase/migrations/20261225000100_poojas_kits.sql';
const ROLLBACK = 'supabase/rollbacks/20261225000100_poojas_kits.down.sql';
const SPEC = 'sdlc/features/04a-poojas-kits/spec.md';
const API_ROLES = ['public', 'anon', 'authenticated', 'service_role'];

// Literal copies of spec Part A §4.2 / §4.3 (never imported from src/).
const NEW_TABLES = ['store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components'];
const TABLE_GRANTS: Record<string, string[]> = {
  store_settings: ['select', 'update'],
  pooja_types: ['insert', 'select', 'update'],
  poojas: ['insert', 'select', 'update'],
  kits: ['insert', 'select', 'update'],
  kit_tiers: ['select'],
  kit_tier_components: ['select'],
};
const ADMIN_FUNCTIONS = [
  'public.save_kit_tier',
  'public.set_kit_tier_active',
  'public.admin_kits',
  'public.admin_kit_tiers',
  'public.admin_kit_tier_lines',
  'public.admin_kit_tier_preview',
  'public.admin_kit_price_check',
  'public.admin_kit_usage',
  'public.admin_kit_variant_search',
];
const PUBLIC_READS = [
  'public.catalogue_offerings',
  'public.catalogue_pooja_types',
  'public.catalogue_poojas',
  'public.catalogue_pooja',
  'public.catalogue_kits',
  'public.catalogue_kit',
];
const PRIVATE_HELPERS = [
  'private.kit_image_guard',
  'private.kit_price',
  'private.kit_price_check',
  'private.kit_line_rank',
  'private.kit_check_pricing',
  'private.kit_parse_lines',
  'private.kit_tier_quotes',
  'private.kit_tier_allocation',
  'private.kit_tiers_guard',
  'private.kits_guard',
  'private.audit_kit_change',
  'private.kit_lines_json',
];
const DEFINER_PRIVATE = ['private.kit_tiers_guard', 'private.kits_guard', 'private.audit_kit_change'];

// AC-32: every 01–03b migration and rollback, byte for byte (sha256 of the committed files, 2026-12-23).
const FROZEN_FILES: Record<string, string> = {
  'supabase/migrations/20261220000100_identity.sql': '3880ff547e83b992ccf85e2214d75f33c197b4473d8cb9de8266fc8f575ff1ff',
  'supabase/migrations/20261221000100_catalogue.sql': 'e0b1544346e7c1fc08ba5556baca9529c846b3b5e326f496807d0380fb316193',
  'supabase/migrations/20261221000200_inventory.sql': '7abf334923513a488798434d7b92a192278e2868bff3ee0a24242c7c5e6096b4',
  'supabase/migrations/20261221000300_catalogue_read.sql': '51059f8521d4977c6d558ee3fa31352774c8d8fcb1d82f25b020631042b4de41',
  'supabase/migrations/20261221000400_catalogue_storage.sql': '53b62d9bd6671ad4be3051eeb015ded54d367221cb87471967267004e4db2023',
  'supabase/migrations/20261221000500_category_depth_lock.sql': '41f987b29ae27eb52f8dd54901bee12ef752fbd6198c5ff1c07918f8552ef288',
  'supabase/migrations/20261221000600_catalogue_tables_staff_only.sql': '5186e9a770aae5d0e0fd72bbbfadbed5e253f5f69d6bf9d1e0c6519a39b65167',
  'supabase/migrations/20261222000100_explicit_api_grants.sql': 'd295c7887a002101c0a7587fd6db393b1cecb499cc196eb420b94796dcea2105',
  'supabase/migrations/20261223000100_admin_catalogue.sql': '1de72fc41f48a949b74d8de680af427c1a4180ba1860bbe76834e8353386baa9',
  'supabase/migrations/20261224000100_stock_adjust_type.sql': 'dc1c7e4162cf0c41f3297e80de871facbb9f0f4d9550fd9e087399465ad9c8c5',
  'supabase/migrations/20261224000200_stock_ops_pricing.sql': '81900698ea3d1a9268b456bf84dc34fe040005ed328ddd40bdf1c25c999130c1',
  'supabase/rollbacks/20261220000100_identity.down.sql': '617a1d135feb17d034c20bf53bd56a0dd840ce95d5eb86b3cf9b9b3721d208e9',
  'supabase/rollbacks/20261221000100_catalogue.down.sql': 'ed683f2b9546578d9384d59d8cbfbebe2ab884eba5631708b0d1967992fa7942',
  'supabase/rollbacks/20261221000200_inventory.down.sql': '4a4a25f5bdcbe7330cbbef1473e2f8270d80bcc31b8e4735ac29c8fad321e03b',
  'supabase/rollbacks/20261221000300_catalogue_read.down.sql': '40423758eda552cfc911c0f7bbf669c9c23acab6e299a0e29a8815ef35ca761e',
  'supabase/rollbacks/20261221000400_catalogue_storage.down.sql': '5480f604fcf366390c95527797893e8abc483b5e96e500719a76bcf4007ad950',
  'supabase/rollbacks/20261221000500_category_depth_lock.down.sql': '59938ffd645f8a79be7eaf3e69b87a5a18f3aedf7262546d5f515263bc425687',
  'supabase/rollbacks/20261221000600_catalogue_tables_staff_only.down.sql': '75b148c623644ff1e6b9aba98e711148111b3c6bcf3eddcd0091a9c6cdd0a140',
  'supabase/rollbacks/20261222000100_explicit_api_grants.down.sql': '06cbfe194e4724015b840742edf0b8ac5cbf0823151fcae4e3292677469fe9f6',
  'supabase/rollbacks/20261223000100_admin_catalogue.down.sql': '24ec0718c3b439ac5effe53051cef50dc652f4b44ebf25419ec6f0b5123bd1d9',
  'supabase/rollbacks/20261224000100_stock_adjust_type.down.sql': '5d470f3e3cf331579396419b1b53b076867ae21bd45ba09fbfaa50ae4d91e621',
  'supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql': 'f26422e5acc1a364e3bed7f682de643b4dd9f645ab978421bb48afa7fb96448d',
};

/** Remove -- and block comments, '…' strings, and $tag$…$tag$ bodies (same as migration-grants.test.ts). */
function stripSql(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith('--')) {
      const nl = text.indexOf('\n', i);
      i = nl === -1 ? text.length : nl;
      continue;
    }
    if (rest.startsWith('/*')) {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      out += ' ';
      continue;
    }
    const dollar = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
    if (dollar) {
      const tag = dollar[0];
      const end = text.indexOf(tag, i + tag.length);
      i = end === -1 ? text.length : end + tag.length;
      out += " '' ";
      continue;
    }
    if (text[i] === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'" && text[j + 1] === "'") j += 2;
        else if (text[j] === "'") break;
        else j += 1;
      }
      i = j + 1;
      out += " '' ";
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
const statements = (text: string): string[] => stripSql(text).split(';').map(norm).filter(Boolean);
const namedFunctions = (fragment: string): string[] =>
  [...fragment.matchAll(/\b(public|private)\.([a-z_][a-z0-9_]*)\s*\(/g)].map((m) => `${m[1]}.${m[2]}`);
const namedTables = (fragment: string): string[] =>
  [...fragment.matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\b(?!\s*\()/g)].map((m) => m[1]);
const roleList = (s: string): string[] =>
  s
    .replace(/\b(cascade|restrict)\b/g, '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

const has = (rel: string): boolean => existsSync(join(ROOT, rel));
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
const ws = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The first ```sql block after a spec heading (raw text). */
function specBlock(heading: RegExp): string {
  const spec = read(SPEC);
  const at = spec.search(heading);
  if (at === -1) return '';
  const open = spec.indexOf('```sql', at);
  const close = spec.indexOf('\n```', open + 6);
  return open === -1 || close === -1 ? '' : spec.slice(open + 6, close);
}

const migration = (): string[] => statements(read(MIGRATION));
const createdFunctions = (): { name: string; s: string }[] =>
  migration()
    .filter((s) => /^create (or replace )?function /.test(s))
    .map((s) => ({ name: /^create (?:or replace )?function ([a-z_]+\.[a-z_0-9]+)\s*\(/.exec(s)?.[1] ?? s, s }));

function revokeIndex(all: string[], kind: 'table' | 'function', name: string): number {
  return all.findIndex((s) => {
    const m =
      kind === 'table'
        ? /^revoke all(?: privileges)? on (?:table )?(.+) from (.+)$/.exec(s)
        : /^revoke (?:all|execute)(?: privileges)? on function (.+) from (.+)$/.exec(s);
    if (!m) return false;
    const names = kind === 'table' ? namedTables(m[1]) : namedFunctions(m[1]);
    return names.includes(kind === 'table' ? name : name) && API_ROLES.every((r) => roleList(m[2]).includes(r));
  });
}

describe('04a migration file (spec §4.2)', () => {
  it('AC-32 migration and rollback exist; the migration is the last file and names its rollback', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    expect(has(ROLLBACK), ROLLBACK).toBe(true);
    const files = readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
    expect(files[files.length - 1]).toBe('20261225000100_poojas_kits.sql');
    expect(read(MIGRATION)).toContain(ROLLBACK);
  });

  it('P1 the migration equals spec Part A §4.2 (whitespace-normalised)', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const spec = specBlock(/^### 4\.2 Migration/m);
    expect(spec.length, 'spec §4.2 sql block found').toBeGreaterThan(10_000);
    expect(ws(read(MIGRATION))).toBe(ws(spec));
  });

  it('AC-32 every 01–03b migration and rollback file is byte-for-byte unchanged', () => {
    const changed = Object.entries(FROZEN_FILES)
      .filter(([rel, sha]) => !has(rel) || createHash('sha256').update(readFileSync(join(ROOT, rel))).digest('hex') !== sha)
      .map(([rel]) => rel);
    expect(changed).toEqual([]);
    const migrations = readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql'));
    expect(migrations.sort()).toEqual(
      [...Object.keys(FROZEN_FILES).filter((f) => f.startsWith('supabase/migrations/')).map((f) => f.split('/').pop()), '20261225000100_poojas_kits.sql'].sort(),
    );
  });

  it('AC-32 only adds objects: every statement outside bodies is one of the allowed kinds', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const kinds = migration().map((s) => {
      if (/^create table public\.[a-z_]+ \(/.test(s)) return 'create table';
      if (/^create domain public\.kit_image_path as text /.test(s)) return 'create domain';
      if (/^create (unique )?index [a-z_]+ on public\.[a-z_]+ /.test(s)) return 'create index';
      if (/^create trigger [a-z_]+ (before|after) /.test(s)) return 'create trigger';
      if (/^create function (public|private)\.[a-z_]+\s*\(/.test(s)) return 'create function';
      if (/^create policy [a-z_]+ on public\.[a-z_]+ /.test(s)) return 'create policy';
      if (/^alter table public\.kits add constraint kits_(default|popular)_tier_fk foreign key /.test(s)) return 'kits fk';
      if (/^alter table public\.[a-z_]+ enable row level security$/.test(s)) return 'enable rls';
      if (s === 'insert into public.store_settings default values') return 'settings row';
      if (/^(revoke|grant) /.test(s)) return 'privilege';
      return `UNEXPECTED: ${s.slice(0, 120)}`;
    });
    expect(kinds.filter((k) => k.startsWith('UNEXPECTED'))).toEqual([]);
    expect(kinds.filter((k) => k === 'create table')).toHaveLength(6);
    expect(kinds.filter((k) => k === 'create domain')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'kits fk')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'enable rls')).toHaveLength(6);
    expect(kinds.filter((k) => k === 'settings row')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'create policy')).toHaveLength(13);
  });

  it('AC-32 tables, RLS, indexes, triggers and policies touch only the six new tables', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const all = migration();
    const created = all.map((s) => /^create table public\.([a-z_]+) /.exec(s)?.[1]).filter(Boolean);
    expect([...created].sort()).toEqual([...NEW_TABLES].sort());
    const onTable = (re: RegExp) => all.map((s) => re.exec(s)?.[1]).filter((t): t is string => !!t);
    const outside = [
      ...onTable(/^alter table public\.([a-z_]+) /),
      ...onTable(/^create (?:unique )?index [a-z_]+ on public\.([a-z_]+) /),
      ...onTable(/^create trigger [a-z_]+ .* on public\.([a-z_]+) /),
      ...onTable(/^create policy [a-z_]+ on public\.([a-z_]+) /),
    ].filter((t) => !NEW_TABLES.includes(t));
    expect(outside).toEqual([]);
    expect(onTable(/^alter table public\.([a-z_]+) enable row level security$/).sort()).toEqual([...NEW_TABLES].sort());
    expect(all.filter((s) => /\bforce row level security\b/.test(s))).toEqual([]);
  });

  it('AC-32 never replaces, drops or alters an existing object and writes no existing row', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const offenders = migration().filter(
      (s) =>
        /^(create or replace|drop |truncate|delete |update |alter (function|type|domain|policy|trigger|schema|default privileges|view|index|sequence)|comment on|alter table public\.(?!kits add constraint|[a-z_]+ enable row level security))/.test(
          s,
        ) || /\bowner to\b/.test(s),
    );
    expect(offenders).toEqual([]);
  });

  it('AC-32 creates exactly the fifteen public functions and the twelve private helpers', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    expect(createdFunctions().map((f) => f.name).sort()).toEqual([...ADMIN_FUNCTIONS, ...PUBLIC_READS, ...PRIVATE_HELPERS].sort());
  });

  it("NFR-S2 every created function sets search_path = ''", () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    expect(createdFunctions().filter((f) => !/\bset search_path = ''/.test(f.s)).map((f) => f.name)).toEqual([]);
  });

  it('NFR-S2 SECURITY DEFINER exactly on the fifteen public functions, the two guards and the audit trigger', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const definer = createdFunctions()
      .filter((f) => /\bsecurity definer\b/.test(f.s))
      .map((f) => f.name);
    expect(definer.sort()).toEqual([...ADMIN_FUNCTIONS, ...PUBLIC_READS, ...DEFINER_PRIVATE].sort());
  });
});

describe('04a grants (AC-31, spec §4.3)', () => {
  it('AC-31 each new table is revoked from public, anon, authenticated, service_role after create and before its grants', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const all = migration();
    for (const t of NEW_TABLES) {
      const createdAt = all.findIndex((s) => s.startsWith(`create table public.${t} (`));
      const revokeAt = revokeIndex(all, 'table', t);
      const grants = all
        .map((s, i) => ({ i, m: /^grant (.+?) on (?:table )?(public\..+) to (.+)$/.exec(s) }))
        .filter((g) => !!g.m && !/^function /.test(g.m[2]) && namedTables(g.m[2]).includes(t));
      expect(createdAt, `${t} created`).toBeGreaterThanOrEqual(0);
      expect(revokeAt, `${t} revoked from all four roles after create`).toBeGreaterThan(createdAt);
      expect(grants.length, `${t} granted`).toBeGreaterThan(0);
      for (const g of grants) expect(g.i, `${t}: revoke before grant`).toBeGreaterThan(revokeAt);
    }
  });

  it('AC-31 table grants are exactly §4.3: authenticated and service_role only, no DELETE, no column list', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const got: Record<string, Set<string>> = {};
    for (const s of migration()) {
      const m = /^grant (.+?) on (?:table )?(public\..+) to (.+)$/.exec(s);
      if (!m || /^function /.test(m[2])) continue;
      expect(m[1], `no column-level grant: ${s}`).not.toMatch(/\(/);
      expect(roleList(m[3]).sort(), `table grantees: ${s}`).toEqual(['authenticated', 'service_role']);
      for (const t of namedTables(m[2])) {
        got[t] ??= new Set();
        for (const p of m[1].split(',').map((x) => x.trim())) got[t].add(p);
      }
    }
    expect(Object.fromEntries(Object.entries(got).map(([t, ps]) => [t, [...ps].sort()]))).toEqual(TABLE_GRANTS);
  });

  it('AC-31 each public function is revoked from the four roles before its only grant (§4.3 grantees)', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const all = migration();
    for (const fn of [...ADMIN_FUNCTIONS, ...PUBLIC_READS]) {
      const createdAt = all.findIndex((s) => new RegExp(`^create function ${fn.replace('.', '\\.')}\\s*\\(`).test(s));
      const revokeAt = revokeIndex(all, 'function', fn);
      const grants = all
        .map((s, i) => ({ i, m: /^grant (.+?) on function (.+) to (.+)$/.exec(s) }))
        .filter((g) => !!g.m && namedFunctions(g.m[2]).includes(fn));
      expect(createdAt, `${fn}: created`).toBeGreaterThanOrEqual(0);
      expect(revokeAt, `${fn}: revoked after create`).toBeGreaterThan(createdAt);
      expect(grants.length, `${fn}: exactly one grant`).toBe(1);
      expect(grants[0].i, `${fn}: revoke before grant`).toBeGreaterThan(revokeAt);
      expect(grants[0].m![1].trim(), `${fn}: EXECUTE only`).toBe('execute');
      expect(roleList(grants[0].m![3]).sort(), `${fn}: grantees`).toEqual(
        ADMIN_FUNCTIONS.includes(fn) ? ['authenticated'] : ['anon', 'authenticated', 'service_role'],
      );
    }
  });

  it('AC-31 every private helper is revoked from the four roles and never granted', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const all = migration();
    for (const fn of PRIVATE_HELPERS) {
      expect(revokeIndex(all, 'function', fn), `${fn}: revoked from public, anon, authenticated, service_role`).toBeGreaterThanOrEqual(0);
      expect(all.filter((s) => s.startsWith('grant') && namedFunctions(s).includes(fn)), `${fn}: no grant`).toEqual([]);
    }
  });

  it('AC-31 no default-privilege change and no grant on a schema or an existing object', () => {
    expect(has(MIGRATION), MIGRATION).toBe(true);
    const offenders = migration().filter((s) => {
      if (!/^(grant|revoke) /.test(s)) return false;
      if (/\b(default privileges|on schema|on all )\b/.test(s)) return true;
      const objs = /^(?:grant|revoke) .+? on function /.test(s) ? namedFunctions(s) : namedTables(s.replace(/ (to|from) .*$/, ''));
      const known = /^(?:grant|revoke) .+? on function /.test(s)
        ? [...ADMIN_FUNCTIONS, ...PUBLIC_READS, ...PRIVATE_HELPERS]
        : NEW_TABLES;
      return objs.some((o) => !known.includes(o));
    });
    expect(offenders).toEqual([]);
  });
});

describe('04a rollback (spec §4.4)', () => {
  const rollback = (): string[] => statements(read(ROLLBACK));

  it('P1 the rollback equals spec Part A §4.4 (whitespace-normalised)', () => {
    expect(has(ROLLBACK), ROLLBACK).toBe(true);
    const spec = specBlock(/^### 4\.4 Rollback/m);
    expect(spec.length, 'spec §4.4 sql block found').toBeGreaterThan(500);
    expect(ws(read(ROLLBACK))).toBe(ws(spec));
  });

  it('one transaction; the ROLLBACK_BLOCKED guard is the first statement after begin', () => {
    expect(has(ROLLBACK), ROLLBACK).toBe(true);
    const all = rollback();
    expect(all[0]).toBe('begin');
    expect(all[all.length - 1]).toBe('commit');
    expect(all.filter((s) => s === 'begin' || s === 'commit')).toEqual(['begin', 'commit']);
    expect(all[1]).toMatch(/^do ''$/);
    expect(read(ROLLBACK)).toMatch(/raise exception 'ROLLBACK_BLOCKED/);
  });

  it('drops every created function, table and the domain with if exists; FKs before kit_tiers; nothing else; no cascade', () => {
    expect(has(ROLLBACK), ROLLBACK).toBe(true);
    const body = rollback().slice(2, -1);
    const unexpected = body.filter(
      (s) =>
        !/^drop function if exists /.test(s) &&
        !/^drop table if exists public\.[a-z_]+$/.test(s) &&
        s !== 'drop domain if exists public.kit_image_path' &&
        s !== 'alter table if exists public.kits drop constraint if exists kits_default_tier_fk, drop constraint if exists kits_popular_tier_fk',
    );
    expect(unexpected).toEqual([]);
    const droppedFns = body.filter((s) => s.startsWith('drop function')).flatMap((s) => namedFunctions(s));
    expect([...new Set(droppedFns)].sort()).toEqual([...ADMIN_FUNCTIONS, ...PUBLIC_READS, ...PRIVATE_HELPERS].sort());
    const droppedTables = body.map((s) => /^drop table if exists public\.([a-z_]+)$/.exec(s)?.[1]).filter(Boolean);
    expect([...droppedTables].sort()).toEqual([...NEW_TABLES].sort());
    const fkAt = body.findIndex((s) => s.startsWith('alter table if exists public.kits drop constraint'));
    expect(fkAt).toBeGreaterThanOrEqual(0);
    expect(fkAt).toBeLessThan(body.indexOf('drop table if exists public.kit_tiers'));
    expect(body.indexOf('drop table if exists public.kit_tier_components')).toBeLessThan(body.indexOf('drop table if exists public.kit_tiers'));
    expect(body.filter((s) => /\bcascade\b/.test(s))).toEqual([]);
  });
});

describe('self-checks of the parsers', () => {
  it('the spec blocks are found and differ from each other', () => {
    const m = specBlock(/^### 4\.2 Migration/m);
    const r = specBlock(/^### 4\.4 Rollback/m);
    expect(m).toMatch(/create table public\.store_settings/);
    expect(r).toMatch(/ROLLBACK_BLOCKED/);
    expect(ws(m)).not.toBe(ws(r));
  });

  it('statements ignore bodies and comments; revokeIndex needs all four roles', () => {
    const sql = `-- drop table public.x;
create function private.f() returns void language plpgsql set search_path = '' as $$
begin update public.products set name = 'x'; end $$;
revoke all on function private.f() from public, anon, authenticated;
revoke all on function private.f() from public, anon, authenticated, service_role;`;
    const s = statements(sql);
    expect(s).toHaveLength(3);
    expect(s.some((x) => x.includes('update'))).toBe(false);
    expect(revokeIndex(s, 'function', 'private.f')).toBe(2);
  });
});
