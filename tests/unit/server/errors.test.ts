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

// ---------------------------------------------------------------------------------------------------------
// 02-catalogue-inventory step 8 — stock and catalogue error mapping (spec Part A §4 "Notes for the builder").
// Contract additions to fromPostgrest (01 mappings above unchanged; used by 02 reads and by 03/05 writes):
//   P0001 INSUFFICIENT_STOCK | VARIANT_UNAVAILABLE | RELEASE_EXCEEDS_RESERVED | IDEMPOTENCY_CONFLICT
//     → 409 with the same code; details.variantIds: string[] parsed from the JSON detail {"variant_ids":[…]}
//     (absent detail → no variantIds or []; malformed detail → still 409, never a throw, never the raw text).
//   P0001 INVALID_LINES | INVALID_QUANTITY | INVALID_REASON | INVALID_REFERENCE | INVALID_IDEMPOTENCY_KEY,
//     and any SQLSTATE 22023 (INVALID_QUERY / INVALID_SORT / INVALID_PAGE) → 400 VALIDATION_FAILED.
//   P0001 CATEGORY_NOT_FOUND → 404 NOT_FOUND (messages.api.errors.notFound).
//   P0001 CATEGORY_DEPTH → 400 CATEGORY_DEPTH.
//   23505 on a catalogue/inventory constraint (name starts categories_ / products_ / product_variants_ /
//     product_images_ / inventory_levels_ / stock_movements_) → 409 CONFLICT; 23514 on one → 400
//     VALIDATION_FAILED. No constraint name, column or key value in message or details. Any OTHER 23505 keeps
//     01 behaviour (500 INTERNAL; see "NFR-S6 an unknown error" above, an approved 01 test).
//   P0001 STOCK_WRITE_VIA_FUNCTION / STOCK_LEDGER_APPEND_ONLY are bugs, not user errors → 500 INTERNAL.
// ---------------------------------------------------------------------------------------------------------
const V1 = '30000000-0000-4000-8000-000000000001';
const V2 = '30000000-0000-4000-8000-000000000002';
const detailOf = (ids: string[]) => JSON.stringify({ variant_ids: ids });
const leakFree = (e: InstanceType<typeof AppError>, ...needles: string[]) => {
  const text = `${e.message} ${JSON.stringify(e.details ?? {})}`;
  for (const n of needles) expect(text).not.toContain(n);
};

describe('fromPostgrest — 02 stock errors (409)', () => {
  it.each(['INSUFFICIENT_STOCK', 'VARIANT_UNAVAILABLE', 'RELEASE_EXCEEDS_RESERVED'])(
    'AC-22 P0001 %s → 409 with details.variantIds from the JSON detail',
    (code) => {
      const e = fromPostgrest(pg('P0001', code, detailOf([V1, V2])));
      expect(e).toBeInstanceOf(AppError);
      expect(e.code).toBe(code);
      expect(e.status).toBe(409);
      expect(e.message.length).toBeGreaterThan(0);
      expect(e.message).not.toContain('P0001');
      expect((e.details as { variantIds?: unknown }).variantIds).toEqual([V1, V2]);
    },
  );

  it('AC-25 P0001 IDEMPOTENCY_CONFLICT (no detail) → 409 IDEMPOTENCY_CONFLICT, no variant ids invented', () => {
    const e = fromPostgrest(pg('P0001', 'IDEMPOTENCY_CONFLICT'));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(e.status).toBe(409);
    const ids = (e.details as { variantIds?: unknown } | undefined)?.variantIds;
    expect(ids === undefined || (Array.isArray(ids) && ids.length === 0)).toBe(true);
  });

  it('NFR-S6 a malformed stock detail still maps to 409 and the raw detail never leaks', () => {
    const raw = 'not json {variant_ids';
    const e = fromPostgrest(pg('P0001', 'INSUFFICIENT_STOCK', raw));
    expect(e.code).toBe('INSUFFICIENT_STOCK');
    expect(e.status).toBe(409);
    leakFree(e, raw);
  });

  it('NFR-S6 variantIds keeps only uuid strings from the detail', () => {
    const e = fromPostgrest(pg('P0001', 'INSUFFICIENT_STOCK', JSON.stringify({ variant_ids: [V1, 'x@example.test', 7] })));
    expect((e.details as { variantIds?: unknown }).variantIds).toEqual([V1]);
  });
});

describe('fromPostgrest — 02 validation errors (400)', () => {
  it.each(['INVALID_LINES', 'INVALID_QUANTITY', 'INVALID_REASON', 'INVALID_REFERENCE', 'INVALID_IDEMPOTENCY_KEY'])(
    'AC-21 P0001 %s → 400 VALIDATION_FAILED',
    (code) => {
      const e = fromPostgrest(pg('P0001', code));
      expect(e.code).toBe('VALIDATION_FAILED');
      expect(e.status).toBe(400);
      expect(e.message).toBe(messages.api.errors.validation);
    },
  );

  it.each(['INVALID_QUERY', 'INVALID_SORT', 'INVALID_PAGE'])('AC-15 SQLSTATE 22023 %s → 400 VALIDATION_FAILED', (msg) => {
    const e = fromPostgrest(pg('22023', msg));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
    leakFree(e, msg);
  });

  it('AC-16 P0001 CATEGORY_DEPTH → 400 CATEGORY_DEPTH', () => {
    const e = fromPostgrest(pg('P0001', 'CATEGORY_DEPTH'));
    expect(e.code).toBe('CATEGORY_DEPTH');
    expect(e.status).toBe(400);
    expect(e.message.length).toBeGreaterThan(0);
  });

  it('AC-16 23514 on a catalogue check constraint → 400 VALIDATION_FAILED with no constraint name', () => {
    const e = fromPostgrest(
      pg('23514', 'new row for relation "product_variants" violates check constraint "product_variants_price_le_mrp"', 'Failing row contains (…).'),
    );
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
    leakFree(e, 'product_variants_price_le_mrp', 'Failing row');
  });

  it('AC-16 23505 on a catalogue unique constraint → 409 CONFLICT with no key value', () => {
    const e = fromPostgrest(
      pg('23505', 'duplicate key value violates unique constraint "products_slug_key"', 'Key (slug)=(brass-kuthu-vilakku) already exists.'),
    );
    expect(e.code).toBe('CONFLICT');
    expect(e.status).toBe(409);
    leakFree(e, 'products_slug_key', 'brass-kuthu-vilakku');
  });
});

describe('fromPostgrest — 02 not found and internal', () => {
  it('AC-15 P0001 CATEGORY_NOT_FOUND → 404 NOT_FOUND', () => {
    const e = fromPostgrest(pg('P0001', 'CATEGORY_NOT_FOUND'));
    expect(e.code).toBe('NOT_FOUND');
    expect(e.status).toBe(404);
    expect(e.message).toBe(messages.api.errors.notFound);
  });

  it.each(['STOCK_WRITE_VIA_FUNCTION', 'STOCK_LEDGER_APPEND_ONLY'])('AC-18 AC-19 P0001 %s (a server bug) → 500 INTERNAL', (msg) => {
    const e = fromPostgrest(pg('P0001', msg));
    expect(e.code).toBe('INTERNAL');
    expect(e.status).toBe(500);
    leakFree(e, msg);
  });

  it('AC-21 receive_stock FORBIDDEN (42501) → 403 FORBIDDEN', () => {
    const e = fromPostgrest(pg('42501', 'FORBIDDEN'));
    expect(e.code).toBe('FORBIDDEN');
    expect(e.status).toBe(403);
  });
});
