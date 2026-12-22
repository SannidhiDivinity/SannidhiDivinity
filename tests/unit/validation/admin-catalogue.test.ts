// 03a step 7 — admin catalogue input schemas (spec Part A §5.2 verbatim, C19; Part C rows AC-2/6/10/11/21/23/34,
// "§5.2 input schemas"). Zod v4.
// Contract ('@/lib/validation/admin-catalogue', pure; reuses Slug from '@/lib/validation/catalogue' and
// IdempotencyKey from '@/lib/validation/staff-roles'; uses rupeesToPaise from '@/lib/catalogue/rupees'):
//   exports Rupees, Sku, SpecList, CategoryInput, ProductInput, VariantInput, ImageUploadRequest, AltText,
//   ReceiveInput, ExpectedUpdatedAt, ImageExt, AttachImageInput, CategoryImageUploadRequest,
//   AttachCategoryImageInput, ProductListQuery, ImageReorder, StockListQuery — exactly as spec §5.2.
//   One addition the §5.2 line alone does not give (Part C AC-34 row, plan step 7): ExpectedUpdatedAt accepts
//   0–6 fractional-second digits only (Postgres timestamptz precision); 7+ digits are refused.
//   (`z.iso.datetime({ offset: true })` alone accepts 7 digits, so a refinement is needed.)
//   VariantInput: a malformed price/mrp ("17.999", "abc") must come back as a field issue, never a throw. Zod 4
//   still runs the object-level .refine()s after a field failed, so the §5.2 refines must skip (or safely parse)
//   values that did not pass `Rupees` (e.g. the refine `when` option), because rupeesToPaise throws on them.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  AltText,
  AttachCategoryImageInput,
  AttachImageInput,
  CategoryImageUploadRequest,
  CategoryInput,
  ExpectedUpdatedAt,
  ImageExt,
  ImageReorder,
  ImageUploadRequest,
  ProductInput,
  ProductListQuery,
  ReceiveInput,
  Rupees,
  Sku,
  SpecList,
  StockListQuery,
  VariantInput,
} from '@/lib/validation/admin-catalogue';

const U1 = 'a1000000-0000-4000-8000-000000000001';
const U2 = 'a1000000-0000-4000-8000-000000000002';
const U3 = 'a1000000-0000-4000-8000-000000000003';
const KEY = '5f0c7c2e-3b7a-4c1e-9d55-2f1a0b6c9e01';
const TS = '2026-12-22T10:00:00.123456+00:00';
const s = (n: number, ch = 'a') => ch.repeat(n);

