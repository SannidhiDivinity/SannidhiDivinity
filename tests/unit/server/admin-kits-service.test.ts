// 04a step 13 — admin kit services (spec Part A AC-1–AC-5, AC-11, AC-13, AC-15, AC-16, FR-1, FR-2, FR-4, FR-5, FR-6,
// §3, §5.1, §5.2; plan step 13, P5; Part C rows AC-1–AC-5, AC-11, AC-13, AC-15, AC-16, FR-2). The SQL is proven by
// pgTAP 37–42; this file pins the service ↔ table / function contract. Fake: tests/fixtures/fake-admin-db.ts (04a kit
// tables added; rpc answers scripted per test; every table call recorded in fake.calls, every rpc in fake.rpcCalls).
//
// Contract ('@/server/services/admin-kits', `import 'server-only'`; every function takes the caller's user-scoped Db
// (FR-1); services THROW AppError (rpc / PostgREST errors through fromAdminPostgrest, so the §3 rows apply); numbers
// (prices, totals, statuses, availability) come ONLY from rpc rows, never computed in TypeScript (AC-6, FR-6)).
// Inputs are the OUTPUT of the step-11 Zod schemas (§5.1): rupees already paise, percent already basis points.
//
// Pooja types (AC-1) — table pooja_types via 03a createIdempotent / updateWithToken (admin-write.ts):
//   AdminPoojaType = { id, slug, name, nameTa, sortOrder, isActive, updatedAt }   (updatedAt = the row string verbatim)
//   listPoojaTypesAdmin(db): Promise<(AdminPoojaType & { poojaCount: number })[]>
//     ONE select on pooja_types (embedded poojas count; no other call), inactive included, ordered sort_order, name;
//     poojaCount counts every pooja of the type, active or not.
//   createPoojaType(db, userId, input: PoojaTypeInput, key): Promise<{ poojaType: AdminPoojaType; replayed }>
//     id = idFromKey(userId, key); inserted row = exactly { id, name, name_ta, slug, sort_order } (never is_active:
//     new rows start inactive, AC-1); compare keys = those four (same values → replayed; others → IDEMPOTENCY_CONFLICT).
//   updatePoojaType(db, id, input, expectedUpdatedAt) → { poojaType, replayed }: patch exactly { name, name_ta, slug,
//     sort_order }, token sent verbatim; CONFLICT details.current = { name, nameTa, slug, sortOrder, isActive }.
//   setPoojaTypeActive(db, id, active, expectedUpdatedAt) → { poojaType, replayed }: patch exactly { is_active }.
// Poojas (AC-2) — table poojas, same helpers:
//   AdminPooja = { id, poojaTypeId, slug, name, nameTa, description, imagePath, sortOrder, isActive, updatedAt }
//   listPoojasAdmin(db): Promise<(AdminPooja & { typeName: string | null; kitCount: number; activeKitCount: number })[]>
//     ONE select on poojas (embedded type name and kits), inactive included, ordered sort_order, name.
//   getPoojaAdmin(db, id): Promise<AdminPooja | null>   ONE select; malformed id → AppError NOT_FOUND with no call.
//   createPooja(db, userId, input: PoojaInput, key) → { pooja, replayed }: row exactly { id, pooja_type_id, name,
//     name_ta, slug, description, sort_order }.
//   updatePooja(db, id, input, T) → { pooja, replayed }: patch exactly { pooja_type_id, name, name_ta, slug,
//     description, sort_order }; CONFLICT current = { poojaTypeId, name, nameTa, slug, description, sortOrder, isActive }.
//   setPoojaActive(db, id, active, T) → { pooja, replayed }: patch { is_active } (no prerequisite: a pooja without kits
//     may be active, AC-2).
// Kits (AC-3) — table kits, same helpers:
//   AdminKit = { id, poojaId, slug, name, nameTa, description, imagePath, sortOrder, isActive, defaultTierId,
//     popularTierId, updatedAt }
//   createKit(db, userId, input: KitInput, key) → { kit, replayed }: row exactly { id, pooja_id, name, name_ta, slug,
//     description, sort_order, default_tier_id }.
//   updateKit(db, id, input, T) → { kit, replayed }: patch exactly { pooja_id, name, name_ta, slug, description,
//     sort_order, default_tier_id } (never is_active, never popular_tier_id: Popular is set by save_kit_tier, AC-9);
//     CONFLICT current = { poojaId, name, nameTa, slug, description, sortOrder, defaultTierId, isActive }.
//   setKitActive(db, id, active, T) → { kit, replayed }: patch { is_active }; the kits_guard trigger decides (AC-10 c).
//   listKitsAdmin(db, q: KitListQuery): Promise<{ items: AdminKitRow[]; total: number }>
//     ONE rpc('admin_kits', { p_q: q.q ?? null, p_active: status active → true / inactive → false / absent → null,
//       p_pooja_id: q.pooja when a uuid else null, p_without_pooja: q.pooja === 'none', p_limit: 25,
//       p_offset: (page − 1) × 25 }) — exactly these six args; no table access; total = total_count of the first row
//       (0 when none; no past-last re-read, as 03a listProductsAdmin).
//     AdminKitRow = { id ← kit_id, slug, name, nameTa, poojaId, poojaName, isActive, imagePath, tierCount,
//       activeTierCount, minPricePaise, maxPricePaise, defaultTierName, defaultStockStatus, attentionCount, updatedAt }
//   getKitAdmin(db, id): Promise<{ kit: AdminKit; tiers: AdminTier[] } | null>
//     kits row (ONE select) then ONE rpc('admin_kit_tiers', { p_kit_id }) (FR-2); unknown / unreadable kit → null and
//     no rpc; malformed id → NOT_FOUND with no call.
// Tiers (AC-4, AC-5, AC-10, AC-11):
//   AdminTier = camelCase of every admin_kit_tiers column, tier_id → id: { id, slug, name, nameTa, description,
//     sortOrder, isActive, isDefault, isPopular, pricingMode, fixedPricePaise, discountType, discountValue,
//     includedCount, optionalCount, itemsTotalPaise, mrpTotalPaise, pricePaise, savingPaise, discountBp, priceCheck,
//     availableKits, limitingSku, stockStatus, updatedAt }   (function order kept)
//   AdminTierLine = camelCase of every admin_kit_tier_lines column, component_id → id: { id, variantId, sku,
//     variantLabel, productId, productName, productNameTa, role, quantity, sortOrder, pricePaise, mrpPaise,
//     lineTotalPaise, sharePaise, onHand, reserved, available, lowStockThreshold, lineStatus, variantIsActive,
//     productIsActive }
//   getTierAdmin(db, kitId, tierId): Promise<{ kit: AdminKit; tiers: AdminTier[]; tier: AdminTier;
//     lines: AdminTierLine[] } | null>   (OPEN in the spec: §5.2 names getTierAdmin(db, tierId), but admin_kit_tiers
//     takes the kit id; the route has both ids.) Exactly: kits row, rpc admin_kit_tiers { p_kit_id }, rpc
//     admin_kit_tier_lines { p_tier_id } — ≤ 3 round trips (FR-2). Kit unknown → null (no rpc); tierId not among the
//     kit's tiers → null (no lines call). The tier editor's `?copy=` source uses the same call with the source tier.
//   saveTier(db, userId, input: TierInput & { tierId: string | null })
//     : Promise<{ tierId; updatedAt; pricePaise; itemsTotalPaise; mrpTotalPaise; priceCheck; replayed }>
//     ONE rpc('save_kit_tier', exactly { p_tier_id: input.tierId ?? idFromKey(userId, input.idempotencyKey),
//       p_kit_id, p_expected_updated_at: input.expectedUpdatedAt (verbatim, null for a new tier), p_slug, p_name,
//       p_name_ta, p_description, p_sort_order, p_is_popular, p_pricing_mode, p_fixed_price_paise, p_discount_type,
//       p_discount_value, p_lines }) and no table access. Pricing (toDbPricing): fixed → ('fixed', price, 'none', 0);
//       calculated → ('calculated', null, type, value or 0). Lines (toDbLines), order kept:
//       { variant_id, role, quantity, price_paise: seenPricePaise, mrp_paise: seenMrpPaise }.
//     A non-null malformed token → VALIDATION_FAILED with no rpc. Result fields from the returned row only.
//   setTierActive(db, input: TierActiveInput): Promise<{ isActive; updatedAt; defaultTierId; kitIsActive; replayed }>
//     malformed token → VALIDATION_FAILED, no rpc; else ONE rpc('set_kit_tier_active', exactly { p_tier_id, p_active,
//     p_expected_updated_at }).
//   previewTier(db, tierId: string | null, pricing: KitPricing, lines: KitLine[]): Promise<TierQuote>
//     ONE rpc('admin_kit_tier_preview', exactly { p_tier_id: tierId, the four pricing args, p_lines }) and nothing else
//     (AC-11 writes nothing). TierQuote = { includedCount, optionalCount, itemsTotalPaise, mrpTotalPaise, pricePaise,
//     savingPaise, discountBp, priceCheck, availableKits, stockStatus } = the first row, as is. No row → throws.
// Price check (AC-13, AC-15):
//   listPriceCheck(db, q: PriceCheckQuery): Promise<{ items: PriceCheckRow[]; total: number }>
//     ONE rpc('admin_kit_price_check', exactly { p_status: q.show ?? null, p_limit: 25, p_offset: (page − 1) × 25 });
//     PriceCheckRow = { kitId, kitName, kitIsActive, tierId, tierName, tierIsActive, pricingMode, pricePaise,
//     itemsTotalPaise, mrpTotalPaise, discountBp, priceCheck, limitBp } in the function's order.
//   getKitDiscountLimit(db): Promise<{ limitBp: number; updatedAt: string }>   ONE select on store_settings.
//   setKitDiscountLimit(db, input: KitDiscountLimitInput): Promise<{ limitBp; updatedAt; replayed }>
//     reads the single store_settings row's id, then updateWithToken('store_settings', id,
//     { kit_discount_warn_bp: input.limit }, input.expectedUpdatedAt); CONFLICT current = { limitBp }.
// Usage and item search (AC-16, Part B §10.2):
//   kitUsage(db, variantIds: string[]): Promise<Map<string, KitUsage[]>>
//     no ids → empty Map with no rpc; > 500 DISTINCT ids → AppError VALIDATION_FAILED with no rpc (03b cap);
//     else ONE rpc('admin_kit_usage', { p_variant_ids: distinct ids, first-seen order }). Keys = variant ids that have
//     at least one row; KitUsage = { kitId, kitName, kitIsActive, tierId, tierName, tierIsActive, role, pricingMode }
//     in the function's order.
//   searchKitVariants(db, q: string, limit = 10): Promise<KitVariantHit[]>
//     ONE rpc('admin_kit_variant_search', { p_q: q, p_limit: limit }); KitVariantHit = { variantId, sku, label,
//     labelTa, productId, productName, productNameTa, pricePaise, mrpPaise, variantIsActive, productIsActive,
//     stockStatus }.
// Error rows this file relies on from step 11 (errors.ts §3): KIT_TIER_CHANGED → CONFLICT { updatedAt };
// PRICES_CHANGED → CONFLICT { variantIds }; KIT_PRICE_ABOVE_MRP; KIT_NEEDS_ACTIVE_DEFAULT_TIER → KIT_NEEDS_ACTIVE_TIER;
// VARIANT_UNAVAILABLE; pooja_types_slug_key / kits_slug_key → SLUG_TAKEN; kits_default_tier_fk → VALIDATION_FAILED.
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import {
  createFakeAdminDb,
  err,
  kit,
  kitTier,
  ok,
  pgError,
  pooja,
  poojaType,
  profileRow,
  storeSettings,
  type Caller,
  type FakeAdminDb,
  type Row,
  type Tables,
} from '../../fixtures/fake-admin-db';

