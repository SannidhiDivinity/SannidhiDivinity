// /admin/inventory list URL state (03a spec Part A AC-39, §5.2 StockListQuery, C18). Pure; same lenient rules
// as the products list: an invalid key is dropped, never an error.
import { StockListQuery } from '@/lib/validation/admin-catalogue';
import { parseLenient, toListHref, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';

const STOCK_LIST_KEYS = ['q', 'stock', 'page'] as const;

export function parseStockListParams(params: AdminSearchParams): StockListQuery {
  return parseLenient<StockListQuery>(params, StockListQuery.shape, STOCK_LIST_KEYS);
}

export function toStockListHref(state: StockListQuery, patch?: Partial<StockListQuery>): string {
  return toListHref<StockListQuery>('/admin/inventory', STOCK_LIST_KEYS, state, patch);
}
