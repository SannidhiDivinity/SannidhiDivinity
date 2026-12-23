// Admin kit input schemas (04a spec Part A §5.1, AC-1–AC-4, AC-6, AC-9, AC-10, AC-13, AC-15, FR-6, FR-9). Zod v4. Pure.
// Money is parsed as text without floating point: whole rupees → paise via rupeesToPaise, one-decimal percent → basis
// points by string arithmetic. These schemas never compute a kit price: Postgres does (private.kit_price).
// Open points fixed by the tests: T11-1 TierInput accepts an optional tierId (uuid or null); T11-2 a blank Tamil name
// is refused here (the action maps a blank field to null first), a blank tier description becomes null.
import { z } from 'zod';
import { rupeesToPaise } from '@/lib/catalogue/rupees';
import {
  ExpectedUpdatedAt,
  ImageContentType,
  ImageExt,
  ImageSize,
  ListPage,
  ListQ,
  Rupees,
  SortOrder,
} from '@/lib/validation/admin-catalogue';
import { Slug } from '@/lib/validation/catalogue';
import { IdempotencyKey } from '@/lib/validation/staff-roles';

export const KIT_LINES_MAX = 40;
/** Rows per page of the admin kits list and the price-check list (Part B §8, §11). */
export const ADMIN_KITS_PAGE_SIZE = 25;
export const PRICE_CHECK_PAGE_SIZE = 25;
export const KIT_QTY_MAX = 999;

const Name = (max: number) => z.string().trim().min(1).max(max);
const NameTa = (max: number) => z.string().trim().min(1).max(max).nullable();

/** Whole rupees only ("1,499" → 149900 paise; "49.50" and "1499.00" refused), then min … max rupees. */
const WholeRupees = (min: number, max: number) =>
  Rupees.refine((r) => /^\d+$/.test(r))
    .transform(rupeesToPaise)
    .pipe(z.number().int().min(min * 100).max(max * 100));

const PERCENT_ONE_DECIMAL = /^(\d{1,2})(?:\.(\d))?$/;

/** "12.5" → 1250 basis points by string arithmetic (never Number(x) * 100). Call only on a matching string. */
function toBasisPoints(s: string): number {
  const m = PERCENT_ONE_DECIMAL.exec(s);
  if (!m) throw new RangeError('toBasisPoints: not a one-decimal percentage');
  return Number.parseInt(m[1] ?? '0', 10) * 100 + Number.parseInt(m[2] ?? '0', 10) * 10;
}

/** 0.1 % … 90 %, at most one decimal → 10 … 9000 basis points. */
const PercentOneDecimal = z
  .string()
  .trim()
  .regex(PERCENT_ONE_DECIMAL)
  .transform(toBasisPoints)
  .pipe(z.number().int().min(10).max(9000));

export const PoojaTypeInput = z.object({ name: Name(40), nameTa: NameTa(40), slug: Slug, sortOrder: SortOrder }).strict();
export type PoojaTypeInput = z.infer<typeof PoojaTypeInput>;

export const PoojaInput = z
  .object({
    poojaTypeId: z.uuid().nullable(),
    name: Name(120),
    nameTa: NameTa(120),
    slug: Slug,
    description: z.string().max(2000).nullable(),
    sortOrder: SortOrder,
  })
  .strict();
export type PoojaInput = z.infer<typeof PoojaInput>;

export const KitInput = z
  .object({
    poojaId: z.uuid().nullable(),
    name: Name(120),
    nameTa: NameTa(120),
    slug: Slug,
    description: z.string().max(2000).nullable(),
    sortOrder: SortOrder,
    defaultTierId: z.uuid().nullable(),
  })
  .strict();
export type KitInput = z.infer<typeof KitInput>;

export const KitLine = z
  .object({
    variantId: z.uuid(),
    role: z.enum(['included', 'optional']),
    quantity: z.coerce.number().int().min(1).max(KIT_QTY_MAX), // the action passes NaN for a blank field (03b C22)
    seenPricePaise: z.number().int().positive(),
    seenMrpPaise: z.number().int().positive(),
  })
  .strict();
export type KitLine = z.infer<typeof KitLine>;

export const KitDiscount = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('percent'), value: PercentOneDecimal }),
  z.object({ type: z.literal('amount'), value: WholeRupees(1, 100_000) }),
]);

