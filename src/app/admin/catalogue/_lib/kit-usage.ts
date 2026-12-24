// "Used in kits" reads for the 03a / 03b pages (04a spec Part A AC-16, AC-27; Part B §14; plan step 21). store_admin
// only, after the page guard: ONE admin_kit_usage call for the page's variant ids. A failed read becomes the error
// state (the usageFailed copy), never a throw.
import 'server-only';
import type { KitUsageState } from '@/components/admin/catalogue/kit-usage-notice';
import { kitUsage, type KitUsage } from '@/server/services/admin-kits';
import type { Db } from '@/server/supabase/server';

export type KitUsageRead = { state: KitUsageState; byVariant: (variantId: string) => KitUsageState };

const ERROR: KitUsageState = { status: 'error' };

/** null when there is nothing to read (no ids). */
export async function readKitUsage(db: Db, variantIds: readonly string[]): Promise<KitUsageRead | null> {
  const ids = [...new Set(variantIds)];
  if (ids.length === 0) return null;
  let map: Map<string, KitUsage[]>;
  try {
    map = await kitUsage(db, ids);
  } catch {
    return { state: ERROR, byVariant: () => ERROR };
  }
  // Across variants, kits keep the read's kit-name order (a stable sort keeps each kit's tier order).
  const all = ids.flatMap((id) => map.get(id) ?? []).sort((a, b) => a.kitName.localeCompare(b.kitName));
  return { state: { status: 'ok', uses: all }, byVariant: (id) => ({ status: 'ok', uses: map.get(id) ?? [] }) };
}
