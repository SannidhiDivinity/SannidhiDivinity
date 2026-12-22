// 03a step 4 — scope of the 03a migration (spec Part A §4; AC-28, AC-29, AC-30; plan "Migrations").
// Static check of supabase/migrations/20261223000100_admin_catalogue.sql and its rollback (no database).
//   AC-29 no new table, column, type, enum value, domain, index or sequence; no DDL, grant or policy that names
//         inventory_levels or stock_movements; no stock function created, replaced, altered or granted.
//   AC-28 the 02 read functions and visibility helpers are not named outside function bodies (bodies may call
//         is_catalogue_staff / has_role); no table privilege, policy, RLS or default-privilege change.
//   AC-30 exactly the ten functions of §4 are created (three public, seven private), each with search_path '';
//         definer/invoker as §4; each public function is revoked from public, anon, authenticated, service_role
//         BEFORE its only grant (EXECUTE to authenticated); private functions are revoked from all four and never
//         granted; exactly the eleven triggers of §4 on the right tables.
//   Rollback: exists, one transaction, drops every created function and trigger with `if exists`, never drops a
//         table/type/column or deletes rows.
// Parsing: comments, quoted strings and dollar-quoted bodies are removed before splitting on `;` (same rules as
// tests/unit/supabase/migration-grants.test.ts), so SQL inside function bodies never counts.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const MIGRATION = 'supabase/migrations/20261223000100_admin_catalogue.sql';
const ROLLBACK = 'supabase/rollbacks/20261223000100_admin_catalogue.down.sql';
const API_ROLES = ['public', 'anon', 'authenticated', 'service_role'];

// Literal copies of spec Part A §4 (never imported from src/).
const PUBLIC_FUNCTIONS = ['public.admin_products', 'public.admin_stock_variants', 'public.reorder_product_images'];
const PRIVATE_FUNCTIONS = [
  'private.catalogue_insert_inactive',
  'private.products_activation_guard',
  'private.product_images_guard',
  'private.categories_image_guard',
  'private.product_variants_sku_lock',
  'private.audit_catalogue_change',
  'private.admin_search_like',
];
const DEFINER = [
  'private.catalogue_insert_inactive',
  'private.products_activation_guard',
  'private.product_images_guard',
  'private.categories_image_guard',
  'private.product_variants_sku_lock',
  'private.audit_catalogue_change',
  'public.admin_products',
  'public.admin_stock_variants',
];
const TRIGGERS: Record<string, string> = {
  categories_insert_inactive: 'public.categories',
  products_insert_inactive: 'public.products',
  product_variants_insert_inactive: 'public.product_variants',
  products_activation_guard: 'public.products',
  product_images_guard: 'public.product_images',
  categories_image_guard: 'public.categories',
  product_variants_sku_lock: 'public.product_variants',
  product_variants_audit_insert: 'public.product_variants',
  product_variants_audit_update: 'public.product_variants',
  products_audit_active: 'public.products',
  categories_audit_active: 'public.categories',
};
const STOCK_OBJECTS =
  /\b(inventory_levels|stock_movements|receive_stock|reserve_stock|release_stock|stock_ledger_drift|receive_stock_core|check_stock_call|replay_stock_call|parse_stock_lines|stock_rank|inventory_levels_guard|create_inventory_level|stock_movements_block_mutation|stock_movement_type)\b/;
// schema-qualified: admin_products has an output column named category_visible
const READ_FUNCTIONS =
  /\b(?:public|private)\.(catalogue_products|catalogue_category_counts|catalogue_price_range|catalogue_product|catalogue_matches|category_visible|product_visible|is_catalogue_staff|has_role|set_row_meta|is_spec_list|categories_check_depth)\b/;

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

