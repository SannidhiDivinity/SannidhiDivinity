// 02-catalogue-inventory step 9 — image URL helper (spec Part A FR-9, §5.3; decision: public bucket product-images,
// committed SVG fixtures).
// Contract ('@/lib/catalogue/image-url', pure): catalogueImageUrl(path: string, supabaseUrl: string): string
//   'fixtures/<name>.svg' → '/catalogue-placeholders/<name>.svg' (committed static file, same origin, no Storage)
//   any other path → `${supabaseUrl}/storage/v1/object/public/product-images/<path>` (one slash between parts,
//   whatever trailing slash supabaseUrl has).
import { describe, expect, it } from 'vitest';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';

const LOCAL = 'http://127.0.0.1:54321';
const HOSTED = 'https://example-ref.supabase.co';
const UUID = '0d2a3b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b';

describe('catalogueImageUrl (FR-9)', () => {
  it('FR-9 a fixture SVG path maps to the committed placeholder', () => {
    expect(catalogueImageUrl('fixtures/kuthu-vilakku-1.svg', LOCAL)).toBe('/catalogue-placeholders/kuthu-vilakku-1.svg');
    expect(catalogueImageUrl('fixtures/kumkum.svg', HOSTED)).toBe('/catalogue-placeholders/kumkum.svg');
  });

  it('FR-9 a product upload path maps to the public product-images bucket', () => {
    expect(catalogueImageUrl(`products/${UUID}/front.webp`, HOSTED)).toBe(
      `${HOSTED}/storage/v1/object/public/product-images/products/${UUID}/front.webp`,
    );
  });

  it('FR-9 a category upload path maps to the same bucket', () => {
    expect(catalogueImageUrl(`categories/${UUID}/tile.png`, LOCAL)).toBe(
      `${LOCAL}/storage/v1/object/public/product-images/categories/${UUID}/tile.png`,
    );
  });

  it('FR-9 a trailing slash on the Supabase URL does not double the slash', () => {
    expect(catalogueImageUrl(`products/${UUID}/front.webp`, `${HOSTED}/`)).toBe(
      `${HOSTED}/storage/v1/object/public/product-images/products/${UUID}/front.webp`,
    );
  });

  it('FR-9 only the fixtures/ prefix is a placeholder (a name containing "fixtures" is not)', () => {
    expect(catalogueImageUrl(`products/${UUID}/fixtures-1.webp`, LOCAL)).toMatch(/\/product-images\/products\//);
  });
});
