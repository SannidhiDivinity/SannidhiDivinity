// Error model for /api/v1/** and server code (spec §5.1, NFR-S6).
// Clients get { error: { code, message, details? } }; raw database text and PII never leave the server.
import { messages } from '@/lib/i18n/messages/en';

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
  | 'IMAGE_INVALID';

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

/** Constraint names owned by the 02 catalogue/inventory tables; other 23505/23514 keep the 01 behaviour (500). */
const CATALOGUE_CONSTRAINT = /^(categories|products|product_variants|product_images|inventory_levels|stock_movements)_/;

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
    if (message === 'CATEGORY_NOT_FOUND') return new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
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
};

const inventoryCopy = messages.adminInventory.errors;

const ADMIN_P0001: Record<string, () => AppError> = {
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
};

/** The §3 admin mapping only (constraint names, P0001 messages, 22023); null when the shared mapping applies. */
export function fromAdminCatalogueError(err: PostgrestLikeError): AppError | null {
  const code = err.code ?? '';
  const message = err.message ?? '';
  if (code === '23505' || code === '23514') {
    const name = constraintName(message);
    const make = name !== null && Object.hasOwn(ADMIN_CONSTRAINTS, name) ? ADMIN_CONSTRAINTS[name] : undefined;
    return make ? make() : null;
  }
  if (code === 'P0001') {
    const make = Object.hasOwn(ADMIN_P0001, message) ? ADMIN_P0001[message] : undefined;
    return make ? make() : null;
  }
  if (code === '22023') {
    return fieldError('VALIDATION_FAILED', 400, messages.api.errors.validation, 'q', adminCopy.queryLength);
  }
  return null;
}

/** Admin services: a database error → AppError (§3 table first, then the shared mapping; unknown → INTERNAL). */
export function fromAdminPostgrest(err: PostgrestLikeError): AppError {
  return fromAdminCatalogueError(err) ?? fromPostgrest(err);
}
