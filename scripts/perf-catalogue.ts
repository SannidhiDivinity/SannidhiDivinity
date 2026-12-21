// Catalogue query plans on the volume stack (02 spec §7, Part C §6; informational, NOT a gate: the AC-31 gate is
// tests/perf/catalogue-speed.test.ts). Usage (after `npm run test:perf` seeded the stack):
//   DB_URL=<local stack URL> npx tsx scripts/perf-catalogue.ts
// Local/ephemeral only: refuses any host but 127.0.0.1/localhost before connecting. Read-only: runs
// `explain (analyze, buffers)` of the catalogue read functions with the same shapes the speed gate requests and
// writes test-results/perf/explain-analyze.txt for the evidence artifact. Always exits 0 (a missing plan is
// reported in the file and on stderr, never fails the job).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(ROOT, 'test-results', 'perf');
const OUT = join(OUT_DIR, 'explain-analyze.txt');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

function localUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') return null;
    return LOCAL_HOSTS.has(u.hostname.replace(/^\[|\]$/g, '')) ? raw : null;
  } catch {
    return null;
  }
}

function write(lines: string[]): void {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT, `${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  const url = localUrl(process.env.DB_URL);
  if (!url) {
    console.error('perf-catalogue: DB_URL must be a postgres URL on 127.0.0.1/localhost; skipped.');
    write(['explain analyze skipped: DB_URL missing or not local']);
    return;
  }
  const client = new pg.Client({ connectionString: url, application_name: 'sannidhi-perf-catalogue' });
  client.on('error', () => undefined);
  const lines = [`# Catalogue query plans (informational) · ${new Date().toISOString()} · commit ${process.env.GITHUB_SHA ?? 'local'}`, ''];
  try {
    await client.connect();
    const cat = (
      await client.query<{ slug: string }>(
        `select slug from public.categories where slug like 'vol-%' and parent_id is null order by slug limit 1`,
      )
    ).rows[0]?.slug;
    const product = (
      await client.query<{ slug: string; word: string }>(
        `select slug, lower((select w from regexp_split_to_table(name, '[^A-Za-z]+') w order by length(w) desc limit 1)) as word
           from public.products where slug like 'vol-%' order by slug limit 1`,
      )
    ).rows[0];
    if (!cat || !product) {
      lines.push('No vol- rows: run the perf suite (it loads the volume seed) first.');
      return;
    }
    const typo = product.word.slice(0, Math.floor(product.word.length / 2)) + product.word.slice(Math.floor(product.word.length / 2) + 1);
    const queries: [string, string, unknown[]][] = [
      ['listing /shop', `select * from public.catalogue_products()`, []],
      ['category counts', `select * from public.catalogue_category_counts()`, []],
      ['price range', `select * from public.catalogue_price_range()`, []],
      [
        'filtered category page 2',
        `select * from public.catalogue_products(p_category_slug => $1, p_min_price_paise => 10000, p_max_price_paise => 400000,
                                                 p_in_stock_only => true, p_sort => 'price_asc', p_offset => 24)`,
        [cat],
      ],
      ['search (typo)', `select * from public.catalogue_products(p_q => $1, p_sort => 'relevance')`, [typo]],
      ['search matches (inner)', `select * from private.catalogue_matches($1, null, null, false)`, [typo]],
      ['product page', `select public.catalogue_product($1)`, [product.slug]],
    ];
    for (const [label, sql, params] of queries) {
      lines.push(`## ${label}`, '```', sql.replace(/\s+/g, ' '), `params: ${JSON.stringify(params)}`);
      try {
        const { rows } = await client.query<{ 'QUERY PLAN': string }>(`explain (analyze, buffers) ${sql}`, params);
        for (const r of rows) lines.push(r['QUERY PLAN']);
      } catch (e) {
        lines.push(`explain failed: ${(e as Error).message}`);
      }
      lines.push('```', '');
    }
  } catch (e) {
    lines.push(`perf-catalogue failed: ${(e as Error).message}`);
    console.error(`perf-catalogue: ${(e as Error).message}`);
  } finally {
    write(lines);
    await client.end().catch(() => undefined);
  }
  console.log(`perf-catalogue: wrote ${OUT}`);
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(`perf-catalogue: ${(e as Error).message}`);
    process.exit(0);
  },
);