function statements(text: string): string[] {
  return stripSql(text)
    .split(';')
    .map((s) => s.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(Boolean);
}

/** schema.name of every function named in a statement fragment (`public.f(…)`, `private.g(…)`). */
const namedFunctions = (fragment: string): string[] =>
  [...fragment.matchAll(/\b(public|private)\.([a-z_][a-z0-9_]*)\s*\(/g)].map((m) => `${m[1]}.${m[2]}`);

const roleList = (s: string): string[] =>
  s
    .replace(/\b(cascade|restrict)\b/g, '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
const migrationExists = existsSync(join(ROOT, MIGRATION));
const stmts = (): string[] => statements(read(MIGRATION));

describe('03a migration scope (AC-28, AC-29, AC-30)', () => {
  it('AC-30 the 03a migration and its rollback exist (one migration, plan "Migrations")', () => {
    expect(existsSync(join(ROOT, MIGRATION)), MIGRATION).toBe(true);
    expect(existsSync(join(ROOT, ROLLBACK)), ROLLBACK).toBe(true);
  });

  it('AC-30 the migration header names its rollback file', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    expect(read(MIGRATION)).toContain(ROLLBACK);
  });

  it('AC-29 no new table, column, type, enum value, domain, index, sequence or view; no drop', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const offenders = stmts().filter((s) =>
      /^(create (unlogged |temp |temporary )?table|create (unique )?index|create type|create domain|create sequence|create (or replace )?(materialized )?view|alter type|alter domain|drop |truncate|delete |insert |update )/.test(
        s,
      ) || /\badd (column|value)\b/.test(s),
    );
    expect(offenders).toEqual([]);
  });

  it('AC-29 no statement (outside function bodies) names a stock table, stock type or stock function', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    expect(stmts().filter((s) => STOCK_OBJECTS.test(s))).toEqual([]);
  });

  it('AC-28 the 02 read functions and helpers are not created, replaced, altered, granted or revoked', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    expect(stmts().filter((s) => READ_FUNCTIONS.test(s))).toEqual([]);
  });

  it('AC-28/AC-30 no table privilege, policy, RLS, default-privilege, schema or ownership change', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const offenders = stmts().filter(
      (s) =>
        /^(alter table|create policy|alter policy|drop policy|alter default privileges|alter schema|create schema|alter function|alter procedure)\b/.test(
          s,
        ) ||
        (/^(grant|revoke)\b/.test(s) && !/^(grant|revoke) (all|execute)( privileges)? on function /.test(s)),
    );
    expect(offenders).toEqual([]);
  });

  it('AC-30 exactly the ten §4 functions are created (three public, seven private), each with search_path \'\'', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const creates = stmts().filter((s) => /^create (or replace )?function /.test(s));
    const names = creates.map((s) => /^create (?:or replace )?function ([a-z_]+\.[a-z_0-9]+)\s*\(/.exec(s)?.[1] ?? s);
    expect([...names].sort()).toEqual([...PUBLIC_FUNCTIONS, ...PRIVATE_FUNCTIONS].sort());
    expect(creates.filter((s) => /^create or replace /.test(s)), 'plain create only (a new function)').toEqual([]);
    expect(creates.filter((s) => !/set search_path = ''/.test(s))).toEqual([]);
  });

  it('AC-30 / NFR-S5 security definer exactly where §4 says (reorder_product_images and admin_search_like are invokers)', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const definer = stmts()
      .filter((s) => /^create (or replace )?function /.test(s) && /\bsecurity definer\b/.test(s))
      .map((s) => /^create (?:or replace )?function ([a-z_]+\.[a-z_0-9]+)/.exec(s)?.[1]);
    expect(definer.sort()).toEqual([...DEFINER].sort());
    const reorder = stmts().find((s) => s.startsWith('create function public.reorder_product_images'));
    expect(reorder ?? '', 'reorder_product_images declares security invoker').toMatch(/\bsecurity invoker\b/);
  });

  it('AC-30 each public function is revoked from public, anon, authenticated, service_role before its only grant (EXECUTE to authenticated)', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const all = stmts();
    for (const fn of PUBLIC_FUNCTIONS) {
      const revokeAt = all.findIndex((s) => {
        const m = /^revoke (?:all|execute)(?: privileges)? on function (.+) from (.+)$/.exec(s);
        return !!m && namedFunctions(m[1]).includes(fn) && API_ROLES.every((r) => roleList(m[2]).includes(r));
      });
      const grants = all
        .map((s, i) => ({ s, i, m: /^grant (.+?) on function (.+) to (.+)$/.exec(s) }))
        .filter((g) => !!g.m && namedFunctions(g.m[2]).includes(fn));
      expect(revokeAt, `${fn}: revoke from all four API roles`).toBeGreaterThanOrEqual(0);
      expect(grants.length, `${fn}: exactly one grant`).toBe(1);
      expect(grants[0].i, `${fn}: revoke comes before the grant`).toBeGreaterThan(revokeAt);
      expect(grants[0].m![1].trim(), `${fn}: grants EXECUTE only`).toBe('execute');
      expect(roleList(grants[0].m![3]), `${fn}: granted to authenticated only`).toEqual(['authenticated']);
    }
  });

  it('AC-30 every private function is revoked from all four API roles and never granted', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const all = stmts();
    for (const fn of PRIVATE_FUNCTIONS) {
      const revoked = all.some((s) => {
        const m = /^revoke (?:all|execute)(?: privileges)? on function (.+) from (.+)$/.exec(s);
        return !!m && namedFunctions(m[1]).includes(fn) && API_ROLES.every((r) => roleList(m[2]).includes(r));
      });
      expect(revoked, `${fn}: revoked from public, anon, authenticated, service_role`).toBe(true);
      expect(all.filter((s) => s.startsWith('grant') && namedFunctions(s).includes(fn)), `${fn}: no grant`).toEqual([]);
    }
  });

  it('AC-30 exactly the eleven §4 triggers, each on its table', () => {
    expect(migrationExists, MIGRATION).toBe(true);
    const triggers = Object.fromEntries(
      stmts()
        .filter((s) => /^create (or replace )?(constraint )?trigger /.test(s))
        .map((s) => {
          const m = /^create (?:or replace )?(?:constraint )?trigger ([a-z_0-9]+) .*? on ([a-z_]+\.[a-z_0-9]+)\b/.exec(s);
          return [m?.[1] ?? s, m?.[2] ?? '?'];
        }),
    );
    expect(triggers).toEqual(TRIGGERS);
  });

  it('Rollback: one transaction; drops every 03a function and trigger with if exists; drops nothing else', () => {
    expect(existsSync(join(ROOT, ROLLBACK)), ROLLBACK).toBe(true);
    const all = statements(read(ROLLBACK));
    expect(all[0]).toBe('begin');
    expect(all[all.length - 1]).toBe('commit');
    const body = all.slice(1, -1);
    expect(body.filter((s) => !/^drop (function|trigger) if exists /.test(s)), 'only drop function/trigger if exists').toEqual([]);
    const droppedFns = body.filter((s) => s.startsWith('drop function')).flatMap((s) => namedFunctions(s));
    expect([...new Set(droppedFns)].sort()).toEqual([...PUBLIC_FUNCTIONS, ...PRIVATE_FUNCTIONS].sort());
    const droppedTriggers = Object.fromEntries(
      body
        .filter((s) => s.startsWith('drop trigger'))
        .map((s) => {
          const m = /^drop trigger if exists ([a-z_0-9]+) on ([a-z_]+\.[a-z_0-9]+)/.exec(s);
          return [m?.[1] ?? s, m?.[2] ?? '?'];
        }),
    );
    expect(droppedTriggers).toEqual(TRIGGERS);
    expect(body.filter((s) => /\bcascade\b/.test(s)), 'no cascade').toEqual([]);
  });

  it('self-check: the parser ignores SQL inside function bodies and comments', () => {
    const sql = `-- create table public.x (id int);
create function private.f() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.stock_movements default values; return new; end $$;
revoke all on function private.f() from public, anon, authenticated, service_role;`;
    const s = statements(sql);
    expect(s).toHaveLength(2);
    expect(s.some((x) => STOCK_OBJECTS.test(x))).toBe(false);
    expect(namedFunctions(s[1])).toEqual(['private.f']);
    expect(STOCK_OBJECTS.test('alter table public.stock_movements add column x int')).toBe(true);
  });
});