vi.mock('server-only', () => ({}));

const svc = (await import('@/server/services/admin-kits')) as unknown as Record<string, unknown>;
const { AppError } = await import('@/server/http/errors');
const { idFromKey } = await import('@/server/http/idempotency');
const { toActionError } = await import('@/app/admin/_shared/action-result');

type Fn = (...a: unknown[]) => Promise<unknown>;
const call = (name: string): Fn => {
  const f = svc[name];
  if (typeof f !== 'function') throw new Error(`missing export ${name}`);
  return f as Fn;
};
type AnyAppError = InstanceType<typeof AppError>;

// ---------------------------------------------------------------- principals, ids, helpers

const SA_ID = '10000000-0000-4000-8000-000000000001';
const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
const SA2_ID = '10000000-0000-4000-8000-000000000002';
const SA2_EMAIL = 'e2e-store-admin-b@sannidhi.test';
const SA: Caller = { userId: SA_ID, roles: ['store_admin'] };
const SA2: Caller = { userId: SA2_ID, roles: ['store_admin'] };
const IO: Caller = { userId: '10000000-0000-4000-8000-000000000003', roles: ['inventory_operator'] };
const KEY = '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c01';
const MISSING = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const T = '2026-12-23T10:00:01.000123+00:00';
const KIT_ID = 'a4a00000-0000-4000-8000-000000000001';
const TIER_ID = 'a4b00000-0000-4000-8000-000000000001';
const TIER2_ID = 'a4b00000-0000-4000-8000-000000000002';
const V = (i: number) => `f4a00000-0000-4000-8000-${String(i).padStart(12, '0')}`;

function setup(seed: Partial<Tables> = {}, caller: Caller = SA) {
  const profiles = [profileRow(SA_ID, SA_EMAIL), profileRow(SA2_ID, SA2_EMAIL), ...(seed.profiles ?? [])];
  const fake = createFakeAdminDb({ ...seed, profiles }, { caller });
  return { fake, db: fake.client as unknown as Db };
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}
async function appError(p: Promise<unknown>): Promise<AnyAppError> {
  const e = await caught(p);
  expect(e, `expected AppError, got ${String(e)}`).toBeInstanceOf(AppError);
  return e as AnyAppError;
}

const tableCalls = (fake: FakeAdminDb, table?: string) => fake.calls.filter((c) => !table || c.table === table);
const writesTo = (fake: FakeAdminDb, table: string) => fake.writes(table);
function tokensSent(fake: FakeAdminDb, table: string): unknown[] {
  return fake.calls
    .filter((c) => c.table === table && c.op === 'update')
    .flatMap((c) => c.filters.filter(([, col]) => col === 'updated_at').map(([, , v]) => v));
}
const rpcs = (fake: FakeAdminDb, fn?: string) => fake.rpcCalls.filter((c) => !fn || c.fn === fn);

// ---------------------------------------------------------------- rpc row builders (function column names)

function kitsRpcRow(over: Row = {}): Row {
  return {
    kit_id: KIT_ID,
    slug: 'ganapathy-homam-kit',
    name: 'Ganapathy Homam Kit',
    name_ta: 'கணபதி ஹோம கிட்',
    pooja_id: 'a4c00000-0000-4000-8000-000000000001',
    pooja_name: 'Ganapathy Homam',
    is_active: true,
    image_path: 'fixtures/lotus.svg',
    tier_count: 3,
    active_tier_count: 2,
    min_price_paise: 24_400,
    max_price_paise: 119_500,
    default_tier_name: 'Standard',
    default_stock_status: 'in_stock',
    attention_count: 1,
    updated_at: '2026-12-23T09:00:00.5+00:00',
    total_count: 31,
    ...over,
  };
}
function tierRpcRow(over: Row = {}): Row {
  return {
    tier_id: TIER_ID,
    slug: 'standard',
    name: 'Standard',
    name_ta: 'நிலையான',
    description: 'Everything for the homam',
    sort_order: 20,
    is_active: true,
    is_default: true,
    is_popular: true,
    pricing_mode: 'calculated',
    fixed_price_paise: null,
    discount_type: 'percent',
    discount_value: 1000,
    included_count: 12,
    optional_count: 2,
    items_total_paise: 79_500,
    mrp_total_paise: 92_200,
    price_paise: 71_600,
    saving_paise: 7_900,
    discount_bp: 993,
    price_check: 'ok',
    available_kits: 30,
    limiting_sku: 'SAM-COPRA-2PC',
    stock_status: 'in_stock',
    updated_at: '2026-12-23T09:00:01.25+00:00',
    ...over,
  };
}
const TIER_DTO = (over: Row = {}): Row => ({
  id: TIER_ID,
  slug: 'standard',
  name: 'Standard',
  nameTa: 'நிலையான',
  description: 'Everything for the homam',
  sortOrder: 20,
  isActive: true,
  isDefault: true,
  isPopular: true,
  pricingMode: 'calculated',
  fixedPricePaise: null,
  discountType: 'percent',
  discountValue: 1000,
  includedCount: 12,
  optionalCount: 2,
  itemsTotalPaise: 79_500,
  mrpTotalPaise: 92_200,
  pricePaise: 71_600,
  savingPaise: 7_900,
  discountBp: 993,
  priceCheck: 'ok',
  availableKits: 30,
  limitingSku: 'SAM-COPRA-2PC',
  stockStatus: 'in_stock',
  updatedAt: '2026-12-23T09:00:01.25+00:00',
  ...over,
});
function lineRpcRow(over: Row = {}): Row {
  return {
    component_id: 'a4d00000-0000-4000-8000-000000000001',
    variant_id: V(1),
    sku: 'SAM-CAMPHOR-10G',
    variant_label: '10 g',
    product_id: 'a4e00000-0000-4000-8000-000000000001',
    product_name: 'Camphor tablets',
    product_name_ta: 'கற்பூரம்',
    role: 'included',
    quantity: 2,
    sort_order: 10,
    price_paise: 4_500,
    mrp_paise: 5_000,
    line_total_paise: 9_000,
    share_paise: 8_100,
    on_hand: 40,
    reserved: 3,
    available: 37,
    low_stock_threshold: 5,
    line_status: 'in_stock',
    variant_is_active: true,
    product_is_active: true,
    ...over,
  };
}
const LINE_DTO = (over: Row = {}): Row => ({
  id: 'a4d00000-0000-4000-8000-000000000001',
  variantId: V(1),
  sku: 'SAM-CAMPHOR-10G',
  variantLabel: '10 g',
  productId: 'a4e00000-0000-4000-8000-000000000001',
  productName: 'Camphor tablets',
  productNameTa: 'கற்பூரம்',
  role: 'included',
  quantity: 2,
  sortOrder: 10,
  pricePaise: 4_500,
  mrpPaise: 5_000,
  lineTotalPaise: 9_000,
  sharePaise: 8_100,
  onHand: 40,
  reserved: 3,
  available: 37,
  lowStockThreshold: 5,
  lineStatus: 'in_stock',
  variantIsActive: true,
  productIsActive: true,
  ...over,
});
const QUOTE_ROW = {
  included_count: 3,
  optional_count: 1,
  items_total_paise: 51_900,
  mrp_total_paise: 60_000,
  price_paise: 41_900,
  saving_paise: 10_000,
  discount_bp: 1927,
  price_check: 'discount_over_limit',
  available_kits: 4,
  stock_status: 'low_stock',
};
const QUOTE_DTO = {
  includedCount: 3,
  optionalCount: 1,
  itemsTotalPaise: 51_900,
  mrpTotalPaise: 60_000,
  pricePaise: 41_900,
  savingPaise: 10_000,
  discountBp: 1927,
  priceCheck: 'discount_over_limit',
  availableKits: 4,
  stockStatus: 'low_stock',
};

