// Admin kit services (04a spec Part A AC-1–AC-5, AC-9–AC-11, AC-13, AC-15, AC-16, FR-1, FR-2, FR-4, FR-5, FR-6, §3,
// §5.2). Every function takes the caller's user-scoped Db (FR-1): RLS, grants, the kit triggers and the two definer
// write functions decide every read and write. Services throw AppError (database errors through fromAdminPostgrest,
// so the §3 rows apply). Every price, total, status and availability comes from an rpc row as it is: TypeScript never
// computes kit money or stock (AC-6, FR-6). Inputs are the output of the step-11 schemas (paise, basis points).
// Tables touched through PostgREST: pooja_types, poojas, kits and store_settings only; kit tiers and recipe lines are
// written only by save_kit_tier / set_kit_tier_active (AC-30).
import 'server-only';
import { messages } from '@/lib/i18n/messages/en';
import type { StockStatus } from '@/lib/validation/catalogue';
import {
  ADMIN_KITS_PAGE_SIZE,
  PRICE_CHECK_PAGE_SIZE,
  toDbLines,
  toDbPricing,
  type KitDiscountLimitInput,
  type KitInput,
  type KitLine,
  type KitListQuery,
  type KitPricing,
  type PoojaInput,
  type PoojaTypeInput,
  type PriceCheckQuery,
  type PriceCheckStatus,
  type TierActiveInput,
  type TierInput,
} from '@/lib/validation/admin-kits';
import { AppError, fromAdminPostgrest, internalError, type KitErrorContext } from '@/server/http/errors';
import { idFromKey } from '@/server/http/idempotency';
import { assertId, assertToken, createIdempotent, loose, updateWithToken, type Row } from '@/server/services/admin-write';
import type { Db } from '@/server/supabase/server';

// Page sizes live with the list schemas so pages can use them without importing this server module's values.
export { ADMIN_KITS_PAGE_SIZE, PRICE_CHECK_PAGE_SIZE };
export const KIT_USAGE_MAX_IDS = 500; // 03b cap per call

// ---------------------------------------------------------------- types

export type AdminPoojaType = { id: string; slug: string; name: string; nameTa: string | null; sortOrder: number; isActive: boolean; updatedAt: string };

export type AdminPooja = {
  id: string;
  poojaTypeId: string | null;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  imagePath: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
};

export type AdminKit = {
  id: string;
  poojaId: string | null;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  imagePath: string | null;
  sortOrder: number;
  isActive: boolean;
  defaultTierId: string | null;
  popularTierId: string | null;
  updatedAt: string;
};

export type AdminKitRow = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  poojaId: string | null;
  poojaName: string | null;
  isActive: boolean;
  imagePath: string | null;
  tierCount: number;
  activeTierCount: number;
  minPricePaise: number | null;
  maxPricePaise: number | null;
  defaultTierName: string | null;
  defaultStockStatus: StockStatus | null;
  attentionCount: number;
  updatedAt: string;
};

export type AdminTier = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  isDefault: boolean;
  isPopular: boolean;
  pricingMode: 'fixed' | 'calculated';
  fixedPricePaise: number | null;
  discountType: 'none' | 'percent' | 'amount';
  discountValue: number;
  includedCount: number;
  optionalCount: number;
  itemsTotalPaise: number | null;
  mrpTotalPaise: number | null;
  pricePaise: number | null;
  savingPaise: number | null;
  discountBp: number | null;
  priceCheck: PriceCheckStatus | null;
  availableKits: number | null;
  limitingSku: string | null;
  stockStatus: StockStatus | null;
  updatedAt: string;
};

export type AdminTierLine = {
  id: string;
  variantId: string;
  sku: string;
  variantLabel: string;
  productId: string;
  productName: string;
  productNameTa: string | null;
  role: 'included' | 'optional';
  quantity: number;
  sortOrder: number;
  pricePaise: number;
  mrpPaise: number;
  lineTotalPaise: number;
  sharePaise: number | null;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  lineStatus: StockStatus;
  variantIsActive: boolean;
  productIsActive: boolean;
};

export type TierQuote = {
  includedCount: number;
  optionalCount: number;
  itemsTotalPaise: number | null;
  mrpTotalPaise: number | null;
  pricePaise: number | null;
  savingPaise: number | null;
  discountBp: number | null;
  priceCheck: PriceCheckStatus | null;
  availableKits: number | null;
  stockStatus: StockStatus | null;
};

