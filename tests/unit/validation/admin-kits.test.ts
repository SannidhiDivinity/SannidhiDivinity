// 04a step 11 — admin kit input schemas (spec Part A §5.1, AC-1–AC-4, AC-6, AC-9, AC-13, AC-15, FR-6; Part C rows
// AC-4 "U validation TierInput", AC-6 "U PercentOneDecimal / WholeRupees + Number(x)*100 negative control", AC-13
// "U KitDiscountLimitInput"; plan step 11, P8).
// Contract ('@/lib/validation/admin-kits', pure, zod v4; reuses Slug (catalogue), Rupees, ExpectedUpdatedAt, ImageExt,
// SortOrder, ListQ, ListPage, ImageContentType, ImageSize (admin-catalogue), IdempotencyKey (staff-roles)):
//   KIT_LINES_MAX = 40 · KIT_QTY_MAX = 999
//   WholeRupees(min, max): Rupees ("1,499" → "1499"), digits only (so "49.50" and "1499.00" are refused), → paise by
//     string arithmetic (rupeesToPaise), then int min×100 … max×100.
//   PercentOneDecimal: trimmed /^\d{1,2}(\.\d)?$/ → basis points by STRING arithmetic ("12.5" → 1250; never
//     Number(x) * 100), then int 10 … 9000 (0.1 % … 90 %).
//   PoojaTypeInput (strict) { name 1–40 trimmed, nameTa 1–40 trimmed | null, slug Slug, sortOrder SortOrder }
//   PoojaInput (strict) { poojaTypeId uuid | null, name 1–120, nameTa 1–120 | null, slug, description ≤ 2,000 | null,
//     sortOrder }
//   KitInput (strict) { poojaId uuid | null, name 1–120, nameTa 1–120 | null, slug, description ≤ 2,000 | null,
//     sortOrder, defaultTierId uuid | null }
//   KitLine (strict) { variantId uuid, role 'included' | 'optional', quantity coerced int 1–999 (the action passes NaN
//     for a blank field, 03b C22, never 0), seenPricePaise int > 0, seenMrpPaise int > 0 }
//   KitPricing = discriminated 'mode': { mode 'fixed', price WholeRupees(1, 10,00,000) } |
//     { mode 'calculated', discount: discriminated 'type': { type 'none' } | { type 'percent', value PercentOneDecimal }
//       | { type 'amount', value WholeRupees(1, 1,00,000) } }
//   TierInput (strict) { kitId uuid, tierId?, name 1–40, nameTa 1–40 | null, slug Slug and ≤ 40, description trimmed
//     ≤ 80 ('' → null) | null, sortOrder, isPopular boolean (no coercion), pricing KitPricing, lines KitLine[] ≤ 40,
//     expectedUpdatedAt ExpectedUpdatedAt | null, idempotencyKey } + refine: (variantId, role) unique, path ['lines'].
//   toDbPricing(p) → { p_pricing_mode, p_fixed_price_paise (null unless fixed), p_discount_type ('none' when fixed),
//     p_discount_value (0 for none) } · toDbLines(lines) → [{ variant_id, role, quantity, price_paise, mrp_paise }]
//     in input order (price_paise / mrp_paise = the seen values), exactly those keys.
//   TierActiveInput (strict) { tierId uuid, active boolean, expectedUpdatedAt }
//   KitDiscountLimitInput (strict) { limit PercentOneDecimal, expectedUpdatedAt }
//   KitListQuery (plain z.object, NOT strict and no refine, so 03a parseLenient can use .shape) { q? ListQ,
//     status? 'active' | 'inactive', pooja? uuid | 'none', page? ListPage }
//   PriceCheckQuery (plain z.object) { show? 'above_mrp_total' | 'above_items_total' | 'discount_over_limit', page? }
//   KitImageUploadRequest (strict) { entity 'kits' | 'poojas', id uuid, contentType, size, idempotencyKey }
//   AttachKitImageInput (strict) { entity 'kits' | 'poojas', id uuid, imageId uuid, ext, expectedUpdatedAt }
//   '@/lib/validation/admin-catalogue' now EXPORTS SortOrder, ListQ, ListPage, ImageContentType, ImageSize with their
//   03a behaviour unchanged (no behaviour change).
// Contracts the spec leaves open, fixed here (tester, 2026-12-23):
//   T11-1 TierInput accepts an optional `tierId` (uuid, or null / absent for a new tier). Spec §5.2 saveTier uses
//         `input.tierId ?? idFromKey(userId, key)` while the §5.1 snippet is .strict() without it; a strict schema
//         without the key would make every edit of an existing tier fail.
//   T11-2 Blank Tamil names are refused by the schema ('' fails min 1); the action maps a blank field to null first,
//         as in 03a. A blank tier description is the exception (§5.1 maps '' → null in the schema).
import { describe, expect, it } from 'vitest';
import * as adminCatalogue from '@/lib/validation/admin-catalogue';
import {
  AttachKitImageInput,
  KIT_LINES_MAX,
  KIT_QTY_MAX,
  KitDiscountLimitInput,
  KitImageUploadRequest,
  KitInput,
  KitLine,
  KitListQuery,
  KitPricing,
  PoojaInput,
  PoojaTypeInput,
  PriceCheckQuery,
  TierActiveInput,
  TierInput,
  toDbLines,
  toDbPricing,
} from '@/lib/validation/admin-kits';

