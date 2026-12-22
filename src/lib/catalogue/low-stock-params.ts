// /admin/inventory/low-stock URL state (03b spec Part A AC-12, §5.2 LowStockQuery; C10). Pure and lenient: an
// invalid value drops only that key, never an error.
import { parseLenient, toListHref, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { LowStockQuery } from '@/lib/validation/admin-stock';

const LOW_STOCK_KEYS = ['show', 'page'] as const;

export function parseLowStockParams(params: AdminSearchParams): LowStockQuery {
  return parseLenient<LowStockQuery>(params, LowStockQuery.shape, LOW_STOCK_KEYS);
}

export function toLowStockHref(state: LowStockQuery, patch?: Partial<LowStockQuery>): string {
  return toListHref<LowStockQuery>('/admin/inventory/low-stock', LOW_STOCK_KEYS, state, patch);
}
