import 'server-only';
// Bulk price service (03b spec Part A AC-17–AC-24, FR-1, FR-2, FR-5, FR-7, §5.3). Takes the caller's user-scoped
// client: bulk_price_preview and bulk_price_apply decide who may use them (store_admin only). Every new price is
// computed in Postgres (private.bulk_price_new); this service only sends the rule and the expected old values.
import { toDbRule, type BulkPriceApplyInput, type BulkPriceFilter, type BulkPriceRule } from '@/lib/validation/admin-stock';
import { fromAdminPostgrest, internalError, type BulkRowCode } from '@/server/http/errors';
import { idFromKey } from '@/server/http/idempotency';
import { loose, type Row } from '@/server/services/admin-write';
import type { Db } from '@/server/supabase/server';

export type BulkPreviewRow = {
  variantId: string;
  sku: string;
  label: string;
  productId: string;
  productName: string;
  variantIsActive: boolean;
  oldPricePaise: number;
  newPricePaise: number;
  oldMrpPaise: number;
  newMrpPaise: number;
  changed: boolean;
  errorCode: BulkRowCode | null;
};

export type BulkPreview = { rows: BulkPreviewRow[]; total: number; invalidCount: number; changedCount: number };

export type BulkApplyResult = { batchId: string; changed: number; unchanged: number; replayed: boolean };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => Number(v ?? 0);

function toPreviewRow(r: Row): BulkPreviewRow {
  return {
    variantId: str(r.variant_id),
    sku: str(r.sku),
    label: str(r.label),
    productId: str(r.product_id),
    productName: str(r.product_name),
    variantIsActive: r.variant_is_active === true,
    oldPricePaise: num(r.old_price_paise),
    newPricePaise: num(r.new_price_paise),
    oldMrpPaise: num(r.old_mrp_paise),
    newMrpPaise: num(r.new_mrp_paise),
    changed: r.changed === true,
    errorCode: typeof r.error_code === 'string' ? (r.error_code as BulkRowCode) : null,
  };
}

const ACTIVE = { active: true, inactive: false } as const;

/** AC-17–AC-20: one bulk_price_preview call; no rule = the step 1 selection read. */
export async function previewBulkPrices(db: Db, filter: BulkPriceFilter, rule: BulkPriceRule | null): Promise<BulkPreview> {
  const dbRule = rule ? toDbRule(rule) : null;
  const { data, error } = await loose(db).rpc('bulk_price_preview', {
    p_q: filter.q ?? null,
    p_category_id: filter.category ?? null,
    p_active: filter.status ? ACTIVE[filter.status] : null,
    p_mode: dbRule?.p_mode ?? null,
    p_value: dbRule?.p_value ?? null,
    p_apply_to_mrp: rule?.applyToMrp ?? false,
  });
  if (error) throw fromAdminPostgrest(error);
  const rows = ((data ?? []) as Row[]).map(toPreviewRow);
  const head = (data as Row[] | null)?.[0];
  return {
    rows,
    total: head ? num(head.total_count) : 0,
    invalidCount: rows.filter((r) => r.errorCode !== null).length,
    changedCount: rows.filter((r) => r.changed && r.errorCode === null).length,
  };
}

/** AC-21–AC-24: one bulk_price_apply call; batch id = idFromKey(userId, key), so a retry is a replay. */
export async function applyBulkPrices(db: Db, userId: string, input: BulkPriceApplyInput): Promise<BulkApplyResult> {
  const batchId = idFromKey(userId, input.idempotencyKey);
  const { p_mode, p_value } = toDbRule(input.rule);
  const { data, error } = await loose(db).rpc('bulk_price_apply', {
    p_mode,
    p_value,
    p_apply_to_mrp: input.rule.applyToMrp,
    p_variant_ids: input.rows.map((r) => r.variantId),
    p_expected_price_paise: input.rows.map((r) => r.expectedPricePaise),
    p_expected_mrp_paise: input.rows.map((r) => r.expectedMrpPaise),
    p_batch_id: batchId,
  });
  if (error) throw fromAdminPostgrest(error);
  const rows = (Array.isArray(data) ? data : []) as Row[];
  const head = rows[0];
  if (!head) throw internalError('bulk_price_apply returned no row');
  const changed = rows.filter((r) => r.changed === true).length;
  return { batchId, changed, unchanged: rows.length - changed, replayed: head.replayed === true };
}
