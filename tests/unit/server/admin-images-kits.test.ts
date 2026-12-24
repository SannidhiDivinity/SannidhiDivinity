// 04a step 13 — kit and pooja images through the generalised 03a single-image service (spec Part A AC-2, AC-3, FR-9,
// §5.1 KitImageUploadRequest / AttachKitImageInput, §5.2; Part B §9 "Image" (CategoryImageSection behaviour);
// plan step 13; Part C row AC-2 "image upload/attach generalised (entity:'poojas'); category wrappers unchanged").
// Fake: tests/fixtures/fake-admin-db.ts (kit tables + in-memory Storage that records every call; the kit image path
// guard IMAGE_PATH_MISMATCH and the `kit_image_path` domain as migration 20261225000100). The 03a category and
// product image behaviour stays pinned by tests/unit/server/admin-images-service.test.ts, which must stay green
// unchanged (the category functions become wrappers of the generic ones).
//
// Contract ('@/server/services/admin-images', `import 'server-only'`, caller's user-scoped Db, bucket
// 'product-images' only, services THROW AppError; Storage objects are only ever removed when the image being attached
// is rejected, never on replace or remove — 03a D2):
//   Entity = 'kits' | 'poojas' (the table name and the first path segment); path = `<entity>/<id>/<imageId>.<ext>`.
//   createSingleImageUpload(db, userId, req: KitImageUploadRequest  /* { entity, id, contentType, size,
//       idempotencyKey } */): Promise<{ state: 'attached'; updatedAt: string } | UploadState>
//     (1) entity not 'kits' / 'poojas' or a malformed id → AppError, no database or Storage call;
//     (2) imageId = idFromKey(userId, idempotencyKey); ext from contentType (jpeg → jpg, png, webp, avif);
//     (3) ONE select of the row (id, image_path, updated_at) on table <entity>: missing or unreadable (RLS) →
//         NOT_FOUND with no Storage call; image_path already equals path → { state: 'attached', updatedAt } (the
//         row's updated_at verbatim, no Storage call);
//     (4) Storage list(`<entity>/<id>`, search `<imageId>.<ext>`) and an EXACT name match → { state: 'uploaded',
//         imageId, path }; else createSignedUploadUrl(path, { upsert: false }) → { state: 'upload', imageId, path,
//         token }. No image-count check (one image per kit / pooja).
//     The 03a createCategoryImageUpload(db, userId, CategoryImageUploadRequest) keeps its exact 03a result shape
//     ({ state: 'attached'; categoryUpdatedAt }) as a wrapper; this file never passes a category request to the
//     generic function.
//   attachSingleImage(db, input: AttachKitImageInput /* { entity, id, imageId, ext, expectedUpdatedAt } */)
//     : Promise<{ updatedAt: string; replayed: boolean }>
//     token checked first (malformed → VALIDATION_FAILED, no database or Storage call); row missing → NOT_FOUND;
//     image_path already equals path → { updatedAt: row's, replayed: true } with no download; else download and
//     verify exactly as 03a (type by magic bytes = ext, ≤ 5 MB, longest side 800–10 000 px; any reject removes
//     exactly [path] and throws IMAGE_INVALID on field file); then ONE update of <entity> with patch exactly
//     { image_path: path } and the token verbatim (03a updateWithToken: stale + other path → CONFLICT; already this
//     path → replayed). The previous object is kept. No audit row (image_path is not audited, AC-12).
//   removeSingleImage(db, input: { entity, id, expectedUpdatedAt }): Promise<{ updatedAt: string; replayed: boolean }>
//     ONE update with patch exactly { image_path: null } through updateWithToken; never calls Storage (03a AC-40
//     "remove" keeps the object).
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import { createFakeAdminDb, kit, pooja, profileRow, type Caller, type FakeAdminDb, type Row, type Tables } from '../../fixtures/fake-admin-db';
import { imagePath, type CommittedImage } from '../../fixtures/images/make-images';

vi.mock('server-only', () => ({}));

const svc = (await import('@/server/services/admin-images')) as unknown as Record<string, unknown>;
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

const SA_ID = '10000000-0000-4000-8000-000000000001';
const SA2_ID = '10000000-0000-4000-8000-000000000002';
const SA: Caller = { userId: SA_ID, roles: ['store_admin'] };
const SA2: Caller = { userId: SA2_ID, roles: ['store_admin'] };
const IO: Caller = { userId: '10000000-0000-4000-8000-000000000003', roles: ['inventory_operator'] };
const KEY = '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c01';
const KEY2 = '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c02';
const MISSING = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const BUCKET = 'product-images';
type ContentType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
type Entity = 'kits' | 'poojas';