export type SaveTierResult = {
  tierId: string;
  updatedAt: string;
  pricePaise: number | null;
  itemsTotalPaise: number | null;
  mrpTotalPaise: number | null;
  priceCheck: PriceCheckStatus | null;
  replayed: boolean;
};

export type SetTierActiveResult = { isActive: boolean; updatedAt: string; defaultTierId: string | null; kitIsActive: boolean; replayed: boolean };

export type PriceCheckRow = {
  kitId: string;
  kitName: string;
  kitIsActive: boolean;
  tierId: string;
  tierName: string;
  tierIsActive: boolean;
  pricingMode: 'fixed' | 'calculated';
  pricePaise: number | null;
  itemsTotalPaise: number | null;
  mrpTotalPaise: number | null;
  discountBp: number | null;
  priceCheck: PriceCheckStatus;
  limitBp: number;
};

export type KitUsage = {
  kitId: string;
  kitName: string;
  kitIsActive: boolean;
  tierId: string;
  tierName: string;
  tierIsActive: boolean;
  role: 'included' | 'optional';
  pricingMode: 'fixed' | 'calculated';
};

export type KitVariantHit = {
  variantId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  productId: string;
  productName: string;
  productNameTa: string | null;
  pricePaise: number;
  mrpPaise: number;
  variantIsActive: boolean;
  productIsActive: boolean;
  stockStatus: StockStatus;
};

// ---------------------------------------------------------------- row mapping (field by field)

const str = (v: unknown): string => (typeof v === 'string' ? v : String(v ?? ''));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const bool = (v: unknown): boolean => v === true;
const cast = <T>(v: unknown): T => v as T;

