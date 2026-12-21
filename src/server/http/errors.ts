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
  | StockErrorCode;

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
