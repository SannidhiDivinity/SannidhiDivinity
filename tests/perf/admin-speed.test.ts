// 03a step 22 — admin speed gate (spec AC-32, C20; Part C §2 AC-32 row, §7 gap 1). Tester-owned so the budgets
// cannot be loosened by the builder; if a page misses 500 ms the step is `Blocked - needs architect` (no budget
// change, plan step 22).
// @writes: makes sure the 02 volume seed is loaded and signs up one perf-only store_admin
// (`e2e-perf-<run>-store-admin@sannidhi.test`) on the LOCAL stack. Every connection is host-guarded: DB_URL through
// tests/fixtures/pg-local (127.0.0.1/localhost only), the app through perfBaseUrl (local only) and the Supabase
// Auth URL refused unless 127.0.0.1/localhost. Run by `npm run test:perf` (CI `perf` job), never hosted.
//
// Method (AC-32):
//   functions  `admin_products` and `admin_stock_variants`, called as that store_admin (role authenticated + JWT sub,
//              like PostgREST), 5 warm-ups then 50 `explain (analyze, format json)` runs; the server's
//              "Execution Time" is the sample; nearest-rank p95 ≤ 150 ms each.
//   pages      `/admin/catalogue` and `/admin/inventory` on `next start`, store_admin session cookie, 5 warm-ups then
//              50 sequential GETs; TTFB is the sample (02 C14); nearest-rank p95 ≤ 500 ms each.
//   cases      no filter · `q` = a substring from inside a volume product name word · `q` = a volume SKU prefix ·
//              stock filter `low_stock` (same four on each function and page, C20). Terms are picked from the volume
//              data at run time; each case must return rows (the page must show the function's first row), so a
//              case can never pass by doing no work.
// Session (Part C §7 gap 1, adapted so the perf job needs no service key): a fresh user signs up with email +
// password through local GoTrue (`enable_confirmations = false` in supabase/config.toml returns a session at once),
// @supabase/ssr writes the session cookies exactly as the app reads them, then the owner connection grants
// store_admin (roles are read from Postgres per request, 01 AC-13).
// Evidence: test-results/perf/admin-perf.json {commit, runner, method, budgets, results[kind, target, case, …]}.
//
// Builder contract: the CI `perf` job keeps exporting DB_URL, NEXT_PUBLIC_SUPABASE_URL and
// NEXT_PUBLIC_SUPABASE_ANON_KEY (local demo values) and runs `next start` before `npm run test:perf`; no change needed.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServerClient } from '@supabase/ssr';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVolumeSeed, nearestRank, PERF_DIR, perfBaseUrl, SAMPLES, WARMUPS } from '../fixtures/perf';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

export const FUNCTION_P95_BUDGET_MS = 150;
export const PAGE_P95_BUDGET_MS = 500;
const ADMIN_PERF_JSON = join(PERF_DIR, 'admin-perf.json');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

type CaseKey = 'none' | 'name' | 'sku' | 'stock';
const CASES: readonly CaseKey[] = ['none', 'name', 'sku', 'stock'];
const CASE_LABEL: Record<CaseKey, string> = {
  none: 'no filter',
  name: 'q = name substring',
  sku: 'q = SKU prefix',
  stock: 'stock = low_stock',
};

type AdminPerfResult = {
  kind: 'function' | 'page';
  target: string;
  case: CaseKey;
  detail: string;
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
const terms: { name: string; sku: string } = { name: '', sku: '' };
const results: AdminPerfResult[] = [];

function localSupabase(): { url: string; anon: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url) throw new Error('admin perf: NEXT_PUBLIC_SUPABASE_URL is not set');
  if (!anon) throw new Error('admin perf: NEXT_PUBLIC_SUPABASE_ANON_KEY is not set');
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) throw new Error(`admin perf: refusing non-local Supabase host "${host}" (only 127.0.0.1/localhost)`);
  return { url, anon };
}

/** Signs up a perf-only user through local GoTrue; returns its id and the app's auth cookies as a Cookie header. */
async function signUpStoreAdmin(run: string): Promise<{ userId: string; cookie: string }> {
  const { url, anon } = localSupabase();
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const email = `e2e-perf-${run}-store-admin@sannidhi.test`;
  // Random per run, never stored or logged; the user exists only on this throwaway stack.
  const password = `Pf-${randomBytes(18).toString('base64url')}`;
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw new Error(`admin perf: sign-up failed: ${error.message}`);
  if (!data.user || !data.session) throw new Error('admin perf: sign-up returned no session (are email confirmations off locally?)');
  if (jar.size === 0) throw new Error('admin perf: no auth cookie was written');
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  return { userId: data.user.id, cookie };
}

