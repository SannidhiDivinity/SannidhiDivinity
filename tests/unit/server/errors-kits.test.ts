// 04a step 11 — kit error mapping (spec Part A §3 errors table, FR-7, AC-3, AC-4, AC-5, AC-7, AC-8, AC-10; Part C rows
// AC-5 "U errors: KIT_TIER_CHANGED → CONFLICT {updatedAt}", AC-7 "U errors: field fixedPrice + {pricePaise,
// mrpTotalPaise} ints only; discountValue; lines", FR-7 "every Part A §3 row, detail parsing defensive,
// CATALOGUE_CONSTRAINT prefixes → /api/v1 409"; gap G6; Part B §9, §10.5, §12 copy; plan step 11).
// Contract ('@/server/http/errors', reached by the admin services and by toActionError in
// '@/app/admin/_shared/action-result'; the §3 rows are checked BEFORE the shared fromPostgrest mapping):
//   P0001 KIT_NOT_FOUND                    → NOT_FOUND 404
//   P0001 KIT_TIER_CHANGED, DETAIL '{"updated_at":"<timestamptz>"}' → CONFLICT 409, details { updatedAt } (the string
//         kept verbatim only when it passes ExpectedUpdatedAt; anything else is dropped), copy adminKits.errors.tierChanged
//   P0001 PRICES_CHANGED (03b row, unchanged) → CONFLICT 409 { variantIds }
//   P0001 KIT_PRICE_ABOVE_MRP, DETAIL '{"price_paise":P,"mrp_total_paise":M}' → AppError('KIT_PRICE_ABOVE_MRP', 409,
//         copy, { fieldErrors: { fixedPrice: [copy] }, pricePaise: P, mrpTotalPaise: M }) where
//         copy = adminKits.errors.priceAboveMrpTotal(formatPaise(M)) (Part B §10.5, names the amount, A11Y-13), or
//         adminKits.errors.priceAboveMrpTotal(null) when M is not a safe integer. Figures only via Number.isSafeInteger.
//   P0001 KIT_PRICE_TOO_LOW → VALIDATION_FAILED 400, message adminKits.errors.priceTooLow, and the field by the
//         caller's discount type (KitErrorContext, T11-5):
//           { discountType: 'amount' }  → fieldErrors.discountValue = [adminKits.errors.discountNotBelowItems(null)]
//           { discountType: 'percent' } → fieldErrors.discountValue = [adminKits.errors.priceTooLow]
//           { discountType: 'none' } or no context (toActionError) → fieldErrors.pricingMode = [priceTooLow] (G6)
//   P0001 KIT_TIER_NEEDS_ITEM → AppError('KIT_TIER_NEEDS_ITEM', 409), fieldErrors.lines = [adminKits.errors.tierNeedsItem]
//   P0001 KIT_NEEDS_ACTIVE_DEFAULT_TIER, KIT_DEFAULT_TIER → AppError('KIT_NEEDS_ACTIVE_TIER', 409,
//         adminKits.errors.needsActiveTier), no field
//   P0001 KIT_LINES_INVALID → VALIDATION_FAILED 400, fieldErrors.lines = [adminKits.errors.linesInvalid]
//   P0001 KIT_PRICING_INVALID → VALIDATION_FAILED 400, fieldErrors.pricingMode = [adminKits.errors.pricingInvalid]
//   P0001 KIT_INPUT_INVALID → VALIDATION_FAILED 400, message adminKits.errors.inputInvalid, no field
//   P0001 VARIANT_UNAVAILABLE, IDEMPOTENCY_CONFLICT → as 02 (409, { variantIds })
//   P0001 NEW_ROW_INACTIVE, IMAGE_PATH_MISMATCH → as 03a (VALIDATION_FAILED 400)
//   23505 pooja_types_slug_key / poojas_slug_key / kits_slug_key / kit_tiers_kit_slug_key → SLUG_TAKEN 409,
//         fieldErrors.slug = [adminKits.errors.slugTakenType | slugTakenPooja | slugTakenKit | slugTakenTier]
//   23503 kits_default_tier_fk, kits_popular_tier_fk → VALIDATION_FAILED 400, fieldErrors.defaultTierId =
//         [adminKits.errors.defaultTierInvalid]
//   23514 any constraint named store_settings_* / pooja_types_* / poojas_* / kits_* / kit_tiers_* /
//         kit_tier_components_* → VALIDATION_FAILED 400 (backstop; Zod checks first)
//   22023 INVALID_PAGE / INVALID_QUERY → VALIDATION_FAILED, fieldErrors.q (03a row, unchanged)
//   42501 → FORBIDDEN 403
//   type AdminCatalogueErrorCode gains 'KIT_PRICE_ABOVE_MRP' | 'KIT_TIER_NEEDS_ITEM' | 'KIT_NEEDS_ACTIVE_TIER'.
// The 02 /api/v1 mapping (fromPostgrest): CATALOGUE_CONSTRAINT gains the six kit table prefixes, so a kit 23505 is
// CONFLICT 409 and a kit 23514 is VALIDATION_FAILED 400 there; P0001 KIT_NOT_FOUND → NOT_FOUND 404 ("apart from the kit
// 404s"); every other kit P0001 name stays admin-only (INTERNAL on /api/v1, never raw text).
// Copy ('@/lib/i18n/messages/en' → messages.adminKits.errors), strings unless marked (fn):
//   notFound, tierChanged, priceTooLow, tierNeedsItem, needsActiveTier, linesInvalid, pricingInvalid, inputInvalid,
//   slugTakenType, slugTakenPooja, slugTakenKit, slugTakenTier, defaultTierInvalid,
//   priceAboveMrpTotal (fn: (mrpTotal: string | null) => string), discountNotBelowItems (fn: (itemsTotal: string | null)
//   => string). Exact text where Part B quotes it (pinned below); the rest: non-empty, trimmed, no "!".
// Contracts the spec leaves open, fixed here (tester, 2026-12-23):
//   T11-5 KIT_PRICE_TOO_LOW carries no detail from SQL, so the field comes from the caller:
//         `fromAdminPostgrest(err, ctx?: KitErrorContext)` and `fromAdminCatalogueError(err, ctx?)` take an optional
//         `export type KitErrorContext = { discountType?: 'none' | 'percent' | 'amount' }`; saveTier (step 13) passes
//         the parsed pricing's discount type ('none' for fixed). Without a context the field is pricingMode.
//   T11-6 The SQL gives no items total with KIT_PRICE_TOO_LOW, so the "Discount (₹)" message is Part B's text without
//         the amount: discountNotBelowItems(null) = "The discount must be less than the items total."; with an
//         amount (UI use) it is Part B's exact text.
//   T11-7 Part B has no copy for a tier slug or a type slug taken; their text is free (non-empty, different from the
//         kit and pooja ones).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { toActionError } from '@/app/admin/_shared/action-result';
import { messages } from '@/lib/i18n/messages/en';
import * as errors from '@/server/http/errors';
import { AppError, fromPostgrest, type AdminCatalogueErrorCode } from '@/server/http/errors';

