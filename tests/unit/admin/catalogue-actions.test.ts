// 03a step 13 — catalogue server actions (spec Part A FR-1, FR-3, FR-4, FR-5, FR-11, AC-25, AC-34, AC-38, AC-40,
// §5.2, §5.3; C16; Part C rows AC-25, FR-3 and §5 negative control "parse before requireActionRole").
// The Supabase client is mocked so the REAL requireActionRole('write.catalogue') runs (roles read from
// `staff_roles` per call); the services are mocked (each has its own tests), so this file pins the action layer.
//
// Contract ('@/app/admin/catalogue/actions', 'use server'). Every export is an async server action
//   (prev: unknown, formData: FormData) => Promise<ActionResult<T>>   (ActionResult from '@/app/admin/_shared/action-result')
// and every action, in this order (FR-3):
//   1. await requireActionRole('write.catalogue') — anon → { error: { code: 'UNAUTHENTICATED' } }, any caller
//      without store_admin → { error: { code: 'FORBIDDEN' } }; BEFORE the form is read or parsed, and no service
//      is called (AC-25). Every export of this module refuses everyone but store_admin.
//   2. Zod (§5.2 schemas) over the form fields below → VALIDATION_FAILED with fieldErrors keyed by FORM field
//      name, and no service call. Blank optional fields ('' / whitespace) → null. Update and toggle actions also
//      require `expectedUpdatedAt` to pass ExpectedUpdatedAt (AC-34) before the service is called.
//   3. exactly ONE service call with the caller's user-scoped client (the one createClient() gives; FR-1) and the
//      parsed values, exactly as listed below;
//   4. success → { ok: true, data, replayed? } (replayed copied from the service result when it has one;
//      the upload and move actions return the service result itself as `data`); any throw → { error } built by
//      toActionError (AppError code/details kept; Postgres errors through the §3 table; unknown → INTERNAL).
//      An action never throws, never redirects;
//   5. on success, revalidatePath only for paths under /admin/ (never the storefront, never revalidateTag);
//      nothing is revalidated when the action fails.
// Form fields → service call (KEY = idempotencyKey, T = expectedUpdatedAt; svc = admin-catalogue, img = admin-images):
//   createCategoryAction        name, nameTa, slug, parentId, sortOrder, idempotencyKey → svc.createCategory(db, userId, CategoryInput, KEY)
//   updateCategoryAction        id, name, nameTa, slug, parentId, sortOrder, expectedUpdatedAt → svc.updateCategory(db, id, CategoryInput, T)
//   setCategoryActiveAction     id, active ('true' | 'false'), expectedUpdatedAt → svc.setCategoryActive(db, id, boolean, T)
//   removeCategoryImageAction   id, expectedUpdatedAt → svc.setCategoryImage(db, id, null, T)            (AC-40 remove)
//   createCategoryImageUploadAction categoryId, contentType, size, idempotencyKey → img.createCategoryImageUpload(db, userId, CategoryImageUploadRequest)
//   attachCategoryImageAction   categoryId, imageId, ext, expectedUpdatedAt → img.attachCategoryImage(db, AttachCategoryImageInput)
//   createProductAction         categoryId, name, nameTa, slug, description, specLabel[], specValue[], sortOrder, idempotencyKey
//                               → svc.createProduct(db, userId, ProductInput, KEY)   (specifications = the specLabel/specValue
//                                 pairs in order; a pair with both blank is dropped)
//   updateProductAction         id + the product fields + expectedUpdatedAt → svc.updateProduct(db, id, ProductInput, T)
//   setProductActiveAction      id, active, expectedUpdatedAt → svc.setProductActive(db, id, boolean, T)
//   createVariantAction         productId, sku, label, labelTa, price, mrp, weightGrams, lowStockThreshold, sortOrder,
//                               idempotencyKey → svc.createVariant(db, userId, productId, VariantInput, KEY)
//   updateVariantAction         id, productId + the variant fields + expectedUpdatedAt → svc.updateVariant(db, id, VariantInput, T)
//   setVariantActiveAction      id, productId, active, expectedUpdatedAt → svc.setVariantActive(db, id, boolean, T)
//   createImageUploadAction     productId, contentType, size, idempotencyKey → img.createImageUpload(db, userId, ImageUploadRequest)
//   attachImageAction           productId, imageId, ext, altText → img.attachImage(db, AttachImageInput)
//   updateImageAltAction        id, productId, altText, expectedUpdatedAt → img.updateImage(db, id, { altText }, T)
//   setImageActiveAction        id, productId, active, expectedUpdatedAt → img.updateImage(db, id, { isActive }, T)
//   moveImageAction             productId, imageId, direction ('up' | 'down' | 'main'), expectedIds[] (repeated field,
//                               page order) → img.moveImage(db, productId, imageId, direction, expectedIds)   (AC-38, ImageReorder caps)
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  roles: [] as string[],
  events: [] as string[],
}));

