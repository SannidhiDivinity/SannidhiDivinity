// Step 5 — scripts/regression-summary.ts (spec §6.7, Part C §5, AC-31).
// Contract (builder):
//   `tsx scripts/regression-summary.ts --job <name>` run from the repo root (cwd) reads
//   test-results/unit/junit.xml, test-results/db/*.tap (raw or pg_prove --verbose TAP; also
//   test-results/db/junit.xml if present) and test-results/e2e/results.json (Playwright JSON;
//   test-results/e2e/junit.xml is the same run, never counted twice).
//   It writes test-results/summary.json:
//     { job: string, suites: Array<{ suite: 'unit'|'db'|'e2e', passed, failed, skipped, durationMs,
//                                    failures: Array<{ name, message }> }> }   (one entry per suite found)
//   When TAP exists and test-results/db/junit.xml does not, it writes test-results/db/junit.xml from the TAP.
//   It appends a markdown table whose columns start `| Suite | Passed | Failed | Skipped |` to
//   $GITHUB_STEP_SUMMARY (stdout when unset). Always exits 0 (the job's own steps carry pass/fail).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/regression-summary.ts');
const TSX = join(ROOT, 'node_modules/.bin/tsx');

type Suite = {
  suite: string;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  failures: { name: string; message: string }[];
};
type Summary = { job: string; suites: Suite[] };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function workspace(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'regsum-'));
  dirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

function run(cwd: string, args: string[], withSummaryFile = true) {
  const summaryFile = join(cwd, 'step-summary.md');
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY;
  if (withSummaryFile) env.GITHUB_STEP_SUMMARY = summaryFile;
  const res = spawnSync(TSX, [SCRIPT, ...args], { cwd, env, encoding: 'utf8', timeout: 30_000 });
  const md = withSummaryFile && existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : '';
  const summaryPath = join(cwd, 'test-results/summary.json');
  const summary = existsSync(summaryPath) ? (JSON.parse(readFileSync(summaryPath, 'utf8')) as Summary) : null;
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, md, summary };
}

const suite = (s: Summary | null, name: string): Suite | undefined => s?.suites.filter((x) => x.suite === name)[0];

const UNIT_JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="vitest tests" tests="3" failures="1" errors="0" skipped="1" time="1.25">
  <testsuite name="tests/unit/validation/staff-roles.test.ts" tests="3" failures="1" errors="0" skipped="1" time="1.25">
    <testcase classname="tests/unit/validation/staff-roles.test.ts" name="AC-19 accepts a valid grant" time="0.5"></testcase>
    <testcase classname="tests/unit/validation/staff-roles.test.ts" name="AC-19 rejects an unknown role" time="0.75">
      <failure message="expected true to be false" type="AssertionError">AssertionError: expected true to be false</failure>
    </testcase>
    <testcase classname="tests/unit/validation/staff-roles.test.ts" name="AC-19 pending case" time="0">
      <skipped/>
    </testcase>
  </testsuite>
</testsuites>
`;

// pg_prove --verbose style output as produced by `supabase test db`
const PGTAP = `supabase/tests/01_schema.test.sql .. 
1..3
ok 1 - AC-27 every public table has id, created_at, updated_at
not ok 2 - AC-27 updated_at is bumped on update
# Failed test 2: "AC-27 updated_at is bumped on update"
#          have: 2000-01-01
#          want: 2026-12-20
ok 3 - AC-27 skipped check # SKIP no data
Failed 1/3 subtests 
supabase/tests/02_profiles.test.sql .. 
1..1
ok 1 - AC-7 profile created on sign-up
ok
Test Summary Report
Files=2, Tests=4,  0 wallclock secs
Result: FAIL
`;

const E2E_JSON = JSON.stringify({
  config: {},
  suites: [
    {
      title: 'smoke/smoke.spec.ts',
      file: 'smoke/smoke.spec.ts',
      specs: [
        {
          title: 'AC-34 home renders the brand',
          ok: true,
          tests: [{ projectName: 'desktop', status: 'expected', results: [{ status: 'passed', duration: 1200 }] }],
        },
      ],
      suites: [
        {
          title: 'nested describe',
          specs: [
            {
              title: 'AC-34 health returns ok',
              ok: false,
              tests: [
                {
                  projectName: 'desktop',
                  status: 'unexpected',
                  results: [{ status: 'failed', duration: 800, error: { message: 'Expected 200, received 503' } }],
                },
              ],
            },
            {
              title: 'A11Y-13 mobile only',
              ok: true,
              tests: [{ projectName: 'desktop', status: 'skipped', results: [{ status: 'skipped', duration: 0 }] }],
            },
            {
              title: 'A11Y-15 flaky but passed',
              ok: true,
              tests: [
                {
                  projectName: 'mobile-360',
                  status: 'flaky',
                  results: [
                    { status: 'failed', duration: 300, error: { message: 'timeout' } },
                    { status: 'passed', duration: 200 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  errors: [],
  stats: { startTime: '2026-12-20T00:00:00.000Z', duration: 2500, expected: 2, unexpected: 1, skipped: 1, flaky: 1 },
});

const E2E_JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="4" failures="1" skipped="1" errors="0" time="2.5">
  <testsuite name="smoke/smoke.spec.ts" tests="4" failures="1" skipped="1" time="2.5">
    <testcase name="AC-34 home renders the brand" time="1.2"/>
    <testcase name="AC-34 health returns ok" time="0.8"><failure message="Expected 200, received 503"/></testcase>
    <testcase name="A11Y-13 mobile only" time="0"><skipped/></testcase>
    <testcase name="A11Y-15 flaky but passed" time="0.5"/>
  </testsuite>
</testsuites>
`;

