// Admin stock service (03a spec Part A AC-21–AC-23, AC-39, FR-1, §3 errors, §5.2, §5.3; C7, C9, C18). Takes the
// caller's user-scoped client: admin_stock_variants and receive_stock decide who may read or receive (SA, IO).
// Stock figures always come from the database function, never from the submitted quantity.
import 'server-only';
import { istDayBounds } from '@/lib/catalogue/ist-time';
import type { AdjustReason, LowStockQuery, MovementType, StockHistoryQuery } from '@/lib/validation/admin-stock';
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

// ----- 03b stock adjust, history and low stock (spec Part A AC-1–AC-14, FR-2, G9, §5.3) -----

/** Header read for the adjust and history pages (FR-2): the same read as the receive page. */
export const getVariantForStock = getVariantForReceive;

export type AdjustStockInput = {
  variantId: string;
  delta: number;
  reasonCode: AdjustReason;
  note: string | null;
  expectedOnHand: number;
  idempotencyKey: string;
};

export type AdjustResult = { onHand: number; reserved: number; available: number; replayed: boolean };

/** AC-1/4/5: one adjust_stock call with the admin-adjust: key prefix; figures come from the function row. */
export async function adjustStock(db: Db, input: AdjustStockInput): Promise<AdjustResult> {
  const { data, error } = await loose(db).rpc('adjust_stock', {
    p_variant_id: input.variantId,
    p_delta: input.delta,
    p_reason_code: input.reasonCode,
    p_note: input.note,
    p_expected_on_hand: input.expectedOnHand,
    p_idempotency_key: `admin-adjust:${input.idempotencyKey}`,
  });
  if (error) throw fromAdminPostgrest(error);
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined | null;
  if (!row) throw internalError('adjust_stock returned no row');
  return { onHand: num(row.on_hand), reserved: num(row.reserved), available: num(row.available), replayed: row.replayed === true };
}

export type ActorKind = 'staff' | 'former_staff' | 'system' | 'order';

export type StockMovementRow = {
  id: string;
  createdAt: string;
  type: MovementType;
  quantity: number;
  onHandDelta: number;
  reservedDelta: number;
  onHandAfter: number;
  reservedAfter: number;
  reasonCode: AdjustReason | null;
  note: string | null;
  reference: string | null;
  actor: { kind: ActorKind; email: string | null };
};

function toMovementRow(r: Row): StockMovementRow {
  return {
    id: str(r.movement_id),
    createdAt: str(r.created_at),
    type: str(r.movement_type) as MovementType,
    quantity: num(r.quantity),
    onHandDelta: num(r.on_hand_delta),
    reservedDelta: num(r.reserved_delta),
    onHandAfter: num(r.on_hand_after),
    reservedAfter: num(r.reserved_after),
    reasonCode: strOrNull(r.reason_code) as AdjustReason | null,
    note: strOrNull(r.note),
    reference: strOrNull(r.reference),
    actor: { kind: str(r.actor_kind) as ActorKind, email: strOrNull(r.actor_email) },
  };
}

/**
 * G9 / FR-2: reads `page`; a page past the last (no rows on page > 1) re-reads page 1 for the total, then the last
 * page. At most 3 calls. Returns the rows, the total and the page shown (1 when there are no rows at all).
 */
async function readPaged(read: (offset: number) => Promise<Row[]>, page: number): Promise<{ rows: Row[]; total: number; page: number }> {
  let rows = await read((page - 1) * STOCK_PAGE_SIZE);
  if (rows.length > 0 || page === 1) return { rows, total: rows.length ? num(rows[0]?.total_count) : 0, page };
  rows = await read(0);
  const total = rows.length ? num(rows[0]?.total_count) : 0;
  const last = Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE));
  if (last > 1) rows = await read((last - 1) * STOCK_PAGE_SIZE);
  return { rows, total: rows.length ? num(rows[0]?.total_count) : total, page: rows.length ? last : 1 };
}

const pageOf = (p: number | undefined): number => (p && p > 0 ? p : 1);

/** AC-8–AC-10: admin_stock_history, 25 per page, the type filter and IST day bounds. */
export async function stockHistory(
  db: Db,
  variantId: string,
  q: StockHistoryQuery,
): Promise<{ items: StockMovementRow[]; total: number; page: number }> {
  const bounds = istDayBounds(q.from_date, q.to_date);
  const read = async (offset: number): Promise<Row[]> => {
    const { data, error } = await loose(db).rpc('admin_stock_history', {
      p_variant_id: variantId,
      p_types: q.type ? [q.type] : null,
      p_from: bounds.from,
      p_to: bounds.to,
      p_limit: STOCK_PAGE_SIZE,
      p_offset: offset,
    });
    if (error) throw fromAdminPostgrest(error);
    return (data ?? []) as Row[];
  };
  const { rows, total, page } = await readPaged(read, pageOf(q.page));
  return { items: rows.map(toMovementRow), total, page };
}

export type LowStockRow = {
  variantId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  productId: string;
  productName: string;
  productNameTa: string | null;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  stockStatus: StockStatus;
};

function toLowStockRow(r: Row): LowStockRow {
  return {
    variantId: str(r.variant_id),
    sku: str(r.sku),
    label: str(r.label),
    labelTa: strOrNull(r.label_ta),
    productId: str(r.product_id),
    productName: str(r.product_name),
    productNameTa: strOrNull(r.product_name_ta),
    onHand: num(r.on_hand),
    reserved: num(r.reserved),
    available: num(r.available),
    lowStockThreshold: num(r.low_stock_threshold),
    stockStatus: str(r.stock_status) as StockStatus,
  };
}

const LOW_STOCK_STATUS = { out: 'out_of_stock', low: 'low_stock' } as const;

/** AC-12: admin_low_stock(p_status, 25, offset); total/out/low from the first row. */
export async function listLowStock(
  db: Db,
  q: LowStockQuery,
): Promise<{ items: LowStockRow[]; total: number; out: number; low: number; page: number }> {
  const status = q.show ? LOW_STOCK_STATUS[q.show] : null;
  const read = async (offset: number): Promise<Row[]> => {
    const { data, error } = await loose(db).rpc('admin_low_stock', { p_status: status, p_limit: STOCK_PAGE_SIZE, p_offset: offset });
    if (error) throw fromAdminPostgrest(error);
    return (data ?? []) as Row[];
  };
  const { rows, total, page } = await readPaged(read, pageOf(q.page));
  const head = rows[0];
  return { items: rows.map(toLowStockRow), total, out: num(head?.out_count), low: num(head?.low_count), page };
}

/** AC-14: the admin card and sub-nav counts, one admin_low_stock(null, 1, 0) call; no rows → zeros. */
export async function lowStockCounts(db: Db): Promise<{ out: number; low: number }> {
  const { data, error } = await loose(db).rpc('admin_low_stock', { p_status: null, p_limit: 1, p_offset: 0 });
  if (error) throw fromAdminPostgrest(error);
  const head = (Array.isArray(data) ? data[0] : null) as Row | undefined | null;
  return { out: num(head?.out_count), low: num(head?.low_count) };
}
