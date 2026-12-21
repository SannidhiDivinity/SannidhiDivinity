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
  | 'INTERNAL';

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
  // Only the SQLSTATE is logged: Postgres messages and details can hold emails or other PII.
  return internalError(`postgres error code=${/^[0-9A-Z]{5}$/.test(code) ? code : 'unknown'}`);
}

export function isPostgrestLike(e: unknown): e is PostgrestLikeError {
  if (typeof e !== 'object' || e === null || e instanceof AppError) return false;
  const o = e as Record<string, unknown>;
  return typeof o.code === 'string' && typeof o.message === 'string' && ('details' in o || 'hint' in o);
}
