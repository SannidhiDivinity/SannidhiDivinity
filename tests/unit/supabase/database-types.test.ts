// 02-catalogue-inventory step 8 — src/types/database.ts carries the 02 schema (plan step 8; CI `db` job's
// scripts/check-db-types.sh is the authoritative byte-for-byte check against `supabase gen types`).
// This static check only makes step 8 red until the file is regenerated, and pins what the service relies on:
//   public tables categories, products, product_variants, product_images, inventory_levels, stock_movements;
//   public functions catalogue_products, catalogue_category_counts, catalogue_price_range, catalogue_product,
//   category_visible, product_visible, receive_stock, reserve_stock, release_stock, stock_ledger_drift;
//   enum stock_status = in_stock | low_stock | out_of_stock; no `private` schema (PostgREST does not expose it);
//   no is_featured column and no 'featured' anything (C8).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const text = readFileSync(fileURLToPath(new URL('../../../src/types/database.ts', import.meta.url)), 'utf8');

describe('src/types/database.ts (02 schema)', () => {
  it.each(['categories', 'products', 'product_variants', 'product_images', 'inventory_levels', 'stock_movements'])(
    'AC-16 table %s is typed',
    (table) => {
      expect(text).toMatch(new RegExp(`"${table}":\\s*\\{\\s*Row:`));
    },
  );

  it.each([
    'catalogue_products',
    'catalogue_category_counts',
    'catalogue_price_range',
    'catalogue_product',
    'category_visible',
    'product_visible',
    'receive_stock',
    'reserve_stock',
    'release_stock',
    'stock_ledger_drift',
  ])('FR-1 function %s is typed', (fn) => {
    expect(text).toMatch(new RegExp(`"${fn}":\\s*\\n?\\s*\\{\\s*Args:`));
  });

  it('AC-13 enum stock_status has the three statuses in order', () => {
    expect(text).toMatch(/"stock_status":\s*"in_stock"\s*\|\s*"low_stock"\s*\|\s*"out_of_stock"/);
  });

  it('NFR-S5 the private schema is not typed (not exposed by the API)', () => {
    expect(text).not.toMatch(/"private":\s*\{/);
  });

  it('C8 no featured flag or sort', () => {
    expect(text).not.toMatch(/is_featured|featured/);
  });
});