// ---------------------------------------------------------------- parsed inputs (§5.1 schema OUTPUT shapes)

const TYPE_INPUT = { name: 'Homam', nameTa: 'ஹோமம்', slug: 'homam', sortOrder: 10 };
const POOJA_INPUT = (poojaTypeId: string | null) => ({
  poojaTypeId,
  name: 'Ganapathy Homam',
  nameTa: null,
  slug: 'ganapathy-homam',
  description: 'For new beginnings.',
  sortOrder: 0,
});
const KIT_INPUT = (over: Row = {}) => ({
  poojaId: null,
  name: 'Ganapathy Homam Kit',
  nameTa: 'கணபதி ஹோம கிட்',
  slug: 'ganapathy-homam-kit',
  description: null,
  sortOrder: 10,
  defaultTierId: null,
  ...over,
});
const LINES = [
  { variantId: V(3), role: 'included', quantity: 2, seenPricePaise: 4_500, seenMrpPaise: 5_000 },
  { variantId: V(1), role: 'included', quantity: 1, seenPricePaise: 12_000, seenMrpPaise: 12_000 },
  { variantId: V(3), role: 'optional', quantity: 1, seenPricePaise: 4_500, seenMrpPaise: 5_000 },
];
const DB_LINES = [
  { variant_id: V(3), role: 'included', quantity: 2, price_paise: 4_500, mrp_paise: 5_000 },
  { variant_id: V(1), role: 'included', quantity: 1, price_paise: 12_000, mrp_paise: 12_000 },
  { variant_id: V(3), role: 'optional', quantity: 1, price_paise: 4_500, mrp_paise: 5_000 },
];
const TIER_INPUT = (over: Row = {}) => ({
  kitId: KIT_ID,
  name: 'Standard',
  nameTa: null,
  slug: 'standard',
  description: null,
  sortOrder: 20,
  isPopular: true,
  pricing: { mode: 'calculated', discount: { type: 'percent', value: 1250 } },
  lines: LINES,
  expectedUpdatedAt: null,
  idempotencyKey: KEY,
  tierId: null,
  ...over,
});
const SAVE_ROW = (over: Row = {}): Row => ({
  tier_id: idFromKey(SA_ID, KEY),
  updated_at: '2026-12-23T10:05:00.000001+00:00',
  price_paise: 15_100,
  items_total_paise: 15_150,
  mrp_total_paise: 17_000,
  price_check: 'ok',
  replayed: false,
  ...over,
});

// =========================================================================================== module shape

const EXPORTS = [
  'listPoojaTypesAdmin', 'createPoojaType', 'updatePoojaType', 'setPoojaTypeActive',
  'listPoojasAdmin', 'getPoojaAdmin', 'createPooja', 'updatePooja', 'setPoojaActive',
  'listKitsAdmin', 'getKitAdmin', 'createKit', 'updateKit', 'setKitActive',
  'getTierAdmin', 'saveTier', 'setTierActive', 'previewTier',
  'listPriceCheck', 'getKitDiscountLimit', 'setKitDiscountLimit', 'kitUsage', 'searchKitVariants',
] as const;

describe('§5.2 admin-kits service module', () => {
  it.each(EXPORTS)('§5.2 exports %s', (name) => {
    expect(typeof svc[name]).toBe('function');
  });
});

// =========================================================================================== AC-1 pooja types

describe('AC-1 pooja types: idempotent create, token update, activation (03a helpers)', () => {
  it('AC-1 / FR-4 create: id = idFromKey(userId, key), row exactly { id, name, name_ta, slug, sort_order }, starts inactive', async () => {
    const { fake, db } = setup();
    const out = (await call('createPoojaType')(db, SA_ID, TYPE_INPUT, KEY)) as { poojaType: Row; replayed: boolean };
    const id = idFromKey(SA_ID, KEY);
    const inserts = writesTo(fake, 'pooja_types');
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.payload).toEqual({ id, name: 'Homam', name_ta: 'ஹோமம்', slug: 'homam', sort_order: 10 });
    const row = fake.row('pooja_types', id) as Row;
    expect(out).toEqual({
      poojaType: { id, slug: 'homam', name: 'Homam', nameTa: 'ஹோமம்', sortOrder: 10, isActive: false, updatedAt: row.updated_at },
      replayed: false,
    });
  });

  it('AC-1 / FR-4 the same key and values again → replayed, still one row, no second write', async () => {
    const { fake, db } = setup();
    await call('createPoojaType')(db, SA_ID, TYPE_INPUT, KEY);
    const again = (await call('createPoojaType')(db, SA_ID, TYPE_INPUT, KEY)) as { replayed: boolean };
    expect(again.replayed).toBe(true);
    expect(fake.tables.pooja_types).toHaveLength(1);
  });

  it('AC-1 / FR-4 the same key with other values → IDEMPOTENCY_CONFLICT, row unchanged', async () => {
    const { fake, db } = setup();
    await call('createPoojaType')(db, SA_ID, TYPE_INPUT, KEY);
    const before = structuredClone(fake.tables.pooja_types);
    const e = await appError(call('createPoojaType')(db, SA_ID, { ...TYPE_INPUT, name: 'Vratam' }, KEY));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(fake.tables.pooja_types).toEqual(before);
  });

  it('§3 another type already uses the slug → SLUG_TAKEN on field slug', async () => {
    const { db } = setup({ pooja_types: [poojaType({ slug: 'homam' })] });
    const e = toActionError(await caught(call('createPoojaType')(db, SA_ID, TYPE_INPUT, KEY)));
    expect(e.code).toBe('SLUG_TAKEN');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['slug']);
  });

  it('AC-1 / FR-5 update: patch exactly { name, name_ta, slug, sort_order }, token sent verbatim', async () => {
    const t = poojaType({ is_active: true });
    const { fake, db } = setup({ pooja_types: [t] });
    const out = (await call('updatePoojaType')(db, t.id, TYPE_INPUT, t.updated_at)) as { poojaType: Row; replayed: boolean };
    const upd = fake.calls.filter((c) => c.table === 'pooja_types' && c.op === 'update');
    expect(upd).toHaveLength(1);
    expect(upd[0]?.payload).toEqual({ name: 'Homam', name_ta: 'ஹோமம்', slug: 'homam', sort_order: 10 });
    expect(tokensSent(fake, 'pooja_types')).toEqual([t.updated_at]);
    expect(out.replayed).toBe(false);
    expect(out.poojaType).toMatchObject({ id: t.id, name: 'Homam', isActive: true, updatedAt: fake.row('pooja_types', t.id as string)?.updated_at });
  });

  it('AC-1 / FR-5 stale token and other values → CONFLICT with current { name, nameTa, slug, sortOrder, isActive }, updatedBy', async () => {
    const t = poojaType({ name: 'Homa', is_active: false });
    const { fake, db } = setup({ pooja_types: [t] });
    await fake.clientAs(SA2).from('pooja_types').update({ name: 'Theirs' }).eq('id', t.id as string);
    const e = await appError(call('updatePoojaType')(db, t.id, TYPE_INPUT, t.updated_at));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({
      current: { name: 'Theirs', nameTa: null, slug: t.slug, sortOrder: 0, isActive: false },
      updatedAt: fake.row('pooja_types', t.id as string)?.updated_at,
      updatedBy: { email: SA2_EMAIL },
    });
  });

  it.each([undefined, 'abc', '2026-12-23'])('AC-1 / FR-5 malformed token %j → VALIDATION_FAILED before any call', async (token) => {
    const t = poojaType();
    const { fake, db } = setup({ pooja_types: [t] });
    const e = await appError(call('updatePoojaType')(db, t.id, TYPE_INPUT, token));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.calls).toEqual([]);
  });

  it('AC-1 setPoojaTypeActive: patch exactly { is_active }; the database trigger writes pooja_type.activated, the service no audit', async () => {
    const t = poojaType({ is_active: false });
    const { fake, db } = setup({ pooja_types: [t] });
    const out = (await call('setPoojaTypeActive')(db, t.id, true, t.updated_at)) as { poojaType: Row };
    const upd = fake.calls.filter((c) => c.table === 'pooja_types' && c.op === 'update');
    expect(upd.map((c) => c.payload)).toEqual([{ is_active: true }]);
    expect(out.poojaType.isActive).toBe(true);
    expect(fake.tables.audit_log.map((a) => a.action)).toEqual(['pooja_type.activated']);
    expect(writesTo(fake, 'audit_log')).toEqual([]);
  });

  it('AC-1 / FR-2 listPoojaTypesAdmin: ONE select, inactive included, ordered sort_order then name, poojaCount over all poojas', async () => {
    const homam = poojaType({ slug: 'homam', name: 'Homam', sort_order: 10, is_active: true });
    const vratam = poojaType({ slug: 'vratam', name: 'Vratam', sort_order: 10, is_active: true });
    const house = poojaType({ slug: 'house', name: 'House pooja', sort_order: 0, is_active: false, name_ta: 'வீட்டு பூஜை' });
    const poojas = [
      pooja({ pooja_type_id: homam.id, is_active: true }),
      pooja({ pooja_type_id: homam.id, is_active: false }),
      pooja({ pooja_type_id: vratam.id, is_active: true }),
      pooja({ pooja_type_id: null, is_active: true }),
    ];
    const { fake, db } = setup({ pooja_types: [vratam, homam, house], poojas });
    const out = (await call('listPoojaTypesAdmin')(db)) as Row[];
    expect(tableCalls(fake)).toHaveLength(1);
    expect(tableCalls(fake)[0]?.table).toBe('pooja_types');
    expect(fake.rpcCalls).toEqual([]);
    expect(out).toEqual([
      { id: house.id, slug: 'house', name: 'House pooja', nameTa: 'வீட்டு பூஜை', sortOrder: 0, isActive: false, updatedAt: house.updated_at, poojaCount: 0 },
      { id: homam.id, slug: 'homam', name: 'Homam', nameTa: null, sortOrder: 10, isActive: true, updatedAt: homam.updated_at, poojaCount: 2 },
      { id: vratam.id, slug: 'vratam', name: 'Vratam', nameTa: null, sortOrder: 10, isActive: true, updatedAt: vratam.updated_at, poojaCount: 1 },
    ]);
  });

  it('AC-27 inventory_operator reads no pooja types (RLS): [] and no error', async () => {
    const { db } = setup({ pooja_types: [poojaType()] }, IO);
    await expect(call('listPoojaTypesAdmin')(db)).resolves.toEqual([]);
  });
});

