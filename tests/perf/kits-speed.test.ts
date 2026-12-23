// 04a steps 10 and 26 — kit speed gate (spec AC-34; Part C §4; plan steps 10 and 26, P7): database cases (step 10)
// and page TTFB cases (step 26: `/kits`, `/kits/[slug]`, `/poojas`, `/admin/kits`, tier editor ≤ 500 ms; the 03a
// product page of a VOL- product used in kits recorded as information only).
// Tester-owned so the budgets cannot be loosened by the builder. A missed budget is `Blocked - needs architect`
// (no budget change, and the catalogue_kits ordering does not change without Raja); the builder only fixes SQL.
// @writes: on the LOCAL throwaway perf stack only. Makes sure the 02 volume seed is loaded (tests/fixtures/perf.ts),
// then the kit volume (tests/fixtures/perf-kits.ts: 60 poojas in 6 types, 300 kits × 3 tiers × 15 VOL- lines, one
// 40-line save tier), and inserts one perf-only store_admin `e2e-perf-<run>-kits-sa@sannidhi.test` as the owner
// (auth.users row; the 01 trigger makes the profile; staff_roles store_admin). Every connection is host-guarded
// through tests/fixtures/pg-local (127.0.0.1/localhost). Run by `npm run test:perf` (CI `perf`), never hosted.
//
// Method (Part C §4, as 03b `stock-ops-speed.test.ts`): every function is called as that store_admin (role
// authenticated + JWT sub, like PostgREST), 5 warm-ups then 50 `explain (analyze, format json)` runs; the server's
// "Execution Time" is the sample; nearest-rank p95. Budgets (p95):
//   catalogue_kits first page (24) and last page (offset 288)       ≤ 300 ms
//   catalogue_kit (a 3-tier perf kit), catalogue_poojas (24)        ≤ 300 ms
//   admin_kits (25), admin_kit_tiers (3 tiers), admin_kit_price_check (25)  ≤ 300 ms
//   save_kit_tier, 40 lines, alternating two recipes with the token read back after each save  ≤ 150 ms
//   admin_kit_tier_preview, 40 lines, 10 % discount                 ≤ 150 ms
//   pages (step 26; `next start`, 5 warm-ups then 50 sequential GETs, TTFB is the sample, as 03a/03b):
//     /kits, /kits/perf-kit-151, /poojas as a guest (no cookie)       ≤ 500 ms TTFB
//     /admin/kits, the 40-line tier editor of perf-kit-save as a store_admin session  ≤ 500 ms TTFB
//     03a /admin/catalogue/products/<id> of a VOL- product in perf-kit-151 (one admin_kit_usage call added, AC-16):
//       recorded in the evidence with the 500 ms mark, never asserted (Part C §4 "as information")
// Every case must return rows (checked before timing), and every timed save must write (55 kit_tier.updated entries),
// so no case can pass by doing no work. Every page must answer 200 (a redirect means the cookie was refused) and show
// its data in the server HTML before it is timed. The kit seed is timed and recorded (budget 60 s).
// Evidence: test-results/perf/kits-perf.json {commit, runner, method, budgets, seed, results[…]}.
//
// Builder contract: none beyond the shipped §4.2 SQL and the step 15–25 pages. The CI `perf` job already runs on
// `supabase/**`, keeps exporting DB_URL, NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (local demo
// values) and runs `next start` before `npm run test:perf` (as for 03a/03b); ci.yml lists the 04a paths
// (kits-ci.test.ts). Page markers read here (spec Part B): kit cards link to /kits/<slug> (§2 KitCard), pooja cards
// to /poojas/<slug> (§2 PoojaCard); the kit page shows the kit name and "Inclusive of all taxes" (§7.3); /admin/kits
// shows "Showing 1–25 of {n} kits" (§8); the tier editor names every line's SKU ("Quantity for {SKU}", A11Y-15).
// A second perf-only store_admin `e2e-perf-<run>-kits-pages@sannidhi.test` signs up through local GoTrue for the
// session cookie (tests/fixtures/perf-admin signUpPerfUser).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVolumeSeed, nearestRank, PERF_DIR, perfBaseUrl, SAMPLES, WARMUPS } from '../fixtures/perf';
import { connectAsUser, executionMs, localSupabase, signUpPerfUser } from '../fixtures/perf-admin';
import { ensureKitPerfSeed, KIT_SEED_BUDGET_MS, PERF_KITS, SAMPLE_KIT_SLUG, type KitPerfFixture, type SaveLine } from '../fixtures/perf-kits';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

