// Fixture kits contract (04a-poojas-kits, spec Part C §3.1, Part A FR-12; plan step 8). Tester-owned literal
// expectations. The builder writes the kit section of supabase/seed.sql to satisfy these; tests import THIS file,
// never src/. supabase/tests/45_kit_fixture_contract.test.sql repeats the same literals in SQL (pgTAP cannot import
// TS); keep the two in step.
//
// Seed rules the builder must follow (checked by 45, tests/db/kit-seed-idempotency.test.ts and seed-fixture.test.ts):
// - Plain SQL, run as postgres after the 02 catalogue section; fixed UUIDs below; every insert
//   `on conflict (id) do nothing` (recipe lines too, with fixed ids of the builder's choice).
// - Order (FR-12): insert types, poojas, kits and tiers inactive; insert the recipe lines; then
//   `update … set is_active = true where … and not is_active` for tiers, `update public.kits set default_tier_id = …,
//   popular_tier_id = … where … and (default_tier_id, popular_tier_id) is distinct from (…)`, then activate kits the same
//   way. The guards run; a second run updates no row and writes no audit entry.
// - Recipe lines keep the order listed here (sort_order ascending in that order: included first, then optional), so a
//   tie on availability names the first line (kit A Basic: camphor before wicks).
// - Reuses existing 02 fixture variants only (no product, variant, price, MRP or stock row changes: 17 stays green);
//   never uses LMP-KUTHU-* (opened by hosted 03a admin specs). Images only `fixtures/<name>.svg` already committed.
// - The `above_mrp_total` tier (kit C "Over MRP") is inserted inactive and never activated (K4).
// - Invented names only; Tamil strings are invented. No slug starts with `tst-` or `e2e4a-` (test rows).
//
// Expected figures are hand-computed from the 02 seed prices/MRPs/stock and the §4.2 SQL (store limit 1500 bp), and
// re-checked against private.kit_tier_quotes on a throwaway stack (2026-12-23).
// Only hosted-safe e2e specs and 45 may rely on these rows; `@smoke` tests must not (prod has no fixture kits).

import type { StockStatus } from './catalogue';

/** Tables the kit seed writes, and the six 04a tables the hosted growth guard counts (AC-33). */
export const KIT_TABLES = ['store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components'] as const;

export type PriceCheck = 'ok' | 'above_mrp_total' | 'above_items_total' | 'discount_over_limit' | null;

export type FixtureLine = { sku: string; qty: number };

export type FixtureTier = {
  id: string;
  slug: string;
  name: string;
  nameTa?: string;
  sortOrder: number;
  isActive: boolean;
  isDefault: boolean;
  isPopular: boolean;
  pricing:
    | { mode: 'fixed'; fixedPaise: number }
    | { mode: 'calculated'; discount: 'none' }
    | { mode: 'calculated'; discount: 'percent'; bp: number };
  included: readonly FixtureLine[];
  optional: readonly FixtureLine[];
  expected: {
    itemsPaise: number;
    mrpPaise: number;
    pricePaise: number;
    savingPaise: number;
    discountBp: number | null;
    priceCheck: PriceCheck;
    availableKits: number;
    limitingSku: string | null;
    status: StockStatus;
  };
};

export const POOJA_TYPES = [
  { id: '5eed1a00-0000-4000-8000-000000000001', slug: 'homam', name: 'Homam', sortOrder: 10, isActive: true },
  { id: '5eed1a00-0000-4000-8000-000000000002', slug: 'vratam', name: 'Vratam', sortOrder: 20, isActive: true },
  { id: '5eed1a00-0000-4000-8000-000000000003', slug: 'house-pooja', name: 'House pooja', sortOrder: 30, isActive: false },
] as const;

/** Type chips on /poojas: active types with at least one active pooja, in order. */
export const TYPE_CHIPS = ['homam', 'vratam'] as const;

export const POOJAS = {
  ganapathy: {
    id: '5eed1b00-0000-4000-8000-000000000001',
    slug: 'ganapathy-homam',
    name: 'Ganapathy Homam',
    nameTa: 'கணபதி ஹோமம்',
    type: 'homam',
    imagePath: 'fixtures/lotus.svg',
    sortOrder: 10,
    isActive: true,
    kitCount: 1,
  },
  varalakshmi: {
    id: '5eed1b00-0000-4000-8000-000000000002',
    slug: 'varalakshmi-vratam',
    name: 'Varalakshmi Vratam',
    type: 'vratam',
    sortOrder: 20,
    isActive: true,
    /** its only kit (C) is inactive: "Kits coming soon" */
    kitCount: 0,
  },
  griha: {
    id: '5eed1b00-0000-4000-8000-000000000003',
    slug: 'griha-pravesam',
    name: 'Griha Pravesam',
    /** its type is inactive, so it is listed under All with no type */
    type: 'house-pooja',
    sortOrder: 30,
    isActive: true,
    kitCount: 0,
  },
  inactive: {
    id: '5eed1b00-0000-4000-8000-000000000004',
    slug: 'fx-inactive-pooja',
    name: 'Fixture Inactive Pooja',
    type: null,
    sortOrder: 990,
    isActive: false,
    kitCount: 1,
  },
} as const;

