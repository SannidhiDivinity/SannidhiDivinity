// 03a step 11 — product and category image services (spec Part A AC-3, AC-15, AC-16, AC-17, AC-34, AC-38, AC-40,
// FR-1, FR-5, FR-8, §5.2, §5.3 upload states, C19, C21, C22; D2, D4; Part C rows AC-3, AC-15, AC-16, AC-17,
// AC-34, AC-38, AC-40 and §4 "fake Storage"). Fake: tests/fixtures/fake-admin-db.ts (PostgREST + triggers + RLS +
// in-memory Storage that records every call). Images: tests/fixtures/images (step 6).
//
// Contract ('@/server/services/admin-images', `import 'server-only'`; every function takes the caller's
// user-scoped `Db` (FR-1) and uses bucket 'product-images' only; services THROW, actions map with toActionError):
//   AdminImage = { id, storagePath, altText, width, height, sortOrder, isActive, updatedAt }  (as admin-catalogue.ts)
//   createImageUpload(db, userId, req: ImageUploadRequest):
//       Promise<{ state: 'attached'; image: AdminImage }
//             | { state: 'uploaded'; imageId: string; path: string }
//             | { state: 'upload'; imageId: string; path: string; token: string }>
//     imageId = idFromKey(userId, req.idempotencyKey); ext from contentType (image/jpeg → jpg, png, webp, avif);
//     path = `products/<productId>/<imageId>.<ext>`. Steps IN THIS ORDER (§5.3, C21):
//       (1) product_images row with id = imageId: same product → 'attached' (no Storage call at all);
//           another product → AppError IDEMPOTENCY_CONFLICT (409);
//       (2) storage.list('products/<productId>', { search: '<imageId>.<ext>', … }) and an EXACT name match →
//           'uploaded' (no signed URL, no image-count check); a prefix-only hit is not a match;
//       (3) active images of the product ≥ 8 → IMAGE_LIMIT (toActionError: code IMAGE_LIMIT, fieldErrors.file);
//           hidden images do not count; other products' images do not count;
//       (4) createSignedUploadUrl(path, { upsert: false }) → 'upload' with the token; a Storage refusal
//           (403 / RLS) → AppError FORBIDDEN.
//   attachImage(db, input: AttachImageInput): Promise<{ image: AdminImage; replayed: boolean }>
//       (1) row with id = imageId: same product and path → { replayed: true } (no download, no remove);
//           other product or path → IDEMPOTENCY_CONFLICT;
//       (2) download the object; sniffImage type must equal input.ext; size ≤ 5 242 880 bytes; longest side
//           800–10 000 px. Any reject (missing object included) → storage.remove([path]) then AppError
//           IMAGE_INVALID (400, details.fieldErrors.file); no row is written;
//       (3) insert ONE active row { id: imageId, product_id, storage_path: path, alt_text, width, height (measured),
//           sort_order = max(sort_order of ALL the product's images, hidden included) + 10, or 10 when it has
//           none (G6, review 2026-12-22: a hidden image's slot is never reused) };
//           23505 on product_images_pkey (concurrent retry) → step (1) again → replayed;
//           IMAGE_LIMIT from the database (another admin attached meanwhile) → storage.remove([path]) and the
//           IMAGE_LIMIT error (AC-16: "If the object was already uploaded, attachImage removes it").
//       storage.remove is only ever called with exactly [path] of the image being attached.
//   updateImage(db, id, patch: { altText?: string; isActive?: boolean }, expectedUpdatedAt): Promise<{ image; replayed }>
//       FR-5 / AC-34 like every update: `.eq('updated_at', expectedUpdatedAt)` with the string verbatim (C22);
//       hide = is_active false (sort_order kept); show = is_active true AND sort_order = max(all, hidden incl.) + 10 (AC-17, G6);
//       0 rows → re-read: row already holds the SUBMITTED values (altText / isActive; for a show that is
//       is_active = true, whatever its sort_order) → { replayed: true }, nothing written; else CONFLICT with
//       details { current: { altText, isActive }, updatedAt, updatedBy }. Malformed token → VALIDATION_FAILED
//       before any DB call. Unknown id → NOT_FOUND. A show at 8 active → IMAGE_LIMIT (database trigger).
//   moveImage(db, productId, imageId, direction: 'up' | 'down' | 'main', expectedIds: string[]): Promise<AdminImage[]>
//       newIds = expectedIds with imageId swapped with its neighbour ('up' / 'down') or moved to index 0 ('main');
//       ONE rpc('reorder_product_images', { p_product_id, p_expected_ids: expectedIds, p_new_ids: newIds })
//       (AC-38, C8); returns the product's ACTIVE images re-read in sort_order. imageId not in expectedIds, 'up'
//       or 'main' on the first, 'down' on the last → AppError VALIDATION_FAILED with no rpc call. rpc errors map
//       through the §3 table: STALE_WRITE → CONFLICT, INVALID_IMAGE_ORDER → VALIDATION_FAILED, 42501 → FORBIDDEN.
//   createCategoryImageUpload(db, userId, req: CategoryImageUploadRequest):
//       Promise<{ state: 'attached'; categoryUpdatedAt: string } | { state: 'uploaded'; imageId; path }
//             | { state: 'upload'; imageId; path; token }>
//       path = `categories/<categoryId>/<imageId>.<ext>`; 'attached' when categories.image_path already equals
//       path (categoryUpdatedAt = the row's updated_at verbatim); then the same list / sign steps, no count check.
//       Unknown (or unreadable) category → NOT_FOUND.
//   attachCategoryImage(db, input: AttachCategoryImageInput): Promise<{ updatedAt: string; replayed: boolean }>
//       same download / sniff / size / dimension checks (no alt text) with remove-on-reject → IMAGE_INVALID; then
//       setCategoryImage(db, categoryId, path, expectedUpdatedAt) (AC-40; FR-5: stale → CONFLICT; already this
//       path → replayed). The previous object is NOT removed (D2: cleanup later) and no audit row is written.
import { readFileSync, rmSync } from 'node:fs';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import {
  category,
  createFakeAdminDb,
  err,
  image,
  ok,
  pgError,
  product,
  profileRow,
  type Caller,
  type FakeAdminDb,
  type Row,
  type Tables,
} from '../../fixtures/fake-admin-db';
import { imagePath, writeRuntimeImages, type CommittedImage, type RuntimeImages } from '../../fixtures/images/make-images';