export const BUDGET = { readMs: 300, saveMs: 150, previewMs: 150, pageMs: 500 } as const;
export const LAST_PAGE_OFFSET = 288;
const KITS_PERF_JSON = join(PERF_DIR, 'kits-perf.json');

type Result = {
  kind: 'function' | 'page';
  target: string;
  case: string;
  n: number;
  p50: number;
  p95: number;
  max: number;
  budgetMs: number;
  pass: boolean;
  /** true for the 03a product page: recorded only, never asserted (Part C §4) */
  informational?: boolean;
};

let owner: PgClient;
let sa: PgClient;
let fx: KitPerfFixture;
const run = runId();
const results: Result[] = [];
let base = '';
let cookieHeader = '';
/** A VOL- product whose variant is the first included line of perf-kit-151 Standard (03a page, information only). */
let usageProduct = { id: '', name: '' };

const round = (n: number) => Math.round(n * 10) / 10;
function summarise(target: string, key: string, samples: number[], budgetMs: number, kind: Result['kind'] = 'function'): Result {
  const p95 = round(nearestRank(samples, 0.95));
  return { kind, target, case: key, n: samples.length, p50: round(nearestRank(samples, 0.5)), p95, max: round(Math.max(...samples)), budgetMs, pass: p95 <= budgetMs };
}

// ---- pages (step 26) ----
type Who = 'guest' | 'store_admin';
async function timedPage(path: string, who: Who): Promise<{ status: number; ttfbMs: number; body: string }> {
  const headers: Record<string, string> = { 'cache-control': 'no-cache' };
  if (who === 'store_admin') headers.cookie = cookieHeader;
  const t0 = performance.now();
  const res = await fetch(`${base}${path}`, { redirect: 'manual', headers });
  const ttfbMs = performance.now() - t0;
  return { status: res.status, ttfbMs, body: await res.text() };
}

async function timePage(path: string, who: Who): Promise<number[]> {
  for (let i = 0; i < WARMUPS; i++) {
    const r = await timedPage(path, who);
    if (r.status !== 200) throw new Error(`${path}: warm-up ${i + 1} returned HTTP ${r.status}`);
  }
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const r = await timedPage(path, who);
    if (r.status !== 200) throw new Error(`${path}: sample ${i + 1} returned HTTP ${r.status}`);
    samples.push(r.ttfbMs);
  }
  return samples;
}

/** Occurrences of `needle` in `hay` (plain text, no regex). */
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

type PageCase = { key: string; target: string; who: Who; path: () => string };
const PAGES: readonly PageCase[] = [
  { key: 'kits', target: '/kits', who: 'guest', path: () => '/kits' },
  { key: 'kit', target: '/kits/[slug]', who: 'guest', path: () => `/kits/${SAMPLE_KIT_SLUG}` },
  { key: 'poojas', target: '/poojas', who: 'guest', path: () => '/poojas' },
  { key: 'admin-kits', target: '/admin/kits', who: 'store_admin', path: () => '/admin/kits' },
  { key: 'tier-editor', target: '/admin/kits/[id]/tiers/[tierId]', who: 'store_admin', path: () => `/admin/kits/${fx.saveKitId}/tiers/${fx.saveTierId}` },
];
const pageLabel = (c: PageCase) =>
  c.key === 'kit' ? `${SAMPLE_KIT_SLUG} (3 tiers × 15 lines), guest` : c.key === 'tier-editor' ? 'perf-kit-save, 40 lines, store_admin' : `${c.who === 'guest' ? 'guest' : 'store_admin session'}`;

async function timeFunction(sqlFor: (i: number) => string | Promise<string>): Promise<number[]> {
  for (let i = 0; i < WARMUPS; i++) await executionMs(sa, await sqlFor(i));
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) samples.push(await executionMs(sa, await sqlFor(WARMUPS + i)));
  return samples;
}

