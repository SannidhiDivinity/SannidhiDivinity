// Result shape of every 03a admin server action (spec Part A §5.2, FR-3, FR-11). Actions never throw to the
// client: they catch and return { error } built by toActionError.
import { AppError, fromAdminPostgrest, internalError, isPostgrestLike } from '@/server/http/errors';

export type ActionError = { code: string; message: string; fieldErrors?: Record<string, string[]>; details?: unknown };
export type ConflictDetails<T> = { current: T; updatedAt: string; updatedBy: { email: string } | null }; // code 'CONFLICT' (AC-34)
export type ActionResult<T> = { ok: true; data: T; replayed?: boolean; message?: string } | { ok?: never; error: ActionError };

function isFieldErrors(v: unknown): v is Record<string, string[]> {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    Object.values(v).every((list) => Array.isArray(list) && list.every((m) => typeof m === 'string'))
  );
}

function fromAppError(e: AppError): ActionError {
  const out: ActionError = { code: e.code, message: e.message };
  if (e.details === undefined) return out;
  const { fieldErrors, ...rest } = e.details;
  if (isFieldErrors(fieldErrors)) out.fieldErrors = fieldErrors;
  else if (fieldErrors !== undefined) rest.fieldErrors = fieldErrors;
  if (Object.keys(rest).length > 0) out.details = rest;
  return out;
}

/**
 * FR-11: AppError → its code/message (details.fieldErrors lifted); a Postgres-like error → the §3 admin table
 * (constraint names and P0001 messages first), then the shared errors.ts mapping; anything else → INTERNAL with
 * a request id. Raw database text never reaches the result; only the SQLSTATE is logged.
 */
export function toActionError(e: unknown): ActionError {
  if (e instanceof AppError) return fromAppError(e);
  if (isPostgrestLike(e)) return fromAppError(fromAdminPostgrest(e));
  return fromAppError(internalError('unexpected error in admin action'));
}
