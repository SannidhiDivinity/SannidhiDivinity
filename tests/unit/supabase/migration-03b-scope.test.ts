// 03b steps 2–7 — scope of the two 03b migrations and their rollbacks (spec Part A §4; AC-30, AC-31, AC-32, AC-33,
// NFR-S2, NFR-S4; plan "Migrations", P8). Static check, no database.
//   File 1 (20261224000100_stock_adjust_type.sql): exactly one statement,
//         `alter type public.stock_movement_type add value if not exists 'adjust' after 'release'`; rollback 1 is the
//         deliberate no-op `begin; commit;`.
//   File 2 (20261224000200_stock_ops_pricing.sql):
//     §1   the only table DDL: stock_movements add column reason_code text, drop + re-add stock_movements_delta_shape,
//          add stock_movements_adjust_reason; the CHECK's reason-code lists equal the literal spec lists (down only:
//          damaged, expired, lost, returned_to_supplier; up only: found; either: count_correction, other)
//     §2–7 exactly five public functions and three private bulk helpers are created (plain `create`), plus
//          `create or replace private.audit_catalogue_change`; every one `set search_path = ''`; SECURITY DEFINER on
//          the five public functions and the audit trigger only (P8: never on the bulk helpers); volatility as §4;
//          each public function revoked from public, anon, authenticated, service_role BEFORE its single grant
//          (EXECUTE to authenticated); private helpers revoked from all four and never granted; adjust_stock's code
//          lists equal the CHECK's
//     §8   exactly one index, audit_log_batch_idx on public.audit_log; the trigger body equals the 03a body minus
//          the v_batch declaration and the three-line batch block (whitespace-normalised); the marker is reset
//     whole file: no table privilege, policy, RLS, default-privilege, schema, trigger or ownership change; no 02
//          read function named outside bodies (AC-31); no stock-core object named outside bodies (AC-32)
//   Rollback 2: one begin … commit; the ROLLBACK_BLOCKED guard is the first statement after begin; every 03b
//          function dropped `if exists`; audit_log_batch_idx dropped; private.audit_catalogue_change restored with
//          the 03a body exactly; both 03b constraints dropped and the 02 stock_movements_delta_shape restored
//          verbatim; reason_code dropped; nothing else.
// FR-8 (step 9, at the end of this file): the CHECK and adjust_stock lists equal ADJUST_REASONS from
// src/lib/validation/admin-stock.ts (loaded inside those tests only).
// Parsing: comments, quoted strings and dollar-quoted bodies are removed before splitting on `;` (as
// migration-grants.test.ts) for statement rules; raw text is used only where a rule reads literals or bodies.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const M1 = 'supabase/migrations/20261224000100_stock_adjust_type.sql';
const M2 = 'supabase/migrations/20261224000200_stock_ops_pricing.sql';
const R1 = 'supabase/rollbacks/20261224000100_stock_adjust_type.down.sql';
const R2 = 'supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql';
const M_02 = 'supabase/migrations/20261221000200_inventory.sql';
const M_03A = 'supabase/migrations/20261223000100_admin_catalogue.sql';
const API_ROLES = ['public', 'anon', 'authenticated', 'service_role'];

// Literal copies of spec Part A §4 (never imported from src/).
const PUBLIC_FUNCTIONS = [
  'public.adjust_stock',
  'public.admin_stock_history',
  'public.admin_low_stock',
  'public.bulk_price_preview',
  'public.bulk_price_apply',
];
const BULK_HELPERS = ['private.bulk_price_check_rule', 'private.bulk_price_new', 'private.bulk_price_row_error'];
const AUDIT_TRIGGER_FN = 'private.audit_catalogue_change';
const VOLATILITY: Record<string, 'volatile' | 'stable' | 'immutable'> = {
  'public.adjust_stock': 'volatile',
  'public.admin_stock_history': 'stable',
  'public.admin_low_stock': 'stable',
  'public.bulk_price_preview': 'stable',
  'public.bulk_price_apply': 'volatile',
  'private.bulk_price_check_rule': 'immutable',
  'private.bulk_price_new': 'immutable',
  'private.bulk_price_row_error': 'immutable',
};
const REASONS_DOWN_ONLY = ['damaged', 'expired', 'lost', 'returned_to_supplier'];
const REASONS_UP_ONLY = ['found'];
const REASONS_EITHER = ['count_correction', 'other'];