const lit = (s: string) => sa.escapeLiteral(s);
const json = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;

// ---- the read cases ----
type ReadCase = { key: string; target: string; label: string; sql: () => string; minRows: number };
const READS: readonly ReadCase[] = [
  { key: 'kits-first', target: 'catalogue_kits', label: 'first page (24)', sql: () => 'select * from public.catalogue_kits(null, 24, 0)', minRows: 24 },
  {
    key: 'kits-last',
    target: 'catalogue_kits',
    label: `last page (offset ${LAST_PAGE_OFFSET})`,
    sql: () => `select * from public.catalogue_kits(null, 24, ${LAST_PAGE_OFFSET})`,
    minRows: PERF_KITS.kits - LAST_PAGE_OFFSET,
  },
  { key: 'kit', target: 'catalogue_kit', label: `${SAMPLE_KIT_SLUG} (3 tiers × 15 lines)`, sql: () => `select public.catalogue_kit(${lit(SAMPLE_KIT_SLUG)}) as kit`, minRows: 1 },
  { key: 'poojas', target: 'catalogue_poojas', label: 'first page (24)', sql: () => 'select * from public.catalogue_poojas(null, 24, 0)', minRows: 24 },
  { key: 'admin-kits', target: 'admin_kits', label: 'no filter (25)', sql: () => 'select * from public.admin_kits(null, null, null, false, 25, 0)', minRows: 25 },
  { key: 'admin-tiers', target: 'admin_kit_tiers', label: `${SAMPLE_KIT_SLUG} (3 tiers)`, sql: () => `select * from public.admin_kit_tiers(${lit(fx.sampleKitId)}::uuid)`, minRows: 3 },
  { key: 'price-check', target: 'admin_kit_price_check', label: 'all statuses (25)', sql: () => 'select * from public.admin_kit_price_check(null, 25, 0)', minRows: 25 },
];

// ---- save and preview ----
const saveSql = (lines: SaveLine[], token: string) =>
  `select * from public.save_kit_tier(${lit(fx.saveTierId)}::uuid, ${lit(fx.saveKitId)}::uuid, ${lit(token)}::timestamptz,
     'forty', 'Forty lines', null, null, 10, false, 'calculated', null, 'none', 0, ${json(lines)})`;
const previewSql = () =>
  `select * from public.admin_kit_tier_preview(${lit(fx.saveTierId)}::uuid, 'calculated', null, 'percent', 1000, ${json(
    fx.recipeB.map(({ variant_id, role, quantity }) => ({ variant_id, role, quantity })),
  )})`;

async function tierToken(): Promise<{ token: string; first: string }> {
  const { rows } = await sa.query<{ t: string; first: string }>(
    `select t.updated_at::text as t,
            (select c.variant_id::text from public.kit_tier_components c where c.tier_id = t.id order by c.sort_order limit 1) as first
     from public.kit_tiers t where t.id = $1`,
    [fx.saveTierId],
  );
  return { token: rows[0].t, first: rows[0].first };
}

/** The next save switches to the recipe the tier does not hold now, with the token read back as the store_admin. */
async function nextSave(): Promise<string> {
  const { token, first } = await tierToken();
  return saveSql(first === fx.recipeA[0].variant_id ? fx.recipeB : fx.recipeA, token);
}

async function tierUpdates(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `select count(*)::int as n from public.audit_log where entity_id = $1 and action = 'kit_tier.updated'`,
    [fx.saveTierId],
  );
  return rows[0].n;
}

