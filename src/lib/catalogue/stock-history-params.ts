// /admin/inventory/variants/<id>/history URL state (03b spec Part A AC-10, §5.2 StockHistoryQuery; C8, C9). Pure.
// Lenient: each key is checked on its own; an invalid value drops only that key. An inverted date range drops both
// dates (C9). `from` is the back-link origin and is never read here.
import { parseLenient, toListHref, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { StockHistoryQuery } from '@/lib/validation/admin-stock';

const HISTORY_KEYS = ['type', 'from_date', 'to_date', 'page'] as const;

export function parseStockHistoryParams(params: AdminSearchParams): StockHistoryQuery {
  const out = parseLenient<StockHistoryQuery>(params, StockHistoryQuery.shape, HISTORY_KEYS);
  if (out.from_date !== undefined && out.to_date !== undefined && out.from_date > out.to_date) {
    delete out.from_date;
    delete out.to_date;
  }
  return out;
}

export function stockHistoryPath(variantId: string): string {
  return `/admin/inventory/variants/${variantId}/history`;
}

export function toStockHistoryHref(variantId: string, state: StockHistoryQuery, patch?: Partial<StockHistoryQuery>): string {
  return toListHref<StockHistoryQuery>(stockHistoryPath(variantId), HISTORY_KEYS, state, patch);
}