vi.mock('server-only', () => ({}));

const svc = await import('@/server/services/admin-images');
const { toActionError } = await import('@/app/admin/_shared/action-result');
const { AppError } = await import('@/server/http/errors');
const { idFromKey } = await import('@/server/http/idempotency');

// ---------------------------------------------------------------- principals, ids, helpers

const SA = '10000000-0000-4000-8000-000000000001';
const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
const SA2 = '10000000-0000-4000-8000-000000000002';
const SA2_EMAIL = 'e2e-store-admin-b@sannidhi.test';
const IO = '10000000-0000-4000-8000-000000000003';
const CUSTOMER = '10000000-0000-4000-8000-000000000009';
const KEY = '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c01';
const KEY2 = '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c02';
const MISSING = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const BUCKET = 'product-images';

const AS_SA: Caller = { userId: SA, roles: ['store_admin'] };
const AS_SA2: Caller = { userId: SA2, roles: ['store_admin'] };
const AS_IO: Caller = { userId: IO, roles: ['inventory_operator'] };
const AS_CUSTOMER: Caller = { userId: CUSTOMER, roles: [] };

type AnyAppError = InstanceType<typeof AppError>;

function setup(seed: Partial<Tables> = {}, caller: Caller = AS_SA) {
  const profiles = [profileRow(SA, SA_EMAIL), profileRow(SA2, SA2_EMAIL), ...(seed.profiles ?? [])];
  const fake = createFakeAdminDb({ ...seed, profiles }, { caller });
  return { fake, db: fake.client as unknown as Db };
}

/** One category + one inactive product (the usual shape before activation). */
function catalogue(extraImages: (productId: string) => Row[] = () => []) {
  const cat = category({ is_active: true });
  const prod = product(cat.id as string);
  const other = product(cat.id as string);
  return {
    cat,
    prod,
    other,
    seed: { categories: [cat], products: [prod, other], product_images: extraImages(prod.id as string) } satisfies Partial<Tables>,
  };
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
async function actionError(p: Promise<unknown>) {
  return toActionError(await caught(p));
}

const fileBytes = (name: CommittedImage): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(imagePath(name)));
function putObject(fake: FakeAdminDb, path: string, bytes: Uint8Array<ArrayBuffer>, contentType = 'image/png') {
  fake.objects.set(path, { bytes, contentType });
}
const storage = (fake: FakeAdminDb, method?: string) => fake.storageCalls.filter((c) => !method || c.method === method);
const productImages = (fake: FakeAdminDb, productId: string) => fake.tables.product_images.filter((i) => i.product_id === productId);

/** Sent `updated_at` filter values on product_images updates (C22: must be the submitted string, verbatim). */
function tokensSent(fake: FakeAdminDb, table: string): unknown[] {
  return fake.calls
    .filter((c) => c.table === table && c.op === 'update')
    .flatMap((c) => c.filters.filter(([, col]) => col === 'updated_at').map(([, , v]) => v));
}

const req = (productId: string, over: Partial<{ contentType: string; size: number; idempotencyKey: string }> = {}) => ({
  productId,
  contentType: 'image/png' as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif',
  size: 20_000,
  idempotencyKey: KEY,
  ...over,
} as { productId: string; contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'; size: number; idempotencyKey: string });

let runtime: RuntimeImages;
let exact10000: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
  runtime = await writeRuntimeImages();
  exact10000 = new Uint8Array(
    await sharp({ create: { width: 10_000, height: 8, channels: 3, background: '#800000' } }).png().toBuffer(),
  );
}, 60_000);
afterAll(() => {
  if (runtime) rmSync(runtime.dir, { recursive: true, force: true });
});

// =========================================================================================== createImageUpload

