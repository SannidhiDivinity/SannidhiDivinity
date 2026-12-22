// Admin product and category images (03a spec Part A AC-3, AC-15–AC-17, AC-34, AC-38, AC-40, FR-1, FR-5, FR-8,
// §5.3 upload states, C19, C21, C22; D2, D4). Browser → signed upload URL → Storage; the server then downloads
// the object and verifies magic bytes, size and dimensions before recording it. Every call uses the caller's
// user-scoped client: the Storage policies (SA only) and the database triggers (8 active images, path guard)
// are the controls. Objects are only ever removed when the image being attached is rejected.
import 'server-only';
import { messages } from '@/lib/i18n/messages/en';
import type {
  AttachCategoryImageInput,
  AttachImageInput,
  CategoryImageUploadRequest,
  ImageExt,
  ImageUploadRequest,
} from '@/lib/validation/admin-catalogue';
import { sniffImage } from '@/server/images/sniff';
import { AppError, fromAdminPostgrest, internalError } from '@/server/http/errors';
import { idFromKey } from '@/server/http/idempotency';
import { setCategoryImage, toImage, type AdminImage } from '@/server/services/admin-catalogue';
import { assertId, assertToken, createIdempotent, loose, notFound, updateWithToken, type Row } from '@/server/services/admin-write';
import type { Db } from '@/server/supabase/server';

export const IMAGE_BUCKET = 'product-images';
export const MAX_ACTIVE_IMAGES = 8;
export const MAX_IMAGE_BYTES = 5_242_880;
export const MIN_LONGEST_SIDE = 800;
export const MAX_LONGEST_SIDE = 10_000;

const EXT_BY_TYPE: Record<string, ImageExt> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

export type UploadState =
  | { state: 'uploaded'; imageId: string; path: string }
  | { state: 'upload'; imageId: string; path: string; token: string };

// ---------------------------------------------------------------- Storage (the slice used here)

type StorageError = { message?: string; status?: number; statusCode?: string | number } | null;
type LooseBucket = {
  list(dir: string, options: { search: string; limit: number }): PromiseLike<{ data: { name: string }[] | null; error: StorageError }>;
  createSignedUploadUrl(path: string, options: { upsert: boolean }): PromiseLike<{ data: { token: string } | null; error: StorageError }>;
  download(path: string): PromiseLike<{ data: Blob | null; error: StorageError }>;
  remove(paths: string[]): PromiseLike<{ data: unknown; error: StorageError }>;
};

function bucket(db: Db): LooseBucket {
  return (db as unknown as { storage: { from(name: string): LooseBucket } }).storage.from(IMAGE_BUCKET);
}

function fromStorage(error: NonNullable<StorageError>, label: string): AppError {
  const status = Number(error.status ?? error.statusCode);
  if (status === 401 || status === 403) return new AppError('FORBIDDEN', 403, messages.api.errors.forbidden);
  return internalError(`storage ${label} status=${Number.isFinite(status) ? status : 'unknown'}`);
}

function extFor(contentType: string): ImageExt {
  const ext = EXT_BY_TYPE[contentType];
  if (!ext) throw new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation, { fieldErrors: { file: [messages.adminCatalogue.errors.imageType] } });
  return ext;
}

function imageInvalid(): AppError {
  const text = messages.adminCatalogue.errors.imageInvalid;
  return new AppError('IMAGE_INVALID', 400, text, { fieldErrors: { file: [text] } });
}

/** C21 step (2): an object at exactly `<dir>/<name>` (a prefix-only hit is not a match). */
async function objectExists(db: Db, dir: string, name: string): Promise<boolean> {
  const { data, error } = await bucket(db).list(dir, { search: name, limit: 1 });
  if (error) throw fromStorage(error, 'list');
  return (data ?? []).some((o) => o.name === name);
}

/** C21 steps (2) and (4): 'uploaded' when the object already exists, else a signed URL (upsert false). */
async function uploadOrSign(db: Db, dir: string, imageId: string, ext: ImageExt, beforeSign?: () => Promise<void>): Promise<UploadState> {
  const name = `${imageId}.${ext}`;
  const path = `${dir}/${name}`;
  if (await objectExists(db, dir, name)) return { state: 'uploaded', imageId, path };
  if (beforeSign) await beforeSign();
  const { data, error } = await bucket(db).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw error ? fromStorage(error, 'sign') : internalError('storage sign returned no token');
  return { state: 'upload', imageId, path, token: data.token };
}

