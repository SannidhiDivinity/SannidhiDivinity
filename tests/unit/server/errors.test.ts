// Step 9 — error model (spec §5.1, NFR-S6, AC-20/C3, AC-21) and response helpers.
// Contract ('@/server/http/errors'):
//   export class AppError extends Error { constructor(code: string, status: number, message: string, details?: Record<string, unknown>) ; code; status; details }
//   export function fromPostgrest(err: { code?: string; message?: string; details?: string | null; hint?: string | null }): AppError
//     P0001 'LAST_STORE_ADMIN' → 409 LAST_STORE_ADMIN · P0001 'REASON_REQUIRED' → 400 VALIDATION_FAILED with
//     details.fieldErrors.reason: string[] (holds messages.staff.errors.reasonTooShort) · 42501 → 403 FORBIDDEN ·
//     anything else → 500 INTERNAL with details.requestId (string); the raw DB message/details never reach the
//     client; console.error is called with the requestId and never with PII from the DB error.
// Contract ('@/server/http/respond'):
//   ok(data, init?) → 200 { data } · created(data) → 201 { data } · noContent() → 204, empty body
//   withErrors<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response>
//     thrown AppError → { error: { code, message, details? } } with its status; thrown Postgres-like error → fromPostgrest;
//     anything else → 500 INTERNAL with no stack or raw message.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, fromPostgrest } from '@/server/http/errors';
import { created, noContent, ok, withErrors } from '@/server/http/respond';
import { messages } from '@/lib/i18n/messages/en';

const pg = (code: string, message: string, details: string | null = null) => ({
  name: 'PostgrestError',
  code,
  message,
  details,
  hint: null,
});

type ErrorBody = { error: { code: string; message: string; details?: Record<string, unknown> } };

let consoleError: { mock: { calls: unknown[][] } };
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AppError', () => {
  it('§5.1 carries code, status, message and optional details', () => {
    const e = new AppError('USER_NOT_FOUND', 404, messages.staff.errors.userNotFound);
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('USER_NOT_FOUND');
    expect(e.status).toBe(404);
    expect(e.message).toBe(messages.staff.errors.userNotFound);
    expect(e.details).toBeUndefined();
    const withDetails = new AppError('VALIDATION_FAILED', 400, 'Invalid', { fieldErrors: { email: ['bad'] } });
    expect(withDetails.details).toEqual({ fieldErrors: { email: ['bad'] } });
  });
});

