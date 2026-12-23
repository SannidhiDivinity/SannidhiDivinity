// 02 step 7 — fixture seed file and placeholder images (spec §6.1, FR-9, AC-29; plan step 7).
// Static checks only; the data contract itself is supabase/tests/17_fixture_contract.test.sql and the
// re-run check is tests/db/seed-idempotency.test.ts.
// Contract (builder): every image path in supabase/seed.sql is `fixtures/<name>.svg` with a committed,
// hand-made SVG at public/catalogue-placeholders/<name>.svg (viewBox 0 0 800 800, no external refs,
// no embedded raster); the seed never truncates/deletes and never writes auth or identity tables.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOGUE_TABLES, SEED_LEDGER } from '../../fixtures/catalogue';
import { KIT_TABLES } from '../../fixtures/kits';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const seed = (): string => readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8');
const code = (): string => seed().replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');

describe('supabase/seed.sql fixture catalogue (static)', () => {
  it('AC-29 inserts into every catalogue table and receives stock through private.receive_stock_core', () => {
    const sql = code();
    for (const t of ['categories', 'products', 'product_variants', 'product_images']) {
      expect(sql, t).toMatch(new RegExp(`insert\\s+into\\s+public\\.${t}\\b`, 'i'));
    }
    expect(sql).toMatch(/private\.receive_stock_core\s*\(/i);
    expect(sql).toMatch(/public\.reserve_stock\s*\(/i);
    expect(sql).toContain(SEED_LEDGER.reference);
    expect(sql).toContain(SEED_LEDGER.keyPrefix);
  });

  it('AC-29 every insert is idempotent (on conflict ... do nothing)', () => {
    const sql = code();
    const inserts = sql.match(/insert\s+into\s+public\.\w+/gi) ?? [];
    const guarded = sql.match(/on\s+conflict\s*(\([^)]*\))?\s*do\s+nothing/gi) ?? [];
    expect(inserts.length).toBeGreaterThan(0);
    expect(guarded.length, 'one `on conflict ... do nothing` per insert').toBeGreaterThanOrEqual(inserts.length);
  });

  it('AC-29 never deletes, truncates, updates stock directly or touches identity/auth tables', () => {
    const sql = code();
    expect(sql).not.toMatch(/\b(truncate|delete\s+from|drop\s+)/i);
    expect(sql).not.toMatch(/update\s+public\.(inventory_levels|stock_movements)/i);
    expect(sql).not.toMatch(/\b(auth\.users|public\.profiles|public\.staff_roles|public\.audit_log)\b/i);
    expect(sql).not.toMatch(/sannidhi\.stock_write/);
    const tables = [...sql.matchAll(/insert\s+into\s+public\.(\w+)/gi)].map((m) => m[1]);
    // 04a FR-12 (Raja approved this test change, 2026-12-23, spec S7 / Part C §6 #6): the kit section may also insert
    // into the kit tables.
    for (const t of tables) expect([...CATALOGUE_TABLES, ...KIT_TABLES] as readonly string[], t).toContain(t);
  });

  it('FR-9 every image path is fixtures/<name>.svg with a committed hand-made 800×800 placeholder', () => {
    const paths = [...new Set([...seed().matchAll(/'(fixtures\/[a-z0-9-]+\.svg)'/g)].map((m) => m[1]))];
    expect(paths.length).toBeGreaterThanOrEqual(10);
    expect(seed()).not.toMatch(/'(products|categories)\/[0-9a-f-]{36}\//);
    for (const p of paths) {
      const file = join(ROOT, 'public/catalogue-placeholders', p.replace(/^fixtures\//, ''));
      expect(existsSync(file), file).toBe(true);
      const svg = readFileSync(file, 'utf8');
      expect(svg, p).toMatch(/<svg[\s\S]*viewBox="0 0 800 800"/);
      expect(svg, `${p} has no external or embedded raster refs`).not.toMatch(/https?:\/\/(?!www\.w3\.org\/)|<image\b|data:image\//);
    }
  });
});
