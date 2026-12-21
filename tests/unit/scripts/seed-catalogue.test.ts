// 02 step 17 — dev seed script (spec §6.3, plan step 17/19; zero-growth: the fixture catalogue is loaded once by
// Raja, after which hosted runs only read it). Black-box: runs `tsx scripts/seed-catalogue.ts` with a fake `psql`
// (and a fake `supabase`) first on PATH; the fakes record their argv and PG* env to a log and touch nothing.
// Contract (scripts/seed-catalogue.ts, `npm run seed:catalogue -- --target <dev|staging|local>`):
//   1. `--target` is required and must be dev, staging or local (`--target dev` or `--target=dev`); missing,
//      unknown or `prod` → exit 1 with a usage line. Nothing is run.
//   2. env DB_URL = the target database URL (typed by Raja at run time, never stored in a file). Unset or not
//      postgres(ql):// → exit 1 naming DB_URL.
//   3. dev/staging: env SANNIDHI_PROD_REF must be set (fail closed: exit 1 naming it). If the prod ref appears in
//      the DB_URL host or user name (case-insensitive; direct `db.<ref>.supabase.co` and pooler
//      `postgres.<ref>@…pooler.supabase.com` forms) → exit 1 ("prod"), before any prompt; psql is never started.
//      local: the host must be exactly 127.0.0.1 or localhost, else exit 1.
//   4. Prints the target and the host (never the password or the full URL), then asks for a typed `yes`.
//      Any other answer, or stdin closing first → exit 2, psql never started.
//   5. After `yes`: runs `psql` once with `-v ON_ERROR_STOP=1` and `-f` supabase/seed.sql (the same file CI and
//      local stacks load; re-runs are no-ops by its own `on conflict do nothing` + idempotency keys). The
//      password never appears in psql's argv (pass it as PGPASSWORD or an equivalent env var); the host reaches
//      psql through argv or PGHOST. psql's non-zero exit → the script exits non-zero; zero → exit 0.
//   6. Never runs the Supabase CLI or anything else (no `db push`, no migrations: those are Raja's step).
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'seed-catalogue.ts');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');
// Built at runtime: never a secret- or ref-shaped literal in the repo.
const rand = (n: number) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const PW = ['pw', rand(12)].join('-');
const PROD_REF = rand(20);
const DEV_REF = rand(20);

let dir = '';
let log = '';
let exitFile = '';

type Call = { tool: string; argv: string[]; env: Record<string, string | null> };
const calls = (): Call[] =>
  existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call) : [];

function fake(tool: string) {
  const p = join(dir, tool);
  writeFileSync(
    p,
    `#!/usr/bin/env node
const fs = require('node:fs');
const keys = ['PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSWORD', 'PGSSLMODE', 'DATABASE_URL', 'DB_URL'];
const env = {}; for (const k of keys) env[k] = process.env[k] ?? null;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: ${JSON.stringify(tool)}, argv: process.argv.slice(2), env }) + '\\n');
const code = fs.existsSync(${JSON.stringify(exitFile)}) ? Number(fs.readFileSync(${JSON.stringify(exitFile)}, 'utf8')) : 0;
process.exit(${JSON.stringify(tool)} === 'psql' ? code : 0);
`,
  );
  chmodSync(p, 0o755);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'seed-catalogue-'));
  log = join(dir, 'calls.log');
  exitFile = join(dir, 'psql-exit');
  fake('psql');
  fake('supabase');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(log, { force: true });
  rmSync(exitFile, { force: true });
});

type Run = { code: number | null; stdout: string; stderr: string };

function run(args: string[], opts: { env?: Record<string, string | undefined>; input?: string } = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
      PGPASSWORD: undefined,
      PGHOST: undefined,
      SANNIDHI_PROD_REF: PROD_REF,
      ...opts.env,
    };
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    const child = spawn(TSX, [SCRIPT, ...args], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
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
    if (opts.input !== undefined) child.stdin.write(opts.input);
    child.stdin.end();
  });
}

function url(host: string, user = 'postgres', port = 5432): string {
  const u = new URL(`postgresql://${host}:${port}/postgres`);
  u.username = user;
  u.password = PW;
  return u.toString();
}
const DEV_HOST = `db.${DEV_REF}.supabase.co`;
const DEV_URL = url(DEV_HOST);