describe('AC-15 createImageUpload: path, key-derived id and the three upload states (C21)', () => {
  it('AC-15 no row, no object, < 8 active → upload: signed URL for products/<productId>/<imageId>.<ext>, upsert false', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const out = await svc.createImageUpload(db, SA, req(prod.id as string));
    expect(out).toMatchObject({ state: 'upload', imageId: id, path: `products/${prod.id}/${id}.png` });
    expect(typeof (out as { token?: unknown }).token).toBe('string');
    expect((out as { token: string }).token.length).toBeGreaterThan(0);
    const signs = storage(fake, 'createSignedUploadUrl');
    expect(signs).toHaveLength(1);
    expect(signs[0]?.args).toEqual([`products/${prod.id}/${id}.png`, { upsert: false }]);
    expect(fake.storageCalls.every((c) => c.bucket === BUCKET)).toBe(true);
    expect(fake.writes()).toEqual([]);
  });

  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/avif', 'avif'],
  ] as const)('AC-15 contentType %s → extension .%s', async (contentType, ext) => {
    const { prod, seed } = catalogue();
    const { db } = setup(seed);
    const out = await svc.createImageUpload(db, SA, req(prod.id as string, { contentType }));
    expect(out).toMatchObject({ path: `products/${prod.id}/${idFromKey(SA, KEY)}.${ext}` });
  });

  it('FR-4 the image id is per user and per key: another key or another admin gives another id', async () => {
    const { prod, seed } = catalogue();
    const a = await svc.createImageUpload(setup(seed).db, SA, req(prod.id as string));
    const b = await svc.createImageUpload(setup(seed).db, SA, req(prod.id as string, { idempotencyKey: KEY2 }));
    const c = await svc.createImageUpload(setup(seed, AS_SA2).db, SA2, req(prod.id as string));
    const ids = [a, b, c].map((o) => (o as { imageId: string }).imageId);
    expect(ids).toEqual([idFromKey(SA, KEY), idFromKey(SA, KEY2), idFromKey(SA2, KEY)]);
    expect(new Set(ids).size).toBe(3);
  });

  it('C21 attached: a row with that id on the same product → replay with the image, no Storage call at all', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue((pid) => [image(pid, { id, storage_path: `products/${pid}/${id}.png`, sort_order: 10 })]);
    const { fake, db } = setup(seed);
    const out = await svc.createImageUpload(db, SA, req(prod.id as string));
    expect(out).toMatchObject({ state: 'attached', image: { id, storagePath: `products/${prod.id}/${id}.png`, isActive: true } });
    expect(fake.storageCalls).toEqual([]);
    expect(fake.writes()).toEqual([]);
  });

  it('C21 a row with that id on ANOTHER product → IDEMPOTENCY_CONFLICT, no Storage call', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, other, seed } = catalogue();
    seed.product_images.push(image(other.id as string, { id, storage_path: `products/${other.id}/${id}.png` }));
    const { fake, db } = setup(seed);
    const e = await appError(svc.createImageUpload(db, SA, req(prod.id as string)));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(e.status).toBe(409);
    expect(fake.storageCalls).toEqual([]);
  });

  it('C21 uploaded: no row but the object exists at the exact name → skip the PUT (no signed URL)', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const out = await svc.createImageUpload(db, SA, req(prod.id as string));
    expect(out).toEqual({ state: 'uploaded', imageId: id, path: `products/${prod.id}/${id}.png` });
    expect(storage(fake, 'createSignedUploadUrl')).toEqual([]);
    const lists = storage(fake, 'list');
    expect(lists).toHaveLength(1);
    expect(lists[0]?.args[0]).toBe(`products/${prod.id}`);
  });

  it('C21 uploaded is decided before the count check: object present and 8 active images → still uploaded', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue((pid) => Array.from({ length: 8 }, (_, i) => image(pid, { sort_order: (i + 1) * 10 })));
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    await expect(svc.createImageUpload(db, SA, req(prod.id as string))).resolves.toMatchObject({ state: 'uploaded' });
  });

  it('C21 a prefix-only Storage hit (e.g. "<imageId>.png.part") is not a match → upload', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.png.part`, fileBytes('ok-1200x900.png'));
    await expect(svc.createImageUpload(db, SA, req(prod.id as string))).resolves.toMatchObject({ state: 'upload' });
  });

  it('C21 an object with the same id but another extension is not a match → upload', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.webp`, fileBytes('ok-1000x1000.webp'), 'image/webp');
    await expect(svc.createImageUpload(db, SA, req(prod.id as string))).resolves.toMatchObject({ state: 'upload' });
  });

  it('C21 the order is row → list → count → sign (a replay never lists or signs)', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    await svc.createImageUpload(db, SA, req(prod.id as string));
    expect(storage(fake).map((c) => c.method)).toEqual(['list', 'createSignedUploadUrl']);
    const firstImageRead = fake.calls.findIndex((c) => c.table === 'product_images' && c.op === 'select');
    expect(firstImageRead).toBeGreaterThanOrEqual(0);
  });
});

describe('AC-16 createImageUpload: the 8 active image limit (D2)', () => {
  it('AC-16 8 active images → IMAGE_LIMIT on field file, no signed URL', async () => {
    const { prod, seed } = catalogue((pid) => Array.from({ length: 8 }, (_, i) => image(pid, { sort_order: (i + 1) * 10 })));
    const { fake, db } = setup(seed);
    const e = await actionError(svc.createImageUpload(db, SA, req(prod.id as string)));
    expect(e.code).toBe('IMAGE_LIMIT');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['file']);
    expect(storage(fake, 'createSignedUploadUrl')).toEqual([]);
  });

  it('AC-16 hidden images do not count: 7 active + 3 hidden → upload', async () => {
    const { prod, seed } = catalogue((pid) => [
      ...Array.from({ length: 7 }, (_, i) => image(pid, { sort_order: (i + 1) * 10 })),
      ...Array.from({ length: 3 }, (_, i) => image(pid, { sort_order: 100 + i, is_active: false })),
    ]);
    const { db } = setup(seed);
    await expect(svc.createImageUpload(db, SA, req(prod.id as string))).resolves.toMatchObject({ state: 'upload' });
  });

  it("AC-16 other products' images do not count", async () => {
    const { prod, other, seed } = catalogue();
    seed.product_images.push(...Array.from({ length: 8 }, (_, i) => image(other.id as string, { sort_order: i })));
    const { db } = setup(seed);
    await expect(svc.createImageUpload(db, SA, req(prod.id as string))).resolves.toMatchObject({ state: 'upload' });
  });
});

describe('AC-25 createImageUpload: Storage refuses non-admins (the policy is the control)', () => {
  it.each([
    ['inventory_operator', AS_IO],
    ['customer', AS_CUSTOMER],
  ] as const)('AC-25 %s → FORBIDDEN, no token', async (_name, caller) => {
    const { prod, seed } = catalogue();
    const { db } = setup(seed, caller);
    const e = await actionError(svc.createImageUpload(db, caller.userId as string, req(prod.id as string)));
    expect(e.code).toBe('FORBIDDEN');
    expect(JSON.stringify(e)).not.toMatch(/token/i);
  });
});

// =========================================================================================== attachImage

