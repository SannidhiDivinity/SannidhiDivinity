// Zero-growth guard (spec "Zero-growth hosted test data" rule 4; 02 AC-32). Global setup snapshots row counts after
// the (insert-only-missing) fixture step; global teardown counts again on hosted runs and fails if any grew.
// GUARDED_TABLES is the 01 identity set (default everywhere, so 01 callers are unchanged). Hosted runs pass
// HOSTED_GUARDED_TABLES, which adds the six catalogue tables of 02 (the fixture catalogue is read-only there) and the
// six kit tables of 04a (AC-33; fail-closed: a hosted database without the 04a migration makes countRows throw).
import type { AdminClient } from './admin-client';

export const GUARDED_TABLES = ['profiles', 'staff_roles', 'audit_log'] as const;
export const CATALOGUE_GUARDED_TABLES = [
  'categories',
  'products',
  'product_variants',
  'product_images',
  'inventory_levels',
  'stock_movements',
] as const;
export const KIT_GUARDED_TABLES = [
  'store_settings',
  'pooja_types',
  'poojas',
  'kits',
  'kit_tiers',
  'kit_tier_components',
] as const;
export const HOSTED_GUARDED_TABLES = [...GUARDED_TABLES, ...CATALOGUE_GUARDED_TABLES, ...KIT_GUARDED_TABLES] as const;

export type GuardedTable = (typeof HOSTED_GUARDED_TABLES)[number];
export type RowCounts = Partial<Record<GuardedTable, number>>;

type CountingClient = Pick<AdminClient, 'from'>;

export async function countRows(admin: CountingClient, tables: readonly GuardedTable[] = GUARDED_TABLES): Promise<RowCounts> {
  const out: RowCounts = {};
  for (const table of tables) {
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true });
    if (error) throw new Error(`growth guard: counting ${table} failed: ${error.message}`);
    if (typeof count !== 'number') throw new Error(`growth guard: no count returned for ${table}`);
    out[table] = count;
  }
  return out;
}

/** One line per table that grew, e.g. "audit_log grew by 2 (10 → 12)". Shrinking is not growth; a missing count fails. */
export function findGrowth(before: RowCounts, after: RowCounts, tables: readonly GuardedTable[] = GUARDED_TABLES): string[] {
  const out: string[] = [];
  for (const table of tables) {
    const b = before[table];
    const a = after[table];
    if (typeof b !== 'number' || typeof a !== 'number') {
      out.push(`${table} has no count (before ${b}, after ${a})`);
      continue;
    }
    const delta = a - b;
    if (delta > 0) out.push(`${table} grew by ${delta} (${b} → ${a})`);
  }
  return out;
}

export function assertNoGrowth(before: RowCounts, after: RowCounts, tables: readonly GuardedTable[] = GUARDED_TABLES): void {
  const grown = findGrowth(before, after, tables);
  if (grown.length > 0) {
    throw new Error(`Zero-growth guard failed: the hosted run wrote rows.\n${grown.join('\n')}`);
  }
}