type Ctx = { discountType?: 'none' | 'percent' | 'amount' };
const fromAdmin = (err: unknown, ctx?: Ctx): InstanceType<typeof AppError> =>
  (errors.fromAdminPostgrest as unknown as (e: unknown, c?: Ctx) => InstanceType<typeof AppError>)(err, ctx);

const pg = (code: string, message: string, details: string | null = null) => ({ name: 'PostgrestError', code, message, details, hint: null });
const p0001 = (message: string, detail: unknown = null) =>
  pg('P0001', message, detail === null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail));
const unique = (_table: string, constraint: string) =>
  pg('23505', `duplicate key value violates unique constraint "${constraint}"`, `Key (slug)=(secret-slug-value) already exists.`);
const check = (table: string, constraint: string) =>
  pg('23514', `new row for relation "${table}" violates check constraint "${constraint}"`, 'Failing row contains (secret-row-text).');
const fk = (constraint: string) =>
  pg('23503', `insert or update on table "kits" violates foreign key constraint "${constraint}"`, 'Key (default_tier_id, id)=(secret-fk-key) is not present in table "kit_tiers".');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const kc = (): Record<string, any> => ((messages as unknown as Record<string, { errors?: Record<string, unknown> } | undefined>).adminKits?.errors ?? {}) as Record<string, any>;