async function connectAs(userId: string): Promise<PgClient> {
  const client = await connectOwner();
  await client.query(`select set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
  ]);
  await client.query('set role authenticated');
  return client;
}

/** SQL call of one admin read function for a case (literals escaped by the driver, no string building of input). */
function functionCall(fn: 'admin_products' | 'admin_stock_variants', key: CaseKey): string {
  const lit = (s: string) => sa.escapeLiteral(s);
  const q = key === 'name' ? lit(terms.name) : key === 'sku' ? lit(terms.sku) : 'null';
  const stock = key === 'stock' ? `'low_stock'::public.stock_status` : 'null';
  return fn === 'admin_products'
    ? `select * from public.admin_products(${q}, null, null, ${stock}, 25, 0)`
    : `select * from public.admin_stock_variants(${q}, ${stock}, 25, 0)`;
}

function pageUrl(path: '/admin/catalogue' | '/admin/inventory', key: CaseKey): string {
  const p = new URLSearchParams();
  if (key === 'name') p.set('q', terms.name);
  if (key === 'sku') p.set('q', terms.sku);
  if (key === 'stock') p.set('stock', 'low_stock');
  const s = p.toString();
  return `${base}${path}${s ? `?${s}` : ''}`;
}

async function executionMs(sql: string): Promise<number> {
  const { rows } = await sa.query<{ 'QUERY PLAN': { 'Execution Time': number }[] }>(`explain (analyze, format json) ${sql}`);
  const ms = rows[0]?.['QUERY PLAN']?.[0]?.['Execution Time'];
  if (typeof ms !== 'number') throw new Error(`admin perf: no Execution Time for ${sql}`);
  return ms;
}

async function timedPage(url: string): Promise<{ status: number; ttfbMs: number; body: string }> {
  const t0 = performance.now();
  const res = await fetch(url, { redirect: 'manual', headers: { cookie: cookieHeader, 'cache-control': 'no-cache' } });
  const ttfbMs = performance.now() - t0;
  return { status: res.status, ttfbMs, body: await res.text() };
}

const round = (n: number) => Math.round(n * 10) / 10;
function summarise(kind: AdminPerfResult['kind'], target: string, key: CaseKey, detail: string, samples: number[], budgetMs: number): AdminPerfResult {
  const p95 = round(nearestRank(samples, 0.95));
  return {
    kind,
    target,
    case: key,
    detail,
    n: samples.length,
    p50: round(nearestRank(samples, 0.5)),
    p95,
    max: round(Math.max(...samples)),
    budgetMs,
    pass: p95 <= budgetMs,
  };
}

const htmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

beforeAll(async () => {
  localDbUrl();
  base = perfBaseUrl();
  localSupabase();
  owner = await connectOwner();
  await ensureVolumeSeed(owner);

  // Terms from the volume data: a 4-letter run from inside the longest word of a vol- product name (a substring,
  // not a prefix) and a VOL- SKU minus its last two characters (a prefix that matches more than one SKU).
  const product = (
    await owner.query<{ name: string }>(`select name from public.products where slug like 'vol-%' order by slug limit 1`)
  ).rows[0];
  if (!product) throw new Error('admin perf: no vol- product; is the volume seed loaded?');
  const word = product.name
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length >= 6)
    .sort((a, b) => b.length - a.length)[0];
  if (!word) throw new Error(`admin perf: no word of ≥ 6 letters in "${product.name}"`);
  terms.name = word.slice(1, 5).toLowerCase();
  const sku = (
    await owner.query<{ sku: string }>(`select sku from public.product_variants where sku like 'VOL-%' order by sku limit 1`)
  ).rows[0]?.sku;
  if (!sku) throw new Error('admin perf: no VOL- variant');
  terms.sku = sku.slice(0, Math.max(4, sku.length - 2));

  const run = runId();
  const session = await signUpStoreAdmin(run);
  cookieHeader = session.cookie;
  await owner.query(`insert into public.staff_roles (user_id, role) values ($1, 'store_admin')`, [session.userId]);
  sa = await connectAs(session.userId);
}, 300_000);

afterAll(async () => {
  mkdirSync(PERF_DIR, { recursive: true });
  writeFileSync(
    ADMIN_PERF_JSON,
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA ?? null,
        runner: process.env.RUNNER_NAME ?? process.env.HOSTNAME ?? null,
        measuredAt: new Date().toISOString(),
        method: `functions: explain analyze Execution Time as store_admin; pages: TTFB with a store_admin session; ${WARMUPS} warm-ups, ${SAMPLES} sequential samples, nearest-rank p95`,
        budgets: { functionP95Ms: FUNCTION_P95_BUDGET_MS, pageP95Ms: PAGE_P95_BUDGET_MS },
        terms,
        results,
      },
      null,
      2,
    ),
  );
  await closeAll([sa, owner].filter(Boolean));
});

describe('admin speed @writes (AC-32: functions p95 ≤ 150 ms, pages p95 ≤ 500 ms on the volume seed)', () => {
  it('AC-32 every case does real work: each function returns rows as store_admin and each page shows its first row', async () => {
    for (const key of CASES) {
      const products = (await sa.query<{ product_name: string; total_count: string }>(functionCall('admin_products', key))).rows;
      expect(products.length, `admin_products ${CASE_LABEL[key]}`).toBeGreaterThan(0);
      const variants = (await sa.query<{ sku: string }>(functionCall('admin_stock_variants', key))).rows;
      expect(variants.length, `admin_stock_variants ${CASE_LABEL[key]}`).toBeGreaterThan(0);

      const list = await timedPage(pageUrl('/admin/catalogue', key));
      expect(list.status, `/admin/catalogue ${CASE_LABEL[key]} (a redirect means the session cookie was not accepted)`).toBe(200);
      expect(list.body, `/admin/catalogue ${CASE_LABEL[key]} shows "${products[0].product_name}"`).toContain(htmlText(products[0].product_name));
      const inv = await timedPage(pageUrl('/admin/inventory', key));
      expect(inv.status, `/admin/inventory ${CASE_LABEL[key]}`).toBe(200);
      expect(inv.body, `/admin/inventory ${CASE_LABEL[key]} shows ${variants[0].sku}`).toContain(variants[0].sku);
    }
    // the filters really narrow the volume list (the q and stock cases are not the unfiltered query)
    const total = async (key: CaseKey) =>
      Number((await sa.query<{ total_count: string }>(functionCall('admin_products', key))).rows[0]?.total_count ?? 0);
    const all = await total('none');
    for (const key of ['name', 'sku', 'stock'] as const) expect(await total(key), CASE_LABEL[key]).toBeLessThan(all);
  });

  for (const fn of ['admin_products', 'admin_stock_variants'] as const) {
    it.each(CASES.map((k) => [k, CASE_LABEL[k]] as const))(`AC-32 ${fn} %s (%s): p95 ≤ ${FUNCTION_P95_BUDGET_MS} ms in the database`, async (key) => {
      const sql = functionCall(fn, key);
      for (let i = 0; i < WARMUPS; i++) await executionMs(sql);
      const samples: number[] = [];
      for (let i = 0; i < SAMPLES; i++) samples.push(await executionMs(sql));
      const r = summarise('function', fn, key, sql, samples, FUNCTION_P95_BUDGET_MS);
      results.push(r);
      expect(r.n).toBe(SAMPLES);
      expect(r.p95, `${fn} ${CASE_LABEL[key]}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(FUNCTION_P95_BUDGET_MS);
    });
  }

  for (const path of ['/admin/catalogue', '/admin/inventory'] as const) {
    it.each(CASES.map((k) => [k, CASE_LABEL[k]] as const))(`AC-32 C20 ${path} %s (%s): TTFB p95 ≤ ${PAGE_P95_BUDGET_MS} ms`, async (key) => {
      const url = pageUrl(path, key);
      for (let i = 0; i < WARMUPS; i++) {
        const r = await timedPage(url);
        if (r.status !== 200) throw new Error(`${url}: warm-up ${i + 1} returned HTTP ${r.status}`);
      }
      const samples: number[] = [];
      for (let i = 0; i < SAMPLES; i++) {
        const r = await timedPage(url);
        if (r.status !== 200) throw new Error(`${url}: sample ${i + 1} returned HTTP ${r.status}`);
        samples.push(r.ttfbMs);
      }
      const r = summarise('page', path, key, url.slice(base.length), samples, PAGE_P95_BUDGET_MS);
      results.push(r);
      expect(r.n).toBe(SAMPLES);
      expect(r.p95, `${path} ${CASE_LABEL[key]}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(PAGE_P95_BUDGET_MS);
    });
  }
});
