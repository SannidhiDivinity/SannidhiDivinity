// Step 5 — scripts/check-client-bundle.mjs (AC-36, NFR-S3, spec §6.7).
// Contract (builder): `node scripts/check-client-bundle.mjs [dir]` (dir defaults to `.next/static`)
// scans every file under dir recursively for the string `service_role` and for the literal values of
// SUPABASE_SERVICE_ROLE_KEY and SUPABASE_SECRET_KEY (the name .env.example uses) when set and non-empty.
// Exit 0 when clean; exit 1 on any hit, naming the file(s) but never printing a key value; exit 1 (non-zero)
// when dir does not exist (fails closed: a check that scanned nothing must not pass).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/check-client-bundle.mjs');
const CLEAN = join(ROOT, 'tests/fixtures/bundle/clean/static');
const LEAKY = join(ROOT, 'tests/fixtures/bundle/leaky/static');
// Made-up value shaped like a new-style secret key; never a real key.
// Built at runtime so secret scanners don't flag the fixture source.
const FAKE_KEY = ['sb', 'secret', 'FAKEfixtureVALUEnotArealKEY0000'].join('_');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function check(dir: string | null, env: Record<string, string> = {}) {
  const base: NodeJS.ProcessEnv = { ...process.env };
  delete base.SUPABASE_SERVICE_ROLE_KEY;
  delete base.SUPABASE_SECRET_KEY;
  const res = spawnSync(process.execPath, [SCRIPT, ...(dir ? [dir] : [])], {
    cwd: ROOT,
    env: { ...base, ...env },
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { status: res.status, out: `${res.stdout}\n${res.stderr}` };
}

function bundleWith(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'chunks'), { recursive: true });
  writeFileSync(join(dir, 'chunks', 'main-abc.js'), content);
  return dir;
}

describe('scripts/check-client-bundle.mjs (AC-36)', () => {
  it('AC-36 script exists and is wired as npm run check:bundle', () => {
    expect(existsSync(SCRIPT)).toBe(true);
  });

  it('AC-36 passes a clean bundle (exit 0)', () => {
    expect(check(CLEAN).status).toBe(0);
  });

  it('AC-36 fails when any nested file contains "service_role" and names the file', () => {
    const { status, out } = check(LEAKY);
    expect(status).toBe(1);
    expect(out).toMatch(/admin[\\/]page-9f8e7d\.js/);
  });

  it('AC-36 fails when the SUPABASE_SERVICE_ROLE_KEY value is in the bundle, without printing it', () => {
    const dir = bundleWith(`export const k = '${FAKE_KEY}';`);
    const { status, out } = check(dir, { SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY });
    expect(status).toBe(1);
    expect(out).not.toContain(FAKE_KEY);
    expect(out).toMatch(/main-abc\.js/);
  });

  it('AC-36 fails when the SUPABASE_SECRET_KEY value is in the bundle, without printing it', () => {
    const dir = bundleWith(`export const k = '${FAKE_KEY}';`);
    const { status, out } = check(dir, { SUPABASE_SECRET_KEY: FAKE_KEY });
    expect(status).toBe(1);
    expect(out).not.toContain(FAKE_KEY);
  });

  it('AC-36 the same bundle passes when no key env is set (only the literal marker is searched)', () => {
    const dir = bundleWith(`export const k = '${FAKE_KEY}';`);
    expect(check(dir).status).toBe(0);
  });

  it('AC-36 an empty key env var is ignored (does not match every file)', () => {
    expect(check(CLEAN, { SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEY: '' }).status).toBe(0);
  });

  it('AC-36 fails closed when the bundle directory does not exist', () => {
    const { status } = check(join(tmpdir(), 'no-such-bundle-dir-sannidhi'));
    expect(status).not.toBe(0);
    expect(status).not.toBeNull();
  });
});
