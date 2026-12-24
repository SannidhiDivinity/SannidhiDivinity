// 04a step 11 — public kit and pooja query validation (spec Part A §5.1 "Public", AC-21, AC-22, AC-24, AC-25; Part B §1
// "URL state"; Part C rows AC-21/AC-22 "U params (lenient pages, strict API)", AC-25; plan step 11).
// Contract ('@/lib/validation/kits', pure, zod v4; reuses Slug, PAGE_SIZE (24) and MAX_OFFSET (10 000) from
// '@/lib/validation/catalogue', exactly the 02 ListProductsQuery rules for page and pageSize):
//   Strict API schemas (/api/v1; unknown key → error; values coerced from query-string text; '' → absent for type/tier):
//     ListPoojasQuery = { type?: Slug, page: int ≥ 1 (default 1), pageSize: int 1–48 (default 24) }
//       + refine (page − 1) × pageSize ≤ 10 000 (path page)
//     ListKitsQuery   = { page, pageSize } with the same rules and refine
//     KitPageQuery    = { tier?: Slug and ≤ 40 characters }
//   Lenient page parsers (storefront; each key on its own, an invalid value is treated as absent, never an error page;
//   unknown keys ignored; the first value of a repeated key is used; pageSize is always 24):
//     parsePoojaListParams(params): ListPoojasQuery   // ?type=&page=
//     parseKitListParams(params): ListKitsQuery       // ?page=
//     parseKitPageParams(params): KitPageQuery        // ?tier=
//     (params: Record<string, string | string[] | undefined>, as Next.js searchParams.) A page that is not a whole
//     number ≥ 1, or whose offset passes 10 000, becomes 1 (02 parseShopParams rule).
//   Types exported: ListPoojasQuery, ListKitsQuery, KitPageQuery (z.infer output) and the DTO types of §5.1
//   (KitLineDto, KitTierDto, KitDetailDto, KitCardDto, PoojaCardDto, PoojaDetailDto, PoojaTypeDto, OfferingsDto),
//   pinned by the type-only block at the end (checked by `npm run typecheck`).
// Contracts the spec leaves open, fixed here (tester, 2026-12-23):
//   T11-3 The lenient parsers live in '@/lib/validation/kits' (the plan lists no new params file) and are named as above.
//   T11-4 '' for type / tier is "absent" on the API, as 02 does for category and q.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ImageDto, StockStatus } from '@/lib/validation/catalogue';
import {
  KitPageQuery,
  ListKitsQuery,
  ListPoojasQuery,
  parseKitListParams,
  parseKitPageParams,
  parsePoojaListParams,
  type KitCardDto,
  type KitDetailDto,
  type KitLineDto,
  type KitTierDto,
  type OfferingsDto,
  type PoojaCardDto,
  type PoojaDetailDto,
  type PoojaTypeDto,
} from '@/lib/validation/kits';

const qs = (query: string) => Object.fromEntries(new URLSearchParams(query));
const issuePaths = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (r.error?.issues ?? []).map((i) => String(i.path[0] ?? ''));

// ============================================================================================ strict API

describe('AC-25 / AC-21 ListPoojasQuery (strict, /api/v1/poojas)', () => {
  it('AC-21 empty → page 1, pageSize 24', () => {
    expect(ListPoojasQuery.safeParse({}).data).toEqual({ page: 1, pageSize: 24 });
  });

  it('AC-21 coerces type, page and pageSize from text', () => {
    expect(ListPoojasQuery.safeParse(qs('type=homam&page=2&pageSize=48')).data).toEqual({ type: 'homam', page: 2, pageSize: 48 });
  });

  it('T11-4 an empty type is absent', () => {
    expect(ListPoojasQuery.safeParse(qs('type=')).data).toEqual({ page: 1, pageSize: 24 });
  });

  it.each([
    ['pageSize=49', 'pageSize'],
    ['pageSize=0', 'pageSize'],
    ['page=0', 'page'],
    ['page=1.5', 'page'],
    ['page=abc', 'page'],
    ['type=Homam', 'type'],
    ['type=homam_1', 'type'],
    [`type=${'a'.repeat(81)}`, 'type'],
    ['page=418&pageSize=24', 'page'], // offset 10 008 > 10 000
  ])('AC-25 %s → 400 on %s', (query, path) => {
    const r = ListPoojasQuery.safeParse(qs(query));
    expect(r.success).toBe(false);
    expect(issuePaths(r)).toContain(path);
  });

  it('AC-25 the last allowed offset (page 417 × 24 → 9 984) passes', () => {
    expect(ListPoojasQuery.safeParse(qs('page=417')).success).toBe(true);
  });

  it('AC-25 unknown keys are refused (strict): q, sort, category', () => {
    for (const k of ['q=diya', 'sort=newest', 'category=lamps', 'pooja=x']) expect(ListPoojasQuery.safeParse(qs(k)).success, k).toBe(false);
  });
});