// =========================================================================================== AC-2 poojas

describe('AC-2 poojas: create inactive, edit with token, activate without prerequisites', () => {
  it('AC-2 / FR-4 create: row exactly { id, pooja_type_id, name, name_ta, slug, description, sort_order }, AdminPooja returned', async () => {
    const type = poojaType({ is_active: false });
    const { fake, db } = setup({ pooja_types: [type] });
    const id = idFromKey(SA_ID, KEY);
    const out = (await call('createPooja')(db, SA_ID, POOJA_INPUT(type.id as string), KEY)) as { pooja: Row; replayed: boolean };
    expect(writesTo(fake, 'poojas').map((c) => c.payload)).toEqual([
      { id, pooja_type_id: type.id, name: 'Ganapathy Homam', name_ta: null, slug: 'ganapathy-homam', description: 'For new beginnings.', sort_order: 0 },
    ]);
    expect(out).toEqual({
      pooja: {
        id,
        poojaTypeId: type.id,
        slug: 'ganapathy-homam',
        name: 'Ganapathy Homam',
        nameTa: null,
        description: 'For new beginnings.',
        imagePath: null,
        sortOrder: 0,
        isActive: false,
        updatedAt: fake.row('poojas', id)?.updated_at,
      },
      replayed: false,
    });
  });

  it('AC-2 / FR-5 update: patch exactly the six fields, token verbatim; stale → CONFLICT with the pooja current values', async () => {
    const p = pooja({ name: 'Old', description: 'Old text', is_active: true });
    const { fake, db } = setup({ poojas: [p] });
    await call('updatePooja')(db, p.id, POOJA_INPUT(null), p.updated_at);
    const upd = fake.calls.filter((c) => c.table === 'poojas' && c.op === 'update');
    expect(upd[0]?.payload).toEqual({ pooja_type_id: null, name: 'Ganapathy Homam', name_ta: null, slug: 'ganapathy-homam', description: 'For new beginnings.', sort_order: 0 });
    expect(tokensSent(fake, 'poojas')).toEqual([p.updated_at]);

    const e = await appError(call('updatePooja')(db, p.id, { ...POOJA_INPUT(null), name: 'Mine' }, p.updated_at));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { current: unknown }).current).toEqual({
      poojaTypeId: null,
      name: 'Ganapathy Homam',
      nameTa: null,
      slug: 'ganapathy-homam',
      description: 'For new beginnings.',
      sortOrder: 0,
      isActive: true,
    });
  });

  it('AC-2 a pooja with no kits can be activated; patch exactly { is_active }; pooja.activated by the trigger', async () => {
    const p = pooja({ is_active: false });
    const { fake, db } = setup({ poojas: [p] });
    const out = (await call('setPoojaActive')(db, p.id, true, p.updated_at)) as { pooja: Row; replayed: boolean };
    expect(fake.calls.filter((c) => c.op === 'update').map((c) => c.payload)).toEqual([{ is_active: true }]);
    expect(out.pooja.isActive).toBe(true);
    expect(fake.tables.audit_log.map((a) => a.action)).toEqual(['pooja.activated']);
  });

  it('AC-2 / FR-2 listPoojasAdmin: ONE select, inactive included, sort_order then name, type name and kit counts', async () => {
    const homam = poojaType({ name: 'Homam', is_active: true });
    const a = pooja({ name: 'Varalakshmi Vratam', sort_order: 5, is_active: false });
    const b = pooja({ name: 'Ganapathy Homam', sort_order: 5, pooja_type_id: homam.id, is_active: true, image_path: 'fixtures/lotus.svg' });
    const c = pooja({ name: 'Aavani Avittam', sort_order: 9, is_active: true });
    const kits = [kit({ pooja_id: b.id, is_active: false }), kit({ pooja_id: b.id }), kit({ pooja_id: c.id })];
    const activeTier = kitTier(kits[1]?.id as string, { is_active: true });
    (kits[1] as Row).default_tier_id = activeTier.id;
    (kits[1] as Row).is_active = true;
    const { fake, db } = setup({ pooja_types: [homam], poojas: [c, a, b], kits, kit_tiers: [activeTier] });
    const out = (await call('listPoojasAdmin')(db)) as Row[];
    expect(tableCalls(fake)).toHaveLength(1);
    expect(tableCalls(fake)[0]?.table).toBe('poojas');
    expect(out.map((r) => r.name)).toEqual(['Ganapathy Homam', 'Varalakshmi Vratam', 'Aavani Avittam']);
    expect(out[0]).toEqual({
      id: b.id,
      poojaTypeId: homam.id,
      slug: b.slug,
      name: 'Ganapathy Homam',
      nameTa: null,
      description: null,
      imagePath: 'fixtures/lotus.svg',
      sortOrder: 5,
      isActive: true,
      updatedAt: b.updated_at,
      typeName: 'Homam',
      kitCount: 2,
      activeKitCount: 1,
    });
    expect(out[1]).toMatchObject({ typeName: null, kitCount: 0, activeKitCount: 0 });
    expect(out[2]).toMatchObject({ kitCount: 1, activeKitCount: 0 });
  });

  it('AC-2 getPoojaAdmin: the row as AdminPooja; unknown → null; malformed id → NOT_FOUND with no call', async () => {
    const p = pooja({ name_ta: 'கணபதி ஹோமம்' });
    const { fake, db } = setup({ poojas: [p] });
    await expect(call('getPoojaAdmin')(db, p.id)).resolves.toMatchObject({ id: p.id, nameTa: 'கணபதி ஹோமம்', isActive: false });
    await expect(call('getPoojaAdmin')(db, MISSING)).resolves.toBeNull();
    const n = fake.calls.length;
    expect((await appError(call('getPoojaAdmin')(db, 'not-a-uuid'))).code).toBe('NOT_FOUND');
    expect(fake.calls.length).toBe(n);
  });
});