describe('AC-15 attachImage: verify the uploaded bytes, then insert one active row', () => {
  const attachInput = (productId: string, imageId: string, ext: 'jpg' | 'png' | 'webp' | 'avif', altText = 'Brass lamp, front view') => ({
    productId,
    imageId,
    ext,
    altText,
  });

  it.each([
    ['ok-1200x900.png', 'png', 1200, 900],
    ['ok-1200x900.jpg', 'jpg', 1200, 900],
    ['ok-1000x1000.webp', 'webp', 1000, 1000],
    ['ok-1000x1000.avif', 'avif', 1000, 1000],
    ['edge-800x600.png', 'png', 800, 600],
  ] as const)('AC-15 %s as .%s → one active row with measured %i × %i, first image sort_order 10', async (file, ext, w, h) => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const path = `products/${prod.id}/${id}.${ext}`;
    putObject(fake, path, fileBytes(file));
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, ext));
    expect(out.replayed).toBe(false);
    expect(out.image).toMatchObject({ id, storagePath: path, altText: 'Brass lamp, front view', width: w, height: h, sortOrder: 10, isActive: true });
    expect(typeof out.image.updatedAt).toBe('string');
    const rows = productImages(fake, prod.id as string);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, storage_path: path, alt_text: 'Brass lamp, front view', width: w, height: h, sort_order: 10, is_active: true, updated_by: SA });
    expect(storage(fake, 'remove')).toEqual([]);
    expect(storage(fake, 'download')).toHaveLength(1);
    expect(storage(fake, 'download')[0]?.args).toEqual([path]);
  });

  it('AC-17 a new image goes last: sort_order = max(active) + 10', async () => {
    const { prod, seed } = catalogue((pid) => [image(pid, { sort_order: 10 }), image(pid, { sort_order: 20 }), image(pid, { sort_order: 30 })]);
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, 'png'));
    expect(out.image.sortOrder).toBe(40);
  });

  it('G6 a new image goes after hidden images too: sort_order = max over ALL the product\'s images + 10', async () => {
    const { prod, other, seed } = catalogue((pid) => [
      image(pid, { sort_order: 10 }),
      image(pid, { sort_order: 20 }),
      image(pid, { sort_order: 50, is_active: false }),
    ]);
    seed.product_images.push(image(other.id as string, { sort_order: 900 })); // another product never counts
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, 'png'));
    expect(out.image.sortOrder).toBe(60);
    expect(fake.row('product_images', id)?.sort_order).toBe(60);
  });

  it('AC-15 the exactly-5 242 880-byte PNG is accepted (boundary)', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    putObject(fake, `products/${prod.id}/${id}.png`, new Uint8Array(readFileSync(runtime.exactLimit)));
    await expect(svc.attachImage(db, attachInput(prod.id as string, id, 'png'))).resolves.toMatchObject({ replayed: false });
  });

  it('AC-15 a 10 000 px longest side is accepted (boundary)', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    putObject(fake, `products/${prod.id}/${id}.png`, exact10000);
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, 'png'));
    expect(out.image).toMatchObject({ width: 10_000, height: 8 });
  });

  it('C21 replay: the row already exists for this product and path → replayed, no download, no remove, no write', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, seed } = catalogue((pid) => [image(pid, { id, storage_path: `products/${pid}/${id}.png`, sort_order: 10 })]);
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, 'png'));
    expect(out.replayed).toBe(true);
    expect(out.image.id).toBe(id);
    expect(storage(fake, 'download')).toEqual([]);
    expect(storage(fake, 'remove')).toEqual([]);
    expect(fake.writes()).toEqual([]);
  });

  it('C21 the row exists on another product → IDEMPOTENCY_CONFLICT, nothing removed', async () => {
    const id = idFromKey(SA, KEY);
    const { prod, other, seed } = catalogue();
    seed.product_images.push(image(other.id as string, { id, storage_path: `products/${other.id}/${id}.png` }));
    const { fake, db } = setup(seed);
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const e = await appError(svc.attachImage(db, attachInput(prod.id as string, id, 'png')));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(storage(fake, 'remove')).toEqual([]);
    expect(fake.objects.has(`products/${prod.id}/${id}.png`)).toBe(true);
  });

  it('FR-4 a concurrent retry inserted the row first (insert hits product_images_pkey) → re-read → replayed', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const path = `products/${prod.id}/${id}.png`;
    putObject(fake, path, fileBytes('ok-1200x900.png'));
    fake.beforeNext('product_images', 'insert', () => {
      fake.tables.product_images.push(image(prod.id as string, { id, storage_path: path, alt_text: 'Brass lamp, front view', sort_order: 10 }));
    });
    const out = await svc.attachImage(db, attachInput(prod.id as string, id, 'png'));
    expect(out.replayed).toBe(true);
    expect(productImages(fake, prod.id as string)).toHaveLength(1);
    expect(storage(fake, 'remove')).toEqual([]);
  });
});

