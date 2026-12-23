// 03b step 24 — stock operations and bulk price speed gate (spec AC-35; Part C §2 AC-35 row; plan step 24).
// Tester-owned so the budgets cannot be loosened by the builder. A missed budget is `Blocked - needs architect`
// (no budget change); the builder only fixes SQL or pages.
// @writes: on the LOCAL throwaway perf stack only. Makes sure the 02 volume seed (~5 000 variants) is loaded, signs up
// one perf-only store_admin (`e2e-perf-<run>-store-admin@sannidhi.test`), and seeds, per run, two new INACTIVE
// categories (`perf3b-<run>-…`, so the storefront and the low-stock list never show them):
//   stock   one variant HIST with exactly 5 000 movements (4 750 receipts through `private.receive_stock_core` as
//           postgres + 250 `count_correction` adjusts through `adjust_stock` as the store_admin) and one variant ADJ
//           (on hand 100) for the adjust timing;
//   bulk    250 products × 2 variants = exactly 500 variants (invented names, prices ₹100–₹2 599, MRP = price on
//           every third variant, else above it), the bulk price selection.
// Every connection is host-guarded: DB_URL via tests/fixtures/pg-local (127.0.0.1/localhost), the app via
// perfBaseUrl, the Supabase Auth URL via tests/fixtures/perf-admin. Run by `npm run test:perf` (CI `perf`), never
// hosted. Zero growth on dev holds by construction (nothing here can reach a hosted host).
//
// Method (AC-35; 03a `admin-speed.test.ts`): functions are called as the store_admin (role authenticated + JWT sub),
// 5 warm-ups then 50 `explain (analyze, format json)` runs; the server's "Execution Time" is the sample;
// nearest-rank p95. Pages: `next start`, store_admin session cookie, 5 warm-ups then 50 sequential GETs; TTFB is the
// sample. Budgets (p95):
//   adjust_stock                          ≤   50 ms (alternating +1 / −1 `count_correction`, fresh key each call,
//                                                     p_expected_on_hand null, so on hand stays stable)
//   admin_stock_history × 3 (5 000 rows)  ≤  150 ms (no filter · type {adjust} · 7-day IST range)
//   admin_low_stock × 3                   ≤  150 ms (limit 25 · limit 1 · p_status out_of_stock)
//   bulk_price_preview (500 variants)     ≤  500 ms (+10 % with MRP, the rule the page previews)
//   bulk_price_apply (500 changed)        ≤ 2 000 ms EACH of 5 runs (wall clock incl. commit; alternating +10 % / −10 %
//                                                     with MRP ticked) and exactly 500 audit entries with one batch_id
//                                                     per run, 0 other audit rows; any "No change" row fails the run
//   pages /admin, /admin/inventory/low-stock, the HIST history page  ≤ 500 ms TTFB
//   /admin/catalogue/prices with the 500-row preview in the URL          ≤ 1 500 ms TTFB
// Every case must return rows / show its data, so no case can pass by doing no work.
// The seed analyzes public.stock_movements only, never public.products / public.product_variants (02 AC-30 reads
// their last_analyze).
// Evidence: test-results/perf/stock-ops-perf.json {commit, runner, method, budgets, seed, results[…]}.
//
// Builder contract: none beyond the shipped code. The CI `perf` job keeps exporting DB_URL, NEXT_PUBLIC_SUPABASE_URL
// and NEXT_PUBLIC_SUPABASE_ANON_KEY (local demo values) and runs `next start` before `npm run test:perf`; ci.yml
// `perf-filter` already lists src/app/admin/{catalogue,inventory}/**, src/server/services/{admin-*,stock*} and
// supabase/** (no workflow change). Page markers the test reads (all shipped): `/admin` card title "Stock to check";
// low-stock rows show their SKU; history summary "Showing 1–25 of {total} changes"; the preview has one
// `id="include-{variantId}"` checkbox per row.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVolumeSeed, nearestRank, PERF_DIR, perfBaseUrl, SAMPLES, WARMUPS } from '../fixtures/perf';
import { connectAsUser, executionMs, localSupabase, signUpPerfUser } from '../fixtures/perf-admin';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

export const BUDGET = {
  adjustMs: 50,
  historyMs: 150,
  lowStockMs: 150,
  previewMs: 500,
  applyRunMs: 2_000,
  pageMs: 500,
  pricesPageMs: 1_500,
} as const;
export const HISTORY_MOVEMENTS = 5_000;
export const HISTORY_ADJUSTS = 250;
export const BULK_VARIANTS = 500;
export const APPLY_RUNS = 5;
const STOCK_OPS_PERF_JSON = join(PERF_DIR, 'stock-ops-perf.json');

