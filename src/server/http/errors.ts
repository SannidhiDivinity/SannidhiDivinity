// Error model for /api/v1/** and server code (spec §5.1, NFR-S6).
// Clients get { error: { code, message, details? } }; raw database text and PII never leave the server.
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { ExpectedUpdatedAt } from '@/lib/validation/admin-catalogue';

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'FORBIDDEN_ORIGIN'
  | 'NOT_FOUND'
  | 'USER_NOT_FOUND'
  | 'LAST_STORE_ADMIN'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'CONFLICT'
  | 'CATEGORY_DEPTH'
  | AdminCatalogueErrorCode
  | StockErrorCode;

/** 03a admin action codes (spec Part A §3, C5). */
export type AdminCatalogueErrorCode =
  | 'SLUG_TAKEN'
  | 'SKU_TAKEN'
  | 'SKU_LOCKED'
  | 'PRODUCT_NEEDS_ACTIVE_VARIANT'
  | 'IMAGE_LIMIT'
  | 'IMAGE_INVALID'
  | 'ADJUST_BELOW_RESERVED'
  | 'BULK_TOO_MANY'
  | 'BULK_PRICE_INVALID'
  // 04a kits (spec Part A §3)
  | 'KIT_PRICE_ABOVE_MRP'
  | 'KIT_TIER_NEEDS_ITEM'
  | 'KIT_NEEDS_ACTIVE_TIER';

/** Stock function errors (02 migration 2): 409 with the same code and the affected variant ids. */
export type StockErrorCode = 'INSUFFICIENT_STOCK' | 'VARIANT_UNAVAILABLE' | 'RELEASE_EXCEEDS_RESERVED' | 'IDEMPOTENCY_CONFLICT';

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode | (string & {}), status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

export type PostgrestLikeError = { code?: string; message?: string; details?: string | null; hint?: string | null };

export function newRequestId(): string {
  return crypto.randomUUID();
}

/** 500 INTERNAL with a fresh request id; logs only the id and a non-PII label. */
export function internalError(label: string): AppError {
  const requestId = newRequestId();
  console.error(`[INTERNAL] requestId=${requestId} ${label}`);
  return new AppError('INTERNAL', 500, messages.api.errors.internal, { requestId });
}

export function fromPostgrest(err: PostgrestLikeError): AppError {
  const code = err.code ?? '';
  const message = err.message ?? '';
  if (code === 'P0001' && message === 'LAST_STORE_ADMIN') {
    return new AppError('LAST_STORE_ADMIN', 409, messages.staff.errors.lastAdmin);
  }
  if (code === 'P0001' && message === 'REASON_REQUIRED') {
    return new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation, {
      fieldErrors: { reason: [messages.staff.errors.reasonTooShort] },
    });
  }
  if (code === '42501') {
    return new AppError('FORBIDDEN', 403, messages.api.errors.forbidden);
  }
  const catalogueError = fromCatalogueError(code, message, err.details);
  if (catalogueError) return catalogueError;
  // Only the SQLSTATE is logged: Postgres messages and details can hold emails or other PII.
  return internalError(`postgres error code=${/^[0-9A-Z]{5}$/.test(code) ? code : 'unknown'}`);
}

// ----- 02 catalogue / inventory (spec Part A §4 "Notes for the builder") -----

const STOCK_MESSAGES: Record<StockErrorCode, string> = {
  INSUFFICIENT_STOCK: messages.catalogue.errors.insufficientStock,
  VARIANT_UNAVAILABLE: messages.catalogue.errors.variantUnavailable,
  RELEASE_EXCEEDS_RESERVED: messages.catalogue.errors.releaseExceedsReserved,
  IDEMPOTENCY_CONFLICT: messages.catalogue.errors.idempotencyConflict,
};

/** P0001 messages raised by the stock functions for bad input: the caller's fault, not a server bug. */
const STOCK_INPUT_ERRORS = new Set(['INVALID_LINES', 'INVALID_QUANTITY', 'INVALID_REASON', 'INVALID_REFERENCE', 'INVALID_IDEMPOTENCY_KEY']);

/** Constraint names owned by the 02 catalogue/inventory and 04a kit tables; other 23505/23514 keep the 01 behaviour (500). */
const CATALOGUE_CONSTRAINT =
  /^(categories|products|product_variants|product_images|inventory_levels|stock_movements|store_settings|pooja_types|poojas|kits|kit_tiers|kit_tier_components)_/;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** variant ids from the JSON detail {"variant_ids":[…]}; uuid strings only, never the raw text. */
function variantIdsFrom(details: string | null | undefined): string[] {
  if (!details) return [];
  try {
    const parsed: unknown = JSON.parse(details);
    const ids = (parsed as { variant_ids?: unknown } | null)?.variant_ids;
    return Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v)) : [];
  } catch {
    return [];
  }
}