describe('AC-16 attachImage rejections: remove the object, IMAGE_INVALID on field file, no row', () => {
  type Case = [name: string, ext: 'jpg' | 'png' | 'webp' | 'avif', bytes: () => Uint8Array<ArrayBuffer>];
  const cases: Case[] = [
    ['GIF (animated)', 'png', () => fileBytes('anim.gif')],
    ['SVG', 'png', () => fileBytes('vector.svg')],
    ['PNG bytes declared as .jpg', 'jpg', () => fileBytes('png-named.jpg')],
    ['plain text declared as .jpg', 'jpg', () => fileBytes('text-named.jpg')],
    ['JPEG declared as .webp', 'webp', () => fileBytes('ok-1200x900.jpg')],
    ['600 × 400 (longest side < 800)', 'png', () => fileBytes('small-600x400.png')],
    ['10 001 × 40 (longest side > 10 000)', 'png', () => fileBytes('long-10001x40.png')],
    ['6 MB PNG (> 5 242 880 bytes)', 'png', () => new Uint8Array(readFileSync(runtime.oversize))],
  ];

  it.each(cases)('AC-16 %s', async (_label, ext, bytes) => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const path = `products/${prod.id}/${id}.${ext}`;
    putObject(fake, path, bytes());
    const e = await actionError(svc.attachImage(db, { productId: prod.id as string, imageId: id, ext, altText: 'Brass lamp' }));
    expect(e.code).toBe('IMAGE_INVALID');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['file']);
    expect(productImages(fake, prod.id as string)).toEqual([]);
    expect(fake.writes('product_images')).toEqual([]);
    const removes = storage(fake, 'remove');
    expect(removes).toHaveLength(1);
    expect(removes[0]?.args).toEqual([[path]]);
    expect(removes[0]?.bucket).toBe(BUCKET);
    expect(fake.objects.has(path)).toBe(false);
  });

  it('AC-16 the object is missing (never uploaded) → IMAGE_INVALID, no row', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const e = await actionError(svc.attachImage(db, { productId: prod.id as string, imageId: id, ext: 'png', altText: 'Brass lamp' }));
    expect(e.code).toBe('IMAGE_INVALID');
    expect(productImages(fake, prod.id as string)).toEqual([]);
  });

  it('AC-16 a rejected upload never removes any other object', async () => {
    const { prod, seed } = catalogue();
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const keep = `products/${prod.id}/${idFromKey(SA, KEY2)}.png`;
    putObject(fake, keep, fileBytes('ok-1200x900.png'));
    putObject(fake, `products/${prod.id}/${id}.png`, fileBytes('anim.gif'));
    await caught(svc.attachImage(db, { productId: prod.id as string, imageId: id, ext: 'png', altText: 'Brass lamp' }));
    expect(fake.objects.has(keep)).toBe(true);
    expect(storage(fake, 'remove').flatMap((c) => c.args[0] as string[])).toEqual([`products/${prod.id}/${id}.png`]);
  });

  it('AC-16 9th active image at attach time (database IMAGE_LIMIT) → remove the object, IMAGE_LIMIT on file, no row', async () => {
    const { prod, seed } = catalogue((pid) => Array.from({ length: 8 }, (_, i) => image(pid, { sort_order: (i + 1) * 10 })));
    const { fake, db } = setup(seed);
    const id = idFromKey(SA, KEY);
    const path = `products/${prod.id}/${id}.png`;
    putObject(fake, path, fileBytes('ok-1200x900.png'));
    const e = await actionError(svc.attachImage(db, { productId: prod.id as string, imageId: id, ext: 'png', altText: 'Brass lamp' }));
    expect(e.code).toBe('IMAGE_LIMIT');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['file']);
    expect(productImages(fake, prod.id as string)).toHaveLength(8);
    expect(storage(fake, 'remove').map((c) => c.args)).toEqual([[[path]]]);
  });
});

// =========================================================================================== updateImage

