// Step 16 — first store_admin script (spec AC-28, AC-29, FR-10, §6.7, NFR-S3/S6).
// Black-box: runs `tsx scripts/grant-store-admin.ts` against a fake PostgREST (node:http on 127.0.0.1)
// that records every request. The DB side of AC-28 (audit actor_id null, source 'service_role') is in
// supabase/tests/04_audit_log.test.sql.
// Contract (scripts/grant-store-admin.ts, `npm run grant:admin -- --email <e> [--yes]`):
//   env SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (own service client; never imports src/server/supabase/admin.ts)
//   1. missing env → exit 1, stderr names the missing variable; missing/invalid --email → exit 1 (usage).
//   2. prints the target Supabase URL (never the key), then asks for a typed `yes` unless --yes;
//      any other answer → non-zero exit, nothing written.
//   3. profile by exact lower-cased, trimmed email (no ilike); none → exit 1 with
//      "No account with that email. Sign in once first".
//   4. insert { user_id, role: 'store_admin' } ON CONFLICT DO NOTHING (no granted_by: service_role grant);
//      already held → prints "already store_admin", exit 0 (no-op).
//   5. any API error → exit 1 with a message that holds neither the key nor a stack trace.
import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'grant-store-admin.ts');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');
// Built at runtime: never a secret-shaped literal in the repo.
const KEY = ['fake', 'service', 'role', 'key', Math.random().toString(36).slice(2)].join('-');

type Rec = { method: string; path: string; query: URLSearchParams; headers: IncomingMessage['headers']; body: unknown };
type Profile = { id: string; email: string };
type Role = { id: string; user_id: string; role: string; granted_by: string | null };

const RAJA = { id: '10000000-0000-4000-8000-0000000000aa', email: 'raja-admin@sannidhi.test' };
const LOOKALIKE = { id: '10000000-0000-4000-8000-0000000000bb', email: 'firstxadmin@sannidhi.test' };

const db = { profiles: [] as Profile[], staff_roles: [] as Role[], failInsert: false };
const requests: Rec[] = [];
let server: Server;
let url = '';

function likeRe(p: string) {
  return new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i');
}

function filterRows<T extends Record<string, unknown>>(rows: T[], q: URLSearchParams): T[] {
  return rows.filter((r) =>
    [...q.entries()].every(([k, v]) => {
      if (['select', 'limit', 'order', 'offset', 'on_conflict', 'columns'].includes(k)) return true;
      const cell = r[k];
      const [op, ...rest] = v.split('.');
      const val = rest.join('.');
      if (op === 'eq') return String(cell) === val;
      if (op === 'ilike') return typeof cell === 'string' && likeRe(val.replace(/\*/g, '%')).test(cell);
      if (op === 'like') return typeof cell === 'string' && likeRe(val.replace(/\*/g, '%')).test(cell);
      if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').includes(String(cell));
      if (op === 'is') return cell === null;
      return false;
    }),
  );
}