function constraintName(message: string): string | null {
  return /constraint "([^"]+)"/.exec(message)?.[1] ?? null;
}

function fromCatalogueError(code: string, message: string, details: string | null | undefined): AppError | null {
  if (code === 'P0001') {
    if (message in STOCK_MESSAGES) {
      const stockCode = message as StockErrorCode;
      return new AppError(stockCode, 409, STOCK_MESSAGES[stockCode], { variantIds: variantIdsFrom(details) });
    }
    if (STOCK_INPUT_ERRORS.has(message)) return new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation);
    if (message === 'CATEGORY_NOT_FOUND' || message === 'KIT_NOT_FOUND') return new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
    if (message === 'CATEGORY_DEPTH') return new AppError('CATEGORY_DEPTH', 400, messages.catalogue.errors.categoryDepth);
    return null;
  }
  // INVALID_QUERY / INVALID_SORT / INVALID_PAGE from the read functions
  if (code === '22023') return new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation);
  if (code === '23505' || code === '23514') {
    const name = constraintName(message);
    if (name === null || !CATALOGUE_CONSTRAINT.test(name)) return null;
    return code === '23505'
      ? new AppError('CONFLICT', 409, messages.api.errors.conflict)
      : new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation);
  }
  return null;
}

export function isPostgrestLike(e: unknown): e is PostgrestLikeError {
  if (typeof e !== 'object' || e === null || e instanceof AppError) return false;
  const o = e as Record<string, unknown>;
  return typeof o.code === 'string' && typeof o.message === 'string' && ('details' in o || 'hint' in o);
}

// ----- 03a admin actions (spec Part A §3 errors table, FR-11, C5, C18) -----
// Checked BEFORE fromPostgrest by the admin action mapper (toActionError) and the admin services. The 02
// /api/v1 mapping above is unchanged (any catalogue 23505 there stays CONFLICT).

const adminCopy = messages.adminCatalogue.errors;
const kitCopy = messages.adminKits.errors;

/** The caller's context for errors whose field the SQL cannot name (T11-5: KIT_PRICE_TOO_LOW carries no detail). */
export type KitErrorContext = { discountType?: 'none' | 'percent' | 'amount' };

function fieldError(code: string, status: number, message: string, field: string, fieldMessage = message): AppError {
  return new AppError(code, status, message, { fieldErrors: { [field]: [fieldMessage] } });
}

const ADMIN_CONSTRAINTS: Record<string, () => AppError> = {
  categories_slug_key: () => fieldError('SLUG_TAKEN', 409, adminCopy.slugTakenCategory, 'slug'),
  products_slug_key: () => fieldError('SLUG_TAKEN', 409, adminCopy.slugTakenProduct, 'slug'),
  product_variants_sku_key: () => fieldError('SKU_TAKEN', 409, adminCopy.skuTaken, 'sku'),
  product_variants_price_le_mrp: () =>
    fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'mrp', adminCopy.priceAboveMrp),
  product_variants_price_paise_check: () =>
    fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'price', adminCopy.priceRange),
  // 03b backstops (spec Part A §3): adjust_stock checks first, so these fire only on a direct write or a race.
  stock_movements_adjust_reason: () => new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation),
  stock_movements_delta_shape: () => new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation),
  inventory_levels_reserved_bounds: () => new AppError('ADJUST_BELOW_RESERVED', 409, messages.adminInventory.errors.belowReserved),
  // 04a (spec Part A §3)
  pooja_types_slug_key: () => fieldError('SLUG_TAKEN', 409, kitCopy.slugTakenType, 'slug'),
  poojas_slug_key: () => fieldError('SLUG_TAKEN', 409, kitCopy.slugTakenPooja, 'slug'),
  kits_slug_key: () => fieldError('SLUG_TAKEN', 409, kitCopy.slugTakenKit, 'slug'),
  kit_tiers_kit_slug_key: () => fieldError('SLUG_TAKEN', 409, kitCopy.slugTakenTier, 'slug'),
};

/** 23503 rows of the admin table: "Shown first" / "Popular" must name a tier of the same kit (composite FKs). */
const ADMIN_FOREIGN_KEYS: Record<string, () => AppError> = {
  kits_default_tier_fk: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'defaultTierId', kitCopy.defaultTierInvalid),
  kits_popular_tier_fk: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'defaultTierId', kitCopy.defaultTierInvalid),
};

const inventoryCopy = messages.adminInventory.errors;
const bulkCopy = messages.adminCatalogue.bulkPrice.errors;