describe('AC-17 / AC-34 updateImage: alt text, hide, show with the updated_at token', () => {
  const TOKEN_FORMS = (t: string) => {
    // t is the PostgREST form "…:SS.ffffff+00:00"; the Z form is the same instant.
    return [t, t.replace('+00:00', 'Z')];
  };

  it('AC-17 alt text edit: one update, token sent verbatim (C22), image returned with the new alt', async () => {
    const { prod, seed } = catalogue((pid) => [image(pid, { sort_order: 10, alt_text: 'Old alt' })]);
    const img = seed.product_images[0] as Row;
    for (const token of TOKEN_FORMS(img.updated_at as string)) {
      const { fake, db } = setup({ ...seed, product_images: [{ ...img }] });
      const out = await svc.updateImage(db, img.id as string, { altText: 'Brass lamp, side view' }, token);
      expect(out.replayed).toBe(false);
      expect(out.image).toMatchObject({ id: img.id, altText: 'Brass lamp, side view', isActive: true, sortOrder: 10 });
      expect(fake.row('product_images', img.id as string)?.alt_text).toBe('Brass lamp, side view');
      expect(tokensSent(fake, 'product_images')).toEqual([token]);
      expect(out.image.updatedAt).toBe(fake.row('product_images', img.id as string)?.updated_at);
    }
    void prod;
  });

  it('AC-17 hide: is_active false, sort_order kept', async () => {
    const { seed } = catalogue((pid) => [image(pid, { sort_order: 10 }), image(pid, { sort_order: 20 })]);
    const img = seed.product_images[0] as Row;
    const { fake, db } = setup(seed);
    const out = await svc.updateImage(db, img.id as string, { isActive: false }, img.updated_at as string);
    expect(out.image).toMatchObject({ isActive: false, sortOrder: 10 });
    expect(fake.row('product_images', img.id as string)).toMatchObject({ is_active: false, sort_order: 10 });
  });

  it('AC-17 show: reactivated image goes last (sort_order = max active + 10)', async () => {
    const { seed } = catalogue((pid) => [
      image(pid, { sort_order: 10 }),
      image(pid, { sort_order: 15, is_active: false }),
      image(pid, { sort_order: 20 }),
    ]);
    const hidden = seed.product_images[1] as Row;
    const { fake, db } = setup(seed);
    const out = await svc.updateImage(db, hidden.id as string, { isActive: true }, hidden.updated_at as string);
    expect(out.image).toMatchObject({ isActive: true, sortOrder: 30 });
    expect(fake.row('product_images', hidden.id as string)).toMatchObject({ is_active: true, sort_order: 30 });
  });

  it('G6 show: the re-activated image goes after hidden images too (max over ALL the product\'s images + 10)', async () => {
    const { other, seed } = catalogue((pid) => [
      image(pid, { sort_order: 10 }),
      image(pid, { sort_order: 20 }),
      image(pid, { sort_order: 40, is_active: false }),
      image(pid, { sort_order: 50, is_active: false }),
    ]);
    seed.product_images.push(image(other.id as string, { sort_order: 900 })); // another product never counts
    const shown = seed.product_images[2] as Row;
    const { fake, db } = setup(seed);
    const out = await svc.updateImage(db, shown.id as string, { isActive: true }, shown.updated_at as string);
    expect(out.image).toMatchObject({ isActive: true, sortOrder: 60 });
    expect(fake.row('product_images', shown.id as string)).toMatchObject({ is_active: true, sort_order: 60 });
  });

  it('AC-17 show at 8 active images → IMAGE_LIMIT, row unchanged', async () => {
    const { seed } = catalogue((pid) => [
      ...Array.from({ length: 8 }, (_, i) => image(pid, { sort_order: (i + 1) * 10 })),
      image(pid, { sort_order: 5, is_active: false }),
    ]);
    const hidden = seed.product_images[8] as Row;
    const { fake, db } = setup(seed);
    const e = await actionError(svc.updateImage(db, hidden.id as string, { isActive: true }, hidden.updated_at as string));
    expect(e.code).toBe('IMAGE_LIMIT');
    expect(fake.row('product_images', hidden.id as string)).toMatchObject({ is_active: false, sort_order: 5 });
  });

  it('AC-34 stale token and different values → CONFLICT with current { altText, isActive }, updatedAt verbatim, updatedBy email; nothing written', async () => {
    const { seed } = catalogue((pid) => [image(pid, { sort_order: 10, alt_text: 'Old alt' })]);
    const img = seed.product_images[0] as Row;
    const { fake, db } = setup(seed);
    const other = fake.clientAs(AS_SA2) as unknown as Db;
    const first = await svc.updateImage(other, img.id as string, { altText: 'Their alt text' }, img.updated_at as string);
    const before = structuredClone(fake.row('product_images', img.id as string));
    const e = await appError(svc.updateImage(db, img.id as string, { altText: 'My alt text' }, img.updated_at as string));
    expect(e.code).toBe('CONFLICT');
    expect(e.status).toBe(409);
    expect(e.details).toMatchObject({
      current: { altText: 'Their alt text', isActive: true },
      updatedAt: first.image.updatedAt,
      updatedBy: { email: SA2_EMAIL },
    });
    expect(fake.row('product_images', img.id as string)).toEqual(before);
  });

  it('AC-34 stale token but the row already holds the submitted alt text → replayed, nothing written', async () => {
    const { seed } = catalogue((pid) => [image(pid, { sort_order: 10, alt_text: 'Old alt' })]);
    const img = seed.product_images[0] as Row;
    const { fake, db } = setup(seed);
    await svc.updateImage(fake.clientAs(AS_SA2) as unknown as Db, img.id as string, { altText: 'Same text' }, img.updated_at as string);
    const before = structuredClone(fake.row('product_images', img.id as string));
    const out = await svc.updateImage(db, img.id as string, { altText: 'Same text' }, img.updated_at as string);
    expect(out.replayed).toBe(true);
    expect(fake.row('product_images', img.id as string)).toEqual(before);
  });

  it('AC-34 a repeated "show" (already active again, old token) → replayed, sort_order untouched (no false conflict)', async () => {
    const { seed } = catalogue((pid) => [image(pid, { sort_order: 10 }), image(pid, { sort_order: 15, is_active: false })]);
    const hidden = seed.product_images[1] as Row;
    const { fake, db } = setup(seed);
    await svc.updateImage(db, hidden.id as string, { isActive: true }, hidden.updated_at as string);
    const after = structuredClone(fake.row('product_images', hidden.id as string));
    const out = await svc.updateImage(db, hidden.id as string, { isActive: true }, hidden.updated_at as string);
    expect(out.replayed).toBe(true);
    expect(fake.row('product_images', hidden.id as string)).toEqual(after);
  });

  it.each([undefined, '', 'abc', '2026-12-22', '2026-12-22T10:00:00', '2026-12-22T10:00:00.1234567+00:00'])(
    'AC-34 malformed token %j → VALIDATION_FAILED before any database call',
    async (token) => {
      const { seed } = catalogue((pid) => [image(pid, { sort_order: 10 })]);
      const img = seed.product_images[0] as Row;
      const { fake, db } = setup(seed);
      const e = await appError(svc.updateImage(db, img.id as string, { altText: 'New alt' }, token as unknown as string));
      expect(e.code).toBe('VALIDATION_FAILED');
      expect(fake.calls).toEqual([]);
    },
  );

  it('AC-34 unknown image id → NOT_FOUND', async () => {
    const { seed } = catalogue();
    const { db } = setup(seed);
    const e = await appError(svc.updateImage(db, MISSING, { altText: 'New alt' }, '2026-12-22T10:00:00.123456+00:00'));
    expect(e.code).toBe('NOT_FOUND');
  });

  it('AC-20 updateImage never removes a Storage object (hide keeps the file, D2)', async () => {
    const { seed } = catalogue((pid) => [image(pid, { sort_order: 10 })]);
    const img = seed.product_images[0] as Row;
    const { fake, db } = setup(seed);
    await svc.updateImage(db, img.id as string, { isActive: false }, img.updated_at as string);
    expect(fake.storageCalls).toEqual([]);
  });
});

// =========================================================================================== moveImage

