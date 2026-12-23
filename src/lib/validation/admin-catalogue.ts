// Admin catalogue input schemas (03a spec Part A §5.2, C14, C19, C22). Zod v4. Pure.
// Two deliberate differences from the §5.2 snippet (plan.md "Deviations from plan", builder step 7):
//   - VariantInput's money refines skip a price/mrp that failed `Rupees`, so "17.999" is a field error, not a throw.
//   - ExpectedUpdatedAt allows 0–6 fractional-second digits only (Postgres timestamptz precision, Part C AC-34).
import { z } from 'zod';
import { rupeesToPaise } from '@/lib/catalogue/rupees';
import { Slug } from '@/lib/validation/catalogue';
import { IdempotencyKey } from '@/lib/validation/staff-roles';

const RUPEES_PATTERN = /^\d{1,7}(\.\d{1,2})?$/;

export const Rupees = z
  .string()
  .trim()
  .transform((s) => s.replaceAll(',', ''))
  .pipe(z.string().regex(RUPEES_PATTERN)); // "1,799.50" ok; → paise via rupeesToPaise
export const Sku = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/);
export const SpecList = z
  .array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(120) }))
  .max(20);

export const SortOrder = z.coerce.number().int().min(-100000).max(100000);

export const CategoryInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    nameTa: z.string().trim().min(1).max(80).nullable(),
    slug: Slug,
    parentId: z.uuid().nullable(),
    sortOrder: SortOrder,
  })
  .strict();
export type CategoryInput = z.infer<typeof CategoryInput>;

export const ProductInput = z
  .object({
    categoryId: z.uuid(),
    name: z.string().trim().min(1).max(120),
    nameTa: z.string().trim().min(1).max(120).nullable(),
    slug: Slug,
    description: z.string().max(5000).nullable(),
    specifications: SpecList,
    sortOrder: SortOrder,
  })
  .strict();
export type ProductInput = z.infer<typeof ProductInput>;

/** Paise for a value that already passed `Rupees`; null when it did not (its own field carries the issue). */
const paiseOrNull = (v: unknown): number | null =>
  typeof v === 'string' && RUPEES_PATTERN.test(v) ? rupeesToPaise(v) : null;

export const VariantInput = z
  .object({
    sku: Sku,
    label: z.string().trim().min(1).max(60),
    labelTa: z.string().trim().min(1).max(60).nullable(),
    price: Rupees,
    mrp: Rupees,
    weightGrams: z.coerce.number().int().min(1).max(1_000_000).nullable(),
    lowStockThreshold: z.coerce.number().int().min(0).max(100_000),
    sortOrder: SortOrder,
  })
  .strict()
  .refine(
    (v) => {
      const price = paiseOrNull(v.price);
      return price === null || (price > 0 && price <= 100_000_000);
    },
    { path: ['price'] },
  )
  .refine(
    (v) => {
      const price = paiseOrNull(v.price);
      const mrp = paiseOrNull(v.mrp);
      return price === null || mrp === null || mrp >= price;
    },
    { path: ['mrp'] },
  );
export type VariantInput = z.infer<typeof VariantInput>;

export const ImageContentType = z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
export const ImageSize = z.number().int().min(1).max(5_242_880);

export const ImageUploadRequest = z
  .object({ productId: z.uuid(), contentType: ImageContentType, size: ImageSize, idempotencyKey: IdempotencyKey })
  .strict();
export type ImageUploadRequest = z.infer<typeof ImageUploadRequest>;

export const AltText = z.string().trim().min(3).max(200);

export const ReceiveInput = z
  .object({
    variantId: z.uuid(),
    quantity: z.coerce.number().int().min(1).max(100_000),
    note: z.string().trim().min(3).max(200),
    reference: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._:-]{1,100}$/)
      .nullable(),
    idempotencyKey: IdempotencyKey,
  })
  .strict();
export type ReceiveInput = z.infer<typeof ReceiveInput>;

// Token rule (C22): the PostgREST `updated_at` string is carried verbatim (never through Date) and compared
// in Postgres as timestamptz. Postgres keeps microseconds, so more than 6 fractional digits is never a token.
export const ExpectedUpdatedAt = z.iso
  .datetime({ offset: true })
  .refine((v) => !/\.\d{7,}/.test(v), { message: 'At most 6 fractional-second digits' }); // AC-34
export type ExpectedUpdatedAt = z.infer<typeof ExpectedUpdatedAt>;

export const ImageExt = z.enum(['jpg', 'png', 'webp', 'avif']); // from contentType: jpeg→jpg, png, webp, avif
export type ImageExt = z.infer<typeof ImageExt>;

export const AttachImageInput = z
  .object({ productId: z.uuid(), imageId: z.uuid(), ext: ImageExt, altText: AltText })
  .strict(); // AC-15 step 4–5
export type AttachImageInput = z.infer<typeof AttachImageInput>;

export const CategoryImageUploadRequest = z
  .object({ categoryId: z.uuid(), contentType: ImageContentType, size: ImageSize, idempotencyKey: IdempotencyKey })
  .strict(); // AC-3, AC-40
export type CategoryImageUploadRequest = z.infer<typeof CategoryImageUploadRequest>;

export const AttachCategoryImageInput = z
  .object({ categoryId: z.uuid(), imageId: z.uuid(), ext: ImageExt, expectedUpdatedAt: ExpectedUpdatedAt })
  .strict(); // AC-40 replace
export type AttachCategoryImageInput = z.infer<typeof AttachCategoryImageInput>;

export const ListQ = z.string().trim().min(2).max(100);
const StockFilter = z.enum(['in_stock', 'low_stock', 'out_of_stock']);
export const ListPage = z.coerce.number().int().min(1).max(401);

export const ProductListQuery = z.object({
  q: ListQ.optional(),
  category: z.uuid().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  stock: StockFilter.optional(),
  page: ListPage.optional(),
}); // AC-5; status → p_active; offset = (page−1)×25
export type ProductListQuery = z.infer<typeof ProductListQuery>;
// List URLs are parsed leniently (admin-search-params.ts / inventory-search-params.ts): each key is checked
// with its field schema on its own; an invalid key is dropped (never an error page), so SQL never sees an invalid q.

export const ImageReorder = z
  .object({ productId: z.uuid(), expectedIds: z.array(z.uuid()).max(8), newIds: z.array(z.uuid()).max(8) })
  .strict(); // AC-38
export type ImageReorder = z.infer<typeof ImageReorder>;

export const StockListQuery = z.object({
  q: ListQ.optional(),
  stock: StockFilter.optional(),
  page: ListPage.optional(),
});
export type StockListQuery = z.infer<typeof StockListQuery>;
