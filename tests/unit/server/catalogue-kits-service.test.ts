// 04a step 12 — public kit and pooja service (spec Part A §5.1 DTOs, §5.2 'catalogue-kits.ts', FR-1, FR-2, AC-19, AC-20,
// AC-21–AC-24; Part B §5, §7.2 selected tier, §7.5 tierless → 404; Part C rows AC-19 "U DTOs built field by field",
// AC-20 "rpc error or missing function → {false,false}", AC-24 "U getKitBySlug selected tier", FR-2; plan P4, step 12).
// Contract ('@/server/services/catalogue-kits', import 'server-only'; every loader takes the Db so tests pass a fake;
// reads only through rpc() of the six public read functions, never .from(), never a stock or admin function;
// DTOs are built field by field, so no stock number, threshold, staff id, row id or allocation share can reach a
// client even if a row carried one):
//   getOfferings(db): Promise<OfferingsDto> — one rpc('catalogue_offerings') with no arguments; the row
//     ([{ has_kits, has_poojas }], or the bare object) → { hasKits, hasPoojas } (true only for boolean true).
//     FAIL-SOFT (AC-20): an { error } result (including PGRST202 "function not found" before the migration), a
//     thrown or rejected rpc, null or [] → { hasKits: false, hasPoojas: false } and one console.error line that
//     holds no raw database text. Never throws.
//   getOfferingsForRequest(): Promise<OfferingsDto> — React cache() around getOfferings(createPublicClient()) from
//     '@/server/supabase/public'; the try/catch also covers createPublicClient() (missing env → {false, false}, P4).
//   listPoojaTypes(db): Promise<PoojaTypeDto[]> — one rpc('catalogue_pooja_types'), no arguments; rows in order.
//   listPoojas(db, q: ListPoojasQuery): Promise<{ items: PoojaCardDto[]; meta: ListMeta }> — one
//     rpc('catalogue_poojas', { p_type_slug (omitted or null when absent), p_limit: pageSize, p_offset: (page − 1) ×
//     pageSize }). meta = { page, pageSize, total (total_count of the rows; 0 when none), totalPages = ceil(total /
//     pageSize), facets: { categories: [], price: { minPaise: null, maxPaise: null } } } (T12-2). A page past the last
//     (no rows, page > 1) is re-read (02 C5): items stay [], meta.page = the requested page, total = the real total of
//     the same type filter; the extra call happens only then.
//   getPoojaBySlug(db, slug): Promise<PoojaDetailDto | null> — one rpc('catalogue_pooja', { p_slug }); null → null.
//     kits are KitCardDto with pooja = { slug, name } of this pooja (T12-3).
//   listKits(db, q: ListKitsQuery): Promise<{ items: KitCardDto[]; meta: ListMeta }> — one rpc('catalogue_kits',
//     { p_pooja_slug omitted or null, p_limit, p_offset }); same meta and past-last rule as listPoojas.
//   listKitRail(db, limit = 4): Promise<KitCardDto[]> — one rpc('catalogue_kits', { p_limit: limit, p_offset: 0 }) with
//     no pooja filter (AC-23: admin order, out of stock last — the SQL order is kept).
//   getKitBySlug(db, slug, tierSlug?): Promise<KitDetailDto | null> — one rpc('catalogue_kit', { p_slug }); null, or a
//     kit with no tiers (null or []), → null (Part B §7.5 tierless → 404). selectedTierSlug (Part B §7.2, AC-24): the
//     tier named by tierSlug when it is one of the returned (active) tiers; else the is_default tier unless it is
//     out_of_stock; else the first tier in display order that is not out_of_stock (low_stock counts as in stock, as
//     02 C7); else the is_default tier; when no tier is flagged default, the first not out_of_stock, else the first.
//   Mapping: snake_case → the §5.1 camelCase keys, exactly; type / pooja null when the row's slug is null; images:
//     image_path → { url: catalogueImageUrl(path, NEXT_PUBLIC_SUPABASE_URL), alt: '', width: 0, height: 0 } (UQ5: no
//     alt column; T12-1), null path → null. Tier and line order as returned. bigint counts as numbers.
//   Errors: an { error } from any loader except the offerings → thrown AppError via fromPostgrest (22023 →
//     VALIDATION_FAILED 400; others → INTERNAL 500 with no raw text).
// Contracts the spec leaves open, fixed here (tester, 2026-12-23):
//   T12-1 Kit, pooja and line images have unknown dimensions: width 0 and height 0 (the 02 fallback); alt ''.
//   T12-2 meta is the 02 ListMeta type, so facets are present and empty.
//   T12-3 Kit cards on a pooja page carry that pooja as their pooja link ({ slug, name }), like the kit list does.
//   T12-4 getOfferings itself is fail-soft (not only the request wrapper), so every caller gets AC-20's rule.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const publicClient = vi.hoisted(() => ({ impl: (() => ({})) as () => unknown, calls: 0 }));
vi.mock('@/server/supabase/public', () => ({
  createPublicClient: () => {
    publicClient.calls += 1;
    return publicClient.impl();
  },
}));

