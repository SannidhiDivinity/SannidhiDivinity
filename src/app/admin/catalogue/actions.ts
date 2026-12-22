'use server';
// Catalogue server actions (03a spec Part A FR-1, FR-3, FR-4, FR-5, FR-11, AC-25, AC-34, AC-38, AC-40, §5.2, §5.3;
// C16). Each action: requireActionRole('write.catalogue') → Zod → one service call with the caller's
// user-scoped client → ActionResult; revalidates /admin/ paths only. Never throws, never redirects.
import { z } from 'zod';
import {
  AltText,
  AttachCategoryImageInput,
  AttachImageInput,
  CategoryImageUploadRequest,
  CategoryInput,
  ExpectedUpdatedAt,
  ImageUploadRequest,
  ProductInput,
  VariantInput,
} from '@/lib/validation/admin-catalogue';
import { BulkPriceApplyRow, BulkPriceRule, parseApplyRows } from '@/lib/validation/admin-stock';
import { IdempotencyKey } from '@/lib/validation/staff-roles';
import { messages } from '@/lib/i18n/messages/en';
import * as catalogue from '@/server/services/admin-catalogue';
import * as images from '@/server/services/admin-images';
import { applyBulkPrices } from '@/server/services/admin-pricing';
import type { ActionResult } from '../_shared/action-result';
import { ActiveFlag, list, optional, parseBoth, parseWith, runAction, text } from '../_shared/run-action';

const CATALOGUE = '/admin/catalogue';
const CATEGORIES = '/admin/catalogue/categories';
const categoryPath = (id: string) => `${CATEGORIES}/${id}`;
const productPath = (id: string) => `${CATALOGUE}/products/${id}`;

const Id = z.uuid();
const Token = z.object({ expectedUpdatedAt: ExpectedUpdatedAt });
const WithKey = z.object({ idempotencyKey: IdempotencyKey });

// ---------------------------------------------------------------- form → schema input

const categoryFields = (fd: FormData) => ({
  name: text(fd, 'name'),
  nameTa: optional(fd, 'nameTa'),
  slug: text(fd, 'slug'),
  parentId: optional(fd, 'parentId'),
  sortOrder: text(fd, 'sortOrder') || '0',
});

/** AC-6: specLabel[] / specValue[] pairs in order; a pair with both blank is dropped. */
function specifications(fd: FormData): { label: string; value: string }[] {
  const labels = list(fd, 'specLabel');
  const values = list(fd, 'specValue');
  const out: { label: string; value: string }[] = [];
  for (let i = 0; i < Math.max(labels.length, values.length); i += 1) {
    const label = labels[i] ?? '';
    const value = values[i] ?? '';
    if (label.trim() === '' && value.trim() === '') continue;
    out.push({ label, value });
  }
  return out;
}

const productFields = (fd: FormData) => ({
  categoryId: text(fd, 'categoryId'),
  name: text(fd, 'name'),
  nameTa: optional(fd, 'nameTa'),
  slug: text(fd, 'slug'),
  description: optional(fd, 'description'),
  specifications: specifications(fd),
  sortOrder: text(fd, 'sortOrder') || '0',
});

const variantFields = (fd: FormData) => ({
  sku: text(fd, 'sku'),
  label: text(fd, 'label'),
  labelTa: optional(fd, 'labelTa'),
  price: text(fd, 'price'),
  mrp: text(fd, 'mrp'),
  weightGrams: optional(fd, 'weightGrams'),
  lowStockThreshold: text(fd, 'lowStockThreshold') || '5',
  sortOrder: text(fd, 'sortOrder') || '0',
});

const tokenField = (fd: FormData) => ({ expectedUpdatedAt: text(fd, 'expectedUpdatedAt') });

// The token is passed on as the submitted string (C22); the schema only checks its shape.
const UpdateMeta = z.object({ id: Id }).extend(Token.shape);
const ToggleInput = z.object({ id: Id, active: ActiveFlag }).extend(Token.shape);

// ---------------------------------------------------------------- categories

export async function createCategoryAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.createCategory>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(CategoryInput.extend(WithKey.shape), { ...categoryFields(fd), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, { idempotencyKey, ...input }) => catalogue.createCategory(db, userId, input, idempotencyKey),
    (_i, r) => [CATALOGUE, CATEGORIES, categoryPath(r.category.id)],
  );
}

