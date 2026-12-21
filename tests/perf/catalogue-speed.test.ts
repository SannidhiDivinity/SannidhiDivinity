// 02 step 16 — catalogue speed gate (spec AC-31, NFR-P1, C12, C14). Tester-owned so the 300 ms budget cannot be
// loosened by the builder; if HTML misses it the step is `Blocked - needs architect` (no budget change).
// @writes: makes sure the volume seed is loaded (local/ephemeral DB only; host-guarded) and load-tests only a local
// app (`next start`, PERF_BASE_URL/BASE_URL must be 127.0.0.1/localhost).
// Method: per target, 5 warm-ups then 50 sequential GETs; server time = TTFB (C14); nearest-rank p95 ≤ 300 ms.
// Targets (C1–C3): /shop · /shop/<cat>?min&max&in_stock=1&sort=price_asc&page=2 · /shop?q=<typo> ·
// /products/<slug> · GET /api/v1/catalogue/categories · /products · /products/<slug>.
// Targets are picked from the volume data at run time (no knowledge of the builder's word list): the vol- top-level
// category with the most visible products; min/max = its 10th/90th percentile "from" price in whole rupees; the
// first visible vol- product by slug; a typo made by dropping one inner letter of that product's longest word.
// Evidence: test-results/perf/perf.json {commit, runner, method, volumeSeedMs, results[target, url, n, p50, p95, max]}.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVolumeSeed, measure, P95_BUDGET_MS, perfBaseUrl, timedGet, writePerfJson, type PerfResult, type SeedRecord } from '../fixtures/perf';
import { connectOwner, localDbUrl, type PgClient } from '../fixtures/pg-local';

let owner: PgClient;
let base = '';
let seed: SeedRecord | null = null;
const results: PerfResult[] = [];
const T: Record<string, string> = {};

type ApiList = { data: { slug: string }[]; meta: { total: number } };
async function apiList(query: string): Promise<ApiList> {
  const r = await timedGet(`${base}/api/v1/catalogue/products?${query}`);
  expect(r.status, query).toBe(200);
  return JSON.parse(r.body) as ApiList;
}

function typoOf(name: string): string {
  const word = name.split(/[^A-Za-z]+/).filter((w) => w.length >= 6).sort((a, b) => b.length - a.length)[0];
  if (!word) throw new Error(`perf: no word of ≥ 6 letters in "${name}" to make a typo from`);
  const i = Math.floor(word.length / 2);
  return (word.slice(0, i) + word.slice(i + 1)).toLowerCase();
}

beforeAll(async () => {
  localDbUrl();
  base = perfBaseUrl();
  owner = await connectOwner();
  seed = await ensureVolumeSeed(owner);

  const cat = (
    await owner.query<{ slug: string }>(
      `select top.slug from public.categories top
         join public.categories c on c.id = top.id or c.parent_id = top.id
         join public.products p on p.category_id = c.id
        where top.slug like 'vol-%' and top.parent_id is null and public.product_visible(p.id)
        group by top.slug order by count(*) desc, top.slug limit 1`,
    )
  ).rows[0];
  if (!cat) throw new Error('perf: no visible vol- category; is the volume seed loaded?');
  const band = (
    await owner.query<{ lo: string; hi: string }>(
      `with fp as (
         select min(v.price_paise) as from_paise from public.products p
           join public.categories c on c.id = p.category_id
           join public.categories top on top.id = coalesce(c.parent_id, c.id)
           join public.product_variants v on v.product_id = p.id and v.is_active
          where top.slug = $1 and public.product_visible(p.id) group by p.id)
       select percentile_disc(0.1) within group (order by from_paise) as lo,
              percentile_disc(0.9) within group (order by from_paise) as hi from fp`,
      [cat.slug],
    )
  ).rows[0];
  const minR = Math.floor(Number(band.lo) / 100);
  const maxR = Math.ceil(Number(band.hi) / 100);
  const product = (
    await owner.query<{ slug: string; name: string }>(
      `select p.slug, p.name from public.products p where p.slug like 'vol-%' and public.product_visible(p.id) order by p.slug limit 1`,
    )
  ).rows[0];
  const typo = typoOf(product.name);

  // Each target must do real work: page 2 of the filtered category exists, the typo finds products.
  const filtered = await apiList(`category=${cat.slug}&minPricePaise=${minR * 100}&maxPricePaise=${maxR * 100}&inStock=true&sort=price_asc&page=2`);
  if (filtered.data.length === 0) throw new Error(`perf: page 2 of ${cat.slug} ₹${minR}–₹${maxR} in stock is empty`);
  const found = await apiList(`q=${encodeURIComponent(typo)}`);
  if (found.meta.total === 0) throw new Error(`perf: typo "${typo}" (from "${product.name}") finds nothing`);

  T.listing = '/shop';
  T.filtered = `/shop/${cat.slug}?min=${minR}&max=${maxR}&in_stock=1&sort=price_asc&page=2`;
  T.search = `/shop?q=${encodeURIComponent(typo)}`;
  T.product = `/products/${product.slug}`;
  T.apiCategories = '/api/v1/catalogue/categories';
  T.apiProducts = '/api/v1/catalogue/products';
  T.apiProduct = `/api/v1/catalogue/products/${product.slug}`;
}, 300_000);

afterAll(async () => {
  writePerfJson(results, seed);
  if (owner) await owner.end();
});

describe('catalogue speed @writes (AC-31: p95 ≤ 300 ms on the volume seed)', () => {
  it('AC-31 the targets render the volume catalogue (HTTP 200 with vol- products)', async () => {
    for (const key of ['listing', 'filtered', 'search'] as const) {
      const r = await timedGet(`${base}${T[key]}`);
      expect(r.status, T[key]).toBe(200);
      expect(r.body, T[key]).toMatch(/href="\/products\/vol-/);
    }
    const p = await timedGet(`${base}${T.product}`);
    expect(p.status).toBe(200);
  });

  it.each([
    ['listing', 'AC-31 /shop listing'],
    ['filtered', 'AC-31 /shop/<cat> with min, max, in_stock=1, sort=price_asc, page=2'],
    ['search', 'AC-31 /shop?q=<typo> search'],
    ['product', 'AC-31 /products/<slug> product page'],
    ['apiCategories', 'AC-31 GET /api/v1/catalogue/categories'],
    ['apiProducts', 'AC-31 GET /api/v1/catalogue/products'],
    ['apiProduct', 'AC-31 GET /api/v1/catalogue/products/<slug>'],
  ])('%s: %s p95 ≤ 300 ms', async (key, label) => {
    const result = await measure(label, `${base}${T[key]}`);
    results.push(result);
    expect(result.n).toBe(50);
    expect(result.p95, `${label}: p50 ${result.p50} ms, p95 ${result.p95} ms, max ${result.max} ms`).toBeLessThanOrEqual(P95_BUDGET_MS);
  });
});