const U1 = 'a4110000-0000-4000-8000-000000000001';
const U2 = 'a4110000-0000-4000-8000-000000000002';
const U3 = 'a4110000-0000-4000-8000-000000000003';
const KEY = '5f0c7c2e-3b7a-4c1e-9d55-2f1a0b6c9e01';
const TS = '2026-12-23T10:00:00.123456+00:00';

type Schema = { safeParse(v: unknown): { success: boolean; data?: unknown; error?: { issues: { path: PropertyKey[] }[] } } };

const ok = (s: Schema, v: unknown) => {
  const r = s.safeParse(v);
  expect(r.success, JSON.stringify(v)).toBe(true);
  return r.data as never;
};
const paths = (s: Schema, v: unknown): string[] => {
  const r = s.safeParse(v);
  expect(r.success, JSON.stringify(v)).toBe(false);
  return (r.error?.issues ?? []).map((i) => i.path.map(String).join('.'));
};

const line = (over: Record<string, unknown> = {}) => ({
  variantId: U1,
  role: 'included',
  quantity: 1,
  seenPricePaise: 5500,
  seenMrpPaise: 6000,
  ...over,
});
const tier = (over: Record<string, unknown> = {}) => ({
  kitId: U1,
  name: 'Basic',
  nameTa: null,
  slug: 'basic',
  description: null,
  sortOrder: 10,
  isPopular: false,
  pricing: { mode: 'calculated', discount: { type: 'none' } },
  lines: [line()],
  expectedUpdatedAt: null,
  idempotencyKey: KEY,
  ...over,
});
const uuid = (n: number) => `a4110000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ============================================================================================ 03a exports

describe('03a admin-catalogue exports reused by 04a (no behaviour change)', () => {
  const m = adminCatalogue as unknown as Record<string, Schema | undefined>;

  it('exports SortOrder, ListQ, ListPage, ImageContentType and ImageSize', () => {
    for (const name of ['SortOrder', 'ListQ', 'ListPage', 'ImageContentType', 'ImageSize']) {
      expect(typeof m[name]?.safeParse, name).toBe('function');
    }
  });

  it('SortOrder: coerced whole number −100,000 … 100,000', () => {
    const s = m.SortOrder as Schema;
    expect(s.safeParse('5').data).toBe(5);
    expect(s.safeParse(-100000).success).toBe(true);
    expect(s.safeParse(100000).success).toBe(true);
    for (const bad of [100001, -100001, 1.5, 'x']) expect(s.safeParse(bad).success, String(bad)).toBe(false);
  });

  it('ListQ: trimmed 2–100 characters; ListPage: coerced 1–401', () => {
    const q = m.ListQ as Schema;
    const p = m.ListPage as Schema;
    expect(q.safeParse('  ab ').data).toBe('ab');
    expect(q.safeParse('a').success).toBe(false);
    expect(q.safeParse('a'.repeat(101)).success).toBe(false);
    expect(p.safeParse('401').data).toBe(401);
    for (const bad of ['0', '402', '1.5']) expect(p.safeParse(bad).success, bad).toBe(false);
  });

  it('ImageContentType: the four image types; ImageSize: 1 … 5 MB', () => {
    const t = m.ImageContentType as Schema;
    const z = m.ImageSize as Schema;
    for (const ct of ['image/jpeg', 'image/png', 'image/webp', 'image/avif']) expect(t.safeParse(ct).success, ct).toBe(true);
    expect(t.safeParse('image/svg+xml').success).toBe(false);
    expect(z.safeParse(5_242_880).success).toBe(true);
    expect(z.safeParse(5_242_881).success).toBe(false);
    expect(z.safeParse(0).success).toBe(false);
  });
});

// ============================================================================================ limits

describe('S6 recipe limits', () => {
  it('KIT_LINES_MAX = 40 and KIT_QTY_MAX = 999', () => {
    expect(KIT_LINES_MAX).toBe(40);
    expect(KIT_QTY_MAX).toBe(999);
  });
});

// ============================================================================================ types, poojas, kits

describe('AC-1 PoojaTypeInput', () => {
  const base = { name: 'Homam', nameTa: 'ஹோமம்', slug: 'homam', sortOrder: 10 };

  it('AC-1 a valid type; names trimmed; sort order coerced', () => {
    expect(ok(PoojaTypeInput, { ...base, name: '  Homam ', sortOrder: '10' })).toEqual({ ...base, name: 'Homam', sortOrder: 10 });
    expect(ok(PoojaTypeInput, { ...base, nameTa: null })).toMatchObject({ nameTa: null });
  });

  it('AC-1 name 1–40 characters; Tamil name 1–40 or null (T11-2: blank is mapped to null by the action)', () => {
    expect(ok(PoojaTypeInput, { ...base, name: 'a'.repeat(40) })).toMatchObject({ name: 'a'.repeat(40) });
    expect(paths(PoojaTypeInput, { ...base, name: 'a'.repeat(41) })).toContain('name');
    expect(paths(PoojaTypeInput, { ...base, name: '   ' })).toContain('name');
    expect(paths(PoojaTypeInput, { ...base, nameTa: 'அ'.repeat(41) })).toContain('nameTa');
    expect(paths(PoojaTypeInput, { ...base, nameTa: '' })).toContain('nameTa');
  });

  it('AC-1 slug rules (02 Slug) and strict keys', () => {
    expect(paths(PoojaTypeInput, { ...base, slug: 'Homam' })).toContain('slug');
    expect(paths(PoojaTypeInput, { ...base, slug: 'a'.repeat(81) })).toContain('slug');
    expect(PoojaTypeInput.safeParse({ ...base, isActive: true }).success).toBe(false);
  });
});

describe('AC-2 PoojaInput', () => {
  const base = { poojaTypeId: U1, name: 'Ganapathy Homam', nameTa: null, slug: 'ganapathy-homam', description: 'For new beginnings.', sortOrder: 0 };

  it('AC-2 a valid pooja; type optional (null)', () => {
    expect(ok(PoojaInput, base)).toEqual(base);
    expect(ok(PoojaInput, { ...base, poojaTypeId: null, description: null })).toMatchObject({ poojaTypeId: null, description: null });
  });

  it('AC-2 name ≤ 120, description ≤ 2,000, type id a uuid', () => {
    expect(PoojaInput.safeParse({ ...base, name: 'a'.repeat(120) }).success).toBe(true);
    expect(paths(PoojaInput, { ...base, name: 'a'.repeat(121) })).toContain('name');
    expect(PoojaInput.safeParse({ ...base, description: 'd'.repeat(2000) }).success).toBe(true);
    expect(paths(PoojaInput, { ...base, description: 'd'.repeat(2001) })).toContain('description');
    expect(paths(PoojaInput, { ...base, poojaTypeId: 'not-a-uuid' })).toContain('poojaTypeId');
    expect(PoojaInput.safeParse({ ...base, imagePath: 'x' }).success).toBe(false);
  });
});

describe('AC-3 KitInput', () => {
  const base = { poojaId: null, name: 'Varalakshmi Vratham Kit', nameTa: 'வரலட்சுமி', slug: 'varalakshmi-kit', description: null, sortOrder: 5, defaultTierId: null };

  it('AC-3 a valid kit; pooja and default tier optional', () => {
    expect(ok(KitInput, base)).toEqual(base);
    expect(ok(KitInput, { ...base, poojaId: U1, defaultTierId: U2 })).toMatchObject({ poojaId: U1, defaultTierId: U2 });
  });

  it('AC-3 lengths, uuids and strict keys', () => {
    expect(paths(KitInput, { ...base, name: 'a'.repeat(121) })).toContain('name');
    expect(paths(KitInput, { ...base, nameTa: 'அ'.repeat(121) })).toContain('nameTa');
    expect(paths(KitInput, { ...base, description: 'd'.repeat(2001) })).toContain('description');
    expect(paths(KitInput, { ...base, defaultTierId: 'basic' })).toContain('defaultTierId');
    expect(paths(KitInput, { ...base, poojaId: 'x' })).toContain('poojaId');
    expect(KitInput.safeParse({ ...base, popularTierId: U1 }).success).toBe(false);
    expect(KitInput.safeParse({ ...base, isActive: true }).success).toBe(false);
  });
});

// ============================================================================================ money parsers

describe('AC-6 / FR-6 PercentOneDecimal (via the calculated percent discount)', () => {
  const pct = (value: unknown) => KitPricing.safeParse({ mode: 'calculated', discount: { type: 'percent', value } });
  const bp = (value: string) => {
    const r = pct(value);
    expect(r.success, value).toBe(true);
    return (r.data as { discount: { value: number } }).discount.value;
  };

  it.each([
    ['12.5', 1250],
    ['0.1', 10],
    ['90', 9000],
    ['90.0', 9000],
    ['10', 1000],
    ['15', 1500],
    [' 12.5 ', 1250],
  ])('AC-6 "%s" → %i basis points', (value, expected) => {
    expect(bp(value)).toBe(expected);
    expect(Number.isSafeInteger(bp(value))).toBe(true);
  });

  it.each(['90.1', '0', '0.0', '1.25', '1e1', '100', '-5', '', 'abc', '12,5', '.5', '5.'])('AC-6 "%s" is refused', (value) => {
    expect(pct(value).success).toBe(false);
  });

  it('AC-6 a number (not text) is refused: the form sends text', () => {
    expect(pct(12.5).success).toBe(false);
  });

  it('FR-6 every one-decimal value 0.1 … 90.0 parses exactly (string arithmetic, no float)', () => {
    for (let tenths = 1; tenths <= 900; tenths += 1) {
      const text = `${Math.floor(tenths / 10)}.${tenths % 10}`;
      expect(bp(text), text).toBe(tenths * 10);
    }
    for (let whole = 1; whole <= 90; whole += 1) expect(bp(String(whole))).toBe(whole * 100);
  });

  it('FR-6 negative control: a Number(x) * 100 reference fails the loop above ("1.1", "2.3", "4.1")', () => {
    // Part C names "0.7" too, but 0.7 * 100 is exactly 70 in IEEE doubles; these three are not.
    const naiveBp = (s: string) => Number(s) * 100; // the float implementation this contract forbids
    expect(naiveBp('1.1')).not.toBe(110);
    expect(naiveBp('2.3')).not.toBe(230);
    expect(naiveBp('4.1')).not.toBe(410);
    expect(bp('1.1')).toBe(110);
    expect(bp('2.3')).toBe(230);
    expect(bp('4.1')).toBe(410);
    expect(bp('0.7')).toBe(70);
  });
});

describe('AC-6 / FR-6 WholeRupees (fixed price ₹1–₹10,00,000; amount discount ₹1–₹1,00,000)', () => {
  const fixed = (price: unknown) => KitPricing.safeParse({ mode: 'fixed', price });
  const amount = (value: unknown) => KitPricing.safeParse({ mode: 'calculated', discount: { type: 'amount', value } });

  it.each([
    ['1,499', 149900],
    ['1499', 149900],
    ['1', 100],
    ['10,00,000', 100_000_000],
    ['1000000', 100_000_000],
    [' 359 ', 35900],
  ])('AC-6 fixed "%s" → %i paise', (price, paise) => {
    const r = fixed(price);
    expect(r.success, price).toBe(true);
    expect(r.data).toEqual({ mode: 'fixed', price: paise });
  });

  it.each(['49.50', '1499.00', '0', '1000001', '10,00,001', '-1', '', 'abc', '1.5', '12345678'])('AC-6 fixed "%s" is refused', (price) => {
    expect(fixed(price).success).toBe(false);
  });

  it.each([
    ['100', 10000],
    ['1', 100],
    ['1,00,000', 10_000_000],
  ])('AC-6 amount discount "%s" → %i paise', (value, paise) => {
    const r = amount(value);
    expect(r.success, value).toBe(true);
    expect(r.data).toEqual({ mode: 'calculated', discount: { type: 'amount', value: paise } });
  });

  it.each(['0', '100001', '1,00,001', '50.50', ''])('AC-6 amount discount "%s" is refused', (value) => {
    expect(amount(value).success).toBe(false);
  });

  it('FR-6 every whole rupee 1 … 2,000 and the bounds parse exactly', () => {
    for (let r = 1; r <= 2000; r += 1) {
      const p = fixed(String(r));
      expect(p.success, String(r)).toBe(true);
      expect((p.data as { price: number }).price).toBe(r * 100);
    }
  });
});

describe('AC-6 KitPricing shape', () => {
  it('AC-6 calculated with no discount', () => {
    expect(ok(KitPricing, { mode: 'calculated', discount: { type: 'none' } })).toEqual({ mode: 'calculated', discount: { type: 'none' } });
  });

  it.each([
    [{ mode: 'fixed' }],
    [{ mode: 'calculated' }],
    [{ mode: 'calculated', discount: { type: 'percent' } }],
    [{ mode: 'calculated', discount: { type: 'free' } }],
    [{ mode: 'margin', price: '100' }],
    [{}],
  ])('AC-6 %j is refused', (v) => {
    expect(KitPricing.safeParse(v).success).toBe(false);
  });
});

// ============================================================================================ lines

describe('AC-4 KitLine', () => {
  it('AC-4 a valid line; quantity coerced from text', () => {
    expect(ok(KitLine, line({ quantity: '2' }))).toEqual(line({ quantity: 2 }));
    expect(ok(KitLine, line({ role: 'optional', quantity: 999 }))).toMatchObject({ role: 'optional', quantity: 999 });
  });

  it.each([[0], [1000], [1.5], [-1], [Number.NaN], ['abc']])('AC-4 quantity %j is refused (blank → NaN, never 0)', (quantity) => {
    expect(paths(KitLine, line({ quantity }))).toContain('quantity');
  });

  it('AC-4 role, variant id and seen prices are checked; keys are strict', () => {
    expect(paths(KitLine, line({ role: 'extra' }))).toContain('role');
    expect(paths(KitLine, line({ variantId: 'SKU-1' }))).toContain('variantId');
    expect(paths(KitLine, line({ seenPricePaise: 0 }))).toContain('seenPricePaise');
    expect(paths(KitLine, line({ seenMrpPaise: 55.5 }))).toContain('seenMrpPaise');
    expect(paths(KitLine, line({ seenPricePaise: '5500' }))).toContain('seenPricePaise');
    expect(KitLine.safeParse(line({ sortOrder: 10 })).success).toBe(false);
  });
});

// ============================================================================================ tier

describe('AC-4 / AC-6 / AC-9 TierInput', () => {
  it('AC-4 a valid new tier parses; pricing and lines are converted', () => {
    const out = ok(TierInput, tier({ pricing: { mode: 'calculated', discount: { type: 'percent', value: '10' } } })) as Record<string, unknown>;
    expect(out).toMatchObject({
      kitId: U1,
      name: 'Basic',
      slug: 'basic',
      description: null,
      sortOrder: 10,
      isPopular: false,
      pricing: { mode: 'calculated', discount: { type: 'percent', value: 1000 } },
      lines: [line()],
      expectedUpdatedAt: null,
      idempotencyKey: KEY,
    });
  });

  it('T11-1 tierId: absent, null or a uuid; anything else is refused', () => {
    expect(TierInput.safeParse(tier()).success).toBe(true);
    expect(TierInput.safeParse(tier({ tierId: null })).success).toBe(true);
    expect(ok(TierInput, tier({ tierId: U3, expectedUpdatedAt: TS }))).toMatchObject({ tierId: U3, expectedUpdatedAt: TS });
    expect(paths(TierInput, tier({ tierId: 'basic' }))).toContain('tierId');
  });

  it('AC-4 0 and 40 lines are fine; 41 is refused on lines', () => {
    expect(ok(TierInput, tier({ lines: [] }))).toMatchObject({ lines: [] });
    const forty = Array.from({ length: 40 }, (_, i) => line({ variantId: uuid(i + 1) }));
    expect((ok(TierInput, tier({ lines: forty })) as { lines: unknown[] }).lines).toHaveLength(40);
    const fortyOne = Array.from({ length: 41 }, (_, i) => line({ variantId: uuid(i + 1) }));
    expect(paths(TierInput, tier({ lines: fortyOne }))).toContain('lines');
  });

  it('AC-4 a variant at most once per role: a duplicate → issue on path lines', () => {
    expect(paths(TierInput, tier({ lines: [line(), line({ quantity: 3 })] }))).toContain('lines');
    expect(paths(TierInput, tier({ lines: [line({ role: 'optional' }), line({ variantId: U2 }), line({ role: 'optional' })] }))).toContain('lines');
  });

  it('AC-4 the same variant as included AND optional is allowed', () => {
    const out = ok(TierInput, tier({ lines: [line(), line({ role: 'optional' })] })) as { lines: { role: string }[] };
    expect(out.lines.map((l) => l.role)).toEqual(['included', 'optional']);
  });

  it('AC-4 a blank quantity (NaN) in one line is refused on that line', () => {
    const p = paths(TierInput, tier({ lines: [line(), line({ variantId: U2, quantity: Number.NaN })] }));
    expect(p).toContain('lines.1.quantity');
  });

  it('AC-4 the line order is kept', () => {
    const lines = [line({ variantId: U3 }), line({ variantId: U1, role: 'optional' }), line({ variantId: U2 })];
    const out = ok(TierInput, tier({ lines })) as { lines: { variantId: string }[] };
    expect(out.lines.map((l) => l.variantId)).toEqual([U3, U1, U2]);
  });

  it('AC-4 name 1–40, Tamil name 1–40 or null, slug ≤ 40, description ≤ 80 ("" → null)', () => {
    expect(paths(TierInput, tier({ name: 'a'.repeat(41) }))).toContain('name');
    expect(paths(TierInput, tier({ name: '  ' }))).toContain('name');
    expect(paths(TierInput, tier({ nameTa: 'அ'.repeat(41) }))).toContain('nameTa');
    expect(ok(TierInput, tier({ slug: 'a'.repeat(40) }))).toMatchObject({ slug: 'a'.repeat(40) });
    expect(paths(TierInput, tier({ slug: 'a'.repeat(41) }))).toContain('slug');
    expect(paths(TierInput, tier({ slug: 'Basic' }))).toContain('slug');
    expect(ok(TierInput, tier({ description: '' }))).toMatchObject({ description: null });
    expect(ok(TierInput, tier({ description: '   ' }))).toMatchObject({ description: null });
    expect(ok(TierInput, tier({ description: ' Essentials ' }))).toMatchObject({ description: 'Essentials' });
    expect(ok(TierInput, tier({ description: 'd'.repeat(80) }))).toMatchObject({ description: 'd'.repeat(80) });
    expect(paths(TierInput, tier({ description: 'd'.repeat(81) }))).toContain('description');
  });

  it('AC-9 isPopular is a real boolean (no coercion of "true" / "on")', () => {
    expect(ok(TierInput, tier({ isPopular: true }))).toMatchObject({ isPopular: true });
    expect(paths(TierInput, tier({ isPopular: 'true' }))).toContain('isPopular');
    expect(paths(TierInput, tier({ isPopular: 'on' }))).toContain('isPopular');
  });

  it('AC-5 token: ExpectedUpdatedAt (≤ 6 fractional digits) or null; idempotency key required', () => {
    expect(paths(TierInput, tier({ expectedUpdatedAt: '2026-12-23T10:00:00.1234567+00:00' }))).toContain('expectedUpdatedAt');
    expect(paths(TierInput, tier({ expectedUpdatedAt: 'yesterday' }))).toContain('expectedUpdatedAt');
    expect(paths(TierInput, tier({ idempotencyKey: '' }))).toContain('idempotencyKey');
    const noKey: Record<string, unknown> = tier();
    delete noKey.idempotencyKey;
    expect(paths(TierInput, noKey)).toContain('idempotencyKey');
  });

  it('AC-4 strict: unknown keys (isActive, price, kit_id) are refused', () => {
    expect(TierInput.safeParse(tier({ isActive: true })).success).toBe(false);
    expect(TierInput.safeParse(tier({ pricePaise: 100 })).success).toBe(false);
    expect(TierInput.safeParse(tier({ kit_id: U1 })).success).toBe(false);
  });

  it('AC-6 bad pricing is refused under pricing', () => {
    expect(paths(TierInput, tier({ pricing: { mode: 'fixed', price: '49.50' } })).some((p) => p.startsWith('pricing'))).toBe(true);
  });
});

// ============================================================================================ db mapping

describe('AC-6 toDbPricing', () => {
  it.each([
    [{ mode: 'fixed', price: 149900 }, { p_pricing_mode: 'fixed', p_fixed_price_paise: 149900, p_discount_type: 'none', p_discount_value: 0 }],
    [{ mode: 'calculated', discount: { type: 'none' } }, { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'none', p_discount_value: 0 }],
    [
      { mode: 'calculated', discount: { type: 'percent', value: 1250 } },
      { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'percent', p_discount_value: 1250 },
    ],
    [
      { mode: 'calculated', discount: { type: 'amount', value: 10000 } },
      { p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'amount', p_discount_value: 10000 },
    ],
  ])('AC-6 %j → the four rpc arguments', (pricing, expected) => {
    expect(toDbPricing(pricing as never)).toEqual(expected);
  });

  it('AC-6 end to end: form text → rpc arguments ("12.5" % → 1250 bp; "1,499" → 149900 paise)', () => {
    const pct = ok(KitPricing, { mode: 'calculated', discount: { type: 'percent', value: '12.5' } });
    expect(toDbPricing(pct)).toEqual({ p_pricing_mode: 'calculated', p_fixed_price_paise: null, p_discount_type: 'percent', p_discount_value: 1250 });
    const fixed = ok(KitPricing, { mode: 'fixed', price: '1,499' });
    expect(toDbPricing(fixed)).toEqual({ p_pricing_mode: 'fixed', p_fixed_price_paise: 149900, p_discount_type: 'none', p_discount_value: 0 });
  });
});

describe('AC-4 / AC-8 toDbLines', () => {
  it('AC-4 keeps the order and maps to the p_lines jsonb keys; AC-8 carries the seen price and MRP', () => {
    const lines = [
      { variantId: U3, role: 'included' as const, quantity: 2, seenPricePaise: 5500, seenMrpPaise: 6000 },
      { variantId: U1, role: 'optional' as const, quantity: 1, seenPricePaise: 8000, seenMrpPaise: 8000 },
      { variantId: U3, role: 'optional' as const, quantity: 999, seenPricePaise: 5500, seenMrpPaise: 6000 },
    ];
    const out = toDbLines(lines);
    expect(out).toEqual([
      { variant_id: U3, role: 'included', quantity: 2, price_paise: 5500, mrp_paise: 6000 },
      { variant_id: U1, role: 'optional', quantity: 1, price_paise: 8000, mrp_paise: 8000 },
      { variant_id: U3, role: 'optional', quantity: 999, price_paise: 5500, mrp_paise: 6000 },
    ]);
    for (const l of out) expect(Object.keys(l).sort()).toEqual(['mrp_paise', 'price_paise', 'quantity', 'role', 'variant_id']);
  });

  it('AC-4 no lines → []', () => {
    expect(toDbLines([])).toEqual([]);
  });
});

// ============================================================================================ activation, limit

describe('AC-10 TierActiveInput', () => {
  it('AC-10 tier id, active flag and token (required, not null)', () => {
    expect(ok(TierActiveInput, { tierId: U1, active: true, expectedUpdatedAt: TS })).toEqual({ tierId: U1, active: true, expectedUpdatedAt: TS });
    expect(paths(TierActiveInput, { tierId: U1, active: 'true', expectedUpdatedAt: TS })).toContain('active');
    expect(paths(TierActiveInput, { tierId: U1, active: false, expectedUpdatedAt: null })).toContain('expectedUpdatedAt');
    expect(paths(TierActiveInput, { tierId: 'x', active: false, expectedUpdatedAt: TS })).toContain('tierId');
    expect(TierActiveInput.safeParse({ tierId: U1, active: true, expectedUpdatedAt: TS, kitId: U2 }).success).toBe(false);
  });
});

describe('AC-13 KitDiscountLimitInput (K1: 0.1–90 %, one decimal)', () => {
  it.each([
    ['15', 1500],
    ['0.1', 10],
    ['90', 9000],
    ['12.5', 1250],
  ])('AC-13 "%s" → %i bp', (limit, bp) => {
    expect(ok(KitDiscountLimitInput, { limit, expectedUpdatedAt: TS })).toEqual({ limit: bp, expectedUpdatedAt: TS });
  });

  it.each(['0', '90.1', '91', '1.25', '', '15%'])('AC-13 "%s" is refused on limit', (limit) => {
    expect(paths(KitDiscountLimitInput, { limit, expectedUpdatedAt: TS })).toContain('limit');
  });

  it('AC-13 token required; strict', () => {
    expect(paths(KitDiscountLimitInput, { limit: '15' })).toContain('expectedUpdatedAt');
    expect(KitDiscountLimitInput.safeParse({ limit: '15', expectedUpdatedAt: TS, other: 1 }).success).toBe(false);
  });
});

// ============================================================================================ list queries

describe('AC-15 / Part B §8 KitListQuery and PriceCheckQuery (lenient page parsing uses .shape)', () => {
  it('KitListQuery: every field optional; values parsed', () => {
    expect(ok(KitListQuery, {})).toEqual({});
    expect(ok(KitListQuery, { q: ' diya ', status: 'active', pooja: U1, page: '3' })).toEqual({ q: 'diya', status: 'active', pooja: U1, page: 3 });
    expect(ok(KitListQuery, { pooja: 'none' })).toEqual({ pooja: 'none' });
  });

  it('KitListQuery: bad values are refused field by field', () => {
    expect(paths(KitListQuery, { q: 'a' })).toContain('q');
    expect(paths(KitListQuery, { status: 'live' })).toContain('status');
    expect(paths(KitListQuery, { pooja: 'all' })).toContain('pooja');
    expect(paths(KitListQuery, { page: '402' })).toContain('page');
  });

  it('KitListQuery and PriceCheckQuery expose .shape with exactly their URL keys', () => {
    expect(Object.keys((KitListQuery as unknown as { shape: object }).shape).sort()).toEqual(['page', 'pooja', 'q', 'status']);
    expect(Object.keys((PriceCheckQuery as unknown as { shape: object }).shape).sort()).toEqual(['page', 'show']);
  });

  it('AC-15 PriceCheckQuery: show is one of the three non-ok statuses', () => {
    for (const show of ['above_mrp_total', 'above_items_total', 'discount_over_limit']) {
      expect(ok(PriceCheckQuery, { show })).toEqual({ show });
    }
    expect(paths(PriceCheckQuery, { show: 'ok' })).toContain('show');
    expect(paths(PriceCheckQuery, { show: 'margin' })).toContain('show');
    expect(ok(PriceCheckQuery, { page: '2' })).toEqual({ page: 2 });
  });
});

// ============================================================================================ images

describe('AC-2 / AC-3 / FR-9 kit and pooja image inputs', () => {
  const upload = { entity: 'kits', id: U1, contentType: 'image/webp', size: 1000, idempotencyKey: KEY };
  const attach = { entity: 'poojas', id: U1, imageId: U2, ext: 'webp', expectedUpdatedAt: TS };

  it('FR-9 KitImageUploadRequest: entity kits | poojas, the 03a type and size rules, strict', () => {
    expect(ok(KitImageUploadRequest, upload)).toEqual(upload);
    expect(ok(KitImageUploadRequest, { ...upload, entity: 'poojas' })).toMatchObject({ entity: 'poojas' });
    expect(paths(KitImageUploadRequest, { ...upload, entity: 'categories' })).toContain('entity');
    expect(paths(KitImageUploadRequest, { ...upload, entity: 'products' })).toContain('entity');
    expect(paths(KitImageUploadRequest, { ...upload, contentType: 'image/gif' })).toContain('contentType');
    expect(paths(KitImageUploadRequest, { ...upload, size: 5_242_881 })).toContain('size');
    expect(KitImageUploadRequest.safeParse({ ...upload, categoryId: U1 }).success).toBe(false);
  });

  it('FR-9 AttachKitImageInput: entity, ids, extension and token, strict', () => {
    expect(ok(AttachKitImageInput, attach)).toEqual(attach);
    expect(paths(AttachKitImageInput, { ...attach, ext: 'gif' })).toContain('ext');
    expect(paths(AttachKitImageInput, { ...attach, imageId: 'x' })).toContain('imageId');
    expect(paths(AttachKitImageInput, { ...attach, expectedUpdatedAt: null })).toContain('expectedUpdatedAt');
    expect(AttachKitImageInput.safeParse({ ...attach, altText: 'Kit photo' }).success).toBe(false);
  });
});
