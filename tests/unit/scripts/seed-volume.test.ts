// 02 step 16 — volume seed script (spec AC-30, §6.2; zero-growth rule 1). Unit level: the host refusal and the
// static shape of the seed SQL. The timing and row counts (≥ 5 000 variants in < 60 s) are proven on the
// ephemeral stack by tests/perf/volume-seed.test.ts.
// Black-box: runs `tsx scripts/seed-volume.ts` with a DB_URL and watches two TCP listeners:
//   - one on 127.0.0.2 (loopback, but NOT an allowed host) must never see a connection;
//   - one on 127.0.0.1 (allowed) must see the script connect (proves the guard lets local through).
// Contract (scripts/seed-volume.ts, `npm run seed:volume`):
//   1. Reads DB_URL. Unset/empty/invalid, a non-postgres(ql):// scheme, or a host other than exactly 127.0.0.1 or
//      localhost → exit 1 BEFORE opening any connection; stderr names the problem (the host when there is one)
//      and never prints the password or the full URL.
//   2. Local host → connects with `pg` (no psql needed), runs supabase/perf/volume-seed.sql, prints a one-line
//      summary, exits 0. A connection error → non-zero exit, message without the password.
//   3. supabase/perf/volume-seed.sql (NOT listed in supabase/config.toml [db.seed] sql_paths, so `supabase start`
//      / `db reset` never load it): deterministic `setseed(0.42)`; `vol-` slugs and `VOL-` SKUs; 8 top-level +
//      16 sub-categories; ≥ 2 500 products × 2 variants; one image row per product using a committed
//      `fixtures/<name>.svg`; stock set-based with `sannidhi.stock_write` and matching `receive` ledger rows
//      (never a direct ledger edit); ends with `analyze`. No `tst-` rows, no hosted host names.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'seed-volume.ts');
const SQL = join(ROOT, 'supabase', 'perf', 'volume-seed.sql');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');
// Built at runtime: never a credential-shaped literal in the repo.
const PW = ['pw', Math.random().toString(36).slice(2), 'x'].join('-');

type Run = { code: number | null; stdout: string; stderr: string };

