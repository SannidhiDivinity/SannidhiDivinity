// 04a step 14 — kit server actions (spec Part A AC-28, FR-1, FR-3, FR-4, FR-5, NFR-S1, §3, §5.1, §5.2; Part B §9, §10,
// §11, §12, §13; plan step 14, P5; Part C rows AC-28, FR-3, FR-4 and the 03a negative control "parse before
// requireActionRole"). The Supabase client is mocked so the REAL requireActionRole('write.catalogue') runs (roles
// read from staff_roles on every call); the services are mocked (admin-kits-service.test.ts and
// admin-images-kits.test.ts pin them), so this file pins the action layer only. Expected service inputs are the
// step-11 schemas' own output (`v.X.parse(...)`), so the two layers cannot drift.
//
// Contract ('@/app/admin/kits/actions', 'use server'). Every export is an async server action
//   (prev: unknown, formData: FormData) => Promise<ActionResult<T>>   (ActionResult from '@/app/admin/_shared/action-result')
// and every action, in this order (03a runAction, unchanged):
//   1. requireActionRole('write.catalogue') BEFORE the form is read: anon → UNAUTHENTICATED; IO / FO / PC / PR /
//      customer → FORBIDDEN; no service call, nothing revalidated (AC-28, NFR-S1). This holds for EVERY export of the
//      module, the two reads (preview, item search) included; ACTION_ROLES gains no key.
//   2. Zod (the §5.1 schemas) over the form fields below → VALIDATION_FAILED with fieldErrors keyed by FORM field name;
//      no service call. Blank optional fields ('' / whitespace) → null; blank sortOrder → '0'.
//   3. exactly ONE service call with the caller's user-scoped client and the parsed values (activateKitAction: the
//      sequence of P5 below, reads included);
//   4. success → { ok: true, data, replayed? } (replayed copied from a service result that has one; upload, preview and
//      search return the service result itself as `data`); a throw → { error } via toActionError; never throws,
//      never redirects;
//   5. on success only (activateKitAction: also after any tier refusal or a partial write, P5 (4)), revalidatePath for EXACTLY the paths listed (each once, all under /admin/kits; never a
//      storefront path — storefront kit pages are dynamic and /api/v1 keeps its 60 s cache, FR-3; never revalidateTag).
// Form fields → service call (KEY = idempotencyKey, T = expectedUpdatedAt; kits = admin-kits, img = admin-images):
//   createPoojaTypeAction   name, nameTa, slug, sortOrder, KEY → kits.createPoojaType(db, userId, PoojaTypeInput, KEY)
//   updatePoojaTypeAction   id + the type fields + T → kits.updatePoojaType(db, id, PoojaTypeInput, T)
//   setPoojaTypeActiveAction id, active ('true' | 'false'), T → kits.setPoojaTypeActive(db, id, boolean, T)
//                           all three revalidate /admin/kits/types, /admin/kits/poojas
//   createPoojaAction       poojaTypeId, name, nameTa, slug, description, sortOrder, KEY → kits.createPooja(db, userId, PoojaInput, KEY)
//   updatePoojaAction       id + the pooja fields + T → kits.updatePooja(db, id, PoojaInput, T)
//   setPoojaActiveAction    id, active, T → kits.setPoojaActive(db, id, boolean, T)
//                           revalidate /admin/kits/poojas, /admin/kits/poojas/<id>, /admin/kits (id from the result on create)
//   createKitAction         poojaId, name, nameTa, slug, description, sortOrder, defaultTierId, KEY → kits.createKit(db, userId, KitInput, KEY)
//   updateKitAction         id + the kit fields + T → kits.updateKit(db, id, KitInput, T)   ("Shown first" = defaultTierId;
//                           FR-3 "set default tier" is this action, no separate one)
//   setKitActiveAction      id, active, T → kits.setKitActive(db, id, boolean, T)
//                           revalidate /admin/kits, /admin/kits/<id>, /admin/kits/price-check
//   activateKitAction (P5, as amended by plan.md "Deviations from plan" → "P5 token order", 2026-12-23)
//                           id, expectedUpdatedAt (the kit's), tierId[] and tierUpdatedAt[] (repeated, same length, in
//                           display order; 0–20 pairs; each a uuid and a token; else VALIDATION_FAILED on field `tiers`).
//                           NO ticked tier → exactly as setKitActiveAction: one kits.setKitActive(db, id, true, T); no read.
//                           One or more ticked tiers, in this order (not one transaction, spec C9):
//                             (1) kits.getKitAdmin(db, id) BEFORE any write. null → NOT_FOUND (messages.api.errors.notFound,
//                                 details { activatedTierIds: [] }). kit.updatedAt not the same instant as T (compare as
//                                 timestamps to the microsecond, as Postgres does):
//                                 - the kit read is ALREADY ACTIVE AND every submitted tierId is in the read's
//                                   `tiers` with isActive true → a retry after a lost response (review 2026-12-24;
//                                   tightened 2026-12-24 second review): success as a replay, { ok: true, replayed:
//                                   true, data: { kit: <the kit read>, replayed: true, tiers: [] } }; no write (no
//                                   setTierActive, no setKitActive, no second read);
//                                 - otherwise (kit inactive, or any submitted tier inactive or absent from the read)
//                                   → CONFLICT, message messages.adminCatalogue.errors.conflict, details EXACTLY
//                                   { updatedAt: <kit.updatedAt read>, activatedTierIds: [] }; no write; nothing
//                                   revalidated.
//                             (2) kits.setTierActive(db, { tierId, active: true, expectedUpdatedAt }) for each pair IN ORDER;
//                             (3) kits.getKitAdmin(db, id) again AFTER the last tier (activating a tier can set the kit's
//                                 default tier and so move its token); null → NOT_FOUND with details { activatedTierIds:
//                                 [all ids] }; then kits.setKitActive(db, id, true, <the RE-READ kit.updatedAt>).
//                           Success → { ok: true, data: { ...setKitActive result, tiers: [setTierActive results in order] },
//                             replayed: the kit result's replayed }; revalidate as setKitActiveAction, once.
//                           A tier refused → stop: no later tier, no re-read, no kit activation; { error: toActionError(e)
//                             with details = { ...its own details, tierId: <refused id>, activatedTierIds: [ids done before] } }.
//                           The kit refused → { error: … details = { ...its own details, activatedTierIds: [all ids] } }
//                             (no tierId key).
//                           (4) Revalidation on refusal (review 2026-12-24): ANY tier refusal (even the first tier, with
//                             nothing activated yet), and the kit refused after its tiers → revalidate /admin/kits,
//                             /admin/kits/<id>, /admin/kits/price-check, each once, so the page reloads fresh tokens and
//                             the refused tier drops out of the eligible list. The kit's own token refused in (1), or
//                             the kit refused with no ticked tier → nothing revalidated.
//   saveTierAction          kitId, tierId ('' = new tier → null), name, nameTa, slug, description, sortOrder,
//                           isPopular ('true' → true; absent or any other value → false), pricingMode, fixedPrice,
//                           discountType, discountValue, lines as repeated fields lineVariantId[], lineRole[],
//                           lineQuantity[], lineSeenPrice[], lineSeenMrp[] (same length, else VALIDATION_FAILED on
//                           `lines`; seen values are paise digit strings → Number, blank → NaN so it is refused),
//                           expectedUpdatedAt ('' → null), KEY
//                           → kits.saveTier(db, userId, { ...TierInput output, tierId })
//                           TierInput input = { kitId, name, nameTa, slug, description, sortOrder, isPopular,
//                             pricing: pricingMode 'fixed' → { mode: 'fixed', price: fixedPrice };
//                                      'calculated' → { mode: 'calculated', discount: discountType 'none' → { type: 'none' },
//                                        'percent' | 'amount' → { type, value: discountValue }, any other → { type } };
//                                      any other pricingMode → { mode } (refused on pricingMode),
//                             lines: [{ variantId, role, quantity: lineQuantity (string; Zod coerces), seenPricePaise,
//                               seenMrpPaise }], expectedUpdatedAt, idempotencyKey }
//                           Field names for pricing and line issues (Part A §3 fields): pricing.price → fixedPrice;
//                             pricing.discount.value → discountValue; pricing.discount (type) → discountType;
//                             pricing.mode / pricing → pricingMode; lines.* → lines. tierId not a uuid → tierId.
//                           revalidate /admin/kits, /admin/kits/<kitId>, /admin/kits/<kitId>/tiers/<result.tierId>,
//                             /admin/kits/price-check
//   setTierActiveAction     kitId, tierId, active, T → kits.setTierActive(db, { tierId, active, expectedUpdatedAt })
//                           revalidate /admin/kits, /admin/kits/<kitId>, /admin/kits/<kitId>/tiers/<tierId>, /admin/kits/price-check
//   previewTierAction       tierId ('' → null) + the pricing and line fields of saveTierAction → kits.previewTier(db,
//                           tierId, KitPricing output, KitLine[] output (≤ KIT_LINES_MAX)); same field names; data = the
//                           quote; revalidates nothing (read-only, FR-3)
//   searchKitVariantsAction q (trimmed, 2–100 characters, else VALIDATION_FAILED on q) → kits.searchKitVariants(db, q, 10);
//                           data = the hits; revalidates nothing. (OPEN in the spec: Part B §10.2 ItemSearch needs a
//                           server entry point; FR-3 does not list one.)
//   setKitDiscountLimitAction limit, T → kits.setKitDiscountLimit(db, KitDiscountLimitInput output); revalidate
//                           /admin/kits/price-check, /admin/kits
//   createKitImageUploadAction entity ('kits' | 'poojas'), id, contentType, size, KEY → img.createSingleImageUpload(db,
//                           userId, KitImageUploadRequest output); data = the result; revalidates nothing (no row change)
//   attachKitImageAction    entity, id, imageId, ext, T → img.attachSingleImage(db, AttachKitImageInput output)
//   removeKitImageAction    entity, id, T → img.removeSingleImage(db, { entity, id, expectedUpdatedAt })
//                           both revalidate: kits → /admin/kits, /admin/kits/<id>; poojas → /admin/kits/poojas,
//                           /admin/kits/poojas/<id>
// Idempotency key lifecycle at this layer (FR-4): the action passes the submitted key on verbatim and never makes
// or rotates one (a retry after a refusal or a lost response reaches the same id); "fresh after success" is the
// page's job (03a lifecycle; e2e in steps 16–18).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROOT } from '../../fixtures/admin-catalogue-sources';