const str = (key: string): string => {
  const v = kc()[key];
  expect(typeof v, `messages.adminKits.errors.${key}`).toBe('string');
  return v as string;
};
const fn = (key: string): ((s: string | null) => string) => {
  const v = kc()[key];
  expect(typeof v, `messages.adminKits.errors.${key} is a function`).toBe('function');
  return v as (s: string | null) => string;
};

const U1 = 'a4120000-0000-4000-8000-000000000001';
const U2 = 'a4120000-0000-4000-8000-000000000002';
const TS = '2026-12-23T10:15:30.123456+00:00';

const RAW = [
  'duplicate key',
  'violates',
  'constraint',
  'secret-',
  'Key (',
  'P0001',
  'KIT_',
  'kit_tiers',
  'mrp_total_paise',
  'price_paise',
  'updated_at',
  'SECRET',
];

function expectClean(e: ActionError) {
  const texts = [e.message, ...Object.values(e.fieldErrors ?? {}).flat()];
  for (const t of texts) {
    expect(typeof t).toBe('string');
    expect(t.trim().length).toBeGreaterThan(0);
    for (const raw of RAW) expect(t).not.toContain(raw);
  }
}

function field(e: ActionError, name: string): string[] {
  const list = e.fieldErrors?.[name];
  expect(Array.isArray(list), `fieldErrors.${name} in ${JSON.stringify(e)}`).toBe(true);
  expect(list?.length).toBeGreaterThan(0);
  return list ?? [];
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

// ============================================================================================ copy

describe('FR-10 adminKits.errors copy', () => {
  const STRINGS = [
    'notFound',
    'tierChanged',
    'priceTooLow',
    'tierNeedsItem',
    'needsActiveTier',
    'linesInvalid',
    'pricingInvalid',
    'inputInvalid',
    'slugTakenType',
    'slugTakenPooja',
    'slugTakenKit',
    'slugTakenTier',
    'defaultTierInvalid',
  ];

  it.each(STRINGS)('adminKits.errors.%s is a non-empty trimmed sentence without "!"', (key) => {
    const s = str(key);
    expect(s.trim()).toBe(s);
    expect(s.length).toBeGreaterThan(0);
    expect(s).not.toContain('!');
  });

  it('Part B §10.5 / A11Y-13: the MRP-total refusal names the amount', () => {
    expect(fn('priceAboveMrpTotal')('₹1,920')).toBe(
      "The kit price can't be more than the MRP total of its included items (₹1,920). Lower the price or change the items.",
    );
    expect(fn('priceAboveMrpTotal')(null)).toBe("The kit price can't be more than the MRP total of its included items. Lower the price or change the items.");
  });

  it('Part B §10.5: price under ₹1 and the ₹ discount (T11-6)', () => {
    expect(str('priceTooLow')).toBe('The price comes to less than ₹1. Add items or lower the discount.');
    expect(fn('discountNotBelowItems')('₹45')).toBe('The discount must be less than the items total (₹45).');
    expect(fn('discountNotBelowItems')(null)).toBe('The discount must be less than the items total.');
  });

  it('Part B §9, §10.5, §12: activation and slug copy', () => {
    expect(str('tierNeedsItem')).toBe('Add at least one included item and a price first.');
    expect(str('needsActiveTier')).toBe('Activate a tier with at least one included item first.');
    expect(str('slugTakenKit')).toBe('Another kit already uses this web address. Try adding the pooja name, like varalakshmi-kit-standard.');
    expect(str('slugTakenPooja')).toBe('Another pooja already uses this web address.');
  });

  it('T11-7 the four slug messages are different from each other', () => {
    const all = ['slugTakenType', 'slugTakenPooja', 'slugTakenKit', 'slugTakenTier'].map(str);
    expect(new Set(all).size).toBe(4);
  });
});

// ============================================================================================ P0001 rows

describe('FR-7 save_kit_tier / set_kit_tier_active / guard errors (P0001)', () => {
  it('KIT_NOT_FOUND → NOT_FOUND 404', () => {
    const err = fromAdmin(p0001('KIT_NOT_FOUND'));
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.status).toBe(404);
    const e = toActionError(p0001('KIT_NOT_FOUND'));
    expect(e.code).toBe('NOT_FOUND');
    expectClean(e);
  });

  it('AC-5 KIT_TIER_CHANGED → CONFLICT 409 with details.updatedAt (verbatim timestamptz)', () => {
    const err = fromAdmin(p0001('KIT_TIER_CHANGED', { updated_at: TS }));
    expect(err.code).toBe('CONFLICT');
    expect(err.status).toBe(409);
    expect(err.message).toBe(str('tierChanged'));
    expect(err.details).toEqual({ updatedAt: TS });
    const e = toActionError(p0001('KIT_TIER_CHANGED', { updated_at: TS }));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({ updatedAt: TS });
    expect(e.fieldErrors).toBeUndefined();
    expectClean(e);
  });

  it('AC-5 KIT_TIER_CHANGED keeps other valid timestamptz shapes (no fraction, offset +05:30)', () => {
    for (const t of ['2026-12-23T10:15:30+00:00', '2026-12-23T15:45:30.5+05:30']) {
      expect(toActionError(p0001('KIT_TIER_CHANGED', { updated_at: t })).details).toEqual({ updatedAt: t });
    }
  });

  it.each([
    ['a number', { updated_at: 1735000000 }],
    ['text', { updated_at: 'SECRET yesterday' }],
    ['7 fractional digits', { updated_at: '2026-12-23T10:15:30.1234567+00:00' }],
    ['no offset', { updated_at: '2026-12-23T10:15:30' }],
    ['an object', { updated_at: { v: TS } }],
    ['missing', {}],
    ['malformed JSON', '{"updated_at":'],
    ['an array', '[]'],
  ])('FR-7 KIT_TIER_CHANGED with %s: CONFLICT, no updatedAt, no throw, nothing leaked', (_label, detail) => {
    expect(() => toActionError(p0001('KIT_TIER_CHANGED', detail))).not.toThrow();
    const e = toActionError(p0001('KIT_TIER_CHANGED', detail));
    expect(e.code).toBe('CONFLICT');
    expect(((e.details ?? {}) as Record<string, unknown>).updatedAt).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('AC-8 PRICES_CHANGED from save_kit_tier keeps the 03b mapping: CONFLICT { variantIds }', () => {
    const e = toActionError(p0001('PRICES_CHANGED', { variant_ids: [U1, 'SECRET', U2] }));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({ variantIds: [U1, U2] });
  });

  it('AC-7 KIT_PRICE_ABOVE_MRP → 409, field fixedPrice naming the MRP total, { pricePaise, mrpTotalPaise }', () => {
    const msg = fn('priceAboveMrpTotal')('₹1,920');
    const err = fromAdmin(p0001('KIT_PRICE_ABOVE_MRP', { price_paise: 199900, mrp_total_paise: 192000 }));
    expect(err.code).toBe('KIT_PRICE_ABOVE_MRP');
    expect(err.status).toBe(409);
    expect(err.message).toBe(msg);
    const e = toActionError(p0001('KIT_PRICE_ABOVE_MRP', { price_paise: 199900, mrp_total_paise: 192000 }));
    expect(e.code).toBe('KIT_PRICE_ABOVE_MRP');
    expect(field(e, 'fixedPrice')).toEqual([msg]);
    expect(e.details).toEqual({ pricePaise: 199900, mrpTotalPaise: 192000 });
    expectClean(e);
  });

  it('AC-7 KIT_PRICE_ABOVE_MRP formats paise as en-IN rupees (₹1,00,000 and ₹49.50)', () => {
    expect(field(toActionError(p0001('KIT_PRICE_ABOVE_MRP', { price_paise: 10000100, mrp_total_paise: 10000000 })), 'fixedPrice')).toEqual([
      fn('priceAboveMrpTotal')('₹1,00,000'),
    ]);
    expect(field(toActionError(p0001('KIT_PRICE_ABOVE_MRP', { price_paise: 5000, mrp_total_paise: 4950 })), 'fixedPrice')).toEqual([
      fn('priceAboveMrpTotal')('₹49.50'),
    ]);
  });

  it.each([
    ['strings', { price_paise: '199900', mrp_total_paise: '192000' }],
    ['floats', { price_paise: 1999.5, mrp_total_paise: 1920.5 }],
    ['unsafe integers', { price_paise: 2 ** 60, mrp_total_paise: 1e300 }],
    ['objects', { price_paise: { v: 1 }, mrp_total_paise: [1] }],
    ['malformed JSON', 'SECRET{'],
    ['nothing', null],
  ])('FR-7 KIT_PRICE_ABOVE_MRP with %s: code and field stay, figures dropped, message without an amount', (_label, detail) => {
    const e = toActionError(p0001('KIT_PRICE_ABOVE_MRP', detail));
    expect(e.code).toBe('KIT_PRICE_ABOVE_MRP');
    expect(field(e, 'fixedPrice')).toEqual([fn('priceAboveMrpTotal')(null)]);
    const d = (e.details ?? {}) as Record<string, unknown>;
    expect(d.pricePaise).toBeUndefined();
    expect(d.mrpTotalPaise).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('FR-7 KIT_PRICE_ABOVE_MRP: one bad figure does not drop the good one', () => {
    const e = toActionError(p0001('KIT_PRICE_ABOVE_MRP', { price_paise: 'x', mrp_total_paise: 192000 }));
    expect(e.details).toEqual({ mrpTotalPaise: 192000 });
    expect(field(e, 'fixedPrice')).toEqual([fn('priceAboveMrpTotal')('₹1,920')]);
  });

  it('AC-7 / G6 KIT_PRICE_TOO_LOW with no context (toActionError) → VALIDATION_FAILED on pricingMode', () => {
    const e = toActionError(p0001('KIT_PRICE_TOO_LOW'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.message).toBe(str('priceTooLow'));
    expect(field(e, 'pricingMode')).toEqual([str('priceTooLow')]);
    expect(e.fieldErrors?.discountValue).toBeUndefined();
    expectClean(e);
  });

  it('T11-5 KIT_PRICE_TOO_LOW field by the discount type the caller passes', () => {
    const none = fromAdmin(p0001('KIT_PRICE_TOO_LOW'), { discountType: 'none' });
    expect(none.status).toBe(400);
    expect(none.code).toBe('VALIDATION_FAILED');
    expect(none.message).toBe(str('priceTooLow'));
    expect(none.details).toEqual({ fieldErrors: { pricingMode: [str('priceTooLow')] } });

    const percent = fromAdmin(p0001('KIT_PRICE_TOO_LOW'), { discountType: 'percent' });
    expect(percent.code).toBe('VALIDATION_FAILED');
    expect(percent.details).toEqual({ fieldErrors: { discountValue: [str('priceTooLow')] } });

    const amount = fromAdmin(p0001('KIT_PRICE_TOO_LOW'), { discountType: 'amount' });
    expect(amount.code).toBe('VALIDATION_FAILED');
    expect(amount.message).toBe(str('priceTooLow'));
    expect(amount.details).toEqual({ fieldErrors: { discountValue: [fn('discountNotBelowItems')(null)] } });

    expect(fromAdmin(p0001('KIT_PRICE_TOO_LOW'), {}).details).toEqual({ fieldErrors: { pricingMode: [str('priceTooLow')] } });
  });

  it('T11-5 the context changes nothing for other errors', () => {
    const a = fromAdmin(p0001('KIT_LINES_INVALID'), { discountType: 'amount' });
    const b = fromAdmin(p0001('KIT_LINES_INVALID'));
    expect({ code: a.code, status: a.status, message: a.message, details: a.details }).toEqual({
      code: b.code,
      status: b.status,
      message: b.message,
      details: b.details,
    });
  });

  it('AC-7 KIT_TIER_NEEDS_ITEM → 409 with field lines', () => {
    const err = fromAdmin(p0001('KIT_TIER_NEEDS_ITEM'));
    expect(err.code).toBe('KIT_TIER_NEEDS_ITEM');
    expect(err.status).toBe(409);
    const e = toActionError(p0001('KIT_TIER_NEEDS_ITEM'));
    expect(e.code).toBe('KIT_TIER_NEEDS_ITEM');
    expect(e.message).toBe(str('tierNeedsItem'));
    expect(field(e, 'lines')).toEqual([str('tierNeedsItem')]);
    expectClean(e);
  });

  it.each(['KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'KIT_DEFAULT_TIER'])('AC-10 %s → KIT_NEEDS_ACTIVE_TIER 409, no field', (name) => {
    const err = fromAdmin(p0001(name));
    expect(err.code).toBe('KIT_NEEDS_ACTIVE_TIER');
    expect(err.status).toBe(409);
    expect(err.message).toBe(str('needsActiveTier'));
    const e = toActionError(p0001(name));
    expect(e.code).toBe('KIT_NEEDS_ACTIVE_TIER');
    expect(e.fieldErrors).toBeUndefined();
    expectClean(e);
  });

  it('AC-4 KIT_LINES_INVALID → VALIDATION_FAILED 400 on lines', () => {
    const err = fromAdmin(p0001('KIT_LINES_INVALID'));
    expect(err.status).toBe(400);
    const e = toActionError(p0001('KIT_LINES_INVALID'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(field(e, 'lines')).toEqual([str('linesInvalid')]);
    expectClean(e);
  });

  it('AC-6 KIT_PRICING_INVALID → VALIDATION_FAILED 400 on pricingMode', () => {
    const err = fromAdmin(p0001('KIT_PRICING_INVALID'));
    expect(err.status).toBe(400);
    const e = toActionError(p0001('KIT_PRICING_INVALID'));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(field(e, 'pricingMode')).toEqual([str('pricingInvalid')]);
    expectClean(e);
  });

  it('KIT_INPUT_INVALID → VALIDATION_FAILED 400, no field', () => {
    const err = fromAdmin(p0001('KIT_INPUT_INVALID'));
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.status).toBe(400);
    const e = toActionError(p0001('KIT_INPUT_INVALID'));
    expect(e.message).toBe(str('inputInvalid'));
    expect(e.fieldErrors).toBeUndefined();
    expectClean(e);
  });

  it('AC-4 VARIANT_UNAVAILABLE and AC-5 IDEMPOTENCY_CONFLICT keep the 02 mapping (409, variantIds)', () => {
    const vu = fromAdmin(p0001('VARIANT_UNAVAILABLE', { variant_ids: [U1, 'SECRET'] }));
    expect(vu.code).toBe('VARIANT_UNAVAILABLE');
    expect(vu.status).toBe(409);
    expect(vu.details).toEqual({ variantIds: [U1] });
    const ic = fromAdmin(p0001('IDEMPOTENCY_CONFLICT'));
    expect(ic.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(ic.status).toBe(409);
  });

  it('AC-1–AC-3 NEW_ROW_INACTIVE and IMAGE_PATH_MISMATCH keep the 03a mapping (VALIDATION_FAILED 400)', () => {
    for (const name of ['NEW_ROW_INACTIVE', 'IMAGE_PATH_MISMATCH']) {
      const err = fromAdmin(p0001(name));
      expect(err.code, name).toBe('VALIDATION_FAILED');
      expect(err.status, name).toBe(400);
    }
    expect(toActionError(p0001('NEW_ROW_INACTIVE')).message).toBe(messages.adminCatalogue.errors.newRowInactive);
    expect(toActionError(p0001('IMAGE_PATH_MISMATCH')).message).toBe(messages.adminCatalogue.errors.imagePathMismatch);
  });

  it('AC-29 42501 from a kit function → FORBIDDEN 403', () => {
    const err = fromAdmin(pg('42501', 'FORBIDDEN'));
    expect(err.code).toBe('FORBIDDEN');
    expect(err.status).toBe(403);
  });
});

// ============================================================================================ constraints

describe('FR-7 constraint rows (23505 / 23503 / 23514)', () => {
  it.each([
    ['pooja_types', 'pooja_types_slug_key', 'slugTakenType'],
    ['poojas', 'poojas_slug_key', 'slugTakenPooja'],
    ['kits', 'kits_slug_key', 'slugTakenKit'],
    ['kit_tiers', 'kit_tiers_kit_slug_key', 'slugTakenTier'],
  ])('AC-1–AC-4 23505 %s.%s → SLUG_TAKEN 409 on slug', (table, constraint, key) => {
    const err = fromAdmin(unique(table, constraint));
    expect(err.code).toBe('SLUG_TAKEN');
    expect(err.status).toBe(409);
    const e = toActionError(unique(table, constraint));
    expect(e.code).toBe('SLUG_TAKEN');
    expect(field(e, 'slug')).toEqual([str(key)]);
    expectClean(e);
  });

  it.each(['kits_default_tier_fk', 'kits_popular_tier_fk'])('AC-3 23503 %s → VALIDATION_FAILED 400 on defaultTierId', (constraint) => {
    const err = fromAdmin(fk(constraint));
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.status).toBe(400);
    const e = toActionError(fk(constraint));
    expect(field(e, 'defaultTierId')).toEqual([str('defaultTierInvalid')]);
    expectClean(e);
  });

  it('a 23503 on another constraint keeps the shared behaviour (INTERNAL, no raw text)', () => {
    const e = toActionError(pg('23503', 'insert or update on table "poojas" violates foreign key constraint "poojas_pooja_type_id_fkey"', 'Key SECRET'));
    expect(e.code).toBe('INTERNAL');
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it.each([
    ['store_settings', 'store_settings_kit_discount_warn_bp_check'],
    ['pooja_types', 'pooja_types_name_check'],
    ['poojas', 'poojas_description_check'],
    ['kits', 'kits_name_check'],
    ['kit_tiers', 'kit_tiers_pricing_shape'],
    ['kit_tier_components', 'kit_tier_components_quantity_check'],
  ])('backstop 23514 %s.%s → VALIDATION_FAILED 400', (table, constraint) => {
    const err = fromAdmin(check(table, constraint));
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.status).toBe(400);
    expectClean(toActionError(check(table, constraint)));
  });

  it('22023 INVALID_PAGE / INVALID_QUERY from an admin kit read → VALIDATION_FAILED on q (03a row)', () => {
    for (const m of ['INVALID_PAGE', 'INVALID_QUERY']) {
      const e = toActionError(pg('22023', m));
      expect(e.code).toBe('VALIDATION_FAILED');
      field(e, 'q');
    }
  });

  it('03a rows are unchanged (categories / products slugs)', () => {
    expect(field(toActionError(unique('categories', 'categories_slug_key')), 'slug')).toEqual([messages.adminCatalogue.errors.slugTakenCategory]);
    expect(field(toActionError(unique('products', 'products_slug_key')), 'slug')).toEqual([messages.adminCatalogue.errors.slugTakenProduct]);
  });
});

// ============================================================================================ /api/v1

describe('FR-7 the 02 /api/v1 mapping (fromPostgrest)', () => {
  it.each([
    ['pooja_types', 'pooja_types_slug_key'],
    ['poojas', 'poojas_slug_key'],
    ['kits', 'kits_slug_key'],
    ['kit_tiers', 'kit_tiers_kit_slug_key'],
    ['kit_tier_components', 'kit_tier_components_line_key'],
    ['store_settings', 'store_settings_singleton_key'],
  ])('CATALOGUE_CONSTRAINT: 23505 %s.%s → CONFLICT 409 (not INTERNAL)', (table, constraint) => {
    const e = fromPostgrest(unique(table, constraint));
    expect(e.code).toBe('CONFLICT');
    expect(e.status).toBe(409);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('secret');
  });

  it.each([
    ['kit_tiers', 'kit_tiers_pricing_shape'],
    ['kit_tier_components', 'kit_tier_components_quantity_check'],
    ['store_settings', 'store_settings_kit_discount_warn_bp_check'],
    ['poojas', 'poojas_name_check'],
  ])('CATALOGUE_CONSTRAINT: 23514 %s.%s → VALIDATION_FAILED 400', (table, constraint) => {
    const e = fromPostgrest(check(table, constraint));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
  });

  it('a constraint of an unknown table still → INTERNAL (prefixes are exact: "kitchen_" is not a kit table)', () => {
    expect(fromPostgrest(unique('kitchen', 'kitchen_slug_key')).code).toBe('INTERNAL');
    expect(fromPostgrest(unique('orders', 'orders_slug_key')).code).toBe('INTERNAL');
  });

  it('the kit 404: P0001 KIT_NOT_FOUND → NOT_FOUND 404', () => {
    const e = fromPostgrest(p0001('KIT_NOT_FOUND'));
    expect(e.code).toBe('NOT_FOUND');
    expect(e.status).toBe(404);
  });

  it('every other kit P0001 name is admin-only: INTERNAL on /api/v1, never the raw name', () => {
    for (const m of ['KIT_TIER_CHANGED', 'KIT_PRICE_ABOVE_MRP', 'KIT_PRICE_TOO_LOW', 'KIT_TIER_NEEDS_ITEM', 'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'KIT_DEFAULT_TIER', 'KIT_LINES_INVALID', 'KIT_PRICING_INVALID', 'KIT_INPUT_INVALID']) {
      const e = fromPostgrest(p0001(m, { price_paise: 1, mrp_total_paise: 1 }));
      expect(e.code, m).toBe('INTERNAL');
      expect(e.message).toBe(messages.api.errors.internal);
    }
  });

  it('02 rows unchanged: 22023 → VALIDATION_FAILED; catalogue 23505 → CONFLICT', () => {
    expect(fromPostgrest(pg('22023', 'INVALID_PAGE')).code).toBe('VALIDATION_FAILED');
    expect(fromPostgrest(unique('products', 'products_slug_key')).code).toBe('CONFLICT');
  });
});

// ============================================================================================ types

describe('§6 AdminCatalogueErrorCode gains the three kit codes (compile-time; npm run typecheck)', () => {
  it('the union accepts the kit codes', () => {
    const codes = ['KIT_PRICE_ABOVE_MRP', 'KIT_TIER_NEEDS_ITEM', 'KIT_NEEDS_ACTIVE_TIER'] as const satisfies readonly AdminCatalogueErrorCode[];
    expect(codes).toHaveLength(3);
  });
});