function run(env: Record<string, string | undefined>): Promise<Run> {
  return new Promise((resolve, reject) => {
    const merged: NodeJS.ProcessEnv = { ...process.env, PGPASSWORD: undefined, PGHOST: undefined, ...env };
    for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
    const child = spawn(TSX, [SCRIPT], { cwd: ROOT, env: merged, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += String(d)));
    child.stderr.on('data', (d) => (stderr += String(d)));
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function dbUrl(host: string, port: number): string {
  const u = new URL(`postgresql://${host}:${port}/postgres`);
  u.username = 'postgres';
  u.password = PW;
  return u.toString();
}

/** A TCP listener that counts connections and closes them at once (a "database" that never answers). */
function listener(host: string): Promise<{ server: Server; port: number; hits: () => number }> {
  return new Promise((resolve, reject) => {
    let hits = 0;
    const server = createServer((s: Socket) => {
      hits++;
      s.destroy();
    });
    server.on('error', reject);
    server.listen(0, host, () => resolve({ server, port: (server.address() as AddressInfo).port, hits: () => hits }));
  });
}

let forbidden: Awaited<ReturnType<typeof listener>> | undefined;
let local: Awaited<ReturnType<typeof listener>>;

beforeAll(async () => {
  local = await listener('127.0.0.1');
  try {
    forbidden = await listener('127.0.0.2');
  } catch {
    forbidden = undefined; // platform without 127.0.0.0/8 loopback aliases; the hosted-name cases still apply
  }
});
afterAll(() => {
  local.server.close();
  forbidden?.server.close();
});

describe('scripts/seed-volume.ts (AC-30 host refusal)', { timeout: 30_000 }, () => {
  it('AC-30 the script and the seed SQL exist', () => {
    expect(existsSync(SCRIPT), 'scripts/seed-volume.ts').toBe(true);
    expect(existsSync(SQL), 'supabase/perf/volume-seed.sql').toBe(true);
  });

  it('AC-30 refuses when DB_URL is unset (exit 1, names DB_URL)', async () => {
    const r = await run({ DB_URL: undefined });
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/DB_URL/);
  });

  it.each([
    ['empty', ''],
    ['not a URL', 'not a url'],
    ['http scheme', 'http://127.0.0.1:54322/postgres'],
  ])('AC-30 refuses a DB_URL that is %s (exit 1)', async (_label, url) => {
    const r = await run({ DB_URL: url });
    expect(r.code).toBe(1);
  });

  it.each([
    ['hosted direct', 'db.example.supabase.co'],
    ['hosted pooler', 'aws-0-ap-south-1.pooler.supabase.com'],
    ['lookalike', '127.0.0.1.example.test'],
    ['private LAN', '10.0.0.5'],
  ])('AC-30 refuses a %s host before connecting (exit 1, host named, no password)', async (_label, host) => {
    const r = await run({ DB_URL: dbUrl(host, 5432) });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(host);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });

  it('AC-30 refuses a loopback host that is not exactly 127.0.0.1/localhost, and never connects to it', async () => {
    if (!forbidden) return; // no 127.0.0.2 on this platform
    const r = await run({ DB_URL: dbUrl('127.0.0.2', forbidden.port) });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('127.0.0.2');
    expect(forbidden.hits(), 'connections to the refused host').toBe(0);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });

  it('AC-30 a 127.0.0.1 URL passes the guard: the script connects (and fails non-zero on a dead server, no password shown)', async () => {
    const before = local.hits();
    const r = await run({ DB_URL: dbUrl('127.0.0.1', local.port) });
    expect(local.hits() - before, 'connection attempts to 127.0.0.1').toBeGreaterThan(0);
    expect(r.code).not.toBe(0);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });
});

describe('supabase/perf/volume-seed.sql (AC-30, spec §6.2; static)', () => {
  const sql = () => (existsSync(SQL) ? readFileSync(SQL, 'utf8') : '');
  const code = () => sql().replace(/--[^\n]*/g, '');

  it('AC-30 is deterministic: setseed(0.42)', () => {
    expect(code()).toMatch(/setseed\s*\(\s*0\.42\s*\)/i);
  });

  it('AC-30 generates vol- slugs and VOL- SKUs (never tst- or fixture rows)', () => {
    expect(code()).toMatch(/'vol-/);
    expect(code()).toMatch(/'VOL-/);
    expect(code()).not.toMatch(/'tst-/);
  });

  it('AC-30 stock goes through the write flag with matching receive ledger rows; no direct ledger edits', () => {
    const c = code();
    expect(c).toMatch(/sannidhi\.stock_write/);
    expect(c).toMatch(/insert\s+into\s+public\.stock_movements/i);
    expect(c).toMatch(/'receive'/);
    expect(c).not.toMatch(/(update|delete\s+from|truncate)\s+(table\s+)?public\.stock_movements/i);
  });

  it('AC-30 images reference committed fixture SVGs only', () => {
    const paths = [...code().matchAll(/'fixtures\/([a-z0-9-]+)\.svg'/g)].map((m) => m[1]);
    expect(paths.length, 'fixtures/<name>.svg literals').toBeGreaterThan(0);
    for (const name of paths) expect(existsSync(join(ROOT, 'public', 'catalogue-placeholders', `${name}.svg`)), name).toBe(true);
  });

  it('AC-30 ends with analyze (planner statistics for the speed gate)', () => {
    const statements = code().split(';').map((s) => s.trim()).filter(Boolean);
    expect(statements.at(-1) ?? '').toMatch(/^analyze\b/i);
  });

  it('AC-30 is never loaded by `supabase start` / `db reset` (not in config.toml sql_paths)', () => {
    const toml = readFileSync(join(ROOT, 'supabase', 'config.toml'), 'utf8');
    expect(toml).not.toMatch(/volume-seed/);
  });

  it('Zero-growth 1 holds no hosted host name or credentialed URL', () => {
    expect(sql()).not.toMatch(/supabase\.co|pooler\.supabase\.com/);
    expect(sql()).not.toMatch(/postgres(ql)?:\/\/[^\s/@'"]+:[^\s/@'"]+@/);
  });
});
