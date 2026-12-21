// Volume seed (02 spec §6.2, AC-30). Usage: DB_URL=<local stack URL> npm run seed:volume
// EPHEMERAL STACKS ONLY. Refuses (exit 1, before opening any connection) unless DB_URL is a postgres(ql):// URL
// whose host is exactly 127.0.0.1 or localhost. Then runs supabase/perf/volume-seed.sql over one `pg`
// connection and prints a one-line summary. The perf suite (tests/fixtures/perf.ts) runs and times this script;
// CI never runs it as its own step. Never prints the password or the full URL.
// Exit codes: 0 seeded · 1 refused, bad DB_URL, or the seed failed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SQL_PATH = join(ROOT, 'supabase', 'perf', 'volume-seed.sql');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

class Refusal extends Error {}

/** Validates DB_URL without connecting. Messages name the host at most, never the URL or password. */
function localDbUrl(raw: string | undefined): string {
  if (!raw || raw.trim() === '') throw new Refusal('DB_URL is not set: the volume seed needs the local/ephemeral stack URL.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Refusal('DB_URL is not a valid URL.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Refusal(`DB_URL must use postgres:// or postgresql:// (got ${url.protocol}).`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) {
    throw new Refusal(`Refusing to seed non-local database host "${host}": the volume seed runs only on 127.0.0.1/localhost.`);
  }
  return raw;
}

function redact(message: string, secret: string | undefined): string {
  return secret ? message.split(secret).join('***') : message;
}

async function main(): Promise<number> {
  let url: string;
  try {
    url = localDbUrl(process.env.DB_URL);
  } catch (e) {
    console.error(`seed:volume: ${(e as Error).message}`);
    return 1;
  }
  let password: string | undefined;
  try {
    password = decodeURIComponent(new URL(url).password) || undefined;
  } catch {
    password = undefined;
  }

  const sql = readFileSync(SQL_PATH, 'utf8');
  const client = new pg.Client({ connectionString: url, application_name: 'sannidhi-seed-volume' });
  client.on('error', () => undefined);
  const t0 = performance.now();
  try {
    await client.connect();
    await client.query(sql);
    const { rows } = await client.query<{ products: number; variants: number; categories: number }>(
      `select (select count(*)::int from public.products where slug like 'vol-%') as products,
              (select count(*)::int from public.product_variants where sku like 'VOL-%') as variants,
              (select count(*)::int from public.categories where slug like 'vol-%') as categories`,
    );
    const r = rows[0];
    const s = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(`seed:volume: ${r.products} products, ${r.variants} variants, ${r.categories} categories in ${s} s`);
    return 0;
  } catch (e) {
    const err = e as { message?: string; code?: string };
    console.error(`seed:volume: failed${err.code ? ` (${err.code})` : ''}: ${redact(String(err.message ?? e), password)}`);
    return 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`seed:volume: ${(e as Error).message}`);
    process.exit(1);
  },
);