const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
}));

const catalogueSvc = vi.hoisted(() => ({
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  setCategoryActive: vi.fn(),
  setCategoryImage: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  setProductActive: vi.fn(),
  createVariant: vi.fn(),
  updateVariant: vi.fn(),
  setVariantActive: vi.fn(),
}));
const imageSvc = vi.hoisted(() => ({
  createImageUpload: vi.fn(),
  attachImage: vi.fn(),
  updateImage: vi.fn(),
  moveImage: vi.fn(),
  createCategoryImageUpload: vi.fn(),
  attachCategoryImage: vi.fn(),
}));

function rolesQuery() {
  state.events.push('roles');
  const result = { data: state.roles.map((role) => ({ role })), error: null };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/admin-catalogue', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...catalogueSvc,
}));
vi.mock('@/server/services/admin-images', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...imageSvc,
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  }),
  forbidden: vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  }),
  notFound: vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })),
}));

const { revalidatePath, revalidateTag } = await import('next/cache');
const { redirect, forbidden, notFound } = await import('next/navigation');
const actions = (await import('@/app/admin/catalogue/actions')) as unknown as Record<string, unknown>;
const { AppError } = await import('@/server/http/errors');
const { messages } = await import('@/lib/i18n/messages/en');
const v = await import('@/lib/validation/admin-catalogue');

// ---------------------------------------------------------------- principals and literals