/** Visible poojas in list order (display order, then name). */
export const VISIBLE_POOJAS = [POOJAS.ganapathy.slug, POOJAS.varalakshmi.slug, POOJAS.griha.slug] as const;

const BASIC_LINES: readonly FixtureLine[] = [
  { sku: 'SAM-CAMPHOR-10G', qty: 1 },
  { sku: 'SAM-KUM-100G', qty: 1 },
  { sku: 'SAM-WICK-100', qty: 2 },
  { sku: 'SAM-VIBHUTI-100G', qty: 1 },
];
const STANDARD_LINES: readonly FixtureLine[] = [
  ...BASIC_LINES,
  { sku: 'INC-SANDAL-50G', qty: 1 },
  { sku: 'INC-SAMBRANI-12PC', qty: 1 },
  { sku: 'FLW-JASMINE-1M', qty: 1 },
  { sku: 'SAM-THREAD-1ROLL', qty: 1 },
  { sku: 'SAM-POONAL-3PC', qty: 1 },
  { sku: 'SAM-COPRA-2PC', qty: 1 },
  { sku: 'SAM-AKSHATA-250G', qty: 1 },
  { sku: 'SAM-PANNEER-100ML', qty: 1 },
];

/** Kit A: three tiers, Standard is shown first and Popular; Complete is out of stock (UTN-PANCHA-LARGE has 0). */
export const KIT_A = {
  id: '5eed1c00-0000-4000-8000-000000000001',
  slug: 'ganapathy-homam-kit',
  name: 'Ganapathy Homam Kit',
  nameTa: 'கணபதி ஹோமம் பொருட்கள்',
  pooja: POOJAS.ganapathy.slug,
  imagePath: 'fixtures/camphor.svg',
  sortOrder: 10,
  isActive: true,
  /** list card: lowest in-stock price (Basic), "From", in stock, 3 active tiers */
  card: { pricePaise: 24400, priceVaries: true, status: 'in_stock' as StockStatus, tierCount: 3 },
  tiers: [
    {
      id: '5eed1d00-0000-4000-8000-000000000001',
      slug: 'basic',
      name: 'Basic',
      sortOrder: 10,
      isActive: true,
      isDefault: false,
      isPopular: false,
      pricing: { mode: 'calculated', discount: 'none' },
      included: BASIC_LINES,
      optional: [],
      // ₹99 + ₹60 + 2 × ₹20 + ₹45 = ₹244 (MRP ₹110 + ₹70 + 2 × ₹20 + ₹50 = ₹270); 45 camphor, 90 / 2 wicks → 45
      expected: { itemsPaise: 24400, mrpPaise: 27000, pricePaise: 24400, savingPaise: 0, discountBp: 0, priceCheck: 'ok', availableKits: 45, limitingSku: 'SAM-CAMPHOR-10G', status: 'in_stock' },
    },
    {
      id: '5eed1d00-0000-4000-8000-000000000002',
      slug: 'standard',
      name: 'Standard',
      nameTa: 'நடுத்தர தொகுப்பு',
      sortOrder: 20,
      isActive: true,
      isDefault: true,
      isPopular: true,
      pricing: { mode: 'calculated', discount: 'percent', bp: 1000 },
      included: STANDARD_LINES,
      optional: [
        { sku: 'SAM-KUM-100G', qty: 1 },
        { sku: 'UTN-PANCHA-SMALL', qty: 1 },
      ],
      // ₹795 − 10 % = ₹715.50 → ₹716 (half up, under the items total); saving ₹79 = 993 bp; copra 30 is the limit
      expected: { itemsPaise: 79500, mrpPaise: 92200, pricePaise: 71600, savingPaise: 7900, discountBp: 993, priceCheck: 'ok', availableKits: 30, limitingSku: 'SAM-COPRA-2PC', status: 'in_stock' },
    },
    {
      id: '5eed1d00-0000-4000-8000-000000000003',
      slug: 'complete',
      name: 'Complete',
      sortOrder: 30,
      isActive: true,
      isDefault: false,
      isPopular: false,
      pricing: { mode: 'calculated', discount: 'percent', bp: 2000 },
      included: [...STANDARD_LINES, { sku: 'UTN-PANCHA-LARGE', qty: 1 }],
      optional: [],
      // ₹1,494 − 20 % = ₹1,195.20 → ₹1,195; ₹299 off = 2 001 bp > 1 500
      expected: { itemsPaise: 149400, mrpPaise: 172100, pricePaise: 119500, savingPaise: 29900, discountBp: 2001, priceCheck: 'discount_over_limit', availableKits: 0, limitingSku: 'UTN-PANCHA-LARGE', status: 'out_of_stock' },
    },
  ] as readonly FixtureTier[],
} as const;