type Result = {
  kind: 'function' | 'page' | 'apply';
  target: string;
  case: string;
  n: number;
  p50: number;
  p95: number;
  max: number;
  budgetMs: number;
  pass: boolean;
};

let owner: PgClient;
let sa: PgClient;
let base = '';
let cookieHeader = '';
const run = runId();
const RUN = run.toUpperCase();
const seed = { stockCategoryId: '', bulkCategoryId: '', histId: '', adjId: '', bulkIds: [] as string[], seedMs: 0 };
const results: Result[] = [];

const round = (n: number) => Math.round(n * 10) / 10;
function summarise(kind: Result['kind'], target: string, key: string, samples: number[], budgetMs: number): Result {
  const p95 = round(nearestRank(samples, 0.95));
  return {
    kind,
    target,
    case: key,
    n: samples.length,
    p50: round(nearestRank(samples, 0.5)),
    p95,
    max: round(Math.max(...samples)),
    budgetMs,
    pass: p95 <= budgetMs,
  };
}

async function timeFunction(sqlFor: (i: number) => string): Promise<number[]> {
  for (let i = 0; i < WARMUPS; i++) await executionMs(sa, sqlFor(i));
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) samples.push(await executionMs(sa, sqlFor(WARMUPS + i)));
  return samples;
}

async function timedPage(path: string): Promise<{ status: number; ttfbMs: number; body: string }> {
  const t0 = performance.now();
  const res = await fetch(`${base}${path}`, { redirect: 'manual', headers: { cookie: cookieHeader, 'cache-control': 'no-cache' } });
  const ttfbMs = performance.now() - t0;
  return { status: res.status, ttfbMs, body: await res.text() };
}

async function timePage(path: string): Promise<number[]> {
  for (let i = 0; i < WARMUPS; i++) {
    const r = await timedPage(path);
    if (r.status !== 200) throw new Error(`${path}: warm-up ${i + 1} returned HTTP ${r.status}`);
  }
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const r = await timedPage(path);
    if (r.status !== 200) throw new Error(`${path}: sample ${i + 1} returned HTTP ${r.status}`);
    samples.push(r.ttfbMs);
  }
  return samples;
}

// ---- SQL of each case (literals through escapeLiteral; ids are uuids generated or read here) ----
const lit = (s: string) => sa.escapeLiteral(s);

/** IST calendar day (YYYY-MM-DD) of `d` shifted by `days`. */
function istDay(d: Date, days: number): string {
  const ist = new Date(d.getTime() + 330 * 60_000 + days * 86_400_000);
  return ist.toISOString().slice(0, 10);
}
/** 7-day range ending today (IST): from = today − 6 days 00:00 IST, to = tomorrow 00:00 IST (exclusive), as the page sends. */
function sevenDayRange(now = new Date()): { from: string; to: string } {
  return { from: `${istDay(now, -6)}T00:00:00+05:30`, to: `${istDay(now, 1)}T00:00:00+05:30` };
}

type HistCase = 'none' | 'type' | 'range';
const HIST_CASES: readonly HistCase[] = ['none', 'type', 'range'];
const HIST_LABEL: Record<HistCase, string> = { none: 'no filter', type: 'type {adjust}', range: '7-day IST range' };
function historySql(key: HistCase): string {
  const types = key === 'type' ? `array['adjust']::public.stock_movement_type[]` : 'null';
  const r = sevenDayRange();
  const from = key === 'range' ? `${lit(r.from)}::timestamptz` : 'null';
  const to = key === 'range' ? `${lit(r.to)}::timestamptz` : 'null';
  return `select * from public.admin_stock_history(${lit(seed.histId)}::uuid, ${types}, ${from}, ${to}, 25, 0)`;
}

type LowCase = 'limit25' | 'limit1' | 'out';
const LOW_CASES: readonly LowCase[] = ['limit25', 'limit1', 'out'];
const LOW_LABEL: Record<LowCase, string> = { limit25: 'limit 25', limit1: 'limit 1 (card and sub-nav count)', out: 'p_status out_of_stock' };
function lowStockSql(key: LowCase): string {
  if (key === 'limit1') return 'select * from public.admin_low_stock(null, 1, 0)';
  if (key === 'out') return `select * from public.admin_low_stock('out_of_stock'::public.stock_status, 25, 0)`;
  return 'select * from public.admin_low_stock(null, 25, 0)';
}