describe('scripts/regression-summary.ts (AC-31)', () => {
  it('AC-31 script exists', () => {
    expect(existsSync(SCRIPT)).toBe(true);
  });

  it('AC-31 summarises unit JUnit: counts, duration and failure names/messages', () => {
    const cwd = workspace({ 'test-results/unit/junit.xml': UNIT_JUNIT });
    const { status, summary, stderr } = run(cwd, ['--job', 'quality']);
    expect(status, stderr).toBe(0);
    expect(summary?.job).toBe('quality');
    const unit = suite(summary, 'unit');
    expect(unit).toMatchObject({ passed: 1, failed: 1, skipped: 1 });
    expect(typeof unit?.durationMs).toBe('number');
    expect(unit?.durationMs).toBeGreaterThanOrEqual(0);
    expect(unit?.failures).toHaveLength(1);
    expect(unit?.failures[0].name).toContain('AC-19 rejects an unknown role');
    expect(unit?.failures[0].message).toContain('expected true to be false');
  });

  it('AC-31 summarises pgTAP output (pg_prove verbose) and converts it to db/junit.xml', () => {
    const cwd = workspace({ 'test-results/db/pgtap.tap': PGTAP });
    const { status, summary, stderr } = run(cwd, ['--job', 'db']);
    expect(status, stderr).toBe(0);
    const db = suite(summary, 'db');
    expect(db).toMatchObject({ passed: 2, failed: 1, skipped: 1 });
    expect(db?.failures[0].name).toContain('AC-27 updated_at is bumped on update');
    const junitPath = join(cwd, 'test-results/db/junit.xml');
    expect(existsSync(junitPath)).toBe(true);
    const junit = readFileSync(junitPath, 'utf8');
    expect(junit.match(/<testcase\b/g)).toHaveLength(4);
    expect(junit.match(/<failure\b/g)).toHaveLength(1);
    expect(junit.match(/<skipped\b/g)).toHaveLength(1);
    expect(junit).toContain('AC-7 profile created on sign-up');
  });

  it('AC-31 escapes XML special characters when writing db/junit.xml', () => {
    const cwd = workspace({ 'test-results/db/pgtap.tap': '1..1\nok 1 - AC-22 SA <admin> & "co"\n' });
    run(cwd, ['--job', 'db']);
    const junit = readFileSync(join(cwd, 'test-results/db/junit.xml'), 'utf8');
    expect(junit).toContain('&lt;admin&gt; &amp;');
    expect(junit).not.toContain('<admin>');
  });

  it('AC-31 summarises Playwright results.json (flaky counts as passed) without double-counting junit', () => {
    const cwd = workspace({ 'test-results/e2e/results.json': E2E_JSON, 'test-results/e2e/junit.xml': E2E_JUNIT });
    const { status, summary, stderr } = run(cwd, ['--job', 'e2e']);
    expect(status, stderr).toBe(0);
    expect(summary?.suites.filter((s) => s.suite === 'e2e')).toHaveLength(1);
    const e2e = suite(summary, 'e2e');
    expect(e2e).toMatchObject({ passed: 2, failed: 1, skipped: 1 });
    expect(e2e?.failures).toHaveLength(1);
    expect(e2e?.failures[0].name).toContain('AC-34 health returns ok');
    expect(e2e?.failures[0].message).toContain('Expected 200, received 503');
  });

  it('AC-31 writes a Suite | Passed | Failed | Skipped table to $GITHUB_STEP_SUMMARY', () => {
    const cwd = workspace({ 'test-results/unit/junit.xml': UNIT_JUNIT, 'test-results/db/pgtap.tap': PGTAP });
    const { md } = run(cwd, ['--job', 'quality']);
    expect(md).toMatch(/\|\s*Suite\s*\|\s*Passed\s*\|\s*Failed\s*\|\s*Skipped\s*\|/);
    expect(md).toMatch(/\|\s*unit\s*\|\s*1\s*\|\s*1\s*\|\s*1\s*\|/);
    expect(md).toMatch(/\|\s*db\s*\|\s*2\s*\|\s*1\s*\|\s*1\s*\|/);
    expect(md).toContain('quality');
  });

  it('AC-31 prints the table to stdout when GITHUB_STEP_SUMMARY is unset', () => {
    const cwd = workspace({ 'test-results/unit/junit.xml': UNIT_JUNIT });
    const { stdout, status } = run(cwd, ['--job', 'quality'], false);
    expect(status).toBe(0);
    expect(stdout).toMatch(/\|\s*unit\s*\|\s*1\s*\|\s*1\s*\|\s*1\s*\|/);
  });

  it('AC-31 exits 0 with an empty summary when no results exist (a crashed job still uploads evidence)', () => {
    const cwd = workspace({});
    const { status, summary, stderr } = run(cwd, ['--job', 'e2e']);
    expect(status, stderr).toBe(0);
    expect(summary).toEqual({ job: 'e2e', suites: [] });
  });

  it('AC-31 exits 0 on malformed input and still writes summary.json', () => {
    const cwd = workspace({ 'test-results/unit/junit.xml': '<testsuites><testcase name="x"', 'test-results/e2e/results.json': '{not json' });
    const { status, summary } = run(cwd, ['--job', 'quality']);
    expect(status).toBe(0);
    expect(summary?.job).toBe('quality');
  });
});
