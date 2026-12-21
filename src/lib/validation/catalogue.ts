// Public catalogue API input validation and DTO types (spec Part A §5.2; C6 q max 100; C8 no 'featured'). Zod v4.
import { z } from 'zod';

export const Slug = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const CATALOGUE_SORTS = ['popular', 'price_asc', 'price_desc', 'newest', 'relevance'] as const;
export type CatalogueSort = (typeof CATALOGUE_SORTS)[number];

export const Q_MIN = 2;
export const Q_MAX = 100;
export const PAGE_SIZE = 24;
export const MAX_OFFSET = 10_000;

const emptyToUndef = (v: unknown) => (v === '' ? undefined : v);
export const Paise = z.coerce.number().int().min(0).max(100_000_000);

export const ListProductsQuery = z
  .object({
    category: z.preprocess(emptyToUndef, Slug.optional()),
    q: z.preprocess(emptyToUndef, z.string().trim().min(Q_MIN).max(Q_MAX).optional()),
    minPricePaise: z.preprocess(emptyToUndef, Paise.optional()),
    maxPricePaise: z.preprocess(emptyToUndef, Paise.optional()),
    inStock: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    sort: z.enum(CATALOGUE_SORTS).optional(), // default: relevance with q, else popular
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(48).default(PAGE_SIZE),
  })
  .strict()
  .refine((v) => v.minPricePaise === undefined || v.maxPricePaise === undefined || v.minPricePaise <= v.maxPricePaise, {
    path: ['maxPricePaise'],
    message: 'max below min',
  })
  .refine((v) => (v.page - 1) * v.pageSize <= MAX_OFFSET, { path: ['page'], message: 'page too far' })
  .refine((v) => v.sort !== 'relevance' || v.q !== undefined, { path: ['sort'], message: 'relevance needs q' });
export type ListProductsQuery = z.infer<typeof ListProductsQuery>;

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type ImageDto = { url: string; alt: string; width: number; height: number };
export type CategoryDto = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  imageUrl: string | null;
  productCount: number;
  children: CategoryDto[];
};
export type ProductCardDto = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  category: { slug: string; name: string };
  pricePaise: number;
  mrpPaise: number;
  discountPercent: number | null;
  variantCount: number;
  stockStatus: StockStatus;
  image: ImageDto | null;
};
export type FacetCategory = { slug: string; name: string; parentSlug: string | null; count: number };
export type ListMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  facets: { categories: FacetCategory[]; price: { minPaise: number | null; maxPaise: number | null } };
};
export type VariantDto = {
  id: string;
  sku: string;
  label: string;
  labelTa: string | null;
  pricePaise: number;
  mrpPaise: number;
  discountPercent: number | null;
  weightGrams: number | null;
  stockStatus: StockStatus;
};
export type ProductDetailDto = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  specifications: { label: string; value: string }[];
  breadcrumb: { slug: string; name: string }[]; // [parent?, category]
  images: ImageDto[];
  variants: VariantDto[];
  defaultVariantId: string;
};