/**
 * Downloads and checks the uploaded object (type by magic bytes = ext, ≤ 5 MB, longest side 800–10 000 px).
 * Any reject, a missing object included, removes exactly [path] and throws IMAGE_INVALID.
 */
async function verifyObject(db: Db, path: string, ext: ImageExt): Promise<{ width: number; height: number }> {
  const store = bucket(db);
  const { data, error } = await store.download(path);
  let measured: { width: number; height: number } | null = null;
  if (!error && data) {
    const bytes = new Uint8Array(await data.arrayBuffer());
    const sniffed = bytes.byteLength <= MAX_IMAGE_BYTES ? sniffImage(bytes) : null;
    if (sniffed && sniffed.type === ext) {
      const longest = Math.max(sniffed.width, sniffed.height);
      if (longest >= MIN_LONGEST_SIDE && longest <= MAX_LONGEST_SIDE) measured = { width: sniffed.width, height: sniffed.height };
    }
  }
  if (measured) return measured;
  await store.remove([path]);
  throw imageInvalid();
}

// ---------------------------------------------------------------- product images

async function imageById(db: Db, id: string): Promise<Row | null> {
  const { data, error } = await loose(db).from('product_images').select('*').eq('id', id).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  return (data as Row | null) ?? null;
}

async function activeImages(db: Db, productId: string): Promise<Row[]> {
  const { data, error } = await loose(db)
    .from('product_images')
    .select('*')
    .eq('product_id', productId)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw fromAdminPostgrest(error);
  return (data ?? []) as Row[];
}

/** Spec §5.3, AC-15/AC-17: max(sort_order) over ALL the product's images (hidden keep theirs) + 10. */
async function nextSortOrder(db: Db, productId: string): Promise<number> {
  const { data, error } = await loose(db).from('product_images').select('sort_order').eq('product_id', productId);
  if (error) throw fromAdminPostgrest(error);
  return ((data ?? []) as Row[]).reduce((max, r) => Math.max(max, Number(r.sort_order ?? 0)), 0) + 10;
}

function idempotencyConflict(): AppError {
  return new AppError('IDEMPOTENCY_CONFLICT', 409, messages.catalogue.errors.idempotencyConflict);
}

export async function createImageUpload(
  db: Db,
  userId: string,
  req: ImageUploadRequest,
): Promise<{ state: 'attached'; image: AdminImage } | UploadState> {
  const productId = assertId(req.productId);
  const ext = extFor(req.contentType);
  const imageId = idFromKey(userId, req.idempotencyKey);

  const existing = await imageById(db, imageId);
  if (existing) {
    if (existing.product_id !== productId) throw idempotencyConflict();
    return { state: 'attached', image: toImage(existing) };
  }
  return uploadOrSign(db, `products/${productId}`, imageId, ext, async () => {
    if ((await activeImages(db, productId)).length >= MAX_ACTIVE_IMAGES) throw fromAdminPostgrest({ code: 'P0001', message: 'IMAGE_LIMIT' });
  });
}

export async function attachImage(db: Db, input: AttachImageInput): Promise<{ image: AdminImage; replayed: boolean }> {
  const productId = assertId(input.productId);
  const imageId = assertId(input.imageId);
  const path = `products/${productId}/${imageId}.${input.ext}`;

  const existing = await imageById(db, imageId);
  if (existing) {
    if (existing.product_id !== productId || existing.storage_path !== path) throw idempotencyConflict();
    return { image: toImage(existing), replayed: true };
  }

  const { width, height } = await verifyObject(db, path, input.ext);
  const row = {
    product_id: productId,
    storage_path: path,
    alt_text: input.altText,
    width,
    height,
    sort_order: await nextSortOrder(db, productId),
    is_active: true,
  };
  try {
    const res = await createIdempotent(db, 'product_images', imageId, row, ['product_id', 'storage_path']);
    return { image: toImage(res.row), replayed: res.replayed };
  } catch (e) {
    // AC-16: another admin filled the 8th slot meanwhile; the verified object is not kept.
    if (e instanceof AppError && e.code === 'IMAGE_LIMIT') await bucket(db).remove([path]);
    throw e;
  }
}

