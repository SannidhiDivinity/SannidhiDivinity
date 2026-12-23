// 04a step 22 — public kit and pooja API route handlers (spec Part A AC-25, §5.1 "Public", §5.3, NFR-S5, D5; Part C
// row AC-25 "U kits-routes.test.ts"; plan step 22, P11: query validation and 405 are proven here, e2e makes one GET
// per route). Handlers are imported directly; the service is mocked (its behaviour is pinned by
// tests/unit/server/catalogue-kits-service.test.ts) and createPublicClient returns a sentinel, so these tests pin the
// HTTP contract only. Same contract as the 02 catalogue routes (tests/unit/api/catalogue-routes.test.ts).
// Contracts (builder; four new files, GET only, each wrapped with publicGet from '@/server/http/public-get'):
//   '@/app/api/v1/kits/route'           export GET(req: Request)
//       ListKitsQuery (strict, '@/lib/validation/kits') from Object.fromEntries(searchParams) →
//       listKits(createPublicClient(), parsedQuery) → publicJson({ data: items, meta }).
//   '@/app/api/v1/kits/[slug]/route'    export GET(req: Request, ctx: { params: Promise<{ slug: string }> })
//       path slug: parsePublic(Slug, slug, 'slug') ('@/lib/validation/catalogue'); query: KitPageQuery (strict) →
//       getKitBySlug(createPublicClient(), slug, tier) (tier undefined when absent or empty) → publicJson({ data });
//       null → AppError('NOT_FOUND', 404, messages.api.errors.notFound).
//   '@/app/api/v1/poojas/route'         export GET(req: Request)
//       ListPoojasQuery (strict) → listPoojas(createPublicClient(), parsedQuery) → publicJson({ data: items, meta }).
//   '@/app/api/v1/poojas/[slug]/route'  export GET(req: Request, ctx: { params: Promise<{ slug: string }> })
//       path slug as above → getPoojaBySlug(createPublicClient(), slug) → publicJson({ data }); null → 404 NOT_FOUND.
//   Success: 200 JSON, Cache-Control exactly 'public, s-maxage=60, stale-while-revalidate=300' (02 headers, AC-25).
//   Errors: { error: { code, message, details? } } with Cache-Control no-store. Invalid query or slug → 400
//     VALIDATION_FAILED, details.fieldErrors keyed by the field (an unknown param by its own name), each a non-empty
//     string[]; the service is not called. Unexpected error → 500 INTERNAL with no raw text.
//   The anon, cookie-less public client only (never cookies() or the user-scoped client): every caller gets the same
//   cacheable answer. Only GET is exported, so Next answers other methods with 405.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const PUBLIC_CLIENT = vi.hoisted(() => ({ marker: 'public-client' }));
const service = vi.hoisted(() => ({
  getOfferings: vi.fn(),
  getOfferingsForRequest: vi.fn(),
  listPoojaTypes: vi.fn(),
  listPoojas: vi.fn(),
  getPoojaBySlug: vi.fn(),
  listKits: vi.fn(),
  listKitRail: vi.fn(),
  getKitBySlug: vi.fn(),
}));
const cookieClient = vi.hoisted(() => vi.fn());
const cookiesSpy = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/services/catalogue-kits', () => service);
vi.mock('@/server/supabase/public', () => ({ createPublicClient: vi.fn(() => PUBLIC_CLIENT) }));
vi.mock('@/server/supabase/server', () => ({
  createClient: cookieClient.mockImplementation(async () => {
    throw new Error('kit routes must use the public (anon, cookie-less) client');
  }),
}));
vi.mock('next/headers', () => ({ cookies: cookiesSpy, headers: vi.fn(async () => new Headers()) }));

const { AppError } = await import('@/server/http/errors');