/** Kit B: one fixed tier above its items total; low stock (rose water 3 left, alert 5); a hidden-category item. */
export const KIT_B = {
  id: '5eed1c00-0000-4000-8000-000000000002',
  slug: 'navagraha-shanti-kit',
  name: 'Navagraha Shanti Kit',
  /** linked to the inactive pooja: no pooja link on the storefront */
  pooja: POOJAS.inactive.slug,
  sortOrder: 20,
  isActive: true,
  card: { pricePaise: 49900, priceVaries: false, status: 'low_stock' as StockStatus, tierCount: 1 },
  /** shown on the kit page by name, label, quantity and status only (no SKU, price, image or link) */
  hiddenItem: { sku: 'SSN-HIDDEN-1PC', productName: 'Fixture Seasonal Lamp', label: '1 piece' },
  tiers: [
    {
      id: '5eed1d00-0000-4000-8000-000000000004',
      slug: 'standard',
      name: 'Standard',
      sortOrder: 10,
      isActive: true,
      isDefault: true,
      isPopular: false,
      pricing: { mode: 'fixed', fixedPaise: 49900 },
      included: [
        { sku: 'SAM-ROSE-200ML', qty: 1 },
        { sku: 'SSN-HIDDEN-1PC', qty: 1 },
        { sku: 'SAM-CAMPHOR-10G', qty: 1 },
      ],
      optional: [],
      // items ₹99 + ₹250 + ₹99 = ₹448, MRP ₹119 + ₹300 + ₹110 = ₹529; ₹499 > ₹448; (448 − 499) / 448 → −1 138 bp
      expected: { itemsPaise: 44800, mrpPaise: 52900, pricePaise: 49900, savingPaise: 0, discountBp: -1138, priceCheck: 'above_items_total', availableKits: 3, limitingSku: 'SAM-ROSE-200ML', status: 'low_stock' },
    },
  ] as readonly FixtureTier[],
} as const;

/** Kit C: inactive; a draft tier without lines and an inactive tier priced above its MRP total. */
export const KIT_C = {
  id: '5eed1c00-0000-4000-8000-000000000003',
  slug: 'fx-inactive-kit',
  name: 'Fixture Inactive Kit',
  pooja: POOJAS.varalakshmi.slug,
  sortOrder: 990,
  isActive: false,
  tiers: [
    {
      id: '5eed1d00-0000-4000-8000-000000000005',
      slug: 'draft',
      name: 'Draft',
      sortOrder: 10,
      isActive: false,
      isDefault: false,
      isPopular: false,
      pricing: { mode: 'calculated', discount: 'none' },
      included: [],
      optional: [],
      expected: { itemsPaise: 0, mrpPaise: 0, pricePaise: 0, savingPaise: 0, discountBp: null, priceCheck: null, availableKits: 0, limitingSku: null, status: 'out_of_stock' },
    },
    {
      id: '5eed1d00-0000-4000-8000-000000000006',
      slug: 'over-mrp',
      name: 'Over MRP',
      sortOrder: 20,
      isActive: false,
      isDefault: false,
      isPopular: false,
      pricing: { mode: 'fixed', fixedPaise: 30000 },
      included: [{ sku: 'SAM-CAMPHOR-25G', qty: 1 }],
      optional: [],
      // ₹300 > MRP ₹249: above_mrp_total, never sellable (D2)
      expected: { itemsPaise: 21900, mrpPaise: 24900, pricePaise: 30000, savingPaise: 0, discountBp: -3698, priceCheck: 'above_mrp_total', availableKits: 0, limitingSku: 'SAM-CAMPHOR-25G', status: 'out_of_stock' },
    },
  ] as readonly FixtureTier[],
} as const;

export const FIXTURE_KITS = [KIT_A, KIT_B, KIT_C] as const;

/** Visible kits on /kits in list order (no fixture kit is out of stock as a whole). */
export const VISIBLE_KITS = [KIT_A.slug, KIT_B.slug] as const;

/** Price-check list over the fixture kits, in order (kit slug / tier slug), with the 1500 bp default limit. */
export const PRICE_CHECK_ROWS = [
  { kit: KIT_B.slug, tier: 'standard', status: 'above_items_total', kitActive: true, tierActive: true },
  { kit: KIT_A.slug, tier: 'complete', status: 'discount_over_limit', kitActive: true, tierActive: true },
  { kit: KIT_C.slug, tier: 'over-mrp', status: 'above_mrp_total', kitActive: false, tierActive: false },
] as const;

/** A11Y-20: the variant used in exactly two active kits (A: three tiers, B: one tier → 4 recipe lines). */
export const SHARED_VARIANT = { sku: 'SAM-CAMPHOR-10G', activeKits: 2, lines: 4 } as const;

/** Store-wide discount warning limit after the migration (AC-13). */
export const DEFAULT_DISCOUNT_LIMIT_BP = 1500;
