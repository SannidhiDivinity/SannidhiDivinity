// Variant stock nav (03b spec Part B §1; FR-10; A11Y-17): receive, adjust and history links for one variant, 3 columns
// at every width, carrying `from` so the back links return to where the user started. Short link names only (03a e2e
// counts the long receive link names on the lists, AC-37).
import { SubNav } from '@/components/admin/sub-nav';
import { messages } from '@/lib/i18n/messages/en';

export type StockFrom = 'inventory' | 'low-stock' | 'product';
export type StockPage = 'receive' | 'adjust' | 'history';

/** /admin/inventory/variants/<id>/<page>, with ?from= unless it is the default (inventory). */
export function variantStockHref(variantId: string, page: StockPage, from: StockFrom = 'inventory'): string {
  return `/admin/inventory/variants/${variantId}/${page}${from === 'inventory' ? '' : `?from=${from}`}`;
}

export function VariantStockNav({ variantId, sku, current, from }: { variantId: string; sku: string; current: StockPage; from: StockFrom }) {
  const t = messages.adminInventory.stockNav;
  const items = (['receive', 'adjust', 'history'] as const).map((key) => ({ key, href: variantStockHref(variantId, key, from), label: t[key] }));
  return <SubNav label={t.label(sku)} items={items} current={current} columns={3} />;
}