// Loaded one after the other (plan P8: never Promise.all for cold imports). Before step 22 the files do not exist:
// the import fails and every test below is red for that reason.
type Handler = (req: Request, ctx?: { params: Promise<{ slug: string }> }) => Promise<Response>;
type RouteModule = Record<string, unknown> & { GET?: Handler };
async function load(path: string): Promise<RouteModule> {
  try {
    return (await import(/* @vite-ignore */ path)) as RouteModule;
  } catch (e) {
    return { __loadError: e };
  }
}
const kitsRoute = await load('@/app/api/v1/kits/route');
const kitRoute = await load('@/app/api/v1/kits/[slug]/route');
const poojasRoute = await load('@/app/api/v1/poojas/route');
const poojaRoute = await load('@/app/api/v1/poojas/[slug]/route');

function handler(mod: RouteModule, name: string): Handler {
  expect(mod.__loadError, `${name} must exist and load`).toBeUndefined();
  expect(typeof mod.GET, `${name} exports GET`).toBe('function');
  return mod.GET as Handler;
}

const SITE = 'http://127.0.0.1:3000';
const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
type ErrorBody = { error: { code: string; message: string; details?: { fieldErrors?: Record<string, unknown> } } };

const getKits = (qs = '') => handler(kitsRoute, 'kits/route')(new Request(`${SITE}/api/v1/kits${qs ? `?${qs}` : ''}`));
const getKit = (slug: string, qs = '') =>
  handler(kitRoute, 'kits/[slug]/route')(new Request(`${SITE}/api/v1/kits/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`), {
    params: Promise.resolve({ slug }),
  });
const getPoojas = (qs = '') => handler(poojasRoute, 'poojas/route')(new Request(`${SITE}/api/v1/poojas${qs ? `?${qs}` : ''}`));
const getPooja = (slug: string) =>
  handler(poojaRoute, 'poojas/[slug]/route')(new Request(`${SITE}/api/v1/poojas/${encodeURIComponent(slug)}`), {
    params: Promise.resolve({ slug }),
  });

const META = { page: 1, pageSize: 24, total: 1, totalPages: 1, facets: { categories: [], price: { minPaise: null, maxPaise: null } } };
const KIT_CARD = {
  slug: 'ganapathy-homam-kit',
  name: 'Ganapathy Homam Kit',
  nameTa: null,
  image: null,
  pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' },
  tierCount: 3,
  pricePaise: 24400,
  priceVaries: true,
  stockStatus: 'in_stock',
};
const KIT_DETAIL = {
  slug: 'ganapathy-homam-kit',
  name: 'Ganapathy Homam Kit',
  nameTa: null,
  description: null,
  image: null,
  pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam', nameTa: null },
  tiers: [],
  selectedTierSlug: 'standard',
};
const POOJA_CARD = { slug: 'ganapathy-homam', name: 'Ganapathy Homam', nameTa: null, image: null, type: { slug: 'homam', name: 'Homam' }, kitCount: 1 };
const POOJA_DETAIL = { slug: 'ganapathy-homam', name: 'Ganapathy Homam', nameTa: null, image: null, type: null, description: null, kits: [KIT_CARD] };

async function expectValidation(res: Response, field: string) {
  expect(res.status).toBe(400);
  expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
  const body = (await res.json()) as ErrorBody;
  expect(body.error.code).toBe('VALIDATION_FAILED');
  expect(body.error.message).toBe(messages.api.errors.validation);
  const fe = body.error.details?.fieldErrors ?? {};
  expect(Object.keys(fe), JSON.stringify(fe)).toContain(field);
  const msgs = fe[field] as unknown[];
  expect(Array.isArray(msgs) && msgs.length > 0 && msgs.every((m) => typeof m === 'string' && m.length > 0)).toBe(true);
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
  expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: messages.api.errors.notFound } });
}

async function expectInternal(res: Response, secret: string) {
  expect(res.status).toBe(500);
  expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
  const text = await res.text();
  expect((JSON.parse(text) as ErrorBody).error.code).toBe('INTERNAL');
  expect(text).not.toContain(secret);
}

beforeEach(() => {
  vi.clearAllMocks();
  service.listKits.mockResolvedValue({ items: [KIT_CARD], meta: META });
  service.getKitBySlug.mockResolvedValue(KIT_DETAIL);
  service.listPoojas.mockResolvedValue({ items: [POOJA_CARD], meta: META });
  service.getPoojaBySlug.mockResolvedValue(POOJA_DETAIL);
});