/** The rule the prices page previews: +10 % (1 000 bp) with MRP. */
const previewSql = () => `select * from public.bulk_price_preview(null, ${lit(seed.bulkCategoryId)}::uuid, null, 'percent', 1000, true)`;
const PRICES_PAGE = () => `/admin/catalogue/prices?category=${seed.bulkCategoryId}&mode=percent&direction=up&value=10&mrp=1`;
const HISTORY_PAGE = () => `/admin/inventory/variants/${seed.histId}/history`;

function adjustSql(i: number): string {
  // even → +1, odd → −1: on hand stays at 100 or 101; a fresh key per call (never a replay)
  const delta = i % 2 === 0 ? 1 : -1;
  return `select * from public.adjust_stock(${lit(seed.adjId)}::uuid, ${delta}, 'count_correction', null, null, ${lit(`perf3b-${run}-adj-${i}`)})`;
}

const enIN = new Intl.NumberFormat('en-IN');
const htmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

// ---- seed (owner + the store_admin; new inactive categories per run) ----
async function seedStockOps(): Promise<void> {
  const t0 = performance.now();
  await owner.query('begin');
  try {
    seed.stockCategoryId = randomUUID();
    seed.bulkCategoryId = randomUUID();
    await owner.query(
      `insert into public.categories (id, slug, name, sort_order, is_active)
       values ($1, $3, $4, 9100, false), ($2, $5, $6, 9101, false)`,
      [seed.stockCategoryId, seed.bulkCategoryId, `perf3b-${run}-stock`, `Perf3b ${run} Stock`, `perf3b-${run}-bulk`, `Perf3b ${run} Bulk`],
    );
    const stockProduct = randomUUID();
    await owner.query(
      `insert into public.products (id, category_id, slug, name, description, specifications, sort_order, is_active)
       values ($1, $2, $3, $4, 'Invented perf product. Not for sale.', '[]'::jsonb, 0, false)`,
      [stockProduct, seed.stockCategoryId, `perf3b-${run}-stock`, `Perf3b ${run} Stock Lamp`],
    );
    seed.histId = randomUUID();
    seed.adjId = randomUUID();
    await owner.query(
      `insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       values ($1, $3, $4, 'History', 50000, 60000, 5, 10, false), ($2, $3, $5, 'Adjust', 50000, 60000, 5, 20, false)`,
      [seed.histId, seed.adjId, stockProduct, `PERF3B-${RUN}-HIST`, `PERF3B-${RUN}-ADJ`],
    );
    // 4 750 receipts on HIST through the 02 receive core (as postgres, actor null), 100 on ADJ
    await owner.query(
      `select count(*) from generate_series(1, $2::int) g,
         lateral private.receive_stock_core($1::uuid, 1 + g % 20, 'Perf receipt', 'seed:perf3b', 'perf3b-' || $3 || '-r-' || g)`,
      [seed.histId, HISTORY_MOVEMENTS - HISTORY_ADJUSTS, run],
    );
    await owner.query(`select * from private.receive_stock_core($1::uuid, 100, 'Perf receipt', 'seed:perf3b', $2)`, [seed.adjId, `perf3b-${run}-adj-seed`]);

    // 500 bulk variants: 250 products × Small / Large, prices in whole paise like the volume seed
    await owner.query(
      `insert into public.products (id, category_id, slug, name, description, specifications, sort_order, is_active)
       select gen_random_uuid(), $1, 'perf3b-' || $2 || '-b-' || lpad(g::text, 3, '0'), 'Perf3b ' || $2 || ' Bulk Item ' || lpad(g::text, 3, '0'),
              'Invented perf product. Not for sale.', '[]'::jsonb, g, false
       from generate_series(1, $3::int) g`,
      [seed.bulkCategoryId, run, BULK_VARIANTS / 2],
    );
    await owner.query(
      `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       select p.id, 'PERF3B-' || $2 || '-B' || lpad(p.sort_order::text, 3, '0') || '-' || s.code, s.label,
              (10000 + (p.sort_order * 997 + s.k * 131) % 250000)::bigint,
              case when (p.sort_order + s.k) % 3 = 0 then (10000 + (p.sort_order * 997 + s.k * 131) % 250000)::bigint
                   else (10000 + (p.sort_order * 997 + s.k * 131) % 250000)::bigint * 120 / 100 end,
              5, s.k * 10, false
       from public.products p
       cross join (values (1, 'S', 'Small'), (2, 'L', 'Large')) as s(k, code, label)
       where p.category_id = $1`,
      [seed.bulkCategoryId, RUN],
    );
    await owner.query('commit');
  } catch (e) {
    await owner.query('rollback');
    throw e;
  }
  // 250 adjusts on HIST as the store_admin (the real path, SKU already locked by the receipts); one statement
  await sa.query(
    `select count(*) from generate_series(1, $2::int) g,
       lateral public.adjust_stock($1::uuid, case when g % 2 = 0 then -1 else 1 end, 'count_correction', 'Perf count check', null,
                                   'perf3b-' || $3 || '-h-' || g)`,
    [seed.histId, HISTORY_ADJUSTS, run],
  );
  seed.bulkIds = (
    await owner.query<{ id: string }>(
      `select pv.id from public.product_variants pv join public.products p on p.id = pv.product_id where p.category_id = $1 order by pv.id`,
      [seed.bulkCategoryId],
    )
  ).rows.map((r) => r.id);
  // Only the ledger is analyzed here. Never `analyze` public.products or public.product_variants: the approved 02
  // test (volume-seed.test.ts AC-30) checks their last_analyze falls inside the volume seed run, and this file runs
  // after the shared seed. The 500 bulk variants (~10 % of the table) are found through the category / product_id
  // indexes and autovacuum may refresh their stats (last_autoanalyze, not last_analyze).
  await owner.query('analyze public.stock_movements');
  seed.seedMs = Math.round(performance.now() - t0);
}