function setup(seed: Partial<Tables> = {}, caller: Caller = SA) {
  const fake = createFakeAdminDb({ ...seed, profiles: [profileRow(SA_ID, 'e2e-store-admin@sannidhi.test'), profileRow(SA2_ID, 'e2e-store-admin-b@sannidhi.test')] }, { caller });
  return { fake, db: fake.client as unknown as Db };
}
/** One row of the entity's table (kits or poojas), inactive, no image. */
function entityRow(entity: Entity, over: Row = {}): { row: Row; seed: Partial<Tables> } {
  const row = entity === 'kits' ? kit(over) : pooja(over);
  return { row, seed: { [entity]: [row] } as Partial<Tables> };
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

const fileBytes = (name: CommittedImage): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(imagePath(name)));
const putObject = (fake: FakeAdminDb, path: string, bytes: Uint8Array<ArrayBuffer>, contentType = 'image/png') => fake.objects.set(path, { bytes, contentType });
const storage = (fake: FakeAdminDb, method?: string) => fake.storageCalls.filter((c) => !method || c.method === method);
const updates = (fake: FakeAdminDb, table: string) => fake.calls.filter((c) => c.table === table && c.op === 'update');
function tokensSent(fake: FakeAdminDb, table: string): unknown[] {
  return updates(fake, table).flatMap((c) => c.filters.filter(([, col]) => col === 'updated_at').map(([, , v]) => v));
}

const req = (entity: string, id: string, over: Partial<{ contentType: ContentType; size: number; idempotencyKey: string }> = {}) => ({
  entity,
  id,
  contentType: 'image/png' as ContentType,
  size: 20_000,
  idempotencyKey: KEY,
  ...over,
});

const ENTITIES: Entity[] = ['kits', 'poojas'];

// =========================================================================================== module shape

describe('FR-9 the image service is generalised; the 03a category wrappers stay', () => {
  it.each(['createSingleImageUpload', 'attachSingleImage', 'removeSingleImage', 'createCategoryImageUpload', 'attachCategoryImage', 'createImageUpload', 'attachImage'])(
    'FR-9 exports %s',
    (name) => {
      expect(typeof svc[name]).toBe('function');
    },
  );
});

// =========================================================================================== upload

describe.each(ENTITIES)('AC-2 / AC-3 createSingleImageUpload for %s', (entity) => {
  it(`FR-9 upload: signed URL for ${entity}/<id>/<imageId>.<ext>, upsert false, bucket product-images, nothing written`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    const imageId = idFromKey(SA_ID, KEY);
    const out = (await call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string))) as Row;
    expect(out).toMatchObject({ state: 'upload', imageId, path: `${entity}/${row.id}/${imageId}.png` });
    expect(typeof out.token).toBe('string');
    expect(storage(fake, 'createSignedUploadUrl').map((c) => c.args)).toEqual([[`${entity}/${row.id}/${imageId}.png`, { upsert: false }]]);
    expect(fake.storageCalls.every((c) => c.bucket === BUCKET)).toBe(true);
    expect(fake.writes()).toEqual([]);
  });

  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/avif', 'avif'],
  ] as const)(`FR-9 ${entity}: contentType %s → .%s`, async (contentType, ext) => {
    const { row, seed } = entityRow(entity);
    const { db } = setup(seed);
    const out = await call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string, { contentType }));
    expect(out).toMatchObject({ path: `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.${ext}` });
  });

  it(`FR-4 ${entity}: the image id is per user and key`, async () => {
    const { row, seed } = entityRow(entity);
    const a = (await call('createSingleImageUpload')(setup(seed).db, SA_ID, req(entity, row.id as string))) as Row;
    const b = (await call('createSingleImageUpload')(setup(seed).db, SA_ID, req(entity, row.id as string, { idempotencyKey: KEY2 }))) as Row;
    const c = (await call('createSingleImageUpload')(setup(seed, SA2).db, SA2_ID, req(entity, row.id as string))) as Row;
    expect([a.imageId, b.imageId, c.imageId]).toEqual([idFromKey(SA_ID, KEY), idFromKey(SA_ID, KEY2), idFromKey(SA2_ID, KEY)]);
  });

  it(`C21 ${entity}: image_path already equals the path → attached with the row's updatedAt, no Storage call`, async () => {
    const imageId = idFromKey(SA_ID, KEY);
    const { row, seed } = entityRow(entity);
    row.image_path = `${entity}/${row.id}/${imageId}.png`;
    const { fake, db } = setup(seed);
    await expect(call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string))).resolves.toEqual({ state: 'attached', updatedAt: row.updated_at });
    expect(fake.storageCalls).toEqual([]);
  });

  it(`C21 ${entity}: the object already exists at the exact name → uploaded, no signed URL`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    const imageId = idFromKey(SA_ID, KEY);
    putObject(fake, `${entity}/${row.id}/${imageId}.png`, fileBytes('ok-1200x900.png'));
    await expect(call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string))).resolves.toEqual({
      state: 'uploaded',
      imageId,
      path: `${entity}/${row.id}/${imageId}.png`,
    });
    expect(storage(fake, 'createSignedUploadUrl')).toEqual([]);
  });

  it(`C21 ${entity}: a prefix-only hit is not a match → upload`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    putObject(fake, `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.png.part`, fileBytes('ok-1200x900.png'));
    await expect(call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string))).resolves.toMatchObject({ state: 'upload' });
  });

  it(`AC-2 / AC-3 ${entity}: unknown id → NOT_FOUND, no Storage call; malformed id → NOT_FOUND, no call at all`, async () => {
    const { seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    expect((await appError(call('createSingleImageUpload')(db, SA_ID, req(entity, MISSING)))).code).toBe('NOT_FOUND');
    expect(fake.storageCalls).toEqual([]);
    const n = fake.calls.length;
    expect((await appError(call('createSingleImageUpload')(db, SA_ID, req(entity, 'not-a-uuid')))).code).toBe('NOT_FOUND');
    expect(fake.calls.length).toBe(n);
  });

  it(`AC-27 ${entity}: inventory_operator reads no row (RLS) → NOT_FOUND before any Storage call`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed, IO);
    expect((await appError(call('createSingleImageUpload')(db, IO.userId, req(entity, row.id as string)))).code).toBe('NOT_FOUND');
    expect(fake.storageCalls).toEqual([]);
  });
});