const state = vi.hoisted(() => ({ claims: null as null | { sub: string; email?: string }, roles: [] as string[], roleReads: 0 }));
const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
}));
const kitsSvc = vi.hoisted(() => ({
  listPoojaTypesAdmin: vi.fn(),
  createPoojaType: vi.fn(),
  updatePoojaType: vi.fn(),
  setPoojaTypeActive: vi.fn(),
  listPoojasAdmin: vi.fn(),
  getPoojaAdmin: vi.fn(),
  createPooja: vi.fn(),
  updatePooja: vi.fn(),
  setPoojaActive: vi.fn(),
  listKitsAdmin: vi.fn(),
  getKitAdmin: vi.fn(),
  createKit: vi.fn(),
  updateKit: vi.fn(),
  setKitActive: vi.fn(),
  getTierAdmin: vi.fn(),
  saveTier: vi.fn(),
  setTierActive: vi.fn(),
  previewTier: vi.fn(),
  listPriceCheck: vi.fn(),
  getKitDiscountLimit: vi.fn(),
  setKitDiscountLimit: vi.fn(),
  kitUsage: vi.fn(),
  searchKitVariants: vi.fn(),
}));
const imageSvc = vi.hoisted(() => ({ createSingleImageUpload: vi.fn(), attachSingleImage: vi.fn(), removeSingleImage: vi.fn() }));

function rolesQuery() {
  state.roleReads += 1;
  const result = { data: state.roles.map((role) => ({ role })), error: null };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/admin-kits', () => kitsSvc);
vi.mock('@/server/services/admin-images', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), ...imageSvc }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  }),
  forbidden: vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  }),
  notFound: vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })),
}));

const { revalidatePath, revalidateTag } = await import('next/cache');
const { redirect, forbidden, notFound } = await import('next/navigation');
const actions = (await import('@/app/admin/kits/actions')) as unknown as Record<string, unknown>;
const { AppError } = await import('@/server/http/errors');
const { messages } = await import('@/lib/i18n/messages/en');
const v = (await import('@/lib/validation/admin-kits')) as unknown as Record<string, { parse(x: unknown): unknown }> & { KIT_LINES_MAX: number };

// ---------------------------------------------------------------- principals and literals