beforeAll(async () => {
  localDbUrl();
  base = perfBaseUrl();
  localSupabase();
  owner = await connectOwner();
  await ensureVolumeSeed(owner);
  const session = await signUpPerfUser(run, 'store-admin');
  cookieHeader = session.cookie;
  await owner.query(`insert into public.staff_roles (user_id, role) values ($1, 'store_admin')`, [session.userId]);
  sa = await connectAsUser(session.userId);
  await seedStockOps();
}, 300_000);

afterAll(async () => {
  mkdirSync(PERF_DIR, { recursive: true });
  writeFileSync(
    STOCK_OPS_PERF_JSON,
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA ?? null,
        runner: process.env.RUNNER_NAME ?? process.env.HOSTNAME ?? null,
        measuredAt: new Date().toISOString(),
        method: `functions: explain analyze Execution Time as store_admin; apply: wall clock incl. commit, ${APPLY_RUNS} runs; pages: TTFB with a store_admin session; ${WARMUPS} warm-ups, ${SAMPLES} sequential samples, nearest-rank p95`,
        budgets: BUDGET,
        seed: { run, historyMovements: HISTORY_MOVEMENTS, bulkVariants: BULK_VARIANTS, seedMs: seed.seedMs },
        results,
      },
      null,
      2,
    ),
  );
  await closeAll([sa, owner].filter(Boolean));
});

