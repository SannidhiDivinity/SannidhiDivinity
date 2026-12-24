// Public kit and pooja query validation and DTO types (04a spec Part A §5.1 "Public", AC-19, AC-21–AC-25; Part B §1
// "URL state"). Zod v4. Pure. Page rules are exactly the 02 ListProductsQuery rules (page ≥ 1, pageSize 1–48,
// offset ≤ 10 000). The /api/v1 schemas are strict; the storefront pages parse leniently (an invalid value is
// treated as absent, never an error page). DTOs carry statuses only, never a stock number (AC-19).
import { z } from 'zod';
import { MAX_OFFSET, PAGE_SIZE, Slug, type ImageDto, type StockStatus } from '@/lib/validation/catalogue';

const emptyToUndef = (v: unknown) => (v === '' ? undefined : v);
const TierSlug = Slug.max(40);
const Page = z.coerce.number().int().min(1);
const PageSize = z.coerce.number().int().min(1).max(48);
const withinOffset = (v: { page: number; pageSize: number }) => (v.page - 1) * v.pageSize <= MAX_OFFSET;

export const ListPoojasQuery = z
  .object({
    type: z.preprocess(emptyToUndef, Slug.optional()),
    page: Page.default(1),
    pageSize: PageSize.default(PAGE_SIZE),
  })
  .strict()
  .refine(withinOffset, { path: ['page'], message: 'page too far' });
export type ListPoojasQuery = z.infer<typeof ListPoojasQuery>;

export const ListKitsQuery = z
  .object({ page: Page.default(1), pageSize: PageSize.default(PAGE_SIZE) })
  .strict()
  .refine(withinOffset, { path: ['page'], message: 'page too far' });
export type ListKitsQuery = z.infer<typeof ListKitsQuery>;

export const KitPageQuery = z.object({ tier: z.preprocess(emptyToUndef, TierSlug.optional()) }).strict();
export type KitPageQuery = z.infer<typeof KitPageQuery>;

// ---- lenient storefront parsing (searchParams as Next.js passes them)

export type PageParams = Record<string, string | string[] | undefined>;

function first(params: PageParams, key: string): string | undefined {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** A whole page number ≥ 1 whose offset stays within 10 000 (24 per page); anything else → 1. */
function lenientPage(params: PageParams): number {
  const parsed = Page.safeParse(first(params, 'page') ?? '1');
  if (!parsed.success || (parsed.data - 1) * PAGE_SIZE > MAX_OFFSET) return 1;
  return parsed.data;
}

function lenientSlug(params: PageParams, key: string, schema: z.ZodType<string>): string | undefined {
  const raw = first(params, key);
  if (raw === undefined || raw === '') return undefined;
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** /poojas ?type=&page= */
export function parsePoojaListParams(params: PageParams): ListPoojasQuery {
  const type = lenientSlug(params, 'type', Slug);
  const out: ListPoojasQuery = { page: lenientPage(params), pageSize: PAGE_SIZE };
  if (type !== undefined) out.type = type;
  return out;
}

/** /kits ?page= */
export function parseKitListParams(params: PageParams): ListKitsQuery {
  return { page: lenientPage(params), pageSize: PAGE_SIZE };
}

/** /kits/[slug] ?tier= */
export function parseKitPageParams(params: PageParams): KitPageQuery {
  const tier = lenientSlug(params, 'tier', TierSlug);
  return tier === undefined ? {} : { tier };
}

// ---- DTOs (§5.1)

export type KitLineDto = {
  productName: string;
  productNameTa: string | null;
  productSlug: string | null;
  variantLabel: string;
  variantLabelTa: string | null;
  sku: string | null;
  quantity: number;
  pricePaise: number | null;
  image: ImageDto | null;
  stockStatus: StockStatus;
};
export type KitTierDto = {
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  isDefault: boolean;
  isPopular: boolean;
  pricePaise: number;
  itemsTotalPaise: number;
  savingPaise: number;
  stockStatus: StockStatus;
  included: KitLineDto[];
  optional: KitLineDto[];
};
export type KitDetailDto = {
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  image: ImageDto | null;
  pooja: { slug: string; name: string; nameTa: string | null } | null;
  tiers: KitTierDto[];
  selectedTierSlug: string;
};
export type KitCardDto = {
  slug: string;
  name: string;
  nameTa: string | null;
  image: ImageDto | null;
  pooja: { slug: string; name: string } | null;
  tierCount: number;
  pricePaise: number;
  priceVaries: boolean;
  stockStatus: StockStatus;
};
export type PoojaCardDto = {
  slug: string;
  name: string;
  nameTa: string | null;
  image: ImageDto | null;
  type: { slug: string; name: string } | null;
  kitCount: number;
};
export type PoojaDetailDto = Omit<PoojaCardDto, 'kitCount'> & { description: string | null; kits: KitCardDto[] };
export type PoojaTypeDto = { slug: string; name: string; nameTa: string | null; poojaCount: number };
export type OfferingsDto = { hasKits: boolean; hasPoojas: boolean };
