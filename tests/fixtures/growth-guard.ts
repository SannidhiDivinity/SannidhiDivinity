// Zero-growth guard (spec "Zero-growth hosted test data" rule 4). Global setup snapshots row counts after
// the (insert-only-missing) fixture step; global teardown counts again on hosted runs and fails if any grew.
import type { AdminClient } from './admin-client';

export const GUARDED_TABLES = ['profiles', 'staff_roles', 'audit_log'] as const;
export type GuardedTable = (typeof GUARDED_TABLES)[number];
export type RowCounts = Record<GuardedTable, number>;

type CountingClient = Pick<AdminClient, 'from'>;

export async function countRows(admin: CountingClient): Promise<RowCounts> {
  const out = {} as RowCounts;
  for (const table of GUARDED_TABLES) {
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true });
    if (error) throw new Error(`growth guard: counting ${table} failed: ${error.message}`);
    if (typeof count !== 'number') throw new Error(`growth guard: no count returned for ${table}`);
    out[table] = count;
  }
  return out;
}

/** One line per table that grew, e.g. "audit_log grew by 2 (10 → 12)". Shrinking is not growth. */
export function findGrowth(before: RowCounts, after: RowCounts): string[] {
  const out: string[] = [];
  for (const table of GUARDED_TABLES) {
    if (typeof before[table] !== 'number' || typeof after[table] !== 'number') {
      out.push(`${table} has no count (before ${before[table]}, after ${after[table]})`);
      continue;
    }
    const delta = after[table] - before[table];
    if (delta > 0) out.push(`${table} grew by ${delta} (${before[table]} → ${after[table]})`);
  }
  return out;
}

export function assertNoGrowth(before: RowCounts, after: RowCounts): void {
  const grown = findGrowth(before, after);
  if (grown.length > 0) {
    throw new Error(`Zero-growth guard failed: the hosted run wrote rows.\n${grown.join('\n')}`);
  }
}