describe('scripts/seed-catalogue.ts (spec §6.3, plan step 17)', { timeout: 30_000 }, () => {
  it('step 17 the script exists', () => {
    expect(existsSync(SCRIPT)).toBe(true);
  });

  it.each([
    ['missing', []],
    ['prod', ['--target', 'prod']],
    ['unknown', ['--target', 'qa']],
  ])('§6.3 --target %s → exit 1 with usage; nothing runs', async (_l, args) => {
    const r = await run(args as string[], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/--target/);
    expect(calls()).toEqual([]);
  });

  it('§6.3 DB_URL unset → exit 1 naming DB_URL; nothing runs', async () => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: undefined }, input: 'yes\n' });
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/DB_URL/);
    expect(calls()).toEqual([]);
  });

  it('§6.3 DB_URL with a non-postgres scheme → exit 1; nothing runs', async () => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: `https://${DEV_HOST}/` }, input: 'yes\n' });
    expect(r.code).toBe(1);
    expect(calls()).toEqual([]);
  });

  it('§6.3 dev without SANNIDHI_PROD_REF fails closed (exit 1 naming it); nothing runs', async () => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: DEV_URL, SANNIDHI_PROD_REF: undefined }, input: 'yes\n' });
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/SANNIDHI_PROD_REF/);
    expect(calls()).toEqual([]);
  });

  it.each([
    ['direct host', () => url(`db.${PROD_REF}.supabase.co`)],
    ['pooler user', () => url('aws-0-ap-south-1.pooler.supabase.com', `postgres.${PROD_REF}`, 6543)],
    ['upper-case host', () => url(`db.${PROD_REF.toUpperCase()}.supabase.co`)],
  ])('§6.3 refuses the prod database (%s) before any prompt; psql never starts', async (_l, mk) => {
    for (const target of ['dev', 'staging']) {
      const r = await run(['--target', target], { env: { DB_URL: mk() }, input: 'yes\n' });
      expect(r.code, target).toBe(1);
      expect(r.stderr, target).toMatch(/prod/i);
      expect(r.stdout + r.stderr).not.toContain(PW);
      expect(r.stdout, 'no confirmation prompt').not.toMatch(/\byes\b/i);
    }
    expect(calls()).toEqual([]);
  });

  it('§6.3 --target local refuses a non-local host', async () => {
    const r = await run(['--target', 'local'], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(r.code).toBe(1);
    expect(calls()).toEqual([]);
  });

  it('§6.3 prints the target and host (never the password), then asks for a typed yes', async () => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: DEV_URL }, input: 'no\n' });
    expect(r.stdout).toContain(DEV_HOST);
    expect(r.stdout).toMatch(/\bdev\b/);
    expect(r.stdout).toMatch(/\byes\b/);
    expect(r.stdout + r.stderr).not.toContain(PW);
    expect(r.stdout + r.stderr).not.toContain(DEV_URL);
  });

  it.each([
    ['no', 'no\n'],
    ['YES (case matters)', 'YES\n'],
    ['y', 'y\n'],
    ['stdin closed', undefined],
  ])('§6.3 answer %s → exit 2, psql never starts', async (_l, input) => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: DEV_URL }, input });
    expect(r.code).toBe(2);
    expect(calls()).toEqual([]);
  });

  it('§6.3 after yes: one psql run with ON_ERROR_STOP=1 and -f supabase/seed.sql; password not in argv', async () => {
    const r = await run(['--target', 'dev'], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(r.code, r.stderr).toBe(0);
    const all = calls();
    expect(all.map((c) => c.tool)).toEqual(['psql']);
    const [psql] = all;
    const argv = psql.argv.join(' ');
    expect(argv).toMatch(/ON_ERROR_STOP=1/);
    const f = psql.argv.findIndex((a) => a === '-f' || a === '--file' || a.startsWith('--file='));
    expect(f, '-f / --file').toBeGreaterThan(-1);
    const file = psql.argv[f].startsWith('--file=') ? psql.argv[f].slice('--file='.length) : psql.argv[f + 1];
    expect(file.replace(/\\/g, '/')).toMatch(/(^|\/)supabase\/seed\.sql$/);
    expect(argv, 'password in argv').not.toContain(PW);
    expect(argv.includes(DEV_HOST) || psql.env.PGHOST === DEV_HOST, 'host via argv or PGHOST').toBe(true);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });

  it('§6.3 --target=staging form works the same way', async () => {
    const r = await run(['--target=staging'], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(r.code, r.stderr).toBe(0);
    expect(calls().map((c) => c.tool)).toEqual(['psql']);
  });

  it('§6.3 --target local with 127.0.0.1 runs psql after yes', async () => {
    const r = await run(['--target', 'local'], { env: { DB_URL: url('127.0.0.1', 'postgres', 54322), SANNIDHI_PROD_REF: undefined }, input: 'yes\n' });
    expect(r.code, r.stderr).toBe(0);
    expect(calls().map((c) => c.tool)).toEqual(['psql']);
  });

  it('§6.3 a failing psql makes the script exit non-zero', async () => {
    writeFileSync(exitFile, '3');
    const r = await run(['--target', 'dev'], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(r.code).not.toBe(0);
    expect(calls().map((c) => c.tool)).toEqual(['psql']);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });

  it('§6.3 never runs the Supabase CLI (no db push, no migrations)', async () => {
    await run(['--target', 'dev'], { env: { DB_URL: DEV_URL }, input: 'yes\n' });
    expect(calls().filter((c) => c.tool === 'supabase')).toEqual([]);
    const src = existsSync(SCRIPT) ? readFileSync(SCRIPT, 'utf8') : '';
    expect(src).not.toMatch(/db push|migration (up|repair)|db reset/);
  });
});