function toPoojaType(r: Row): AdminPoojaType {
  return {
    id: str(r.id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    sortOrder: num(r.sort_order),
    isActive: bool(r.is_active),
    updatedAt: str(r.updated_at),
  };
}

function toPooja(r: Row): AdminPooja {
  return {
    id: str(r.id),
    poojaTypeId: strOrNull(r.pooja_type_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    description: strOrNull(r.description),
    imagePath: strOrNull(r.image_path),
    sortOrder: num(r.sort_order),
    isActive: bool(r.is_active),
    updatedAt: str(r.updated_at),
  };
}

function toKit(r: Row): AdminKit {
  return {
    id: str(r.id),
    poojaId: strOrNull(r.pooja_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    description: strOrNull(r.description),
    imagePath: strOrNull(r.image_path),
    sortOrder: num(r.sort_order),
    isActive: bool(r.is_active),
    defaultTierId: strOrNull(r.default_tier_id),
    popularTierId: strOrNull(r.popular_tier_id),
    updatedAt: str(r.updated_at),
  };
}

function toKitRow(r: Row): AdminKitRow {
  return {
    id: str(r.kit_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    poojaId: strOrNull(r.pooja_id),
    poojaName: strOrNull(r.pooja_name),
    isActive: bool(r.is_active),
    imagePath: strOrNull(r.image_path),
    tierCount: num(r.tier_count),
    activeTierCount: num(r.active_tier_count),
    minPricePaise: numOrNull(r.min_price_paise),
    maxPricePaise: numOrNull(r.max_price_paise),
    defaultTierName: strOrNull(r.default_tier_name),
    defaultStockStatus: cast<StockStatus | null>(r.default_stock_status ?? null),
    attentionCount: num(r.attention_count),
    updatedAt: str(r.updated_at),
  };
}

function toTier(r: Row): AdminTier {
  return {
    id: str(r.tier_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    description: strOrNull(r.description),
    sortOrder: num(r.sort_order),
    isActive: bool(r.is_active),
    isDefault: bool(r.is_default),
    isPopular: bool(r.is_popular),
    pricingMode: cast<AdminTier['pricingMode']>(r.pricing_mode),
    fixedPricePaise: numOrNull(r.fixed_price_paise),
    discountType: cast<AdminTier['discountType']>(r.discount_type),
    discountValue: num(r.discount_value),
    includedCount: num(r.included_count),
    optionalCount: num(r.optional_count),
    itemsTotalPaise: numOrNull(r.items_total_paise),
    mrpTotalPaise: numOrNull(r.mrp_total_paise),
    pricePaise: numOrNull(r.price_paise),
    savingPaise: numOrNull(r.saving_paise),
    discountBp: numOrNull(r.discount_bp),
    priceCheck: cast<PriceCheckStatus | null>(r.price_check ?? null),
    availableKits: numOrNull(r.available_kits),
    limitingSku: strOrNull(r.limiting_sku),
    stockStatus: cast<StockStatus | null>(r.stock_status ?? null),
    updatedAt: str(r.updated_at),
  };
}

function toTierLine(r: Row): AdminTierLine {
  return {
    id: str(r.component_id),
    variantId: str(r.variant_id),
    sku: str(r.sku),
    variantLabel: str(r.variant_label),
    productId: str(r.product_id),
    productName: str(r.product_name),
    productNameTa: strOrNull(r.product_name_ta),
    role: cast<AdminTierLine['role']>(r.role),
    quantity: num(r.quantity),
    sortOrder: num(r.sort_order),
    pricePaise: num(r.price_paise),
    mrpPaise: num(r.mrp_paise),
    lineTotalPaise: num(r.line_total_paise),
    sharePaise: numOrNull(r.share_paise),
    onHand: num(r.on_hand),
    reserved: num(r.reserved),
    available: num(r.available),
    lowStockThreshold: num(r.low_stock_threshold),
    lineStatus: cast<StockStatus>(r.line_status),
    variantIsActive: bool(r.variant_is_active),
    productIsActive: bool(r.product_is_active),
  };
}

function toQuote(r: Row): TierQuote {
  return {
    includedCount: num(r.included_count),
    optionalCount: num(r.optional_count),
    itemsTotalPaise: numOrNull(r.items_total_paise),
    mrpTotalPaise: numOrNull(r.mrp_total_paise),
    pricePaise: numOrNull(r.price_paise),
    savingPaise: numOrNull(r.saving_paise),
    discountBp: numOrNull(r.discount_bp),
    priceCheck: cast<PriceCheckStatus | null>(r.price_check ?? null),
    availableKits: numOrNull(r.available_kits),
    stockStatus: cast<StockStatus | null>(r.stock_status ?? null),
  };
}

function toPriceCheckRow(r: Row): PriceCheckRow {
  return {
    kitId: str(r.kit_id),
    kitName: str(r.kit_name),
    kitIsActive: bool(r.kit_is_active),
    tierId: str(r.tier_id),
    tierName: str(r.tier_name),
    tierIsActive: bool(r.tier_is_active),
    pricingMode: cast<PriceCheckRow['pricingMode']>(r.pricing_mode),
    pricePaise: numOrNull(r.price_paise),
    itemsTotalPaise: numOrNull(r.items_total_paise),
    mrpTotalPaise: numOrNull(r.mrp_total_paise),
    discountBp: numOrNull(r.discount_bp),
    priceCheck: cast<PriceCheckStatus>(r.price_check),
    limitBp: num(r.limit_bp),
  };
}

function toUsage(r: Row): KitUsage {
  return {
    kitId: str(r.kit_id),
    kitName: str(r.kit_name),
    kitIsActive: bool(r.kit_is_active),
    tierId: str(r.tier_id),
    tierName: str(r.tier_name),
    tierIsActive: bool(r.tier_is_active),
    role: cast<KitUsage['role']>(r.role),
    pricingMode: cast<KitUsage['pricingMode']>(r.pricing_mode),
  };
}

function toHit(r: Row): KitVariantHit {
  return {
    variantId: str(r.variant_id),
    sku: str(r.sku),
    label: str(r.label),
    labelTa: strOrNull(r.label_ta),
    productId: str(r.product_id),
    productName: str(r.product_name),
    productNameTa: strOrNull(r.product_name_ta),
    pricePaise: num(r.price_paise),
    mrpPaise: num(r.mrp_paise),
    variantIsActive: bool(r.variant_is_active),
    productIsActive: bool(r.product_is_active),
    stockStatus: cast<StockStatus>(r.stock_status),
  };
}

// CONFLICT details.current: the row in form field names, so the conflict UI can compare with the form (03a AC-34).
const poojaTypeCurrent = (r: Row) => {
  const t = toPoojaType(r);
  return { name: t.name, nameTa: t.nameTa, slug: t.slug, sortOrder: t.sortOrder, isActive: t.isActive };
};
const poojaCurrent = (r: Row) => {
  const p = toPooja(r);
  return { poojaTypeId: p.poojaTypeId, name: p.name, nameTa: p.nameTa, slug: p.slug, description: p.description, sortOrder: p.sortOrder, isActive: p.isActive };
};
const kitCurrent = (r: Row) => {
  const k = toKit(r);
  return {
    poojaId: k.poojaId,
    name: k.name,
    nameTa: k.nameTa,
    slug: k.slug,
    description: k.description,
    sortOrder: k.sortOrder,
    defaultTierId: k.defaultTierId,
    isActive: k.isActive,
  };
};
const limitCurrent = (r: Row) => ({ limitBp: num(r.kit_discount_warn_bp) });

// ---------------------------------------------------------------- rpc helper

async function rpcRows(db: Db, fn: string, args: Record<string, unknown>, ctx?: KitErrorContext): Promise<Row[]> {
  const { data, error } = await loose(db).rpc(fn, args);
  if (error) throw fromAdminPostgrest(error, ctx);
  return Array.isArray(data) ? (data as Row[]) : [];
}

function firstRow(list: Row[], fn: string): Row {
  const row = list[0];
  if (!row) throw internalError(`admin kit function returned no row fn=${fn.replace(/[^a-z_]/g, '')}`);
  return row;
}

const totalOf = (list: Row[]): number => (list[0] ? num(list[0].total_count) : 0);

/** T11-5: KIT_PRICE_TOO_LOW is reported on the discount field when there is one, else on the pricing mode. */
function pricingContext(p: KitPricing): KitErrorContext {
  return { discountType: p.mode === 'fixed' ? 'none' : p.discount.type };
}

// ---------------------------------------------------------------- pooja types (AC-1)

const POOJA_TYPE_COLUMNS = 'id, slug, name, name_ta, sort_order, is_active, updated_at';

/** AC-1: every type, inactive included, sort_order then name; poojaCount counts every pooja of the type (one select). */
export async function listPoojaTypesAdmin(db: Db): Promise<(AdminPoojaType & { poojaCount: number })[]> {
  const { data, error } = await loose(db).from('pooja_types').select(`${POOJA_TYPE_COLUMNS}, poojas(count)`).order('sort_order').order('name');
  if (error) throw fromAdminPostgrest(error);
  return ((data ?? []) as (Row & { poojas?: { count?: unknown }[] })[]).map((r) => ({ ...toPoojaType(r), poojaCount: num(r.poojas?.[0]?.count) }));
}

function poojaTypeRow(input: PoojaTypeInput): Row {
  return { name: input.name, name_ta: input.nameTa, slug: input.slug, sort_order: input.sortOrder };
}

/** AC-1, FR-4: new types start inactive (database rule); id = idFromKey(userId, key). */
export async function createPoojaType(db: Db, userId: string, input: PoojaTypeInput, key: string): Promise<{ poojaType: AdminPoojaType; replayed: boolean }> {
  const row = poojaTypeRow(input);
  const res = await createIdempotent(db, 'pooja_types', idFromKey(userId, key), row, Object.keys(row));
  return { poojaType: toPoojaType(res.row), replayed: res.replayed };
}

export async function updatePoojaType(db: Db, id: string, input: PoojaTypeInput, expectedUpdatedAt: string): Promise<{ poojaType: AdminPoojaType; replayed: boolean }> {
  const res = await updateWithToken(db, 'pooja_types', id, poojaTypeRow(input), expectedUpdatedAt, poojaTypeCurrent);
  return { poojaType: toPoojaType(res.row), replayed: res.replayed };
}

/** AC-1: the database trigger writes pooja_type.activated / deactivated. */
export async function setPoojaTypeActive(db: Db, id: string, active: boolean, expectedUpdatedAt: string): Promise<{ poojaType: AdminPoojaType; replayed: boolean }> {
  const res = await updateWithToken(db, 'pooja_types', id, { is_active: active }, expectedUpdatedAt, poojaTypeCurrent);
  return { poojaType: toPoojaType(res.row), replayed: res.replayed };
}

// ---------------------------------------------------------------- poojas (AC-2)

const POOJA_COLUMNS = 'id, pooja_type_id, slug, name, name_ta, description, image_path, sort_order, is_active, updated_at';

/** AC-2: every pooja, inactive included, sort_order then name, with its type name and kit counts (one select). */
export async function listPoojasAdmin(db: Db): Promise<(AdminPooja & { typeName: string | null; kitCount: number; activeKitCount: number })[]> {
  const { data, error } = await loose(db)
    .from('poojas')
    .select(`${POOJA_COLUMNS}, pooja_types(name), kits(is_active)`)
    .order('sort_order')
    .order('name');
  if (error) throw fromAdminPostgrest(error);
  type Listed = Row & { pooja_types?: { name?: unknown } | null; kits?: { is_active?: unknown }[] };
  return ((data ?? []) as Listed[]).map((r) => {
    const kits = Array.isArray(r.kits) ? r.kits : [];
    return {
      ...toPooja(r),
      typeName: strOrNull(r.pooja_types?.name),
      kitCount: kits.length,
      activeKitCount: kits.filter((k) => k.is_active === true).length,
    };
  });
}

export async function getPoojaAdmin(db: Db, id: string): Promise<AdminPooja | null> {
  const poojaId = assertId(id);
  const { data, error } = await loose(db).from('poojas').select(POOJA_COLUMNS).eq('id', poojaId).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  return data ? toPooja(data as Row) : null;
}

function poojaRow(input: PoojaInput): Row {
  return {
    pooja_type_id: input.poojaTypeId,
    name: input.name,
    name_ta: input.nameTa,
    slug: input.slug,
    description: input.description,
    sort_order: input.sortOrder,
  };
}

/** AC-2, FR-4: new poojas start inactive; an inactive type is allowed. */
export async function createPooja(db: Db, userId: string, input: PoojaInput, key: string): Promise<{ pooja: AdminPooja; replayed: boolean }> {
  const row = poojaRow(input);
  const res = await createIdempotent(db, 'poojas', idFromKey(userId, key), row, Object.keys(row));
  return { pooja: toPooja(res.row), replayed: res.replayed };
}

export async function updatePooja(db: Db, id: string, input: PoojaInput, expectedUpdatedAt: string): Promise<{ pooja: AdminPooja; replayed: boolean }> {
  const res = await updateWithToken(db, 'poojas', id, poojaRow(input), expectedUpdatedAt, poojaCurrent);
  return { pooja: toPooja(res.row), replayed: res.replayed };
}

/** AC-2: no prerequisite (a pooja without kits is still listed on the shop, with its no-kits line). */
export async function setPoojaActive(db: Db, id: string, active: boolean, expectedUpdatedAt: string): Promise<{ pooja: AdminPooja; replayed: boolean }> {
  const res = await updateWithToken(db, 'poojas', id, { is_active: active }, expectedUpdatedAt, poojaCurrent);
  return { pooja: toPooja(res.row), replayed: res.replayed };
}

// ---------------------------------------------------------------- kits (AC-3, AC-10)

const KIT_COLUMNS = 'id, pooja_id, slug, name, name_ta, description, image_path, sort_order, is_active, default_tier_id, popular_tier_id, updated_at';

/** AC-3: one admin_kits call per page (25 per page); total from the first row (no past-last re-read, as 03a). */
export async function listKitsAdmin(db: Db, q: KitListQuery): Promise<{ items: AdminKitRow[]; total: number }> {
  const page = q.page ?? 1;
  const list = await rpcRows(db, 'admin_kits', {
    p_q: q.q ?? null,
    p_active: q.status === 'active' ? true : q.status === 'inactive' ? false : null,
    p_pooja_id: q.pooja !== undefined && q.pooja !== 'none' ? q.pooja : null,
    p_without_pooja: q.pooja === 'none',
    p_limit: ADMIN_KITS_PAGE_SIZE,
    p_offset: (page - 1) * ADMIN_KITS_PAGE_SIZE,
  });
  return { items: list.map(toKitRow), total: totalOf(list) };
}

async function kitRow(db: Db, id: string): Promise<AdminKit | null> {
  const { data, error } = await loose(db).from('kits').select(KIT_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  return data ? toKit(data as Row) : null;
}

/** FR-2: the kit row, then its tiers with their quotes (two round trips); unknown or unreadable kit → null. */
export async function getKitAdmin(db: Db, id: string): Promise<{ kit: AdminKit; tiers: AdminTier[] } | null> {
  const kitId = assertId(id);
  const kit = await kitRow(db, kitId);
  if (!kit) return null;
  const tiers = (await rpcRows(db, 'admin_kit_tiers', { p_kit_id: kitId })).map(toTier);
  return { kit, tiers };
}

function kitRowValues(input: KitInput): Row {
  return {
    pooja_id: input.poojaId,
    name: input.name,
    name_ta: input.nameTa,
    slug: input.slug,
    description: input.description,
    sort_order: input.sortOrder,
    default_tier_id: input.defaultTierId,
  };
}

/** AC-3, FR-4: new kits start inactive (NEW_ROW_INACTIVE). */
export async function createKit(db: Db, userId: string, input: KitInput, key: string): Promise<{ kit: AdminKit; replayed: boolean }> {
  const row = kitRowValues(input);
  const res = await createIdempotent(db, 'kits', idFromKey(userId, key), row, Object.keys(row));
  return { kit: toKit(res.row), replayed: res.replayed };
}

/** AC-3: "Shown first" is defaultTierId; Popular is set only by save_kit_tier (AC-9) and is_active only by setKitActive. */
export async function updateKit(db: Db, id: string, input: KitInput, expectedUpdatedAt: string): Promise<{ kit: AdminKit; replayed: boolean }> {
  const res = await updateWithToken(db, 'kits', id, kitRowValues(input), expectedUpdatedAt, kitCurrent);
  return { kit: toKit(res.row), replayed: res.replayed };
}

/** AC-10 (c): the kits guard decides (KIT_NEEDS_ACTIVE_TIER); the trigger writes kit.activated / deactivated. */
export async function setKitActive(db: Db, id: string, active: boolean, expectedUpdatedAt: string): Promise<{ kit: AdminKit; replayed: boolean }> {
  const res = await updateWithToken(db, 'kits', id, { is_active: active }, expectedUpdatedAt, kitCurrent);
  return { kit: toKit(res.row), replayed: res.replayed };
}

// ---------------------------------------------------------------- tiers (AC-4, AC-5, AC-10, AC-11)

/**
 * FR-2 tier editor: kit row + admin_kit_tiers + admin_kit_tier_lines (≤ 3 round trips). Unknown kit → null (no rpc);
 * a tier that is not one of this kit's tiers → null (no lines read). The `?copy=` source uses the same read.
 */
export async function getTierAdmin(
  db: Db,
  kitId: string,
  tierId: string,
): Promise<{ kit: AdminKit; tiers: AdminTier[]; tier: AdminTier; lines: AdminTierLine[] } | null> {
  const tid = assertId(tierId);
  const found = await getKitAdmin(db, kitId);
  if (!found) return null;
  const tier = found.tiers.find((t) => t.id === tid);
  if (!tier) return null;
  const lines = (await rpcRows(db, 'admin_kit_tier_lines', { p_tier_id: tid })).map(toTierLine);
  return { ...found, tier, lines };
}

/**
 * AC-4, AC-5: one save_kit_tier call writes the details, pricing and whole recipe; the database computes the price
 * and decides replays, conflicts and price rules. A new tier's id is idFromKey(userId, key).
 */
export async function saveTier(db: Db, userId: string, input: TierInput & { tierId?: string | null }): Promise<SaveTierResult> {
  const token = input.expectedUpdatedAt === null ? null : assertToken(input.expectedUpdatedAt);
  const ctx = pricingContext(input.pricing);
  const list = await rpcRows(
    db,
    'save_kit_tier',
    {
      p_tier_id: input.tierId ?? idFromKey(userId, input.idempotencyKey),
      p_kit_id: input.kitId,
      p_expected_updated_at: token,
      p_slug: input.slug,
      p_name: input.name,
      p_name_ta: input.nameTa,
      p_description: input.description,
      p_sort_order: input.sortOrder,
      p_is_popular: input.isPopular,
      ...toDbPricing(input.pricing),
      p_lines: toDbLines(input.lines),
    },
    ctx,
  );
  const r = firstRow(list, 'save');
  return {
    tierId: str(r.tier_id),
    updatedAt: str(r.updated_at),
    pricePaise: numOrNull(r.price_paise),
    itemsTotalPaise: numOrNull(r.items_total_paise),
    mrpTotalPaise: numOrNull(r.mrp_total_paise),
    priceCheck: cast<PriceCheckStatus | null>(r.price_check ?? null),
    replayed: bool(r.replayed),
  };
}

/** AC-10: activation rules, the default hand-over and the kit's state are decided in set_kit_tier_active. */
export async function setTierActive(db: Db, input: TierActiveInput): Promise<SetTierActiveResult> {
  const token = assertToken(input.expectedUpdatedAt);
  const list = await rpcRows(db, 'set_kit_tier_active', { p_tier_id: input.tierId, p_active: input.active, p_expected_updated_at: token });
  const r = firstRow(list, 'activate');
  return {
    isActive: bool(r.is_active),
    updatedAt: str(r.updated_at),
    defaultTierId: strOrNull(r.default_tier_id),
    kitIsActive: bool(r.kit_is_active),
    replayed: bool(r.replayed),
  };
}

/** AC-11: the unsaved pricing and lines through the same quote function as saved tiers; writes nothing. */
export async function previewTier(db: Db, tierId: string | null, pricing: KitPricing, lines: readonly KitLine[]): Promise<TierQuote> {
  const list = await rpcRows(
    db,
    'admin_kit_tier_preview',
    { p_tier_id: tierId, ...toDbPricing(pricing), p_lines: toDbLines(lines) },
    pricingContext(pricing),
  );
  return toQuote(firstRow(list, 'preview'));
}

// ---------------------------------------------------------------- price check (AC-13, AC-15)

export async function listPriceCheck(db: Db, q: PriceCheckQuery): Promise<{ items: PriceCheckRow[]; total: number }> {
  const page = q.page ?? 1;
  const list = await rpcRows(db, 'admin_kit_price_check', {
    p_status: q.show ?? null,
    p_limit: PRICE_CHECK_PAGE_SIZE,
    p_offset: (page - 1) * PRICE_CHECK_PAGE_SIZE,
  });
  return { items: list.map(toPriceCheckRow), total: totalOf(list) };
}

async function settingsRow(db: Db): Promise<Row> {
  const { data, error } = await loose(db).from('store_settings').select('id, kit_discount_warn_bp, updated_at').limit(1).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  if (!data) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
  return data as Row;
}

/** AC-13: the store-wide discount limit and its token. */
export async function getKitDiscountLimit(db: Db): Promise<{ limitBp: number; updatedAt: string }> {
  const r = await settingsRow(db);
  return { limitBp: num(r.kit_discount_warn_bp), updatedAt: str(r.updated_at) };
}

/** AC-13: token update of the single settings row; the trigger writes store_setting.updated. */
export async function setKitDiscountLimit(db: Db, input: KitDiscountLimitInput): Promise<{ limitBp: number; updatedAt: string; replayed: boolean }> {
  const token = assertToken(input.expectedUpdatedAt);
  const id = str((await settingsRow(db)).id);
  const res = await updateWithToken(db, 'store_settings', id, { kit_discount_warn_bp: input.limit }, token, limitCurrent);
  return { limitBp: num(res.row.kit_discount_warn_bp), updatedAt: str(res.row.updated_at), replayed: res.replayed };
}

// ---------------------------------------------------------------- usage and item search (AC-16, Part B §10.2)

/** AC-16: every kit tier line using each variant, one call for ≤ 500 distinct ids; variants with no use are not keys. */
export async function kitUsage(db: Db, variantIds: readonly string[]): Promise<Map<string, KitUsage[]>> {
  const ids = [...new Set(variantIds)];
  const out = new Map<string, KitUsage[]>();
  if (ids.length === 0) return out;
  if (ids.length > KIT_USAGE_MAX_IDS) {
    throw new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation, { max: KIT_USAGE_MAX_IDS });
  }
  for (const r of await rpcRows(db, 'admin_kit_usage', { p_variant_ids: ids })) {
    const key = str(r.variant_id);
    const list = out.get(key) ?? [];
    list.push(toUsage(r));
    out.set(key, list);
  }
  return out;
}

/** Part B §10.2 ItemSearch: any variant, inactive included, with price and staff stock status. */
export async function searchKitVariants(db: Db, q: string, limit = 10): Promise<KitVariantHit[]> {
  return (await rpcRows(db, 'admin_kit_variant_search', { p_q: q, p_limit: limit })).map(toHit);
}