// =========================================================================================== AC-3 kits

describe('AC-3 kits: create inactive, edit (default tier) with token, activation decided by the database', () => {
  it('AC-3 / FR-4 create: row exactly { id, pooja_id, name, name_ta, slug, description, sort_order, default_tier_id }', async () => {
    const { fake, db } = setup();
    const id = idFromKey(SA_ID, KEY);
    const out = (await call('createKit')(db, SA_ID, KIT_INPUT(), KEY)) as { kit: Row; replayed: boolean };
    expect(writesTo(fake, 'kits').map((c) => c.payload)).toEqual([
      { id, pooja_id: null, name: 'Ganapathy Homam Kit', name_ta: 'கணபதி ஹோம கிட்', slug: 'ganapathy-homam-kit', description: null, sort_order: 10, default_tier_id: null },
    ]);
    expect(out).toEqual({
      kit: {
        id,
        poojaId: null,
        slug: 'ganapathy-homam-kit',
        name: 'Ganapathy Homam Kit',
        nameTa: 'கணபதி ஹோம கிட்',
        description: null,
        imagePath: null,
        sortOrder: 10,
        isActive: false,
        defaultTierId: null,
        popularTierId: null,
        updatedAt: fake.row('kits', id)?.updated_at,
      },
      replayed: false,
    });
  });

  it('§3 create with a slug another kit uses → SLUG_TAKEN on slug', async () => {
    const { db } = setup({ kits: [kit({ slug: 'ganapathy-homam-kit' })] });
    const e = toActionError(await caught(call('createKit')(db, SA_ID, KIT_INPUT(), KEY)));
    expect(e.code).toBe('SLUG_TAKEN');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['slug']);
  });

  it('AC-3 update sets "Shown first": patch exactly the seven fields (never is_active / popular_tier_id); kit.updated audited by the trigger', async () => {
    const k = kit({ is_active: false });
    const tier = kitTier(k.id as string, { is_active: true });
    const { fake, db } = setup({ kits: [k], kit_tiers: [tier] });
    const out = (await call('updateKit')(db, k.id, KIT_INPUT({ defaultTierId: tier.id }), k.updated_at)) as { kit: Row };
    const upd = fake.calls.filter((c) => c.table === 'kits' && c.op === 'update');
    expect(upd.map((c) => c.payload)).toEqual([
      { pooja_id: null, name: 'Ganapathy Homam Kit', name_ta: 'கணபதி ஹோம கிட்', slug: 'ganapathy-homam-kit', description: null, sort_order: 10, default_tier_id: tier.id },
    ]);
    expect(tokensSent(fake, 'kits')).toEqual([k.updated_at]);
    expect(out.kit.defaultTierId).toBe(tier.id);
    expect(fake.tables.audit_log.map((a) => a.action)).toEqual(['kit.updated']);
  });

  it('§3 "Shown first" naming a tier of ANOTHER kit → VALIDATION_FAILED on defaultTierId (kits_default_tier_fk), kit unchanged', async () => {
    const k = kit();
    const other = kit();
    const foreign = kitTier(other.id as string, { is_active: true });
    const { fake, db } = setup({ kits: [k, other], kit_tiers: [foreign] });
    const before = structuredClone(fake.row('kits', k.id as string));
    const e = toActionError(await caught(call('updateKit')(db, k.id, KIT_INPUT({ defaultTierId: foreign.id }), k.updated_at)));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(e.fieldErrors ?? {})).toContain('defaultTierId');
    expect(fake.row('kits', k.id as string)).toEqual(before);
  });

  it('AC-3 / FR-5 stale token → CONFLICT with current { poojaId, name, nameTa, slug, description, sortOrder, defaultTierId, isActive }', async () => {
    const k = kit({ name: 'Old kit' });
    const { fake, db } = setup({ kits: [k] });
    await fake.clientAs(SA2).from('kits').update({ name: 'Their kit' }).eq('id', k.id as string);
    const e = await appError(call('updateKit')(db, k.id, KIT_INPUT(), k.updated_at));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toEqual({
      current: { poojaId: null, name: 'Their kit', nameTa: null, slug: k.slug, description: null, sortOrder: 0, defaultTierId: null, isActive: false },
      updatedAt: fake.row('kits', k.id as string)?.updated_at,
      updatedBy: { email: SA2_EMAIL },
    });
  });

  it('AC-10 (c) activating a kit whose default tier is not active → KIT_NEEDS_ACTIVE_TIER, nothing written', async () => {
    const k = kit();
    const tier = kitTier(k.id as string, { is_active: false });
    k.default_tier_id = tier.id;
    const { fake, db } = setup({ kits: [k], kit_tiers: [tier] });
    const before = structuredClone(fake.row('kits', k.id as string));
    const e = await appError(call('setKitActive')(db, k.id, true, k.updated_at));
    expect(e.code).toBe('KIT_NEEDS_ACTIVE_TIER');
    expect(fake.row('kits', k.id as string)).toEqual(before);
    expect(fake.tables.audit_log).toEqual([]);
  });

  it('AC-3 / AC-10 activating a kit with an active default: patch exactly { is_active }, kit.activated by the trigger', async () => {
    const k = kit();
    const tier = kitTier(k.id as string, { is_active: true });
    k.default_tier_id = tier.id;
    const { fake, db } = setup({ kits: [k], kit_tiers: [tier] });
    const out = (await call('setKitActive')(db, k.id, true, k.updated_at)) as { kit: Row; replayed: boolean };
    expect(fake.calls.filter((c) => c.op === 'update').map((c) => c.payload)).toEqual([{ is_active: true }]);
    expect(out).toMatchObject({ kit: { id: k.id, isActive: true }, replayed: false });
    expect(fake.tables.audit_log.map((a) => a.action)).toEqual(['kit.activated']);
  });

  it('AC-3 a repeated activation with the old token (already active) → replayed, nothing written', async () => {
    const k = kit();
    const tier = kitTier(k.id as string, { is_active: true });
    k.default_tier_id = tier.id;
    const { fake, db } = setup({ kits: [k], kit_tiers: [tier] });
    await call('setKitActive')(db, k.id, true, k.updated_at);
    const after = structuredClone(fake.row('kits', k.id as string));
    const again = (await call('setKitActive')(db, k.id, true, k.updated_at)) as { replayed: boolean };
    expect(again.replayed).toBe(true);
    expect(fake.row('kits', k.id as string)).toEqual(after);
  });
});

// =========================================================================================== kits list

describe('AC-3 / FR-2 listKitsAdmin: one admin_kits call, args from the query, rows mapped field by field', () => {
  it.each([
    [{}, { p_q: null, p_active: null, p_pooja_id: null, p_without_pooja: false, p_limit: 25, p_offset: 0 }],
    [{ q: 'ganapathy', status: 'inactive', pooja: 'a4c00000-0000-4000-8000-000000000001', page: 3 }, { p_q: 'ganapathy', p_active: false, p_pooja_id: 'a4c00000-0000-4000-8000-000000000001', p_without_pooja: false, p_limit: 25, p_offset: 50 }],
    [{ status: 'active', pooja: 'none' }, { p_q: null, p_active: true, p_pooja_id: null, p_without_pooja: true, p_limit: 25, p_offset: 0 }],
  ] as const)('AC-3 query %j → admin_kits args %j (exactly these six)', async (q, args) => {
    const { fake, db } = setup();
    fake.respond('admin_kits', ok([]));
    await call('listKitsAdmin')(db, q);
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_kits', args }]);
    expect(fake.calls).toEqual([]);
  });

  it('AC-3 items mapped field by field (extra keys dropped), total = total_count of the first row', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kits', ok([kitsRpcRow({ extra_secret: 'x' }), kitsRpcRow({ kit_id: MISSING, slug: 'b', pooja_id: null, pooja_name: null, min_price_paise: null, max_price_paise: null, default_tier_name: null, default_stock_status: null, is_active: false })]));
    const out = (await call('listKitsAdmin')(db, {})) as { items: Row[]; total: number };
    expect(out.total).toBe(31);
    expect(out.items[0]).toEqual({
      id: KIT_ID,
      slug: 'ganapathy-homam-kit',
      name: 'Ganapathy Homam Kit',
      nameTa: 'கணபதி ஹோம கிட்',
      poojaId: 'a4c00000-0000-4000-8000-000000000001',
      poojaName: 'Ganapathy Homam',
      isActive: true,
      imagePath: 'fixtures/lotus.svg',
      tierCount: 3,
      activeTierCount: 2,
      minPricePaise: 24_400,
      maxPricePaise: 119_500,
      defaultTierName: 'Standard',
      defaultStockStatus: 'in_stock',
      attentionCount: 1,
      updatedAt: '2026-12-23T09:00:00.5+00:00',
    });
    expect(out.items[1]).toMatchObject({ id: MISSING, poojaId: null, poojaName: null, minPricePaise: null, maxPricePaise: null, defaultTierName: null, defaultStockStatus: null, isActive: false });
  });

  it('AC-3 no rows → { items: [], total: 0 }; an rpc error throws (42501 → FORBIDDEN)', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kits', ok([]));
    await expect(call('listKitsAdmin')(db, {})).resolves.toEqual({ items: [], total: 0 });
    fake.respond('admin_kits', err(pgError('42501', 'permission denied for function admin_kits'), 403));
    expect((await appError(call('listKitsAdmin')(db, {}))).code).toBe('FORBIDDEN');
  });
});

