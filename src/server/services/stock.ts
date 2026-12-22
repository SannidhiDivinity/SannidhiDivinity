// Admin stock service (03a spec Part A AC-21–AC-23, AC-39, FR-1, §3 errors, §5.2, §5.3; C7, C9, C18). Takes the
// caller's user-scoped client: admin_stock_variants and receive_stock decide who may read or receive (SA, IO).
// Stock figures always come from the database function, never from the submitted quantity.
import 'server-only';
import type { StockStatus } from '@/lib/validation/catalogue';
import { fromAdminPostgrest, internalError } from '@/server/http/errors';
import { loose, type Row } from '@/server/services/admin-write';
import type { Db } from '@/server/supabase/server';

export const STOCK_PAGE_SIZE = 25;

export type StockRow = {
  variantId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  variantIsActive: boolean;
  productId: string;
  productName: string;
  productNameTa: string | null;
  productIsActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  stockStatus: StockStatus;
};

export type StockQuery = { q?: string; stock?: StockStatus; page?: number };

export type ReceiveStockInput = {
  variantId: string;
  quantity: number;
  note: string;
  reference: string | null;
  idempotencyKey: string;
};

export type ReceiveResult = { onHand: number; reserved: number; available: number; replayed: boolean };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => Number(v ?? 0);

function toStockRow(r: Row): StockRow {
  return {
    variantId: str(r.variant_id),
    sku: str(r.sku),
    label: str(r.label),
    labelTa: strOrNull(r.label_ta),
    variantIsActive: r.variant_is_active === true,
    productId: str(r.product_id),
    productName: str(r.product_name),
    productNameTa: strOrNull(r.product_name_ta),
    productIsActive: r.product_is_active === true,
    onHand: num(r.on_hand),
    reserved: num(r.reserved),
    available: num(r.available),
    lowStockThreshold: num(r.low_stock_threshold),
    stockStatus: str(r.stock_status) as StockStatus,
  };
}

/** AC-39: one call to admin_stock_variants (name / SKU search, stock filter, 25 per page). */
export async function searchVariantsForStock(db: Db, query: StockQuery): Promise<{ items: StockRow[]; total: number }> {
  const page = query.page && query.page > 0 ? query.page : 1;
  const { data, error } = await loose(db).rpc('admin_stock_variants', {
    p_q: query.q ?? null,
    p_stock: query.stock ?? null,
    p_limit: STOCK_PAGE_SIZE,
    p_offset: (page - 1) * STOCK_PAGE_SIZE,
  });
  if (error) throw fromAdminPostgrest(error);
  const rows = (data ?? []) as Row[];
  return { items: rows.map(toStockRow), total: rows.length ? num(rows[0]?.total_count) : 0 };
}

/** AC-21/22: receive_stock with the admin prefixes; a replay returns the stored figures. */
export async function receiveStock(db: Db, input: ReceiveStockInput): Promise<ReceiveResult> {
  const reference = input.reference?.trim() ? `receipt:${input.reference.trim()}` : null;
  const { data, error } = await loose(db).rpc('receive_stock', {
    p_variant_id: input.variantId,
    p_quantity: input.quantity,
    p_reason: input.note,
    p_reference: reference,
    p_idempotency_key: `admin-receive:${input.idempotencyKey}`,
  });
  if (error) throw fromAdminPostgrest(error);
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined | null;
  if (!row) throw internalError('receive_stock returned no row');
  return { onHand: num(row.on_hand), reserved: num(row.reserved), available: num(row.available), replayed: row.replayed === true };
}

export type ReceiveVariant = {
  variantId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  variantIsActive: boolean;
  productId: string;
  productName: string;
  productNameTa: string | null;
  productIsActive: boolean;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
};

type ReceiveRow = Row & {
  product?: { id?: unknown; name?: unknown; name_ta?: unknown; is_active?: unknown } | null;
  inventory_levels?: { on_hand?: unknown; reserved?: unknown } | { on_hand?: unknown; reserved?: unknown }[] | null;
};

/**
 * Part B §11: the variant shown on the receive page (product, label, current figures), read with the caller's
 * client (catalogue staff read the raw tables, 02 RLS as amended). null when not found.
 */
export async function getVariantForReceive(db: Db, variantId: string): Promise<ReceiveVariant | null> {
  const { data, error } = await loose(db)
    .from('product_variants')
    .select('id, sku, label, label_ta, is_active, low_stock_threshold, product:products(id, name, name_ta, is_active), inventory_levels(on_hand, reserved)')
    .eq('id', variantId)
    .maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  if (!data) return null;
  const r = data as ReceiveRow;
  const level = Array.isArray(r.inventory_levels) ? r.inventory_levels[0] : r.inventory_levels;
  return {
    variantId: str(r.id),
    sku: str(r.sku),
    label: str(r.label),
    labelTa: strOrNull(r.label_ta),
    variantIsActive: r.is_active === true,
    productId: str(r.product?.id),
    productName: str(r.product?.name),
    productNameTa: strOrNull(r.product?.name_ta),
    productIsActive: r.product?.is_active === true,
    onHand: num(level?.on_hand),
    reserved: num(level?.reserved),
    lowStockThreshold: num(r.low_stock_threshold),
  };
}
