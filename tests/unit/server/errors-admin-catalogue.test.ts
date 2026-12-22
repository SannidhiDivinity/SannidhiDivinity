// 03a step 8 — admin action error mapping (spec Part A FR-11, §3 errors table, §5.2 ActionResult, C5, C18;
// Part C rows AC-2/6/8/10/11/35/38, FR-11).
// Contract ('@/app/admin/_shared/action-result'):
//   export type ActionError = { code: string; message: string; fieldErrors?: Record<string, string[]>; details?: unknown };
//   export type ConflictDetails<T> = { current: T; updatedAt: string; updatedBy: { email: string } | null };
//   export type ActionResult<T> = { ok: true; data: T; replayed?: boolean; message?: string } | { ok?: never; error: ActionError };
//   export function toActionError(e: unknown): ActionError
//     Order: (1) AppError → its code/message; `details.fieldErrors` (01 convention) is lifted to `fieldErrors`;
//            other details (CONFLICT's current/updatedAt/updatedBy) are kept in `details`.
//            (2) Postgres-like error (code + message + details/hint): constraint names and P0001 messages of the
//            §3 table FIRST, then (3) the shared `fromPostgrest` mapping of src/server/http/errors.ts.
//            (4) anything else → INTERNAL with details.requestId; only the SQLSTATE (or a fixed label) is logged.
//   §3 table (code, field):
//     23505 categories_slug_key / products_slug_key → SLUG_TAKEN, fieldErrors.slug
//     23505 product_variants_sku_key               → SKU_TAKEN, fieldErrors.sku
//     23514 product_variants_price_le_mrp          → VALIDATION_FAILED, fieldErrors.mrp
//     23514 product_variants_price_paise_check     → VALIDATION_FAILED, fieldErrors.price
//     P0001 NEW_ROW_INACTIVE                       → VALIDATION_FAILED (no field)
//     P0001 PRODUCT_NEEDS_ACTIVE_VARIANT           → PRODUCT_NEEDS_ACTIVE_VARIANT
//     P0001 SKU_LOCKED                             → SKU_LOCKED, fieldErrors.sku
//     P0001 IMAGE_LIMIT                            → IMAGE_LIMIT, fieldErrors.file
//     P0001 IMAGE_PATH_MISMATCH                    → VALIDATION_FAILED
//     P0001 INVALID_IMAGE_ORDER                    → VALIDATION_FAILED
//     P0001 STALE_WRITE (reorder_product_images)   → CONFLICT
//     42501 (reorder FORBIDDEN, RLS, Storage)      → FORBIDDEN
//     22023 INVALID_QUERY (admin_search_like, C18) → VALIDATION_FAILED, fieldErrors.q
//     P0001 CATEGORY_DEPTH                         → CATEGORY_DEPTH, fieldErrors.parentId
//     P0001 IDEMPOTENCY_CONFLICT / VARIANT_UNAVAILABLE (receive_stock, as 02) → same code
//     P0001 INVALID_QUANTITY / INVALID_REASON / INVALID_REFERENCE (AC-23) → VALIDATION_FAILED with
//       fieldErrors.quantity / note / reference
//   Every message and fieldErrors entry is a non-empty string from en.ts; raw DB text (constraint names,
//   "duplicate key", key values, SQL messages) never appears in the ActionError.
// The 02 `/api/v1` mapping is unchanged: fromPostgrest still maps any catalogue 23505 to CONFLICT (C5).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionError, ActionResult, ConflictDetails } from '@/app/admin/_shared/action-result';
import { toActionError } from '@/app/admin/_shared/action-result';
import { AppError, fromPostgrest } from '@/server/http/errors';

const pg = (code: string, message: string, details: string | null = null) => ({
  name: 'PostgrestError',
  code,
  message,
  details,
  hint: null,
});
const unique = (constraint: string, key: string) =>
  pg('23505', `duplicate key value violates unique constraint "${constraint}"`, `Key ${key} already exists.`);
const check = (table: string, constraint: string) =>
  pg('23514', `new row for relation "${table}" violates check constraint "${constraint}"`, 'Failing row contains (secret-row-text).');

const RAW = [
  'duplicate key',
  'violates',
  '_key',
  '_check',
  'price_le_mrp',
  'Key (',
  'brass-diya-secret',
  'BRS-SECRET-1',
  'secret-row-text',
  'permission denied',
  'row-level security',
];

function expectClean(e: ActionError) {
  const texts = [e.message, ...Object.values(e.fieldErrors ?? {}).flat()];
  for (const t of texts) {
    expect(typeof t).toBe('string');
    expect(t.length).toBeGreaterThan(0);
    for (const raw of RAW) expect(t).not.toContain(raw);
  }
}

function expectField(e: ActionError, field: string) {
  expect(e.fieldErrors, `fieldErrors.${field}`).toBeDefined();
  const list = e.fieldErrors?.[field];
  expect(Array.isArray(list)).toBe(true);
  expect(list?.length).toBeGreaterThan(0);
}