describe('AC-25 / AC-23 ListKitsQuery (strict, /api/v1/kits)', () => {
  it('AC-23 empty → page 1, pageSize 24; coerces', () => {
    expect(ListKitsQuery.safeParse({}).data).toEqual({ page: 1, pageSize: 24 });
    expect(ListKitsQuery.safeParse(qs('page=3&pageSize=12')).data).toEqual({ page: 3, pageSize: 12 });
  });

  it('AC-25 pageSize 49, page 0 and far pages are refused', () => {
    for (const q of ['pageSize=49', 'page=0', 'page=10002&pageSize=1']) expect(ListKitsQuery.safeParse(qs(q)).success, q).toBe(false);
    expect(issuePaths(ListKitsQuery.safeParse(qs('page=210&pageSize=48')))).toContain('page'); // offset 10 032
    expect(ListKitsQuery.safeParse(qs('page=209&pageSize=48')).success).toBe(true); // offset 9 984
  });

  it('AC-25 unknown keys are refused (strict): pooja and type are not kit-list filters on the API', () => {
    for (const k of ['pooja=homam', 'type=homam', 'q=kit', 'tier=basic']) expect(ListKitsQuery.safeParse(qs(k)).success, k).toBe(false);
  });
});

describe('AC-25 / AC-24 KitPageQuery (strict, /api/v1/kits/{slug})', () => {
  it('AC-24 tier optional; a valid tier slug ≤ 40', () => {
    expect(KitPageQuery.safeParse({}).data).toEqual({});
    expect(KitPageQuery.safeParse(qs('tier=standard')).data).toEqual({ tier: 'standard' });
    expect(KitPageQuery.safeParse(qs(`tier=${'a'.repeat(40)}`)).success).toBe(true);
    expect(KitPageQuery.safeParse(qs('tier=')).data).toEqual({});
  });

  it.each(['tier=Standard', 'tier=a_b', `tier=${'a'.repeat(41)}`, 'tier=-x'])('AC-25 %s → 400', (q) => {
    const r = KitPageQuery.safeParse(qs(q));
    expect(r.success).toBe(false);
    expect(issuePaths(r)).toContain('tier');
  });

  it('AC-25 unknown keys are refused (strict)', () => {
    expect(KitPageQuery.safeParse(qs('variant=X-1')).success).toBe(false);
  });
});

// ============================================================================================ lenient pages