// =========================================================================================== kit page reads

describe('FR-2 getKitAdmin: kit row + admin_kit_tiers (two round trips)', () => {
  it('FR-2 returns { kit, tiers } with tiers mapped from admin_kit_tiers in function order', async () => {
    const k = kit({ id: KIT_ID, image_path: 'fixtures/lotus.svg' });
    const { fake, db } = setup({ kits: [k] });
    fake.respond('admin_kit_tiers', ok([tierRpcRow(), tierRpcRow({ tier_id: TIER2_ID, slug: 'basic', is_default: false, is_popular: false, price_check: null, price_paise: null, discount_bp: null, limiting_sku: null, stock_status: 'out_of_stock', included_count: 0 })]));
    const out = (await call('getKitAdmin')(db, KIT_ID)) as { kit: Row; tiers: Row[] };
    expect(out.kit).toEqual({
      id: KIT_ID,
      poojaId: null,
      slug: k.slug,
      name: k.name,
      nameTa: null,
      description: null,
      imagePath: 'fixtures/lotus.svg',
      sortOrder: 0,
      isActive: false,
      defaultTierId: null,
      popularTierId: null,
      updatedAt: k.updated_at,
    });
    expect(out.tiers).toEqual([
      TIER_DTO(),
      TIER_DTO({ id: TIER2_ID, slug: 'basic', isDefault: false, isPopular: false, priceCheck: null, pricePaise: null, discountBp: null, limitingSku: null, stockStatus: 'out_of_stock', includedCount: 0 }),
    ]);
    expect(tableCalls(fake)).toHaveLength(1);
    expect(tableCalls(fake)[0]).toMatchObject({ table: 'kits', op: 'select' });
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_kit_tiers', args: { p_kit_id: KIT_ID } }]);
  });

  it('FR-2 unknown kit → null with no rpc; IO (RLS 0 rows) → null; malformed id → NOT_FOUND with no call', async () => {
    const { fake, db } = setup({ kits: [kit({ id: KIT_ID })] });
    await expect(call('getKitAdmin')(db, MISSING)).resolves.toBeNull();
    expect(fake.rpcCalls).toEqual([]);
    const io = setup({ kits: [kit({ id: KIT_ID })] }, IO);
    await expect(call('getKitAdmin')(io.db, KIT_ID)).resolves.toBeNull();
    const n = fake.calls.length;
    expect((await appError(call('getKitAdmin')(db, 'nope'))).code).toBe('NOT_FOUND');
    expect(fake.calls.length).toBe(n);
  });
});

describe('FR-2 getTierAdmin(db, kitId, tierId): kit row + admin_kit_tiers + admin_kit_tier_lines (≤ 3 round trips)', () => {
  it('FR-2 returns { kit, tiers, tier, lines }; lines mapped (component_id → id), share_paise kept, function order', async () => {
    const { fake, db } = setup({ kits: [kit({ id: KIT_ID })] });
    fake.respond('admin_kit_tiers', ok([tierRpcRow({ tier_id: TIER2_ID, slug: 'basic', is_default: false }), tierRpcRow()]));
    fake.respond('admin_kit_tier_lines', ok([lineRpcRow(), lineRpcRow({ component_id: MISSING, role: 'optional', share_paise: null, line_status: 'out_of_stock', variant_is_active: false })]));
    const out = (await call('getTierAdmin')(db, KIT_ID, TIER_ID)) as { kit: Row; tiers: Row[]; tier: Row; lines: Row[] };
    expect(out.kit.id).toBe(KIT_ID);
    expect(out.tiers.map((t) => t.id)).toEqual([TIER2_ID, TIER_ID]);
    expect(out.tier).toEqual(TIER_DTO());
    expect(out.lines).toEqual([LINE_DTO(), LINE_DTO({ id: MISSING, role: 'optional', sharePaise: null, lineStatus: 'out_of_stock', variantIsActive: false })]);
    expect(tableCalls(fake)).toHaveLength(1);
    expect(fake.rpcCalls).toEqual([
      { fn: 'admin_kit_tiers', args: { p_kit_id: KIT_ID } },
      { fn: 'admin_kit_tier_lines', args: { p_tier_id: TIER_ID } },
    ]);
  });

  it('FR-2 a tier that is not one of this kit\'s tiers → null, no lines read', async () => {
    const { fake, db } = setup({ kits: [kit({ id: KIT_ID })] });
    fake.respond('admin_kit_tiers', ok([tierRpcRow()]));
    fake.respond('admin_kit_tier_lines', ok([lineRpcRow()]));
    await expect(call('getTierAdmin')(db, KIT_ID, MISSING)).resolves.toBeNull();
    expect(rpcs(fake, 'admin_kit_tier_lines')).toEqual([]);
  });

  it('FR-2 an unknown kit → null, no rpc at all', async () => {
    const { fake, db } = setup();
    await expect(call('getTierAdmin')(db, MISSING, TIER_ID)).resolves.toBeNull();
    expect(fake.rpcCalls).toEqual([]);
  });
});

// =========================================================================================== AC-4 / AC-5 save

