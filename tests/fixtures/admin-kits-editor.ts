// 04a steps 18–21 — row factories and the few strings Part B does not quote (spec Part B §10, §11, §14; plan steps
// 18–21). Tester-owned; builder never edits. Literal copy lives in tests/fixtures/admin-kits-copy.ts (frozen at step 15);
// the strings below marked [tester] are NOT in en.ts yet: the builder adds them under `adminKits.*` (any key names) with
// exactly this text. They are listed in the step 18–21 handoff for the designer to confirm.
//
// The factories build the admin service shapes of '@/server/services/admin-kits' (AdminTier, AdminTierLine,
// KitVariantHit, TierQuote, PriceCheckRow, KitUsage) with invented values only (no customer data).
import type { AdminKit, AdminTier, AdminTierLine, KitUsage, KitVariantHit, PriceCheckRow, TierQuote } from '@/server/services/admin-kits';

// ---------------------------------------------------------------------------------------------- [tester] copy

export const EDITOR = {
  /** [tester] Part B §10.5 "Not saved: 3 items added, 1 removed, price changed": parts in this order, each only when it applies. */
  unsaved: (parts: readonly string[]) => `Not saved: ${parts.join(', ')}`,
  addedPart: (n: number) => `${n} ${n === 1 ? 'item' : 'items'} added`,
  removedPart: (n: number) => `${n} removed`,
  quantitiesPart: 'quantities changed',
  pricePart: 'price changed',
  detailsPart: 'details changed',
  /** [tester] ConflictAlert heading for a tier (03a heading pattern, entity "tier"). */
  conflictHeading: 'Someone else changed this tier',
  /** 03a adminCatalogue.conflict.someone, reused: KIT_TIER_CHANGED carries no actor. */
  someone: 'Another staff member',
  /** [tester] Part B §10.5 difference values "12 items". */
  itemsCount: (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`,
  /** [tester] AC-8 PRICES_CHANGED on save (SKUs in the editor's line order, joined by ", "). */
  pricesChanged: (skus: string) =>
    `Item prices changed after you opened this tier: ${skus}. The price check now uses today's prices. Check it, then save again.`,
  /** [tester] a recipe line whose quantity is not a whole number 1–999 shows its unit price only. */
  eachOnly: (price: string) => `${price} each`,
} as const;

/**
 * Percent text from basis points, as PriceCheckStatus writes the limit: integer maths, TRUNCATED to one decimal, no
 * trailing ".0" (1500 → "15", 1250 → "12.5", 993 → "9.9", 1104 → "11", 1697 → "16.9", 2001 → "20"). Non-negative bp only.
 */
export const pctText = (bp: number): string => {
  const whole = Math.trunc(bp / 100);
  const tenth = Math.trunc((bp % 100) / 10);
  return tenth === 0 ? String(whole) : `${whole}.${tenth}`;
};

/** en-IN rupees exactly as '@/lib/catalogue/money' formatPaise prints them ("₹1,499", "₹49.50"). */
export const rupees = (paise: number): string =>
  paise % 100 === 0
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100)
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);

// ---------------------------------------------------------------------------------------------- ids

export const KIT_ID = 'a4a00000-0000-4000-8000-000000000001';
export const TIER_BASIC = 'a4b00000-0000-4000-8000-000000000001';
export const TIER_STANDARD = 'a4b00000-0000-4000-8000-000000000002';
export const TIER_COMPLETE = 'a4b00000-0000-4000-8000-000000000003';
export const V_CAM = 'f4a00000-0000-4000-8000-000000000001';
export const V_WCK = 'f4a00000-0000-4000-8000-000000000002';
export const V_LMP = 'f4a00000-0000-4000-8000-000000000003';
export const V_OFF = 'f4a00000-0000-4000-8000-000000000004';
export const P_CAM = 'f4b00000-0000-4000-8000-000000000001';
export const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';
export const T_KIT = '2026-12-23T10:00:01.000123+00:00';
export const T_TIER = '2026-12-23T10:00:02.5+00:00';
export const T_TIER2 = '2026-12-23T10:05:00.25+00:00';

export const KIT_REF = { id: KIT_ID, name: 'Ganapathy Homam Kit', slug: 'ganapathy-homam-kit' } as const;

// ---------------------------------------------------------------------------------------------- factories

export function adminKit(over: Partial<AdminKit> = {}): AdminKit {
  return {
    id: KIT_ID,
    poojaId: null,
    slug: KIT_REF.slug,
    name: KIT_REF.name,
    nameTa: null,
    description: null,
    imagePath: null,
    sortOrder: 10,
    isActive: false,
    defaultTierId: TIER_BASIC,
    popularTierId: null,
    updatedAt: T_KIT,
    ...over,
  };
}