describe('AC-38 moveImage: one atomic reorder call with the order the page showed', () => {
  /** Scripted reorder_product_images that behaves like §4 section 7 (STALE_WRITE / INVALID_IMAGE_ORDER / 10, 20, 30). */
  function scriptReorder(fake: FakeAdminDb) {
    fake.respond('reorder_product_images', (args) => {
      const a = args ?? {};
      const pid = a.p_product_id as string;
      const current = fake.tables.product_images
        .filter((i) => i.product_id === pid && i.is_active === true)
        .sort((x, y) => (x.sort_order as number) - (y.sort_order as number) || String(x.id).localeCompare(String(y.id)))
        .map((i) => i.id as string);
      const expected = (a.p_expected_ids as string[]) ?? [];
      if (JSON.stringify(current) !== JSON.stringify(expected)) return err(pgError('P0001', 'STALE_WRITE'));
      const next = (a.p_new_ids as string[]) ?? [];
      if (next.length !== current.length || new Set(next).size !== next.length || next.some((id) => !current.includes(id))) {
        return err(pgError('P0001', 'INVALID_IMAGE_ORDER'));
      }
      next.forEach((id, i) => {
        const row = fake.tables.product_images.find((r) => r.id === id);
        if (row) row.sort_order = (i + 1) * 10;
      });
      return ok(null);
    });
  }
  function threeImages() {
    const { prod, seed } = catalogue((pid) => [
      image(pid, { sort_order: 10 }),
      image(pid, { sort_order: 20 }),
      image(pid, { sort_order: 30 }),
      image(pid, { sort_order: 25, is_active: false }),
    ]);
    const [a, b, c, hidden] = seed.product_images.map((r) => r.id as string) as [string, string, string, string];
    return { prod, seed, a, b, c, hidden };
  }

  it.each([
    ['up', 'c', ['a', 'c', 'b']],
    ['down', 'a', ['b', 'a', 'c']],
    ['main', 'c', ['c', 'a', 'b']],
    ['main', 'b', ['b', 'a', 'c']],
    ['up', 'b', ['b', 'a', 'c']],
  ] as const)('AC-38 %s on image %s → new order %j in one rpc call', async (direction, who, order) => {
    const { prod, seed, a, b, c } = threeImages();
    const ids = { a, b, c };
    const { fake, db } = setup(seed);
    scriptReorder(fake);
    const out = await svc.moveImage(db, prod.id as string, ids[who], direction, [a, b, c]);
    expect(fake.rpcCalls).toEqual([
      { fn: 'reorder_product_images', args: { p_product_id: prod.id, p_expected_ids: [a, b, c], p_new_ids: order.map((k) => ids[k]) } },
    ]);
    expect(out.map((i: { id: string }) => i.id)).toEqual(order.map((k) => ids[k]));
    expect(out.every((i: { isActive: boolean }) => i.isActive)).toBe(true);
  });

  it('AC-38 the hidden image keeps its sort_order and is not returned', async () => {
    const { prod, seed, a, b, c, hidden } = threeImages();
    const { fake, db } = setup(seed);
    scriptReorder(fake);
    const out = await svc.moveImage(db, prod.id as string, c, 'main', [a, b, c]);
    expect(out.map((i: { id: string }) => i.id)).not.toContain(hidden);
    expect(fake.row('product_images', hidden)?.sort_order).toBe(25);
  });

  it.each([
    ['up on the first image', 'a', 'up'],
    ['main on the first image', 'a', 'main'],
    ['down on the last image', 'c', 'down'],
    ['an image not in the shown order', 'hidden', 'up'],
  ] as const)('AC-38 %s → VALIDATION_FAILED, no rpc call', async (_label, who, direction) => {
    const { prod, seed, a, b, c, hidden } = threeImages();
    const ids = { a, b, c, hidden };
    const { fake, db } = setup(seed);
    scriptReorder(fake);
    const e = await appError(svc.moveImage(db, prod.id as string, ids[who], direction, [a, b, c]));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.rpcCalls).toEqual([]);
  });

  it('AC-38 the order changed since the page loaded (STALE_WRITE) → CONFLICT, nothing moved', async () => {
    const { prod, seed, a, b, c } = threeImages();
    const { fake, db } = setup(seed);
    scriptReorder(fake);
    const e = await actionError(svc.moveImage(db, prod.id as string, a, 'down', [b, a, c]));
    expect(e.code).toBe('CONFLICT');
    expect([a, b, c].map((id) => fake.row('product_images', id)?.sort_order)).toEqual([10, 20, 30]);
  });

  it.each([
    ['INVALID_IMAGE_ORDER', pgError('P0001', 'INVALID_IMAGE_ORDER'), 'VALIDATION_FAILED'],
    ['42501 (not a store admin)', pgError('42501', 'FORBIDDEN'), 'FORBIDDEN'],
  ] as const)('AC-38 rpc error %s → %s', async (_label, error, code) => {
    const { prod, seed, a, b, c } = threeImages();
    const { fake, db } = setup(seed);
    fake.respond('reorder_product_images', err(error));
    const e = await actionError(svc.moveImage(db, prod.id as string, b, 'up', [a, b, c]));
    expect(e.code).toBe(code);
  });

  it('AC-38 never writes product_images directly (the function is the only writer; no audit)', async () => {
    const { prod, seed, a, b, c } = threeImages();
    const { fake, db } = setup(seed);
    scriptReorder(fake);
    await svc.moveImage(db, prod.id as string, b, 'up', [a, b, c]);
    expect(fake.writes()).toEqual([]);
    expect(fake.tables.audit_log).toEqual([]);
  });
});

// =========================================================================================== category pair