beforeAll(async () => {
  localDbUrl();
  owner = await connectOwner();
  await ensureVolumeSeed(owner);
  fx = await ensureKitPerfSeed(owner);
  const { rows } = await owner.query<{ id: string }>(
    `insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                             raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
     values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
             $1, '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now())
     returning id`,
    [`e2e-perf-${run}-kits-sa@sannidhi.test`],
  );
  await owner.query(`insert into public.staff_roles (user_id, role) values ($1, 'store_admin')`, [rows[0].id]);
  sa = await connectAsUser(rows[0].id);
  // step 26: the app (next start) and a session cookie for the admin pages
  base = perfBaseUrl();
  localSupabase();
  const session = await signUpPerfUser(run, 'kits-pages');
  cookieHeader = session.cookie;
  await owner.query(`insert into public.staff_roles (user_id, role) values ($1, 'store_admin')`, [session.userId]);
  const prod = (
    await owner.query<{ id: string; name: string }>(
      `select p.id::text, p.name
       from public.kits k join public.kit_tiers t on t.kit_id = k.id and t.slug = 'standard'
       join public.kit_tier_components c on c.tier_id = t.id and c.role = 'included'
       join public.product_variants v on v.id = c.variant_id join public.products p on p.id = v.product_id
       where k.slug = $1 order by c.sort_order limit 1`,
      [SAMPLE_KIT_SLUG],
    )
  ).rows[0];
  if (!prod) throw new Error(`kits perf: ${SAMPLE_KIT_SLUG} Standard has no included line`);
  usageProduct = prod;
}, 300_000);

afterAll(async () => {
  mkdirSync(PERF_DIR, { recursive: true });
  writeFileSync(
    KITS_PERF_JSON,
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA ?? null,
        runner: process.env.RUNNER_NAME ?? process.env.HOSTNAME ?? null,
        measuredAt: new Date().toISOString(),
        method: `functions: explain analyze Execution Time as store_admin; pages: TTFB on next start (guest for the storefront, store_admin session for admin); ${WARMUPS} warm-ups, ${SAMPLES} sequential samples, nearest-rank p95`,
        budgets: BUDGET,
        seed: { ...PERF_KITS, record: fx?.seed ?? null },
        results,
      },
      null,
      2,
    ),
  );
  await closeAll([sa, owner].filter(Boolean));
});