describe('GET /api/v1/kits (AC-25, AC-23)', () => {
  it('AC-25 200 { data, meta } from listKits(public client), CDN-cacheable 60 s; defaults page 1 / pageSize 24', async () => {
    const res = await getKits();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: [KIT_CARD], meta: META });
    expect(service.listKits).toHaveBeenCalledTimes(1);
    expect(service.listKits).toHaveBeenCalledWith(PUBLIC_CLIENT, { page: 1, pageSize: 24 });
  });

  it('AC-25 passes the parsed, coerced page and pageSize', async () => {
    await getKits('page=2&pageSize=12');
    expect(service.listKits).toHaveBeenCalledWith(PUBLIC_CLIENT, { page: 2, pageSize: 12 });
  });

  it.each([
    ['pageSize', 'pageSize=49'],
    ['pageSize', 'pageSize=0'],
    ['page', 'page=0'],
    ['page', 'page=abc'],
    ['page', 'page=418&pageSize=24'],
    ['foo', 'foo=1'],
    ['type', 'type=homam'],
    ['q', 'q=camphor'],
  ])('AC-25 400 VALIDATION_FAILED with fieldErrors.%s (%s); service not called (strict API)', async (field, qs) => {
    await expectValidation(await getKits(qs), field);
    expect(service.listKits).not.toHaveBeenCalled();
  });

  it('NFR-S6 unexpected error → 500 INTERNAL, no-store, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    service.listKits.mockRejectedValueOnce({ code: 'XX000', message: 'boom 10.0.0.5', details: null, hint: null });
    await expectInternal(await getKits(), '10.0.0.5');
  });
});

describe('GET /api/v1/kits/{slug} (AC-25, AC-24)', () => {
  it('AC-25 200 { data } from getKitBySlug(public client, slug), cache header; no tier → undefined', async () => {
    const res = await getKit('ganapathy-homam-kit');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: KIT_DETAIL });
    expect(service.getKitBySlug).toHaveBeenCalledTimes(1);
    const call = service.getKitBySlug.mock.calls[0];
    expect(call[0]).toBe(PUBLIC_CLIENT);
    expect(call[1]).toBe('ganapathy-homam-kit');
    expect(call[2]).toBeUndefined();
  });

  it('AC-24 ?tier=<slug> is passed to the service (it picks the selected tier)', async () => {
    await getKit('ganapathy-homam-kit', 'tier=complete');
    expect(service.getKitBySlug.mock.calls[0]).toEqual([PUBLIC_CLIENT, 'ganapathy-homam-kit', 'complete']);
  });

  it('AC-24 an empty ?tier= counts as absent', async () => {
    const res = await getKit('ganapathy-homam-kit', 'tier=');
    expect(res.status).toBe(200);
    expect(service.getKitBySlug.mock.calls[0][2]).toBeUndefined();
  });

  it('AC-25 unknown, inactive or tierless kit (service null) → 404 NOT_FOUND, no-store', async () => {
    service.getKitBySlug.mockResolvedValueOnce(null);
    await expectNotFound(await getKit('fx-inactive-kit'));
  });

  it.each(['Bad_Slug', 'UPPER', 'a--b', 'x'.repeat(81), 'விளக்கு'])('AC-25 bad slug %j → 400 fieldErrors.slug; service not called', async (slug) => {
    await expectValidation(await getKit(slug), 'slug');
    expect(service.getKitBySlug).not.toHaveBeenCalled();
  });

  it.each([
    ['tier', 'tier=Bad_Slug'],
    ['tier', `tier=${'t'.repeat(41)}`],
    ['foo', 'foo=1'],
    ['variant', 'variant=SAM-KUM-100G'],
  ])('AC-25 400 fieldErrors.%s (%s); service not called (strict API)', async (field, qs) => {
    await expectValidation(await getKit('ganapathy-homam-kit', qs), field);
    expect(service.getKitBySlug).not.toHaveBeenCalled();
  });

  it('NFR-S6 unexpected error → 500 INTERNAL, no raw text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    service.getKitBySlug.mockRejectedValueOnce(new Error('secret detail'));
    await expectInternal(await getKit('ganapathy-homam-kit'), 'secret detail');
  });
});