const imageCurrent = (r: Row) => {
  const i = toImage(r);
  return { altText: i.altText, isActive: i.isActive };
};

export async function updateImage(
  db: Db,
  id: string,
  patch: { altText?: string; isActive?: boolean },
  expectedUpdatedAt: string,
): Promise<{ image: AdminImage; replayed: boolean }> {
  const token = assertToken(expectedUpdatedAt);
  const imageId = assertId(id);
  const values: Row = {};
  if (patch.altText !== undefined) values.alt_text = patch.altText;
  if (patch.isActive !== undefined) values.is_active = patch.isActive;
  const replayKeys = Object.keys(values);

  if (patch.isActive === true) {
    // AC-17: a shown image goes last.
    const current = await imageById(db, imageId);
    if (!current) throw notFound();
    if (current.is_active !== true) {
      values.sort_order = await nextSortOrder(db, String(current.product_id));
    }
  }
  const res = await updateWithToken(db, 'product_images', imageId, values, token, imageCurrent, replayKeys);
  return { image: toImage(res.row), replayed: res.replayed };
}

export async function moveImage(
  db: Db,
  productId: string,
  imageId: string,
  direction: 'up' | 'down' | 'main',
  expectedIds: string[],
): Promise<AdminImage[]> {
  const pid = assertId(productId);
  const from = expectedIds.indexOf(imageId);
  const to = direction === 'up' ? from - 1 : direction === 'down' ? from + 1 : 0;
  if (from < 0 || from === to || to < 0 || to >= expectedIds.length) {
    throw new AppError('VALIDATION_FAILED', 400, messages.adminCatalogue.errors.imageOrderChanged);
  }
  const newIds = [...expectedIds];
  if (direction === 'main') {
    newIds.splice(from, 1);
    newIds.unshift(imageId);
  } else {
    [newIds[from], newIds[to]] = [newIds[to] as string, newIds[from] as string];
  }
  const { error } = await loose(db).rpc('reorder_product_images', {
    p_product_id: pid,
    p_expected_ids: expectedIds,
    p_new_ids: newIds,
  });
  if (error) throw fromAdminPostgrest(error);
  return (await activeImages(db, pid)).map(toImage);
}

// ---------------------------------------------------------------- category image (C19, C21, AC-3, AC-40)

export async function createCategoryImageUpload(
  db: Db,
  userId: string,
  req: CategoryImageUploadRequest,
): Promise<{ state: 'attached'; categoryUpdatedAt: string } | UploadState> {
  const categoryId = assertId(req.categoryId);
  const ext = extFor(req.contentType);
  const imageId = idFromKey(userId, req.idempotencyKey);
  const dir = `categories/${categoryId}`;

  const { data, error } = await loose(db).from('categories').select('id, image_path, updated_at').eq('id', categoryId).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  const cat = data as Row | null;
  if (!cat) throw notFound();
  if (cat.image_path === `${dir}/${imageId}.${ext}`) return { state: 'attached', categoryUpdatedAt: String(cat.updated_at) };
  return uploadOrSign(db, dir, imageId, ext);
}

export async function attachCategoryImage(db: Db, input: AttachCategoryImageInput): Promise<{ updatedAt: string; replayed: boolean }> {
  const token = assertToken(input.expectedUpdatedAt);
  const categoryId = assertId(input.categoryId);
  const imageId = assertId(input.imageId);
  const path = `categories/${categoryId}/${imageId}.${input.ext}`;

  const { data, error } = await loose(db).from('categories').select('id, image_path, updated_at').eq('id', categoryId).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  const cat = data as Row | null;
  if (!cat) throw notFound();
  if (cat.image_path === path) return { updatedAt: String(cat.updated_at), replayed: true };

  await verifyObject(db, path, input.ext);
  return setCategoryImage(db, categoryId, path, token);
}