let consoleError: { mock: { calls: unknown[][] } };
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('toActionError — Part A §3 constraint names (checked before the shared mapping)', () => {
  it('AC-2 23505 categories_slug_key → SLUG_TAKEN on field slug', () => {
    const e = toActionError(unique('categories_slug_key', '(slug)=(brass-diya-secret)'));
    expect(e.code).toBe('SLUG_TAKEN');
    expectField(e, 'slug');
    expectClean(e);
  });

  it('AC-6 23505 products_slug_key → SLUG_TAKEN on field slug', () => {
    const e = toActionError(unique('products_slug_key', '(slug)=(brass-diya-secret)'));
    expect(e.code).toBe('SLUG_TAKEN');
    expectField(e, 'slug');
    expectClean(e);
  });

  it('AC-10 23505 product_variants_sku_key → SKU_TAKEN on field sku', () => {
    const e = toActionError(unique('product_variants_sku_key', '(sku)=(BRS-SECRET-1)'));
    expect(e.code).toBe('SKU_TAKEN');
    expectField(e, 'sku');
    expectClean(e);
  });

  it('AC-11 23514 product_variants_price_le_mrp (Zod skipped) → VALIDATION_FAILED on field mrp', () => {
    const e = toActionError(check('product_variants', 'product_variants_price_le_mrp'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expectField(e, 'mrp');
    expectClean(e);
  });

  it('AC-11 23514 product_variants_price_paise_check (Zod skipped) → VALIDATION_FAILED on field price', () => {
    const e = toActionError(check('product_variants', 'product_variants_price_paise_check'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expectField(e, 'price');
    expectClean(e);
  });

  it('C5 the slug and SKU mapping does not leak into other 23505s: an unknown unique constraint is not SLUG_TAKEN/SKU_TAKEN', () => {
    const e = toActionError(unique('staff_roles_user_id_role_key', '(user_id, role)=(x, y)'));
    expect(['SLUG_TAKEN', 'SKU_TAKEN']).not.toContain(e.code);
    expectClean(e);
  });
});

describe('toActionError — Part A §3 P0001 messages', () => {
  const rows: [string, string, string | null][] = [
    ['NEW_ROW_INACTIVE', 'VALIDATION_FAILED', null],
    ['PRODUCT_NEEDS_ACTIVE_VARIANT', 'PRODUCT_NEEDS_ACTIVE_VARIANT', null],
    ['SKU_LOCKED', 'SKU_LOCKED', 'sku'],
    ['IMAGE_LIMIT', 'IMAGE_LIMIT', 'file'],
    ['IMAGE_PATH_MISMATCH', 'VALIDATION_FAILED', null],
    ['INVALID_IMAGE_ORDER', 'VALIDATION_FAILED', null],
    ['STALE_WRITE', 'CONFLICT', null],
    ['CATEGORY_DEPTH', 'CATEGORY_DEPTH', 'parentId'],
    ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_CONFLICT', null],
    ['VARIANT_UNAVAILABLE', 'VARIANT_UNAVAILABLE', null],
    ['INVALID_QUANTITY', 'VALIDATION_FAILED', 'quantity'],
    ['INVALID_REASON', 'VALIDATION_FAILED', 'note'],
    ['INVALID_REFERENCE', 'VALIDATION_FAILED', 'reference'],
  ];
  for (const [dbMessage, code, field] of rows) {
    it(`FR-11 P0001 ${dbMessage} → ${code}${field ? ` on field ${field}` : ''}`, () => {
      const e = toActionError(pg('P0001', dbMessage));
      expect(e.code).toBe(code);
      if (field) expectField(e, field);
      expectClean(e);
      expect(e.message).not.toContain(dbMessage);
    });
  }

  it('AC-35 SKU_LOCKED and AC-8 PRODUCT_NEEDS_ACTIVE_VARIANT are never reported as INTERNAL (they are expected outcomes)', () => {
    expect(toActionError(pg('P0001', 'SKU_LOCKED')).code).not.toBe('INTERNAL');
    expect(toActionError(pg('P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT')).code).not.toBe('INTERNAL');
    expect(consoleError.mock.calls).toHaveLength(0);
  });
});

describe('toActionError — permission, query and shared fallback', () => {
  it('AC-38 42501 raised by reorder_product_images (FORBIDDEN) → FORBIDDEN', () => {
    const e = toActionError(pg('42501', 'FORBIDDEN'));
    expect(e.code).toBe('FORBIDDEN');
    expectClean(e);
  });

  it('AC-25 42501 from RLS → FORBIDDEN with no table name', () => {
    const e = toActionError(pg('42501', 'new row violates row-level security policy for table "products"'));
    expect(e.code).toBe('FORBIDDEN');
    expect(e.message).not.toContain('products');
    expectClean(e);
  });

  it('C18 22023 INVALID_QUERY (admin_products / admin_stock_variants) → VALIDATION_FAILED on field q', () => {
    const e = toActionError(pg('22023', 'INVALID_QUERY'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expectField(e, 'q');
    expectClean(e);
  });

  it('NFR-S6 an unknown SQLSTATE → INTERNAL with a request id; only the SQLSTATE is logged', () => {
    const e = toActionError(pg('23503', 'insert or update violates foreign key "x" for e2e-secret@sannidhi.test', 'Key (id)=(secret) is not present.'));
    expect(e.code).toBe('INTERNAL');
    const requestId = (e.details as { requestId?: unknown } | undefined)?.requestId;
    expect(typeof requestId).toBe('string');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(e.message).not.toContain('secret');
    const logged = consoleError.mock.calls.map((c) => c.map(String).join(' ')).join('\n');
    expect(logged).toContain(String(requestId));
    expect(logged).toContain('23503');
    expect(logged).not.toContain('secret');
    expect(logged).not.toContain('foreign key');
  });

  it('NFR-S6 an unexpected P0001 message → INTERNAL (never echoed)', () => {
    const e = toActionError(pg('P0001', 'SOMETHING_NEW secret'));
    expect(e.code).toBe('INTERNAL');
    expect(e.message).not.toContain('SOMETHING_NEW');
  });

  it('NFR-S6 a plain Error → INTERNAL with a request id; its message and stack never leak', () => {
    const e = toActionError(new Error('boom e2e-secret@sannidhi.test'));
    expect(e.code).toBe('INTERNAL');
    expect(e.message).not.toContain('boom');
    expect(JSON.stringify(e)).not.toContain('secret');
    const logged = consoleError.mock.calls.map((c) => c.map(String).join(' ')).join('\n');
    expect(logged).not.toContain('secret');
  });

  it('NFR-S6 a non-Error throw (string, undefined) → INTERNAL', () => {
    expect(toActionError('e2e-secret').code).toBe('INTERNAL');
    expect(toActionError(undefined).code).toBe('INTERNAL');
  });

  it('NFR-S6 each INTERNAL gets its own request id', () => {
    const a = toActionError(new Error('x'));
    const b = toActionError(new Error('x'));
    expect((a.details as { requestId: string }).requestId).not.toBe((b.details as { requestId: string }).requestId);
  });
});

describe('toActionError — AppError pass-through (services throw AppError)', () => {
  it('FR-3 AppError FORBIDDEN / UNAUTHENTICATED keep code and message', () => {
    expect(toActionError(new AppError('FORBIDDEN', 403, 'No access.'))).toMatchObject({ code: 'FORBIDDEN', message: 'No access.' });
    expect(toActionError(new AppError('UNAUTHENTICATED', 401, 'Sign in.'))).toMatchObject({ code: 'UNAUTHENTICATED', message: 'Sign in.' });
  });

  it('AC-34 AppError CONFLICT keeps details.current / updatedAt / updatedBy verbatim', () => {
    const details: ConflictDetails<{ price: string }> = {
      current: { price: '1899' },
      updatedAt: '2026-12-22T10:00:00.123456+00:00',
      updatedBy: { email: 'e2e-store-admin@sannidhi.test' },
    };
    const e = toActionError(new AppError('CONFLICT', 409, 'Changed by someone else.', details));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual(details);
  });

  it('FR-4 AppError IDEMPOTENCY_CONFLICT keeps its code', () => {
    expect(toActionError(new AppError('IDEMPOTENCY_CONFLICT', 409, 'Already used.')).code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('01 convention: AppError details.fieldErrors is lifted to ActionError.fieldErrors', () => {
    const e = toActionError(new AppError('VALIDATION_FAILED', 400, 'Check the fields.', { fieldErrors: { file: ['Choose a JPEG.'] } }));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.fieldErrors).toEqual({ file: ['Choose a JPEG.'] });
  });

  it('FR-3 an AppError is not logged as INTERNAL', () => {
    toActionError(new AppError('FORBIDDEN', 403, 'No access.'));
    expect(consoleError.mock.calls).toHaveLength(0);
  });
});

describe('02 /api/v1 mapping unchanged (C5)', () => {
  it('AC-28 fromPostgrest still maps catalogue 23505 (slug, sku) to CONFLICT 409', () => {
    for (const c of ['categories_slug_key', 'products_slug_key', 'product_variants_sku_key']) {
      const e = fromPostgrest(unique(c, '(x)=(y)'));
      expect(e.code).toBe('CONFLICT');
      expect(e.status).toBe(409);
    }
  });

  it('AC-28 fromPostgrest still maps catalogue 23514 to VALIDATION_FAILED 400 and 22023 to VALIDATION_FAILED', () => {
    expect(fromPostgrest(check('product_variants', 'product_variants_price_le_mrp')).code).toBe('VALIDATION_FAILED');
    expect(fromPostgrest(pg('22023', 'INVALID_QUERY')).code).toBe('VALIDATION_FAILED');
  });
});

describe('ActionResult type (§5.2)', () => {
  it('§5.2 success and error shapes are assignable', () => {
    const ok: ActionResult<{ id: string }> = { ok: true, data: { id: 'x' }, replayed: true, message: 'Saved.' };
    const bad: ActionResult<{ id: string }> = { error: { code: 'CONFLICT', message: 'm', details: { current: {} } } };
    expect('ok' in ok && ok.ok).toBe(true);
    expect('error' in bad && bad.error.code).toBe('CONFLICT');
  });
});
