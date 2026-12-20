// Zero-growth rule 4 — the hosted-run guard (tests/fixtures/growth-guard.ts, tester-owned harness code).
import { describe, expect, it } from 'vitest';
import { assertNoGrowth, countRows, findGrowth, GUARDED_TABLES, type RowCounts } from '../../fixtures/growth-guard';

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
