// 02 step 16 — volume seed on the ephemeral stack (spec AC-30, §6.2). @writes: local/ephemeral DB only; the host
// guard (tests/fixtures/local-db.ts) throws before any connection when DB_URL is not 127.0.0.1/localhost.
// Run by `npm run test:perf` (vitest.perf.config.ts) in the CI/nightly `perf` job, never by `npm run test`.
// The seed is run and timed by the harness (tests/fixtures/perf.ts ensureVolumeSeed), not by a workflow step.
// Contract (supabase/perf/volume-seed.sql + scripts/seed-volume.ts), checked below as postgres:
//   ≥ 2 500 visible `vol-` products, ≥ 5 000 active `VOL-` variants on them, 8 active top-level `vol-` categories
//   with 16 active `vol-` sub-categories under them, ≥ 1 active `fixtures/<name>.svg` image per product, stock
//   received through the ledger (stock_ledger_drift() = 0 rows), ~10 % of variants out of stock and ~10 % low
//   (5–15 % each), word-list names (not one repeated name), the whole run < 60 s and ending with `analyze`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVolumeSeed, SEED_BUDGET_MS, type SeedRecord } from '../fixtures/perf';
import { connectOwner, localDbUrl, type PgClient } from '../fixtures/pg-local';

let owner: PgClient;
let seed: SeedRecord | null;

const one = async <T>(sql: string): Promise<T> => (await owner.query(sql)).rows[0] as T;

beforeAll(async () => {
  localDbUrl();
  owner = await connectOwner();
  seed = await ensureVolumeSeed(owner);
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('volume seed @writes (AC-30)', () => {
  it('AC-30 the seed was run and timed by the perf harness and exited 0', () => {
    expect(seed, 'no timing record: vol- rows existed before the perf suite ran (do not run seed:volume separately)').not.toBeNull();
    expect(seed?.exitCode, seed?.output).toBe(0);
  });

  it('AC-30 the seed finished in under 60 s', () => {
    expect(seed?.durationMs ?? Number.POSITIVE_INFINITY).toBeLessThan(SEED_BUDGET_MS);
  });

  it('AC-30 the run ended with analyze (last_analyze of products and variants falls inside the timed run)', async () => {
    const { products, variants } = await one<{ products: Date | null; variants: Date | null }>(
      `select (select last_analyze from pg_stat_user_tables where relid = 'public.products'::regclass) as products,
              (select last_analyze from pg_stat_user_tables where relid = 'public.product_variants'::regclass) as variants`,
    );
    const from = Date.parse(seed?.startedAt ?? '') - 2_000;
    const to = Date.parse(seed?.finishedAt ?? '') + 2_000;
    for (const [table, at] of [['products', products], ['product_variants', variants]] as const) {
      expect(at, `${table} analyzed`).not.toBeNull();
      expect(at!.getTime(), table).toBeGreaterThanOrEqual(from);
      expect(at!.getTime(), table).toBeLessThanOrEqual(to);
    }
  });

  it('AC-30 ≥ 2 500 visible vol- products and ≥ 5 000 active VOL- variants on them', async () => {
    const r = await one<{ products: number; variants: number }>(
      `select (select count(*)::int from public.products p where p.slug like 'vol-%' and public.product_visible(p.id)) as products,
              (select count(*)::int from public.product_variants v join public.products p on p.id = v.product_id
                where v.sku like 'VOL-%' and v.is_active and p.slug like 'vol-%' and public.product_visible(p.id)) as variants`,
    );
    expect(r.products).toBeGreaterThanOrEqual(2_500);
    expect(r.variants).toBeGreaterThanOrEqual(5_000);
  });

  it('§6.2 8 active top-level vol- categories with 16 active vol- sub-categories under them', async () => {
    const r = await one<{ top: number; sub: number }>(
      `select (select count(*)::int from public.categories c where c.slug like 'vol-%' and c.parent_id is null and c.is_active) as top,
              (select count(*)::int from public.categories c join public.categories pc on pc.id = c.parent_id
                where c.slug like 'vol-%' and pc.slug like 'vol-%' and c.is_active and pc.is_active) as sub`,
    );
    expect(r).toEqual({ top: 8, sub: 16 });
  });

  it('§6.2 every vol- product has an active image that is a committed fixtures/<name>.svg', async () => {
    const r = await one<{ missing: number; bad: number }>(
      `select (select count(*)::int from public.products p where p.slug like 'vol-%'
                 and not exists (select 1 from public.product_images i where i.product_id = p.id and i.is_active)) as missing,
              (select count(*)::int from public.product_images i join public.products p on p.id = i.product_id
                where p.slug like 'vol-%' and i.storage_path::text !~ '^fixtures/[a-z0-9-]+\\.svg$') as bad`,
    );
    expect(r).toEqual({ missing: 0, bad: 0 });
  });

  it('§6.2 stock went through the ledger: stock_ledger_drift() returns 0 rows, every VOL- variant with stock has a receive', async () => {
    const drift = await owner.query('select * from public.stock_ledger_drift()');
    expect(drift.rows).toEqual([]);
    const r = await one<{ unreceived: number }>(
      `select count(*)::int as unreceived from public.inventory_levels il join public.product_variants v on v.id = il.variant_id
        where v.sku like 'VOL-%' and il.on_hand > 0
          and not exists (select 1 from public.stock_movements m where m.variant_id = v.id and m.movement_type = 'receive')`,
    );
    expect(r.unreceived).toBe(0);
  });

  it('§6.2 about 10 % of VOL- variants are out of stock and about 10 % low (5–15 % each)', async () => {
    const r = await one<{ total: number; oos: number; low: number }>(
      `select count(*)::int as total,
              count(*) filter (where il.on_hand - il.reserved <= 0)::int as oos,
              count(*) filter (where il.on_hand - il.reserved > 0 and il.on_hand - il.reserved <= v.low_stock_threshold)::int as low
         from public.product_variants v join public.inventory_levels il on il.variant_id = v.id
        where v.sku like 'VOL-%' and v.is_active`,
    );
    expect(r.total).toBeGreaterThan(0);
    for (const [name, n] of [['out of stock', r.oos], ['low stock', r.low]] as const) {
      expect(n / r.total, name).toBeGreaterThanOrEqual(0.05);
      expect(n / r.total, name).toBeLessThanOrEqual(0.15);
    }
  });

  it('§6.2 names come from a word list (realistic trigram search): at least 500 distinct product names', async () => {
    const r = await one<{ names: number }>(`select count(distinct name)::int as names from public.products where slug like 'vol-%'`);
    expect(r.names).toBeGreaterThanOrEqual(500);
  });
});