const SA = { sub: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' };
const OTHER = { sub: '10000000-0000-4000-8000-0000000000b2', email: 'e2e-other@sannidhi.test' };
type Principal = { name: string; claims: typeof state.claims; roles: string[]; code: 'FORBIDDEN' | 'UNAUTHENTICATED' };
const REFUSED: Principal[] = [
  { name: 'inventory_operator', claims: OTHER, roles: ['inventory_operator'], code: 'FORBIDDEN' },
  { name: 'fulfilment_operator', claims: OTHER, roles: ['fulfilment_operator'], code: 'FORBIDDEN' },
  { name: 'priest_coordinator', claims: OTHER, roles: ['priest_coordinator'], code: 'FORBIDDEN' },
  { name: 'prohithar', claims: OTHER, roles: ['prohithar'], code: 'FORBIDDEN' },
  { name: 'customer (no role)', claims: OTHER, roles: [], code: 'FORBIDDEN' },
  { name: 'anon', claims: null, roles: [], code: 'UNAUTHENTICATED' },
];

const TYPE = 'a4f00000-0000-4000-8000-000000000001';
const POOJA = 'a4c00000-0000-4000-8000-000000000001';
const KIT = 'a4a00000-0000-4000-8000-000000000001';
const TIER = 'a4b00000-0000-4000-8000-000000000001';
const TIER2 = 'a4b00000-0000-4000-8000-000000000002';
const TIER3 = 'a4b00000-0000-4000-8000-000000000003';
const IMG = 'a4900000-0000-4000-8000-000000000001';
const V1 = 'f4a00000-0000-4000-8000-000000000001';
const V2 = 'f4a00000-0000-4000-8000-000000000002';
const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';
const T = '2026-12-23T10:00:01.000123+00:00';
const T2 = '2026-12-23T10:00:02.5+00:00';
const T3 = '2026-12-23T10:00:03+00:00';
const K = '/admin/kits';
const PC = '/admin/kits/price-check';

type Fields = Record<string, string | string[]>;
function form(fields: Fields): FormData {
  const fd = new FormData();
  for (const [k, val] of Object.entries(fields)) for (const item of Array.isArray(val) ? val : [val]) fd.append(k, item);
  return fd;
}
const without = (fields: Fields, ...keys: string[]): Fields => Object.fromEntries(Object.entries(fields).filter(([k]) => !keys.includes(k)));

const TYPE_FIELDS = { name: 'Homam', nameTa: 'ஹோமம்', slug: 'homam', sortOrder: '10' };
const TYPE_INPUT = () => v.PoojaTypeInput.parse({ name: 'Homam', nameTa: 'ஹோமம்', slug: 'homam', sortOrder: '10' });
const POOJA_FIELDS = { poojaTypeId: TYPE, name: 'Ganapathy Homam', nameTa: '', slug: 'ganapathy-homam', description: '', sortOrder: '' };
const POOJA_INPUT = () => v.PoojaInput.parse({ poojaTypeId: TYPE, name: 'Ganapathy Homam', nameTa: null, slug: 'ganapathy-homam', description: null, sortOrder: '0' });
const KIT_FIELDS = { poojaId: POOJA, name: 'Ganapathy Homam Kit', nameTa: '', slug: 'ganapathy-homam-kit', description: 'Everything for the homam.', sortOrder: '10', defaultTierId: TIER };
const KIT_INPUT = () =>
  v.KitInput.parse({ poojaId: POOJA, name: 'Ganapathy Homam Kit', nameTa: null, slug: 'ganapathy-homam-kit', description: 'Everything for the homam.', sortOrder: '10', defaultTierId: TIER });

const LINE_FIELDS: Fields = {
  lineVariantId: [V1, V2, V1],
  lineRole: ['included', 'included', 'optional'],
  lineQuantity: ['2', '1', '1'],
  lineSeenPrice: ['4500', '12000', '4500'],
  lineSeenMrp: ['5000', '12000', '5000'],
};
const LINES_RAW = [
  { variantId: V1, role: 'included', quantity: '2', seenPricePaise: 4500, seenMrpPaise: 5000 },
  { variantId: V2, role: 'included', quantity: '1', seenPricePaise: 12000, seenMrpPaise: 12000 },
  { variantId: V1, role: 'optional', quantity: '1', seenPricePaise: 4500, seenMrpPaise: 5000 },
];
const PRICING_FIELDS: Fields = { pricingMode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '12.5' };
const PRICING_RAW = { mode: 'calculated', discount: { type: 'percent', value: '12.5' } };
const TIER_FIELDS: Fields = {
  kitId: KIT,
  tierId: '',
  name: 'Standard',
  nameTa: '',
  slug: 'standard',
  description: '',
  sortOrder: '20',
  isPopular: 'true',
  ...PRICING_FIELDS,
  ...LINE_FIELDS,
  expectedUpdatedAt: '',
  idempotencyKey: KEY,
};
const TIER_INPUT = (over: Record<string, unknown> = {}) => ({
  ...(v.TierInput.parse({
    kitId: KIT,
    name: 'Standard',
    nameTa: null,
    slug: 'standard',
    description: null,
    sortOrder: '20',
    isPopular: true,
    pricing: PRICING_RAW,
    lines: LINES_RAW,
    expectedUpdatedAt: null,
    idempotencyKey: KEY,
    ...over,
  }) as Record<string, unknown>),
});

type Case = {
  action: string;
  fields: Fields;
  svc: Record<string, ReturnType<typeof vi.fn>>;
  fn: string;
  args: () => unknown[];
  result: unknown;
  paths: string[];
  /** data must equal the service result (uploads, preview, search). */
  dataIsResult?: boolean;
};

const QUOTE = { includedCount: 2, optionalCount: 1, itemsTotalPaise: 21_000, mrpTotalPaise: 22_000, pricePaise: 18_400, savingPaise: 2_600, discountBp: 1238, priceCheck: 'ok', availableKits: 7, stockStatus: 'in_stock' };
const HITS = [{ variantId: V1, sku: 'SAM-CAMPHOR-10G' }];

const CASES: Case[] = [
  { action: 'createPoojaTypeAction', fields: { ...TYPE_FIELDS, idempotencyKey: KEY }, svc: kitsSvc, fn: 'createPoojaType', args: () => [client, SA.sub, TYPE_INPUT(), KEY], result: { poojaType: { id: TYPE }, replayed: false }, paths: [`${K}/types`, `${K}/poojas`] },
  { action: 'updatePoojaTypeAction', fields: { id: TYPE, ...TYPE_FIELDS, expectedUpdatedAt: T }, svc: kitsSvc, fn: 'updatePoojaType', args: () => [client, TYPE, TYPE_INPUT(), T], result: { poojaType: { id: TYPE }, replayed: false }, paths: [`${K}/types`, `${K}/poojas`] },
  { action: 'setPoojaTypeActiveAction', fields: { id: TYPE, active: 'true', expectedUpdatedAt: T }, svc: kitsSvc, fn: 'setPoojaTypeActive', args: () => [client, TYPE, true, T], result: { poojaType: { id: TYPE }, replayed: false }, paths: [`${K}/types`, `${K}/poojas`] },
  { action: 'createPoojaAction', fields: { ...POOJA_FIELDS, idempotencyKey: KEY }, svc: kitsSvc, fn: 'createPooja', args: () => [client, SA.sub, POOJA_INPUT(), KEY], result: { pooja: { id: POOJA }, replayed: false }, paths: [`${K}/poojas`, `${K}/poojas/${POOJA}`, K] },
  { action: 'updatePoojaAction', fields: { id: POOJA, ...POOJA_FIELDS, expectedUpdatedAt: T }, svc: kitsSvc, fn: 'updatePooja', args: () => [client, POOJA, POOJA_INPUT(), T], result: { pooja: { id: POOJA }, replayed: false }, paths: [`${K}/poojas`, `${K}/poojas/${POOJA}`, K] },
  { action: 'setPoojaActiveAction', fields: { id: POOJA, active: 'false', expectedUpdatedAt: T }, svc: kitsSvc, fn: 'setPoojaActive', args: () => [client, POOJA, false, T], result: { pooja: { id: POOJA }, replayed: false }, paths: [`${K}/poojas`, `${K}/poojas/${POOJA}`, K] },
  { action: 'createKitAction', fields: { ...KIT_FIELDS, idempotencyKey: KEY }, svc: kitsSvc, fn: 'createKit', args: () => [client, SA.sub, KIT_INPUT(), KEY], result: { kit: { id: KIT }, replayed: false }, paths: [K, `${K}/${KIT}`, PC] },
  { action: 'updateKitAction', fields: { id: KIT, ...KIT_FIELDS, expectedUpdatedAt: T }, svc: kitsSvc, fn: 'updateKit', args: () => [client, KIT, KIT_INPUT(), T], result: { kit: { id: KIT }, replayed: false }, paths: [K, `${K}/${KIT}`, PC] },
  { action: 'setKitActiveAction', fields: { id: KIT, active: 'true', expectedUpdatedAt: T }, svc: kitsSvc, fn: 'setKitActive', args: () => [client, KIT, true, T], result: { kit: { id: KIT }, replayed: false }, paths: [K, `${K}/${KIT}`, PC] },
  {
    action: 'saveTierAction',
    fields: TIER_FIELDS,
    svc: kitsSvc,
    fn: 'saveTier',
    args: () => [client, SA.sub, { ...TIER_INPUT(), tierId: null }],
    result: { tierId: TIER, updatedAt: T2, pricePaise: 18_400, itemsTotalPaise: 21_000, mrpTotalPaise: 22_000, priceCheck: 'ok', replayed: false },
    paths: [K, `${K}/${KIT}`, `${K}/${KIT}/tiers/${TIER}`, PC],
  },
  {
    action: 'setTierActiveAction',
    fields: { kitId: KIT, tierId: TIER, active: 'true', expectedUpdatedAt: T },
    svc: kitsSvc,
    fn: 'setTierActive',
    args: () => [client, v.TierActiveInput.parse({ tierId: TIER, active: true, expectedUpdatedAt: T })],
    result: { isActive: true, updatedAt: T2, defaultTierId: TIER, kitIsActive: false, replayed: false },
    paths: [K, `${K}/${KIT}`, `${K}/${KIT}/tiers/${TIER}`, PC],
  },
  {
    action: 'previewTierAction',
    fields: { tierId: TIER, ...PRICING_FIELDS, ...LINE_FIELDS },
    svc: kitsSvc,
    fn: 'previewTier',
    args: () => [client, TIER, v.KitPricing.parse(PRICING_RAW), LINES_RAW.map((l) => v.KitLine.parse(l))],
    result: QUOTE,
    paths: [],
    dataIsResult: true,
  },
  { action: 'searchKitVariantsAction', fields: { q: '  camphor ' }, svc: kitsSvc, fn: 'searchKitVariants', args: () => [client, 'camphor', 10], result: HITS, paths: [], dataIsResult: true },
  {
    action: 'setKitDiscountLimitAction',
    fields: { limit: '12.5', expectedUpdatedAt: T },
    svc: kitsSvc,
    fn: 'setKitDiscountLimit',
    args: () => [client, v.KitDiscountLimitInput.parse({ limit: '12.5', expectedUpdatedAt: T })],
    result: { limitBp: 1250, updatedAt: T2, replayed: false },
    paths: [PC, K],
  },
  {
    action: 'createKitImageUploadAction',
    fields: { entity: 'kits', id: KIT, contentType: 'image/png', size: '20000', idempotencyKey: KEY },
    svc: imageSvc,
    fn: 'createSingleImageUpload',
    args: () => [client, SA.sub, v.KitImageUploadRequest.parse({ entity: 'kits', id: KIT, contentType: 'image/png', size: 20000, idempotencyKey: KEY })],
    result: { state: 'upload', imageId: IMG, path: `kits/${KIT}/${IMG}.png`, token: 'tok' },
    paths: [],
    dataIsResult: true,
  },
  {
    action: 'attachKitImageAction',
    fields: { entity: 'kits', id: KIT, imageId: IMG, ext: 'png', expectedUpdatedAt: T },
    svc: imageSvc,
    fn: 'attachSingleImage',
    args: () => [client, v.AttachKitImageInput.parse({ entity: 'kits', id: KIT, imageId: IMG, ext: 'png', expectedUpdatedAt: T })],
    result: { updatedAt: T2, replayed: false },
    paths: [K, `${K}/${KIT}`],
  },
  {
    action: 'removeKitImageAction',
    fields: { entity: 'poojas', id: POOJA, expectedUpdatedAt: T },
    svc: imageSvc,
    fn: 'removeSingleImage',
    args: () => [client, { entity: 'poojas', id: POOJA, expectedUpdatedAt: T }],
    result: { updatedAt: T2, replayed: false },
    paths: [`${K}/poojas`, `${K}/poojas/${POOJA}`],
  },
];
const ACTIVATE_FIELDS: Fields = { id: KIT, expectedUpdatedAt: T, tierId: [TIER, TIER2], tierUpdatedAt: [T2, T3] };
const ACTION_NAMES = [...CASES.map((c) => c.action), 'activateKitAction'];
const UPDATE_ACTIONS = CASES.filter((c) => typeof c.fields.expectedUpdatedAt === 'string' && c.fields.expectedUpdatedAt !== '').map((c) => c.action);

function call(name: string, fd: FormData): Promise<Record<string, unknown>> {
  const fn = actions[name];
  if (typeof fn !== 'function') throw new Error(`missing export ${name}`);
  return (fn as (prev: unknown, fd: FormData) => Promise<Record<string, unknown>>)(null, fd);
}
function allServiceCalls(): number {
  return [...Object.values(kitsSvc), ...Object.values(imageSvc)].reduce((n, f) => n + f.mock.calls.length, 0);
}
function as(p: { claims: typeof state.claims; roles: string[] }) {
  state.claims = p.claims;
  state.roles = p.roles;
}
const asSA = () => as({ claims: SA, roles: ['store_admin'] });
const exported = () => Object.entries(actions).filter(([, val]) => typeof val === 'function').map(([k]) => k);
const revalidated = () => vi.mocked(revalidatePath).mock.calls.map((a) => a[0]);
const fieldKeys = (res: Record<string, unknown>) => Object.keys(((res.error as { fieldErrors?: object } | undefined)?.fieldErrors ?? {}) as object);

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.roleReads = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => {
    if (table === 'staff_roles') return rolesQuery();
    throw new Error(`actions must not read ${table} directly (one service call, FR-3)`);
  });
  client.rpc.mockImplementation(() => {
    throw new Error('actions must not call rpc directly (FR-1: services only)');
  });
  for (const c of CASES) c.svc[c.fn]?.mockImplementation(async () => structuredClone(c.result));
  kitsSvc.setTierActive.mockImplementation(async (_db: unknown, input: { tierId: string; active: boolean }) => ({
    isActive: input.active,
    updatedAt: T3,
    defaultTierId: TIER,
    kitIsActive: false,
    replayed: false,
  }));
});