describe('GET /api/v1/poojas (AC-25, AC-21)', () => {
  it('AC-25 200 { data, meta } from listPoojas(public client), cache header; defaults page 1 / pageSize 24, no type', async () => {
    const res = await getPoojas();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: [POOJA_CARD], meta: META });
    expect(service.listPoojas).toHaveBeenCalledTimes(1);
    expect(service.listPoojas).toHaveBeenCalledWith(PUBLIC_CLIENT, { page: 1, pageSize: 24 });
  });

  it('AC-21 passes ?type= and the coerced page fields', async () => {
    await getPoojas('type=homam&page=2&pageSize=6');
    expect(service.listPoojas).toHaveBeenCalledWith(PUBLIC_CLIENT, { type: 'homam', page: 2, pageSize: 6 });
  });

  it.each([
    ['type', 'type=Bad_Slug'],
    ['pageSize', 'pageSize=49'],
    ['page', 'page=0'],
    ['page', 'page=418&pageSize=24'],
    ['foo', 'foo=1'],
  ])('AC-25 400 VALIDATION_FAILED with fieldErrors.%s (%s); service not called', async (field, qs) => {
    await expectValidation(await getPoojas(qs), field);
    expect(service.listPoojas).not.toHaveBeenCalled();
  });

  it('AC-21 a service VALIDATION_FAILED (22023 INVALID_PAGE) stays 400, no-store', async () => {
    service.listPoojas.mockRejectedValueOnce(new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation));
    const res = await getPoojas('page=2');
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
  });
});

describe('GET /api/v1/poojas/{slug} (AC-25, AC-22)', () => {
  it('AC-25 200 { data } from getPoojaBySlug(public client, slug), cache header', async () => {
    const res = await getPooja('ganapathy-homam');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(await res.json()).toEqual({ data: POOJA_DETAIL });
    expect(service.getPoojaBySlug.mock.calls[0].slice(0, 2)).toEqual([PUBLIC_CLIENT, 'ganapathy-homam']);
  });

  it('AC-22 unknown or inactive pooja (service null) → 404 NOT_FOUND, no-store', async () => {
    service.getPoojaBySlug.mockResolvedValueOnce(null);
    await expectNotFound(await getPooja('fx-inactive-pooja'));
  });

  it.each(['Bad_Slug', 'a--b', 'x'.repeat(81)])('AC-25 bad slug %j → 400 fieldErrors.slug; service not called', async (slug) => {
    await expectValidation(await getPooja(slug), 'slug');
    expect(service.getPoojaBySlug).not.toHaveBeenCalled();
  });
});

describe('AC-25 GET only; same data for every caller (FR-1, NFR-S5)', () => {
  it.each([
    ['kits', () => kitsRoute],
    ['kits/[slug]', () => kitRoute],
    ['poojas', () => poojasRoute],
    ['poojas/[slug]', () => poojaRoute],
  ])('AC-25 %s exports GET and no write method (Next answers 405)', (name, mod) => {
    handler(mod(), name);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(mod()[method], method).toBeUndefined();
  });

  it('AC-25 no route reads cookies or builds the cookie (user-scoped) client', async () => {
    await getKits();
    await getKit('ganapathy-homam-kit', 'tier=basic');
    await getPoojas('type=homam');
    await getPooja('ganapathy-homam');
    expect(cookieClient).not.toHaveBeenCalled();
    expect(cookiesSpy).not.toHaveBeenCalled();
  });

  it('AC-19 the routes pass the service DTOs through unchanged (no extra keys added)', async () => {
    const body = (await (await getKits()).json()) as { data: Record<string, unknown>[] };
    expect(Object.keys(body.data[0]).sort()).toEqual(Object.keys(KIT_CARD).sort());
  });
});