const svc = await import('@/server/services/catalogue-kits');
const { AppError } = await import('@/server/http/errors');

const SUPABASE_URL = 'http://127.0.0.1:54321';
const KIT_RPCS = ['catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_pooja', 'catalogue_kits', 'catalogue_kit'] as const;
type KitRpc = (typeof KIT_RPCS)[number];
type PgErr = { code: string; message: string; details: string | null; hint: string | null };
type Result = { data: unknown; error: PgErr | null };
type Call = { fn: string; args: Record<string, unknown> | undefined };

const pgError = (code: string, message: string): PgErr => ({ code, message, details: 'SECRET-detail', hint: null });

/** Scripted anon client: only the six public kit reads; from(), schema() and any other rpc fail loudly (FR-1). */
function createFakeKitsDb() {
  const calls: Call[] = [];
  const responses: Partial<Record<KitRpc, Result | ((a: Record<string, unknown> | undefined) => Result) | Error>> = {};
  const client = {
    rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args });
      if (!(KIT_RPCS as readonly string[]).includes(fn)) {
        return Promise.resolve({ data: null, error: pgError('42501', `fake: ${fn} is not a public kit read`) });
      }
      const r = responses[fn as KitRpc];
      if (r === undefined) throw new Error(`fake kits db: no response scripted for rpc('${fn}')`);
      if (r instanceof Error) return Promise.reject(r);
      return Promise.resolve(typeof r === 'function' ? r(args) : r);
    },
    from(table: string) {
      throw new Error(`fake kits db: .from('${table}') — public kit reads must use the read functions (FR-1)`);
    },
    schema(name: string) {
      throw new Error(`fake kits db: .schema('${name}') is not allowed`);
    },
  };
  return {
    client,
    calls,
    respond(fn: KitRpc, r: Result | ((a: Record<string, unknown> | undefined) => Result) | Error) {
      responses[fn] = r;
    },
  };
}

let db: ReturnType<typeof createFakeKitsDb>;
const asDb = () => db.client as never;
let savedUrl: string | undefined;

/** Drop absent args so "omitted" and "null" compare equal. */
function norm(a: Record<string, unknown> | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(a ?? {}).filter(([, v]) => v !== undefined && v !== null));
}
const fns = () => db.calls.map((c) => c.fn);

async function caught(p: Promise<unknown>): Promise<InstanceType<typeof AppError>> {
  try {
    await p;
  } catch (e) {
    return e as InstanceType<typeof AppError>;
  }
  throw new Error('expected a rejection');
}

const STOCK_LEAK = /"(on_hand|onHand|reserved|available\w*|low_stock_threshold|lowStockThreshold|threshold|updated_by|updatedBy|share_paise|sharePaise|mrp_total_paise|mrpTotalPaise|tier_id|tierId|variant_id|variantId|kit_id|kitId|id|total_count)"\s*:/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const STORAGE_ID = '0d2a3b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b';

const img = (path: string | null) =>
  path === null
    ? null
    : {
        url: path.startsWith('fixtures/')
          ? `/catalogue-placeholders/${path.slice('fixtures/'.length)}`
          : `${SUPABASE_URL}/storage/v1/object/public/product-images/${path}`,
        alt: '',
        width: 0,
        height: 0,
      };
const EMPTY_FACETS = { categories: [], price: { minPaise: null, maxPaise: null } };

// ----- rows as PostgREST returns them (snake_case; leak bait included: the service must drop it)

const poojaRow = (n: number, over: Record<string, unknown> = {}) => ({
  slug: `fx-pooja-${n}`,
  name: `Pooja ${n}`,
  name_ta: null,
  type_slug: 'homam',
  type_name: 'Homam',
  image_path: 'fixtures/lotus.svg',
  kit_count: 2,
  total_count: 30,
  ...over,
});

const kitRow = (n: number, over: Record<string, unknown> = {}) => ({
  slug: `fx-kit-${n}`,
  name: `Kit ${n}`,
  name_ta: null,
  pooja_slug: 'ganapathy-homam',
  pooja_name: 'Ganapathy Homam',
  image_path: `kits/${STORAGE_ID}/front.webp`,
  tier_count: 3,
  price_paise: 149900,
  price_varies: true,
  stock_status: 'in_stock',
  total_count: 26,
  ...over,
});

