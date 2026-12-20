// Step 5 — CI workflow `.github/workflows/ci.yml` (spec §6.5, AC-30/31/32, zero-growth rule 1).
// The regression.yml part (AC-33, C8, C9, hosted grep-invert) is added to this file in step 17.
// Static checks only: the real proof is the first PR run (AC-30 wall-clock, evidence artifacts).
// Contract (builder): jobs exactly changes, quality, db, e2e, ci-result; suites gated on
// `needs.changes.outputs.code == 'true'`; no `secrets.` anywhere in ci.yml; every suite job ends with
// `npm run regression:summary -- --job <job>` and an `actions/upload-artifact@v4` step, both `if: always()`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CI_PATH = join(ROOT, '.github/workflows/ci.yml');

type Obj = { [key: string]: YamlValue };
type Step = Obj & { name?: string; uses?: string; run?: string; if?: string; with?: Obj; env?: Obj; shell?: string };
type Job = Obj & { needs?: string | string[]; if?: string; steps?: Step[]; 'timeout-minutes'?: number; outputs?: Obj; env?: Obj };

const asObj = (v: YamlValue | undefined): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const raw = (): string => readFileSync(CI_PATH, 'utf8');
const workflow = (): Obj => asObj(parseYaml(raw()));
const jobs = (): Record<string, Job> => asObj(workflow().jobs) as Record<string, Job>;
const job = (name: string): Job => {
  const j = jobs()[name];
  expect(j, `job ${name} exists`).toBeDefined();
  return j;
};
const steps = (name: string): Step[] => (job(name).steps ?? []) as Step[];
const needsOf = (j: Job): string[] => (Array.isArray(j.needs) ? j.needs.map(String) : j.needs ? [String(j.needs)] : []);
const stepText = (s: Step): string => JSON.stringify(s);
const indexOfStep = (name: string, pattern: RegExp): number => steps(name).findIndex((s) => pattern.test(stepText(s)));
const SUITE_JOBS = ['quality', 'db', 'e2e'] as const;

describe('yaml-lite helper (self-check so failures below point at ci.yml, not the parser)', () => {
  it('parses nested maps, same-indent sequences, block scalars and flow lists', () => {
    const doc = asObj(
      parseYaml(
        [
          'on:',
          '  push:',
          '    branches: [main]',
          'jobs:',
          '  a:',
          '    steps:',
          '    - uses: x/y@v1',
          '      with:',
          '        path: |',
          '          one/',
          '          two/',
          '    - run: echo "k: v" # trailing comment',
        ].join('\n'),
      ),
    );
    expect(asObj(asObj(doc.on).push).branches).toEqual(['main']);
    const s = (asObj(asObj(doc.jobs).a).steps as Step[]) ?? [];
    expect(s[0].uses).toBe('x/y@v1');
    expect(asObj(s[0].with).path).toBe('one/\ntwo/\n');
    expect(s[1].run).toBe('echo "k: v"');
  });
});