describe('AC-4 / AC-5 saveTier: one save_kit_tier call; the database computes and decides', () => {
  const SAVE_ARGS = (over: Row = {}) => ({
    p_tier_id: idFromKey(SA_ID, KEY),
    p_kit_id: KIT_ID,
    p_expected_updated_at: null,
    p_slug: 'standard',
    p_name: 'Standard',
    p_name_ta: null,
    p_description: null,
    p_sort_order: 20,
    p_is_popular: true,
    p_pricing_mode: 'calculated',
    p_fixed_price_paise: null,
    p_discount_type: 'percent',
    p_discount_value: 1250,
    p_lines: DB_LINES,
    ...over,
  });

  it('AC-4 / FR-4 new tier: p_tier_id = idFromKey(userId, key), token null, lines in submitted order with the seen prices; no table access', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW()]));
    await call('saveTier')(db, SA_ID, TIER_INPUT());
    expect(fake.rpcCalls).toEqual([{ fn: 'save_kit_tier', args: SAVE_ARGS() }]);
    expect(fake.calls).toEqual([]);
  });

  it.each([
    [{ mode: 'fixed', price: 149_900 }, { p_pricing_mode: 'fixed', p_fixed_price_paise: 149_900, p_discount_type: 'none', p_discount_value: 0 }],
    [{ mode: 'calculated', discount: { type: 'none' } }, { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'none', p_discount_value: 0 }],
    [{ mode: 'calculated', discount: { type: 'percent', value: 10 } }, { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'percent', p_discount_value: 10 }],
    [{ mode: 'calculated', discount: { type: 'amount', value: 10_000 } }, { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'amount', p_discount_value: 10_000 }],
  ] as const)('AC-6 pricing %j → %j', async (pricing, args) => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW()]));
    await call('saveTier')(db, SA_ID, TIER_INPUT({ pricing }));
    expect(fake.rpcCalls[0]?.args).toEqual(SAVE_ARGS(args));
  });

  it('AC-5 edit: p_tier_id = the tier id given (not key-derived) and the token verbatim', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW({ tier_id: TIER_ID })]));
    const odd = '2026-12-23T10:00:01.1Z';
    await call('saveTier')(db, SA_ID, TIER_INPUT({ tierId: TIER_ID, expectedUpdatedAt: odd, isPopular: false, nameTa: 'நிலையான', description: 'One line' }));
    expect(fake.rpcCalls[0]?.args).toEqual(SAVE_ARGS({ p_tier_id: TIER_ID, p_expected_updated_at: odd, p_is_popular: false, p_name_ta: 'நிலையான', p_description: 'One line' }));
  });

  it('AC-4 an empty recipe is sent as [] (a draft tier may have no lines)', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW({ price_check: null, price_paise: null })]));
    await call('saveTier')(db, SA_ID, TIER_INPUT({ lines: [] }));
    expect((fake.rpcCalls[0]?.args as Row).p_lines).toEqual([]);
  });

  it('AC-6 / FR-6 the result is the function row as is: numbers never computed in TypeScript', async () => {
    const { fake, db } = setup();
    // deliberately unrelated to the input (fixed ₹1,499): the service must not recompute or "fix" them
    fake.respond('save_kit_tier', ok([SAVE_ROW({ price_paise: 12_345, items_total_paise: 6_789, mrp_total_paise: 99_999, price_check: 'above_items_total' })]));
    const out = await call('saveTier')(db, SA_ID, TIER_INPUT({ pricing: { mode: 'fixed', price: 149_900 } }));
    expect(out).toEqual({
      tierId: idFromKey(SA_ID, KEY),
      updatedAt: '2026-12-23T10:05:00.000001+00:00',
      pricePaise: 12_345,
      itemsTotalPaise: 6_789,
      mrpTotalPaise: 99_999,
      priceCheck: 'above_items_total',
      replayed: false,
    });
  });

  it('AC-5 a replay (same values) passes replayed = true through', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW({ replayed: true })]));
    await expect(call('saveTier')(db, SA_ID, TIER_INPUT())).resolves.toMatchObject({ replayed: true });
  });

  it('AC-5 a non-null malformed token → VALIDATION_FAILED with no rpc', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', ok([SAVE_ROW()]));
    const e = await appError(call('saveTier')(db, SA_ID, TIER_INPUT({ tierId: TIER_ID, expectedUpdatedAt: 'yesterday' })));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.rpcCalls).toEqual([]);
  });

  it.each([
    ['KIT_TIER_CHANGED', '{"updated_at": "2026-12-23T10:09:00.5+00:00"}', 'CONFLICT', { updatedAt: '2026-12-23T10:09:00.5+00:00' }],
    ['PRICES_CHANGED', `{"variant_ids": ["${V(1)}", "${V(3)}"]}`, 'CONFLICT', { variantIds: [V(1), V(3)] }],
    ['IDEMPOTENCY_CONFLICT', null, 'IDEMPOTENCY_CONFLICT', undefined],
    ['KIT_PRICE_ABOVE_MRP', '{"price_paise": 149900, "mrp_total_paise": 92200}', 'KIT_PRICE_ABOVE_MRP', undefined],
    ['VARIANT_UNAVAILABLE', `{"variant_ids": ["${V(9)}"]}`, 'VARIANT_UNAVAILABLE', undefined],
  ] as const)('AC-5 / AC-7 / AC-8 save_kit_tier raises %s → AppError %s (§3 row)', async (message, detail, code, details) => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', err(pgError('P0001', message, detail), 400));
    const e = await appError(call('saveTier')(db, SA_ID, TIER_INPUT()));
    expect(e.code).toBe(code);
    if (details) expect(e.details).toMatchObject(details);
  });

  it('AC-29 42501 from save_kit_tier → FORBIDDEN; no row returned → throws (never a made-up result)', async () => {
    const { fake, db } = setup();
    fake.respond('save_kit_tier', err(pgError('42501', 'FORBIDDEN'), 403));
    expect((await appError(call('saveTier')(db, SA_ID, TIER_INPUT()))).code).toBe('FORBIDDEN');
    fake.respond('save_kit_tier', ok([]));
    await expect(call('saveTier')(db, SA_ID, TIER_INPUT())).rejects.toBeInstanceOf(AppError);
  });
});

// =========================================================================================== AC-10 tier activation

describe('AC-10 setTierActive: one set_kit_tier_active call', () => {
  const ROW = { tier_id: TIER_ID, is_active: false, updated_at: '2026-12-23T11:00:00.75+00:00', default_tier_id: TIER2_ID, kit_is_active: true, replayed: false };

  it('AC-10 args exactly { p_tier_id, p_active, p_expected_updated_at } (token verbatim); result exactly the five fields', async () => {
    const { fake, db } = setup();
    fake.respond('set_kit_tier_active', ok([ROW]));
    const out = await call('setTierActive')(db, { tierId: TIER_ID, active: false, expectedUpdatedAt: T });
    expect(fake.rpcCalls).toEqual([{ fn: 'set_kit_tier_active', args: { p_tier_id: TIER_ID, p_active: false, p_expected_updated_at: T } }]);
    expect(fake.calls).toEqual([]);
    expect(out).toEqual({ isActive: false, updatedAt: '2026-12-23T11:00:00.75+00:00', defaultTierId: TIER2_ID, kitIsActive: true, replayed: false });
  });

  it.each([
    ['KIT_TIER_NEEDS_ITEM', 'KIT_TIER_NEEDS_ITEM'],
    ['KIT_DEFAULT_TIER', 'KIT_NEEDS_ACTIVE_TIER'],
    ['KIT_NOT_FOUND', 'NOT_FOUND'],
  ] as const)('AC-10 %s → %s', async (message, code) => {
    const { fake, db } = setup();
    fake.respond('set_kit_tier_active', err(pgError('P0001', message), 400));
    expect((await appError(call('setTierActive')(db, { tierId: TIER_ID, active: true, expectedUpdatedAt: T }))).code).toBe(code);
  });

  it('AC-5 malformed token → VALIDATION_FAILED with no rpc', async () => {
    const { fake, db } = setup();
    fake.respond('set_kit_tier_active', ok([ROW]));
    expect((await appError(call('setTierActive')(db, { tierId: TIER_ID, active: true, expectedUpdatedAt: 'x' }))).code).toBe('VALIDATION_FAILED');
    expect(fake.rpcCalls).toEqual([]);
  });
});

// =========================================================================================== AC-11 preview

describe('AC-11 previewTier: the same quote function as saved tiers; writes nothing', () => {
  it('AC-11 args exactly { p_tier_id, four pricing args, p_lines }; result = the row (no TypeScript maths); no table access', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_tier_preview', ok([QUOTE_ROW]));
    const out = await call('previewTier')(db, TIER_ID, { mode: 'calculated', discount: { type: 'amount', value: 10_000 } }, LINES);
    expect(fake.rpcCalls).toEqual([
      {
        fn: 'admin_kit_tier_preview',
        args: { p_tier_id: TIER_ID, p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'amount', p_discount_value: 10_000, p_lines: DB_LINES },
      },
    ]);
    expect(out).toEqual(QUOTE_DTO);
    expect(fake.calls).toEqual([]);
  });

  it('AC-11 an unsaved tier previews with p_tier_id null', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_tier_preview', ok([QUOTE_ROW]));
    await call('previewTier')(db, null, { mode: 'fixed', price: 40_000 }, []);
    expect(fake.rpcCalls[0]?.args).toEqual({ p_tier_id: null, p_pricing_mode: 'fixed', p_fixed_price_paise: 40_000, p_discount_type: 'none', p_discount_value: 0, p_lines: [] });
  });

  it('AC-11 / AC-13 a draft with no included item → priceCheck null and pricePaise null passed through', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_tier_preview', ok([{ ...QUOTE_ROW, included_count: 0, price_paise: null, price_check: null, discount_bp: null, available_kits: 0, stock_status: 'out_of_stock' }]));
    await expect(call('previewTier')(db, null, { mode: 'calculated', discount: { type: 'none' } }, [])).resolves.toMatchObject({
      includedCount: 0,
      pricePaise: null,
      priceCheck: null,
      discountBp: null,
      stockStatus: 'out_of_stock',
    });
  });

  it('AC-11 VARIANT_UNAVAILABLE → that code; 42501 → FORBIDDEN; no row → throws', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_tier_preview', err(pgError('P0001', 'VARIANT_UNAVAILABLE', `{"variant_ids": ["${V(9)}"]}`), 400));
    expect((await appError(call('previewTier')(db, null, { mode: 'fixed', price: 100 }, LINES))).code).toBe('VARIANT_UNAVAILABLE');
    fake.respond('admin_kit_tier_preview', err(pgError('42501', 'FORBIDDEN'), 403));
    expect((await appError(call('previewTier')(db, null, { mode: 'fixed', price: 100 }, LINES))).code).toBe('FORBIDDEN');
    fake.respond('admin_kit_tier_preview', ok([]));
    await expect(call('previewTier')(db, null, { mode: 'fixed', price: 100 }, LINES)).rejects.toBeInstanceOf(AppError);
  });
});

// =========================================================================================== AC-13 / AC-15 price check