describe('AC-3 / AC-40 category image pair (C19, C21)', () => {
  const catReq = (categoryId: string, over: Partial<{ contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'; idempotencyKey: string }> = {}) => ({
    categoryId,
    contentType: 'image/png' as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif',
    size: 20_000,
    idempotencyKey: KEY,
    ...over,
  });

  it('AC-3 upload: signed URL for categories/<categoryId>/<imageId>.<ext>, upsert false', async () => {
    const cat = category({ is_active: true });
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    const out = await svc.createCategoryImageUpload(db, SA, catReq(cat.id as string, { contentType: 'image/jpeg' }));
    expect(out).toMatchObject({ state: 'upload', imageId: id, path: `categories/${cat.id}/${id}.jpg` });
    expect(storage(fake, 'createSignedUploadUrl').map((c) => c.args)).toEqual([[`categories/${cat.id}/${id}.jpg`, { upsert: false }]]);
    expect(fake.storageCalls.every((c) => c.bucket === BUCKET)).toBe(true);
  });

  it('C21 attached: image_path already equals the path → categoryUpdatedAt verbatim, no Storage call', async () => {
    const id = idFromKey(SA, KEY);
    const cat0 = category({ is_active: true });
    const cat: Row = { ...cat0, image_path: `categories/${cat0.id}/${id}.png` };
    const { fake, db } = setup({ categories: [cat] });
    const out = await svc.createCategoryImageUpload(db, SA, catReq(cat.id as string));
    expect(out).toEqual({ state: 'attached', categoryUpdatedAt: cat.updated_at });
    expect(fake.storageCalls).toEqual([]);
  });

  it('C21 uploaded: the object exists → no signed URL', async () => {
    const cat = category({ is_active: true });
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    putObject(fake, `categories/${cat.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    await expect(svc.createCategoryImageUpload(db, SA, catReq(cat.id as string))).resolves.toEqual({
      state: 'uploaded',
      imageId: id,
      path: `categories/${cat.id}/${id}.png`,
    });
    expect(storage(fake, 'createSignedUploadUrl')).toEqual([]);
  });

  it('AC-3 no image-count check for categories (8 product images elsewhere do not matter)', async () => {
    const { cat, prod, seed } = catalogue();
    seed.product_images.push(...Array.from({ length: 8 }, (_, i) => image(prod.id as string, { sort_order: i })));
    const { db } = setup(seed);
    await expect(svc.createCategoryImageUpload(db, SA, catReq(cat.id as string))).resolves.toMatchObject({ state: 'upload' });
  });

  it('AC-3 unknown category → NOT_FOUND, no Storage call', async () => {
    const { fake, db } = setup({ categories: [category()] });
    const e = await appError(svc.createCategoryImageUpload(db, SA, catReq(MISSING)));
    expect(e.code).toBe('NOT_FOUND');
    expect(fake.storageCalls).toEqual([]);
  });

  it('AC-25 inventory_operator cannot get a signed URL → FORBIDDEN', async () => {
    const cat = category({ is_active: true });
    const { db } = setup({ categories: [cat] }, AS_IO);
    const e = await actionError(svc.createCategoryImageUpload(db, IO, catReq(cat.id as string)));
    expect(e.code).toBe('FORBIDDEN');
  });

  it('AC-40 replace: verified bytes → image_path = new path via the token; old object kept; no audit row', async () => {
    const oldPath = (cid: string) => `categories/${cid}/${idFromKey(SA, KEY2)}.png`;
    const cat0 = category({ is_active: true });
    const cat: Row = { ...cat0, image_path: oldPath(cat0.id as string) };
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    const path = `categories/${cat.id}/${id}.webp`;
    putObject(fake, oldPath(cat.id as string), fileBytes('ok-1200x900.png'));
    putObject(fake, path, fileBytes('ok-1000x1000.webp'), 'image/webp');
    const out = await svc.attachCategoryImage(db, { categoryId: cat.id as string, imageId: id, ext: 'webp', expectedUpdatedAt: cat.updated_at as string });
    expect(out.replayed).toBe(false);
    expect(fake.row('categories', cat.id as string)?.image_path).toBe(path);
    expect(out.updatedAt).toBe(fake.row('categories', cat.id as string)?.updated_at);
    expect(tokensSent(fake, 'categories')).toEqual([cat.updated_at]);
    expect(storage(fake, 'remove')).toEqual([]);
    expect(fake.objects.has(oldPath(cat.id as string))).toBe(true);
    expect(fake.tables.audit_log).toEqual([]);
  });

  it.each([
    ['GIF', 'png', 'anim.gif'],
    ['600 × 400', 'png', 'small-600x400.png'],
    ['PNG declared as .jpg', 'jpg', 'png-named.jpg'],
  ] as const)('AC-40 reject (%s) → remove the new object, IMAGE_INVALID on file, category unchanged', async (_l, ext, file) => {
    const cat = category({ is_active: true });
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    const path = `categories/${cat.id}/${id}.${ext}`;
    putObject(fake, path, fileBytes(file));
    const before = structuredClone(fake.row('categories', cat.id as string));
    const e = await actionError(svc.attachCategoryImage(db, { categoryId: cat.id as string, imageId: id, ext, expectedUpdatedAt: cat.updated_at as string }));
    expect(e.code).toBe('IMAGE_INVALID');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['file']);
    expect(fake.row('categories', cat.id as string)).toEqual(before);
    expect(storage(fake, 'remove').map((c) => c.args)).toEqual([[[path]]]);
  });

  it('AC-34 stale token with a different image_path → CONFLICT, category unchanged', async () => {
    const cat = category({ is_active: true });
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    putObject(fake, `categories/${cat.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const stale = cat.updated_at as string;
    // someone else renamed the category meanwhile (moves updated_at)
    await fake.clientAs(AS_SA2).from('categories').update({ name: 'Renamed' }).eq('id', cat.id as string);
    const before = structuredClone(fake.row('categories', cat.id as string));
    const e = await actionError(svc.attachCategoryImage(db, { categoryId: cat.id as string, imageId: id, ext: 'png', expectedUpdatedAt: stale }));
    expect(e.code).toBe('CONFLICT');
    expect(fake.row('categories', cat.id as string)).toEqual(before);
  });

  it('C21 replay: the category already points at this path (old token) → replayed, nothing written', async () => {
    const id = idFromKey(SA, KEY);
    const cat0 = category({ is_active: true });
    const stale = cat0.updated_at as string;
    const { fake, db } = setup({ categories: [cat0] });
    const path = `categories/${cat0.id}/${id}.png`;
    putObject(fake, path, fileBytes('ok-1200x900.png'));
    await svc.attachCategoryImage(db, { categoryId: cat0.id as string, imageId: id, ext: 'png', expectedUpdatedAt: stale });
    const after = structuredClone(fake.row('categories', cat0.id as string));
    const out = await svc.attachCategoryImage(db, { categoryId: cat0.id as string, imageId: id, ext: 'png', expectedUpdatedAt: stale });
    expect(out.replayed).toBe(true);
    expect(fake.row('categories', cat0.id as string)).toEqual(after);
    expect(storage(fake, 'remove')).toEqual([]);
  });

  it.each([undefined, 'abc', '2026-12-22'])('AC-34 malformed token %j → VALIDATION_FAILED, nothing written', async (token) => {
    const cat = category({ is_active: true });
    const { fake, db } = setup({ categories: [cat] });
    const id = idFromKey(SA, KEY);
    putObject(fake, `categories/${cat.id}/${id}.png`, fileBytes('ok-1200x900.png'));
    const e = await appError(
      svc.attachCategoryImage(db, { categoryId: cat.id as string, imageId: id, ext: 'png', expectedUpdatedAt: token as unknown as string }),
    );
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.writes()).toEqual([]);
  });
});
