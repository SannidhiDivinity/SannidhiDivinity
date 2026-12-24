// 04a step 22 — public kit and pooja API end to end (spec Part A AC-25, AC-19, AC-21–AC-24, D5; Part C row AC-25
// "E e2e/api/kits.spec.ts hosted-safe"; plan step 22, P11: one GET per API route here, query validation and 405 are
// unit-only in tests/unit/api/kits-routes.test.ts).
// Read-only GETs on the fixture kits (supabase/seed.sql kit section; contract tests/fixtures/kits.ts, asserted by
// pgTAP 45): hosted-safe on dev/staging (once Raja has applied the 04a migration and kit seed), NOT @smoke (prod has
// no fixture kits; the anon shape check is in e2e/smoke/kits-gate.spec.ts). Desktop only (viewport-independent).
// Isolation (Part C AC-23): parallel @writes specs add their own active kits and poojas (sort_order ≥ 9000), so lists
// are checked by fixture slug and relative order, never by totals or exact arrays.
// Builder contract: the four routes of tests/unit/api/kits-routes.test.ts; bodies are the §5.1 DTOs exactly (keys
// below), with the 02 cache header (helpers/catalogue.ts expectPublicCache: exact locally, "public" behind Vercel).
import { expect, test, type APIResponse } from '@playwright/test';
import { KIT_A, KIT_B, KIT_C, POOJAS, VISIBLE_KITS, VISIBLE_POOJAS } from '../../tests/fixtures/kits';
import { expectPublicCache } from '../helpers/catalogue';

const KIT_CARD_KEYS = ['image', 'name', 'nameTa', 'pooja', 'pricePaise', 'priceVaries', 'slug', 'stockStatus', 'tierCount'];
const KIT_DETAIL_KEYS = ['description', 'image', 'name', 'nameTa', 'pooja', 'selectedTierSlug', 'slug', 'tiers'];
const TIER_KEYS = ['description', 'included', 'isDefault', 'isPopular', 'itemsTotalPaise', 'name', 'nameTa', 'optional', 'pricePaise', 'savingPaise', 'slug', 'stockStatus'];
const LINE_KEYS = ['image', 'pricePaise', 'productName', 'productNameTa', 'productSlug', 'quantity', 'sku', 'stockStatus', 'variantLabel', 'variantLabelTa'];
const POOJA_CARD_KEYS = ['image', 'kitCount', 'name', 'nameTa', 'slug', 'type'];
const POOJA_DETAIL_KEYS = ['description', 'image', 'kits', 'name', 'nameTa', 'slug', 'type'];
const META_KEYS = ['facets', 'page', 'pageSize', 'total', 'totalPages'];
/** AC-19: no stock number, threshold, staff id or kit availability in kit JSON (`quantity` is the recipe quantity). */
const KIT_STOCK_KEYS = /"(on_hand|onHand|reserved|available\w*|availableKits|available_kits|low_stock_threshold|lowStockThreshold|threshold|updated_by|updatedBy|share_paise|sharePaise)"\s*:/;
/** AC-19: the fixture rows' ids never reach public JSON (image URLs of admin-uploaded images may hold other uuids). */
const FIXTURE_IDS: string[] = [
  ...[KIT_A, KIT_B, KIT_C].flatMap((k) => [k.id, ...k.tiers.map((t) => t.id)]),
  ...Object.values(POOJAS).map((p) => p.id),
];

type Card = { slug: string; name: string; pooja: { slug: string; name: string } | null; tierCount: number; pricePaise: number; priceVaries: boolean; stockStatus: string } & Record<string, unknown>;
type Line = { productName: string; productSlug: string | null; sku: string | null; quantity: number; pricePaise: number | null; stockStatus: string } & Record<string, unknown>;
type Tier = {
  slug: string;
  name: string;
  isDefault: boolean;
  isPopular: boolean;
  pricePaise: number;
  itemsTotalPaise: number;
  savingPaise: number;
  stockStatus: string;
  included: Line[];
  optional: Line[];
} & Record<string, unknown>;
type Detail = { slug: string; name: string; pooja: { slug: string; name: string } | null; tiers: Tier[]; selectedTierSlug: string } & Record<string, unknown>;
type PoojaCard = { slug: string; name: string; type: { slug: string; name: string } | null; kitCount: number } & Record<string, unknown>;
type PoojaDetail = { slug: string; name: string; type: { slug: string; name: string } | null; kits: Card[] } & Record<string, unknown>;

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'API behaviour is viewport-independent; runs once, on desktop');
});

async function okJson<T>(res: APIResponse): Promise<T> {
  expect(res.status(), res.url()).toBe(200);
  expectPublicCache(res);
  const text = await res.text();
  expect(text, 'AC-19 no stock numbers or staff ids in kit JSON').not.toMatch(KIT_STOCK_KEYS);
  for (const id of FIXTURE_IDS) expect(text, `AC-19 no row id (${id}) in public kit JSON`).not.toContain(id);
  return JSON.parse(text) as T;
}

const indexOf = (slugs: string[], slug: string) => slugs.indexOf(slug);