// =========================================================================================== module shape

describe('FR-3 kit actions module', () => {
  it.each(ACTION_NAMES)('FR-3 exports %s as an async server action', (name) => {
    expect(typeof actions[name]).toBe('function');
  });

  it('FR-3 the file is a server-action module ("use server" first) that never mints an idempotency key', () => {
    const src = readFileSync(join(ROOT, 'src/app/admin/kits/actions.ts'), 'utf8');
    expect(src.trimStart()).toMatch(/^['"]use server['"]/);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(code).not.toMatch(/randomUUID|crypto\.getRandomValues|uuidv4/);
    expect(code).not.toMatch(/createAdminClient|SUPABASE_SERVICE_ROLE_KEY/);
  });
});

// =========================================================================================== AC-28 refusals

describe('AC-28 every kit action refuses everyone but store_admin, before reading the form', () => {
  it('AC-28 the module exports at least the 18 contract actions (so the loops below are not vacuous)', () => {
    expect(exported()).toEqual(expect.arrayContaining(ACTION_NAMES));
  });

  for (const p of REFUSED) {
    it(`AC-28 ${p.name}: every exported action → ${p.code} on an EMPTY form (role checked before Zod), no service call`, async () => {
      as(p);
      const names = exported();
      expect(names.length).toBeGreaterThanOrEqual(ACTION_NAMES.length);
      for (const name of names) {
        const res = await call(name, new FormData());
        expect(res, name).toEqual({ error: expect.objectContaining({ code: p.code }) });
        expect((res.error as { fieldErrors?: unknown }).fieldErrors, name).toBeUndefined();
      }
      expect(allServiceCalls()).toBe(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it(`AC-28 ${p.name}: every contract action → ${p.code} on a VALID form, no service call`, async () => {
      as(p);
      for (const c of CASES) {
        expect(await call(c.action, form(c.fields)), c.action).toEqual({ error: expect.objectContaining({ code: p.code }) });
      }
      expect(await call('activateKitAction', form(ACTIVATE_FIELDS))).toEqual({ error: expect.objectContaining({ code: p.code }) });
      expect(allServiceCalls()).toBe(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  }

  it('AC-28 the role is read from staff_roles on every call (a revoked role applies to the next call)', async () => {
    asSA();
    await call('setKitActiveAction', form({ id: KIT, active: 'true', expectedUpdatedAt: T }));
    state.roles = [];
    expect(await call('setKitActiveAction', form({ id: KIT, active: 'true', expectedUpdatedAt: T }))).toEqual({ error: expect.objectContaining({ code: 'FORBIDDEN' }) });
    expect(kitsSvc.setKitActive).toHaveBeenCalledTimes(1);
    expect(state.roleReads).toBe(2);
  });

  it('FR-3 refusals never navigate and are plain results', async () => {
    as(REFUSED[0] as Principal);
    await call('saveTierAction', form(TIER_FIELDS));
    as(REFUSED[REFUSED.length - 1] as Principal);
    await call('previewTierAction', form({ tierId: '', ...PRICING_FIELDS }));
    expect(redirect).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });
});

// =========================================================================================== store_admin path

describe('FR-3 store_admin: Zod → one service call with the user-scoped client → ActionResult', () => {
  it.each(CASES.map((c) => [c.action, c] as const))('FR-3 %s calls its service once with the parsed values', async (_n, c) => {
    asSA();
    const res = await call(c.action, form(c.fields));
    expect(res).toMatchObject({ ok: true });
    expect(res).not.toHaveProperty('error');
    expect(allServiceCalls()).toBe(1);
    expect(c.svc[c.fn]).toHaveBeenCalledTimes(1);
    expect(c.svc[c.fn]?.mock.calls[0]).toEqual(c.args());
    expect(c.svc[c.fn]?.mock.calls[0]?.[0]).toBe(client);
    if (c.dataIsResult) expect(res.data).toEqual(c.result);
  });

  it.each(CASES.map((c) => [c.action, c] as const))('FR-3 %s revalidates exactly its /admin/kits paths, on success', async (_n, c) => {
    asSA();
    await call(c.action, form(c.fields));
    expect([...revalidated()].sort()).toEqual([...c.paths].sort());
    for (const p of revalidated()) expect(p).toMatch(/^\/admin\/kits(\/|$)/);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(ACTION_NAMES)('FR-3 %s with an empty form → VALIDATION_FAILED with fieldErrors, no service call, nothing revalidated', async (name) => {
    asSA();
    const res = await call(name, new FormData());
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res).length).toBeGreaterThan(0);
    expect(allServiceCalls()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(UPDATE_ACTIONS)('FR-5 %s without expectedUpdatedAt → VALIDATION_FAILED, no service call', async (name) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const res = await call(name, form(without(c.fields, 'expectedUpdatedAt')));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(allServiceCalls()).toBe(0);
  });

  it.each(UPDATE_ACTIONS)('FR-5 %s passes expectedUpdatedAt to the service byte-identical (03a C22)', async (name) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const odd = '2026-12-23T10:00:01.1Z';
    await call(name, form({ ...c.fields, expectedUpdatedAt: odd }));
    expect(JSON.stringify(c.svc[c.fn]?.mock.calls[0])).toContain(`"${odd}"`);
  });

  it.each([
    ['createPoojaTypeAction', { name: '' }, 'name'],
    ['createPoojaTypeAction', { name: 'x'.repeat(41) }, 'name'],
    ['createPoojaTypeAction', { slug: 'Not A Slug' }, 'slug'],
    ['createPoojaAction', { poojaTypeId: 'not-a-uuid' }, 'poojaTypeId'],
    ['createPoojaAction', { description: 'x'.repeat(2001) }, 'description'],
    ['createKitAction', { name: 'x'.repeat(121) }, 'name'],
    ['createKitAction', { poojaId: 'nope' }, 'poojaId'],
    ['updateKitAction', { defaultTierId: 'nope' }, 'defaultTierId'],
    ['setKitDiscountLimitAction', { limit: '0' }, 'limit'],
    ['setKitDiscountLimitAction', { limit: '90.1' }, 'limit'],
    ['setKitDiscountLimitAction', { limit: '12.55' }, 'limit'],
    ['searchKitVariantsAction', { q: ' c ' }, 'q'],
    ['searchKitVariantsAction', { q: 'x'.repeat(101) }, 'q'],
    ['createKitImageUploadAction', { entity: 'products' }, 'entity'],
    ['createKitImageUploadAction', { contentType: 'image/gif' }, 'contentType'],
    ['createKitImageUploadAction', { size: '5242881' }, 'size'],
    ['attachKitImageAction', { ext: 'jpeg' }, 'ext'],
    ['removeKitImageAction', { entity: 'categories' }, 'entity'],
    ['setTierActiveAction', { kitId: 'nope' }, 'kitId'],
    ['setTierActiveAction', { active: 'maybe' }, 'active'],
  ] as const)('AC-1/2/3/13 %s with %j → VALIDATION_FAILED on field %s, no service call', async (name, patch, field) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const res = await call(name, form({ ...c.fields, ...(patch as Fields) }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain(field);
    expect(allServiceCalls()).toBe(0);
  });

  it('AC-1 blank optional fields become null and a blank display order 0 (createPoojaAction)', async () => {
    asSA();
    await call('createPoojaAction', form({ ...POOJA_FIELDS, poojaTypeId: '  ', idempotencyKey: KEY }));
    expect(kitsSvc.createPooja.mock.calls[0]?.[2]).toEqual(v.PoojaInput.parse({ poojaTypeId: null, name: 'Ganapathy Homam', nameTa: null, slug: 'ganapathy-homam', description: null, sortOrder: '0' }));
  });

  it('AC-13 the discount limit reaches the service in basis points ("12.5" → 1250, no float)', async () => {
    asSA();
    await call('setKitDiscountLimitAction', form({ limit: '12.5', expectedUpdatedAt: T }));
    expect(kitsSvc.setKitDiscountLimit.mock.calls[0]?.[1]).toEqual({ limit: 1250, expectedUpdatedAt: T });
  });
});

// =========================================================================================== saveTierAction

describe('AC-4 / AC-6 / AC-8 saveTierAction: the whole tier in one form', () => {
  const saved = () => kitsSvc.saveTier.mock.calls[0]?.[2] as Record<string, unknown>;

  it('AC-4 new tier: tierId null, lines in submitted order with seen prices as numbers, percent as basis points', async () => {
    asSA();
    await call('saveTierAction', form(TIER_FIELDS));
    expect(saved()).toEqual({ ...TIER_INPUT(), tierId: null });
    expect(saved().pricing).toEqual({ mode: 'calculated', discount: { type: 'percent', value: 1250 } });
    expect(saved().lines).toEqual([
      { variantId: V1, role: 'included', quantity: 2, seenPricePaise: 4500, seenMrpPaise: 5000 },
      { variantId: V2, role: 'included', quantity: 1, seenPricePaise: 12000, seenMrpPaise: 12000 },
      { variantId: V1, role: 'optional', quantity: 1, seenPricePaise: 4500, seenMrpPaise: 5000 },
    ]);
    expect(saved().expectedUpdatedAt).toBeNull();
  });

  it('AC-5 edit: tierId and the token passed on; revalidates the tier page of the returned tier', async () => {
    asSA();
    kitsSvc.saveTier.mockResolvedValueOnce({ tierId: TIER2, updatedAt: T3, pricePaise: 1, itemsTotalPaise: 1, mrpTotalPaise: 1, priceCheck: 'ok', replayed: false });
    await call('saveTierAction', form({ ...TIER_FIELDS, tierId: TIER2, expectedUpdatedAt: T }));
    expect(saved()).toEqual({ ...TIER_INPUT({ expectedUpdatedAt: T }), tierId: TIER2 });
    expect(revalidated()).toContain(`${K}/${KIT}/tiers/${TIER2}`);
  });

  it.each([
    [{ pricingMode: 'fixed', fixedPrice: '1,499', discountType: '', discountValue: '' }, { mode: 'fixed', price: 149_900 }],
    [{ pricingMode: 'calculated', fixedPrice: '', discountType: 'none', discountValue: '' }, { mode: 'calculated', discount: { type: 'none' } }],
    [{ pricingMode: 'calculated', fixedPrice: '999', discountType: 'amount', discountValue: '100' }, { mode: 'calculated', discount: { type: 'amount', value: 10_000 } }],
    [{ pricingMode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '0.1' }, { mode: 'calculated', discount: { type: 'percent', value: 10 } }],
  ] as const)('AC-6 pricing fields %j → %j (only the chosen mode\'s fields are read)', async (fields, pricing) => {
    asSA();
    await call('saveTierAction', form({ ...TIER_FIELDS, ...fields }));
    expect(saved().pricing).toEqual(pricing);
  });

  it.each([
    [{ pricingMode: 'fixed', fixedPrice: '1499.50' }, 'fixedPrice'],
    [{ pricingMode: 'fixed', fixedPrice: '0' }, 'fixedPrice'],
    [{ pricingMode: 'fixed', fixedPrice: '' }, 'fixedPrice'],
    [{ pricingMode: 'calculated', discountType: 'percent', discountValue: '90.1' }, 'discountValue'],
    [{ pricingMode: 'calculated', discountType: 'percent', discountValue: '1.25' }, 'discountValue'],
    [{ pricingMode: 'calculated', discountType: 'amount', discountValue: '49.50' }, 'discountValue'],
    [{ pricingMode: 'calculated', discountType: 'bogus' }, 'discountType'],
    [{ pricingMode: '' }, 'pricingMode'],
    [{ pricingMode: 'free' }, 'pricingMode'],
  ] as const)('AC-6 / §3 %j → VALIDATION_FAILED on the form field %s, no service call', async (patch, field) => {
    asSA();
    const res = await call('saveTierAction', form({ ...TIER_FIELDS, ...(patch as Fields) }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain(field);
    expect(fieldKeys(res)).not.toContain('pricing');
    expect(allServiceCalls()).toBe(0);
  });

  const many = (n: number, role = 'included'): Fields => ({
    lineVariantId: Array.from({ length: n }, (_, i) => `f4a00000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`),
    lineRole: Array.from({ length: n }, () => role),
    lineQuantity: Array.from({ length: n }, () => '1'),
    lineSeenPrice: Array.from({ length: n }, () => '100'),
    lineSeenMrp: Array.from({ length: n }, () => '100'),
  });

  it.each([
    ['41 lines', many(41)],
    ['quantity 0', { ...LINE_FIELDS, lineQuantity: ['0', '1', '1'] }],
    ['quantity 1000', { ...LINE_FIELDS, lineQuantity: ['1000', '1', '1'] }],
    ['blank quantity (never read as 0 or 1)', { ...LINE_FIELDS, lineQuantity: ['', '1', '1'] }],
    ['quantity 1.5', { ...LINE_FIELDS, lineQuantity: ['1.5', '1', '1'] }],
    ['blank seen price', { ...LINE_FIELDS, lineSeenPrice: ['', '12000', '4500'] }],
    ['a role other than included / optional', { ...LINE_FIELDS, lineRole: ['included', 'extra', 'optional'] }],
    ['a variant id that is not a uuid', { ...LINE_FIELDS, lineVariantId: ['x', V2, V1] }],
    ['the same variant twice in one role', { ...LINE_FIELDS, lineRole: ['included', 'included', 'included'], lineVariantId: [V1, V2, V1] }],
    ['repeated fields of different lengths', { ...LINE_FIELDS, lineSeenMrp: ['5000', '12000'] }],
  ] as const)('AC-4 lines with %s → VALIDATION_FAILED on lines, no service call', async (_l, lines) => {
    asSA();
    const res = await call('saveTierAction', form({ ...TIER_FIELDS, ...(lines as Fields) }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain('lines');
    expect(allServiceCalls()).toBe(0);
  });

  it('AC-4 40 lines and 0 lines are accepted; the same variant as included and optional is accepted', async () => {
    asSA();
    expect(await call('saveTierAction', form({ ...TIER_FIELDS, ...many(40) }))).toMatchObject({ ok: true });
    expect((saved().lines as unknown[]).length).toBe(v.KIT_LINES_MAX);
    vi.clearAllMocks();
    kitsSvc.saveTier.mockResolvedValue(CASES.find((c) => c.action === 'saveTierAction')?.result);
    const none = without(TIER_FIELDS, 'lineVariantId', 'lineRole', 'lineQuantity', 'lineSeenPrice', 'lineSeenMrp');
    expect(await call('saveTierAction', form(none))).toMatchObject({ ok: true });
    expect(saved().lines).toEqual([]);
  });

  it('AC-9 isPopular: absent or any value other than "true" → false', async () => {
    asSA();
    await call('saveTierAction', form(without(TIER_FIELDS, 'isPopular')));
    expect(saved().isPopular).toBe(false);
    vi.clearAllMocks();
    kitsSvc.saveTier.mockResolvedValue(CASES.find((c) => c.action === 'saveTierAction')?.result);
    await call('saveTierAction', form({ ...TIER_FIELDS, isPopular: 'on' }));
    expect(saved().isPopular).toBe(false);
  });

  it.each([
    [{ tierId: 'nope' }, 'tierId'],
    [{ kitId: '' }, 'kitId'],
    [{ name: '' }, 'name'],
    [{ name: 'x'.repeat(41) }, 'name'],
    [{ slug: 'x'.repeat(41) }, 'slug'],
    [{ description: 'x'.repeat(81) }, 'description'],
    [{ idempotencyKey: '' }, 'idempotencyKey'],
    [{ expectedUpdatedAt: 'yesterday' }, 'expectedUpdatedAt'],
  ] as const)('AC-4 %j → VALIDATION_FAILED on %s, no service call', async (patch, field) => {
    asSA();
    const res = await call('saveTierAction', form({ ...TIER_FIELDS, ...(patch as Fields) }));
    expect(fieldKeys(res)).toContain(field);
    expect(allServiceCalls()).toBe(0);
  });

  it('§3 KIT_PRICE_ABOVE_MRP from the service keeps its code, field fixedPrice and the server figures; nothing revalidated', async () => {
    asSA();
    kitsSvc.saveTier.mockRejectedValueOnce(
      new AppError('KIT_PRICE_ABOVE_MRP', 409, 'The kit price is above the MRP total.', { fieldErrors: { fixedPrice: ['x'] }, pricePaise: 149_900, mrpTotalPaise: 92_200 }),
    );
    const res = await call('saveTierAction', form({ ...TIER_FIELDS, pricingMode: 'fixed', fixedPrice: '1499' }));
    expect(res).toEqual({
      error: { code: 'KIT_PRICE_ABOVE_MRP', message: 'The kit price is above the MRP total.', fieldErrors: { fixedPrice: ['x'] }, details: { pricePaise: 149_900, mrpTotalPaise: 92_200 } },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('AC-5 CONFLICT from the service → { error: { code: CONFLICT, details: { updatedAt } } }, nothing revalidated', async () => {
    asSA();
    kitsSvc.saveTier.mockRejectedValueOnce(new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, { updatedAt: T3 }));
    const res = await call('saveTierAction', form({ ...TIER_FIELDS, tierId: TIER, expectedUpdatedAt: T }));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details: { updatedAt: T3 } } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

// =========================================================================================== previewTierAction

describe('AC-11 previewTierAction: a read with the write role; nothing revalidated', () => {
  it('AC-11 an unsaved tier previews with tierId null; data = the server quote as is', async () => {
    asSA();
    const res = await call('previewTierAction', form({ tierId: '', ...PRICING_FIELDS, ...LINE_FIELDS }));
    expect(kitsSvc.previewTier.mock.calls[0]?.[1]).toBeNull();
    expect(res).toEqual({ ok: true, data: QUOTE });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('AC-11 no lines yet is a valid preview (the server answers "not priced yet")', async () => {
    asSA();
    expect(await call('previewTierAction', form({ tierId: '', pricingMode: 'calculated', discountType: 'none' }))).toMatchObject({ ok: true });
    expect(kitsSvc.previewTier.mock.calls[0]?.[3]).toEqual([]);
  });

  it.each([
    [{ discountValue: '90.1' }, 'discountValue'],
    [{ pricingMode: '' }, 'pricingMode'],
    [{ lineQuantity: ['', '1', '1'] }, 'lines'],
  ] as const)('AC-11 %j → VALIDATION_FAILED on %s, no service call', async (patch, field) => {
    asSA();
    const res = await call('previewTierAction', form({ tierId: TIER, ...PRICING_FIELDS, ...LINE_FIELDS, ...(patch as Fields) }));
    expect(fieldKeys(res)).toContain(field);
    expect(allServiceCalls()).toBe(0);
  });
});

// =========================================================================================== activateKitAction (P5)

describe('P5 activateKitAction: "Also activate n tiers" = token check, tiers in order, re-read, then the kit', () => {
  // P5 token order: the page's kit token T is checked BEFORE any write; the kit is activated with the token re-read
  // AFTER the tiers (activating a tier can set the default tier and so move the kit's token).
  const T_FRESH = '2026-12-23T10:00:09.000456+00:00';
  const kitRead = (updatedAt: string) => ({ kit: { id: KIT, name: 'Ganapathy Homam Kit', isActive: false, defaultTierId: TIER, updatedAt }, tiers: [] });
  beforeEach(() => {
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValueOnce(kitRead(T)).mockResolvedValue(kitRead(T_FRESH));
  });
  const order = (f: ReturnType<typeof vi.fn>) => f.mock.invocationCallOrder;

  it('P5 every ticked tier (with its own token) in display order, then the kit with the RE-READ token; one revalidation', async () => {
    asSA();
    kitsSvc.setKitActive.mockResolvedValueOnce({ kit: { id: KIT, isActive: true }, replayed: false });
    const res = await call('activateKitAction', form({ ...ACTIVATE_FIELDS, tierId: [TIER2, TIER, TIER3], tierUpdatedAt: [T2, T3, T] }));
    expect(kitsSvc.setTierActive.mock.calls.map((a) => a[1])).toEqual([
      { tierId: TIER2, active: true, expectedUpdatedAt: T2 },
      { tierId: TIER, active: true, expectedUpdatedAt: T3 },
      { tierId: TIER3, active: true, expectedUpdatedAt: T },
    ]);
    for (const a of kitsSvc.setTierActive.mock.calls) expect(a[0]).toBe(client);
    expect(kitsSvc.getKitAdmin.mock.calls).toEqual([
      [client, KIT],
      [client, KIT],
    ]);
    expect(kitsSvc.setKitActive.mock.calls).toEqual([[client, KIT, true, T_FRESH]]);
    const [read1, read2] = order(kitsSvc.getKitAdmin) as [number, number];
    const tierOrder = order(kitsSvc.setTierActive);
    expect(read1).toBeLessThan(Math.min(...tierOrder));
    expect(read2).toBeGreaterThan(Math.max(...tierOrder));
    expect(read2).toBeLessThan(order(kitsSvc.setKitActive)[0] as number);
    expect(res).toEqual({
      ok: true,
      replayed: false,
      data: {
        kit: { id: KIT, isActive: true },
        replayed: false,
        tiers: [TIER2, TIER, TIER3].map(() => ({ isActive: true, updatedAt: T3, defaultTierId: TIER, kitIsActive: false, replayed: false })),
      },
    });
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it('P5 token order: a stale kit token is refused (CONFLICT) BEFORE any write; nothing revalidated', async () => {
    asSA();
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValue(kitRead(T_FRESH));
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details: { updatedAt: T_FRESH, activatedTierIds: [] } } });
    expect(kitsSvc.getKitAdmin).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setTierActive).not.toHaveBeenCalled();
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('P5 token order: an unknown kit (read → null) → NOT_FOUND before any write', async () => {
    asSA();
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValue(null);
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ error: { code: 'NOT_FOUND', message: messages.api.errors.notFound, details: { activatedTierIds: [] } } });
    expect(kitsSvc.setTierActive).not.toHaveBeenCalled();
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('P5 token order: the token moved by the tier activations is the one the kit activation carries (not the page token)', async () => {
    asSA();
    await call('activateKitAction', form({ ...ACTIVATE_FIELDS, tierId: [TIER], tierUpdatedAt: [T2] }));
    expect(kitsSvc.setKitActive.mock.calls).toEqual([[client, KIT, true, T_FRESH]]);
    expect(kitsSvc.setKitActive.mock.calls[0]?.[3]).not.toBe(T);
  });

  it('P5 no ticked tier → only the kit activation with the page token, no read (same as setKitActiveAction)', async () => {
    asSA();
    const res = await call('activateKitAction', form(without(ACTIVATE_FIELDS, 'tierId', 'tierUpdatedAt')));
    expect(kitsSvc.setTierActive).not.toHaveBeenCalled();
    expect(kitsSvc.getKitAdmin).not.toHaveBeenCalled();
    expect(kitsSvc.setKitActive.mock.calls).toEqual([[client, KIT, true, T]]);
    expect(res).toMatchObject({ ok: true, data: { tiers: [] } });
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it('P5 no ticked tier and the kit refused → its error with activatedTierIds [], nothing revalidated (as before)', async () => {
    asSA();
    kitsSvc.setKitActive.mockRejectedValueOnce(new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, { updatedAt: T3 }));
    const res = await call('activateKitAction', form(without(ACTIVATE_FIELDS, 'tierId', 'tierUpdatedAt')));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details: { updatedAt: T3, activatedTierIds: [] } } });
    expect(kitsSvc.getKitAdmin).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('P5 / C9 the second tier is refused → stop: no third tier, no re-read, kit NOT activated; error names the tier; kit pages revalidated once (P5 (4))', async () => {
    asSA();
    kitsSvc.setTierActive
      .mockResolvedValueOnce({ isActive: true, updatedAt: T3, defaultTierId: TIER, kitIsActive: false, replayed: false })
      .mockRejectedValueOnce(new AppError('KIT_TIER_NEEDS_ITEM', 409, 'Add at least one included item and a price first.', { fieldErrors: { lines: ['x'] } }));
    const res = await call('activateKitAction', form({ ...ACTIVATE_FIELDS, tierId: [TIER, TIER2, TIER3], tierUpdatedAt: [T, T2, T3] }));
    expect(kitsSvc.setTierActive).toHaveBeenCalledTimes(2);
    expect(kitsSvc.getKitAdmin).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(res).toEqual({
      error: {
        code: 'KIT_TIER_NEEDS_ITEM',
        message: 'Add at least one included item and a price first.',
        fieldErrors: { lines: ['x'] },
        details: { tierId: TIER2, activatedTierIds: [TIER] },
      },
    });
    expect(revalidated()).toHaveLength(3);
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it('P5 a stale FIRST tier token (CONFLICT) keeps its own details next to tierId; kit pages revalidated once although nothing was activated (P5 (4))', async () => {
    asSA();
    kitsSvc.setTierActive.mockRejectedValueOnce(new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, { updatedAt: T3 }));
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details: { updatedAt: T3, tierId: TIER, activatedTierIds: [] } } });
    expect(kitsSvc.setTierActive).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(revalidated()).toHaveLength(3);
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it('P5 the FIRST tier refused by a guard (not a conflict) → its error, nothing activated, kit pages still revalidated once (P5 (4))', async () => {
    asSA();
    kitsSvc.setTierActive.mockRejectedValueOnce(new AppError('KIT_TIER_NEEDS_ITEM', 409, 'Add at least one included item and a price first.'));
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({
      error: { code: 'KIT_TIER_NEEDS_ITEM', message: 'Add at least one included item and a price first.', details: { tierId: TIER, activatedTierIds: [] } },
    });
    expect(kitsSvc.setTierActive).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(revalidated()).toHaveLength(3);
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  // The tiers as getKitAdmin returns them (only the keys the action may read; AdminTier has more).
  const tierRow = (id: string, isActive: boolean, updatedAt: string) => ({ id, isActive, isDefault: id === TIER, updatedAt });

  it('P5 retry after a lost response: stale kit token, the kit AND every submitted tier already active → success as a replay with tiers [], nothing written', async () => {
    asSA();
    const live = {
      kit: { id: KIT, name: 'Ganapathy Homam Kit', isActive: true, defaultTierId: TIER, updatedAt: T_FRESH },
      tiers: [tierRow(TIER, true, T3), tierRow(TIER2, true, T3), tierRow(TIER3, false, T)],
    };
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValue(live);
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ ok: true, replayed: true, data: { kit: live.kit, replayed: true, tiers: [] } });
    expect(kitsSvc.getKitAdmin).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setTierActive).not.toHaveBeenCalled();
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
  });

  it.each([
    ['one ticked tier still inactive', [tierRow(TIER, true, T3), tierRow(TIER2, false, T3)]],
    ['one ticked tier missing from the read', [tierRow(TIER, true, T3)]],
  ] as const)('P5 stale kit token on an already active kit but %s → CONFLICT before any write, no replay, nothing revalidated', async (_l, tiers) => {
    asSA();
    const live = { kit: { id: KIT, name: 'Ganapathy Homam Kit', isActive: true, defaultTierId: TIER, updatedAt: T_FRESH }, tiers };
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValue(live);
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details: { updatedAt: T_FRESH, activatedTierIds: [] } } });
    expect(kitsSvc.getKitAdmin).toHaveBeenCalledTimes(1);
    expect(kitsSvc.setTierActive).not.toHaveBeenCalled();
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('P5 control: the SAME token on an already active kit is no replay (the tiers are still activated, then the kit)', async () => {
    asSA();
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValue({ kit: { id: KIT, name: 'Ganapathy Homam Kit', isActive: true, defaultTierId: TIER, updatedAt: T }, tiers: [] });
    kitsSvc.setKitActive.mockResolvedValueOnce({ kit: { id: KIT, isActive: true }, replayed: false });
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(kitsSvc.setTierActive).toHaveBeenCalledTimes(2);
    expect(kitsSvc.setKitActive).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ ok: true, replayed: false });
  });

  it('P5 every tier activated but the kit refused (KIT_NEEDS_ACTIVE_TIER) → error with activatedTierIds, no tierId; kit pages revalidated once', async () => {
    asSA();
    kitsSvc.setKitActive.mockRejectedValueOnce(new AppError('KIT_NEEDS_ACTIVE_TIER', 409, 'Activate a tier with at least one included item first.'));
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({
      error: { code: 'KIT_NEEDS_ACTIVE_TIER', message: 'Activate a tier with at least one included item first.', details: { activatedTierIds: [TIER, TIER2] } },
    });
    expect(kitsSvc.setKitActive.mock.calls).toEqual([[client, KIT, true, T_FRESH]]);
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it('P5 the kit disappears between the tiers and the re-read → NOT_FOUND with every activated id; kit pages revalidated', async () => {
    asSA();
    kitsSvc.getKitAdmin.mockReset();
    kitsSvc.getKitAdmin.mockResolvedValueOnce(kitRead(T)).mockResolvedValueOnce(null);
    const res = await call('activateKitAction', form(ACTIVATE_FIELDS));
    expect(res).toEqual({ error: { code: 'NOT_FOUND', message: messages.api.errors.notFound, details: { activatedTierIds: [TIER, TIER2] } } });
    expect(kitsSvc.setKitActive).not.toHaveBeenCalled();
    expect([...revalidated()].sort()).toEqual([K, `${K}/${KIT}`, PC].sort());
  });

  it.each([
    ['different lengths', { tierId: [TIER, TIER2], tierUpdatedAt: [T2] }],
    ['a tier id that is not a uuid', { tierId: ['x'], tierUpdatedAt: [T2] }],
    ['a bad tier token', { tierId: [TIER], tierUpdatedAt: ['yesterday'] }],
    ['21 tiers', { tierId: Array.from({ length: 21 }, (_, i) => `a4b00000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`), tierUpdatedAt: Array.from({ length: 21 }, () => T) }],
  ] as const)('P5 %s → VALIDATION_FAILED on tiers, nothing called (not even the token read)', async (_l, patch) => {
    asSA();
    const res = await call('activateKitAction', form({ ...ACTIVATE_FIELDS, ...(patch as unknown as Fields) }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(fieldKeys(res)).toContain('tiers');
    expect(allServiceCalls()).toBe(0);
  });

  it('P5 a missing kit token → VALIDATION_FAILED on expectedUpdatedAt, nothing called', async () => {
    asSA();
    const res = await call('activateKitAction', form(without(ACTIVATE_FIELDS, 'expectedUpdatedAt')));
    expect(fieldKeys(res)).toContain('expectedUpdatedAt');
    expect(allServiceCalls()).toBe(0);
  });
});

// =========================================================================================== results, errors, keys

describe('FR-3 / FR-4 results: never throws; replayed passes through; the key is the submitted one', () => {
  it('FR-4 a replayed create returns { ok: true, replayed: true }', async () => {
    asSA();
    kitsSvc.createKit.mockResolvedValueOnce({ kit: { id: KIT }, replayed: true });
    expect(await call('createKitAction', form({ ...KIT_FIELDS, idempotencyKey: KEY }))).toMatchObject({ ok: true, replayed: true });
  });

  it('FR-4 a failed create keeps the key: the retry of the same form sends the same key (the service derives the same id)', async () => {
    asSA();
    kitsSvc.createPoojaType.mockRejectedValueOnce(new Error('network reset'));
    const first = await call('createPoojaTypeAction', form({ ...TYPE_FIELDS, idempotencyKey: KEY }));
    expect(first).toEqual({ error: expect.objectContaining({ code: 'INTERNAL' }) });
    await call('createPoojaTypeAction', form({ ...TYPE_FIELDS, idempotencyKey: KEY }));
    expect(kitsSvc.createPoojaType.mock.calls.map((a) => a[3])).toEqual([KEY, KEY]);
  });

  it('FR-4 a refused save keeps the key: the retry carries the same idempotencyKey to saveTier', async () => {
    asSA();
    kitsSvc.saveTier.mockRejectedValueOnce(new AppError('CONFLICT', 409, 'x', { variantIds: [V1] }));
    await call('saveTierAction', form(TIER_FIELDS));
    await call('saveTierAction', form(TIER_FIELDS));
    expect(kitsSvc.saveTier.mock.calls.map((a) => (a[2] as { idempotencyKey: string }).idempotencyKey)).toEqual([KEY, KEY]);
  });

  it.each(['createPoojaTypeAction', 'createPoojaAction', 'createKitAction', 'saveTierAction', 'createKitImageUploadAction'])(
    'FR-4 %s without an idempotencyKey → VALIDATION_FAILED on idempotencyKey (the action never makes one)',
    async (name) => {
      asSA();
      const c = CASES.find((x) => x.action === name) as Case;
      const res = await call(name, form(without(c.fields, 'idempotencyKey')));
      expect(fieldKeys(res)).toContain('idempotencyKey');
      expect(allServiceCalls()).toBe(0);
    },
  );

  it('§3 a Postgres error from the service goes through the §3 table (kits_slug_key → SLUG_TAKEN on slug), raw text never returned', async () => {
    asSA();
    kitsSvc.createKit.mockRejectedValueOnce({ code: '23505', message: 'duplicate key value violates unique constraint "kits_slug_key"', details: 'Key (slug)=(ganapathy-homam-kit) already exists.', hint: null });
    const res = await call('createKitAction', form({ ...KIT_FIELDS, idempotencyKey: KEY }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'SLUG_TAKEN', fieldErrors: { slug: [expect.any(String)] } }) });
    expect(JSON.stringify(res)).not.toContain('already exists');
  });

  it.each([...CASES.map((c) => [c.action, c] as const)])('FR-3 %s never throws: an unexpected error → INTERNAL with a request id, nothing revalidated', async (_n, c) => {
    asSA();
    c.svc[c.fn]?.mockRejectedValueOnce(new Error('boom: secret detail'));
    const res = await call(c.action, form(c.fields));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'INTERNAL', message: messages.api.errors.internal }) });
    expect(JSON.stringify(res)).not.toContain('secret detail');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
