// 03a steps 9 and 10 — admin catalogue services (spec Part A FR-2, FR-4, FR-5, §5.2 token rule, §5.3, C15, C22;
// Part C rows AC-1/2/3/4/5/6/7/8/9/10/11/12/13/14/34/35/36/37/40, FR-4/FR-5). Fake: tests/fixtures/fake-admin-db.ts
// (PostgREST + schema behaviour incl. triggers, RLS and timestamptz comparison).
//
// Contract ('@/server/services/admin-catalogue', `import 'server-only'`; every function takes the caller's
// user-scoped `Db` (FR-1) and never creates a client. Shared helpers live in '@/server/services/admin-write'
// (createIdempotent / updateWithToken, plan step 9) and are exercised here through the services.
// Rows returned to pages are camelCase:
//   AdminCategory = { id, parentId, slug, name, nameTa, imagePath, sortOrder, isActive, updatedAt }
//   AdminCategoryNode = AdminCategory & { productCount: number; hiddenByParent: boolean; children: AdminCategoryNode[] }
//   AdminProduct = { id, categoryId, slug, name, nameTa, description, specifications, sortOrder, isActive, updatedAt }
//   AdminProductRow = { productId, slug, name, nameTa, categoryId, categoryName, categoryVisible, isActive, variantCount,
//     activeVariantCount, outOfStockVariantCount, minPricePaise, maxPricePaise, stockStatus, imagePath, updatedAt }
// Step 9:
//   listCategoryTreeAdmin(db): Promise<AdminCategoryNode[]>  (AC-1) top level and children each ordered by
//     sort_order, then name; inactive included; productCount = products directly in the category, active and
//     inactive; hiddenByParent = active child of an inactive parent; one embedded select (FR-2).
//   createCategory(db, userId, input: CategoryInput, key): Promise<{ category: AdminCategory; replayed: boolean }>
//   updateCategory(db, id, input: CategoryInput, expectedUpdatedAt): Promise<{ category; replayed }>
//   setCategoryActive(db, id, active, expectedUpdatedAt): Promise<{ category; replayed }>
//   setCategoryImage(db, id, path | null, expectedUpdatedAt): Promise<{ updatedAt: string; replayed: boolean }>  (AC-40)
//   categoryImpact(db, id): Promise<{ liveProducts: number }>  (AC-37 a)
//   listProductsAdmin(db, query: ProductListQuery): Promise<{ items: AdminProductRow[]; total: number }>
//     = rpc('admin_products', { p_q, p_category_id, p_active, p_stock, p_limit: 25, p_offset: (page − 1) × 25 })
//       absent filters → null (or omitted); status 'active' → true, 'inactive' → false; total = total_count (0 if none).
//   createProduct(db, userId, input: ProductInput, key) / updateProduct(db, id, input, expectedUpdatedAt) /
//   setProductActive(db, id, active, expectedUpdatedAt): Promise<{ product: AdminProduct; replayed: boolean }>
// Step 10 (same module):
//   AdminVariant = { id, productId, sku, label, labelTa, pricePaise, mrpPaise, weightGrams, lowStockThreshold,
//     sortOrder, isActive, updatedAt }
//   createVariant(db, userId, productId, input: VariantInput, key) / updateVariant(db, id, input, expectedUpdatedAt) /
//   setVariantActive(db, id, active, expectedUpdatedAt): Promise<{ variant: AdminVariant; replayed: boolean }>
//     money: rupee strings → paise with rupeesToPaise (no float).
//   getProductAdmin(db, id): Promise<AdminProductDetail | null>  — ONE from() call (embedded select, FR-2):
//     { product: AdminProduct,
//       category: { id, name, isActive, parent: { id, name, isActive } | null },
//       variants: (AdminVariant & { onHand, reserved, available, hasStockHistory, isLastActiveVariant })[]  (sort_order)
//       images: { id, storagePath, altText, width, height, sortOrder, isActive, updatedAt, isLastActiveImage }[]  (sort_order; hidden included)
//       readiness: { activeVariantCount, activeImageCount, categoryActive, parentActive, availableUnits },
//       visibility: 'live' | 'product_inactive' | 'no_active_variant' | 'category_inactive' }   (AC-36 precedence)
//   productHistory(db, productId, page): Promise<{ items: HistoryEntry[]; total: number }>  (20/page, AC-14)
//   categoryHistory(db, categoryId, limit = 10): Promise<HistoryEntry[]>  (C15)
//     HistoryEntry = { id, createdAt, action, entityType, actor: string, sku: string | null, changes: HistoryChange[] }
//     HistoryChange = { field: 'price' | 'mrp'; old: string | null; new: string }   (formatPaise text, '₹1,799')
//                   | { field: 'isActive'; old: boolean | null; new: boolean }      (order: price, mrp, isActive)
//     actor = profile email · HISTORY_ACTOR.system when actor_id is null and source ≠ 'app' ·
//             HISTORY_ACTOR.formerStaff when no profile matches (tests/fixtures/admin-catalogue.ts literals).
// Errors: services THROW; actions pass the throw to toActionError (step 8). DB-mapped outcomes are asserted as
//   toActionError(thrown).code; service-made ones as AppError:
//   - FR-4: create id = idFromKey(userId, key); a retry (same key, same values) returns the row with replayed: true,
//     also when the insert itself hits `<table>_pkey` 23505; same key + different values → AppError IDEMPOTENCY_CONFLICT (409).
//   - FR-5 / AC-34: update … where id and `.eq('updated_at', expectedUpdatedAt)` with the string EXACTLY as given
//     (C22: never through Date, never re-formatted). 0 rows → re-read: row already holds every submitted value →
//     { replayed: true }, nothing written; else AppError CONFLICT (409) with details { current, updatedAt, updatedBy }:
//     current in form field names (category { name, nameTa, slug, parentId, sortOrder, isActive }; product
//     { categoryId, name, nameTa, slug, description, specifications, sortOrder, isActive }; variant { sku, label,
//     labelTa, price, mrp (rupee strings, paiseToRupeesInput), weightGrams, lowStockThreshold, sortOrder, isActive }),
//     updatedAt = the re-read updated_at string verbatim, updatedBy = { email } of updated_by's profile or null.
//   - a missing or malformed expectedUpdatedAt (fails ExpectedUpdatedAt) → AppError VALIDATION_FAILED (400), no DB call.
//   - unknown id on an update/toggle → AppError NOT_FOUND (404).
//   - returned `updatedAt` is the database's string verbatim (the next token).
//   - no service writes audit_log or calls Storage remove (audit is the DB triggers' job; AC-40 keeps old objects).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/supabase/server';
import {
  audit,
  category,
  createFakeAdminDb,
  err,
  image,
  level,
  movement,
  ok,
  pgError,
  product,
  profileRow,
  variant,
  type Caller,
  type FakeAdminDb,
  type Row,
  type Tables,
} from '../../fixtures/fake-admin-db';
import { HISTORY_ACTOR } from '../../fixtures/admin-catalogue';

vi.mock('server-only', () => ({}));

const svc = await import('@/server/services/admin-catalogue');
const { toActionError } = await import('@/app/admin/_shared/action-result');
const { AppError } = await import('@/server/http/errors');
const { idFromKey } = await import('@/server/http/idempotency');
const { CategoryInput, ProductInput, VariantInput } = await import('@/lib/validation/admin-catalogue');

// ---------------------------------------------------------------- principals and helpers

const SA = '10000000-0000-4000-8000-000000000001';
const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
const SA2 = '10000000-0000-4000-8000-000000000002';
const SA2_EMAIL = 'e2e-store-admin-b@sannidhi.test';
const IO = '10000000-0000-4000-8000-000000000003';
const IO_EMAIL = 'e2e-inventory-operator@sannidhi.test';
const GONE = '10000000-0000-4000-8000-0000000000ff'; // actor with no profile ("Former staff member")
const KEY = '5f0c7c2e-3b7a-4c1e-9d55-2f1a0b6c9e01';
const KEY2 = '5f0c7c2e-3b7a-4c1e-9d55-2f1a0b6c9e02';
const MISSING = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const AS_SA: Caller = { userId: SA, roles: ['store_admin'] };
const AS_SA2: Caller = { userId: SA2, roles: ['store_admin'] };
const AS_IO: Caller = { userId: IO, roles: ['inventory_operator'] };

function setup(seed: Partial<Tables> = {}, caller: Caller = AS_SA) {
  const profiles = [profileRow(SA, SA_EMAIL), profileRow(SA2, SA2_EMAIL), profileRow(IO, IO_EMAIL), ...(seed.profiles ?? [])];
  const fake = createFakeAdminDb({ ...seed, profiles }, { caller });
  return { fake, db: fake.client as unknown as Db };
}
type AnyAppError = InstanceType<typeof AppError>;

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
async function actionCode(p: Promise<unknown>) {
  return toActionError(await caught(p));
}

/** Every `updated_at` filter value the service sent to `table` (C22: must be the submitted string, verbatim). */
function tokensSent(fake: FakeAdminDb, table: string): unknown[] {
  return fake.calls
    .filter((c) => c.table === table && c.op === 'update')
    .flatMap((c) => c.filters.filter(([, col]) => col === 'updated_at').map(([, , v]) => v));
}

const catInput = (over: Record<string, unknown> = {}) =>
  CategoryInput.parse({ name: 'Lamps', nameTa: 'விளக்குகள்', slug: 'lamps', parentId: null, sortOrder: 10, ...over });
const prodInput = (categoryId: string, over: Record<string, unknown> = {}) =>
  ProductInput.parse({
    categoryId,
    name: 'Brass kuthu vilakku',
    nameTa: null,
    slug: 'brass-kuthu-vilakku',
    description: 'Five-wick brass lamp.',
    specifications: [{ label: 'Material', value: 'Brass' }],
    sortOrder: 0,
    ...over,
  });
const varInput = (over: Record<string, unknown> = {}) =>
  VariantInput.parse({
    sku: 'brs-kv-12',
    label: '12 inch',
    labelTa: null,
    price: '1,799.50',
    mrp: '2,199',
    weightGrams: '1200',
    lowStockThreshold: '5',
    sortOrder: '10',
    ...over,
  });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