describe('AC-21 / Part B §1 lenient page parsing (invalid values ignored, never an error)', () => {
  it('AC-21 /poojas: type kept when a valid slug; page from text', () => {
    expect(parsePoojaListParams({ type: 'homam', page: '2' })).toEqual({ type: 'homam', page: 2, pageSize: 24 });
    expect(parsePoojaListParams({})).toEqual({ page: 1, pageSize: 24 });
  });

  it.each([
    [{ type: 'Homam' }, { page: 1, pageSize: 24 }],
    [{ type: '' }, { page: 1, pageSize: 24 }],
    [{ type: 'x'.repeat(81) }, { page: 1, pageSize: 24 }],
    [{ page: '0' }, { page: 1, pageSize: 24 }],
    [{ page: '-2' }, { page: 1, pageSize: 24 }],
    [{ page: '2.5' }, { page: 1, pageSize: 24 }],
    [{ page: 'abc' }, { page: 1, pageSize: 24 }],
    [{ page: '418' }, { page: 1, pageSize: 24 }],
    [{ page: '417' }, { page: 417, pageSize: 24 }],
    [{ pageSize: '48' }, { page: 1, pageSize: 24 }],
    [{ q: 'diya', sort: 'newest', tier: 'x' }, { page: 1, pageSize: 24 }],
    [{ type: ['vratam', 'homam'], page: ['3', '4'] }, { type: 'vratam', page: 3, pageSize: 24 }],
  ])('AC-21 /poojas %j → %j', (params, expected) => {
    expect(() => parsePoojaListParams(params as never)).not.toThrow();
    expect(parsePoojaListParams(params as never)).toEqual(expected);
  });

  it.each([
    [{}, { page: 1, pageSize: 24 }],
    [{ page: '3' }, { page: 3, pageSize: 24 }],
    [{ page: 'x', pageSize: '48', pooja: 'homam' }, { page: 1, pageSize: 24 }],
    [{ page: '99999' }, { page: 1, pageSize: 24 }],
  ])('AC-23 /kits %j → %j', (params, expected) => {
    expect(parseKitListParams(params as never)).toEqual(expected);
  });

  it.each([
    [{}, {}],
    [{ tier: 'complete' }, { tier: 'complete' }],
    [{ tier: 'Complete' }, {}],
    [{ tier: 'a'.repeat(41) }, {}],
    [{ tier: '' }, {}],
    [{ tier: ['basic', 'complete'] }, { tier: 'basic' }],
    [{ tier: 'basic', variant: 'X' }, { tier: 'basic' }],
  ])('AC-24 /kits/[slug] %j → %j (a bad ?tier= is ignored with no error)', (params, expected) => {
    expect(parseKitPageParams(params as never)).toEqual(expected);
  });
});

// ============================================================================================ DTO types

describe('AC-19 / §5.1 DTO types (compile-time; npm run typecheck)', () => {
  it('the DTOs have exactly the §5.1 fields, statuses only, never a stock number', () => {
    expectTypeOf<KitLineDto>().toEqualTypeOf<{
      productName: string;
      productNameTa: string | null;
      productSlug: string | null;
      variantLabel: string;
      variantLabelTa: string | null;
      sku: string | null;
      quantity: number;
      pricePaise: number | null;
      image: ImageDto | null;
      stockStatus: StockStatus;
    }>();
    expectTypeOf<KitTierDto>().toEqualTypeOf<{
      slug: string;
      name: string;
      nameTa: string | null;
      description: string | null;
      isDefault: boolean;
      isPopular: boolean;
      pricePaise: number;
      itemsTotalPaise: number;
      savingPaise: number;
      stockStatus: StockStatus;
      included: KitLineDto[];
      optional: KitLineDto[];
    }>();
    expectTypeOf<KitDetailDto>().toEqualTypeOf<{
      slug: string;
      name: string;
      nameTa: string | null;
      description: string | null;
      image: ImageDto | null;
      pooja: { slug: string; name: string; nameTa: string | null } | null;
      tiers: KitTierDto[];
      selectedTierSlug: string;
    }>();
    expectTypeOf<KitCardDto>().toEqualTypeOf<{
      slug: string;
      name: string;
      nameTa: string | null;
      image: ImageDto | null;
      pooja: { slug: string; name: string } | null;
      tierCount: number;
      pricePaise: number;
      priceVaries: boolean;
      stockStatus: StockStatus;
    }>();
    expectTypeOf<PoojaCardDto>().toEqualTypeOf<{
      slug: string;
      name: string;
      nameTa: string | null;
      image: ImageDto | null;
      type: { slug: string; name: string } | null;
      kitCount: number;
    }>();
    expectTypeOf<PoojaDetailDto>().toEqualTypeOf<Omit<PoojaCardDto, 'kitCount'> & { description: string | null; kits: KitCardDto[] }>();
    expectTypeOf<PoojaTypeDto>().toEqualTypeOf<{ slug: string; name: string; nameTa: string | null; poojaCount: number }>();
    expectTypeOf<OfferingsDto>().toEqualTypeOf<{ hasKits: boolean; hasPoojas: boolean }>();
    expectTypeOf<ListPoojasQuery>().toEqualTypeOf<{ type?: string | undefined; page: number; pageSize: number }>();
    expectTypeOf<ListKitsQuery>().toEqualTypeOf<{ page: number; pageSize: number }>();
    expectTypeOf<KitPageQuery>().toEqualTypeOf<{ tier?: string | undefined }>();
  });
});
