// scripts/redact-evidence.ts: secrets and session tokens stay out of the uploaded evidence and the job log.
// Contract (builder):
//   `tsx scripts/redact-evidence.ts <dir>...` rewrites every file under the given folders (missing folders are fine):
//     values of the secret env vars, Supabase auth cookies, JWTs and magic-link token hashes become [redacted];
//     the zip embedded in Playwright's HTML report is rewritten too; *.zip files (traces) are deleted; other bytes stay.
//   `tsx scripts/redact-evidence.ts --stream` does the same for stdin → stdout (the job log).
// All values below are made up.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/redact-evidence.ts');
const TSX = join(ROOT, 'node_modules/.bin/tsx');
const BYPASS = 'made-up-bypass-value-0001';
const COOKIE = 'base64-bWFkZS11cC1zZXNzaW9u';
const JWT = ['eyJhbGciOiJub25lIn0', 'eyJzdWIiOiJtYWRlLXVwIn0', 'c2lnbmF0dXJl'].join('.');
const HASH = 'pkce_madeuphash123';
const LEAKS = [BYPASS, COOKIE, JWT, HASH];
const LOG = [
  `- x-vercel-protection-bypass: ${BYPASS}`,
  `- cookie: sb-abc-auth-token.0=${COOKIE}; theme=light`,
  `- authorization: Bearer ${JWT}`,
  `- → GET https://dev.example/auth/confirm?token_hash=${HASH}&type=magiclink`,
].join('\n');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function workspace(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'redact-'));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const env = (bypass = BYPASS) => ({ ...process.env, VERCEL_AUTOMATION_BYPASS_SECRET: bypass, SUPABASE_SERVICE_ROLE_KEY: '' });
function redact(cwd: string, bypass?: string) {
  const res = spawnSync(TSX, [SCRIPT, 'test-results', 'playwright-report'], { cwd, encoding: 'utf8', env: env(bypass) });
  expect(res.status, res.stderr).toBe(0);
}
function expectClean(text: string) {
  for (const leak of LEAKS) expect(text).not.toContain(leak);
  expect(text).toContain('[redacted]');
  expect(text).toContain('theme=light');
  expect(text).toContain('&type=magiclink');
}

describe('redact-evidence', () => {
  it('cleans text files, keeps JSON valid and leaves other bytes alone', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x80]);
    const dir = workspace({
      'test-results/e2e/results.json': JSON.stringify({ message: LOG, title: 'விளக்கு' }),
      'test-results/e2e/artifacts/a/error-context.md': LOG,
      'test-results/e2e/artifacts/a/test-failed-1.png': png,
    });
    redact(dir);
    const json = JSON.parse(readFileSync(join(dir, 'test-results/e2e/results.json'), 'utf8')) as { message: string; title: string };
    expectClean(json.message);
    expect(json.title).toBe('விளக்கு');
    expectClean(readFileSync(join(dir, 'test-results/e2e/artifacts/a/error-context.md'), 'utf8'));
    expect(readFileSync(join(dir, 'test-results/e2e/artifacts/a/test-failed-1.png'))).toEqual(png);
  });

  it("cleans the zip embedded in Playwright's HTML report and deletes trace zips", () => {
    const src = workspace({ 'report.json': JSON.stringify({ message: LOG }) });
    execFileSync('zip', ['-q', 'r.zip', 'report.json'], { cwd: src });
    const zip = readFileSync(join(src, 'r.zip'));
    const open = '<template id="playwrightReportBase64">data:application/zip;base64,';
    const dir = workspace({
      'playwright-report/index.html': `<html>${open}${zip.toString('base64')}</template></html>`,
      'playwright-report/data/trace.zip': zip,
    });
    redact(dir);
    expect(existsSync(join(dir, 'playwright-report/data/trace.zip'))).toBe(false);
    const html = readFileSync(join(dir, 'playwright-report/index.html'), 'utf8');
    const embedded = html.slice(html.indexOf(open) + open.length, html.indexOf('</template>'));
    writeFileSync(join(src, 'out.zip'), Buffer.from(embedded, 'base64'));
    const report = execFileSync('unzip', ['-p', 'out.zip', 'report.json'], { cwd: src, encoding: 'utf8' });
    expectClean((JSON.parse(report) as { message: string }).message);
  });

  it('an unset secret redacts nothing by itself, and missing folders are fine', () => {
    const dir = workspace({ 'test-results/a.txt': 'plain text' });
    redact(dir, '');
    expect(readFileSync(join(dir, 'test-results/a.txt'), 'utf8')).toBe('plain text');
  });

  it('--stream cleans the job log', () => {
    const res = spawnSync(TSX, [SCRIPT, '--stream'], { input: `${LOG}\n`, encoding: 'utf8', env: env() });
    expect(res.status, res.stderr).toBe(0);
    expectClean(res.stdout);
  });
});