// ================================================================ fake sanity (the fake must mirror timestamptz)

describe('fake admin db sanity (tester fixture)', () => {
  it('C22 updated_at filters compare as instants: Z = +00:00, µs kept, ms-rounded strings do not match', async () => {
    const c = category({ updated_at: '2026-12-22T12:00:00.123456+00:00' });
    const { fake } = setup({ categories: [c] });
    const q = async (v: string) => (await fake.client.from('categories').select('id').eq('updated_at', v)).data as Row[];
    expect(await q('2026-12-22T12:00:00.123456Z')).toHaveLength(1);
    expect(await q('2026-12-22T17:30:00.123456+05:30')).toHaveLength(1);
    expect(await q('2026-12-22T12:00:00.123Z')).toHaveLength(0);
    const bad = await fake.client.from('categories').select('id').eq('updated_at', 'abc');
    expect(bad.error?.code).toBe('22007');
  });
});

// ================================================================ step 9 — categories

describe('listCategoryTreeAdmin (AC-1)', () => {
  function treeSeed() {
    const zodiac = category({ name: 'Zodiac', sort_order: 0, is_active: true, image_path: 'fixtures/zodiac.svg' });
    const abhishekam = category({ name: 'Abhishekam', sort_order: 1, is_active: false });
    const lamps = category({ name: 'Lamps', sort_order: 1, is_active: true });
    const bells = category({ name: 'Bells', parent_id: lamps.id, sort_order: 2, is_active: true });
    const wicks = category({ name: 'Wicks', parent_id: lamps.id, sort_order: 1, is_active: false });
    const cups = category({ name: 'Cups', parent_id: abhishekam.id, sort_order: 0, is_active: true });
    const plates = category({ name: 'Plates', parent_id: abhishekam.id, sort_order: 1, is_active: false });
    const products = [
      product(String(zodiac.id), { is_active: true }),
      product(String(zodiac.id), { is_active: false }),
      product(String(bells.id)),
      product(String(cups.id), { is_active: true }),
      product(String(cups.id)),
      product(String(cups.id)),
    ];
    return { zodiac, abhishekam, lamps, bells, wicks, cups, plates, seed: { categories: [lamps, bells, wicks, zodiac, abhishekam, cups, plates], products } };
  }

  it('AC-1 two-level tree ordered by sort_order then name, inactive included', async () => {
    const t = treeSeed();
    const { db } = setup(t.seed);
    const tree = await svc.listCategoryTreeAdmin(db);
    expect(tree.map((n) => n.name)).toEqual(['Zodiac', 'Abhishekam', 'Lamps']);
    expect(tree[1]?.children.map((n) => n.name)).toEqual(['Cups', 'Plates']);
    expect(tree[2]?.children.map((n) => n.name)).toEqual(['Wicks', 'Bells']);
    expect(tree[0]?.children).toEqual([]);
    expect(tree[1]).toMatchObject({ id: t.abhishekam.id, isActive: false, parentId: null, slug: t.abhishekam.slug, updatedAt: t.abhishekam.updated_at });
    expect(tree[0]).toMatchObject({ imagePath: 'fixtures/zodiac.svg', sortOrder: 0 });
  });

  it('AC-1 product count = products directly in the category, active and inactive', async () => {
    const t = treeSeed();
    const { db } = setup(t.seed);
    const tree = await svc.listCategoryTreeAdmin(db);
    const byName = new Map(tree.flatMap((n) => [n, ...n.children]).map((n) => [n.name, n]));
    expect(byName.get('Zodiac')?.productCount).toBe(2);
    expect(byName.get('Bells')?.productCount).toBe(1);
    expect(byName.get('Wicks')?.productCount).toBe(0);
    expect(byName.get('Cups')?.productCount).toBe(3);
  });

  it('AC-1 "Hidden: parent inactive" only for an ACTIVE child of an inactive parent', async () => {
    const t = treeSeed();
    const { db } = setup(t.seed);
    const tree = await svc.listCategoryTreeAdmin(db);
    const byName = new Map(tree.flatMap((n) => [n, ...n.children]).map((n) => [n.name, n]));
    expect(byName.get('Cups')?.hiddenByParent).toBe(true);
    expect(byName.get('Plates')?.hiddenByParent).toBe(false);
    expect(byName.get('Bells')?.hiddenByParent).toBe(false);
    expect(byName.get('Abhishekam')?.hiddenByParent).toBe(false);
  });

  it('FR-2 one embedded select, no writes; IO reads the same tree (read-only role, D3)', async () => {
    const t = treeSeed();
    const { fake, db } = setup(t.seed, AS_IO);
    const tree = await svc.listCategoryTreeAdmin(db);
    expect(tree.map((n) => n.name)).toEqual(['Zodiac', 'Abhishekam', 'Lamps']);
    expect(fake.calls).toHaveLength(1);
    expect(fake.writes()).toEqual([]);
  });
});

describe('createCategory (AC-2, FR-4)', () => {
  it('AC-2 creates one inactive category with id = idFromKey(userId, key), updated_by = caller', async () => {
    const { fake, db } = setup();
    const res = await svc.createCategory(db, SA, catInput(), KEY);
    expect(res.replayed).toBe(false);
    expect(res.category).toMatchObject({ id: idFromKey(SA, KEY), name: 'Lamps', nameTa: 'விளக்குகள்', slug: 'lamps', parentId: null, sortOrder: 10, isActive: false });
    const row = fake.row('categories', idFromKey(SA, KEY));
    expect(row).toMatchObject({ is_active: false, updated_by: SA, name: 'Lamps' });
    expect(res.category.updatedAt).toBe(row?.updated_at);
    expect(fake.tables.categories).toHaveLength(1);
  });

  it('FR-4 a retry with the same key and values returns the same row with replayed: true (one row)', async () => {
    const { fake, db } = setup();
    const first = await svc.createCategory(db, SA, catInput(), KEY);
    const again = await svc.createCategory(db, SA, catInput(), KEY);
    expect(again.replayed).toBe(true);
    expect(again.category.id).toBe(first.category.id);
    expect(fake.tables.categories).toHaveLength(1);
  });

  it('FR-4 a concurrent retry that hits categories_pkey (23505) is re-read and replayed', async () => {
    const { fake, db } = setup();
    const other = fake.clientAs(AS_SA);
    fake.beforeNext('categories', 'insert', async () => {
      await other.from('categories').insert({ id: idFromKey(SA, KEY), name: 'Lamps', name_ta: 'விளக்குகள்', slug: 'lamps', parent_id: null, sort_order: 10 });
    });
    const res = await svc.createCategory(db, SA, catInput(), KEY);
    expect(res.replayed).toBe(true);
    expect(res.category.id).toBe(idFromKey(SA, KEY));
    expect(fake.tables.categories).toHaveLength(1);
  });

  it('FR-4 same key with different values → IDEMPOTENCY_CONFLICT (409), the first row unchanged', async () => {
    const { fake, db } = setup();
    await svc.createCategory(db, SA, catInput(), KEY);
    const e = await appError(svc.createCategory(db, SA, catInput({ name: 'Bells', slug: 'bells' }), KEY));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(e.status).toBe(409);
    expect(fake.tables.categories).toHaveLength(1);
    expect(fake.tables.categories[0]?.name).toBe('Lamps');
  });

  it('FR-4 the key is per user: another admin with the same key creates a different row', async () => {
    const { fake } = setup();
    await svc.createCategory(fake.client as unknown as Db, SA, catInput(), KEY);
    await svc.createCategory(fake.clientAs(AS_SA2) as unknown as Db, SA2, catInput({ slug: 'lamps-2' }), KEY);
    expect(fake.tables.categories.map((r) => r.id).sort()).toEqual([idFromKey(SA, KEY), idFromKey(SA2, KEY)].sort());
  });

  it('AC-2 duplicate slug → SLUG_TAKEN on field slug, no row written', async () => {
    const existing = category({ slug: 'lamps' });
    const { fake, db } = setup({ categories: [existing] });
    const e = await actionCode(svc.createCategory(db, SA, catInput(), KEY));
    expect(e.code).toBe('SLUG_TAKEN');
    expect(e.fieldErrors?.slug?.length).toBeGreaterThan(0);
    expect(fake.tables.categories).toHaveLength(1);
  });

  it('AC-2 a parent that is itself a sub-category → CATEGORY_DEPTH on field parentId, no row written', async () => {
    const top = category();
    const child = category({ parent_id: top.id });
    const { fake, db } = setup({ categories: [top, child] });
    const e = await actionCode(svc.createCategory(db, SA, catInput({ parentId: child.id }), KEY));
    expect(e.code).toBe('CATEGORY_DEPTH');
    expect(e.fieldErrors?.parentId?.length).toBeGreaterThan(0);
    expect(fake.tables.categories).toHaveLength(2);
  });
});