test('AC-25 GET /api/v1/kits: fixture kit cards (AC-23 price, "From", best status, tier count), inactive kit absent', async ({ request }) => {
  const { data, meta } = await okJson<{ data: Card[]; meta: Record<string, unknown> }>(await request.get('/api/v1/kits?pageSize=48'));
  expect(Object.keys(meta).sort()).toEqual(META_KEYS);
  for (const card of data) expect(Object.keys(card).sort(), card.slug).toEqual(KIT_CARD_KEYS);
  const slugs = data.map((k) => k.slug);
  for (const s of VISIBLE_KITS) expect(slugs, s).toContain(s);
  expect(indexOf(slugs, KIT_A.slug)).toBeLessThan(indexOf(slugs, KIT_B.slug));
  expect(slugs).not.toContain(KIT_C.slug);
  const a = data.find((k) => k.slug === KIT_A.slug)!;
  // the fixture's `status` is the DTO's `stockStatus`: map it, never spread it (the DTO has no `status` key)
  const { status: aStatus, ...aCard } = KIT_A.card;
  expect(a).toMatchObject({ name: KIT_A.name, pooja: { slug: POOJAS.ganapathy.slug, name: POOJAS.ganapathy.name }, ...aCard, stockStatus: aStatus });
  const b = data.find((k) => k.slug === KIT_B.slug)!;
  expect(b).toMatchObject({ name: KIT_B.name, pooja: null, pricePaise: KIT_B.card.pricePaise, priceVaries: false, stockStatus: 'low_stock', tierCount: 1 });
});

test('AC-25 GET /api/v1/kits/{slug}: kit A tiers in order with server prices, savings, statuses and lines (AC-24)', async ({ request }) => {
  const { data } = await okJson<{ data: Detail }>(await request.get(`/api/v1/kits/${KIT_A.slug}`));
  expect(Object.keys(data).sort()).toEqual(KIT_DETAIL_KEYS);
  expect(data).toMatchObject({ slug: KIT_A.slug, name: KIT_A.name, pooja: { slug: POOJAS.ganapathy.slug, name: POOJAS.ganapathy.name } });
  // Part B §7.2: the default (Standard) is in stock, so it is selected.
  expect(data.selectedTierSlug).toBe('standard');
  expect(data.tiers.map((t) => t.slug)).toEqual(KIT_A.tiers.map((t) => t.slug));
  for (const [i, t] of data.tiers.entries()) {
    const f = KIT_A.tiers[i];
    expect(Object.keys(t).sort(), t.slug).toEqual(TIER_KEYS);
    expect(
      { name: t.name, isDefault: t.isDefault, isPopular: t.isPopular, pricePaise: t.pricePaise, itemsTotalPaise: t.itemsTotalPaise, savingPaise: t.savingPaise, stockStatus: t.stockStatus },
      t.slug,
    ).toEqual({
      name: f.name,
      isDefault: f.isDefault,
      isPopular: f.isPopular,
      pricePaise: f.expected.pricePaise,
      itemsTotalPaise: f.expected.itemsPaise,
      savingPaise: f.expected.savingPaise,
      stockStatus: f.expected.status,
    });
    expect(t.included.map((l) => [l.sku, l.quantity]), t.slug).toEqual(f.included.map((l) => [l.sku, l.qty]));
    expect(t.optional.map((l) => [l.sku, l.quantity]), t.slug).toEqual(f.optional.map((l) => [l.sku, l.qty]));
    for (const l of [...t.included, ...t.optional]) expect(Object.keys(l).sort(), `${t.slug} ${l.sku}`).toEqual(LINE_KEYS);
  }
  const standard = data.tiers[1];
  expect(standard.optional.find((l) => l.sku === 'UTN-PANCHA-SMALL')?.stockStatus).toBe('out_of_stock');
  const complete = data.tiers[2];
  expect(complete.included.find((l) => l.sku === 'UTN-PANCHA-LARGE')?.stockStatus).toBe('out_of_stock');
});

test('AC-25 GET /api/v1/poojas: visible poojas in order with type and kit count (AC-21); inactive pooja absent', async ({ request }) => {
  const { data, meta } = await okJson<{ data: PoojaCard[]; meta: Record<string, unknown> }>(await request.get('/api/v1/poojas?pageSize=48'));
  expect(Object.keys(meta).sort()).toEqual(META_KEYS);
  for (const p of data) expect(Object.keys(p).sort(), p.slug).toEqual(POOJA_CARD_KEYS);
  const slugs = data.map((p) => p.slug);
  const positions = VISIBLE_POOJAS.map((s) => indexOf(slugs, s));
  expect(positions.every((i) => i >= 0), JSON.stringify(slugs)).toBe(true);
  expect(positions).toEqual([...positions].sort((x, y) => x - y));
  expect(slugs).not.toContain(POOJAS.inactive.slug);
  const by = (s: string) => data.find((p) => p.slug === s)!;
  expect(by(POOJAS.ganapathy.slug)).toMatchObject({ name: POOJAS.ganapathy.name, type: { slug: 'homam', name: 'Homam' }, kitCount: 1 });
  expect(by(POOJAS.varalakshmi.slug)).toMatchObject({ type: { slug: 'vratam', name: 'Vratam' }, kitCount: 0 });
  // Its type (House pooja) is inactive: listed under All with no type (AC-21).
  expect(by(POOJAS.griha.slug)).toMatchObject({ type: null, kitCount: 0 });
});

test('AC-25 GET /api/v1/poojas/{slug}: Ganapathy Homam with its active type and its one active kit (AC-22)', async ({ request }) => {
  const { data } = await okJson<{ data: PoojaDetail }>(await request.get(`/api/v1/poojas/${POOJAS.ganapathy.slug}`));
  expect(Object.keys(data).sort()).toEqual(POOJA_DETAIL_KEYS);
  expect(data).toMatchObject({ slug: POOJAS.ganapathy.slug, name: POOJAS.ganapathy.name, type: { slug: 'homam', name: 'Homam' } });
  expect(data.kits.map((k) => k.slug)).toEqual([KIT_A.slug]);
  expect(Object.keys(data.kits[0]).sort()).toEqual(KIT_CARD_KEYS);
  expect(data.kits[0]).toMatchObject({ pooja: { slug: POOJAS.ganapathy.slug, name: POOJAS.ganapathy.name }, pricePaise: KIT_A.card.pricePaise });
});