function send(res: ServerResponse, status: number, body: unknown, single = false) {
  if (single && Array.isArray(body)) {
    if (body.length !== 1) {
      res.writeHead(406, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null }));
      return;
    }
    body = body[0];
  }
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  const u = new URL(req.url ?? '/', 'http://fake');
  const rec: Rec = { method: req.method ?? '', path: u.pathname, query: u.searchParams, headers: req.headers, body: raw ? JSON.parse(raw) : undefined };
  requests.push(rec);
  if (req.headers.apikey !== KEY) return send(res, 401, { message: 'Invalid API key' });
  const single = String(req.headers.accept ?? '').includes('vnd.pgrst.object+json');
  const prefer = String(req.headers.prefer ?? '');

  if (u.pathname === '/rest/v1/profiles' && req.method === 'GET') return send(res, 200, filterRows(db.profiles, u.searchParams), single);
  if (u.pathname === '/rest/v1/staff_roles' && req.method === 'GET') return send(res, 200, filterRows(db.staff_roles, u.searchParams), single);
  if (u.pathname === '/rest/v1/staff_roles' && req.method === 'POST') {
    if (db.failInsert) return send(res, 500, { code: 'XX000', message: 'internal error', details: null, hint: null });
    const rows = (Array.isArray(rec.body) ? rec.body : [rec.body]) as Partial<Role>[];
    const out: Role[] = [];
    for (const r of rows) {
      const dup = db.staff_roles.find((x) => x.user_id === r.user_id && x.role === r.role);
      if (dup) {
        if (prefer.includes('ignore-duplicates')) continue;
        return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "staff_roles_user_id_role_key"', details: null, hint: null });
      }
      const row: Role = { id: `20000000-0000-4000-8000-${String(db.staff_roles.length + 1).padStart(12, '0')}`, user_id: String(r.user_id), role: String(r.role), granted_by: (r.granted_by as string | null) ?? null };
      db.staff_roles.push(row);
      out.push(row);
    }
    if (prefer.includes('return=representation')) return send(res, 201, out, single);
    return send(res, 201, undefined);
  }
  return send(res, 404, { code: 'PGRST000', message: `fake PostgREST: ${req.method} ${u.pathname} not handled`, details: null, hint: null });
}

type Run = { code: number | null; stdout: string; stderr: string };

function run(args: string[], opts: { env?: Record<string, string | undefined>; input?: string } = {}): Promise<Run> {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: KEY };
  for (const [k, v] of Object.entries(opts.env ?? {})) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(TSX, [SCRIPT, ...args], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    if (opts.input !== undefined) child.stdin.write(opts.input);
    child.stdin.end();
  });
}

const inserts = () => requests.filter((r) => r.method === 'POST' && r.path === '/rest/v1/staff_roles');
const all = (r: Run) => r.stdout + r.stderr;

function expectNoKey(r: Run) {
  expect(all(r)).not.toContain(KEY);
}