const STOCK_CORE =
  /\b(inventory_levels|receive_stock|reserve_stock|release_stock|stock_ledger_drift|receive_stock_core|check_stock_call|replay_stock_call|parse_stock_lines|stock_rank|inventory_levels_guard|create_inventory_level|stock_movements_block_mutation|stock_movements_no_update_delete|stock_movements_no_truncate|product_variants_sku_lock)\b/;
const READ_FUNCTIONS =
  /\b(?:public|private)\.(catalogue_products|catalogue_category_counts|catalogue_price_range|catalogue_product|catalogue_matches|category_visible|product_visible|is_catalogue_staff|has_role|set_row_meta|is_spec_list|categories_check_depth|admin_products|admin_stock_variants|reorder_product_images|admin_search_like)\b/;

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

/** Remove only -- line comments (keeps strings and bodies), for rules that read literals. */
const stripLineComments = (text: string): string =>
  text
    .split('\n')
    .map((line) => {
      // a -- inside a quoted literal does not occur in these files' rule-bearing lines
      const at = line.indexOf('--');
      return at === -1 ? line : line.slice(0, at);
    })
    .join('\n');

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

function statements(text: string): string[] {
  return stripSql(text)
    .split(';')
    .map(norm)
    .filter(Boolean);
}

const namedFunctions = (fragment: string): string[] =>
  [...fragment.matchAll(/\b(public|private)\.([a-z_][a-z0-9_]*)\s*\(/g)].map((m) => `${m[1]}.${m[2]}`);

const roleList = (s: string): string[] =>
  s
    .replace(/\b(cascade|restrict)\b/g, '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

const has = (rel: string): boolean => existsSync(join(ROOT, rel));
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

/** Raw text of `create [or replace] function <name>(…) … $tag$ … $tag$;` (first match outside -- comments), or null. */
function functionSource(rawWithComments: string, name: string): string | null {
  const raw = stripLineComments(rawWithComments);
  const re = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${name.replace('.', '\\.')}\\s*\\(`, 'i');
  const m = re.exec(raw);
  if (!m) return null;
  const open = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(raw.slice(m.index));
  if (!open) return null;
  const bodyStart = m.index + open.index + open[0].length;
  const bodyEnd = raw.indexOf(open[0], bodyStart);
  if (bodyEnd === -1) return null;
  const semi = raw.indexOf(';', bodyEnd + open[0].length);
  return raw.slice(m.index, semi === -1 ? raw.length : semi + 1);
}

/** The dollar-quoted body only. */
function functionBody(raw: string, name: string): string | null {
  const src = functionSource(raw, name);
  if (!src) return null;
  const open = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(src);
  if (!open) return null;
  const start = open.index + open[0].length;
  return src.slice(start, src.indexOf(open[0], start));
}

/** Quoted literals in a fragment, in order. */
const literals = (fragment: string): string[] => [...fragment.matchAll(/'([^']*)'/g)].map((m) => m[1]);

/** The raw text of an `add constraint <name> check (…)` statement in a file (comments removed). */
function constraintSource(raw: string, name: string): string | null {
  const text = stripLineComments(raw);
  const at = text.search(new RegExp(`add\\s+constraint\\s+${name}\\s+check`, 'i'));
  if (at === -1) return null;
  const semi = text.indexOf(';', at);
  return text.slice(at, semi === -1 ? text.length : semi);
}

/** Reason-code lists of a rule text: [down-only, up-only, either]. `code` is the column or parameter name. */
function reasonLists(rule: string, code: string, delta: string): { down: string[]; up: string[]; either: string[] } {
  const t = rule.replace(/\s+/g, ' ');
  const down = new RegExp(`${code} in \\(([^)]*)\\) and ${delta} < 0`).exec(t);
  const up = new RegExp(`${code} = '([a-z_]+)' and ${delta} > 0`).exec(t);
  const eitherIn = new RegExp(`${code} in \\(([^)]*)\\)\\)?(?! and ${delta})`, 'g');
  const either: string[] = [];
  for (const m of t.matchAll(eitherIn)) {
    if (down && m[1] === down[1]) continue;
    either.push(...literals(m[1]));
  }
  for (const m of t.matchAll(new RegExp(`\\(${code} = '([a-z_]+)'\\)`, 'g'))) either.push(m[1]);
  for (const m of t.matchAll(new RegExp(`${code} = '([a-z_]+)' and reason is not null`, 'g'))) either.push(m[1]);
  return {
    down: down ? literals(down[1]) : [],
    up: up ? [up[1]] : [],
    either: [...new Set(either)].sort(),
  };
}

const m2Exists = has(M2);
const m2 = (): string[] => statements(read(M2));
const created = (): { name: string; s: string }[] =>
  m2()
    .filter((s) => /^create (or replace )?function /.test(s))
    .map((s) => ({ name: /^create (?:or replace )?function ([a-z_]+\.[a-z_0-9]+)\s*\(/.exec(s)?.[1] ?? s, s }));

describe('03b migration 1: the adjust enum value (step 2)', () => {
  it('AC-32 migration 1 and rollback 1 exist', () => {
    expect(has(M1), M1).toBe(true);
    expect(has(R1), R1).toBe(true);
  });

  it('AC-32 migration 1 is exactly one statement: add value adjust after release', () => {
    expect(has(M1), M1).toBe(true);
    const stmts = stripLineComments(read(M1))
      .split(';')
      .map(norm)
      .filter(Boolean);
    expect(stmts).toEqual(["alter type public.stock_movement_type add value if not exists 'adjust' after 'release'"]);
  });

  it('AC-32 migration 1 header names its rollback file', () => {
    expect(has(M1), M1).toBe(true);
    expect(read(M1)).toContain(R1);
  });

  it('rollback 1 is the deliberate no-op (begin; commit;)', () => {
    expect(has(R1), R1).toBe(true);
    expect(statements(read(R1))).toEqual(['begin', 'commit']);
  });
});

describe('03b migration 2 scope (steps 3–7)', () => {
  it('migration 2 and rollback 2 exist; the header names the rollback', () => {
    expect(m2Exists, M2).toBe(true);
    expect(has(R2), R2).toBe(true);
    expect(read(M2)).toContain(R2);
  });

  it('AC-32 §1 the only table DDL is the listed stock_movements DDL', () => {
    expect(m2Exists, M2).toBe(true);
    const alters = m2().filter((s) => /^alter table\b/.test(s));
    expect(alters.map((s) => s.replace(/ check \(.*$/, ' check (…)'))).toEqual([
      'alter table public.stock_movements add column reason_code text',
      'alter table public.stock_movements drop constraint stock_movements_delta_shape',
      'alter table public.stock_movements add constraint stock_movements_delta_shape check (…)',
      'alter table public.stock_movements add constraint stock_movements_adjust_reason check (…)',
    ]);
  });

  it('AC-32 §1 no new table, type, enum value, domain, sequence, view or trigger; no drop, truncate or row change', () => {
    expect(m2Exists, M2).toBe(true);
    const offenders = m2().filter(
      (s) =>
        /^(create (unlogged |temp |temporary )?table|create type|create domain|create sequence|create (or replace )?(materialized )?view|alter type|alter domain|create (or replace )?(constraint )?trigger|drop |truncate|delete |insert |update |alter trigger)/.test(
          s,
        ) || /\badd value\b/.test(s),
    );
    expect(offenders).toEqual([]);
  });

  it('AC-2 / FR-8 §1 the adjust-reason CHECK lists equal the spec lists', () => {
    expect(m2Exists, M2).toBe(true);
    const check = constraintSource(read(M2), 'stock_movements_adjust_reason');
    expect(check, 'add constraint stock_movements_adjust_reason check (…)').not.toBeNull();
    const lists = reasonLists(check ?? '', 'reason_code', 'on_hand_delta');
    expect(lists.down).toEqual(REASONS_DOWN_ONLY);
    expect(lists.up).toEqual(REASONS_UP_ONLY);
    expect(lists.either).toEqual([...REASONS_EITHER].sort());
    expect(norm(check ?? '')).toMatch(/reason_code = 'other' and reason is not null/);
  });

  it('AC-1 §1 the new delta shape keeps the 02 branches and adds adjust (reserved 0, on hand ±quantity)', () => {
    expect(m2Exists, M2).toBe(true);
    const shape = norm(constraintSource(read(M2), 'stock_movements_delta_shape') ?? '');
    expect(shape).toContain("(movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)");
    expect(shape).toContain("(movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)");
    expect(shape).toContain("(movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity)");
    expect(shape).toMatch(/movement_type = 'adjust' and reserved_delta = 0 and on_hand_delta in \(quantity, -quantity\)/);
  });

  it('AC-2 §2 adjust_stock applies the same reason-code lists as the CHECK', () => {
    expect(m2Exists, M2).toBe(true);
    const body = functionBody(read(M2), 'public.adjust_stock');
    expect(body, 'public.adjust_stock body').not.toBeNull();
    const lists = reasonLists(body ?? '', 'p_reason_code', 'p_delta');
    expect(lists.down).toEqual(REASONS_DOWN_ONLY);
    expect(lists.up).toEqual(REASONS_UP_ONLY);
    expect(lists.either).toEqual([...REASONS_EITHER].sort());
  });

  it('AC-30 exactly the five public functions and three private bulk helpers are created (plain create), plus the audit trigger replaced', () => {
    expect(m2Exists, M2).toBe(true);
    const all = created();
    expect(all.map((f) => f.name).sort()).toEqual([...PUBLIC_FUNCTIONS, ...BULK_HELPERS, AUDIT_TRIGGER_FN].sort());
    const replaced = all.filter((f) => /^create or replace /.test(f.s)).map((f) => f.name);
    expect(replaced, 'only the audit trigger function is replaced').toEqual([AUDIT_TRIGGER_FN]);
  });

  it("NFR-S2 every created function sets search_path = ''", () => {
    expect(m2Exists, M2).toBe(true);
    expect(created().filter((f) => !/\bset search_path = ''/.test(f.s)).map((f) => f.name)).toEqual([]);
  });

  it('NFR-S2 / P8 security definer exactly on the five public functions and the audit trigger (never on the bulk helpers)', () => {
    expect(m2Exists, M2).toBe(true);
    const definer = created()
      .filter((f) => /\bsecurity definer\b/.test(f.s))
      .map((f) => f.name);
    expect(definer.sort()).toEqual([...PUBLIC_FUNCTIONS, AUDIT_TRIGGER_FN].sort());
  });

  it('AC-29 / AC-18 volatility as §4 (bulk_price_new immutable, reads stable, writes volatile)', () => {
    expect(m2Exists, M2).toBe(true);
    const byName = Object.fromEntries(created().map((f) => [f.name, f.s]));
    for (const [fn, vol] of Object.entries(VOLATILITY)) {
      expect(byName[fn] ?? '', `${fn} is ${vol}`).toMatch(new RegExp(`\\b${vol}\\b`));
    }
  });

  it('AC-30 each public function is revoked from public, anon, authenticated, service_role before its only grant (EXECUTE to authenticated)', () => {
    expect(m2Exists, M2).toBe(true);
    const all = m2();
    for (const fn of PUBLIC_FUNCTIONS) {
      const createdAt = all.findIndex((s) => new RegExp(`^create function ${fn.replace('.', '\\.')}\\s*\\(`).test(s));
      const revokeAt = all.findIndex((s) => {
        const m = /^revoke (?:all|execute)(?: privileges)? on function (.+) from (.+)$/.exec(s);
        return !!m && namedFunctions(m[1]).includes(fn) && API_ROLES.every((r) => roleList(m[2]).includes(r));
      });
      const grants = all
        .map((s, i) => ({ s, i, m: /^grant (.+?) on function (.+) to (.+)$/.exec(s) }))
        .filter((g) => !!g.m && namedFunctions(g.m[2]).includes(fn));
      expect(createdAt, `${fn}: created`).toBeGreaterThanOrEqual(0);
      expect(revokeAt, `${fn}: revoke from all four API roles after create`).toBeGreaterThan(createdAt);
      expect(grants.length, `${fn}: exactly one grant`).toBe(1);
      expect(grants[0].i, `${fn}: revoke comes before the grant`).toBeGreaterThan(revokeAt);
      expect(grants[0].m![1].trim(), `${fn}: grants EXECUTE only`).toBe('execute');
      expect(roleList(grants[0].m![3]), `${fn}: granted to authenticated only`).toEqual(['authenticated']);
    }
  });

  it('AC-29 the private bulk helpers and the audit trigger are revoked from all four API roles and never granted', () => {
    expect(m2Exists, M2).toBe(true);
    const all = m2();
    for (const fn of [...BULK_HELPERS, AUDIT_TRIGGER_FN]) {
      const revoked = all.some((s) => {
        const m = /^revoke (?:all|execute)(?: privileges)? on function (.+) from (.+)$/.exec(s);
        return !!m && namedFunctions(m[1]).includes(fn) && API_ROLES.every((r) => roleList(m[2]).includes(r));
      });
      expect(revoked, `${fn}: revoked from public, anon, authenticated, service_role`).toBe(true);
      expect(all.filter((s) => s.startsWith('grant') && namedFunctions(s).includes(fn)), `${fn}: no grant`).toEqual([]);
    }
  });

  it('AC-30 no table privilege, policy, RLS, default-privilege, schema or ownership change', () => {
    expect(m2Exists, M2).toBe(true);
    const offenders = m2().filter(
      (s) =>
        /^(create policy|alter policy|drop policy|alter default privileges|alter schema|create schema|alter function|alter procedure|comment on)\b/.test(
          s,
        ) ||
        /\b(enable|disable|force|no force) row level security\b/.test(s) ||
        /\bowner to\b/.test(s) ||
        (/^(grant|revoke)\b/.test(s) && !/^(grant|revoke) (all|execute)( privileges)? on function /.test(s)),
    );
    expect(offenders).toEqual([]);
  });

  it('AC-31 no 02 or 03a read function or helper is named outside function bodies', () => {
    expect(m2Exists, M2).toBe(true);
    expect(m2().filter((s) => READ_FUNCTIONS.test(s))).toEqual([]);
  });

  it('AC-32 no stock-core object (functions, guards, triggers, inventory_levels) is named outside function bodies', () => {
    expect(m2Exists, M2).toBe(true);
    expect(m2().filter((s) => STOCK_CORE.test(s))).toEqual([]);
  });

  it('AC-23 exactly one index: audit_log_batch_idx on public.audit_log, partial', () => {
    expect(m2Exists, M2).toBe(true);
    const idx = m2().filter((s) => /^create (unique )?index\b/.test(s));
    expect(idx).toHaveLength(1);
    expect(idx[0]).toMatch(/^create index audit_log_batch_idx on public\.audit_log \(\(details ->> ''\s*\)\) where details \? ''$/);
    expect(norm(stripLineComments(read(M2)))).toContain(
      "create index audit_log_batch_idx on public.audit_log ((details ->> 'batch_id')) where details ? 'batch_id'",
    );
  });

  it('AC-33 the audit trigger body equals the 03a body plus only the v_batch declaration and the batch block', () => {
    expect(m2Exists, M2).toBe(true);
    const body03a = functionBody(read(M_03A), AUDIT_TRIGGER_FN);
    const body03b = functionBody(read(M2), AUDIT_TRIGGER_FN);
    expect(body03a, '03a body').not.toBeNull();
    expect(body03b, '03b body').not.toBeNull();
    const lines = (body03b ?? '').split('\n');
    const declIdx = lines.findIndex((l) => /^\s*v_batch\s+jsonb\s*:=\s*nullif\(current_setting\('sannidhi\.price_batch', true\), ''\)::jsonb;\s*$/.test(l));
    expect(declIdx, 'v_batch declaration line').toBeGreaterThanOrEqual(0);
    const blockIdx = lines.findIndex((l) => /^\s*if tg_op = 'UPDATE' and v_batch is not null then\s*$/.test(l));
    expect(blockIdx, 'batch block').toBeGreaterThanOrEqual(0);
    expect(norm(lines[blockIdx + 1] ?? '')).toBe(
      "v_details := v_details || jsonb_build_object('batch_id', v_batch ->> 'id', 'batch_rule', v_batch -> 'rule');",
    );
    expect(norm(lines[blockIdx + 2] ?? '')).toBe('end if;');
    const without = lines.filter((_, i) => i !== declIdx && (i < blockIdx || i > blockIdx + 2)).join('\n');
    expect(norm(without)).toBe(norm(body03a ?? ''));
    // header (language, definer, search_path) unchanged too
    const head = (src: string | null) => norm((src ?? '').slice(0, (src ?? '').indexOf('$$'))).replace(/^create (or replace )?/, '');
    expect(head(functionSource(read(M2), AUDIT_TRIGGER_FN))).toBe(head(functionSource(read(M_03A), AUDIT_TRIGGER_FN)));
  });

  it('NFR-S4 bulk_price_apply sets the batch marker transaction-locally and resets it to empty', () => {
    expect(m2Exists, M2).toBe(true);
    const body = norm(functionBody(read(M2), 'public.bulk_price_apply') ?? '');
    expect(body).toMatch(/perform set_config\('sannidhi\.price_batch', jsonb_build_object\(.*\)::text, true\)/);
    expect(body).toMatch(/perform set_config\('sannidhi\.price_batch', '', true\);\s*end$/);
    // no other function sets it
    for (const f of created().filter((x) => x.name !== 'public.bulk_price_apply')) {
      expect(norm(functionBody(read(M2), f.name) ?? ''), f.name).not.toMatch(/set_config\(\s*'sannidhi\.price_batch'/);
    }
  });

  it('AC-18 / FR-7 bulk_price_new computes in numeric, never floating point', () => {
    expect(m2Exists, M2).toBe(true);
    const src = norm(functionSource(read(M2), 'private.bulk_price_new') ?? '');
    expect(src).not.toBe('');
    expect(src).toMatch(/::numeric/);
    expect(src).not.toMatch(/\b(float4|float8|double precision|real|float)\b/);
  });

  it('P8 bulk_price_apply locks variants for no key update in id order before any check', () => {
    expect(m2Exists, M2).toBe(true);
    const body = norm(functionBody(read(M2), 'public.bulk_price_apply') ?? '');
    const lockAt = body.search(/perform 1 from public\.product_variants pv where pv\.id = any \(p_variant_ids\) order by pv\.id for no key update/);
    expect(lockAt, 'id-ordered FOR NO KEY UPDATE').toBeGreaterThan(-1);
    for (const code of ["'variant_unavailable'", "'prices_changed'", "'bulk_price_invalid'"]) {
      expect(body.indexOf(code), `${code} raised after the lock`).toBeGreaterThan(lockAt);
    }
  });

  it('P8 adjust_stock takes the idempotency lock, checks replay before the stale count, and locks one level row', () => {
    expect(m2Exists, M2).toBe(true);
    const body = norm(functionBody(read(M2), 'public.adjust_stock') ?? '');
    const lock = body.indexOf("perform private.check_stock_call('adjust'");
    const replay = body.indexOf("where m.movement_type = 'adjust' and m.idempotency_key = p_idempotency_key");
    const forUpdate = body.search(/from public\.inventory_levels il where il\.variant_id = p_variant_id for update/);
    const stale = body.indexOf("'stock_changed'");
    expect(lock).toBeGreaterThan(-1);
    expect(replay, 'replay lookup after the advisory lock').toBeGreaterThan(lock);
    expect(forUpdate, 'row lock after the replay lookup').toBeGreaterThan(replay);
    expect(stale, 'stale check after the row lock').toBeGreaterThan(forUpdate);
  });
});

describe('03b rollback 2 (steps 3–7)', () => {
  const r2 = (): string[] => statements(read(R2));

  it('one transaction; the ROLLBACK_BLOCKED guard is the first statement after begin', () => {
    expect(has(R2), R2).toBe(true);
    const all = r2();
    expect(all[0]).toBe('begin');
    expect(all[all.length - 1]).toBe('commit');
    expect(all.filter((s) => s === 'begin' || s === 'commit')).toEqual(['begin', 'commit']);
    expect(all[1]).toMatch(/^do ''$/);
    const raw = stripLineComments(read(R2));
    const doAt = raw.search(/\bdo\s+\$\$/i);
    const doBlock = raw.slice(doAt, raw.indexOf('$$', raw.indexOf('$$', doAt) + 2) + 2);
    expect(doBlock).toMatch(/movement_type = 'adjust'/);
    expect(doBlock).toMatch(/raise exception 'ROLLBACK_BLOCKED/);
  });

  it('drops every 03b function and the index with if exists; restores the trigger; swaps the constraints back; drops reason_code; nothing else', () => {
    expect(has(R2), R2).toBe(true);
    const body = r2().slice(2, -1);
    const kinds = body.map((s) => {
      if (/^drop function if exists /.test(s)) return 'drop function';
      if (/^drop index if exists public\.audit_log_batch_idx$/.test(s)) return 'drop index';
      if (/^create or replace function private\.audit_catalogue_change\(\)/.test(s)) return 'restore trigger';
      if (s === 'alter table public.stock_movements drop constraint if exists stock_movements_adjust_reason')
        return 'drop adjust_reason';
      if (s === 'alter table public.stock_movements drop constraint if exists stock_movements_delta_shape')
        return 'drop delta_shape';
      if (/^alter table public\.stock_movements add constraint stock_movements_delta_shape check \(/.test(s))
        return 'restore delta_shape';
      if (s === 'alter table public.stock_movements drop column if exists reason_code') return 'drop reason_code';
      return `UNEXPECTED: ${s}`;
    });
    expect(kinds.filter((k) => k.startsWith('UNEXPECTED'))).toEqual([]);
    for (const k of ['drop index', 'restore trigger', 'drop adjust_reason', 'drop delta_shape', 'restore delta_shape', 'drop reason_code']) {
      expect(kinds.filter((x) => x === k), k).toHaveLength(1);
    }
    expect(kinds.indexOf('drop delta_shape')).toBeLessThan(kinds.indexOf('restore delta_shape'));
    expect(kinds.indexOf('drop adjust_reason')).toBeLessThan(kinds.indexOf('drop reason_code'));
    expect(kinds.indexOf('restore delta_shape')).toBeLessThan(kinds.indexOf('drop reason_code'));
    const dropped = body.filter((s) => s.startsWith('drop function')).flatMap((s) => namedFunctions(s));
    expect([...new Set(dropped)].sort()).toEqual([...PUBLIC_FUNCTIONS, ...BULK_HELPERS].sort());
    expect(body.filter((s) => /\bcascade\b/.test(s)), 'no cascade').toEqual([]);
  });

  it('AC-33 restores private.audit_catalogue_change with the 03a source exactly (whitespace-normalised)', () => {
    expect(has(R2), R2).toBe(true);
    const restored = functionSource(read(R2), AUDIT_TRIGGER_FN);
    const original = functionSource(read(M_03A), AUDIT_TRIGGER_FN);
    expect(restored, 'restore in rollback 2').not.toBeNull();
    expect(norm(restored ?? '').replace(/^create or replace function/, 'create function')).toBe(norm(original ?? ''));
  });

  it('AC-32 restores the 02 stock_movements_delta_shape text verbatim (whitespace-normalised)', () => {
    expect(has(R2), R2).toBe(true);
    const restored = constraintSource(read(R2), 'stock_movements_delta_shape');
    const raw02 = stripLineComments(read(M_02));
    const at = raw02.search(/constraint\s+stock_movements_delta_shape\s+check\s*\(/i);
    expect(at).toBeGreaterThan(-1);
    // the 02 check expression: from "check (" to its matching ")"
    const open = raw02.indexOf('(', at);
    let depth = 0;
    let end = open;
    for (; end < raw02.length; end += 1) {
      if (raw02[end] === '(') depth += 1;
      if (raw02[end] === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const expr02 = norm(raw02.slice(open, end + 1));
    const r = norm(restored ?? '');
    expect(r).toBe(`add constraint stock_movements_delta_shape check ${expr02}`);
  });
});

describe('self-checks of the parsers', () => {
  it('reasonLists reads the spec CHECK and the spec function condition', () => {
    const check = `add constraint x check (
     (movement_type <> 'adjust' and reason_code is null)
  or (movement_type = 'adjust' and (
          (reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and on_hand_delta < 0)
       or (reason_code = 'found' and on_hand_delta > 0)
       or (reason_code = 'count_correction')
       or (reason_code = 'other' and reason is not null))))`;
    expect(reasonLists(check, 'reason_code', 'on_hand_delta')).toEqual({
      down: REASONS_DOWN_ONLY,
      up: REASONS_UP_ONLY,
      either: ['count_correction', 'other'],
    });
    const fn = `if p_reason_code is null
     or not ((p_reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and p_delta < 0)
             or (p_reason_code = 'found' and p_delta > 0)
             or p_reason_code in ('count_correction', 'other')) then`;
    expect(reasonLists(fn, 'p_reason_code', 'p_delta')).toEqual({
      down: REASONS_DOWN_ONLY,
      up: REASONS_UP_ONLY,
      either: ['count_correction', 'other'],
    });
    // a list that drops a code is caught
    expect(reasonLists(check.replace(", 'lost'", ''), 'reason_code', 'on_hand_delta').down).not.toEqual(REASONS_DOWN_ONLY);
  });

  it('functionBody finds a dollar-quoted body; statements ignore bodies and comments', () => {
    const sql = `-- create table public.x (id int);
create function private.f() returns void language plpgsql set search_path = '' as $$
begin perform 1 from public.inventory_levels; end $$;
revoke all on function private.f() from public, anon, authenticated, service_role;`;
    expect(functionBody(sql, 'private.f')).toContain('inventory_levels');
    const s = statements(sql);
    expect(s).toHaveLength(2);
    expect(s.some((x) => STOCK_CORE.test(x))).toBe(false);
  });
});

// ----- 03b step 9: FR-8 the SQL lists ARE the app list (ADJUST_REASONS in src/lib/validation/admin-stock.ts) -----
// Loaded inside the test (not a top-level import) so the step 2–7 rules above stay independent of step 9 code.
const ADMIN_STOCK_MODULE = '@/lib/validation/admin-stock';

async function appReasonLists(): Promise<{ down: string[]; up: string[]; either: string[] }> {
  const mod = (await import(/* @vite-ignore */ ADMIN_STOCK_MODULE)) as { ADJUST_REASONS?: Record<string, readonly string[]> };
  const map = mod.ADJUST_REASONS;
  expect(map, 'ADJUST_REASONS exported by src/lib/validation/admin-stock.ts').toBeDefined();
  const entries = Object.entries(map ?? {});
  const only = (dirs: string[]) =>
    entries.filter(([, d]) => [...d].sort().join() === [...dirs].sort().join()).map(([code]) => code).sort();
  return { down: only(['down']), up: only(['up']), either: only(['down', 'up']) };
}

describe('FR-8 reason codes: one list in the app, mirrored by the SQL (step 9)', () => {
  it('FR-8 every ADJUST_REASONS code has a known direction set (no code outside the three groups)', async () => {
    const lists = await appReasonLists();
    const mod = (await import(/* @vite-ignore */ ADMIN_STOCK_MODULE)) as { ADJUST_REASONS: Record<string, readonly string[]> };
    expect([...lists.down, ...lists.up, ...lists.either].sort()).toEqual(Object.keys(mod.ADJUST_REASONS).sort());
  });

  it('FR-8 the stock_movements_adjust_reason CHECK lists equal ADJUST_REASONS', async () => {
    expect(m2Exists, M2).toBe(true);
    const app = await appReasonLists();
    const sql = reasonLists(constraintSource(read(M2), 'stock_movements_adjust_reason') ?? '', 'reason_code', 'on_hand_delta');
    expect([...sql.down].sort()).toEqual(app.down);
    expect([...sql.up].sort()).toEqual(app.up);
    expect([...sql.either].sort()).toEqual(app.either);
  });

  it("FR-8 adjust_stock's code lists equal ADJUST_REASONS", async () => {
    expect(m2Exists, M2).toBe(true);
    const app = await appReasonLists();
    const sql = reasonLists(functionBody(read(M2), 'public.adjust_stock') ?? '', 'p_reason_code', 'p_delta');
    expect([...sql.down].sort()).toEqual(app.down);
    expect([...sql.up].sort()).toEqual(app.up);
    expect([...sql.either].sort()).toEqual(app.either);
  });
});