describe('kit speed, database cases @writes (AC-34: throwaway volume stack only)', () => {
  it('AC-34 the kit seed is what the budgets assume and finished within 60 s', async () => {
    expect(fx.seed, 'no timing record: perf-kit- rows existed before the perf suite ran').not.toBeNull();
    expect(fx.seed?.durationMs ?? Number.POSITIVE_INFINITY).toBeLessThan(KIT_SEED_BUDGET_MS);
    const { rows } = await owner.query<Record<string, number>>(
      `select (select count(*)::int from public.kits where slug like 'perf-kit-%' and slug <> 'perf-kit-save' and is_active) as kits,
              (select count(*)::int from public.kit_tiers t join public.kits k on k.id = t.kit_id
                where k.slug like 'perf-kit-%' and k.slug <> 'perf-kit-save' and t.is_active) as tiers,
              (select count(*)::int from public.kit_tier_components c join public.kit_tiers t on t.id = c.tier_id
                join public.kits k on k.id = t.kit_id where k.slug like 'perf-kit-%' and k.slug <> 'perf-kit-save' and c.role = 'included') as included,
              (select count(*)::int from public.kit_tier_components c join public.kit_tiers t on t.id = c.tier_id
                join public.kits k on k.id = t.kit_id where k.slug like 'perf-kit-%' and k.slug <> 'perf-kit-save' and c.role = 'optional') as extras,
              (select count(*)::int from public.poojas where slug like 'perf-pooja-%' and is_active) as poojas,
              (select count(*)::int from public.pooja_types where slug like 'perf-type-%' and is_active) as types,
              (select count(*)::int from public.kit_tier_components where tier_id = $1) as save_lines`,
      [fx.saveTierId],
    );
    expect(rows[0]).toEqual({
      kits: PERF_KITS.kits,
      tiers: PERF_KITS.kits * PERF_KITS.tiersPerKit,
      included: PERF_KITS.kits * PERF_KITS.tiersPerKit * PERF_KITS.linesPerTier,
      extras: PERF_KITS.kits * PERF_KITS.extrasOnTier3,
      poojas: PERF_KITS.poojas,
      types: PERF_KITS.types,
      save_lines: PERF_KITS.saveLines,
    });
    expect(fx.recipeA).toHaveLength(PERF_KITS.saveLines);
    expect(fx.recipeB).toHaveLength(PERF_KITS.saveLines);
    expect(new Set([...fx.recipeA, ...fx.recipeB].map((l) => l.variant_id)).size, 'recipes A and B differ in every line').toBe(2 * PERF_KITS.saveLines);
    // the mix Part C §4 asks for: ~10 % kits out of stock, ~5 % tiers over the discount limit, all three modes
    const mix = (
      await owner.query<Record<string, number>>(
        `with q as (select q.*, t.pricing_mode, t.discount_type from private.kit_tier_quotes(
                      array(select t.id from public.kit_tiers t join public.kits k on k.id = t.kit_id
                            where k.slug like 'perf-kit-%' and k.slug <> 'perf-kit-save')) q
                    join public.kit_tiers t on t.id = q.tier_id)
         select count(*) filter (where stock_status = 'out_of_stock')::int as out_tiers,
                count(*) filter (where price_check = 'discount_over_limit')::int as over_limit,
                count(*) filter (where pricing_mode = 'fixed')::int as fixed,
                count(*) filter (where pricing_mode = 'calculated' and discount_type = 'none')::int as none,
                count(*) filter (where discount_type = 'percent')::int as percent
         from q`,
      )
    ).rows[0];
    expect(mix.out_tiers, 'every 10th kit: 30 kits × 3 tiers out of stock').toBe(90);
    expect(mix.over_limit / (PERF_KITS.kits * PERF_KITS.tiersPerKit), '≈ 5 % of tiers over the discount limit').toBeGreaterThan(0.03);
    expect(mix.over_limit / (PERF_KITS.kits * PERF_KITS.tiersPerKit)).toBeLessThan(0.08);
    expect([mix.fixed, mix.none, mix.percent]).toEqual([300, 300, 300]);
    expect((await owner.query('select * from public.stock_ledger_drift()')).rows).toEqual([]);
  });

  it('AC-34 every case does real work as store_admin (rows returned)', async () => {
    for (const c of READS) {
      const { rows } = await sa.query<Record<string, unknown>>(c.sql());
      expect(rows.length, `${c.target} ${c.label}`).toBeGreaterThanOrEqual(c.minRows);
      if (c.key === 'kit') {
        const kit = rows[0].kit as { tiers?: { included: unknown[] }[] } | null;
        expect(kit?.tiers, 'catalogue_kit returns the kit with its 3 tiers').toHaveLength(3);
        expect(kit?.tiers?.[0].included).toHaveLength(PERF_KITS.linesPerTier);
      }
    }
    const preview = (await sa.query<{ included_count: number; price_paise: string }>(previewSql())).rows;
    expect(preview).toHaveLength(1);
    expect(preview[0].included_count).toBe(PERF_KITS.saveLines);
    expect(Number(preview[0].price_paise)).toBeGreaterThan(0);
    const before = await tierUpdates();
    const saved = (await sa.query<{ replayed: boolean; price_paise: string }>(await nextSave())).rows;
    expect(saved).toHaveLength(1);
    expect(saved[0].replayed, 'a real save, not a replay').toBe(false);
    expect(await tierUpdates()).toBe(before + 1);
  });

  it.each(READS.map((c) => [c.target, c.label, c.key] as const))(`AC-34 %s %s: p95 ≤ ${BUDGET.readMs} ms in the database`, async (target, label, key) => {
    const c = READS.find((x) => x.key === key)!;
    const samples = await timeFunction(c.sql);
    const r = summarise(target, label, samples, BUDGET.readMs);
    results.push(r);
    expect(r.p95, `${target} ${label}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.readMs);
  });

  it(`AC-34 admin_kit_tier_preview, 40 lines: p95 ≤ ${BUDGET.previewMs} ms in the database`, async () => {
    const samples = await timeFunction(previewSql);
    const r = summarise('admin_kit_tier_preview', '40 lines, 10 % discount', samples, BUDGET.previewMs);
    results.push(r);
    expect(r.p95, `admin_kit_tier_preview: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.previewMs);
  });

  it(`AC-34 save_kit_tier, 40 lines alternating two recipes: p95 ≤ ${BUDGET.saveMs} ms in the database, every save writes`, async () => {
    const before = await tierUpdates();
    const samples = await timeFunction(() => nextSave());
    const r = summarise('save_kit_tier', '40 lines, alternating recipes A / B with the returned token', samples, BUDGET.saveMs);
    results.push(r);
    expect(await tierUpdates(), 'each timed save wrote one kit_tier.updated entry (none was a replay or a refusal)').toBe(before + WARMUPS + SAMPLES);
    expect(r.p95, `save_kit_tier: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.saveMs);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Step 26: page TTFB (AC-34). Runs after the database cases, so the 40-line tier holds whichever recipe the last
// save left; the editor check reads the lines at that moment.
// ---------------------------------------------------------------------------------------------------------------
describe('kit speed, page cases @writes (AC-34: throwaway volume stack and next start only)', () => {
  it('AC-34 every page answers 200 and shows its data in the server HTML (no redirect, no empty state)', async () => {
    const kits = await timedPage('/kits', 'guest');
    expect(kits.status, '/kits').toBe(200);
    expect(count(kits.body, 'href="/kits/perf-kit-'), '/kits page 1 shows perf kit cards (24 per page)').toBeGreaterThanOrEqual(20);

    const kit = await timedPage(`/kits/${SAMPLE_KIT_SLUG}`, 'guest');
    expect(kit.status, `/kits/${SAMPLE_KIT_SLUG}`).toBe(200);
    expect(kit.body).toContain('Perf Kit 151');
    expect(kit.body).toContain('Inclusive of all taxes');

    const poojas = await timedPage('/poojas', 'guest');
    expect(poojas.status, '/poojas').toBe(200);
    expect(count(poojas.body, 'href="/poojas/perf-pooja-'), '/poojas page 1 shows perf pooja cards (24 per page)').toBeGreaterThanOrEqual(20);

    const admin = await timedPage('/admin/kits', 'store_admin');
    expect(admin.status, '/admin/kits (a redirect means the session cookie was not accepted)').toBe(200);
    expect(admin.body, '/admin/kits renders a full first page of 25 kits').toMatch(/Showing 1–25 of [\d,]+ kits/);

    const editorPath = `/admin/kits/${fx.saveKitId}/tiers/${fx.saveTierId}`;
    const editor = await timedPage(editorPath, 'store_admin');
    expect(editor.status, `${editorPath} (tier editor)`).toBe(200);
    expect(editor.body).toContain('Forty lines');
    const skus = (
      await owner.query<{ sku: string }>(
        `select v.sku from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id where c.tier_id = $1 order by c.sort_order`,
        [fx.saveTierId],
      )
    ).rows.map((r) => r.sku);
    expect(skus).toHaveLength(PERF_KITS.saveLines);
    expect(skus.filter((sku) => !editor.body.includes(sku)), 'the tier editor renders all 40 lines on the server').toEqual([]);

    const product = await timedPage(`/admin/catalogue/products/${usageProduct.id}`, 'store_admin');
    expect(product.status, '03a product page of a VOL- product used in kits').toBe(200);
  });

  it.each(PAGES.map((c) => [c.target, pageLabel(c), c.key] as const))(`AC-34 %s (%s): TTFB p95 ≤ ${BUDGET.pageMs} ms`, async (target, label, key) => {
    const c = PAGES.find((x) => x.key === key)!;
    const samples = await timePage(c.path(), c.who);
    const r = summarise(target, label, samples, BUDGET.pageMs, 'page');
    results.push(r);
    expect(r.p95, `${target} ${label}: p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms`).toBeLessThanOrEqual(BUDGET.pageMs);
  });

  it('AC-34 (information) 03a product page of a VOL- product used in kits: TTFB recorded, not asserted', async () => {
    const samples = await timePage(`/admin/catalogue/products/${usageProduct.id}`, 'store_admin');
    const r = { ...summarise('/admin/catalogue/products/[id]', `${usageProduct.name} (in ${SAMPLE_KIT_SLUG}), store_admin session`, samples, BUDGET.pageMs, 'page'), informational: true };
    results.push(r);
    // recorded in kits-perf.json only; a red result here is information for the architect, not a gate (Part C §4)
    expect(r.n).toBe(SAMPLES);
  });
});