const SA = { sub: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' };
const OTHER = { sub: '10000000-0000-4000-8000-0000000000b2', email: 'e2e-other@sannidhi.test' };
type Principal = { name: string; claims: typeof state.claims; roles: string[]; code: 'FORBIDDEN' | 'UNAUTHENTICATED' };
const REFUSED: Principal[] = [
  { name: 'inventory_operator', claims: OTHER, roles: ['inventory_operator'], code: 'FORBIDDEN' },
  { name: 'fulfilment_operator', claims: OTHER, roles: ['fulfilment_operator'], code: 'FORBIDDEN' },
  { name: 'priest_coordinator', claims: OTHER, roles: ['priest_coordinator'], code: 'FORBIDDEN' },
  { name: 'prohithar', claims: OTHER, roles: ['prohithar'], code: 'FORBIDDEN' },
  { name: 'customer (no role)', claims: OTHER, roles: [], code: 'FORBIDDEN' },
  { name: 'anon', claims: null, roles: [], code: 'UNAUTHENTICATED' },
];

const CAT = '20000000-0000-4000-8000-000000000001';
const PARENT = '20000000-0000-4000-8000-000000000002';
const PROD = '30000000-0000-4000-8000-000000000001';
const VAR = '40000000-0000-4000-8000-000000000001';
const IMG = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000003'] as const;
const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';
const T = '2026-12-22T10:00:01.000123+00:00';

type Fields = Record<string, string | string[]>;
function form(fields: Fields): FormData {
  const fd = new FormData();
  for (const [k, val] of Object.entries(fields)) for (const item of Array.isArray(val) ? val : [val]) fd.append(k, item);
  return fd;
}

const CATEGORY_FIELDS = { name: 'Lamps', nameTa: 'விளக்குகள்', slug: 'lamps', parentId: PARENT, sortOrder: '10' };
const CATEGORY_INPUT = () => v.CategoryInput.parse({ name: 'Lamps', nameTa: 'விளக்குகள்', slug: 'lamps', parentId: PARENT, sortOrder: '10' });
const PRODUCT_FIELDS: Fields = {
  categoryId: CAT,
  name: 'Brass kuthu vilakku',
  nameTa: '',
  slug: 'brass-kuthu-vilakku',
  description: '',
  specLabel: ['Material', 'Height'],
  specValue: ['Brass', '12 inch'],
  sortOrder: '0',
};
const PRODUCT_INPUT = () =>
  v.ProductInput.parse({
    categoryId: CAT,
    name: 'Brass kuthu vilakku',
    nameTa: null,
    slug: 'brass-kuthu-vilakku',
    description: null,
    specifications: [
      { label: 'Material', value: 'Brass' },
      { label: 'Height', value: '12 inch' },
    ],
    sortOrder: '0',
  });
const VARIANT_FIELDS = {
  sku: 'brs-kv-12',
  label: '12 inch',
  labelTa: '',
  price: '1,799.50',
  mrp: '2199',
  weightGrams: '',
  lowStockThreshold: '5',
  sortOrder: '0',
};
const VARIANT_INPUT = () =>
  v.VariantInput.parse({ sku: 'brs-kv-12', label: '12 inch', labelTa: null, price: '1,799.50', mrp: '2199', weightGrams: null, lowStockThreshold: '5', sortOrder: '0' });

type Case = {
  action: string;
  fields: Fields;
  svc: Record<string, ReturnType<typeof vi.fn>>;
  fn: string;
  args: () => unknown[];
  result: unknown;
  /** data must equal the service result (browser needs it: upload states, new image order). */
  dataIsResult?: boolean;
};

const CASES: Case[] = [
  { action: 'createCategoryAction', fields: { ...CATEGORY_FIELDS, idempotencyKey: KEY }, svc: catalogueSvc, fn: 'createCategory', args: () => [client, SA.sub, CATEGORY_INPUT(), KEY], result: { category: { id: CAT }, replayed: false } },
  { action: 'updateCategoryAction', fields: { id: CAT, ...CATEGORY_FIELDS, expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'updateCategory', args: () => [client, CAT, CATEGORY_INPUT(), T], result: { category: { id: CAT }, replayed: false } },
  { action: 'setCategoryActiveAction', fields: { id: CAT, active: 'true', expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'setCategoryActive', args: () => [client, CAT, true, T], result: { category: { id: CAT }, replayed: false } },
  { action: 'removeCategoryImageAction', fields: { id: CAT, expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'setCategoryImage', args: () => [client, CAT, null, T], result: { updatedAt: T, replayed: false } },
  {
    action: 'createCategoryImageUploadAction',
    fields: { categoryId: CAT, contentType: 'image/png', size: '20000', idempotencyKey: KEY },
    svc: imageSvc,
    fn: 'createCategoryImageUpload',
    args: () => [client, SA.sub, { categoryId: CAT, contentType: 'image/png', size: 20000, idempotencyKey: KEY }],
    result: { state: 'upload', imageId: IMG[0], path: `categories/${CAT}/${IMG[0]}.png`, token: 'tok' },
    dataIsResult: true,
  },
  {
    action: 'attachCategoryImageAction',
    fields: { categoryId: CAT, imageId: IMG[0], ext: 'png', expectedUpdatedAt: T },
    svc: imageSvc,
    fn: 'attachCategoryImage',
    args: () => [client, { categoryId: CAT, imageId: IMG[0], ext: 'png', expectedUpdatedAt: T }],
    result: { updatedAt: T, replayed: false },
  },
  { action: 'createProductAction', fields: { ...PRODUCT_FIELDS, idempotencyKey: KEY }, svc: catalogueSvc, fn: 'createProduct', args: () => [client, SA.sub, PRODUCT_INPUT(), KEY], result: { product: { id: PROD }, replayed: false } },
  { action: 'updateProductAction', fields: { id: PROD, ...PRODUCT_FIELDS, expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'updateProduct', args: () => [client, PROD, PRODUCT_INPUT(), T], result: { product: { id: PROD }, replayed: false } },
  { action: 'setProductActiveAction', fields: { id: PROD, active: 'false', expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'setProductActive', args: () => [client, PROD, false, T], result: { product: { id: PROD }, replayed: false } },
  { action: 'createVariantAction', fields: { productId: PROD, ...VARIANT_FIELDS, idempotencyKey: KEY }, svc: catalogueSvc, fn: 'createVariant', args: () => [client, SA.sub, PROD, VARIANT_INPUT(), KEY], result: { variant: { id: VAR }, replayed: false } },
  { action: 'updateVariantAction', fields: { id: VAR, productId: PROD, ...VARIANT_FIELDS, expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'updateVariant', args: () => [client, VAR, VARIANT_INPUT(), T], result: { variant: { id: VAR }, replayed: false } },
  { action: 'setVariantActiveAction', fields: { id: VAR, productId: PROD, active: 'true', expectedUpdatedAt: T }, svc: catalogueSvc, fn: 'setVariantActive', args: () => [client, VAR, true, T], result: { variant: { id: VAR }, replayed: false } },
  {
    action: 'createImageUploadAction',
    fields: { productId: PROD, contentType: 'image/jpeg', size: '1048576', idempotencyKey: KEY },
    svc: imageSvc,
    fn: 'createImageUpload',
    args: () => [client, SA.sub, { productId: PROD, contentType: 'image/jpeg', size: 1_048_576, idempotencyKey: KEY }],
    result: { state: 'uploaded', imageId: IMG[0], path: `products/${PROD}/${IMG[0]}.jpg` },
    dataIsResult: true,
  },
  {
    action: 'attachImageAction',
    fields: { productId: PROD, imageId: IMG[0], ext: 'jpg', altText: 'Brass lamp, front view' },
    svc: imageSvc,
    fn: 'attachImage',
    args: () => [client, { productId: PROD, imageId: IMG[0], ext: 'jpg', altText: 'Brass lamp, front view' }],
    result: { image: { id: IMG[0] }, replayed: false },
  },
  {
    action: 'updateImageAltAction',
    fields: { id: IMG[1], productId: PROD, altText: '  Brass lamp, side view  ', expectedUpdatedAt: T },
    svc: imageSvc,
    fn: 'updateImage',
    args: () => [client, IMG[1], { altText: 'Brass lamp, side view' }, T],
    result: { image: { id: IMG[1] }, replayed: false },
  },
  {
    action: 'setImageActiveAction',
    fields: { id: IMG[1], productId: PROD, active: 'false', expectedUpdatedAt: T },
    svc: imageSvc,
    fn: 'updateImage',
    args: () => [client, IMG[1], { isActive: false }, T],
    result: { image: { id: IMG[1] }, replayed: false },
  },
  {
    action: 'moveImageAction',
    fields: { productId: PROD, imageId: IMG[2], direction: 'up', expectedIds: [...IMG] },
    svc: imageSvc,
    fn: 'moveImage',
    args: () => [client, PROD, IMG[2], 'up', [...IMG]],
    result: [{ id: IMG[0] }, { id: IMG[2] }, { id: IMG[1] }],
    dataIsResult: true,
  },
];
const ACTION_NAMES = CASES.map((c) => c.action);
const UPDATE_ACTIONS = CASES.filter((c) => 'expectedUpdatedAt' in c.fields).map((c) => c.action);

function call(name: string, fd: FormData): Promise<Record<string, unknown>> {
  const fn = actions[name];
  if (typeof fn !== 'function') throw new Error(`missing export ${name}`);
  return (fn as (prev: unknown, fd: FormData) => Promise<Record<string, unknown>>)(null, fd);
}
function allServiceCalls(): number {
  return [...Object.values(catalogueSvc), ...Object.values(imageSvc)].reduce((n, f) => n + f.mock.calls.length, 0);
}
function as(p: { claims: typeof state.claims; roles: string[] }) {
  state.claims = p.claims;
  state.roles = p.roles;
}
const asSA = () => as({ claims: SA, roles: ['store_admin'] });
const exported = () => Object.entries(actions).filter(([, val]) => typeof val === 'function').map(([k]) => k);

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.roles = [];
  state.events = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  client.auth.getClaims.mockImplementation(async () => {
    state.events.push('claims');
    return state.claims
      ? { data: { claims: state.claims, header: { alg: 'ES256' }, signature: new Uint8Array() }, error: null }
      : { data: null, error: null };
  });
  client.auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
  client.auth.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
  client.from.mockImplementation((table: string) => {
    if (table === 'staff_roles') return rolesQuery();
    throw new Error(`actions must not read ${table} directly (one service call, FR-3)`);
  });
  client.rpc.mockImplementation(() => {
    throw new Error('actions must not call rpc directly (one service call, FR-3)');
  });
  for (const c of CASES) c.svc[c.fn]?.mockImplementation(async () => structuredClone(c.result));
});

// =========================================================================================== module shape

describe('FR-3 catalogue actions module', () => {
  it.each(ACTION_NAMES)('FR-3 exports %s as an async server action', (name) => {
    expect(typeof actions[name]).toBe('function');
  });
});

// =========================================================================================== AC-25 refusals

describe('AC-25 every catalogue action refuses everyone but store_admin, before reading the form', () => {
  it('AC-25 the module exports at least the 17 contract actions (so the loops below are not vacuous)', () => {
    expect(exported()).toEqual(expect.arrayContaining(ACTION_NAMES));
  });

  for (const p of REFUSED) {
    it(`AC-25 ${p.name}: every exported action → ${p.code} on an EMPTY form (role checked before Zod), no service call`, async () => {
      as(p);
      const names = exported();
      expect(names.length).toBeGreaterThanOrEqual(ACTION_NAMES.length);
      for (const name of names) {
        const res = await call(name, new FormData());
        expect(res, name).toEqual({ error: expect.objectContaining({ code: p.code }) });
        expect((res.error as { fieldErrors?: unknown }).fieldErrors, name).toBeUndefined();
      }
      expect(allServiceCalls()).toBe(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it(`AC-25 ${p.name}: every contract action → ${p.code} on a VALID form, no service call`, async () => {
      as(p);
      for (const c of CASES) {
        const res = await call(c.action, form(c.fields));
        expect(res, c.action).toEqual({ error: expect.objectContaining({ code: p.code }) });
      }
      expect(allServiceCalls()).toBe(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  }

  it('FR-3 the role check reads staff_roles on every call (a revoked role applies to the next call)', async () => {
    asSA();
    await call('setProductActiveAction', form({ id: PROD, active: 'true', expectedUpdatedAt: T }));
    state.roles = [];
    const res = await call('setProductActiveAction', form({ id: PROD, active: 'true', expectedUpdatedAt: T }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'FORBIDDEN' }) });
    expect(catalogueSvc.setProductActive).toHaveBeenCalledTimes(1);
    expect(state.events.filter((e) => e === 'roles')).toHaveLength(2);
  });

  it('FR-3 refusals never navigate (no redirect / forbidden / notFound) and are plain results', async () => {
    as(REFUSED[0] as Principal);
    await call('createProductAction', form(PRODUCT_FIELDS));
    as(REFUSED[REFUSED.length - 1] as Principal);
    await call('createProductAction', form(PRODUCT_FIELDS));
    expect(redirect).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });
});

// =========================================================================================== store_admin path

describe('FR-3 store_admin: Zod → one service call with the user-scoped client → ActionResult', () => {
  it.each(CASES.map((c) => [c.action, c] as const))('FR-3 %s calls its service once with the parsed values', async (_n, c) => {
    asSA();
    const res = await call(c.action, form(c.fields));
    expect(res).toMatchObject({ ok: true });
    expect(res).not.toHaveProperty('error');
    expect(allServiceCalls()).toBe(1);
    expect(c.svc[c.fn]).toHaveBeenCalledTimes(1);
    expect(c.svc[c.fn]?.mock.calls[0]).toEqual(c.args());
    expect(c.svc[c.fn]?.mock.calls[0]?.[0]).toBe(client);
    if (c.dataIsResult) expect(res.data).toEqual(c.result);
  });

  it.each(CASES.map((c) => [c.action, c] as const))('FR-3 %s revalidates /admin/ paths only, on success', async (_n, c) => {
    asSA();
    await call(c.action, form(c.fields));
    const paths = vi.mocked(revalidatePath).mock.calls.map((a) => a[0]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(p).toMatch(/^\/admin\//);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(ACTION_NAMES)('FR-3 %s with an empty form → VALIDATION_FAILED with fieldErrors, no service call, nothing revalidated', async (name) => {
    asSA();
    const res = await call(name, new FormData());
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(Object.keys((res.error as { fieldErrors?: object }).fieldErrors ?? {}).length).toBeGreaterThan(0);
    expect(allServiceCalls()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(UPDATE_ACTIONS)('AC-34 %s without expectedUpdatedAt → VALIDATION_FAILED, no service call', async (name) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const { expectedUpdatedAt: _drop, ...rest } = c.fields;
    void _drop;
    const res = await call(name, form(rest));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(allServiceCalls()).toBe(0);
  });

  it.each(UPDATE_ACTIONS)('AC-34 %s passes expectedUpdatedAt to the service byte-identical (C22)', async (name) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const odd = '2026-12-22T10:00:01.1Z';
    await call(name, form({ ...c.fields, expectedUpdatedAt: odd }));
    const args = c.svc[c.fn]?.mock.calls[0] ?? [];
    const token = args.find((a) => typeof a === 'string' && a.startsWith('2026-12-22T')) ?? (args.at(-1) as { expectedUpdatedAt?: string })?.expectedUpdatedAt;
    expect(token).toBe(odd);
  });

  it.each([
    ['createVariantAction', { price: '17.999' }, 'price'],
    ['createVariantAction', { price: 'abc' }, 'price'],
    ['createVariantAction', { price: '500', mrp: '400' }, 'mrp'],
    ['createVariantAction', { sku: '-BAD' }, 'sku'],
    ['createProductAction', { name: '' }, 'name'],
    ['createProductAction', { categoryId: 'not-a-uuid' }, 'categoryId'],
    ['createCategoryAction', { slug: 'Not A Slug' }, 'slug'],
    ['attachImageAction', { altText: 'ab' }, 'altText'],
    ['updateImageAltAction', { altText: 'x'.repeat(201) }, 'altText'],
    ['createImageUploadAction', { contentType: 'image/gif' }, 'contentType'],
    ['createImageUploadAction', { size: '5242881' }, 'size'],
  ] as const)('AC-10/11/15/16 %s with %j → VALIDATION_FAILED on field %s, no service call', async (name, patch, field) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const res = await call(name, form({ ...c.fields, ...patch }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(Object.keys((res.error as { fieldErrors?: object }).fieldErrors ?? {})).toContain(field);
    expect(allServiceCalls()).toBe(0);
  });

  it.each([
    ['setProductActiveAction', { active: 'maybe' }],
    ['moveImageAction', { direction: 'left' }],
    ['moveImageAction', { expectedIds: ['not-a-uuid'] }],
    ['moveImageAction', { expectedIds: Array.from({ length: 9 }, (_, i) => `50000000-0000-4000-8000-00000000001${i}`) }],
    ['attachCategoryImageAction', { ext: 'jpeg' }],
    ['removeCategoryImageAction', { id: 'x' }],
  ] as const)('AC-34/38/40 %s with %j → VALIDATION_FAILED, no service call', async (name, patch) => {
    asSA();
    const c = CASES.find((x) => x.action === name) as Case;
    const res = await call(name, form({ ...c.fields, ...(patch as Fields) }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(allServiceCalls()).toBe(0);
  });

  it('AC-10 "1,799.50" reaches the service as the Zod-parsed value (commas stripped on the server, C14)', async () => {
    asSA();
    await call('createVariantAction', form({ productId: PROD, ...VARIANT_FIELDS, idempotencyKey: KEY }));
    const input = catalogueSvc.createVariant.mock.calls[0]?.[3] as { price: string; sku: string };
    expect(input.price).toBe('1799.50');
    expect(input.sku).toBe('BRS-KV-12');
  });

  it('AC-6 a specification pair with both fields blank is dropped; order kept', async () => {
    asSA();
    await call('createProductAction', form({ ...PRODUCT_FIELDS, specLabel: ['Material', '', 'Height'], specValue: ['Brass', '', '12 inch'], idempotencyKey: KEY }));
    const input = catalogueSvc.createProduct.mock.calls[0]?.[2] as { specifications: unknown };
    expect(input.specifications).toEqual([
      { label: 'Material', value: 'Brass' },
      { label: 'Height', value: '12 inch' },
    ]);
  });
});

// =========================================================================================== results and errors

describe('FR-3 / FR-11 results: never throws; replayed passes through; errors keep their code', () => {
  it('FR-4 a replayed create returns { ok: true, replayed: true }', async () => {
    asSA();
    catalogueSvc.createCategory.mockResolvedValueOnce({ category: { id: CAT }, replayed: true });
    const res = await call('createCategoryAction', form({ ...CATEGORY_FIELDS, idempotencyKey: KEY }));
    expect(res).toMatchObject({ ok: true, replayed: true });
  });

  it('AC-34 a CONFLICT from the service → { error: { code: CONFLICT, details: { current, updatedAt, updatedBy } } }', async () => {
    asSA();
    const details = { current: { name: 'Theirs' }, updatedAt: '2026-12-22T10:05:00.5+00:00', updatedBy: { email: 'e2e-store-admin-b@sannidhi.test' } };
    catalogueSvc.updateProduct.mockRejectedValueOnce(new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, details));
    const res = await call('updateProductAction', form({ id: PROD, ...PRODUCT_FIELDS, expectedUpdatedAt: T }));
    expect(res).toEqual({ error: { code: 'CONFLICT', message: messages.adminCatalogue.errors.conflict, details } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('FR-11 a Postgres error from the service goes through the §3 table (products_slug_key → SLUG_TAKEN on slug)', async () => {
    asSA();
    catalogueSvc.createProduct.mockRejectedValueOnce({
      code: '23505',
      message: 'duplicate key value violates unique constraint "products_slug_key"',
      details: 'Key (slug)=(brass-kuthu-vilakku) already exists.',
      hint: null,
    });
    const res = await call('createProductAction', form({ ...PRODUCT_FIELDS, idempotencyKey: KEY }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'SLUG_TAKEN', fieldErrors: { slug: [expect.any(String)] } }) });
    expect(JSON.stringify(res)).not.toContain('brass-kuthu-vilakku');
  });

  it.each(CASES.map((c) => [c.action, c] as const))('FR-3 %s never throws: an unexpected error → INTERNAL with a request id', async (_n, c) => {
    asSA();
    c.svc[c.fn]?.mockRejectedValueOnce(new Error('boom: secret detail'));
    const res = await call(c.action, form(c.fields));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'INTERNAL', message: messages.api.errors.internal }) });
    expect(JSON.stringify(res)).not.toContain('secret detail');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