describe('FR-9 the generic functions accept only the kit and pooja entities', () => {
  it.each(['products', 'categories', 'product_images', 'kit_tiers', 'profiles', ''])('FR-9 entity %j → AppError, no database or Storage call', async (entity) => {
    const { row, seed } = entityRow('kits');
    const { fake, db } = setup(seed);
    await appError(call('createSingleImageUpload')(db, SA_ID, req(entity, row.id as string)));
    await appError(call('attachSingleImage')(db, { entity, id: row.id, imageId: idFromKey(SA_ID, KEY), ext: 'png', expectedUpdatedAt: row.updated_at }));
    await appError(call('removeSingleImage')(db, { entity, id: row.id, expectedUpdatedAt: row.updated_at }));
    expect(fake.calls).toEqual([]);
    expect(fake.storageCalls).toEqual([]);
  });
});

// =========================================================================================== attach

describe.each(ENTITIES)('AC-2 / AC-3 attachSingleImage for %s', (entity) => {
  const input = (row: Row, over: Row = {}) => ({ entity, id: row.id, imageId: idFromKey(SA_ID, KEY), ext: 'png', expectedUpdatedAt: row.updated_at, ...over });

  it(`AC-3 ${entity}: verified bytes → image_path = path via the token (patch exactly { image_path }); old object kept; no audit`, async () => {
    const oldPath = (id: string) => `${entity}/${id}/${idFromKey(SA_ID, KEY2)}.png`;
    const { row, seed } = entityRow(entity);
    row.image_path = oldPath(row.id as string);
    const { fake, db } = setup(seed);
    const imageId = idFromKey(SA_ID, KEY);
    const path = `${entity}/${row.id}/${imageId}.webp`;
    putObject(fake, oldPath(row.id as string), fileBytes('ok-1200x900.png'));
    putObject(fake, path, fileBytes('ok-1000x1000.webp'), 'image/webp');
    const out = await call('attachSingleImage')(db, input(row, { ext: 'webp' }));
    const after = fake.row(entity, row.id as string) as Row;
    expect(after.image_path).toBe(path);
    expect(out).toEqual({ updatedAt: after.updated_at, replayed: false });
    expect(updates(fake, entity).map((c) => c.payload)).toEqual([{ image_path: path }]);
    expect(tokensSent(fake, entity)).toEqual([row.updated_at]);
    expect(storage(fake, 'remove')).toEqual([]);
    expect(fake.objects.has(oldPath(row.id as string))).toBe(true);
    expect(fake.tables.audit_log).toEqual([]);
  });

  it.each([
    ['GIF', 'png', 'anim.gif'],
    ['600 × 400', 'png', 'small-600x400.png'],
    ['PNG declared as .jpg', 'jpg', 'png-named.jpg'],
  ] as const)(`AC-3 ${entity}: reject (%s) → remove exactly the new object, IMAGE_INVALID on file, row unchanged`, async (_l, ext, file) => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    const path = `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.${ext}`;
    putObject(fake, path, fileBytes(file));
    const before = structuredClone(fake.row(entity, row.id as string));
    const e = toActionError(await caught(call('attachSingleImage')(db, input(row, { ext }))));
    expect(e.code).toBe('IMAGE_INVALID');
    expect(Object.keys(e.fieldErrors ?? {})).toEqual(['file']);
    expect(fake.row(entity, row.id as string)).toEqual(before);
    expect(storage(fake, 'remove').map((c) => c.args)).toEqual([[[path]]]);
  });

  it(`AC-3 ${entity}: the object was never uploaded → IMAGE_INVALID, nothing written`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    expect(toActionError(await caught(call('attachSingleImage')(db, input(row)))).code).toBe('IMAGE_INVALID');
    expect(fake.writes()).toEqual([]);
  });

  it(`FR-5 ${entity}: stale token with another image_path → CONFLICT, row unchanged`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    putObject(fake, `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.png`, fileBytes('ok-1200x900.png'));
    await fake.clientAs(SA2).from(entity).update({ name: 'Renamed' }).eq('id', row.id as string);
    const before = structuredClone(fake.row(entity, row.id as string));
    expect((await appError(call('attachSingleImage')(db, input(row)))).code).toBe('CONFLICT');
    expect(fake.row(entity, row.id as string)).toEqual(before);
  });

  it(`C21 ${entity}: replay — the row already points at this path (old token) → replayed, no download, nothing written`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    const path = `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.png`;
    putObject(fake, path, fileBytes('ok-1200x900.png'));
    await call('attachSingleImage')(db, input(row));
    const after = structuredClone(fake.row(entity, row.id as string) as Row);
    const downloads = storage(fake, 'download').length;
    const out = await call('attachSingleImage')(db, input(row));
    expect(out).toEqual({ updatedAt: after.updated_at, replayed: true });
    expect(fake.row(entity, row.id as string)).toEqual(after);
    expect(storage(fake, 'download').length).toBe(downloads);
    expect(storage(fake, 'remove')).toEqual([]);
  });

  it.each([undefined, 'abc', '2026-12-23'])(`FR-5 ${entity}: malformed token %j → VALIDATION_FAILED, no database or Storage call`, async (token) => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    putObject(fake, `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.png`, fileBytes('ok-1200x900.png'));
    expect((await appError(call('attachSingleImage')(db, input(row, { expectedUpdatedAt: token })))).code).toBe('VALIDATION_FAILED');
    expect(fake.calls).toEqual([]);
    expect(fake.storageCalls).toEqual([]);
  });

  it(`AC-2 / AC-3 ${entity}: unknown id → NOT_FOUND, nothing downloaded`, async () => {
    const { row, seed } = entityRow(entity);
    const { fake, db } = setup(seed);
    expect((await appError(call('attachSingleImage')(db, input(row, { id: MISSING })))).code).toBe('NOT_FOUND');
    expect(storage(fake, 'download')).toEqual([]);
  });
});