const ok = (schema: z.ZodType, v: unknown) => schema.safeParse(v).success;
/** Paths of the issues (joined with '.'), for "which field failed" checks. */
const errPaths = (schema: z.ZodType, v: unknown): string[] => {
  const r = schema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

const category = { name: 'Pooja lamps', nameTa: null, slug: 'pooja-lamps', parentId: null, sortOrder: 0 };
const product = {
  categoryId: U1,
  name: 'Brass kuthu vilakku',
  nameTa: null,
  slug: 'brass-kuthu-vilakku',
  description: null,
  specifications: [],
  sortOrder: 0,
};
const variant = {
  sku: 'BRS-KV-12',
  label: '12 inch',
  labelTa: null,
  price: '1799.50',
  mrp: '2199',
  weightGrams: null,
  lowStockThreshold: 5,
  sortOrder: 0,
};
const receive = { variantId: U1, quantity: 10, note: 'Delivery from supplier', reference: null, idempotencyKey: KEY };

describe('Rupees (AC-10, A11Y-18, C14)', () => {
  it.each([
    ['49.5', '49.5'],
    [' 1,799.50 ', '1799.50'],
    ['1,00,000', '100000'],
    ['9999999.99', '9999999.99'],
    ['0', '0'],
  ])('AC-10 %j → %j (trimmed, commas removed)', (input, out) => {
    expect(Rupees.parse(input)).toBe(out);
  });

  it.each([['17.999'], ['abc'], [','], [''], ['12345678'], ['-5'], ['.5'], ['1 000']])('AC-10 %j is refused', (input) => {
    expect(ok(Rupees, input)).toBe(false);
  });
});

describe('Sku (AC-10)', () => {
  it('AC-10 trims and upper-cases before the pattern', () => {
    expect(Sku.parse('  brs-kv-12 ')).toBe('BRS-KV-12');
  });

  it.each([
    ['A', false],
    ['AB', true],
    [s(40, 'A'), true],
    [s(41, 'A'), false],
    ['-AB', false],
    ['A-', true],
    ['A_B', false],
    ['A B', false],
    ['9X', true],
  ])('AC-10 %j → %s', (v, expected) => {
    expect(ok(Sku, v)).toBe(expected);
  });
});

describe('CategoryInput (AC-2, AC-3)', () => {
  it('AC-2 a valid category parses; nameTa and parentId may be null', () => {
    expect(ok(CategoryInput, category)).toBe(true);
    expect(ok(CategoryInput, { ...category, nameTa: 'பூஜை விளக்குகள்', parentId: U2 })).toBe(true);
  });

  it.each([
    [0, false],
    [1, true],
    [80, true],
    [81, false],
  ])('AC-2 name of %i chars → %s', (n, expected) => {
    expect(ok(CategoryInput, { ...category, name: s(n) })).toBe(expected);
  });

  it('AC-2 name is trimmed (whitespace-only is empty)', () => {
    expect(CategoryInput.parse({ ...category, name: '  Lamps  ' }).name).toBe('Lamps');
    expect(ok(CategoryInput, { ...category, name: '   ' })).toBe(false);
  });

  it.each([
    ['pooja-lamps', true],
    ['a', true],
    [s(80), true],
    [s(81), false],
    ['Pooja-Lamps', false],
    ['pooja--lamps', false],
    ['-pooja', false],
    ['pooja lamps', false],
  ])('AC-2 slug %j → %s', (slug, expected) => {
    expect(ok(CategoryInput, { ...category, slug })).toBe(expected);
  });

  it('AC-2 nameTa 1–80 when given; parentId must be a uuid; sortOrder an integer in ±100 000', () => {
    expect(ok(CategoryInput, { ...category, nameTa: s(80) })).toBe(true);
    expect(ok(CategoryInput, { ...category, nameTa: s(81) })).toBe(false);
    expect(ok(CategoryInput, { ...category, parentId: 'not-a-uuid' })).toBe(false);
    expect(CategoryInput.parse({ ...category, sortOrder: '20' }).sortOrder).toBe(20);
    expect(ok(CategoryInput, { ...category, sortOrder: 100_000 })).toBe(true);
    expect(ok(CategoryInput, { ...category, sortOrder: -100_001 })).toBe(false);
    expect(ok(CategoryInput, { ...category, sortOrder: 1.5 })).toBe(false);
  });

  it('AC-2 is strict: unknown keys (e.g. isActive, id) are refused', () => {
    expect(ok(CategoryInput, { ...category, isActive: true })).toBe(false);
    expect(ok(CategoryInput, { ...category, id: U1 })).toBe(false);
  });
});

describe('ProductInput and SpecList (AC-6, AC-7)', () => {
  it('AC-6 a valid product parses', () => {
    expect(ok(ProductInput, product)).toBe(true);
  });

  it.each([
    ['name', 120, true],
    ['name', 121, false],
    ['name', 0, false],
    ['nameTa', 120, true],
    ['nameTa', 121, false],
    ['description', 5000, true],
    ['description', 5001, false],
  ])('AC-6 %s of %i chars → %s', (field, n, expected) => {
    expect(ok(ProductInput, { ...product, [field]: s(n) })).toBe(expected);
  });

  it('AC-6 categoryId must be a uuid; slug follows Slug', () => {
    expect(ok(ProductInput, { ...product, categoryId: 'x' })).toBe(false);
    expect(ok(ProductInput, { ...product, slug: 'Bad Slug' })).toBe(false);
  });

  it('AC-6 specifications: up to 20 pairs, label 1–40, value 1–120, trimmed', () => {
    const pair = (label = 'Material', value = 'Brass') => ({ label, value });
    expect(ok(SpecList, Array.from({ length: 20 }, () => pair()))).toBe(true);
    expect(ok(SpecList, Array.from({ length: 21 }, () => pair()))).toBe(false);
    expect(ok(SpecList, [pair(s(40))])).toBe(true);
    expect(ok(SpecList, [pair(s(41))])).toBe(false);
    expect(ok(SpecList, [pair('Material', s(120))])).toBe(true);
    expect(ok(SpecList, [pair('Material', s(121))])).toBe(false);
    expect(ok(SpecList, [pair('  ')])).toBe(false);
    expect(ok(SpecList, [pair('Material', '')])).toBe(false);
    expect(SpecList.parse([pair(' Material ', ' Brass ')])).toEqual([pair()]);
    expect(ok(ProductInput, { ...product, specifications: [pair(s(41))] })).toBe(false);
  });

  it('AC-6 is strict', () => {
    expect(ok(ProductInput, { ...product, isActive: true })).toBe(false);
  });
});

describe('VariantInput (AC-10, AC-11)', () => {
  it('AC-10 a valid variant parses; SKU upper-cased, price/mrp stay rupee strings without commas', () => {
    const v = VariantInput.parse({ ...variant, sku: ' brs-kv-12 ', price: '1,799.50', mrp: '2,199' });
    expect(v.sku).toBe('BRS-KV-12');
    expect(v.price).toBe('1799.50');
    expect(v.mrp).toBe('2199');
  });

  it.each([
    [0, false],
    [1, true],
    [60, true],
    [61, false],
  ])('AC-10 label of %i chars → %s', (n, expected) => {
    expect(ok(VariantInput, { ...variant, label: s(n) })).toBe(expected);
  });

  it.each([
    [0, false],
    [1, true],
    [1_000_000, true],
    [1_000_001, false],
  ])('AC-10 weightGrams %i → %s (null allowed)', (w, expected) => {
    expect(ok(VariantInput, { ...variant, weightGrams: w })).toBe(expected);
    expect(ok(VariantInput, { ...variant, weightGrams: null })).toBe(true);
  });

  it.each([
    [-1, false],
    [0, true],
    [100_000, true],
    [100_001, false],
  ])('AC-10 lowStockThreshold %i → %s', (t, expected) => {
    expect(ok(VariantInput, { ...variant, lowStockThreshold: t })).toBe(expected);
  });

  it.each([
    ['0', false],
    ['0.00', false],
    ['0.01', true],
    ['1000000', true],
    ['10,00,000', true],
    ['1000000.01', false],
  ])('AC-11 price %j (mrp 9999999) → %s, error on path price', (price, expected) => {
    const v = { ...variant, price, mrp: '9999999' };
    expect(ok(VariantInput, v)).toBe(expected);
    if (!expected) expect(errPaths(VariantInput, v)).toContain('price');
  });

  it('AC-11 price above MRP is refused on path mrp; price = MRP is fine', () => {
    const bad = { ...variant, price: '200', mrp: '199.99' };
    expect(ok(VariantInput, bad)).toBe(false);
    expect(errPaths(VariantInput, bad)).toContain('mrp');
    expect(ok(VariantInput, { ...variant, price: '200', mrp: '200.00' })).toBe(true);
  });

  it('AC-10 malformed money is refused on its own field', () => {
    expect(errPaths(VariantInput, { ...variant, price: '17.999' })).toContain('price');
    expect(errPaths(VariantInput, { ...variant, mrp: 'abc' })).toContain('mrp');
  });

  it('AC-10 is strict', () => {
    expect(ok(VariantInput, { ...variant, isActive: true })).toBe(false);
    expect(ok(VariantInput, { ...variant, pricePaise: 100 })).toBe(false);
  });
});

describe('Image inputs (AC-15, AC-17, AC-38, C19)', () => {
  const upload = { productId: U1, contentType: 'image/png', size: 1000, idempotencyKey: KEY };

  it.each([
    ['image/jpeg', true],
    ['image/png', true],
    ['image/webp', true],
    ['image/avif', true],
    ['image/gif', false],
    ['image/svg+xml', false],
    ['image/jpg', false],
  ])('AC-15/16 ImageUploadRequest contentType %s → %s', (contentType, expected) => {
    expect(ok(ImageUploadRequest, { ...upload, contentType })).toBe(expected);
  });

  it.each([
    [0, false],
    [1, true],
    [5_242_880, true],
    [5_242_881, false],
    [1.5, false],
  ])('AC-15/16 ImageUploadRequest size %d → %s', (size, expected) => {
    expect(ok(ImageUploadRequest, { ...upload, size })).toBe(expected);
  });

  it('AC-15 ImageUploadRequest needs a uuid productId and a key, and is strict', () => {
    expect(ok(ImageUploadRequest, upload)).toBe(true);
    expect(ok(ImageUploadRequest, { ...upload, productId: 'x' })).toBe(false);
    expect(ok(ImageUploadRequest, { ...upload, idempotencyKey: '' })).toBe(false);
    expect(ok(ImageUploadRequest, { ...upload, idempotencyKey: s(256) })).toBe(false);
    expect(ok(ImageUploadRequest, { ...upload, path: 'products/x/y.png' })).toBe(false);
  });

  it.each([
    [2, false],
    [3, true],
    [200, true],
    [201, false],
  ])('AC-17 AltText of %i chars → %s (trimmed)', (n, expected) => {
    expect(ok(AltText, s(n))).toBe(expected);
    expect(ok(AltText, `  ${s(2)}  `)).toBe(false);
  });

  it.each([
    ['jpg', true],
    ['png', true],
    ['webp', true],
    ['avif', true],
    ['jpeg', false],
    ['gif', false],
    ['svg', false],
    ['PNG', false],
  ])('C19 ImageExt %j → %s', (ext, expected) => {
    expect(ok(ImageExt, ext)).toBe(expected);
  });

  it('C19 AttachImageInput: uuid ids, ext, alt 3–200, strict', () => {
    const a = { productId: U1, imageId: U2, ext: 'png', altText: 'Brass lamp, front view' };
    expect(ok(AttachImageInput, a)).toBe(true);
    expect(ok(AttachImageInput, { ...a, imageId: 'x' })).toBe(false);
    expect(ok(AttachImageInput, { ...a, productId: 'x' })).toBe(false);
    expect(ok(AttachImageInput, { ...a, ext: 'jpeg' })).toBe(false);
    expect(ok(AttachImageInput, { ...a, altText: s(2) })).toBe(false);
    expect(ok(AttachImageInput, { ...a, altText: s(3) })).toBe(true);
    expect(ok(AttachImageInput, { ...a, altText: s(200) })).toBe(true);
    expect(ok(AttachImageInput, { ...a, altText: s(201) })).toBe(false);
    expect(ok(AttachImageInput, { ...a, width: 1200 })).toBe(false);
  });

  it('C19 CategoryImageUploadRequest: uuid, four content types, size 1–5 242 880, key, strict', () => {
    const c = { categoryId: U1, contentType: 'image/webp', size: 5_242_880, idempotencyKey: KEY };
    expect(ok(CategoryImageUploadRequest, c)).toBe(true);
    expect(ok(CategoryImageUploadRequest, { ...c, contentType: 'image/gif' })).toBe(false);
    expect(ok(CategoryImageUploadRequest, { ...c, size: 0 })).toBe(false);
    expect(ok(CategoryImageUploadRequest, { ...c, size: 1 })).toBe(true);
    expect(ok(CategoryImageUploadRequest, { ...c, size: 5_242_881 })).toBe(false);
    expect(ok(CategoryImageUploadRequest, { ...c, categoryId: 'x' })).toBe(false);
    expect(ok(CategoryImageUploadRequest, { ...c, idempotencyKey: '' })).toBe(false);
    expect(ok(CategoryImageUploadRequest, { ...c, productId: U2 })).toBe(false);
  });

  it('C19 AttachCategoryImageInput: uuid ids, ext, expectedUpdatedAt required and valid, strict', () => {
    const c = { categoryId: U1, imageId: U2, ext: 'avif', expectedUpdatedAt: TS };
    expect(ok(AttachCategoryImageInput, c)).toBe(true);
    const noToken: Record<string, unknown> = { ...c };
    delete noToken.expectedUpdatedAt;
    expect(ok(AttachCategoryImageInput, noToken)).toBe(false);
    expect(ok(AttachCategoryImageInput, { ...c, expectedUpdatedAt: '2026-12-22' })).toBe(false);
    expect(ok(AttachCategoryImageInput, { ...c, ext: 'gif' })).toBe(false);
    expect(ok(AttachCategoryImageInput, { ...c, imageId: 'x' })).toBe(false);
    expect(ok(AttachCategoryImageInput, { ...c, altText: 'x y z' })).toBe(false);
  });

  it('AC-38 ImageReorder: uuid ids, at most 8 each, strict', () => {
    const r = { productId: U1, expectedIds: [U2, U3], newIds: [U3, U2] };
    expect(ok(ImageReorder, r)).toBe(true);
    expect(ok(ImageReorder, { ...r, expectedIds: [], newIds: [] })).toBe(true);
    expect(ok(ImageReorder, { ...r, newIds: Array.from({ length: 9 }, () => U2) })).toBe(false);
    expect(ok(ImageReorder, { ...r, expectedIds: Array.from({ length: 9 }, () => U2) })).toBe(false);
    expect(ok(ImageReorder, { ...r, newIds: ['x'] })).toBe(false);
    expect(ok(ImageReorder, { ...r, direction: 'up' })).toBe(false);
  });
});

describe('ReceiveInput (AC-21, AC-23)', () => {
  it('AC-21 a valid receipt parses; quantity is coerced from the form string', () => {
    expect(ReceiveInput.parse({ ...receive, quantity: '25' }).quantity).toBe(25);
  });

  it.each([
    [0, false],
    [1, true],
    [100_000, true],
    [100_001, false],
    [2.5, false],
  ])('AC-23 quantity %d → %s', (quantity, expected) => {
    expect(ok(ReceiveInput, { ...receive, quantity })).toBe(expected);
  });

  it.each([
    [2, false],
    [3, true],
    [200, true],
    [201, false],
  ])('AC-23 note of %i chars → %s', (n, expected) => {
    expect(ok(ReceiveInput, { ...receive, note: s(n) })).toBe(expected);
  });

  it.each([
    ['INV-TEST-0001', true],
    ['a', true],
    [s(100), true],
    [s(101), false],
    ['inv test', false],
    ['inv/0001', false],
    ['inv.01_a:b-c', true],
    [' INV-TEST-0001 ', true],
  ])('AC-21 reference %j → %s', (reference, expected) => {
    expect(ok(ReceiveInput, { ...receive, reference })).toBe(expected);
  });

  it('AC-21 reference null = omitted; variantId must be a uuid; key required; strict', () => {
    expect(ok(ReceiveInput, { ...receive, reference: null })).toBe(true);
    expect(ok(ReceiveInput, { ...receive, variantId: 'x' })).toBe(false);
    expect(ok(ReceiveInput, { ...receive, idempotencyKey: '' })).toBe(false);
    expect(ok(ReceiveInput, { ...receive, actorId: U2 })).toBe(false);
  });
});

describe('ExpectedUpdatedAt (AC-34, C22)', () => {
  it.each([
    ['2026-12-22T12:00:00+00:00'],
    ['2026-12-22T12:00:00.1+00:00'],
    ['2026-12-22T12:00:00.12+00:00'],
    ['2026-12-22T12:00:00.123+00:00'],
    ['2026-12-22T12:00:00.1234+00:00'],
    ['2026-12-22T12:00:00.12345+00:00'],
    ['2026-12-22T12:00:00.123456+00:00'],
    ['2026-12-22T12:00:00.123456Z'],
    ['2026-12-22T12:00:00Z'],
    ['2026-12-22T17:30:00.123456+05:30'],
  ])('AC-34 accepts %s', (v) => {
    expect(ok(ExpectedUpdatedAt, v)).toBe(true);
  });

  it('AC-34 returns the token verbatim (no Date round-trip, no re-formatting)', () => {
    for (const v of ['2026-12-22T12:00:00.123456+00:00', '2026-12-22T12:00:00.1+00:00', '2026-12-22T12:00:00Z']) {
      expect(ExpectedUpdatedAt.parse(v)).toBe(v);
    }
  });

  it.each([
    ['no offset', '2026-12-22T12:00:00.123456'],
    ['7 fractional digits', '2026-12-22T12:00:00.1234567+00:00'],
    ['9 fractional digits', '2026-12-22T12:00:00.123456789Z'],
    ['date only', '2026-12-22'],
    ['abc', 'abc'],
    ['empty', ''],
    ['space separator', '2026-12-22 12:00:00+00:00'],
  ])('AC-34 refuses %s', (_label, v) => {
    expect(ok(ExpectedUpdatedAt, v)).toBe(false);
  });

  it('AC-34 refuses a missing token', () => {
    expect(ok(ExpectedUpdatedAt, undefined)).toBe(false);
  });
});

describe('ProductListQuery and StockListQuery (AC-5, AC-39, C18, C19)', () => {
  it('AC-5 every key is optional', () => {
    expect(ProductListQuery.parse({})).toEqual({});
    expect(StockListQuery.parse({})).toEqual({});
  });

  it.each([
    ['a', false],
    [' a ', false],
    ['ab', true],
    [s(100), true],
    [`  ${s(100)}  `, true],
    [s(101), false],
  ])('C18 q %j → %s (trimmed 2–100)', (q, expected) => {
    expect(ok(ProductListQuery, { q })).toBe(expected);
    expect(ok(StockListQuery, { q })).toBe(expected);
  });

  it('AC-5 q is trimmed', () => {
    expect(ProductListQuery.parse({ q: '  vilakku ' }).q).toBe('vilakku');
    expect(StockListQuery.parse({ q: ' BRS ' }).q).toBe('BRS');
  });

  it('AC-5 category must be a uuid; status is active | inactive', () => {
    expect(ok(ProductListQuery, { category: U1 })).toBe(true);
    expect(ok(ProductListQuery, { category: 'lamps' })).toBe(false);
    expect(ok(ProductListQuery, { status: 'active' })).toBe(true);
    expect(ok(ProductListQuery, { status: 'inactive' })).toBe(true);
    expect(ok(ProductListQuery, { status: 'all' })).toBe(false);
  });

  it.each([
    ['in_stock', true],
    ['low_stock', true],
    ['out_of_stock', true],
    ['instock', false],
    ['', false],
  ])('AC-5/39 stock %j → %s', (stock, expected) => {
    expect(ok(ProductListQuery, { stock })).toBe(expected);
    expect(ok(StockListQuery, { stock })).toBe(expected);
  });

  it.each([
    ['0', false],
    ['1', true],
    ['401', true],
    ['402', false],
    ['abc', false],
    ['1.5', false],
  ])('AC-5/39 page %j → %s', (page, expected) => {
    expect(ok(ProductListQuery, { page })).toBe(expected);
    expect(ok(StockListQuery, { page })).toBe(expected);
  });

  it('AC-5 page "2" is coerced to 2', () => {
    expect(ProductListQuery.parse({ page: '2' }).page).toBe(2);
    expect(StockListQuery.parse({ page: '2' }).page).toBe(2);
  });

  it('AC-39 StockListQuery has no category or status filter', () => {
    expect(StockListQuery.parse({ stock: 'low_stock', category: U1, status: 'active' })).toEqual({ stock: 'low_stock' });
  });
});