export async function updateCategoryAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.updateCategory>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(CategoryInput.extend(UpdateMeta.shape), { ...categoryFields(fd), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt, ...input }) => catalogue.updateCategory(db, id, input, expectedUpdatedAt),
    ({ id }) => [CATALOGUE, CATEGORIES, categoryPath(id)],
  );
}

export async function setCategoryActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.setCategoryActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ToggleInput, { id: text(fd, 'id'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => catalogue.setCategoryActive(db, id, active, expectedUpdatedAt),
    ({ id }) => [CATALOGUE, CATEGORIES, categoryPath(id)],
  );
}

/** AC-40 remove: image_path → null; the Storage object is kept. */
export async function removeCategoryImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.setCategoryImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(UpdateMeta, { id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt }) => catalogue.setCategoryImage(db, id, null, expectedUpdatedAt),
    ({ id }) => [CATEGORIES, categoryPath(id)],
  );
}

export async function createCategoryImageUploadAction(
  _prev: unknown,
  formData: FormData,
): Promise<ActionResult<Awaited<ReturnType<typeof images.createCategoryImageUpload>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(CategoryImageUploadRequest, {
        categoryId: text(fd, 'categoryId'),
        contentType: text(fd, 'contentType'),
        size: Number(text(fd, 'size') || Number.NaN),
        idempotencyKey: text(fd, 'idempotencyKey'),
      }),
    ({ db, userId }, input) => images.createCategoryImageUpload(db, userId, input),
    ({ categoryId }) => [categoryPath(categoryId)],
  );
}

export async function attachCategoryImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.attachCategoryImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(AttachCategoryImageInput, {
        categoryId: text(fd, 'categoryId'),
        imageId: text(fd, 'imageId'),
        ext: text(fd, 'ext'),
        ...tokenField(fd),
      }),
    ({ db }, input) => images.attachCategoryImage(db, input),
    ({ categoryId }) => [CATALOGUE, CATEGORIES, categoryPath(categoryId)],
  );
}

// ---------------------------------------------------------------- products

export async function createProductAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.createProduct>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ProductInput.extend(WithKey.shape), { ...productFields(fd), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, { idempotencyKey, ...input }) => catalogue.createProduct(db, userId, input, idempotencyKey),
    (_i, r) => [CATALOGUE, productPath(r.product.id)],
  );
}

export async function updateProductAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.updateProduct>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ProductInput.extend(UpdateMeta.shape), { ...productFields(fd), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt, ...input }) => catalogue.updateProduct(db, id, input, expectedUpdatedAt),
    ({ id }) => [CATALOGUE, productPath(id)],
  );
}

export async function setProductActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.setProductActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ToggleInput, { id: text(fd, 'id'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => catalogue.setProductActive(db, id, active, expectedUpdatedAt),
    ({ id }) => [CATALOGUE, productPath(id)],
  );
}

// ---------------------------------------------------------------- variants

const VariantCreate = z.object({ productId: Id, idempotencyKey: IdempotencyKey });
const VariantMeta = z.object({ id: Id, productId: Id }).extend(Token.shape);

/** VariantInput carries refines (it cannot be extended), so its id/key/token fields are parsed beside it. */
function parseVariant<M extends z.ZodObject>(meta: M, fd: FormData, metaValues: Record<string, unknown>) {
  return parseBoth(parseWith(VariantInput, variantFields(fd)), parseWith(meta, metaValues));
}

export async function createVariantAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.createVariant>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseVariant(VariantCreate, fd, { productId: text(fd, 'productId'), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, [input, meta]) => catalogue.createVariant(db, userId, meta.productId, input, meta.idempotencyKey),
    ([, meta]) => [CATALOGUE, productPath(meta.productId)],
  );
}

export async function updateVariantAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.updateVariant>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseVariant(VariantMeta, fd, { id: text(fd, 'id'), productId: text(fd, 'productId'), ...tokenField(fd) }),
    ({ db }, [input, meta]) => catalogue.updateVariant(db, meta.id, input, meta.expectedUpdatedAt),
    ([, meta]) => [CATALOGUE, productPath(meta.productId)],
  );
}

const VariantToggle = ToggleInput.extend({ productId: Id });