describe('updateCategory / setCategoryActive (AC-3, AC-4, AC-34)', () => {
  it('AC-3 updates every form field when the token matches; returns the new updatedAt verbatim', async () => {
    const top = category({ name: 'Old', slug: 'old', sort_order: 1 });
    const c = category({ name: 'Lamps', slug: 'lamps' });
    const { fake, db } = setup({ categories: [top, c] });
    const res = await svc.updateCategory(db, String(c.id), catInput({ name: 'Lamps & diyas', slug: 'lamps-diyas', parentId: top.id, sortOrder: 7, nameTa: null }), String(c.updated_at));
    expect(res.replayed).toBe(false);
    const row = fake.row('categories', String(c.id));
    expect(row).toMatchObject({ name: 'Lamps & diyas', slug: 'lamps-diyas', parent_id: top.id, sort_order: 7, name_ta: null, updated_by: SA });
    expect(res.category.updatedAt).toBe(row?.updated_at);
    expect(res.category.updatedAt).not.toBe(c.updated_at);
  });

  it('AC-34 stale token and different values → CONFLICT with current values, updatedAt and updatedBy; nothing written', async () => {
    const c = category({ name: 'Lamps', slug: 'lamps' });
    const { fake, db } = setup({ categories: [c] });
    await fake.clientAs(AS_SA2).from('categories').update({ name: 'Their lamps' }).eq('id', String(c.id));
    const theirs = { ...fake.row('categories', String(c.id)) };
    const auditBefore = fake.tables.audit_log.length;
    const e = await appError(svc.updateCategory(db, String(c.id), catInput({ name: 'My lamps' }), String(c.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect(e.status).toBe(409);
    expect(e.details).toMatchObject({
      current: { name: 'Their lamps', slug: 'lamps', parentId: null, nameTa: null, sortOrder: 0, isActive: c.is_active },
      updatedAt: theirs.updated_at,
      updatedBy: { email: SA2_EMAIL },
    });
    expect(fake.row('categories', String(c.id))).toEqual(theirs);
    expect(fake.tables.audit_log).toHaveLength(auditBefore);
  });

  it('AC-34 updatedBy is null when the last writer has no profile (service_role / database edit)', async () => {
    const c = category({ name: 'Lamps', slug: 'lamps' });
    const { fake, db } = setup({ categories: [c] });
    await fake.clientAs({ userId: null, roles: ['service_role'] }).from('categories').update({ name: 'Script' }).eq('id', String(c.id));
    const e = await appError(svc.updateCategory(db, String(c.id), catInput({ name: 'Mine', slug: 'lamps', nameTa: null, sortOrder: 0 }), String(c.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { updatedBy: unknown }).updatedBy).toBeNull();
  });

  it('AC-34 stale token but the row already holds the submitted values → replayed: true, nothing written', async () => {
    const c = category({ name: 'Lamps', slug: 'lamps', name_ta: null, sort_order: 0 });
    const { fake, db } = setup({ categories: [c] });
    await fake.clientAs(AS_SA2).from('categories').update({ name: 'Same change' }).eq('id', String(c.id));
    const now = { ...fake.row('categories', String(c.id)) };
    const res = await svc.updateCategory(db, String(c.id), catInput({ name: 'Same change', slug: 'lamps', nameTa: null, sortOrder: 0 }), String(c.updated_at));
    expect(res.replayed).toBe(true);
    expect(fake.row('categories', String(c.id))).toEqual(now);
    expect(res.category.updatedAt).toBe(now.updated_at);
  });

  it('AC-3 a parent change on a category that has children → CATEGORY_DEPTH, row unchanged', async () => {
    const a = category();
    const b = category();
    const child = category({ parent_id: b.id });
    const { fake, db } = setup({ categories: [a, b, child] });
    const before = { ...fake.row('categories', String(b.id)) };
    const e = await actionCode(svc.updateCategory(db, String(b.id), catInput({ name: String(b.name), slug: String(b.slug), parentId: a.id, nameTa: null, sortOrder: 0 }), String(b.updated_at)));
    expect(e.code).toBe('CATEGORY_DEPTH');
    expect(fake.row('categories', String(b.id))).toEqual(before);
  });

  it('AC-4 setCategoryActive flips is_active (both ways) with the token', async () => {
    const c = category({ is_active: false });
    const { fake, db } = setup({ categories: [c] });
    const on = await svc.setCategoryActive(db, String(c.id), true, String(c.updated_at));
    expect(on.category.isActive).toBe(true);
    expect(fake.row('categories', String(c.id))?.is_active).toBe(true);
    const off = await svc.setCategoryActive(db, String(c.id), false, on.category.updatedAt);
    expect(off.category.isActive).toBe(false);
    expect(fake.row('categories', String(c.id))?.is_active).toBe(false);
  });

  it('AC-34 a stale toggle → CONFLICT; a toggle to the state it already has (stale) → replayed', async () => {
    const c = category({ is_active: false });
    const { fake, db } = setup({ categories: [c] });
    await fake.clientAs(AS_SA2).from('categories').update({ is_active: true }).eq('id', String(c.id));
    const replay = await svc.setCategoryActive(db, String(c.id), true, String(c.updated_at));
    expect(replay.replayed).toBe(true);
    const e = await appError(svc.setCategoryActive(db, String(c.id), false, String(c.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { current: Row }).current).toMatchObject({ isActive: true });
    expect(fake.row('categories', String(c.id))?.is_active).toBe(true);
  });

  it('AC-34 unknown id → NOT_FOUND (404)', async () => {
    const { db } = setup();
    const e = await appError(svc.setCategoryActive(db, MISSING, true, '2026-12-22T10:00:00+00:00'));
    expect(e.code).toBe('NOT_FOUND');
    expect(e.status).toBe(404);
  });
});

describe('setCategoryImage (AC-40, AC-3)', () => {
  it('AC-40 replace sets image_path to the new categories/<id>/… path; remove sets null', async () => {
    const c = category({ image_path: null });
    const { fake, db } = setup({ categories: [c] });
    const path = `categories/${String(c.id)}/0b0c8a52-1d2e-4f3a-8b4c-5d6e7f8a9b0c.png`;
    const set = await svc.setCategoryImage(db, String(c.id), path, String(c.updated_at));
    expect(set.replayed).toBe(false);
    expect(fake.row('categories', String(c.id))?.image_path).toBe(path);
    expect(set.updatedAt).toBe(fake.row('categories', String(c.id))?.updated_at);
    const removed = await svc.setCategoryImage(db, String(c.id), null, set.updatedAt);
    expect(fake.row('categories', String(c.id))?.image_path).toBeNull();
    expect(removed.updatedAt).toBe(fake.row('categories', String(c.id))?.updated_at);
  });

  it('AC-40 never removes the old Storage object and writes no audit entry', async () => {
    const c = category({ image_path: 'fixtures/old-tile.svg' });
    const { fake, db } = setup({ categories: [c] });
    const auditBefore = fake.tables.audit_log.length;
    await svc.setCategoryImage(db, String(c.id), null, String(c.updated_at));
    expect(fake.storageCalls.filter((s) => s.method === 'remove')).toEqual([]);
    expect(fake.tables.audit_log).toHaveLength(auditBefore);
    expect(fake.writes('audit_log')).toEqual([]);
  });

  it('AC-40 stale token → CONFLICT, image unchanged; same path already set → replayed', async () => {
    const c = category({ image_path: null });
    const { fake, db } = setup({ categories: [c] });
    const path = `categories/${String(c.id)}/0b0c8a52-1d2e-4f3a-8b4c-5d6e7f8a9b0c.png`;
    await fake.clientAs(AS_SA2).from('categories').update({ image_path: path }).eq('id', String(c.id));
    const replay = await svc.setCategoryImage(db, String(c.id), path, String(c.updated_at));
    expect(replay.replayed).toBe(true);
    const e = await appError(svc.setCategoryImage(db, String(c.id), null, String(c.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect(fake.row('categories', String(c.id))?.image_path).toBe(path);
  });

  it('AC-3 a path under another category id → IMAGE_PATH_MISMATCH → VALIDATION_FAILED, unchanged', async () => {
    const c = category({ image_path: null });
    const { fake, db } = setup({ categories: [c] });
    const e = await actionCode(svc.setCategoryImage(db, String(c.id), `categories/${MISSING}/0b0c8a52-1d2e-4f3a-8b4c-5d6e7f8a9b0c.png`, String(c.updated_at)));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(fake.row('categories', String(c.id))?.image_path).toBeNull();
  });
});

describe('categoryImpact (AC-37 a, D8)', () => {
  function impactSeed() {
    const top = category({ is_active: true });
    const child = category({ parent_id: top.id, is_active: true });
    const offChild = category({ parent_id: top.id, is_active: false });
    const offTop = category({ is_active: false });
    const underOff = category({ parent_id: offTop.id, is_active: true });
    const live = (catId: unknown) => {
      const p = product(String(catId), { is_active: true });
      return { p, v: [variant(String(p.id), { is_active: true })] };
    };
    const p1 = live(top.id); // live
    const p2 = product(String(top.id), { is_active: true }); // active, only an inactive variant
    const p2v = variant(String(p2.id), { is_active: false });
    const p3 = product(String(top.id), { is_active: false }); // inactive with an active variant
    const p3v = variant(String(p3.id), { is_active: true });
    const p4 = live(child.id); // live via sub-category
    const p5 = live(offChild.id); // hidden: inactive sub-category
    const p6 = live(underOff.id); // hidden: inactive parent
    const p7 = product(String(top.id), { is_active: true }); // active, no variants
    return {
      top, child, offChild, offTop, underOff,
      seed: {
        categories: [top, child, offChild, offTop, underOff],
        products: [p1.p, p2, p3, p4.p, p5.p, p6.p, p7],
        product_variants: [...p1.v, p2v, p3v, ...p4.v, ...p5.v, ...p6.v],
      },
    };
  }

  it('AC-37 counts live products: active, ≥ 1 active variant, every category on the path active; top level includes sub-categories', async () => {
    const t = impactSeed();
    const { db } = setup(t.seed);
    expect(await svc.categoryImpact(db, String(t.top.id))).toEqual({ liveProducts: 2 });
    expect(await svc.categoryImpact(db, String(t.child.id))).toEqual({ liveProducts: 1 });
    expect(await svc.categoryImpact(db, String(t.offChild.id))).toEqual({ liveProducts: 0 });
    expect(await svc.categoryImpact(db, String(t.underOff.id))).toEqual({ liveProducts: 0 });
    expect(await svc.categoryImpact(db, String(t.offTop.id))).toEqual({ liveProducts: 0 });
  });

  it('AC-37 the impact read is read-only', async () => {
    const t = impactSeed();
    const { fake, db } = setup(t.seed);
    await svc.categoryImpact(db, String(t.top.id));
    expect(fake.writes()).toEqual([]);
  });
});

// ================================================================ step 9 — products

describe('listProductsAdmin (AC-5, C6, C18)', () => {
  const RPC_ROW = {
    product_id: 'a1000000-0000-4000-8000-000000000011',
    product_slug: 'brass-diya',
    product_name: 'Brass diya',
    product_name_ta: 'பித்தளை தீபம்',
    category_id: 'a1000000-0000-4000-8000-000000000001',
    category_name: 'Lamps',
    category_visible: true,
    is_active: true,
    variant_count: 3,
    active_variant_count: 2,
    out_of_stock_variant_count: 1,
    min_price_paise: 4900,
    max_price_paise: 179900,
    stock_status: 'low_stock',
    image_path: 'fixtures/brass-diya.svg',
    updated_at: '2026-12-22T10:00:00.123456+00:00',
    total_count: 132,
  };
  const argsOf = (fake: FakeAdminDb) => {
    const a = fake.rpcCalls[0]?.args ?? {};
    return {
      p_q: a.p_q ?? null,
      p_category_id: a.p_category_id ?? null,
      p_active: a.p_active ?? null,
      p_stock: a.p_stock ?? null,
      p_limit: a.p_limit,
      p_offset: a.p_offset,
    };
  };

  it('AC-5 no filters → admin_products(null, null, null, null, 25, 0); one rpc, no table reads', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', ok([]));
    await svc.listProductsAdmin(db, {});
    expect(fake.rpcCalls.map((c) => c.fn)).toEqual(['admin_products']);
    expect(argsOf(fake)).toEqual({ p_q: null, p_category_id: null, p_active: null, p_stock: null, p_limit: 25, p_offset: 0 });
    expect(fake.calls).toEqual([]);
  });

  it('AC-5 every filter maps to its parameter; page 3 → offset 50; status active → true', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', ok([]));
    await svc.listProductsAdmin(db, { q: 'diya', category: RPC_ROW.category_id, status: 'active', stock: 'low_stock', page: 3 });
    expect(argsOf(fake)).toEqual({ p_q: 'diya', p_category_id: RPC_ROW.category_id, p_active: true, p_stock: 'low_stock', p_limit: 25, p_offset: 50 });
  });

  it('AC-5 status inactive → p_active false', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', ok([]));
    await svc.listProductsAdmin(db, { status: 'inactive' });
    expect(argsOf(fake).p_active).toBe(false);
  });

  it('AC-5 maps rows to camelCase and total from total_count', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', ok([RPC_ROW, { ...RPC_ROW, product_id: 'a1000000-0000-4000-8000-000000000012', min_price_paise: null, max_price_paise: null, stock_status: null, variant_count: 0 }]));
    const res = await svc.listProductsAdmin(db, {});
    expect(res.total).toBe(132);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toEqual({
      productId: RPC_ROW.product_id,
      slug: 'brass-diya',
      name: 'Brass diya',
      nameTa: 'பித்தளை தீபம்',
      categoryId: RPC_ROW.category_id,
      categoryName: 'Lamps',
      categoryVisible: true,
      isActive: true,
      variantCount: 3,
      activeVariantCount: 2,
      outOfStockVariantCount: 1,
      minPricePaise: 4900,
      maxPricePaise: 179900,
      stockStatus: 'low_stock',
      imagePath: 'fixtures/brass-diya.svg',
      updatedAt: '2026-12-22T10:00:00.123456+00:00',
    });
    expect(res.items[1]).toMatchObject({ minPricePaise: null, maxPricePaise: null, stockStatus: null, variantCount: 0 });
  });

  it('AC-5 no rows → { items: [], total: 0 }', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', ok([]));
    await expect(svc.listProductsAdmin(db, {})).resolves.toEqual({ items: [], total: 0 });
  });

  it('C18 22023 INVALID_QUERY from the function → thrown → VALIDATION_FAILED', async () => {
    const { fake, db } = setup();
    fake.respond('admin_products', err(pgError('22023', 'INVALID_QUERY')));
    const e = await actionCode(svc.listProductsAdmin(db, { q: 'ab' }));
    expect(e.code).toBe('VALIDATION_FAILED');
  });
});

describe('createProduct / updateProduct / setProductActive (AC-6, AC-7, AC-8, AC-9, AC-34)', () => {
  it('AC-6 creates one inactive product with id = idFromKey(userId, key); an inactive category is allowed', async () => {
    const c = category({ is_active: false });
    const { fake, db } = setup({ categories: [c] });
    const res = await svc.createProduct(db, SA, prodInput(String(c.id)), KEY);
    expect(res.replayed).toBe(false);
    expect(res.product).toMatchObject({
      id: idFromKey(SA, KEY),
      categoryId: c.id,
      name: 'Brass kuthu vilakku',
      nameTa: null,
      slug: 'brass-kuthu-vilakku',
      description: 'Five-wick brass lamp.',
      specifications: [{ label: 'Material', value: 'Brass' }],
      sortOrder: 0,
      isActive: false,
    });
    expect(fake.row('products', idFromKey(SA, KEY))).toMatchObject({ is_active: false, updated_by: SA });
    expect(res.product.updatedAt).toBe(fake.row('products', idFromKey(SA, KEY))?.updated_at);
  });

  it('FR-4 retry → replayed (also after the product was activated meanwhile); different values → IDEMPOTENCY_CONFLICT', async () => {
    const c = category();
    const { fake, db } = setup({ categories: [c] });
    const first = await svc.createProduct(db, SA, prodInput(String(c.id)), KEY);
    fake.tables.product_variants.push(variant(first.product.id, { is_active: true }));
    await fake.clientAs(AS_SA2).from('products').update({ is_active: true }).eq('id', first.product.id);
    const again = await svc.createProduct(db, SA, prodInput(String(c.id)), KEY);
    expect(again).toMatchObject({ replayed: true, product: { id: first.product.id } });
    expect(fake.tables.products).toHaveLength(1);
    const e = await appError(svc.createProduct(db, SA, prodInput(String(c.id), { name: 'Other' }), KEY));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('FR-4 a concurrent retry that hits products_pkey (23505) is re-read and replayed', async () => {
    const c = category();
    const { fake, db } = setup({ categories: [c] });
    fake.beforeNext('products', 'insert', async () => {
      const r = await svc.createProduct(fake.clientAs(AS_SA) as unknown as Db, SA, prodInput(String(c.id)), KEY);
      expect(r.replayed).toBe(false);
    });
    const res = await svc.createProduct(db, SA, prodInput(String(c.id)), KEY);
    expect(res.replayed).toBe(true);
    expect(fake.tables.products).toHaveLength(1);
  });

  it('AC-6 duplicate slug → SLUG_TAKEN on field slug, no row written', async () => {
    const c = category();
    const existing = product(String(c.id), { slug: 'brass-kuthu-vilakku' });
    const { fake, db } = setup({ categories: [c], products: [existing] });
    const e = await actionCode(svc.createProduct(db, SA, prodInput(String(c.id)), KEY));
    expect(e.code).toBe('SLUG_TAKEN');
    expect(e.fieldErrors?.slug?.length).toBeGreaterThan(0);
    expect(fake.tables.products).toHaveLength(1);
  });

  it('AC-7 updates every field with the token; stale → CONFLICT with current values; same values → replayed', async () => {
    const c = category();
    const c2 = category();
    const p = product(String(c.id), { name: 'Diya', slug: 'diya', description: null, specifications: [] });
    const { fake, db } = setup({ categories: [c, c2], products: [p] });
    const res = await svc.updateProduct(db, String(p.id), prodInput(String(c2.id), { name: 'Brass diya', slug: 'brass-diya', specifications: [{ label: 'Size', value: '4 inch' }], sortOrder: 3 }), String(p.updated_at));
    expect(res.replayed).toBe(false);
    expect(fake.row('products', String(p.id))).toMatchObject({ category_id: c2.id, name: 'Brass diya', slug: 'brass-diya', specifications: [{ label: 'Size', value: '4 inch' }], sort_order: 3 });
    const stale = String(p.updated_at);
    const e = await appError(svc.updateProduct(db, String(p.id), prodInput(String(c.id), { name: 'Mine', slug: 'mine' }), stale));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toMatchObject({
      current: { categoryId: c2.id, name: 'Brass diya', slug: 'brass-diya', specifications: [{ label: 'Size', value: '4 inch' }], sortOrder: 3, isActive: false },
      updatedAt: res.product.updatedAt,
      updatedBy: { email: SA_EMAIL },
    });
    const replay = await svc.updateProduct(db, String(p.id), prodInput(String(c2.id), { name: 'Brass diya', slug: 'brass-diya', specifications: [{ label: 'Size', value: '4 inch' }], sortOrder: 3 }), stale);
    expect(replay.replayed).toBe(true);
    expect(replay.product.updatedAt).toBe(res.product.updatedAt);
  });

  it('AC-8 activation without an active variant → PRODUCT_NEEDS_ACTIVE_VARIANT; row and audit unchanged', async () => {
    const c = category();
    const p = product(String(c.id), { is_active: false });
    const v = variant(String(p.id), { is_active: false });
    const { fake, db } = setup({ categories: [c], products: [p], product_variants: [v] });
    const auditBefore = fake.tables.audit_log.length;
    const e = await actionCode(svc.setProductActive(db, String(p.id), true, String(p.updated_at)));
    expect(e.code).toBe('PRODUCT_NEEDS_ACTIVE_VARIANT');
    expect(fake.row('products', String(p.id))).toMatchObject({ is_active: false, updated_at: p.updated_at });
    expect(fake.tables.audit_log).toHaveLength(auditBefore);
  });

  it('AC-8 D6 with ≥ 1 active variant it activates (inactive category, no image, no stock are only warnings): one update, one product.activated', async () => {
    const c = category({ is_active: false });
    const p = product(String(c.id), { is_active: false });
    const v = variant(String(p.id), { is_active: true });
    const { fake, db } = setup({ categories: [c], products: [p], product_variants: [v], inventory_levels: [level(String(v.id), 0, 0)] });
    const res = await svc.setProductActive(db, String(p.id), true, String(p.updated_at));
    expect(res.product.isActive).toBe(true);
    expect(fake.writes('products')).toHaveLength(1);
    expect(fake.tables.audit_log.filter((a) => a.action === 'product.activated')).toHaveLength(1);
    expect(fake.writes('audit_log')).toEqual([]);
  });

  it('AC-9 deactivation is always allowed (even with no variants)', async () => {
    const c = category();
    const p = product(String(c.id), { is_active: true });
    const { fake, db } = setup({ categories: [c], products: [p] });
    const res = await svc.setProductActive(db, String(p.id), false, String(p.updated_at));
    expect(res.product.isActive).toBe(false);
    expect(fake.row('products', String(p.id))?.is_active).toBe(false);
  });

  it('AC-34 a stale product toggle → CONFLICT with current isActive', async () => {
    const c = category();
    const p = product(String(c.id), { is_active: true });
    const { fake, db } = setup({ categories: [c], products: [p] });
    await fake.clientAs(AS_SA2).from('products').update({ name: 'Renamed' }).eq('id', String(p.id));
    const e = await appError(svc.setProductActive(db, String(p.id), false, String(p.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { current: Row }).current).toMatchObject({ isActive: true, name: 'Renamed' });
    expect(fake.row('products', String(p.id))?.is_active).toBe(true);
  });
});

// ================================================================ AC-34 token rule across every update kind (C22)

type Kind = {
  name: string;
  table: 'categories' | 'products' | 'product_variants';
  step: 9 | 10;
  seed: (updatedAt: string) => { seed: Partial<Tables>; id: string };
  run: (db: Db, id: string, token: string) => Promise<unknown>;
  changed: (row: Row | undefined) => boolean;
};

let tokenCategoryId = '';
const KINDS: Kind[] = [
  {
    name: 'updateCategory',
    table: 'categories',
    step: 9,
    seed: (u) => {
      const c = category({ updated_at: u });
      return { seed: { categories: [c] }, id: String(c.id) };
    },
    run: (db, id, t) => svc.updateCategory(db, id, catInput({ name: 'Token lamps', slug: 'token-lamps' }), t),
    changed: (r) => r?.name === 'Token lamps',
  },
  {
    name: 'setCategoryActive',
    table: 'categories',
    step: 9,
    seed: (u) => {
      const c = category({ updated_at: u, is_active: false });
      return { seed: { categories: [c] }, id: String(c.id) };
    },
    run: (db, id, t) => svc.setCategoryActive(db, id, true, t),
    changed: (r) => r?.is_active === true,
  },
  {
    name: 'setCategoryImage',
    table: 'categories',
    step: 9,
    seed: (u) => {
      const c = category({ updated_at: u });
      return { seed: { categories: [c] }, id: String(c.id) };
    },
    run: (db, id, t) => svc.setCategoryImage(db, id, `categories/${id}/0b0c8a52-1d2e-4f3a-8b4c-5d6e7f8a9b0c.webp`, t),
    changed: (r) => typeof r?.image_path === 'string' && r.image_path.endsWith('.webp'),
  },
  {
    name: 'updateProduct',
    table: 'products',
    step: 9,
    seed: (u) => {
      const c = category();
      tokenCategoryId = String(c.id);
      const p = product(String(c.id), { updated_at: u });
      return { seed: { categories: [c], products: [p] }, id: String(p.id) };
    },
    run: (db, id, t) => svc.updateProduct(db, id, prodInput(tokenCategoryId, { name: 'Token product', slug: 'token-product' }), t),
    changed: (r) => r?.name === 'Token product',
  },
  {
    name: 'setProductActive',
    table: 'products',
    step: 9,
    seed: (u) => {
      const c = category();
      const p = product(String(c.id), { updated_at: u, is_active: false });
      return { seed: { categories: [c], products: [p], product_variants: [variant(String(p.id), { is_active: true })] }, id: String(p.id) };
    },
    run: (db, id, t) => svc.setProductActive(db, id, true, t),
    changed: (r) => r?.is_active === true,
  },
];

const TOKEN_CASES: { label: string; stored: string; submitted: string }[] = [
  { label: 'microseconds, +00:00', stored: '2026-12-22T12:00:00.123456+00:00', submitted: '2026-12-22T12:00:00.123456+00:00' },
  { label: 'one fraction digit (trailing zeros dropped)', stored: '2026-12-22T12:00:00.1+00:00', submitted: '2026-12-22T12:00:00.1+00:00' },
  { label: 'no fraction (0 µs)', stored: '2026-12-22T12:00:00+00:00', submitted: '2026-12-22T12:00:00+00:00' },
  { label: 'Z instead of +00:00', stored: '2026-12-22T12:00:00.123456+00:00', submitted: '2026-12-22T12:00:00.123456Z' },
];

function tokenSuite(kinds: Kind[]) {
  for (const k of kinds) {
    describe(`${k.name} token rule (AC-34, C22)`, () => {
      for (const tc of TOKEN_CASES) {
        it(`C22 ${tc.label}: the token reaches .eq('updated_at') byte-identical and the update applies`, async () => {
          const s = k.seed(tc.stored);
          const { fake, db } = setup(s.seed);
          await k.run(db, s.id, tc.submitted);
          const sent = tokensSent(fake, k.table);
          expect(sent.length).toBeGreaterThan(0);
          for (const v of sent) expect(v).toBe(tc.submitted);
          expect(k.changed(fake.row(k.table, s.id))).toBe(true);
        });
      }

      it('AC-34 stale token (1 µs older) → CONFLICT, details.updatedAt is the stored string verbatim, nothing written', async () => {
        const stored = '2026-12-22T12:00:00.123456+00:00';
        const s = k.seed(stored);
        const { fake, db } = setup(s.seed);
        const before = { ...fake.row(k.table, s.id) };
        const auditBefore = fake.tables.audit_log.length;
        const e = await appError(k.run(db, s.id, '2026-12-22T12:00:00.123455+00:00'));
        expect(e.code).toBe('CONFLICT');
        expect((e.details as { updatedAt: string }).updatedAt).toBe(stored);
        expect(fake.row(k.table, s.id)).toEqual(before);
        expect(fake.tables.audit_log).toHaveLength(auditBefore);
      });

      for (const bad of [undefined, '', 'abc', '2026-12-22', '2026-12-22T12:00:00', '2026-12-22T12:00:00.1234567+00:00']) {
        it(`AC-34 expectedUpdatedAt ${JSON.stringify(bad)} → VALIDATION_FAILED before any database call`, async () => {
          const s = k.seed('2026-12-22T12:00:00+00:00');
          const { fake, db } = setup(s.seed);
          const e = await appError(k.run(db, s.id, bad as unknown as string));
          expect(e.code).toBe('VALIDATION_FAILED');
          expect(e.status).toBe(400);
          expect(fake.writes()).toEqual([]);
          expect(fake.calls.filter((c) => c.table === k.table && c.op === 'update')).toHaveLength(0);
        });
      }
    });
  }
}

tokenSuite(KINDS.filter((k) => k.step === 9));

// ================================================================ step 10 — variants, product detail, history
// Accessed through a typed view so this file still typechecks after step 9 (functions land in step 10).

type HistoryChange = { field: 'price' | 'mrp'; old: string | null; new: string } | { field: 'isActive'; old: boolean | null; new: boolean };
type HistoryEntry = { id: string; createdAt: string; action: string; entityType: string; actor: string; sku: string | null; changes: HistoryChange[] };
type AdminVariant = {
  id: string; productId: string; sku: string; label: string; labelTa: string | null; pricePaise: number; mrpPaise: number;
  weightGrams: number | null; lowStockThreshold: number; sortOrder: number; isActive: boolean; updatedAt: string;
};
type VariantResult = { variant: AdminVariant; replayed: boolean };
type ProductDetail = {
  product: { id: string; isActive: boolean; updatedAt: string };
  category: { id: string; name: string; isActive: boolean; parent: { id: string; name: string; isActive: boolean } | null };
  variants: (AdminVariant & { onHand: number; reserved: number; available: number; hasStockHistory: boolean; isLastActiveVariant: boolean })[];
  images: { id: string; storagePath: string; altText: string; width: number; height: number; sortOrder: number; isActive: boolean; updatedAt: string; isLastActiveImage: boolean }[];
  readiness: { activeVariantCount: number; activeImageCount: number; categoryActive: boolean; parentActive: boolean; availableUnits: number };
  visibility: 'live' | 'product_inactive' | 'no_active_variant' | 'category_inactive';
};
type Step10 = {
  createVariant(db: Db, userId: string, productId: string, input: unknown, key: string): Promise<VariantResult>;
  updateVariant(db: Db, id: string, input: unknown, expectedUpdatedAt: string): Promise<VariantResult>;
  setVariantActive(db: Db, id: string, active: boolean, expectedUpdatedAt: string): Promise<VariantResult>;
  getProductAdmin(db: Db, id: string): Promise<ProductDetail | null>;
  productHistory(db: Db, productId: string, page: number): Promise<{ items: HistoryEntry[]; total: number }>;
  categoryHistory(db: Db, categoryId: string, limit?: number): Promise<HistoryEntry[]>;
};
const s10 = svc as unknown as Step10;

function productWithVariant(over: { variant?: Row; product?: Row } = {}) {
  const c = category();
  const p = product(String(c.id), over.product ?? {});
  const v = variant(String(p.id), { sku: 'BRS-KV-12', price_paise: 179900, mrp_paise: 219900, ...(over.variant ?? {}) });
  return { c, p, v, seed: { categories: [c], products: [p], product_variants: [v], inventory_levels: [level(String(v.id), 0, 0)] } as Partial<Tables> };
}

describe('createVariant (AC-10, FR-4, FR-6)', () => {
  it('AC-10 stores one inactive variant: SKU upper-cased, "1,799.50" → 179950 paise, "2,199" → 219900; id = idFromKey', async () => {
    const c = category();
    const p = product(String(c.id));
    const { fake, db } = setup({ categories: [c], products: [p] });
    const res = await s10.createVariant(db, SA, String(p.id), varInput(), KEY);
    expect(res.replayed).toBe(false);
    expect(res.variant).toMatchObject({
      id: idFromKey(SA, KEY),
      productId: p.id,
      sku: 'BRS-KV-12',
      label: '12 inch',
      labelTa: null,
      pricePaise: 179950,
      mrpPaise: 219900,
      weightGrams: 1200,
      lowStockThreshold: 5,
      sortOrder: 10,
      isActive: false,
    });
    expect(fake.row('product_variants', idFromKey(SA, KEY))).toMatchObject({ price_paise: 179950, mrp_paise: 219900, is_active: false, updated_by: SA });
    expect(res.variant.updatedAt).toBe(fake.row('product_variants', idFromKey(SA, KEY))?.updated_at);
  });

  it('FR-6 money never goes through floats: "0.29" → 29, "1.10" → 110, "49.5" → 4950', async () => {
    const c = category();
    const p = product(String(c.id));
    const { fake, db } = setup({ categories: [c], products: [p] });
    await s10.createVariant(db, SA, String(p.id), varInput({ sku: 'FLT-1', price: '0.29', mrp: '1.10' }), KEY);
    await s10.createVariant(db, SA, String(p.id), varInput({ sku: 'FLT-2', price: '49.5', mrp: '49.5' }), KEY2);
    expect(fake.row('product_variants', idFromKey(SA, KEY))).toMatchObject({ price_paise: 29, mrp_paise: 110 });
    expect(fake.row('product_variants', idFromKey(SA, KEY2))).toMatchObject({ price_paise: 4950, mrp_paise: 4950 });
  });

  it('FR-4 retry → replayed (one row); same key with a different price → IDEMPOTENCY_CONFLICT', async () => {
    const c = category();
    const p = product(String(c.id));
    const { fake, db } = setup({ categories: [c], products: [p] });
    await s10.createVariant(db, SA, String(p.id), varInput(), KEY);
    const again = await s10.createVariant(db, SA, String(p.id), varInput(), KEY);
    expect(again.replayed).toBe(true);
    expect(fake.tables.product_variants).toHaveLength(1);
    const e = await appError(s10.createVariant(db, SA, String(p.id), varInput({ price: '1899' }), KEY));
    expect(e.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('AC-10 duplicate SKU → SKU_TAKEN on field sku, no row written', async () => {
    const { p, seed } = productWithVariant();
    const { fake, db } = setup(seed);
    const e = await actionCode(s10.createVariant(db, SA, String(p.id), varInput({ sku: 'brs-kv-12' }), KEY));
    expect(e.code).toBe('SKU_TAKEN');
    expect(e.fieldErrors?.sku?.length).toBeGreaterThan(0);
    expect(fake.tables.product_variants).toHaveLength(1);
  });
});

describe('updateVariant / setVariantActive (AC-11, AC-12, AC-13, AC-34, AC-35)', () => {
  it('AC-11 a price/MRP edit writes exactly one update (one product_variant.updated entry with only the changed fields)', async () => {
    const { v, seed } = productWithVariant();
    const { fake, db } = setup(seed);
    const res = await s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-12', price: '1,899', mrp: '2,199', weightGrams: null }), String(v.updated_at));
    expect(res.variant).toMatchObject({ pricePaise: 189900, mrpPaise: 219900 });
    expect(fake.writes('product_variants')).toHaveLength(1);
    const entries = fake.tables.audit_log.filter((a) => a.action === 'product_variant.updated');
    expect(entries).toHaveLength(1);
    expect((entries[0]?.details as { changes: Row }).changes).toEqual({ price_paise: { old: 179900, new: 189900 } });
  });

  it('AC-11 price > MRP reaching the database (Zod skipped) → 23514 → VALIDATION_FAILED on field mrp, unchanged', async () => {
    const { v, seed } = productWithVariant();
    const { fake, db } = setup(seed);
    const raw = { ...varInput({ sku: 'BRS-KV-12' }), price: '500', mrp: '400' };
    const e = await actionCode(s10.updateVariant(db, String(v.id), raw, String(v.updated_at)));
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.fieldErrors?.mrp?.length).toBeGreaterThan(0);
    expect(fake.row('product_variants', String(v.id))).toMatchObject({ price_paise: 179900, mrp_paise: 219900 });
  });

  it('AC-12 label / weight / threshold / sort order only → no audit entry; SKU editable before any movement', async () => {
    const { v, seed } = productWithVariant();
    const { fake, db } = setup(seed);
    const auditBefore = fake.tables.audit_log.length;
    await s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-12A', label: '12 in', price: '1,799', mrp: '2,199', weightGrams: '900', lowStockThreshold: '3', sortOrder: '4' }), String(v.updated_at));
    expect(fake.row('product_variants', String(v.id))).toMatchObject({ sku: 'BRS-KV-12A', label: '12 in', weight_grams: 900, low_stock_threshold: 3, sort_order: 4 });
    expect(fake.tables.audit_log).toHaveLength(auditBefore);
  });

  it('AC-35 after a stock movement a SKU change → SKU_LOCKED on field sku; other fields stay editable', async () => {
    const { v, seed } = productWithVariant();
    const { fake, db } = setup({ ...seed, stock_movements: [movement(String(v.id))] });
    const e = await actionCode(s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-99', price: '1,799', mrp: '2,199' }), String(v.updated_at)));
    expect(e.code).toBe('SKU_LOCKED');
    expect(e.fieldErrors?.sku?.length).toBeGreaterThan(0);
    expect(fake.row('product_variants', String(v.id))?.sku).toBe('BRS-KV-12');
    const ok2 = await s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-12', label: 'Twelve inch', price: '1,799', mrp: '2,199' }), String(v.updated_at));
    expect(ok2.variant).toMatchObject({ sku: 'BRS-KV-12', label: 'Twelve inch' });
  });

  it('AC-34 stale edit → CONFLICT with current values in form field names, money as rupee strings', async () => {
    const { v, seed } = productWithVariant({ variant: { weight_grams: 1200, low_stock_threshold: 5, sort_order: 10, label: '12 inch' } });
    const { fake, db } = setup(seed);
    await fake.clientAs(AS_SA2).from('product_variants').update({ price_paise: 189900, mrp_paise: 219950 }).eq('id', String(v.id));
    const theirs = { ...fake.row('product_variants', String(v.id)) };
    const e = await appError(s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-12', price: '1,849', mrp: '2,199' }), String(v.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect(e.details).toMatchObject({
      current: { sku: 'BRS-KV-12', label: '12 inch', labelTa: null, price: '1899', mrp: '2199.50', weightGrams: 1200, lowStockThreshold: 5, sortOrder: 10, isActive: false },
      updatedAt: theirs.updated_at,
      updatedBy: { email: SA2_EMAIL },
    });
    expect(fake.row('product_variants', String(v.id))).toEqual(theirs);
  });

  it('AC-34 stale edit whose values the row already holds → replayed, nothing written', async () => {
    const { v, seed } = productWithVariant({ variant: { weight_grams: 1200, low_stock_threshold: 5, sort_order: 10, label: '12 inch' } });
    const { fake, db } = setup(seed);
    await fake.clientAs(AS_SA2).from('product_variants').update({ price_paise: 189900 }).eq('id', String(v.id));
    const now = { ...fake.row('product_variants', String(v.id)) };
    const res = await s10.updateVariant(db, String(v.id), varInput({ sku: 'BRS-KV-12', price: '1,899', mrp: '2,199' }), String(v.updated_at));
    expect(res.replayed).toBe(true);
    expect(fake.row('product_variants', String(v.id))).toEqual(now);
  });

  it('AC-13 toggles is_active; deactivating the last active variant of an active product leaves the product active', async () => {
    const { p, v, seed } = productWithVariant({ product: { is_active: true }, variant: { is_active: true } });
    const { fake, db } = setup(seed);
    const off = await s10.setVariantActive(db, String(v.id), false, String(v.updated_at));
    expect(off.variant.isActive).toBe(false);
    expect(fake.row('products', String(p.id))?.is_active).toBe(true);
    const entries = fake.tables.audit_log.filter((a) => a.action === 'product_variant.updated');
    expect(entries).toHaveLength(1);
    const on = await s10.setVariantActive(db, String(v.id), true, off.variant.updatedAt);
    expect(on.variant.isActive).toBe(true);
  });

  it('AC-13 a stale variant toggle → CONFLICT; toggle to the state it already has (stale) → replayed', async () => {
    const { v, seed } = productWithVariant({ variant: { is_active: false } });
    const { fake, db } = setup(seed);
    await fake.clientAs(AS_SA2).from('product_variants').update({ is_active: true }).eq('id', String(v.id));
    expect((await s10.setVariantActive(db, String(v.id), true, String(v.updated_at))).replayed).toBe(true);
    const e = await appError(s10.setVariantActive(db, String(v.id), false, String(v.updated_at)));
    expect(e.code).toBe('CONFLICT');
    expect((e.details as { current: Row }).current).toMatchObject({ isActive: true });
  });
});

tokenSuite([
  {
    name: 'updateVariant',
    table: 'product_variants',
    step: 10,
    seed: (u) => {
      const { v, seed } = productWithVariant({ variant: { updated_at: u } });
      return { seed, id: String(v.id) };
    },
    run: (db, id, t) => s10.updateVariant(db, id, varInput({ sku: 'BRS-KV-12', label: 'Token label', price: '1,799', mrp: '2,199' }), t),
    changed: (r) => r?.label === 'Token label',
  },
  {
    name: 'setVariantActive',
    table: 'product_variants',
    step: 10,
    seed: (u) => {
      const { v, seed } = productWithVariant({ variant: { updated_at: u, is_active: false } });
      return { seed, id: String(v.id) };
    },
    run: (db, id, t) => s10.setVariantActive(db, id, true, t),
    changed: (r) => r?.is_active === true,
  },
]);

describe('getProductAdmin (AC-35, AC-36, AC-37 b/c, FR-2)', () => {
  type Shape = { productActive: boolean; activeVariant: boolean; categoryActive: boolean; parent: 'none' | 'active' | 'inactive' };
  function detailSeed(s: Shape) {
    const parent = s.parent === 'none' ? null : category({ is_active: s.parent === 'active', name: 'Pooja items' });
    const c = category({ is_active: s.categoryActive, name: 'Lamps', parent_id: parent ? parent.id : null });
    const p = product(String(c.id), { is_active: s.productActive });
    const v1 = variant(String(p.id), { is_active: s.activeVariant, sort_order: 10, sku: 'A-ONE' });
    const v2 = variant(String(p.id), { is_active: false, sort_order: 20, sku: 'A-TWO' });
    return {
      p, c, parent, v1, v2,
      seed: {
        categories: parent ? [parent, c] : [c],
        products: [p],
        product_variants: [v2, v1],
        inventory_levels: [level(String(v1.id), 12, 2), level(String(v2.id), 7, 0)],
      } as Partial<Tables>,
    };
  }

  const PRECEDENCE: [Shape, ProductDetail['visibility'], { categoryActive: boolean; parentActive: boolean }][] = [
    [{ productActive: false, activeVariant: false, categoryActive: false, parent: 'none' }, 'product_inactive', { categoryActive: false, parentActive: true }],
    [{ productActive: false, activeVariant: true, categoryActive: true, parent: 'none' }, 'product_inactive', { categoryActive: true, parentActive: true }],
    [{ productActive: true, activeVariant: false, categoryActive: false, parent: 'none' }, 'no_active_variant', { categoryActive: false, parentActive: true }],
    [{ productActive: true, activeVariant: true, categoryActive: false, parent: 'none' }, 'category_inactive', { categoryActive: false, parentActive: true }],
    [{ productActive: true, activeVariant: true, categoryActive: true, parent: 'inactive' }, 'category_inactive', { categoryActive: true, parentActive: false }],
    [{ productActive: true, activeVariant: true, categoryActive: true, parent: 'active' }, 'live', { categoryActive: true, parentActive: true }],
    [{ productActive: true, activeVariant: true, categoryActive: true, parent: 'none' }, 'live', { categoryActive: true, parentActive: true }],
  ];
  for (const [shape, visibility, flags] of PRECEDENCE) {
    it(`AC-36 ${JSON.stringify(shape)} → visibility ${visibility}`, async () => {
      const t = detailSeed(shape);
      const { db } = setup(t.seed);
      const d = await s10.getProductAdmin(db, String(t.p.id));
      expect(d?.visibility).toBe(visibility);
      expect(d?.readiness).toMatchObject(flags);
    });
  }

  it('AC-36 readiness figures: active variant / image counts, availableUnits over ACTIVE variants only', async () => {
    const t = detailSeed({ productActive: true, activeVariant: true, categoryActive: true, parent: 'active' });
    const imgs = [image(String(t.p.id), { sort_order: 20 }), image(String(t.p.id), { sort_order: 10 }), image(String(t.p.id), { sort_order: 30, is_active: false })];
    const { db } = setup({ ...t.seed, product_images: imgs });
    const d = await s10.getProductAdmin(db, String(t.p.id));
    expect(d?.readiness).toEqual({ activeVariantCount: 1, activeImageCount: 2, categoryActive: true, parentActive: true, availableUnits: 10 });
  });

  it('AC-36 / FR-2 product, category with parent, variants with levels, images — in ONE database call', async () => {
    const t = detailSeed({ productActive: true, activeVariant: true, categoryActive: true, parent: 'active' });
    const imgs = [image(String(t.p.id), { sort_order: 20, alt_text: 'Side view' }), image(String(t.p.id), { sort_order: 10, alt_text: 'Front view' }), image(String(t.p.id), { sort_order: 30, is_active: false, alt_text: 'Hidden view' })];
    const { fake, db } = setup({ ...t.seed, product_images: imgs, stock_movements: [movement(String(t.v1.id))] });
    const d = await s10.getProductAdmin(db, String(t.p.id));
    expect(fake.calls).toHaveLength(1);
    expect(fake.writes()).toEqual([]);
    expect(d?.product).toMatchObject({ id: t.p.id, isActive: true, updatedAt: t.p.updated_at });
    expect(d?.category).toMatchObject({ id: t.c.id, name: 'Lamps', isActive: true, parent: { id: t.parent?.id, name: 'Pooja items', isActive: true } });
    expect(d?.variants.map((v) => v.sku)).toEqual(['A-ONE', 'A-TWO']);
    expect(d?.variants[0]).toMatchObject({ id: t.v1.id, onHand: 12, reserved: 2, available: 10, isActive: true, pricePaise: t.v1.price_paise, updatedAt: t.v1.updated_at });
    expect(d?.variants[1]).toMatchObject({ onHand: 7, reserved: 0, available: 7, isActive: false });
    expect(d?.images.map((i) => i.altText)).toEqual(['Front view', 'Side view', 'Hidden view']);
    expect(d?.images[2]).toMatchObject({ isActive: false, storagePath: imgs[2]?.storage_path, width: 1200, height: 900 });
  });

  it('AC-35 hasStockHistory: true once any movement exists (also when on_hand is back to 0), else false', async () => {
    const t = detailSeed({ productActive: false, activeVariant: true, categoryActive: true, parent: 'none' });
    const seed = { ...t.seed, inventory_levels: [level(String(t.v1.id), 0, 0), level(String(t.v2.id), 0, 0)], stock_movements: [movement(String(t.v1.id))] };
    const { db } = setup(seed);
    const d = await s10.getProductAdmin(db, String(t.p.id));
    const bySku = new Map(d?.variants.map((v) => [v.sku, v]));
    expect(bySku.get('A-ONE')?.hasStockHistory).toBe(true);
    expect(bySku.get('A-TWO')?.hasStockHistory).toBe(false);
  });

  it('AC-37 b isLastActiveVariant only for the single active variant of an ACTIVE product', async () => {
    const live = detailSeed({ productActive: true, activeVariant: true, categoryActive: true, parent: 'none' });
    const a = setup(live.seed);
    const d1 = await s10.getProductAdmin(a.db, String(live.p.id));
    expect(d1?.variants.map((v) => [v.sku, v.isLastActiveVariant])).toEqual([['A-ONE', true], ['A-TWO', false]]);

    const off = detailSeed({ productActive: false, activeVariant: true, categoryActive: true, parent: 'none' });
    const b = setup(off.seed);
    const d2 = await s10.getProductAdmin(b.db, String(off.p.id));
    expect(d2?.variants.every((v) => v.isLastActiveVariant === false)).toBe(true);

    const two = detailSeed({ productActive: true, activeVariant: true, categoryActive: true, parent: 'none' });
    const both = { ...two.seed, product_variants: [{ ...two.v1 }, { ...two.v2, is_active: true }] };
    const c = setup(both);
    const d3 = await s10.getProductAdmin(c.db, String(two.p.id));
    expect(d3?.variants.every((v) => v.isLastActiveVariant === false)).toBe(true);
  });

  it('AC-37 c isLastActiveImage only for the single active image of an ACTIVE product', async () => {
    const t = detailSeed({ productActive: true, activeVariant: true, categoryActive: true, parent: 'none' });
    const imgs = [image(String(t.p.id), { sort_order: 10 }), image(String(t.p.id), { sort_order: 20, is_active: false })];
    const a = setup({ ...t.seed, product_images: imgs });
    const d1 = await s10.getProductAdmin(a.db, String(t.p.id));
    expect(d1?.images.map((i) => i.isLastActiveImage)).toEqual([true, false]);

    const b = setup({ ...t.seed, products: [{ ...t.p, is_active: false }], product_images: imgs });
    const d2 = await s10.getProductAdmin(b.db, String(t.p.id));
    expect(d2?.images.map((i) => i.isLastActiveImage)).toEqual([false, false]);

    const c = setup({ ...t.seed, product_images: [imgs[0] as Row, { ...(imgs[1] as Row), is_active: true }] });
    const d3 = await s10.getProductAdmin(c.db, String(t.p.id));
    expect(d3?.images.map((i) => i.isLastActiveImage)).toEqual([false, false]);
  });

  it('AC-36 unknown product id → null', async () => {
    const { db } = setup();
    await expect(s10.getProductAdmin(db, MISSING)).resolves.toBeNull();
  });
});

// G5 (review 2026-12-22): hosted PostgREST can resolve `parent:categories!parent_id(...)` to the one-to-many side,
// so `parent` arrives as the row's CHILD categories array. The services must show the real parent (read by
// parent_id), never a child, and never treat the array as "no parent" / "inactive parent". Both embed shapes run.
describe('G5 parent category when the self-embed returns the children array', () => {
  const SHAPES = ['parent', 'children'] as const;
  function setupShape(seed: Partial<Tables>, selfEmbed: (typeof SHAPES)[number]) {
    const profiles = [profileRow(SA, SA_EMAIL), profileRow(SA2, SA2_EMAIL), profileRow(IO, IO_EMAIL)];
    const fake = createFakeAdminDb({ ...seed, profiles }, { caller: AS_SA, selfEmbed });
    return { fake, db: fake.client as unknown as Db };
  }
  function tree(parentActive: boolean) {
    const top = category({ is_active: parentActive, name: 'Pooja items' });
    const sub = category({ parent_id: top.id, is_active: true, name: 'Lamps' });
    const sibling = category({ parent_id: top.id, is_active: !parentActive, name: 'Incense' });
    const inSub = product(String(sub.id), { is_active: true });
    const inTop = product(String(top.id), { is_active: true });
    const seed: Partial<Tables> = {
      categories: [top, sub, sibling],
      products: [inSub, inTop],
      product_variants: [variant(String(inSub.id), { is_active: true }), variant(String(inTop.id), { is_active: true })],
    };
    return { top, sub, sibling, inSub, inTop, seed };
  }

  it('fixture: selfEmbed "children" really returns the child categories array for categories!parent_id', async () => {
    const t = tree(true);
    const { fake } = setupShape(t.seed, 'children');
    const { data, error } = await (fake.client as unknown as { from: (t: string) => any }) // eslint-disable-line @typescript-eslint/no-explicit-any
      .from('categories')
      .select('id, parent:categories!parent_id(id, name)')
      .eq('id', String(t.top.id))
      .single();
    expect(error).toBeNull();
    expect(Array.isArray(data.parent)).toBe(true);
    expect((data.parent as Row[]).map((c) => c.name).sort()).toEqual(['Incense', 'Lamps']);
  });

  for (const shape of SHAPES) {
    it(`G5 [${shape}] getProductAdmin: a sub-category's parent is its real parent (name, active state), not a child`, async () => {
      for (const parentActive of [true, false]) {
        const t = tree(parentActive);
        const { db } = setupShape(t.seed, shape);
        const d = await s10.getProductAdmin(db, String(t.inSub.id));
        expect(d?.category).toMatchObject({ id: t.sub.id, name: 'Lamps', isActive: true, parent: { id: t.top.id, name: 'Pooja items', isActive: parentActive } });
        expect(d?.readiness.parentActive).toBe(parentActive);
        expect(d?.visibility).toBe(parentActive ? 'live' : 'category_inactive');
      }
    });

    it(`G5 [${shape}] getProductAdmin: a top-level category with sub-categories has NO parent (a child is never shown as parent)`, async () => {
      const t = tree(true);
      const { db } = setupShape(t.seed, shape);
      const d = await s10.getProductAdmin(db, String(t.inTop.id));
      expect(d?.category).toMatchObject({ id: t.top.id, name: 'Pooja items', isActive: true, parent: null });
      expect(d?.readiness.parentActive).toBe(true);
      expect(d?.visibility).toBe('live');
    });

    it(`G5 [${shape}] categoryImpact of a sub-category follows the real parent's active state`, async () => {
      const on = tree(true);
      expect(await svc.categoryImpact(setupShape(on.seed, shape).db, String(on.sub.id))).toEqual({ liveProducts: 1 });
      const off = tree(false);
      expect(await svc.categoryImpact(setupShape(off.seed, shape).db, String(off.sub.id))).toEqual({ liveProducts: 0 });
    });

    it(`G5 [${shape}] categoryImpact of a top-level category is not affected by its children in the embed`, async () => {
      const t = tree(true);
      // top active; sub active (1 live product), sibling inactive; top's own product live → 2
      expect(await svc.categoryImpact(setupShape(t.seed, shape).db, String(t.top.id))).toEqual({ liveProducts: 2 });
    });
  }
});

describe('productHistory / categoryHistory (AC-14, C13, C15)', () => {
  function historySeed() {
    const c = category({ slug: 'lamps' });
    const p = product(String(c.id), { slug: 'brass-diya' });
    const other = product(String(c.id), { slug: 'other' });
    const v = variant(String(p.id), { sku: 'BRS-KV-12' });
    const ov = variant(String(other.id), { sku: 'OTH-1' });
    const entries: Row[] = [];
    // 23 entries for p (oldest first): 12 variant price edits, 11 product toggles; interleaved with foreign ones.
    for (let i = 0; i < 23; i++) {
      if (i % 2 === 0) {
        entries.push(audit({ actor_id: SA, action: 'product_variant.updated', entity_type: 'product_variants', entity_id: v.id, details: { changes: { price_paise: { old: 100_000 + i, new: 100_000 + i + 1 } }, source: 'app', sku: 'BRS-KV-12', product_id: p.id } }));
        entries.push(audit({ actor_id: SA, action: 'product_variant.updated', entity_type: 'product_variants', entity_id: ov.id, details: { changes: { price_paise: { old: 1, new: 2 } }, source: 'app', sku: 'OTH-1', product_id: other.id } }));
      } else {
        entries.push(audit({ actor_id: SA, action: i % 4 === 1 ? 'product.activated' : 'product.deactivated', entity_type: 'products', entity_id: p.id, details: { changes: { is_active: { old: i % 4 !== 1, new: i % 4 === 1 } }, source: 'app', slug: 'brass-diya' } }));
        entries.push(audit({ actor_id: SA, action: 'product.activated', entity_type: 'products', entity_id: other.id, details: { changes: { is_active: { old: false, new: true } }, source: 'app', slug: 'other' } }));
      }
    }
    for (let i = 0; i < 12; i++) {
      entries.push(audit({ actor_id: SA, action: i % 2 ? 'category.deactivated' : 'category.activated', entity_type: 'categories', entity_id: c.id, details: { changes: { is_active: { old: i % 2 === 1, new: i % 2 === 0 } }, source: 'app', slug: 'lamps' } }));
    }
    return { c, p, v, other, entries, seed: { categories: [c], products: [p, other], product_variants: [v, ov], audit_log: entries } as Partial<Tables> };
  }

  it('AC-14 product entries + its variants\' entries only, newest first, 20 per page with total', async () => {
    const t = historySeed();
    const { db } = setup(t.seed);
    const own = t.entries.filter(
      (e) => (e.entity_type === 'products' && e.entity_id === t.p.id) || (e.entity_type === 'product_variants' && (e.details as Row).product_id === t.p.id),
    );
    expect(own).toHaveLength(23);
    const newestFirst = [...own].reverse().map((e) => e.id);
    const page1 = await s10.productHistory(db, String(t.p.id), 1);
    expect(page1.total).toBe(23);
    expect(page1.items.map((e) => e.id)).toEqual(newestFirst.slice(0, 20));
    const page2 = await s10.productHistory(db, String(t.p.id), 2);
    expect(page2.total).toBe(23);
    expect(page2.items.map((e) => e.id)).toEqual(newestFirst.slice(20));
  });

  it('AC-14 lines: money in rupees, SKU on variant lines, isActive as booleans, created entries have old null', async () => {
    const c = category();
    const p = product(String(c.id));
    const v = variant(String(p.id), { sku: 'BRS-KV-12' });
    const created = audit({ actor_id: SA, action: 'product_variant.created', entity_type: 'product_variants', entity_id: v.id, details: { changes: { price_paise: { old: null, new: 4950 }, mrp_paise: { old: null, new: 4950 }, is_active: { old: null, new: false } }, source: 'app', sku: 'BRS-KV-12', product_id: p.id } });
    const edited = audit({ actor_id: SA, action: 'product_variant.updated', entity_type: 'product_variants', entity_id: v.id, details: { changes: { mrp_paise: { old: 219900, new: 229950 }, price_paise: { old: 179900, new: 189900 } }, source: 'app', sku: 'BRS-KV-12', product_id: p.id } });
    const toggled = audit({ actor_id: SA, action: 'product.activated', entity_type: 'products', entity_id: p.id, details: { changes: { is_active: { old: false, new: true } }, source: 'app', slug: String(p.slug) } });
    const { db } = setup({ categories: [c], products: [p], product_variants: [v], audit_log: [created, edited, toggled] });
    const { items } = await s10.productHistory(db, String(p.id), 1);
    expect(items.map((e) => e.id)).toEqual([toggled.id, edited.id, created.id]);
    expect(items[0]).toMatchObject({ action: 'product.activated', entityType: 'products', sku: null, actor: SA_EMAIL, createdAt: toggled.created_at, changes: [{ field: 'isActive', old: false, new: true }] });
    expect(items[1]).toMatchObject({ sku: 'BRS-KV-12', changes: [{ field: 'price', old: '₹1,799', new: '₹1,899' }, { field: 'mrp', old: '₹2,199', new: '₹2,299.50' }] });
    expect(items[2]).toMatchObject({
      action: 'product_variant.created',
      sku: 'BRS-KV-12',
      changes: [{ field: 'price', old: null, new: '₹49.50' }, { field: 'mrp', old: null, new: '₹49.50' }, { field: 'isActive', old: null, new: false }],
    });
  });

  it('AC-14 actor: profile email · "System" for a null actor with source database/service_role · "Former staff member" without a profile', async () => {
    const c = category();
    const p = product(String(c.id));
    const mk = (actor: string | null, source: string) =>
      audit({ actor_id: actor, action: 'product.activated', entity_type: 'products', entity_id: p.id, details: { changes: { is_active: { old: false, new: true } }, source, slug: String(p.slug) } });
    const rows = [mk(SA2, 'app'), mk(null, 'database'), mk(null, 'service_role'), mk(GONE, 'app')];
    const { db } = setup({ categories: [c], products: [p], audit_log: rows });
    const { items } = await s10.productHistory(db, String(p.id), 1);
    const byId = new Map(items.map((e) => [e.id, e.actor]));
    expect(byId.get(String(rows[0]?.id))).toBe(SA2_EMAIL);
    expect(byId.get(String(rows[1]?.id))).toBe(HISTORY_ACTOR.system);
    expect(byId.get(String(rows[2]?.id))).toBe(HISTORY_ACTOR.system);
    expect(byId.get(String(rows[3]?.id))).toBe(HISTORY_ACTOR.formerStaff);
  });

  it('AC-14 IO reads no audit entries (01 RLS): empty history, total 0', async () => {
    const t = historySeed();
    const { db } = setup(t.seed, AS_IO);
    await expect(s10.productHistory(db, String(t.p.id), 1)).resolves.toEqual({ items: [], total: 0 });
  });

  it('C15 categoryHistory: that category\'s entries only, newest first, default limit 10, explicit limit honoured', async () => {
    const t = historySeed();
    const other = category();
    const foreign = audit({ actor_id: SA, action: 'category.activated', entity_type: 'categories', entity_id: other.id, details: { changes: { is_active: { old: false, new: true } }, source: 'app', slug: String(other.slug) } });
    const { db } = setup({ ...t.seed, categories: [t.c, other], audit_log: [...t.entries, foreign] });
    const own = t.entries.filter((e) => e.entity_type === 'categories' && e.entity_id === t.c.id).reverse();
    const ten = await s10.categoryHistory(db, String(t.c.id));
    expect(ten.map((e) => e.id)).toEqual(own.slice(0, 10).map((e) => e.id));
    expect(ten[0]).toMatchObject({ entityType: 'categories', sku: null, actor: SA_EMAIL });
    const three = await s10.categoryHistory(db, String(t.c.id), 3);
    expect(three.map((e) => e.id)).toEqual(own.slice(0, 3).map((e) => e.id));
  });

  it('AC-14 history reads write nothing (no audit insert, no update)', async () => {
    const t = historySeed();
    const { fake, db } = setup(t.seed);
    await s10.productHistory(db, String(t.p.id), 1);
    await s10.categoryHistory(db, String(t.c.id));
    expect(fake.writes()).toEqual([]);
  });
});
