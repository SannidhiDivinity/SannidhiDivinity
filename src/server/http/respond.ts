// JSON response helpers for route handlers (spec §5.1). Success: { data }; error: { error: { code, message, details? } }.
import { AppError, internalError, fromPostgrest, isPostgrestLike } from '@/server/http/errors';

export function ok<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ data }, { ...init, status: init?.status ?? 200 });
}

export function created<T>(data: T): Response {
  return Response.json({ data }, { status: 201 });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function errorResponse(err: AppError): Response {
  const body: { code: string; message: string; details?: Record<string, unknown> } = {
    code: err.code,
    message: err.message,
  };
  if (err.details !== undefined) body.details = err.details;
  return Response.json({ error: body }, { status: err.status });
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (isPostgrestLike(e)) return fromPostgrest(e);
  // Unknown error: log the type only (messages may carry PII), never return its text or stack.
  return internalError(`unhandled ${e instanceof Error ? e.name : typeof e}`);
}

/** Wraps a route handler so thrown AppError / Postgres errors become the standard error body. */
export function withErrors<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await handler(...args);
    } catch (e) {
      return errorResponse(toAppError(e));
    }
  };
}
