// Zero-growth rule 4 — the hosted-run guard (tests/fixtures/growth-guard.ts, tester-owned harness code).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOGUE_TABLES } from '../../fixtures/catalogue';
import { KIT_TABLES } from '../../fixtures/kits';
import {
  assertNoGrowth,
  CATALOGUE_GUARDED_TABLES,
  countRows,
  findGrowth,
  GUARDED_TABLES,
  HOSTED_GUARDED_TABLES,
  KIT_GUARDED_TABLES,
  type RowCounts,
} from '../../fixtures/growth-guard';

const base: RowCounts = { profiles: 8, staff_roles: 6, audit_log: 40 };

describe('growth guard (zero-growth rule 4)', () => {
  it('Zero-growth 4 guards profiles, staff_roles and audit_log', () => {
    expect([...GUARDED_TABLES].sort()).toEqual(['audit_log', 'profiles', 'staff_roles']);
  });

  it('Zero-growth 4 equal counts pass', () => {
    expect(findGrowth(base, { ...base })).toEqual([]);
    expect(() => assertNoGrowth(base, { ...base })).not.toThrow();
  });

  it('Zero-growth 4 any growth fails and names the table and delta', () => {
    const grown = findGrowth(base, { ...base, audit_log: 42 });
    expect(grown).toHaveLength(1);
    expect(grown[0]).toMatch(/audit_log grew by 2/);
    expect(() => assertNoGrowth(base, { ...base, profiles: 9 })).toThrow(/profiles grew by 1/);
  });

  it('Zero-growth 4 shrinking (e.g. a purge) is not growth', () => {
    expect(findGrowth(base, { ...base, staff_roles: 5 })).toEqual([]);
  });

  it('Zero-growth 4 a missing count fails closed', () => {
    expect(findGrowth(base, { ...base, audit_log: undefined as unknown as number })).toHaveLength(1);
  });

  it('Zero-growth 4 countRows asks for an exact head-only count of each table', async () => {
    const calls: { table: string; opts: unknown }[] = [];
    const fake = {
      from: (table: string) => ({
        select: (_cols: string, opts: unknown) => {
          calls.push({ table, opts });
          return Promise.resolve({ count: table.length, error: null });
        },
      }),
    };
    const counts = await countRows(fake as never);
    expect(counts).toEqual({ profiles: 8, staff_roles: 11, audit_log: 9 });
    expect(calls.map((c) => c.table)).toEqual([...GUARDED_TABLES]);
    for (const c of calls) expect(c.opts).toEqual({ count: 'exact', head: true });
  });

  it('Zero-growth 4 countRows throws when a count fails', async () => {
    const fake = { from: () => ({ select: () => Promise.resolve({ count: null, error: { message: 'boom' } }) }) };
    await expect(countRows(fake as never)).rejects.toThrow(/boom/);
  });
});

// 02 step 17 — AC-32: the hosted guard also covers the six catalogue tables. The 01 identity set above
// (GUARDED_TABLES, default of countRows/findGrowth/assertNoGrowth) is unchanged; hosted runs use
// HOSTED_GUARDED_TABLES = identity + catalogue (+ the six 04a kit tables, AC-33: Raja approved this test change,
// 2026-12-23, spec S7 / Part C §6 #5), passed explicitly by e2e/global-setup.ts and global-teardown.ts.
describe('growth guard 02: catalogue tables (AC-32)', () => {
  const all = { ...base, categories: 11, products: 43, product_variants: 77, product_images: 60, inventory_levels: 77, stock_movements: 71,
                store_settings: 1, pooja_types: 3, poojas: 4, kits: 3, kit_tiers: 6, kit_tier_components: 35 };

  it('AC-32 / 04a AC-33 HOSTED_GUARDED_TABLES = the 01 identity tables + the six catalogue tables + the six kit tables', () => {
    expect([...HOSTED_GUARDED_TABLES].sort()).toEqual([...GUARDED_TABLES, ...CATALOGUE_TABLES, ...KIT_TABLES].sort());
    expect([...CATALOGUE_GUARDED_TABLES].sort()).toEqual([...CATALOGUE_TABLES].sort());
    expect([...KIT_GUARDED_TABLES].sort()).toEqual([...KIT_TABLES].sort());
  });

  it.each([...CATALOGUE_TABLES])('AC-32 growth of %s fails the hosted guard', (table) => {
    const after = { ...all, [table]: all[table] + 1 };
    expect(findGrowth(all, after, HOSTED_GUARDED_TABLES)).toEqual([expect.stringMatching(new RegExp(`^${table} grew by 1`))]);
    expect(() => assertNoGrowth(all, after, HOSTED_GUARDED_TABLES)).toThrow(new RegExp(`${table} grew by 1`));
  });

  it('AC-32 equal counts across all fifteen tables pass', () => {
    expect(() => assertNoGrowth(all, { ...all }, HOSTED_GUARDED_TABLES)).not.toThrow();
  });

  it('AC-32 a baseline without catalogue counts (e.g. dev before the 02 push) fails closed', () => {
    expect(findGrowth(base, all, HOSTED_GUARDED_TABLES)).toHaveLength(CATALOGUE_TABLES.length + KIT_TABLES.length);
  });

  it('AC-32 countRows counts exactly the tables it is given (exact, head-only)', async () => {
    const calls: { table: string; opts: unknown }[] = [];
    const fake = {
      from: (table: string) => ({
        select: (_cols: string, opts: unknown) => {
          calls.push({ table, opts });
          return Promise.resolve({ count: 1, error: null });
        },
      }),
    };
    const counts = await countRows(fake as never, HOSTED_GUARDED_TABLES);
    expect(Object.keys(counts).sort()).toEqual([...HOSTED_GUARDED_TABLES].sort());
    expect(calls.map((c) => c.table)).toEqual([...HOSTED_GUARDED_TABLES]);
    for (const c of calls) expect(c.opts).toEqual({ count: 'exact', head: true });
  });

  it('AC-32 a missing catalogue table (hosted DB without the 02 migrations) makes countRows throw', async () => {
    const fake = {
      from: (table: string) => ({
        select: () =>
          Promise.resolve(
            (CATALOGUE_TABLES as readonly string[]).includes(table)
              ? { count: null, error: { message: `relation "public.${table}" does not exist` } }
              : { count: 3, error: null },
          ),
      }),
    };
    await expect(countRows(fake as never, HOSTED_GUARDED_TABLES)).rejects.toThrow(/categories/);
  });

  it('AC-32 e2e global setup snapshots and global teardown checks HOSTED_GUARDED_TABLES', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const setup = readFileSync(join(root, 'e2e/global-setup.ts'), 'utf8');
    const teardown = readFileSync(join(root, 'e2e/global-teardown.ts'), 'utf8');
    expect(setup).toMatch(/countRows\(\s*admin\s*,\s*HOSTED_GUARDED_TABLES\s*\)/);
    expect(teardown).toMatch(/countRows\(\s*admin\s*,\s*HOSTED_GUARDED_TABLES\s*\)/);
    expect(teardown).toMatch(/assertNoGrowth\([^)]*HOSTED_GUARDED_TABLES\s*\)/);
  });
});