// =========================================================================================== remove

describe.each(ENTITIES)('Part B §9 removeSingleImage for %s (the object is kept)', (entity) => {
  it(`AC-3 ${entity}: image_path → null via the token (patch exactly { image_path: null }); no Storage call`, async () => {
    const { row, seed } = entityRow(entity);
    row.image_path = `${entity}/${row.id}/${idFromKey(SA_ID, KEY)}.png`;
    const { fake, db } = setup(seed);
    putObject(fake, row.image_path as string, fileBytes('ok-1200x900.png'));
    const out = await call('removeSingleImage')(db, { entity, id: row.id, expectedUpdatedAt: row.updated_at });
    const after = fake.row(entity, row.id as string) as Row;
    expect(after.image_path).toBeNull();
    expect(out).toEqual({ updatedAt: after.updated_at, replayed: false });
    expect(updates(fake, entity).map((c) => c.payload)).toEqual([{ image_path: null }]);
    expect(tokensSent(fake, entity)).toEqual([row.updated_at]);
    expect(fake.storageCalls).toEqual([]);
    expect(fake.objects.has(row.image_path as string)).toBe(true);
  });

  it(`FR-5 ${entity}: a repeated remove with the old token → replayed; another admin's change → CONFLICT`, async () => {
    const { row, seed } = entityRow(entity);
    row.image_path = 'fixtures/lotus.svg';
    const { fake, db } = setup(seed);
    await call('removeSingleImage')(db, { entity, id: row.id, expectedUpdatedAt: row.updated_at });
    await expect(call('removeSingleImage')(db, { entity, id: row.id, expectedUpdatedAt: row.updated_at })).resolves.toMatchObject({ replayed: true });

    const other = entityRow(entity, { image_path: 'fixtures/camphor.svg' });
    const s2 = setup(other.seed);
    await s2.fake.clientAs(SA2).from(entity).update({ image_path: 'fixtures/lotus.svg' }).eq('id', other.row.id as string);
    expect((await appError(call('removeSingleImage')(s2.db, { entity, id: other.row.id, expectedUpdatedAt: other.row.updated_at }))).code).toBe('CONFLICT');
    expect(fake.storageCalls).toEqual([]);
  });
});