export function adminTier(over: Partial<AdminTier> = {}): AdminTier {
  return {
    id: TIER_BASIC,
    slug: 'basic',
    name: 'Basic',
    nameTa: null,
    description: null,
    sortOrder: 10,
    isActive: false,
    isDefault: false,
    isPopular: false,
    pricingMode: 'fixed',
    fixedPricePaise: 10000,
    discountType: 'none',
    discountValue: 0,
    includedCount: 2,
    optionalCount: 0,
    itemsTotalPaise: 11000,
    mrpTotalPaise: 14000,
    pricePaise: 10000,
    savingPaise: 1000,
    discountBp: 909,
    priceCheck: 'ok',
    availableKits: 5,
    limitingSku: 'TST-WCK',
    stockStatus: 'in_stock',
    updatedAt: T_TIER,
    ...over,
  };
}

type LineSeed = { variantId: string; sku: string; product: string; label: string; pricePaise: number; mrpPaise: number; productNameTa?: string | null };
export const ITEMS = {
  CAM: { variantId: V_CAM, sku: 'TST-CAM', product: 'Camphor tablets', label: '50 g', pricePaise: 5000, mrpPaise: 6000, productNameTa: 'கற்பூரம்' },
  WCK: { variantId: V_WCK, sku: 'TST-WCK', product: 'Cotton wicks', label: '100 pcs', pricePaise: 3000, mrpPaise: 4000 },
  LMP: { variantId: V_LMP, sku: 'TST-LMP', product: 'Brass lamp', label: '1 piece', pricePaise: 10000, mrpPaise: 12000 },
  OFF: { variantId: V_OFF, sku: 'TST-OFF', product: 'Sacred thread', label: '1 roll', pricePaise: 2000, mrpPaise: 2500 },
} as const satisfies Record<string, LineSeed>;
export type ItemCode = keyof typeof ITEMS;

/** "Camphor tablets, 50 g": the {item} of every Part B §15 announcement. */
export const itemName = (code: ItemCode): string => `${ITEMS[code].product}, ${ITEMS[code].label}`;

export function adminLine(code: ItemCode, over: Partial<AdminTierLine> = {}): AdminTierLine {
  const s: LineSeed = ITEMS[code];
  const quantity = over.quantity ?? 1;
  return {
    id: `c4c00000-0000-4000-8000-0000000000${String(Object.keys(ITEMS).indexOf(code) + 1).padStart(2, '0')}`,
    variantId: s.variantId,
    sku: s.sku,
    variantLabel: s.label,
    productId: P_CAM,
    productName: s.product,
    productNameTa: s.productNameTa ?? null,
    role: 'included',
    quantity,
    sortOrder: 10,
    pricePaise: s.pricePaise,
    mrpPaise: s.mrpPaise,
    lineTotalPaise: s.pricePaise * quantity,
    sharePaise: null,
    onHand: 20,
    reserved: 0,
    available: 20,
    lowStockThreshold: 5,
    lineStatus: 'in_stock',
    variantIsActive: true,
    productIsActive: true,
    ...over,
  };
}

export function variantHit(code: ItemCode, over: Partial<KitVariantHit> = {}): KitVariantHit {
  const s: LineSeed = ITEMS[code];
  return {
    variantId: s.variantId,
    sku: s.sku,
    label: s.label,
    labelTa: null,
    productId: P_CAM,
    productName: s.product,
    productNameTa: s.productNameTa ?? null,
    pricePaise: s.pricePaise,
    mrpPaise: s.mrpPaise,
    variantIsActive: true,
    productIsActive: true,
    stockStatus: 'in_stock',
    ...over,
  };
}

export function tierQuote(over: Partial<TierQuote> = {}): TierQuote {
  return {
    includedCount: 2,
    optionalCount: 0,
    itemsTotalPaise: 168500,
    mrpTotalPaise: 192000,
    pricePaise: 149900,
    savingPaise: 18600,
    discountBp: 1104,
    priceCheck: 'ok',
    availableKits: 4,
    stockStatus: 'in_stock',
    ...over,
  };
}

export function priceCheckRow(over: Partial<PriceCheckRow> = {}): PriceCheckRow {
  return {
    kitId: KIT_ID,
    kitName: KIT_REF.name,
    kitIsActive: true,
    tierId: TIER_COMPLETE,
    tierName: 'Complete',
    tierIsActive: true,
    pricingMode: 'calculated',
    pricePaise: 119500,
    itemsTotalPaise: 149400,
    mrpTotalPaise: 172100,
    discountBp: 2001,
    priceCheck: 'discount_over_limit',
    limitBp: 1500,
    ...over,
  };
}

export function kitUse(over: Partial<KitUsage> = {}): KitUsage {
  return {
    kitId: KIT_ID,
    kitName: KIT_REF.name,
    kitIsActive: true,
    tierId: TIER_BASIC,
    tierName: 'Basic',
    tierIsActive: true,
    role: 'included',
    pricingMode: 'calculated',
    ...over,
  };
}