const lineJson = (over: Record<string, unknown> = {}) => ({
  product_name: 'Camphor tablets',
  product_name_ta: 'கற்பூரம்',
  product_slug: 'camphor-tablets',
  variant_label: '50 g',
  variant_label_ta: null,
  sku: 'SAM-CAMPHOR-50G',
  quantity: 2,
  price_paise: 5500,
  image_path: 'fixtures/camphor.svg',
  stock_status: 'in_stock',
  ...over,
});

const tierJson = (slug: string, over: Record<string, unknown> = {}) => ({
  slug,
  name: slug[0].toUpperCase() + slug.slice(1),
  name_ta: null,
  description: null,
  is_default: false,
  is_popular: false,
  price_paise: 149900,
  items_total_paise: 168500,
  saving_paise: 18600,
  stock_status: 'in_stock',
  included: [lineJson()],
  optional: [],
  ...over,
});

const kitJson = (tiers: unknown[] | null, over: Record<string, unknown> = {}) => ({
  slug: 'varalakshmi-kit',
  name: 'Varalakshmi Vratham Kit',
  name_ta: 'வரலட்சுமி கிட்',
  description: 'Everything for the vratham.',
  image_path: 'fixtures/kalasam.svg',
  pooja: { slug: 'varalakshmi-vratham', name: 'Varalakshmi Vratham', name_ta: 'வரலட்சுமி விரதம்' },
  tiers,
  ...over,
});

beforeEach(() => {
  db = createFakeKitsDb();
  publicClient.calls = 0;
  publicClient.impl = () => db.client;
  savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
});

afterEach(() => {
  if (savedUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;
  vi.restoreAllMocks();
});

// ============================================================================================ offerings

describe('AC-20 getOfferings (fail-soft)', () => {
  it.each([
    [[{ has_kits: true, has_poojas: true }], { hasKits: true, hasPoojas: true }],
    [[{ has_kits: true, has_poojas: false }], { hasKits: true, hasPoojas: false }],
    [[{ has_kits: false, has_poojas: true }], { hasKits: false, hasPoojas: true }],
    [[{ has_kits: false, has_poojas: false }], { hasKits: false, hasPoojas: false }],
    [{ has_kits: true, has_poojas: false }, { hasKits: true, hasPoojas: false }],
  ])('AC-20 %j → %j (one rpc, no arguments)', async (data, expected) => {
    db.respond('catalogue_offerings', { data, error: null });
    expect(await svc.getOfferings(asDb())).toEqual(expected);
    expect(fns()).toEqual(['catalogue_offerings']);
    expect(norm(db.calls[0].args)).toEqual({});
  });

  it.each([[null], [[]], [[{ has_kits: 'true', has_poojas: 1 }]]])('AC-20 %j → no kits, no poojas', async (data) => {
    db.respond('catalogue_offerings', { data, error: null });
    expect(await svc.getOfferings(asDb())).toEqual({ hasKits: false, hasPoojas: false });
  });

  it.each([
    ['missing function (dev before the migration)', pgError('PGRST202', 'Could not find the function public.catalogue_offerings without parameters SECRET-schema-cache')],
    ['missing relation', pgError('42P01', 'relation "public.kits" does not exist SECRET')],
    ['internal error', pgError('XX000', 'SECRET internal detail 10.0.0.5')],
  ])('AC-20 %s → {false, false}, logged once without raw text, never throws', async (_label, error) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_offerings', { data: null, error });
    expect(await svc.getOfferings(asDb())).toEqual({ hasKits: false, hasPoojas: false });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
  });

  it('AC-20 a rejected rpc (network failure) → {false, false}, logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_offerings', new Error('SECRET fetch failed'));
    expect(await svc.getOfferings(asDb())).toEqual({ hasKits: false, hasPoojas: false });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
  });

  it('AC-20 an rpc that throws synchronously → {false, false}', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const throwing = {
      rpc() {
        throw new Error('SECRET boom');
      },
    };
    expect(await svc.getOfferings(throwing as never)).toEqual({ hasKits: false, hasPoojas: false });
  });
});

describe('AC-20 / P4 getOfferingsForRequest', () => {
  it('P4 uses the public client and maps the row', async () => {
    db.respond('catalogue_offerings', { data: [{ has_kits: true, has_poojas: false }], error: null });
    expect(await svc.getOfferingsForRequest()).toEqual({ hasKits: true, hasPoojas: false });
    expect(publicClient.calls).toBeGreaterThanOrEqual(1);
    expect(fns()).toEqual(['catalogue_offerings']);
  });

  it('P4 creating the client throws (missing env var) → {false, false}, logged, never throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    publicClient.impl = () => {
      throw new Error('NEXT_PUBLIC_SUPABASE_URL must be set SECRET');
    };
    await expect(svc.getOfferingsForRequest()).resolves.toEqual({ hasKits: false, hasPoojas: false });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
  });

  it('P4 an rpc error → {false, false}', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_offerings', { data: null, error: pgError('PGRST202', 'Could not find the function') });
    await expect(svc.getOfferingsForRequest()).resolves.toEqual({ hasKits: false, hasPoojas: false });
  });
});