describe('AC-15 listPriceCheck and AC-13 the discount limit', () => {
  const PC_ROW = {
    kit_id: KIT_ID,
    kit_name: 'Navagraha Shanti Kit',
    kit_is_active: true,
    tier_id: TIER_ID,
    tier_name: 'Standard',
    tier_is_active: true,
    pricing_mode: 'fixed',
    price_paise: 49_900,
    items_total_paise: 44_800,
    mrp_total_paise: 52_900,
    discount_bp: -1138,
    price_check: 'above_items_total',
    limit_bp: 1500,
    total_count: 3,
  };

  it.each([
    [{}, { p_status: null, p_limit: 25, p_offset: 0 }],
    [{ show: 'above_mrp_total', page: 2 }, { p_status: 'above_mrp_total', p_limit: 25, p_offset: 25 }],
    [{ show: 'discount_over_limit' }, { p_status: 'discount_over_limit', p_limit: 25, p_offset: 0 }],
  ] as const)('AC-15 query %j → admin_kit_price_check args %j', async (q, args) => {
    const { fake, db } = setup();
    fake.respond('admin_kit_price_check', ok([]));
    await expect(call('listPriceCheck')(db, q)).resolves.toEqual({ items: [], total: 0 });
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_kit_price_check', args }]);
  });

  it('AC-15 rows mapped field by field in the function order; total from total_count', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_price_check', ok([PC_ROW, { ...PC_ROW, tier_id: TIER2_ID, kit_is_active: false, tier_is_active: false, price_check: 'above_mrp_total' }]));
    const out = (await call('listPriceCheck')(db, {})) as { items: Row[]; total: number };
    expect(out.total).toBe(3);
    expect(out.items[0]).toEqual({
      kitId: KIT_ID,
      kitName: 'Navagraha Shanti Kit',
      kitIsActive: true,
      tierId: TIER_ID,
      tierName: 'Standard',
      tierIsActive: true,
      pricingMode: 'fixed',
      pricePaise: 49_900,
      itemsTotalPaise: 44_800,
      mrpTotalPaise: 52_900,
      discountBp: -1138,
      priceCheck: 'above_items_total',
      limitBp: 1500,
    });
    expect(out.items.map((r) => r.tierId)).toEqual([TIER_ID, TIER2_ID]);
  });

  it('AC-13 getKitDiscountLimit: ONE select on store_settings → { limitBp, updatedAt }', async () => {
    const s = storeSettings({ kit_discount_warn_bp: 1500 });
    const { fake, db } = setup({ store_settings: [s] });
    await expect(call('getKitDiscountLimit')(db)).resolves.toEqual({ limitBp: 1500, updatedAt: s.updated_at });
    expect(tableCalls(fake)).toHaveLength(1);
    expect(tableCalls(fake)[0]).toMatchObject({ table: 'store_settings', op: 'select' });
  });

  it('AC-13 setKitDiscountLimit: update kit_discount_warn_bp with the token; store_setting.updated by the trigger', async () => {
    const s = storeSettings({ kit_discount_warn_bp: 1500 });
    const { fake, db } = setup({ store_settings: [s] });
    const out = await call('setKitDiscountLimit')(db, { limit: 1250, expectedUpdatedAt: s.updated_at });
    const upd = fake.calls.filter((c) => c.table === 'store_settings' && c.op === 'update');
    expect(upd.map((c) => c.payload)).toEqual([{ kit_discount_warn_bp: 1250 }]);
    expect(tokensSent(fake, 'store_settings')).toEqual([s.updated_at]);
    expect(out).toEqual({ limitBp: 1250, updatedAt: fake.row('store_settings', s.id as string)?.updated_at, replayed: false });
    expect(fake.tables.audit_log.map((a) => a.action)).toEqual(['store_setting.updated']);
  });

  it('AC-13 stale token → CONFLICT with current { limitBp }; already this value → replayed', async () => {
    const s = storeSettings({ kit_discount_warn_bp: 1500 });
    const { fake, db } = setup({ store_settings: [s] });
    await fake.clientAs(SA2).from('store_settings').update({ kit_discount_warn_bp: 2000 }).eq('id', s.id as string);
    const e = await appError(call('setKitDiscountLimit')(db, { limit: 1250, expectedUpdatedAt: s.updated_at }));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { current: unknown }).current).toEqual({ limitBp: 2000 });
    const again = (await call('setKitDiscountLimit')(db, { limit: 2000, expectedUpdatedAt: s.updated_at })) as { replayed: boolean; limitBp: number };
    expect(again).toMatchObject({ replayed: true, limitBp: 2000 });
  });
});

// =========================================================================================== AC-16 usage, item search

describe('AC-16 kitUsage: one admin_kit_usage call per request, ≤ 500 ids', () => {
  const U = (variant: string, over: Row = {}): Row => ({
    variant_id: variant,
    kit_id: KIT_ID,
    kit_name: 'Ganapathy Homam Kit',
    kit_is_active: true,
    tier_id: TIER_ID,
    tier_name: 'Standard',
    tier_is_active: true,
    role: 'included',
    pricing_mode: 'calculated',
    ...over,
  });

  it('AC-16 rows grouped by variant id in the function order; ids without a row are not keys', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_usage', ok([U(V(1)), U(V(2), { role: 'optional', tier_id: TIER2_ID, tier_name: 'Complete', tier_is_active: false }), U(V(1), { tier_id: TIER2_ID, tier_name: 'Complete' })]));
    const out = (await call('kitUsage')(db, [V(1), V(2), V(3), V(1)])) as Map<string, Row[]>;
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_kit_usage', args: { p_variant_ids: [V(1), V(2), V(3)] } }]);
    expect(out).toBeInstanceOf(Map);
    expect([...out.keys()]).toEqual([V(1), V(2)]);
    expect(out.get(V(1))).toEqual([
      { kitId: KIT_ID, kitName: 'Ganapathy Homam Kit', kitIsActive: true, tierId: TIER_ID, tierName: 'Standard', tierIsActive: true, role: 'included', pricingMode: 'calculated' },
      { kitId: KIT_ID, kitName: 'Ganapathy Homam Kit', kitIsActive: true, tierId: TIER2_ID, tierName: 'Complete', tierIsActive: true, role: 'included', pricingMode: 'calculated' },
    ]);
    expect(out.get(V(2))?.[0]).toMatchObject({ role: 'optional', tierIsActive: false });
    expect(out.has(V(3))).toBe(false);
  });

  it('AC-16 no ids → empty Map and no rpc', async () => {
    const { fake, db } = setup();
    const out = (await call('kitUsage')(db, [])) as Map<string, unknown>;
    expect(out.size).toBe(0);
    expect(fake.rpcCalls).toEqual([]);
  });

  it('AC-16 exactly 500 distinct ids (plus duplicates) → one call; 501 distinct → VALIDATION_FAILED, no rpc', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_usage', ok([]));
    const ids = Array.from({ length: 500 }, (_, i) => V(i + 1));
    await call('kitUsage')(db, [...ids, V(1), V(2)]);
    expect(fake.rpcCalls).toHaveLength(1);
    expect((fake.rpcCalls[0]?.args as { p_variant_ids: string[] }).p_variant_ids).toHaveLength(500);
    const e = await appError(call('kitUsage')(db, [...ids, V(501)]));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.rpcCalls).toHaveLength(1);
  });

  it('AC-16 an rpc error throws (the page decides to show "We couldn\'t check…")', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_usage', err(pgError('XX000', 'boom'), 500));
    await expect(call('kitUsage')(db, [V(1)])).rejects.toBeInstanceOf(AppError);
  });
});

describe('Part B §10.2 searchKitVariants: one admin_kit_variant_search call', () => {
  const HIT = {
    variant_id: V(1),
    sku: 'SAM-CAMPHOR-10G',
    label: '10 g',
    label_ta: null,
    product_id: 'a4e00000-0000-4000-8000-000000000001',
    product_name: 'Camphor tablets',
    product_name_ta: 'கற்பூரம்',
    price_paise: 4_500,
    mrp_paise: 5_000,
    variant_is_active: true,
    product_is_active: false,
    stock_status: 'low_stock',
  };

  it('C10 default limit 10; rows mapped field by field', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_variant_search', ok([HIT]));
    const out = await call('searchKitVariants')(db, 'camphor');
    expect(fake.rpcCalls).toEqual([{ fn: 'admin_kit_variant_search', args: { p_q: 'camphor', p_limit: 10 } }]);
    expect(out).toEqual([
      {
        variantId: V(1),
        sku: 'SAM-CAMPHOR-10G',
        label: '10 g',
        labelTa: null,
        productId: 'a4e00000-0000-4000-8000-000000000001',
        productName: 'Camphor tablets',
        productNameTa: 'கற்பூரம்',
        pricePaise: 4_500,
        mrpPaise: 5_000,
        variantIsActive: true,
        productIsActive: false,
        stockStatus: 'low_stock',
      },
    ]);
  });

  it('C10 an explicit limit is passed through', async () => {
    const { fake, db } = setup();
    fake.respond('admin_kit_variant_search', ok([]));
    await call('searchKitVariants')(db, 'SAM-', 20);
    expect(fake.rpcCalls[0]?.args).toEqual({ p_q: 'SAM-', p_limit: 20 });
  });
});