// ----- 03b detail parsing (plan P5): JSON details are read defensively; only safe integers, uuids, SKU-shaped
// strings and the four known row codes are kept, never raw text.

function jsonDetail(details: string | null | undefined): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed: unknown = JSON.parse(details);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Copies the safe-integer values of `from[src]` to `out[dst]`; anything else is dropped. */
function pickInts(from: Record<string, unknown>, map: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [src, dst] of Object.entries(map)) {
    const v = from[src];
    if (typeof v === 'number' && Number.isSafeInteger(v)) out[dst] = v;
  }
  return out;
}

const SKU_RE = /^[A-Z0-9._-]{1,64}$/;
export const BULK_ROW_CODES = ['PRICE_NOT_POSITIVE', 'PRICE_TOO_HIGH', 'MRP_TOO_HIGH', 'PRICE_ABOVE_MRP'] as const;
export type BulkRowCode = (typeof BULK_ROW_CODES)[number];
export type BulkInvalidRow = { variantId: string; sku?: string; code: BulkRowCode };

function bulkInvalidRows(details: string | null | undefined): BulkInvalidRow[] {
  const rows = jsonDetail(details).rows;
  if (!Array.isArray(rows)) return [];
  const out: BulkInvalidRow[] = [];
  for (const r of rows as unknown[]) {
    if (typeof r !== 'object' || r === null) continue;
    const { variant_id: id, sku, code } = r as Record<string, unknown>;
    if (typeof id !== 'string' || !UUID_RE.test(id)) continue;
    if (typeof code !== 'string' || !(BULK_ROW_CODES as readonly string[]).includes(code)) continue;
    const row: BulkInvalidRow = { variantId: id, code: code as BulkRowCode };
    if (typeof sku === 'string' && SKU_RE.test(sku)) row.sku = sku;
    out.push(row);
  }
  return out;
}

/** 04a KIT_TIER_CHANGED: the row's updated_at, kept verbatim only when it is a valid token (else dropped). */
function tierChangedDetails(details: string | null | undefined): Record<string, unknown> | undefined {
  const v = jsonDetail(details).updated_at;
  return typeof v === 'string' && ExpectedUpdatedAt.safeParse(v).success ? { updatedAt: v } : undefined;
}

/** 04a KIT_PRICE_ABOVE_MRP: the message names the MRP total when the detail carries it as a safe integer. */
function priceAboveMrp(details: string | null | undefined): AppError {
  const figures = pickInts(jsonDetail(details), { price_paise: 'pricePaise', mrp_total_paise: 'mrpTotalPaise' });
  const text = kitCopy.priceAboveMrpTotal(figures.mrpTotalPaise === undefined ? null : formatPaise(figures.mrpTotalPaise));
  return new AppError('KIT_PRICE_ABOVE_MRP', 409, text, { fieldErrors: { fixedPrice: [text] }, ...figures });
}

/** 04a KIT_PRICE_TOO_LOW (G6, T11-5): the field follows the caller's discount type; no context → pricingMode. */
function priceTooLow(ctx: KitErrorContext | undefined): AppError {
  const text = kitCopy.priceTooLow;
  if (ctx?.discountType === 'amount') return fieldError('VALIDATION_FAILED', 400, text, 'discountValue', kitCopy.discountNotBelowItems(null));
  if (ctx?.discountType === 'percent') return fieldError('VALIDATION_FAILED', 400, text, 'discountValue');
  return fieldError('VALIDATION_FAILED', 400, text, 'pricingMode');
}