// ============================================================================================ poojas

describe('AC-21 listPoojaTypes', () => {
  it('AC-21 one rpc, no arguments; rows in order, mapped field by field', async () => {
    db.respond('catalogue_pooja_types', {
      data: [
        { slug: 'homam', name: 'Homam', name_ta: 'ஹோமம்', pooja_count: 3, id: 'SECRET-ID' },
        { slug: 'vratam', name: 'Vratam', name_ta: null, pooja_count: 1 },
      ],
      error: null,
    });
    const types = await svc.listPoojaTypes(asDb());
    expect(fns()).toEqual(['catalogue_pooja_types']);
    expect(norm(db.calls[0].args)).toEqual({});
    expect(types).toEqual([
      { slug: 'homam', name: 'Homam', nameTa: 'ஹோமம்', poojaCount: 3 },
      { slug: 'vratam', name: 'Vratam', nameTa: null, poojaCount: 1 },
    ]);
  });

  it('AC-21 null data → []', async () => {
    db.respond('catalogue_pooja_types', { data: null, error: null });
    expect(await svc.listPoojaTypes(asDb())).toEqual([]);
  });
});

describe('AC-21 listPoojas', () => {
  it('FR-2 one rpc with type, limit and offset = (page − 1) × pageSize', async () => {
    db.respond('catalogue_poojas', { data: [poojaRow(25)], error: null });
    await svc.listPoojas(asDb(), { type: 'homam', page: 2, pageSize: 24 });
    expect(fns()).toEqual(['catalogue_poojas']);
    expect(norm(db.calls[0].args)).toEqual({ p_type_slug: 'homam', p_limit: 24, p_offset: 24 });
  });

  it('AC-21 no type → no p_type_slug (omitted or null)', async () => {
    db.respond('catalogue_poojas', { data: [], error: null });
    await svc.listPoojas(asDb(), { page: 1, pageSize: 48 });
    expect(norm(db.calls[0].args)).toEqual({ p_limit: 48, p_offset: 0 });
  });

  it('AC-19 / AC-21 cards mapped field by field; inactive type → type null; leak keys dropped', async () => {
    db.respond('catalogue_poojas', {
      data: [
        { ...poojaRow(1, { name_ta: 'பூஜை' }), id: 'SECRET-ID', on_hand: 99, updated_by: 'SECRET-STAFF' },
        poojaRow(2, { type_slug: null, type_name: null, image_path: null, kit_count: 0 }),
        poojaRow(3, { image_path: `poojas/${STORAGE_ID}/round.webp` }),
      ],
      error: null,
    });
    const { items, meta } = await svc.listPoojas(asDb(), { page: 1, pageSize: 24 });
    expect(items).toEqual([
      { slug: 'fx-pooja-1', name: 'Pooja 1', nameTa: 'பூஜை', image: img('fixtures/lotus.svg'), type: { slug: 'homam', name: 'Homam' }, kitCount: 2 },
      { slug: 'fx-pooja-2', name: 'Pooja 2', nameTa: null, image: null, type: null, kitCount: 0 },
      { slug: 'fx-pooja-3', name: 'Pooja 3', nameTa: null, image: img(`poojas/${STORAGE_ID}/round.webp`), type: { slug: 'homam', name: 'Homam' }, kitCount: 2 },
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 24, total: 30, totalPages: 2, facets: EMPTY_FACETS });
    expect(JSON.stringify(items)).not.toMatch(STOCK_LEAK);
    expect(JSON.stringify(items)).not.toContain('SECRET');
  });

  it('AC-21 no poojas on page 1 → items [], total 0, totalPages 0, no second call', async () => {
    db.respond('catalogue_poojas', { data: [], error: null });
    expect(await svc.listPoojas(asDb(), { page: 1, pageSize: 24 })).toEqual({
      items: [],
      meta: { page: 1, pageSize: 24, total: 0, totalPages: 0, facets: EMPTY_FACETS },
    });
    expect(db.calls).toHaveLength(1);
  });

  it('02 C5 a page past the last: items [], the requested page, the real total of the same type filter', async () => {
    const all = Array.from({ length: 30 }, (_, i) => poojaRow(i + 1, { total_count: 30 }));
    db.respond('catalogue_poojas', (a) => {
      const off = Number(a?.p_offset ?? 0);
      const lim = Number(a?.p_limit ?? 24);
      return { data: a?.p_type_slug === 'homam' ? all.slice(off, off + lim) : [], error: null };
    });
    const out = await svc.listPoojas(asDb(), { type: 'homam', page: 5, pageSize: 24 });
    expect(out.items).toEqual([]);
    expect(out.meta).toEqual({ page: 5, pageSize: 24, total: 30, totalPages: 2, facets: EMPTY_FACETS });
    expect(db.calls.length).toBe(2);
    for (const c of db.calls) {
      expect(c.fn).toBe('catalogue_poojas');
      expect(c.args?.p_type_slug).toBe('homam');
    }
  });

  it('02 C5 a full last page needs no second call', async () => {
    db.respond('catalogue_poojas', { data: [poojaRow(25), poojaRow(26)], error: null });
    await svc.listPoojas(asDb(), { page: 2, pageSize: 24 });
    expect(db.calls).toHaveLength(1);
  });

  it('AC-21 22023 INVALID_PAGE → AppError VALIDATION_FAILED 400', async () => {
    db.respond('catalogue_poojas', { data: null, error: pgError('22023', 'INVALID_PAGE') });
    const e = await caught(svc.listPoojas(asDb(), { page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.status).toBe(400);
  });

  it('NFR-S6 another DB error → INTERNAL 500 with no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_poojas', { data: null, error: pgError('XX000', 'SECRET internal') });
    const e = await caught(svc.listPoojas(asDb(), { page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(e.status).toBe(500);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('SECRET');
  });
});

describe('AC-22 getPoojaBySlug', () => {
  const poojaJson = {
    slug: 'ganapathy-homam',
    name: 'Ganapathy Homam',
    name_ta: 'கணபதி ஹோமம்',
    description: 'For new beginnings.\n\nPerformed at dawn.',
    image_path: 'fixtures/lotus.svg',
    type: { slug: 'homam', name: 'Homam', name_ta: 'ஹோமம்' },
    kits: [
      { slug: 'fx-kit-1', name: 'Kit 1', name_ta: null, image_path: null, tier_count: 3, price_paise: 149900, price_varies: true, stock_status: 'low_stock', available_kits: 4 },
      { slug: 'fx-kit-2', name: 'Kit 2', name_ta: 'கிட்', image_path: 'fixtures/kalasam.svg', tier_count: 1, price_paise: 59900, price_varies: false, stock_status: 'out_of_stock' },
    ],
  };

  it('AC-22 one rpc { p_slug }; mapped field by field; kits as cards linked to this pooja (T12-3)', async () => {
    db.respond('catalogue_pooja', { data: poojaJson, error: null });
    const p = await svc.getPoojaBySlug(asDb(), 'ganapathy-homam');
    expect(fns()).toEqual(['catalogue_pooja']);
    expect(db.calls[0].args).toEqual({ p_slug: 'ganapathy-homam' });
    expect(p).toEqual({
      slug: 'ganapathy-homam',
      name: 'Ganapathy Homam',
      nameTa: 'கணபதி ஹோமம்',
      image: img('fixtures/lotus.svg'),
      type: { slug: 'homam', name: 'Homam' },
      description: 'For new beginnings.\n\nPerformed at dawn.',
      kits: [
        { slug: 'fx-kit-1', name: 'Kit 1', nameTa: null, image: null, pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' }, tierCount: 3, pricePaise: 149900, priceVaries: true, stockStatus: 'low_stock' },
        { slug: 'fx-kit-2', name: 'Kit 2', nameTa: 'கிட்', image: img('fixtures/kalasam.svg'), pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' }, tierCount: 1, pricePaise: 59900, priceVaries: false, stockStatus: 'out_of_stock' },
      ],
    });
    expect(JSON.stringify(p)).not.toMatch(STOCK_LEAK);
  });

  it('AC-22 inactive type → type null; no kits → [] ("Kits coming soon")', async () => {
    db.respond('catalogue_pooja', { data: { ...poojaJson, type: null, kits: [], image_path: null, description: null }, error: null });
    const p = await svc.getPoojaBySlug(asDb(), 'ganapathy-homam');
    expect(p).toMatchObject({ type: null, kits: [], image: null, description: null });
  });

  it('AC-22 kits null (defensive) → []', async () => {
    db.respond('catalogue_pooja', { data: { ...poojaJson, kits: null }, error: null });
    expect((await svc.getPoojaBySlug(asDb(), 'ganapathy-homam'))?.kits).toEqual([]);
  });

  it('AC-22 unknown or inactive → null (the caller 404s)', async () => {
    db.respond('catalogue_pooja', { data: null, error: null });
    expect(await svc.getPoojaBySlug(asDb(), 'nope')).toBeNull();
  });
});

// ============================================================================================ kits

describe('AC-23 listKits and listKitRail', () => {
  it('FR-2 listKits: one rpc { p_limit, p_offset }, no pooja filter', async () => {
    db.respond('catalogue_kits', { data: [kitRow(1)], error: null });
    await svc.listKits(asDb(), { page: 3, pageSize: 12 });
    expect(fns()).toEqual(['catalogue_kits']);
    expect(norm(db.calls[0].args)).toEqual({ p_limit: 12, p_offset: 24 });
  });

  it('AC-19 / AC-23 cards mapped field by field, SQL order kept; pooja null when not visible; leak keys dropped', async () => {
    db.respond('catalogue_kits', {
      data: [
        { ...kitRow(1), id: 'SECRET-ID', available_kits: 7, on_hand: 12, reserved: 1, low_stock_threshold: 5 },
        kitRow(2, { pooja_slug: null, pooja_name: null, image_path: null, tier_count: 1, price_varies: false, stock_status: 'low_stock', name_ta: 'கிட்' }),
        kitRow(3, { stock_status: 'out_of_stock', price_paise: 30000 }),
      ],
      error: null,
    });
    const { items, meta } = await svc.listKits(asDb(), { page: 1, pageSize: 24 });
    expect(items).toEqual([
      { slug: 'fx-kit-1', name: 'Kit 1', nameTa: null, image: img(`kits/${STORAGE_ID}/front.webp`), pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' }, tierCount: 3, pricePaise: 149900, priceVaries: true, stockStatus: 'in_stock' },
      { slug: 'fx-kit-2', name: 'Kit 2', nameTa: 'கிட்', image: null, pooja: null, tierCount: 1, pricePaise: 149900, priceVaries: false, stockStatus: 'low_stock' },
      { slug: 'fx-kit-3', name: 'Kit 3', nameTa: null, image: img(`kits/${STORAGE_ID}/front.webp`), pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' }, tierCount: 3, pricePaise: 30000, priceVaries: true, stockStatus: 'out_of_stock' },
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 24, total: 26, totalPages: 2, facets: EMPTY_FACETS });
    const json = JSON.stringify(items);
    expect(json).not.toMatch(STOCK_LEAK);
    expect(json).not.toContain('SECRET');
    for (const c of items) expect(Object.keys(c).sort()).toEqual(['image', 'name', 'nameTa', 'pooja', 'pricePaise', 'priceVaries', 'slug', 'stockStatus', 'tierCount']);
  });

  it('02 C5 listKits page past the last: items [], real total, one extra call only then', async () => {
    const all = Array.from({ length: 26 }, (_, i) => kitRow(i + 1));
    db.respond('catalogue_kits', (a) => {
      const off = Number(a?.p_offset ?? 0);
      const lim = Number(a?.p_limit ?? 24);
      return { data: all.slice(off, off + lim), error: null };
    });
    const out = await svc.listKits(asDb(), { page: 4, pageSize: 24 });
    expect(out.items).toEqual([]);
    expect(out.meta).toEqual({ page: 4, pageSize: 24, total: 26, totalPages: 2, facets: EMPTY_FACETS });
    expect(db.calls).toHaveLength(2);
    expect(db.calls.every((c) => c.fn === 'catalogue_kits' && norm(c.args).p_pooja_slug === undefined)).toBe(true);
  });

  it('AC-23 listKitRail: one rpc, limit 4 by default, offset 0, no pooja; cards in SQL order', async () => {
    db.respond('catalogue_kits', { data: [kitRow(1), kitRow(2), kitRow(3, { stock_status: 'out_of_stock' })], error: null });
    const rail = await svc.listKitRail(asDb());
    expect(fns()).toEqual(['catalogue_kits']);
    expect(norm(db.calls[0].args)).toEqual({ p_limit: 4, p_offset: 0 });
    expect(rail.map((k) => k.slug)).toEqual(['fx-kit-1', 'fx-kit-2', 'fx-kit-3']);
    expect(rail[2].stockStatus).toBe('out_of_stock');
    expect(JSON.stringify(rail)).not.toMatch(STOCK_LEAK);
  });

  it('AC-23 listKitRail(db, 2) → p_limit 2; no kits → []', async () => {
    db.respond('catalogue_kits', { data: null, error: null });
    expect(await svc.listKitRail(asDb(), 2)).toEqual([]);
    expect(norm(db.calls[0].args)).toEqual({ p_limit: 2, p_offset: 0 });
  });

  it('listKits DB error → AppError, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_kits', { data: null, error: pgError('XX000', 'SECRET') });
    const e = await caught(svc.listKits(asDb(), { page: 1, pageSize: 24 }));
    expect(e).toBeInstanceOf(AppError);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('SECRET');
  });
});

describe('AC-24 getKitBySlug mapping', () => {
  const full = () =>
    kitJson([
      tierJson('basic', {
        is_default: true,
        price_paise: 59900,
        items_total_paise: 59900,
        saving_paise: 0,
        stock_status: 'in_stock',
        included: [
          { ...lineJson(), available: 3, on_hand: 10, share_paise: 59900, variant_id: 'SECRET-VID' },
          lineJson({ product_name: 'Hidden thing', product_name_ta: null, product_slug: null, variant_label: 'Small', sku: null, quantity: 1, price_paise: null, image_path: null, stock_status: 'out_of_stock' }),
        ],
        optional: [lineJson({ product_name: 'Brass diya', product_slug: 'brass-diya', sku: 'LMP-DIYA-S', quantity: 1, price_paise: 8000, image_path: `products/${STORAGE_ID}/diya.webp`, stock_status: 'out_of_stock' })],
      }),
      tierJson('standard', { is_popular: true, name_ta: 'நிலையான', description: 'Most families choose this', stock_status: 'low_stock', id: 'SECRET-TIER-ID', available_kits: 2 }),
    ]);

  it('AC-24 one rpc { p_slug }; every field mapped, tiers and lines in order; no stock number, id or share', async () => {
    db.respond('catalogue_kit', { data: full(), error: null });
    const k = await svc.getKitBySlug(asDb(), 'varalakshmi-kit');
    expect(fns()).toEqual(['catalogue_kit']);
    expect(db.calls[0].args).toEqual({ p_slug: 'varalakshmi-kit' });
    expect(k).toEqual({
      slug: 'varalakshmi-kit',
      name: 'Varalakshmi Vratham Kit',
      nameTa: 'வரலட்சுமி கிட்',
      description: 'Everything for the vratham.',
      image: img('fixtures/kalasam.svg'),
      pooja: { slug: 'varalakshmi-vratham', name: 'Varalakshmi Vratham', nameTa: 'வரலட்சுமி விரதம்' },
      selectedTierSlug: 'basic',
      tiers: [
        {
          slug: 'basic',
          name: 'Basic',
          nameTa: null,
          description: null,
          isDefault: true,
          isPopular: false,
          pricePaise: 59900,
          itemsTotalPaise: 59900,
          savingPaise: 0,
          stockStatus: 'in_stock',
          included: [
            {
              productName: 'Camphor tablets',
              productNameTa: 'கற்பூரம்',
              productSlug: 'camphor-tablets',
              variantLabel: '50 g',
              variantLabelTa: null,
              sku: 'SAM-CAMPHOR-50G',
              quantity: 2,
              pricePaise: 5500,
              image: img('fixtures/camphor.svg'),
              stockStatus: 'in_stock',
            },
            {
              productName: 'Hidden thing',
              productNameTa: null,
              productSlug: null,
              variantLabel: 'Small',
              variantLabelTa: null,
              sku: null,
              quantity: 1,
              pricePaise: null,
              image: null,
              stockStatus: 'out_of_stock',
            },
          ],
          optional: [
            {
              productName: 'Brass diya',
              productNameTa: 'கற்பூரம்',
              productSlug: 'brass-diya',
              variantLabel: '50 g',
              variantLabelTa: null,
              sku: 'LMP-DIYA-S',
              quantity: 1,
              pricePaise: 8000,
              image: img(`products/${STORAGE_ID}/diya.webp`),
              stockStatus: 'out_of_stock',
            },
          ],
        },
        {
          slug: 'standard',
          name: 'Standard',
          nameTa: 'நிலையான',
          description: 'Most families choose this',
          isDefault: false,
          isPopular: true,
          pricePaise: 149900,
          itemsTotalPaise: 168500,
          savingPaise: 18600,
          stockStatus: 'low_stock',
          included: [
            {
              productName: 'Camphor tablets',
              productNameTa: 'கற்பூரம்',
              productSlug: 'camphor-tablets',
              variantLabel: '50 g',
              variantLabelTa: null,
              sku: 'SAM-CAMPHOR-50G',
              quantity: 2,
              pricePaise: 5500,
              image: img('fixtures/camphor.svg'),
              stockStatus: 'in_stock',
            },
          ],
          optional: [],
        },
      ],
    });
    const json = JSON.stringify(k);
    expect(json).not.toMatch(STOCK_LEAK);
    expect(json).not.toContain('SECRET');
    expect(json.replace(STORAGE_ID, '')).not.toMatch(UUID_RE);
  });

  it('AC-24 a kit whose pooja is not visible → pooja null (kit stays visible)', async () => {
    db.respond('catalogue_kit', { data: kitJson([tierJson('only', { is_default: true })], { pooja: null, image_path: null, description: null, name_ta: null }), error: null });
    const k = await svc.getKitBySlug(asDb(), 'varalakshmi-kit');
    expect(k).toMatchObject({ pooja: null, image: null, description: null, nameTa: null, selectedTierSlug: 'only' });
  });

  it('AC-24 unknown or inactive kit → null (404)', async () => {
    db.respond('catalogue_kit', { data: null, error: null });
    expect(await svc.getKitBySlug(asDb(), 'nope')).toBeNull();
  });

  it.each([[null], [[]]])('Part B §7.5 a kit with tiers %j → null (tierless → 404)', async (tiers) => {
    db.respond('catalogue_kit', { data: kitJson(tiers as unknown[] | null), error: null });
    expect(await svc.getKitBySlug(asDb(), 'varalakshmi-kit')).toBeNull();
  });

  it('AC-24 lines null (defensive) → []', async () => {
    db.respond('catalogue_kit', { data: kitJson([tierJson('only', { is_default: true, included: null, optional: null })]), error: null });
    const k = await svc.getKitBySlug(asDb(), 'varalakshmi-kit');
    expect(k?.tiers[0].included).toEqual([]);
    expect(k?.tiers[0].optional).toEqual([]);
  });

  it('getKitBySlug DB error → AppError, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.respond('catalogue_kit', { data: null, error: pgError('XX000', 'SECRET') });
    const e = await caught(svc.getKitBySlug(asDb(), 'varalakshmi-kit'));
    expect(e).toBeInstanceOf(AppError);
    expect(JSON.stringify({ m: e.message, d: e.details })).not.toContain('SECRET');
  });
});

describe('AC-24 / Part B §7.2 selected tier (over public statuses)', () => {
  type S = 'in_stock' | 'low_stock' | 'out_of_stock';
  const tiers = (spec: [string, S, boolean][]) => spec.map(([slug, stock_status, is_default]) => tierJson(slug, { stock_status, is_default }));
  async function selected(spec: [string, S, boolean][], tierSlug?: string): Promise<string | undefined> {
    db.respond('catalogue_kit', { data: kitJson(tiers(spec)), error: null });
    const k = await svc.getKitBySlug(asDb(), 'varalakshmi-kit', tierSlug);
    return k?.selectedTierSlug;
  }
  const A: [string, S, boolean][] = [
    ['basic', 'in_stock', false],
    ['standard', 'in_stock', true],
    ['complete', 'out_of_stock', false],
  ];

  it('no ?tier= → the default tier when it is not out of stock', async () => {
    expect(await selected(A)).toBe('standard');
  });

  it('a valid ?tier= names an active tier → that tier, even when out of stock', async () => {
    expect(await selected(A, 'complete')).toBe('complete');
    expect(await selected(A, 'basic')).toBe('basic');
  });

  it.each(['premium', 'Standard', '', 'hidden-tier'])('an unknown, invalid or hidden ?tier=%j is ignored → the default', async (t) => {
    expect(await selected(A, t)).toBe('standard');
  });

  it('the default is out of stock → the first tier in display order that is not out of stock (low stock counts)', async () => {
    expect(
      await selected([
        ['a', 'out_of_stock', true],
        ['b', 'out_of_stock', false],
        ['c', 'low_stock', false],
        ['d', 'in_stock', false],
      ]),
    ).toBe('c');
  });

  it('the default is low stock → the default (not skipped)', async () => {
    expect(
      await selected([
        ['a', 'in_stock', false],
        ['b', 'low_stock', true],
      ]),
    ).toBe('b');
  });

  it('every tier out of stock → the default', async () => {
    expect(
      await selected([
        ['a', 'out_of_stock', false],
        ['b', 'out_of_stock', true],
      ]),
    ).toBe('b');
  });

  it('no tier flagged default (defensive) → first not out of stock, else the first', async () => {
    expect(
      await selected([
        ['a', 'out_of_stock', false],
        ['b', 'in_stock', false],
      ]),
    ).toBe('b');
    expect(
      await selected([
        ['a', 'out_of_stock', false],
        ['b', 'out_of_stock', false],
      ]),
    ).toBe('a');
  });

  it('one tier → that tier; a ?tier= naming anything else is ignored', async () => {
    expect(await selected([['only', 'out_of_stock', true]], 'other')).toBe('only');
  });

  it('FR-2 still one rpc per kit page, whatever the selection', async () => {
    await selected(A, 'complete');
    expect(fns()).toEqual(['catalogue_kit']);
  });
});