describe('stock ops speed @writes (AC-35: throwaway volume stack only)', () => {
  it('AC-35 the seed is what the budgets assume: HIST has 5 000 movements (250 adjusts), the bulk category 500 variants, drift 0', async () => {
    const counts = (
      await owner.query<{ all: number; adjusts: number }>(
        `select count(*)::int as all, count(*) filter (where movement_type = 'adjust')::int as adjusts
         from public.stock_movements where variant_id = $1`,
        [seed.histId],
      )
    ).rows[0];
    expect(counts).toEqual({ all: HISTORY_MOVEMENTS, adjusts: HISTORY_ADJUSTS });
    expect(seed.bulkIds).toHaveLength(BULK_VARIANTS);
    expect((await owner.query('select * from public.stock_ledger_drift()')).rows).toEqual([]);
  });

  it('AC-35 every function case does real work as store_admin (rows returned, filters narrow)', async () => {
    const hist = async (k: HistCase) => (await sa.query<{ total_count: string }>(historySql(k))).rows;
    const none = await hist('none');
    expect(none).toHaveLength(25);
    expect(Number(none[0].total_count)).toBe(HISTORY_MOVEMENTS);
    const type = await hist('type');
    expect(type).toHaveLength(25);
    expect(Number(type[0].total_count), 'type {adjust} narrows to the 250 adjusts').toBe(HISTORY_ADJUSTS);
    const range = await hist('range');
    expect(range, 'the 7-day range covers today, so it returns rows').toHaveLength(25);

    for (const k of LOW_CASES) {
      const rows = (await sa.query<{ stock_status: string }>(lowStockSql(k))).rows;
      expect(rows.length, `admin_low_stock ${LOW_LABEL[k]}`).toBeGreaterThan(0);
      if (k === 'limit1') expect(rows).toHaveLength(1);
      if (k === 'out') expect(rows.every((r) => r.stock_status === 'out_of_stock')).toBe(true);
    }

    const preview = (
      await sa.query<{ variant_id: string; changed: boolean; error_code: string | null; total_count: string }>(previewSql())
    ).rows;
    expect(preview).toHaveLength(BULK_VARIANTS);
    expect(Number(preview[0].total_count)).toBe(BULK_VARIANTS);
    expect(preview.filter((r) => r.error_code !== null), 'no row breaks a price rule').toEqual([]);
    expect(preview.every((r) => r.changed), 'every row changes under +10 % (no "No change" row)').toBe(true);

    const adj = (await sa.query<{ on_hand: number; replayed: boolean }>(adjustSql(-2))).rows;
    expect(adj).toHaveLength(1);
    expect(adj[0].replayed).toBe(false);
    await sa.query(adjustSql(-1)); // back to the seeded on hand
  });

  it(`AC-35 adjust_stock (±1 count_correction, fresh key): p95 ≤ ${BUDGET.adjustMs} ms in the database`, async () => {
    const before = Number((await owner.query<{ n: string }>('select count(*) as n from public.stock_movements where variant_id = $1', [seed.adjId])).rows[0].n);
    const samples = await timeFunction(adjustSql);
    const r = summarise('function', 'adjust_stock', '±1 count_correction', samples, BUDGET.adjustMs);
    results.push(r);
    const after = Number((await owner.query<{ n: string }>('select count(*) as n from public.stock_movements where variant_id = $1', [seed.adjId])).rows[0].n);
    expect(after - before, 'each timed call wrote one ledger row (none was a replay or a refusal)').toBe(WARMUPS + SAMPLES);
    expect(r.p95, `adjust_stock: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.adjustMs);
  });

  it.each(HIST_CASES.map((k) => [k, HIST_LABEL[k]] as const))(
    `AC-35 admin_stock_history %s (%s) on 5 000 movements: p95 ≤ ${BUDGET.historyMs} ms`,
    async (key) => {
      const samples = await timeFunction(() => historySql(key));
      const r = summarise('function', 'admin_stock_history', HIST_LABEL[key], samples, BUDGET.historyMs);
      results.push(r);
      expect(r.p95, `admin_stock_history ${HIST_LABEL[key]}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.historyMs);
    },
  );

  it.each(LOW_CASES.map((k) => [k, LOW_LABEL[k]] as const))(`AC-35 admin_low_stock %s (%s): p95 ≤ ${BUDGET.lowStockMs} ms`, async (key) => {
    const samples = await timeFunction(() => lowStockSql(key));
    const r = summarise('function', 'admin_low_stock', LOW_LABEL[key], samples, BUDGET.lowStockMs);
    results.push(r);
    expect(r.p95, `admin_low_stock ${LOW_LABEL[key]}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.lowStockMs);
  });

  it(`AC-35 bulk_price_preview over a 500-variant selection (+10 % with MRP): p95 ≤ ${BUDGET.previewMs} ms`, async () => {
    const samples = await timeFunction(previewSql);
    const r = summarise('function', 'bulk_price_preview', '500 variants, +10 % with MRP', samples, BUDGET.previewMs);
    results.push(r);
    expect(r.p95, `bulk_price_preview: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.previewMs);
  });

  it('AC-35 pages show their data as store_admin (no redirect, the rows are in the HTML)', async () => {
    const low = (await sa.query<{ sku: string; out_count: string }>(lowStockSql('limit25'))).rows;
    const home = await timedPage('/admin');
    expect(home.status, '/admin (a redirect means the session cookie was not accepted)').toBe(200);
    expect(home.body).toContain('Stock to check');
    const out = Number(low[0].out_count);
    expect(
      home.body.includes(`${out} out of stock`) || home.body.includes(`${enIN.format(out)} out of stock`),
      `/admin card shows ${out} out of stock`,
    ).toBe(true);

    const lowPage = await timedPage('/admin/inventory/low-stock');
    expect(lowPage.status).toBe(200);
    expect(lowPage.body, `/admin/inventory/low-stock shows ${low[0].sku}`).toContain(htmlText(low[0].sku));

    const hist = await timedPage(HISTORY_PAGE());
    expect(hist.status).toBe(200);
    expect(hist.body, 'history page summary names the 5 000 movements').toMatch(new RegExp(`Showing 1–25 of (${HISTORY_MOVEMENTS}|${enIN.format(HISTORY_MOVEMENTS)}) changes`));

    const prices = await timedPage(PRICES_PAGE());
    expect(prices.status).toBe(200);
    const missing = seed.bulkIds.filter((id) => !prices.body.includes(`id="include-${id}"`));
    expect(missing, 'the 500-row preview renders one include checkbox per variant on the server').toEqual([]);
  });

  for (const [path, label] of [
    ['/admin', '/admin (Stock to check card)'],
    ['/admin/inventory/low-stock', '/admin/inventory/low-stock'],
    ['history', 'history page of the 5 000-movement variant'],
  ] as const) {
    it(`AC-35 ${label}: TTFB p95 ≤ ${BUDGET.pageMs} ms`, async () => {
      const p = path === 'history' ? HISTORY_PAGE() : path;
      const samples = await timePage(p);
      const r = summarise('page', path === 'history' ? '/admin/inventory/variants/[id]/history' : path, 'store_admin session', samples, BUDGET.pageMs);
      results.push(r);
      expect(r.p95, `${label}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.pageMs);
    });
  }

  it(`AC-35 /admin/catalogue/prices with a 500-row preview: TTFB p95 ≤ ${BUDGET.pricesPageMs} ms`, async () => {
    const samples = await timePage(PRICES_PAGE());
    const r = summarise('page', '/admin/catalogue/prices', '500-row preview (+10 % with MRP)', samples, BUDGET.pricesPageMs);
    results.push(r);
    expect(r.p95, `/admin/catalogue/prices 500 rows: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.pricesPageMs);
  });

  // Last: changes the bulk variants' prices (the preview and page cases above measured the seeded prices).
  it(`AC-35 bulk_price_apply of 500 changed variants: each of ${APPLY_RUNS} runs (±10 % with MRP) ≤ ${BUDGET.applyRunMs} ms, 500 audit entries, one batch_id`, async () => {
    const samples: number[] = [];
    for (let i = 0; i < APPLY_RUNS; i++) {
      const value = i % 2 === 0 ? 1000 : -1000;
      const current = (
        await owner.query<{ id: string; price_paise: string; mrp_paise: string }>(
          'select id, price_paise, mrp_paise from public.product_variants where id = any($1::uuid[]) order by id',
          [seed.bulkIds],
        )
      ).rows;
      expect(current).toHaveLength(BULK_VARIANTS);
      const batchId = randomUUID();
      const auditBefore = Number((await owner.query<{ n: string }>('select count(*) as n from public.audit_log')).rows[0].n);

      const t0 = performance.now();
      const { rows } = await sa.query<{ changed: boolean; replayed: boolean }>(
        'select * from public.bulk_price_apply($1, $2, true, $3::uuid[], $4::bigint[], $5::bigint[], $6::uuid)',
        ['percent', value, current.map((c) => c.id), current.map((c) => c.price_paise), current.map((c) => c.mrp_paise), batchId],
      );
      const ms = performance.now() - t0;
      samples.push(ms);

      expect(rows, `run ${i + 1}`).toHaveLength(BULK_VARIANTS);
      expect(rows.filter((r) => !r.changed), `run ${i + 1}: every row changes (no "No change" row)`).toEqual([]);
      expect(rows.some((r) => r.replayed), `run ${i + 1}: not a replay`).toBe(false);
      const audit = (
        await owner.query<{ n: number; variants: number }>(
          `select count(*)::int as n, count(distinct entity_id)::int as variants
           from public.audit_log where details ->> 'batch_id' = $1`,
          [batchId],
        )
      ).rows[0];
      expect(audit, `run ${i + 1}: one audit entry per changed variant under one batch_id`).toEqual({ n: BULK_VARIANTS, variants: BULK_VARIANTS });
      const auditAfter = Number((await owner.query<{ n: string }>('select count(*) as n from public.audit_log')).rows[0].n);
      expect(auditAfter - auditBefore, `run ${i + 1}: no audit row outside the batch`).toBe(BULK_VARIANTS);
      expect(round(ms), `run ${i + 1} (${value > 0 ? '+' : '−'}10 %): ${round(ms)} ms`).toBeLessThanOrEqual(BUDGET.applyRunMs);
    }
    results.push(summarise('apply', 'bulk_price_apply', `${APPLY_RUNS} runs × 500 variants, ±10 % with MRP (each ≤ budget)`, samples, BUDGET.applyRunMs));
  });
});