beforeAll(async () => {
  server = createServer((req, res) => {
    handle(req, res).catch((e) => send(res, 500, { message: String(e) }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

beforeEach(() => {
  db.profiles = [{ ...RAJA }, { ...LOOKALIKE }];
  db.staff_roles = [];
  db.failInsert = false;
  requests.length = 0;
});

describe('scripts/grant-store-admin.ts', { timeout: 30_000 }, () => {
  it('AC-28 --yes grants store_admin to the profile, prints the target URL, exit 0', async () => {
    const r = await run(['--email', RAJA.email, '--yes']);
    expect(r.code, all(r)).toBe(0);
    expect(r.stdout).toContain(url);
    expect(db.staff_roles).toHaveLength(1);
    expect(db.staff_roles[0]).toMatchObject({ user_id: RAJA.id, role: 'store_admin', granted_by: null });
    expectNoKey(r);
  });

  it('AC-28 the grant is insert … ON CONFLICT DO NOTHING, never an upsert that rewrites the row', async () => {
    await run(['--email', RAJA.email, '--yes']);
    for (const ins of inserts()) {
      expect(String(ins.headers.prefer ?? '')).not.toContain('merge-duplicates');
      const body = (Array.isArray(ins.body) ? ins.body[0] : ins.body) as Record<string, unknown>;
      expect(body.granted_by ?? null).toBeNull(); // service_role grant: no app actor
    }
  });

  it('NFR-S3 authenticates with the service-role key from env', async () => {
    await run(['--email', RAJA.email, '--yes']);
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((q) => q.headers.apikey === KEY)).toBe(true);
  });

  it('AC-28 the email is trimmed and lower-cased', async () => {
    const r = await run(['--email', `  ${RAJA.email.toUpperCase()} `, '--yes']);
    expect(r.code, all(r)).toBe(0);
    expect(db.staff_roles.map((x) => x.user_id)).toEqual([RAJA.id]);
  });

  it('AC-28 running it again is a no-op: "already store_admin", exit 0, still one row', async () => {
    db.staff_roles.push({ id: '20000000-0000-4000-8000-000000000001', user_id: RAJA.id, role: 'store_admin', granted_by: null });
    const r = await run(['--email', RAJA.email, '--yes']);
    expect(r.code, all(r)).toBe(0);
    expect(all(r)).toContain('already store_admin');
    expect(db.staff_roles).toHaveLength(1);
  });

  it('AC-28 without --yes it asks, and a typed "yes" grants', async () => {
    const r = await run(['--email', RAJA.email], { input: 'yes\n' });
    expect(r.code, all(r)).toBe(0);
    expect(r.stdout).toContain(url);
    expect(db.staff_roles).toHaveLength(1);
  });

  for (const answer of ['no\n', 'y\n', 'YES please\n', '']) {
    it(`AC-28 answer ${JSON.stringify(answer)} aborts: non-zero exit, nothing written`, async () => {
      const r = await run(['--email', RAJA.email], { input: answer });
      expect(r.stdout).toContain(url); // the target was shown before asking
      expect(r.code).not.toBe(0);
      expect(inserts()).toHaveLength(0);
      expect(db.staff_roles).toHaveLength(0);
      expectNoKey(r);
    });
  }

  it('AC-29 unknown email → exit 1 with "No account with that email. Sign in once first"', async () => {
    const r = await run(['--email', 'e2e-nobody@sannidhi.test', '--yes']);
    expect(r.code).toBe(1);
    expect(all(r)).toContain('No account with that email. Sign in once first');
    expect(inserts()).toHaveLength(0);
    expectNoKey(r);
  });

  it('AC-29 the lookup is exact: "first_admin@…" does not match "firstxadmin@…"', async () => {
    const r = await run(['--email', 'first_admin@sannidhi.test', '--yes']);
    expect(r.code).toBe(1);
    expect(all(r)).toContain('No account with that email. Sign in once first');
    expect(db.staff_roles).toHaveLength(0);
  });

  it('AC-29 missing SUPABASE_URL → exit 1 naming it, no request', async () => {
    const r = await run(['--email', RAJA.email, '--yes'], { env: { SUPABASE_URL: undefined } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('SUPABASE_URL');
    expect(requests).toHaveLength(0);
    expectNoKey(r);
  });

  it('AC-29 missing SUPABASE_SERVICE_ROLE_KEY → exit 1 naming it, no request', async () => {
    const r = await run(['--email', RAJA.email, '--yes'], { env: { SUPABASE_SERVICE_ROLE_KEY: undefined, SUPABASE_SECRET_KEY: undefined } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(requests).toHaveLength(0);
  });

  it('FR-10 missing --email → exit 1 with usage, no request', async () => {
    const r = await run(['--yes']);
    expect(r.code).toBe(1);
    expect(all(r)).toMatch(/--email/);
    expect(requests).toHaveLength(0);
  });

  it('FR-10 an invalid --email → exit 1, no request', async () => {
    const r = await run(['--email', 'not-an-email', '--yes']);
    expect(r.code).toBe(1);
    expect(all(r)).toMatch(/--email|email/i);
    expect(all(r)).not.toMatch(/Cannot find module|ERR_MODULE_NOT_FOUND/);
    expect(requests).toHaveLength(0);
  });

  it('AC-29 an API failure → exit 1, no key and no stack trace in the output', async () => {
    db.failInsert = true;
    const r = await run(['--email', RAJA.email, '--yes']);
    expect(r.code).toBe(1);
    expectNoKey(r);
    expect(all(r)).not.toMatch(/\n\s+at .+\.(ts|js|mjs):\d+/);
  });

  it('AC-29 a wrong key (401) → exit 1, key never printed', async () => {
    const r = await run(['--email', RAJA.email, '--yes'], { env: { SUPABASE_SERVICE_ROLE_KEY: `${KEY}-wrong` } });
    expect(r.stdout).toContain(url);
    expect(r.code).toBe(1);
    expect(all(r)).not.toContain(`${KEY}-wrong`);
    expect(db.staff_roles).toHaveLength(0);
  });
});