/** P5: every maker receives the PostgREST `details` string; the 03a makers ignore it. 04a makers may read the context. */
const ADMIN_P0001: Record<string, (details: string | null | undefined, ctx?: KitErrorContext) => AppError> = {
  NEW_ROW_INACTIVE: () => new AppError('VALIDATION_FAILED', 400, adminCopy.newRowInactive),
  PRODUCT_NEEDS_ACTIVE_VARIANT: () => new AppError('PRODUCT_NEEDS_ACTIVE_VARIANT', 409, adminCopy.productNeedsActiveVariant),
  SKU_LOCKED: () => fieldError('SKU_LOCKED', 409, adminCopy.skuLocked, 'sku'),
  IMAGE_LIMIT: () => fieldError('IMAGE_LIMIT', 409, adminCopy.imageLimit, 'file'),
  IMAGE_PATH_MISMATCH: () => new AppError('VALIDATION_FAILED', 400, adminCopy.imagePathMismatch),
  INVALID_IMAGE_ORDER: () => new AppError('VALIDATION_FAILED', 400, adminCopy.imageOrderChanged),
  STALE_WRITE: () => new AppError('CONFLICT', 409, adminCopy.imageOrderChanged),
  CATEGORY_DEPTH: () => fieldError('CATEGORY_DEPTH', 400, adminCopy.categoryDepth, 'parentId'),
  INVALID_QUANTITY: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'quantity', inventoryCopy.quantity),
  INVALID_REASON: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'note', inventoryCopy.note),
  INVALID_REFERENCE: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'reference', inventoryCopy.reference),
  // 03b (spec Part A §3, FR-9)
  INVALID_ADJUST_REASON: () =>
    fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'reasonCode', inventoryCopy.reasonCode),
  ADJUST_BELOW_RESERVED: (details) =>
    new AppError('ADJUST_BELOW_RESERVED', 409, inventoryCopy.belowReserved, {
      fieldErrors: { quantity: [inventoryCopy.belowReserved] },
      ...pickInts(jsonDetail(details), { on_hand: 'onHand', reserved: 'reserved', max_decrease: 'maxDecrease' }),
    }),
  STOCK_CHANGED: (details) =>
    new AppError(
      'CONFLICT',
      409,
      inventoryCopy.stockChanged,
      pickInts(jsonDetail(details), { on_hand: 'onHand', reserved: 'reserved', available: 'available' }),
    ),
  INVALID_RANGE: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'from_date', inventoryCopy.dateRange),
  INVALID_PRICE_RULE: () => fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'value', bulkCopy.invalidRule),
  INVALID_SELECTION: () => new AppError('VALIDATION_FAILED', 400, bulkCopy.selectionChanged),
  BULK_TOO_MANY: (details) => new AppError('BULK_TOO_MANY', 400, bulkCopy.tooMany, pickInts(jsonDetail(details), { count: 'count', max: 'max' })),
  PRICES_CHANGED: (details) => new AppError('CONFLICT', 409, bulkCopy.pricesChanged, { variantIds: variantIdsFrom(details) }),
  BULK_PRICE_INVALID: (details) => new AppError('BULK_PRICE_INVALID', 409, bulkCopy.invalidRows, { rows: bulkInvalidRows(details) }),
  // 04a (spec Part A §3, FR-7)
  KIT_NOT_FOUND: () => new AppError('NOT_FOUND', 404, kitCopy.notFound),
  KIT_TIER_CHANGED: (details) => new AppError('CONFLICT', 409, kitCopy.tierChanged, tierChangedDetails(details)),
  KIT_PRICE_ABOVE_MRP: (details) => priceAboveMrp(details),
  KIT_PRICE_TOO_LOW: (_details, ctx) => priceTooLow(ctx),
  KIT_TIER_NEEDS_ITEM: () => fieldError('KIT_TIER_NEEDS_ITEM', 409, kitCopy.tierNeedsItem, 'lines'),
  KIT_NEEDS_ACTIVE_DEFAULT_TIER: () => new AppError('KIT_NEEDS_ACTIVE_TIER', 409, kitCopy.needsActiveTier),
  KIT_DEFAULT_TIER: () => new AppError('KIT_NEEDS_ACTIVE_TIER', 409, kitCopy.needsActiveTier),
  KIT_LINES_INVALID: () => fieldError('VALIDATION_FAILED', 400, kitCopy.linesInvalid, 'lines'),
  KIT_PRICING_INVALID: () => fieldError('VALIDATION_FAILED', 400, kitCopy.pricingInvalid, 'pricingMode'),
  KIT_INPUT_INVALID: () => new AppError('VALIDATION_FAILED', 400, kitCopy.inputInvalid),
};

/** The §3 admin mapping only (constraint names, P0001 messages, 22023); null when the shared mapping applies. */
export function fromAdminCatalogueError(err: PostgrestLikeError, ctx?: KitErrorContext): AppError | null {
  const code = err.code ?? '';
  const message = err.message ?? '';
  if (code === '23505' || code === '23514' || code === '23503') {
    const name = constraintName(message);
    const table = code === '23503' ? ADMIN_FOREIGN_KEYS : ADMIN_CONSTRAINTS;
    const make = name !== null && Object.hasOwn(table, name) ? table[name] : undefined;
    return make ? make() : null;
  }
  if (code === 'P0001') {
    const make = Object.hasOwn(ADMIN_P0001, message) ? ADMIN_P0001[message] : undefined;
    return make ? make(err.details, ctx) : null;
  }
  if (code === '22023') {
    return fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'q', adminCopy.queryLength);
  }
  return null;
}

/** Admin services: a database error → AppError (§3 table first, then the shared mapping; unknown → INTERNAL). */
export function fromAdminPostgrest(err: PostgrestLikeError, ctx?: KitErrorContext): AppError {
  return fromAdminCatalogueError(err, ctx) ?? fromPostgrest(err);
}