export async function setVariantActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof catalogue.setVariantActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(VariantToggle, { id: text(fd, 'id'), productId: text(fd, 'productId'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => catalogue.setVariantActive(db, id, active, expectedUpdatedAt),
    ({ productId }) => [CATALOGUE, productPath(productId)],
  );
}

// ---------------------------------------------------------------- product images

export async function createImageUploadAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.createImageUpload>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(ImageUploadRequest, {
        productId: text(fd, 'productId'),
        contentType: text(fd, 'contentType'),
        size: Number(text(fd, 'size') || Number.NaN),
        idempotencyKey: text(fd, 'idempotencyKey'),
      }),
    ({ db, userId }, input) => images.createImageUpload(db, userId, input),
    ({ productId }) => [`${productPath(productId)}/images`],
  );
}

export async function attachImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.attachImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(AttachImageInput, {
        productId: text(fd, 'productId'),
        imageId: text(fd, 'imageId'),
        ext: text(fd, 'ext'),
        altText: text(fd, 'altText'),
      }),
    ({ db }, input) => images.attachImage(db, input),
    ({ productId }) => [CATALOGUE, productPath(productId), `${productPath(productId)}/images`],
  );
}

const ImageAlt = z.object({ id: Id, productId: Id, altText: AltText }).extend(Token.shape);

export async function updateImageAltAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.updateImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ImageAlt, { id: text(fd, 'id'), productId: text(fd, 'productId'), altText: text(fd, 'altText'), ...tokenField(fd) }),
    ({ db }, { id, altText, expectedUpdatedAt }) => images.updateImage(db, id, { altText }, expectedUpdatedAt),
    ({ productId }) => [`${productPath(productId)}/images`],
  );
}

const ImageToggle = ToggleInput.extend({ productId: Id });

export async function setImageActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.updateImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(ImageToggle, { id: text(fd, 'id'), productId: text(fd, 'productId'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => images.updateImage(db, id, { isActive: active }, expectedUpdatedAt),
    ({ productId }) => [CATALOGUE, productPath(productId), `${productPath(productId)}/images`],
  );
}

// AC-38: the full active order the page showed (repeated `expectedIds`) and one move; ImageReorder's caps (≤ 8).
const MoveInput = z.object({
  productId: Id,
  imageId: Id,
  direction: z.enum(['up', 'down', 'main']),
  expectedIds: z.array(Id).min(1).max(8),
});

export async function moveImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.moveImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(MoveInput, {
        productId: text(fd, 'productId'),
        imageId: text(fd, 'imageId'),
        direction: text(fd, 'direction'),
        expectedIds: list(fd, 'expectedIds'),
      }),
    ({ db }, { productId, imageId, direction, expectedIds }) => images.moveImage(db, productId, imageId, direction, expectedIds),
    ({ productId }) => [productPath(productId), `${productPath(productId)}/images`],
  );
}

// ---------------------------------------------------------------- 03b bulk prices (spec Part A AC-17–AC-24, FR-3, FR-5)

const BULK_PRICES = '/admin/catalogue/prices';
const ApplySelection = z.object({ rows: z.array(BulkPriceApplyRow).min(1).max(500), idempotencyKey: IdempotencyKey });

/**
 * The rule is parsed on its own so its errors land on the rule's fields (value, direction, mode, applyToMrp), not on
 * `rule`; the ticked rows (repeated `row` = "<uuid>:<pricePaise>:<mrpPaise>") and the key are parsed separately.
 * applyToMrp is true only for '1' (P2).
 */
function bulkApplyFields(fd: FormData) {
  const rule = parseWith(BulkPriceRule, {
    mode: text(fd, 'mode'),
    direction: optional(fd, 'direction') ?? undefined,
    value: text(fd, 'value'),
    applyToMrp: text(fd, 'applyToMrp') === '1',
  });
  const rows = parseApplyRows(list(fd, 'row'));
  let selection = parseWith(ApplySelection, { rows: rows ?? [], idempotencyKey: text(fd, 'idempotencyKey') });
  if (rows === null) {
    const fieldErrors = { ...(selection.ok ? {} : selection.error.fieldErrors) };
    delete fieldErrors.rows;
    fieldErrors.row = [messages.adminCatalogue.fields.invalid];
    selection = { ok: false, error: { code: 'VALIDATION_FAILED', message: messages.api.errors.validation, fieldErrors } };
  }
  return parseBoth(rule, selection);
}

export async function applyBulkPricesAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof applyBulkPrices>>>> {
  return runAction(
    'write.catalogue',
    formData,
    bulkApplyFields,
    ({ db, userId }, [rule, { rows, idempotencyKey }]) => applyBulkPrices(db, userId, { rule, rows, idempotencyKey }),
    () => [CATALOGUE, BULK_PRICES],
  );
}