export const KitPricing = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed'), price: WholeRupees(1, 1_000_000) }),
  z.object({ mode: z.literal('calculated'), discount: KitDiscount }),
]);
export type KitPricing = z.infer<typeof KitPricing>;

export const TierInput = z
  .object({
    kitId: z.uuid(),
    tierId: z.uuid().nullable().optional(),
    name: Name(40),
    nameTa: NameTa(40),
    slug: Slug.max(40),
    description: z
      .string()
      .trim()
      .max(80)
      .transform((s) => s || null)
      .nullable(),
    sortOrder: SortOrder,
    isPopular: z.boolean(),
    pricing: KitPricing,
    lines: z.array(KitLine).max(KIT_LINES_MAX),
    expectedUpdatedAt: ExpectedUpdatedAt.nullable(),
    idempotencyKey: IdempotencyKey,
  })
  .strict()
  .refine((v) => new Set(v.lines.map((l) => `${l.variantId}:${l.role}`)).size === v.lines.length, { path: ['lines'] });
export type TierInput = z.infer<typeof TierInput>;

export type DbPricing = {
  p_pricing_mode: 'fixed' | 'calculated';
  p_fixed_price_paise: number | null;
  p_discount_type: 'none' | 'percent' | 'amount';
  p_discount_value: number;
};

/** Parsed pricing → the four save_kit_tier / admin_kit_tier_preview pricing arguments. */
export function toDbPricing(p: KitPricing): DbPricing {
  if (p.mode === 'fixed') {
    return { p_pricing_mode: 'fixed', p_fixed_price_paise: p.price, p_discount_type: 'none', p_discount_value: 0 };
  }
  const d = p.discount;
  return {
    p_pricing_mode: 'calculated',
    p_fixed_price_paise: null,
    p_discount_type: d.type,
    p_discount_value: d.type === 'none' ? 0 : d.value,
  };
}

export type DbLine = { variant_id: string; role: string; quantity: number; price_paise: number; mrp_paise: number };

/** Parsed lines → the p_lines jsonb array, order kept; price_paise / mrp_paise are the values the editor showed (AC-8). */
export function toDbLines(lines: readonly KitLine[]): DbLine[] {
  return lines.map((l) => ({
    variant_id: l.variantId,
    role: l.role,
    quantity: l.quantity,
    price_paise: l.seenPricePaise,
    mrp_paise: l.seenMrpPaise,
  }));
}

export const TierActiveInput = z.object({ tierId: z.uuid(), active: z.boolean(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export type TierActiveInput = z.infer<typeof TierActiveInput>;

export const KitDiscountLimitInput = z.object({ limit: PercentOneDecimal, expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export type KitDiscountLimitInput = z.infer<typeof KitDiscountLimitInput>;

// List URLs are parsed leniently (03a): plain objects, so each key can be checked on its own through .shape.
export const KitListQuery = z.object({
  q: ListQ.optional(),
  status: z.enum(['active', 'inactive']).optional(),
  pooja: z.union([z.uuid(), z.literal('none')]).optional(),
  page: ListPage.optional(),
});
export type KitListQuery = z.infer<typeof KitListQuery>;

export const PRICE_CHECK_STATUSES = ['above_mrp_total', 'above_items_total', 'discount_over_limit'] as const;
export type PriceCheckStatus = (typeof PRICE_CHECK_STATUSES)[number] | 'ok';

export const PriceCheckQuery = z.object({
  show: z.enum(PRICE_CHECK_STATUSES).optional(),
  page: ListPage.optional(),
});
export type PriceCheckQuery = z.infer<typeof PriceCheckQuery>;

export const KitImageEntity = z.enum(['kits', 'poojas']);
export type KitImageEntity = z.infer<typeof KitImageEntity>;

export const KitImageUploadRequest = z
  .object({ entity: KitImageEntity, id: z.uuid(), contentType: ImageContentType, size: ImageSize, idempotencyKey: IdempotencyKey })
  .strict();
export type KitImageUploadRequest = z.infer<typeof KitImageUploadRequest>;

export const AttachKitImageInput = z
  .object({ entity: KitImageEntity, id: z.uuid(), imageId: z.uuid(), ext: ImageExt, expectedUpdatedAt: ExpectedUpdatedAt })
  .strict();
export type AttachKitImageInput = z.infer<typeof AttachKitImageInput>;

export const RemoveKitImageInput = z.object({ entity: KitImageEntity, id: z.uuid(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export type RemoveKitImageInput = z.infer<typeof RemoveKitImageInput>;