describe('ci.yml (spec §6.5)', () => {
  it('AC-30 ci.yml exists', () => {
    expect(existsSync(CI_PATH)).toBe(true);
  });

  it('AC-30 runs on pull_request and on push to main', () => {
    const on = asObj(workflow().on);
    expect('pull_request' in on).toBe(true);
    const branches = asObj(on.push).branches;
    expect(Array.isArray(branches) ? branches : [branches]).toContain('main');
  });

  it('AC-30 concurrency group per ref, cancelling superseded PR runs', () => {
    const c = asObj(workflow().concurrency);
    expect(String(c.group)).toMatch(/ci-.*github\.ref/);
    const cancel = c['cancel-in-progress'];
    expect(cancel === true || /pull_request/.test(String(cancel))).toBe(true);
  });

  it('AC-30 token permissions are read-only (contents: read, nothing writes)', () => {
    expect(asObj(workflow().permissions).contents).toBe('read');
    expect(raw()).not.toMatch(/:\s*write\b/);
    expect(raw()).not.toMatch(/permissions:\s*write-all/);
  });

  it('AC-30 has exactly the jobs changes, quality, db, e2e, ci-result', () => {
    expect(Object.keys(jobs()).sort()).toEqual(['changes', 'ci-result', 'db', 'e2e', 'quality']);
  });

  it('AC-30 PR CI uses no repository secrets (ephemeral stacks only, zero-growth rule 1)', () => {
    expect(raw()).not.toMatch(/secrets\./);
    expect(raw()).not.toMatch(/SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD|--project-ref|supabase link/);
  });

  it('AC-30 every action is pinned to a version tag, never a branch', () => {
    const uses = Object.values(jobs()).flatMap((j) => ((j.steps ?? []) as Step[]).map((s) => s.uses).filter(Boolean));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(String(u), String(u)).toMatch(/^[\w.-]+\/[\w./-]+@(v\d[\w.]*|[0-9a-f]{40})$/);
  });

  it('AC-32 changes job exposes a `code` output and lists changed files in the job summary', () => {
    const c = job('changes');
    expect(String(asObj(c.outputs).code ?? '')).toMatch(/\$\{\{\s*steps\.[\w-]+\.outputs\.code\s*\}\}/);
    expect(JSON.stringify(c)).toMatch(/GITHUB_STEP_SUMMARY/);
  });

  it('AC-32 docs-only filter: `code` is false only for sdlc/** and **/*.md changes', () => {
    const text = JSON.stringify(job('changes'));
    expect(text).toContain('sdlc/**');
    expect(text).toContain('**/*.md');
    expect(text).toMatch(/dorny\/paths-filter@v3|git diff --name-only/);
  });

  it.each(SUITE_JOBS)('AC-30 %s needs changes and runs only when code changed', (name) => {
    const j = job(name);
    expect(needsOf(j)).toContain('changes');
    expect(String(j.if ?? '')).toMatch(/needs\.changes\.outputs\.code\s*==\s*'true'/);
  });

  it('AC-30 timeouts: quality 10, db 10, e2e 15 minutes', () => {
    expect(job('quality')['timeout-minutes']).toBe(10);
    expect(job('db')['timeout-minutes']).toBe(10);
    expect(job('e2e')['timeout-minutes']).toBe(15);
  });

  it.each(SUITE_JOBS)('AC-30 %s sets up Node from .nvmrc with the npm cache, then npm ci', (name) => {
    const setup = steps(name).find((s) => String(s.uses ?? '').startsWith('actions/setup-node@'));
    expect(setup, 'setup-node step').toBeDefined();
    expect(asObj(setup?.with)['node-version-file']).toBe('.nvmrc');
    expect(asObj(setup?.with).cache).toBe('npm');
    expect(indexOfStep(name, /npm ci\b/)).toBeGreaterThan(-1);
  });

  it('AC-30 quality runs lint → typecheck → unit (JUnit) → build → check:bundle, in that order', () => {
    const order = [
      /npm run lint/,
      /npm run typecheck/,
      /vitest run.*--reporter=junit.*test-results\/unit\/junit\.xml|npm run test\b/,
      /npm run build/,
      /npm run check:bundle/,
    ].map((p) => indexOfStep('quality', p));
    for (const i of order) expect(i).toBeGreaterThan(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('AC-31 quality writes unit JUnit to test-results/unit/junit.xml', () => {
    const text = JSON.stringify(job('quality'));
    // either explicit reporter flags or CI=true, which vitest.config.ts turns into the junit reporter
    expect(/test-results\/unit\/junit\.xml/.test(text) || /"CI":\s*"?true"?/.test(text)).toBe(true);
  });

  it('AC-30 quality build uses dummy public Supabase env (no secret)', () => {
    const build = steps('quality').find((s) => /npm run build/.test(String(s.run ?? '')));
    const env = { ...asObj(job('quality').env), ...asObj(build?.env) };
    expect(Object.keys(env)).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(Object.keys(env).some((k) => /^NEXT_PUBLIC_SUPABASE_(ANON|PUBLISHABLE)_KEY$/.test(k))).toBe(true);
    expect(Object.keys(env).some((k) => /SERVICE_ROLE|SECRET_KEY/.test(k))).toBe(false);
  });

  it('AC-30 db uses supabase/setup-cli@v1 pinned to the package.json CLI version', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
    const cli = steps('db').find((s) => String(s.uses ?? '').startsWith('supabase/setup-cli@v1'));
    expect(cli, 'setup-cli step').toBeDefined();
    expect(String(asObj(cli?.with).version)).toBe(pkg.devDependencies.supabase);
  });

  it('AC-30 db starts Postgres only (`supabase db start`) and tees pgTAP output with pipefail', () => {
    const start = indexOfStep('db', /supabase db start/);
    expect(start).toBeGreaterThan(-1);
    expect(JSON.stringify(job('db'))).not.toMatch(/supabase start\b/);
    const testIdx = indexOfStep('db', /(supabase test db|npm run test:db).*\|\s*tee\s+test-results\/db\/pgtap\.tap/);
    expect(testIdx).toBeGreaterThan(start);
    const testStep = steps('db')[testIdx];
    expect(/set -o pipefail|set -euo pipefail|set -eo pipefail/.test(String(testStep.run)) || testStep.shell === 'bash').toBe(true);
  });

  it('PLAN-5 db checks src/types/database.ts against the migrations (scripts/check-db-types.sh)', () => {
    expect(indexOfStep('db', /scripts\/check-db-types\.sh/)).toBeGreaterThan(indexOfStep('db', /supabase db start/));
    const script = readFileSync(join(ROOT, 'scripts/check-db-types.sh'), 'utf8');
    expect(script).toMatch(/supabase gen types typescript --local/);
    expect(script).toMatch(/\bdiff\b/);
    expect(script).toMatch(/src\/types\/database\.ts/);
  });

  it('AC-30 e2e starts a local stack without unused services but keeps auth, rest, kong and mail', () => {
    const start = steps('e2e').find((s) => /supabase start\b/.test(String(s.run ?? '')));
    expect(start, 'supabase start step').toBeDefined();
    const cmd = String(start?.run);
    const excluded = (/(?:-x|--exclude)[\s=]+([\w,-]+)/.exec(cmd)?.[1] ?? '').split(',');
    expect(excluded).toContain('studio');
    for (const keep of ['gotrue', 'postgrest', 'kong', 'mailpit', 'inbucket']) expect(excluded).not.toContain(keep);
  });

  it('AC-30 e2e exports the local stack env (`supabase status -o env`) to later steps', () => {
    const s = steps('e2e').find((x) => /supabase status (-o|--output)[\s=]env/.test(String(x.run ?? '')));
    expect(s, 'status step').toBeDefined();
    expect(String(s?.run)).toMatch(/GITHUB_ENV/);
  });

  it('AC-30 e2e caches Playwright browsers and installs chromium with deps', () => {
    const cache = steps('e2e').find((s) => String(s.uses ?? '').startsWith('actions/cache@'));
    expect(String(asObj(cache?.with).path ?? '')).toContain('~/.cache/ms-playwright');
    expect(indexOfStep('e2e', /npx playwright install --with-deps chromium/)).toBeGreaterThan(-1);
  });

  it('AC-30 e2e builds the app, then runs the Playwright suite', () => {
    const build = indexOfStep('e2e', /npm run build/);
    const run = indexOfStep('e2e', /npm run test:e2e|npx playwright test/);
    expect(build).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(build);
  });

  it.each(SUITE_JOBS)('AC-31 %s runs regression:summary for its job with if: always()', (name) => {
    const s = steps(name).find((x) => /npm run regression:summary -- --job/.test(String(x.run ?? '')));
    expect(s, 'summary step').toBeDefined();
    expect(String(s?.run)).toMatch(new RegExp(`--job\\s+${name}\\b`));
    expect(String(s?.if ?? '')).toMatch(/always\(\)/);
  });

  it.each(SUITE_JOBS)('AC-31 %s uploads evidence: name, paths, if: always(), 90 days', (name) => {
    const s = steps(name).find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(s, 'upload-artifact step').toBeDefined();
    expect(String(s?.if ?? '')).toMatch(/always\(\)/);
    const w = asObj(s?.with);
    expect(String(w.name).replace(/\s+/g, '')).toBe(`evidence-ci-\${{github.run_id}}-${name}`);
    const paths = String(w.path);
    expect(paths).toContain('test-results/');
    expect(paths).toContain('playwright-report/');
    expect(Number(w['retention-days'])).toBe(90);
    // summary runs before the upload so summary.json is in the artifact
    const summaryIdx = indexOfStep(name, /regression:summary/);
    const uploadIdx = indexOfStep(name, /actions\/upload-artifact@v4/);
    expect(summaryIdx).toBeGreaterThan(-1);
    expect(summaryIdx).toBeLessThan(uploadIdx);
  });

  it('AC-32 ci-result always runs, needs every job and fails on failure or cancellation', () => {
    const j = job('ci-result');
    expect(String(j.if ?? '')).toMatch(/always\(\)/);
    expect(needsOf(j).sort()).toEqual(['changes', 'db', 'e2e', 'quality']);
    const text = JSON.stringify(j);
    expect(text).toMatch(/failure/);
    expect(text).toMatch(/cancelled/);
  });
});