describe('fromPostgrest (§5.1)', () => {
  it('AC-21 P0001 LAST_STORE_ADMIN → 409 LAST_STORE_ADMIN', () => {
    const e = fromPostgrest(pg('P0001', 'LAST_STORE_ADMIN'));
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('LAST_STORE_ADMIN');
    expect(e.status).toBe(409);
    expect(e.message.length).toBeGreaterThan(0);
  });

  it('AC-20 C3 P0001 REASON_REQUIRED → 400 VALIDATION_FAILED with fieldErrors.reason', () => {
    const e = fromPostgrest(pg('P0001', 'REASON_REQUIRED'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
    const fieldErrors = (e.details as { fieldErrors?: Record<string, unknown> } | undefined)?.fieldErrors;
    expect(Array.isArray(fieldErrors?.reason)).toBe(true);
    expect(fieldErrors?.reason).toContain(messages.staff.errors.reasonTooShort);
  });

  it('AC-22 42501 (permission denied) → 403 FORBIDDEN', () => {
    const e = fromPostgrest(pg('42501', 'permission denied for table staff_roles'));
    expect(e.code).toBe('FORBIDDEN');
    expect(e.status).toBe(403);
    expect(e.message).not.toContain('staff_roles');
  });

  it('AC-22 an RLS violation → 403 FORBIDDEN', () => {
    const e = fromPostgrest(pg('42501', 'new row violates row-level security policy for table "staff_roles"'));
    expect(e.code).toBe('FORBIDDEN');
    expect(e.status).toBe(403);
  });

  it('NFR-S6 an unknown error → 500 INTERNAL with a request id and no DB text or PII', () => {
    const leak = 'priya.test@sannidhi.test';
    const e = fromPostgrest(
      pg('23505', 'duplicate key value violates unique constraint "profiles_email_lower_key"', `Key (lower(email))=(${leak}) already exists.`),
    );
    expect(e.code).toBe('INTERNAL');
    expect(e.status).toBe(500);
    const requestId = (e.details as { requestId?: unknown } | undefined)?.requestId;
    expect(typeof requestId).toBe('string');
    expect(String(requestId).length).toBeGreaterThan(0);
    expect(e.message).not.toMatch(/duplicate key|profiles_email_lower_key/);
    expect(JSON.stringify(e.details)).not.toContain(leak);
    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).toContain(String(requestId));
    expect(logged).not.toContain(leak);
  });

  it('NFR-S6 an unexpected P0001 message (e.g. AUDIT_LOG_APPEND_ONLY) → 500 INTERNAL', () => {
    const e = fromPostgrest(pg('P0001', 'AUDIT_LOG_APPEND_ONLY'));
    expect(e.code).toBe('INTERNAL');
    expect(e.status).toBe(500);
  });

  it('NFR-S6 each INTERNAL error gets its own request id', () => {
    const a = fromPostgrest(pg('XX000', 'boom')).details as { requestId: string };
    const b = fromPostgrest(pg('XX000', 'boom')).details as { requestId: string };
    expect(a.requestId).not.toBe(b.requestId);
  });
});

describe('respond helpers (§5.1)', () => {
  it('§5.1 ok() → 200 JSON { data }', async () => {
    const res = ok({ id: 'x' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ data: { id: 'x' } });
  });

  it('§5.2 created() → 201 JSON { data }', async () => {
    const res = created({ id: 'y' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ data: { id: 'y' } });
  });

  it('AC-20 noContent() → 204 with an empty body', async () => {
    const res = noContent();
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});

describe('withErrors (§5.4)', () => {
  const req = () => new Request('http://127.0.0.1:3000/api/v1/admin/staff-roles', { method: 'POST' });

  it('§5.4 passes a successful response through unchanged', async () => {
    const handler = withErrors(async (r: Request) => ok({ method: r.method }));
    const res = await handler(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { method: 'POST' } });
  });

  it('AC-17 a thrown AppError becomes { error: { code, message } } with its status', async () => {
    const handler = withErrors(async (r: Request) => {
      throw new AppError('USER_NOT_FOUND', 404, messages.staff.errors.userNotFound + (r.method === 'POST' ? '' : '?'));
    });
    const res = await handler(req());
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ error: { code: 'USER_NOT_FOUND', message: messages.staff.errors.userNotFound } });
  });

  it('AC-19 AppError details are included', async () => {
    const handler = withErrors(async (r: Request) => {
      throw new AppError('VALIDATION_FAILED', 400, 'Check the highlighted fields', { fieldErrors: { role: [r.method] } });
    });
    const body = (await (await handler(req())).json()) as ErrorBody;
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual({ fieldErrors: { role: ['POST'] } });
  });

  it('AC-21 a thrown Postgres error is mapped (LAST_STORE_ADMIN → 409)', async () => {
    const handler = withErrors(async (r: Request) => {
      throw pg('P0001', r.method === 'POST' ? 'LAST_STORE_ADMIN' : 'other');
    });
    const res = await handler(req());
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe('LAST_STORE_ADMIN');
  });

  it('NFR-S6 an unexpected Error → 500 INTERNAL with no message or stack leak', async () => {
    const handler = withErrors(async (r: Request) => {
      throw new Error(`secret detail for ${r.url}`);
    });
    const res = await handler(req());
    expect(res.status).toBe(500);
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error.code).toBe('INTERNAL');
    expect(text).not.toContain('secret detail');
    expect(text).not.toMatch(/\bat .*\.(ts|js):\d+/);
  });
});
