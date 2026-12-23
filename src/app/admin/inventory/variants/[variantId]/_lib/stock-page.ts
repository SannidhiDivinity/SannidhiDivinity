// Shared server helpers for the variant stock pages (03b plan P6; spec Part B §1 "Back links and from", §11 titles).
// One variant read per request (page + generateMetadata), `from` parsing and the back link. Pages call
// requireRole('inventory') FIRST; the title helper resolves without throwing and never reads for a refused viewer.
import 'server-only';
import { cache } from 'react';
import type { StockFrom } from '@/components/admin/inventory/variant-stock-nav';
import { messages } from '@/lib/i18n/messages/en';
import { staffViewer } from '@/server/auth/session';
import { getVariantForStock, type ReceiveVariant } from '@/server/services/stock';
import type { Db } from '@/server/supabase/server';
import { isUuid } from '../../../../catalogue/_lib/page';

export type StockVariant = ReceiveVariant;

/** One header read per request (the 03a receive read, aliased as getVariantForStock). */
export const loadStockVariant = cache(async (db: Db, id: string): Promise<StockVariant | null> => getVariantForStock(db, id));

/** Plan step 17: a failed header read is the page's error state, never a throw; a missing variant stays null (404). */
export async function tryLoadStockVariant(db: Db, id: string): Promise<StockVariant | null | 'error'> {
  try {
    return await loadStockVariant(db, id);
  } catch {
    return 'error';
  }
}

/** `from` ∈ inventory (default) · low-stock · product; anything else → inventory. */
export function parseFrom(v: string | string[] | undefined): StockFrom {
  const s = Array.isArray(v) ? v[0] : v;
  return s === 'low-stock' || s === 'product' ? s : 'inventory';
}

/** "‹ Inventory" / "‹ Low stock" / "‹ {product name}". */
export function backLink(from: StockFrom, v: Pick<StockVariant, 'productId' | 'productName'>): { href: string; label: string } {
  if (from === 'low-stock') return { href: '/admin/inventory/low-stock', label: messages.adminInventory.lowStock.h1 };
  if (from === 'product') return { href: `/admin/catalogue/products/${v.productId}/variants`, label: v.productName };
  return { href: '/admin/inventory', label: messages.admin.sections.inventory };
}

/** Back link when the variant could not be read: "‹ Low stock" for that origin, otherwise "‹ Inventory". */
export function fallbackBackLink(from: StockFrom): { href: string; label: string } {
  if (from === 'low-stock') return { href: '/admin/inventory/low-stock', label: messages.adminInventory.lowStock.h1 };
  return { href: '/admin/inventory', label: messages.admin.sections.inventory };
}

/** "{page} · {SKU} · Admin" for an allowed viewer; the 403 title for a refused one (nothing read); 404 title when missing. */
export async function stockPageTitle(page: string, variantId: string): Promise<string> {
  const viewer = await staffViewer('inventory');
  if (!viewer) return messages.accessDenied.metaTitle;
  if (!isUuid(variantId)) return messages.notFound.metaTitle;
  try {
    const v = await loadStockVariant(viewer.supabase, variantId);
    return v ? messages.adminCatalogue.pageTitle(`${page} · ${v.sku}`) : messages.notFound.metaTitle;
  } catch {
    return messages.adminCatalogue.pageTitle(page);
  }
}
