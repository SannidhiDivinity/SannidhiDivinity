// Step 5 — CI workflow `.github/workflows/ci.yml` (spec §6.5, AC-30/31/32, zero-growth rule 1).
// The regression.yml part (AC-33, C8, C9, hosted grep-invert) is added to this file in step 17.
// Static checks only: the real proof is the first PR run (AC-30 wall-clock, evidence artifacts).
// Contract (builder): jobs exactly changes, quality, db, e2e, perf (02), ci-result; suites gated on
// `needs.changes.outputs.code == 'true'`; no `secrets.` anywhere in ci.yml; every suite job ends with
// `npm run regression:summary -- --job <job>` and an `actions/upload-artifact@v4` step, both `if: always()`.
// 03b (Raja approved 2026-12-23, decision cmsg_01NtNaPTFi59NvidjVHM2Lc7NDCq31EXgPerXJ1V8Zexcp): e2e is a matrix
// `strategy: { fail-fast: false, matrix: { shard: [1, 2, 3, 4] } }`, timeout 15 per shard, test step
// `npm run test:e2e -- ... --shard=${{ matrix.shard }}/4`, summary `--job e2e-${{ matrix.shard }}`, artifact
// `evidence-ci-${{ github.run_id }}-e2e-${{ matrix.shard }}` (if: always(), 90 days). quality and db unchanged.
// 04a P10 (Raja approved 2026-12-23 20:50 UTC, plan gate "Approve and start building"): three shards become four;
// the 15-minute timeout and every other assertion stay.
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
// 03b e2e shard matrix (Raja approved 2026-12-23, decision cmsg_01NtNaPTFi59NvidjVHM2Lc7NDCq31EXgPerXJ1V8Zexcp).
const E2E_SHARDS = [1, 2, 3, 4]; // 04a P10: fourth shard (Raja, 2026-12-23)
const E2E_SUMMARY_RUN = 'npm run regression:summary -- --job e2e-${{ matrix.shard }}';
const E2E_ARTIFACT_NAME = 'evidence-ci-${{github.run_id}}-e2e-${{matrix.shard}}';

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

  // 02 adds the path-filtered `perf` job (Raja approved this test change, 2026-12-21; 02 spec AC-31).
  it('AC-30 has exactly the jobs changes, quality, db, e2e, perf, ci-result', () => {
    expect(Object.keys(jobs()).sort()).toEqual(['changes', 'ci-result', 'db', 'e2e', 'perf', 'quality']);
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

  // 03b: e2e runs as a 3-shard matrix, so its summary is per shard: `--job e2e-${{ matrix.shard }}`
  // (Raja approved this test change, 2026-12-23, decision cmsg_01NtNaPTFi59NvidjVHM2Lc7NDCq31EXgPerXJ1V8Zexcp).
  it.each(SUITE_JOBS)('AC-31 %s runs regression:summary for its job with if: always()', (name) => {
    const s = steps(name).find((x) => /npm run regression:summary -- --job/.test(String(x.run ?? '')));
    expect(s, 'summary step').toBeDefined();
    if (name === 'e2e') expect(String(s?.run).replace(/\s+/g, ' ').trim()).toBe(E2E_SUMMARY_RUN);
    else expect(String(s?.run)).toMatch(new RegExp(`--job\\s+${name}\\b`));
    expect(String(s?.if ?? '')).toMatch(/always\(\)/);
  });

  it.each(SUITE_JOBS)('AC-31 %s uploads evidence: name, paths, if: always(), 90 days', (name) => {
    const s = steps(name).find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(s, 'upload-artifact step').toBeDefined();
    expect(String(s?.if ?? '')).toMatch(/always\(\)/);
    const w = asObj(s?.with);
    // e2e: one artifact per shard (upload-artifact@v4 refuses duplicate names); quality and db unchanged.
    // Raja approved this test change, 2026-12-23 (decision cmsg_01NtNaPTFi59NvidjVHM2Lc7NDCq31EXgPerXJ1V8Zexcp).
    const expectedName = name === 'e2e' ? E2E_ARTIFACT_NAME : `evidence-ci-\${{github.run_id}}-${name}`;
    expect(String(w.name).replace(/\s+/g, '')).toBe(expectedName);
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

  // 03b: e2e runs as a 3-shard matrix, each shard on its own ephemeral stack, 15 min each (timeout assertion
  // above unchanged). Raja approved this test change, 2026-12-23
  // (decision cmsg_01NtNaPTFi59NvidjVHM2Lc7NDCq31EXgPerXJ1V8Zexcp).
  it('AC-30 e2e is a 4-shard matrix (fail-fast false, shard [1, 2, 3, 4]); quality and db are not', () => {
    const strategy = asObj(job('e2e').strategy);
    expect(strategy['fail-fast']).toBe(false);
    expect(Object.keys(asObj(strategy.matrix))).toEqual(['shard']);
    expect(asObj(strategy.matrix).shard).toEqual(E2E_SHARDS);
    expect(job('quality').strategy).toBeUndefined();
    expect(job('db').strategy).toBeUndefined();
  });

  it('AC-30 e2e runs exactly its shard of the Playwright suite (--shard=${{ matrix.shard }}/4)', () => {
    const runs = steps('e2e').filter((s) => /npm run test:e2e|npx playwright test/.test(String(s.run ?? '')));
    expect(runs).toHaveLength(1);
    const cmd = String(runs[0].run).replace(/\s+/g, ' ');
    expect(cmd).toContain('--shard=${{ matrix.shard }}/4');
    expect(cmd.match(/--shard/g)).toHaveLength(1);
    expect(cmd).not.toMatch(/--grep|--project|--last-failed|--only-changed/);
    expect(String(runs[0].if ?? '')).not.toMatch(/always\(\)/);
    expect(runs[0]['continue-on-error']).toBeUndefined();
  });

  it('AC-32 ci-result always runs, needs every job and fails on failure or cancellation', () => {
    const j = job('ci-result');
    expect(String(j.if ?? '')).toMatch(/always\(\)/);
    // 02 adds `perf` (Raja approved this test change, 2026-12-21; 02 spec AC-31).
    expect(needsOf(j).sort()).toEqual(['changes', 'db', 'e2e', 'perf', 'quality']);
    const text = JSON.stringify(j);
    expect(text).toMatch(/failure/);
    expect(text).toMatch(/cancelled/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Step 17 — `.github/workflows/regression.yml` (spec §6.6, AC-33, C8, C9, zero-growth rules 1–4).
// Contract (builder):
//   on: schedule cron '30 20 * * *' (02:00 IST, target dev) + workflow_dispatch inputs target (choice
//       dev|staging|prod, default dev) and base_url (optional).
//   concurrency group `regression-${{ inputs.target || 'dev' }}`, cancel-in-progress false.
//   permissions: contents read at top level; only `notify` gets issues: write.
//   jobs (at least): quality, db (C8: unit + pgTAP on an ephemeral stack, no environment, no secrets),
//       e2e-hosted, migration-drift, hosted-checks (dev/staging only), smoke (prod only), notify.
//   The target is written as `inputs.target || 'dev'` so schedule runs (no inputs) target dev.
//   Jobs that read hosted secrets declare `environment: ${{ inputs.target || 'dev' }}`.
//   Hosted e2e excludes "@writes|@local-mail|@local-only" (CLI --grep-invert or env E2E_GREP_INVERT).
//   prod: `--grep @smoke` only, a guard step that exits 1 when the grep is missing, and no service-role
//       secret referenced anywhere in the job. Drift is compare-only (C9): never push/apply/repair/reset.
//   Every job except notify: regression:summary `--job <job>` + upload-artifact@v4
//       `evidence-regression-${{ inputs.target || 'dev' }}-${{ github.run_id }}-<job>`, 90 days, if: always().
//   notify: if failure() && schedule; needs every other job; gh issue create / comment on the open issue
//       labelled regression-failure, assigned to github.repository_owner, with the run link.
// ---------------------------------------------------------------------------------------------------------
const REG_PATH = join(ROOT, '.github/workflows/regression.yml');
const regRaw = (): string => readFileSync(REG_PATH, 'utf8');
const regWorkflow = (): Obj => asObj(parseYaml(regRaw()));
const regJobs = (): Record<string, Job> => asObj(regWorkflow().jobs) as Record<string, Job>;
const regJob = (name: string): Job => {
  const j = regJobs()[name];
  expect(j, `regression job ${name} exists`).toBeDefined();
  return j ?? ({} as Job);
};
const regSteps = (name: string): Step[] => (regJob(name).steps ?? []) as Step[];
const regStepIndex = (name: string, pattern: RegExp): number => regSteps(name).findIndex((s) => pattern.test(stepText(s)));
const TARGET_EXPR = /inputs\.target\s*\|\|\s*'dev'/;
const HOSTED_JOBS = ['e2e-hosted', 'migration-drift', 'hosted-checks'] as const;
const EPHEMERAL_JOBS = ['quality', 'db'] as const;
const SECRET_JOBS = [...HOSTED_JOBS, 'smoke'] as const;
const EVIDENCE_JOBS = [...EPHEMERAL_JOBS, ...HOSTED_JOBS, 'smoke'] as const;
const SERVICE_ROLE = /SERVICE_ROLE|SECRET_KEY|service_role/;
/** `if:` that keeps a job off prod: `(inputs.target || 'dev') != 'prod'`, or an explicit dev/staging test. */
const notOnProd = (cond: string): boolean =>
  /!=\s*'prod'/.test(cond) || (/==\s*'dev'/.test(cond) && /==\s*'staging'/.test(cond) && !/'prod'/.test(cond));
const onlyOnProd = (cond: string): boolean => /==\s*'prod'/.test(cond) && !/!=\s*'prod'/.test(cond);

describe('regression.yml (spec §6.6, AC-33, C8, C9)', () => {
  it('AC-33 regression.yml exists', () => {
    expect(existsSync(REG_PATH)).toBe(true);
  });

  it('AC-33 nightly schedule at 30 20 * * * (02:00 IST)', () => {
    const schedule = asObj(regWorkflow().on).schedule;
    const crons = (Array.isArray(schedule) ? schedule : []).map((s) => String(asObj(s).cron));
    expect(crons).toEqual(['30 20 * * *']);
  });

  it('AC-33 workflow_dispatch: target choice dev|staging|prod (default dev) and optional base_url', () => {
    const inputs = asObj(asObj(asObj(regWorkflow().on).workflow_dispatch).inputs);
    const target = asObj(inputs.target);
    expect(target.type).toBe('choice');
    expect(target.options).toEqual(['dev', 'staging', 'prod']);
    expect(target.default).toBe('dev');
    const baseUrl = asObj(inputs.base_url);
    expect('base_url' in inputs).toBe(true);
    expect(baseUrl.required === undefined || baseUrl.required === false).toBe(true);
  });

  it('AC-33 does not run on push or pull_request (PRs use ci.yml)', () => {
    const on = asObj(regWorkflow().on);
    expect(Object.keys(on).sort()).toEqual(['schedule', 'workflow_dispatch']);
  });

  it('AC-33 concurrency group regression-<target>, never cancelling a running regression', () => {
    const c = asObj(regWorkflow().concurrency);
    const group = String(c.group).replace(/\s+/g, '');
    expect(group).toBe("regression-${{inputs.target||'dev'}}");
    expect(c['cancel-in-progress']).toBe(false);
  });

  it('AC-33 permissions: contents read at the top; only notify may write (issues)', () => {
    expect(asObj(regWorkflow().permissions).contents).toBe('read');
    expect(regRaw()).not.toMatch(/write-all/);
    for (const [name, j] of Object.entries(regJobs())) {
      const perms = asObj(j.permissions);
      const writes = Object.entries(perms).filter(([, v]) => v === 'write').map(([k]) => k);
      if (name === 'notify') expect(writes).toEqual(['issues']);
      else expect(writes, `${name} writes`).toEqual([]);
    }
  });

  it('AC-33 has the jobs quality, db, e2e-hosted, migration-drift, hosted-checks, smoke, notify', () => {
    const names = Object.keys(regJobs());
    for (const n of ['quality', 'db', 'e2e-hosted', 'migration-drift', 'hosted-checks', 'smoke', 'notify']) {
      expect(names, n).toContain(n);
    }
  });

  it('AC-33 every action is pinned to a version tag, never a branch', () => {
    const uses = Object.values(regJobs()).flatMap((j) => ((j.steps ?? []) as Step[]).map((s) => s.uses).filter(Boolean));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(String(u), String(u)).toMatch(/^[\w.-]+\/[\w./-]+@(v\d[\w.]*|[0-9a-f]{40})$/);
  });

  it.each(HOSTED_JOBS)('AC-33 %s runs for dev and staging only (never prod)', (name) => {
    expect(notOnProd(String(regJob(name).if ?? '')), String(regJob(name).if)).toBe(true);
  });

  it('AC-33 smoke runs for prod only', () => {
    expect(onlyOnProd(String(regJob('smoke').if ?? '')), String(regJob('smoke').if)).toBe(true);
  });

  it.each(SECRET_JOBS)('AC-33 %s takes its secrets from environment ${{ inputs.target || \'dev\' }}', (name) => {
    expect(String(regJob(name).environment ?? '')).toMatch(TARGET_EXPR);
  });

  it('AC-33 the target always defaults to dev (schedule runs have no inputs)', () => {
    const refs = regRaw().match(/inputs\.target[^}\n]*/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(r, r).toMatch(TARGET_EXPR);
  });

  // ---- C8: unit + pgTAP on an ephemeral stack ------------------------------------------------------------
  it.each(EPHEMERAL_JOBS)('C8 %s is ephemeral: no environment, no secrets, never on prod', (name) => {
    const j = regJob(name);
    expect(j.environment, `${name} environment`).toBeUndefined();
    expect(JSON.stringify(j)).not.toMatch(/secrets\./);
    expect(JSON.stringify(j)).not.toMatch(/supabase link|--project-ref|--linked|SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD/);
    expect(notOnProd(String(j.if ?? '')), String(j.if)).toBe(true);
  });

  it('C8 quality runs the unit suite with JUnit output', () => {
    const text = JSON.stringify(regJob('quality'));
    expect(regStepIndex('quality', /npm ci\b/)).toBeGreaterThan(-1);
    expect(regStepIndex('quality', /vitest run|npm run test\b/)).toBeGreaterThan(-1);
    expect(/test-results\/unit\/junit\.xml/.test(text) || /"CI":\s*"?true"?/.test(text)).toBe(true);
  });

  it('C8 db starts an ephemeral Postgres from the migrations and tees pgTAP with pipefail', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
    const cli = regSteps('db').find((s) => String(s.uses ?? '').startsWith('supabase/setup-cli@v1'));
    expect(cli, 'setup-cli step').toBeDefined();
    expect(String(asObj(cli?.with).version)).toBe(pkg.devDependencies.supabase);
    const start = regStepIndex('db', /supabase db start/);
    expect(start).toBeGreaterThan(-1);
    const tap = regStepIndex('db', /(supabase test db|npm run test:db).*\|\s*tee\s+test-results\/db\/pgtap\.tap/);
    expect(tap).toBeGreaterThan(start);
    const s = regSteps('db')[tap];
    expect(/set -[a-z]*o pipefail|set -o pipefail/.test(String(s?.run)) || s?.shell === 'bash').toBe(true);
  });

  // ---- hosted e2e (zero-growth) -------------------------------------------------------------------------
  it('Zero-growth 1 e2e-hosted excludes @writes, @local-mail and @local-only', () => {
    const j = regJob('e2e-hosted');
    const text = JSON.stringify(j);
    const cli = /--grep-invert[\s=]+\\?["']?([^"'\\\s]+)/.exec(text)?.[1];
    const env = { ...asObj(regWorkflow().env), ...asObj(j.env), ...Object.assign({}, ...regSteps('e2e-hosted').map((s) => asObj(s.env))) };
    const envInvert = env.E2E_GREP_INVERT ? String(env.E2E_GREP_INVERT) : undefined;
    const exclusion = cli ?? envInvert ?? '';
    expect(exclusion.split('|').sort()).toEqual(['@local-mail', '@local-only', '@writes']);
    expect(text).not.toMatch(/--grep[\s=]+\\?["']?@writes/);
  });

  it('AC-33 e2e-hosted targets the deployed URL with admin-api OTP and E2E_TARGET=hosted', () => {
    const j = regJob('e2e-hosted');
    const text = JSON.stringify(j);
    expect(text).toMatch(/"E2E_TARGET":\s*"hosted"/);
    expect(text).toMatch(/"E2E_OTP_SOURCE":\s*"admin-api"/);
    expect(text).toMatch(/"BASE_URL":\s*"\$\{\{\s*inputs\.base_url\s*\|\|\s*vars\.BASE_URL\s*\}\}"/);
    expect(text).toMatch(/VERCEL_AUTOMATION_BYPASS_SECRET/);
    expect(text).toMatch(/secrets\.SUPABASE_SERVICE_ROLE_KEY/);
    expect(regStepIndex('e2e-hosted', /npm run test:e2e|npx playwright test|playwright test/)).toBeGreaterThan(-1);
    expect(regStepIndex('e2e-hosted', /npx playwright install( --with-deps)? chromium/)).toBeGreaterThan(-1);
  });

  it('Zero-growth 1 hosted jobs never start a local stack or write fixtures outside global setup', () => {
    for (const name of HOSTED_JOBS) {
      const text = JSON.stringify(regJob(name));
      expect(text, name).not.toMatch(/supabase (db )?start\b/);
      expect(text, name).not.toMatch(/grant:admin|grant-store-admin|purge-dev/);
    }
  });

  it('Zero-growth 4 e2e-hosted runs the growth guard (global teardown) and fails the job on growth', () => {
    // The guard lives in e2e/global-teardown.ts and only runs when E2E_TARGET=hosted and a service key is set.
    const text = JSON.stringify(regJob('e2e-hosted'));
    expect(text).toMatch(/"E2E_TARGET":\s*"hosted"/);
    expect(text).not.toMatch(/continue-on-error["']?:\s*true/);
    const teardown = readFileSync(join(ROOT, 'e2e/global-teardown.ts'), 'utf8');
    expect(teardown).toMatch(/assertNoGrowth/);
  });

  // ---- prod smoke ---------------------------------------------------------------------------------------
  it('AC-33 smoke runs @smoke only', () => {
    const run = regSteps('smoke').find((s) => /playwright test|npm run test:smoke|npm run test:e2e/.test(String(s.run ?? '')));
    expect(run, 'playwright step').toBeDefined();
    const text = JSON.stringify(regJob('smoke'));
    expect(/npm run test:smoke/.test(String(run?.run)) || /--grep[\s=]+\\?["']?@smoke/.test(text)).toBe(true);
    expect(text).not.toMatch(/--grep-invert/);
  });

  it('AC-33 smoke fails fast when the @smoke grep is missing (guard step before Playwright)', () => {
    const guard = regStepIndex('smoke', /@smoke[\s\S]*exit 1|exit 1[\s\S]*@smoke/);
    const run = regStepIndex('smoke', /playwright test|npm run test:smoke|npm run test:e2e/);
    expect(guard).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(run);
  });

  it('AC-33 prod has no service-role secret: smoke references none, nor does workflow-level env', () => {
    expect(JSON.stringify(regJob('smoke'))).not.toMatch(SERVICE_ROLE);
    expect(JSON.stringify(regJob('smoke'))).not.toMatch(/SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD/);
    expect(JSON.stringify(asObj(regWorkflow().env))).not.toMatch(/secrets\./);
  });

  it('AC-33 every job that references the service-role secret is kept off prod', () => {
    for (const [name, j] of Object.entries(regJobs())) {
      if (!SERVICE_ROLE.test(JSON.stringify(j))) continue;
      expect(notOnProd(String(j.if ?? '')), `${name}: ${String(j.if)}`).toBe(true);
    }
  });

  // ---- C9: drift compare only ---------------------------------------------------------------------------
  it('C9 migration-drift links the project and lists migrations (compare only)', () => {
    const text = JSON.stringify(regJob('migration-drift'));
    expect(text).toMatch(/supabase link --project-ref/);
    expect(text).toMatch(/supabase migration list --linked/);
    expect(text).toMatch(/secrets\.SUPABASE_ACCESS_TOKEN/);
    expect(text).toMatch(/secrets\.SUPABASE_DB_PASSWORD/);
    expect(text).toMatch(/vars\.SUPABASE_PROJECT_REF/);
    expect(text).toMatch(/exit 1|::error::/);
  });

  it('C9 nothing in regression.yml applies, repairs or resets a hosted database', () => {
    const raw = regRaw();
    expect(raw).not.toMatch(/supabase db push/);
    expect(raw).not.toMatch(/supabase migration (up|repair)/);
    expect(raw).not.toMatch(/supabase db reset[^\n]*--linked/);
    expect(raw).not.toMatch(/supabase (config push|secrets set)/);
  });

  // ---- hosted checks ------------------------------------------------------------------------------------
  // Updated in 02 (approved by Raja 2026-12-21): the "n/a until 02" placeholder became real catalogue checks
  // (catalogue latency + stock ledger drift). The service key is allowed only on the ledger-drift step
  // (asserted in detail by "the service-role key is set on the drift step only ..."); everywhere else in
  // the job it stays forbidden.
  it('AC-33 hosted-checks: auth settings, health p95 ≤ 800 ms over 20 calls, catalogue checks', () => {
    const j = regJob('hosted-checks');
    const text = JSON.stringify(j);
    expect(text).toMatch(/\/auth\/v1\/settings/);
    expect(text).toMatch(/\/api\/v1\/health/);
    expect(text).toMatch(/\b20\b/);
    expect(text).toMatch(/\b800\b/);
    expect(text).not.toMatch(/n\/a until 02/);
    expect(text).toMatch(/\/api\/v1\/catalogue\/products/);
    expect(text).toMatch(/\/rest\/v1\/rpc\/stock_ledger_drift/);
    const steps = regSteps('hosted-checks');
    const outsideDrift = { ...j, steps: steps.filter((s) => !/stock_ledger_drift/.test(JSON.stringify(s))) };
    expect(JSON.stringify(outsideDrift)).not.toMatch(SERVICE_ROLE);
  });

  // ---- evidence -----------------------------------------------------------------------------------------
  it.each(EVIDENCE_JOBS)('AC-31 %s writes a summary and uploads evidence (90 days, if: always())', (name) => {
    const summary = regSteps(name).find((x) => /npm run regression:summary -- --job/.test(String(x.run ?? '')));
    expect(summary, 'summary step').toBeDefined();
    expect(String(summary?.run)).toMatch(new RegExp(`--job\\s+${name}(\\s|$)`));
    expect(String(summary?.if ?? '')).toMatch(/always\(\)/);
    const up = regSteps(name).find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(up, 'upload-artifact step').toBeDefined();
    expect(String(up?.if ?? '')).toMatch(/always\(\)/);
    const w = asObj(up?.with);
    expect(String(w.name).replace(/\s+/g, '')).toBe(`evidence-regression-\${{inputs.target||'dev'}}-\${{github.run_id}}-${name}`);
    expect(String(w.path)).toContain('test-results/');
    expect(Number(w['retention-days'])).toBe(90);
    expect(regStepIndex(name, /regression:summary/)).toBeLessThan(regStepIndex(name, /actions\/upload-artifact@v4/));
  });

  // Playwright errors print request headers (bypass secret, session cookies), and evidence is widely readable.
  it.each(['e2e-hosted', 'smoke'])('%s redacts the log and the evidence, and uploads nothing if redaction fails', (name) => {
    const run = regSteps(name).find((x) => /playwright test|npm run test:smoke/.test(String(x.run ?? '')));
    expect(String(run?.run)).toMatch(/2>&1 \| npx tsx scripts\/redact-evidence\.ts --stream/);
    // `shell: bash` runs with -o pipefail, so a failing suite still fails the step.
    expect(run?.shell).toBe('bash');
    const redact = regSteps(name).find((x) => /redact-evidence\.ts test-results/.test(String(x.run ?? '')));
    expect(String(redact?.run)).toMatch(/redact-evidence\.ts test-results playwright-report \|\| rm -rf test-results playwright-report/);
    expect(String(redact?.if ?? '')).toMatch(/always\(\)/);
    const at = regStepIndex(name, /redact-evidence\.ts test-results/);
    expect(at).toBeGreaterThan(regStepIndex(name, /regression:summary/));
    expect(at).toBeLessThan(regStepIndex(name, /actions\/upload-artifact@v4/));
  });

  // ---- notify -------------------------------------------------------------------------------------------
  it('AC-33 notify runs only when a scheduled run failed, after every other job', () => {
    const j = regJob('notify');
    const cond = String(j.if ?? '');
    expect(cond).toMatch(/failure\(\)/);
    expect(cond).toMatch(/github\.event_name\s*==\s*'schedule'/);
    const others = Object.keys(regJobs()).filter((n) => n !== 'notify').sort();
    expect(needsOf(j).sort()).toEqual(others);
  });

  it('AC-33 notify opens or comments on the regression-failure issue, assigned to the owner, with the run link', () => {
    const text = JSON.stringify(regJob('notify'));
    expect(text).toMatch(/gh issue (list|create)/);
    expect(text).toMatch(/gh issue create/);
    expect(text).toMatch(/gh issue comment/);
    expect(text).toMatch(/regression-failure/);
    expect(text).toMatch(/--assignee[\s=]+\\?["']?\$\{\{\s*github\.repository_owner\s*\}\}|ASSIGNEE|OWNER/);
    expect(text).toMatch(/github\.repository_owner/);
    expect(text).toMatch(/github\.run_id/);
    expect(text).toMatch(/GH_TOKEN/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// 02 step 1 — ci.yml `db` job runs pgTAP + DBM on the seeded ephemeral stack; path-filtered `perf` job
// (plan 02 step 1, spec §7, AC-29, AC-31). Step 16 adds the perf job body (volume seed, next start,
// test:perf, evidence); here only its wiring.
// Contract (builder):
//   db:   `supabase db start` → load supabase/seed.sql with psql (`psql ... -f supabase/seed.sql`, DB URL
//         taken from the job env, e.g. `supabase status -o env` → $GITHUB_ENV, never a credentialed URL
//         literal in the file) → `npm run test:db | tee test-results/db/pgtap.tap` with pipefail.
//   changes: a second output `perf` from the same paths filter, true when the diff touches
//         supabase/**, src/server/services/catalogue*, src/app/(store)/** or src/app/api/v1/catalogue/**.
//   perf: needs changes, `if:` uses needs.changes.outputs.perf == 'true', no secrets; ci-result needs it.
// ---------------------------------------------------------------------------------------------------------
describe('ci.yml 02: db job with seed + DBM, perf job wiring (plan 02 step 1)', () => {
  const PERF_PATHS = ['supabase/**', 'src/server/services/catalogue*', 'src/app/(store)/**', 'src/app/api/v1/catalogue/**'];

  it('AC-29 db loads supabase/seed.sql with psql after `supabase db start` and before the tests', () => {
    const start = indexOfStep('db', /supabase db start/);
    const seed = indexOfStep('db', /psql\b[\s\S]*?(-f\s*|--file[=\s])supabase\/seed\.sql/);
    const tests = indexOfStep('db', /npm run test:db/);
    expect(start).toBeGreaterThan(-1);
    expect(seed, 'psql -f supabase/seed.sql step').toBeGreaterThan(start);
    expect(tests).toBeGreaterThan(seed);
  });

  it('AC-23 db runs `npm run test:db` (pgTAP + DBM), tee\'d to test-results/db/pgtap.tap with pipefail', () => {
    const i = indexOfStep('db', /npm run test:db.*\|\s*tee\s+test-results\/db\/pgtap\.tap/);
    expect(i).toBeGreaterThan(-1);
    const s = steps('db')[i];
    expect(/set -[a-z]*o pipefail/.test(String(s.run)) || s.shell === 'bash').toBe(true);
    expect(String(s.run)).toMatch(/set -[a-z]*o pipefail/);
  });

  it('AC-23 the DBM suite gets DB_URL from the stack, never from a credentialed URL literal', () => {
    const text = JSON.stringify(job('db'));
    expect(text).toMatch(/DB_URL/);
    const fromStatus = /supabase status (-o|--output)[\s=]env[\s\S]*GITHUB_ENV/.test(text);
    const fromExpr = /"DB_URL":\s*"\$\{\{/.test(text);
    expect(fromStatus || fromExpr, 'DB_URL exported from `supabase status -o env` or set from an expression').toBe(true);
    expect(raw()).not.toMatch(/postgres(ql)?:\/\/[^\s/@'"]+:[^\s/@'"]+@/);
  });

  it('AC-31 changes exposes a `perf` output filtered on the catalogue paths', () => {
    const c = job('changes');
    expect(String(asObj(c.outputs).perf ?? '')).toMatch(/\$\{\{\s*steps\.[\w-]+\.outputs\.perf\s*\}\}/);
    const text = JSON.stringify(c);
    for (const p of PERF_PATHS) expect(text, p).toContain(p);
  });

  it('AC-31 perf job needs changes, runs only when the perf filter matched, uses no secrets', () => {
    const p = job('perf');
    expect(needsOf(p)).toContain('changes');
    expect(String(p.if ?? '')).toMatch(/needs\.changes\.outputs\.perf\s*==\s*'true'/);
    expect(JSON.stringify(p)).not.toMatch(/secrets\./);
  });

  it('AC-31 ci-result also needs perf (a red perf job fails the required check; skipped is fine)', () => {
    expect(needsOf(job('ci-result'))).toContain('perf');
  });
});

// ---------------------------------------------------------------------------------------------------------
// 02 steps 16–17 — perf job body (ci.yml + regression.yml nightly; AC-30, AC-31), hosted-checks for the
// catalogue (AC-33, AC-28 bucket), and keeping DB-writing suites off hosted jobs (zero-growth rule 1).
// Contract (builder):
//   perf (ci.yml and regression.yml): ephemeral local Supabase (`supabase start`, keeping db, rest/PostgREST,
//     kong and auth; CLI pinned to package.json), env exported from `supabase status -o env` → $GITHUB_ENV (incl.
//     DB_URL; no credentialed URL literal), `npm run build`, the app started in the background with
//     `npm run start` / `next start` and waited for (curl/wait-on loop) BEFORE `npm run test:perf`.
//     The volume seed is run and timed BY the perf suite (tests/perf/**), so no workflow step runs
//     `seed:volume` / `seed-volume` itself. `scripts/perf-catalogue.ts` (explain analyze, informational) runs
//     after test:perf. Ends with `npm run regression:summary -- --job perf` + upload-artifact@v4 of test-results/
//     (90 days), both `if: always()`. No secrets, no environment, timeout ≤ 20 minutes; regression perf never on prod.
//   hosted-checks (regression.yml):
//     - the "n/a until 02" placeholder is replaced by real catalogue checks;
//     - catalogue speed: 20 GETs of ${BASE_URL}/api/v1/catalogue/products (bypass header), every call HTTP 200,
//       nearest-rank p95 written to the step summary, exit 1 when p95 > 800 ms;
//     - bucket: a read-only request under ${SUPABASE_URL}/storage/v1/ that fails the job unless bucket
//       `product-images` exists;
//     - ledger drift: GET ${SUPABASE_URL}/rest/v1/rpc/stock_ledger_drift must return [] (0 rows), else exit 1.
//       SUPABASE_SERVICE_ROLE_KEY is set in THAT step's env only (never job env, never another step), never
//       echoed (no `set -x`, no echo of the key), and the step refuses (exit 1) when SUPABASE_URL contains
//       vars.SANNIDHI_PROD_REF.
//     - every request in the job is GET/HEAD: no -X POST/PUT/PATCH/DELETE, no -d/--data/-F/--upload-file.
//   Hosted jobs (e2e-hosted, migration-drift, hosted-checks, smoke) never run pgTAP, DBM, perf or any seed;
//   no workflow runs `seed:catalogue` (Raja runs it by hand, step 19).
// ---------------------------------------------------------------------------------------------------------
describe('02 steps 16–17: perf job body, hosted catalogue checks, DB suites off hosted jobs', () => {
  type Find = (pattern: RegExp) => number;
  const perfJobs: [string, () => Job, () => Step[], Find][] = [
    ['ci.yml perf', () => job('perf'), () => steps('perf'), (p) => indexOfStep('perf', p)],
    ['regression.yml perf', () => regJob('perf'), () => regSteps('perf'), (p) => regStepIndex('perf', p)],
  ];

  describe.each(perfJobs)('%s (AC-31)', (_label, getJob, getSteps, find) => {
    it('AC-31 uses no secrets and no environment; timeout at most 20 minutes', () => {
      const j = getJob();
      expect(JSON.stringify(j)).not.toMatch(/secrets\./);
      expect(j.environment).toBeUndefined();
      expect(Number(j['timeout-minutes'])).toBeGreaterThan(0);
      expect(Number(j['timeout-minutes'])).toBeLessThanOrEqual(20);
    });

    it('AC-31 starts an ephemeral local Supabase with the CLI pinned, keeping db, rest, kong and auth', () => {
      const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
      const cli = getSteps().find((s) => String(s.uses ?? '').startsWith('supabase/setup-cli@v1'));
      expect(cli, 'setup-cli step').toBeDefined();
      expect(String(asObj(cli?.with).version)).toBe(pkg.devDependencies.supabase);
      const i = find(/supabase start\b/);
      expect(i, 'supabase start').toBeGreaterThan(-1);
      const cmd = String(getSteps()[i].run ?? '');
      const excluded = (/(?:-x|--exclude)[\s=]+([\w,-]+)/.exec(cmd)?.[1] ?? '').split(',');
      for (const keep of ['postgrest', 'kong', 'gotrue']) expect(excluded, keep).not.toContain(keep);
    });

    it('AC-31 exports the stack env (incl. DB_URL) from `supabase status -o env`, no credentialed URL literal', () => {
      const text = JSON.stringify(getJob());
      expect(text).toMatch(/supabase status (-o|--output)[\s=]env/);
      expect(text).toMatch(/GITHUB_ENV/);
      expect(text).toMatch(/DB_URL/);
      expect(text).not.toMatch(/postgres(ql)?:\/\/[^\s/@'"\\]+:[^\s/@'"\\]+@/);
    });

    it('AC-31 builds, starts the app in the background and waits for it, then runs npm run test:perf', () => {
      const start = find(/supabase start\b/);
      const build = find(/npm run build/);
      const app = find(/(npm run start|npx next start|next start)[^\n]*&|nohup[^\n]*(npm run start|next start)/);
      const wait = find(/wait-on|curl[^\n]*(--retry|until|for )|until curl|for i in/);
      const perf = find(/npm run test:perf/);
      expect(build, 'build').toBeGreaterThan(start);
      expect(app, 'app started in the background').toBeGreaterThan(build);
      expect(perf, 'test:perf').toBeGreaterThan(app);
      expect(wait, 'wait for the app').toBeGreaterThanOrEqual(app);
      expect(wait).toBeLessThanOrEqual(perf);
    });

    it('AC-30 the volume seed is run and timed by the perf suite, not by a separate workflow step', () => {
      for (const s of getSteps()) expect(String(s.run ?? ''), s.name ?? '').not.toMatch(/seed:volume|seed-volume|volume-seed\.sql/);
    });

    it('AC-31 explain analyze (scripts/perf-catalogue.ts) runs after test:perf', () => {
      const explain = find(/perf-catalogue/);
      expect(explain, 'perf-catalogue step').toBeGreaterThan(find(/npm run test:perf/));
    });

    it('AC-31 writes a perf summary and uploads test-results/ for 90 days, both if: always()', () => {
      const s = getSteps();
      const summary = s.find((x) => /npm run regression:summary -- --job\s+perf(\s|$)/.test(String(x.run ?? '')));
      expect(summary, 'summary --job perf').toBeDefined();
      expect(String(summary?.if ?? '')).toMatch(/always\(\)/);
      const up = s.find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
      expect(up, 'upload-artifact').toBeDefined();
      expect(String(up?.if ?? '')).toMatch(/always\(\)/);
      expect(String(asObj(up?.with).path)).toContain('test-results/');
      expect(Number(asObj(up?.with)['retention-days'])).toBe(90);
      expect(find(/regression:summary/)).toBeLessThan(find(/actions\/upload-artifact@v4/));
    });
  });

  it('AC-31 ci.yml perf evidence is named evidence-ci-<run id>-perf', () => {
    const up = steps('perf').find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(String(asObj(up?.with).name).replace(/\s+/g, '')).toBe('evidence-ci-${{github.run_id}}-perf');
  });

  it('AC-31 regression.yml perf runs nightly (never on prod) with evidence-regression-<target>-<run id>-perf', () => {
    const j = regJob('perf');
    expect(notOnProd(String(j.if ?? '')), String(j.if)).toBe(true);
    const up = regSteps('perf').find((x) => String(x.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(String(asObj(up?.with).name).replace(/\s+/g, '')).toBe(`evidence-regression-\${{inputs.target||'dev'}}-\${{github.run_id}}-perf`);
  });

  it('AC-31 the ci.yml perf placeholder is gone', () => {
    expect(JSON.stringify(job('perf'))).not.toMatch(/placeholder|lands in 02 step 16/);
  });

  // ---- hosted-checks (AC-33) ----------------------------------------------------------------------------
  const hc = () => regSteps('hosted-checks');
  const hcStep = (p: RegExp): Step | undefined => hc().find((s) => p.test(stepText(s)));

  it('AC-33 the "n/a until 02" catalogue placeholder is replaced by real checks', () => {
    expect(JSON.stringify(regJob('hosted-checks'))).not.toMatch(/n\/a until 02/);
  });

  it('AC-33 catalogue speed: 20 GETs of /api/v1/catalogue/products, HTTP 200 each, p95 to the summary, fails > 800 ms', () => {
    const s = hcStep(/\/api\/v1\/catalogue\/products/);
    expect(s, 'catalogue speed step').toBeDefined();
    const run = String(s?.run ?? '');
    expect(run).toMatch(/BASE_URL/);
    expect(run).toMatch(/seq 1 20|\b20\b/);
    expect(run).toMatch(/x-vercel-protection-bypass/);
    expect(run).toMatch(/!= "?200"?|-ne 200|http_code/);
    expect(run).toMatch(/0\.95/);
    expect(run).toMatch(/-gt 800|> 800/);
    expect(run).toMatch(/GITHUB_STEP_SUMMARY/);
    expect(run).toMatch(/exit 1/);
  });

  it('AC-28 / AC-33 bucket product-images must exist (read-only Storage request; fails otherwise)', () => {
    const s = hcStep(/product-images/);
    expect(s, 'bucket step').toBeDefined();
    const run = String(s?.run ?? '');
    expect(run).toMatch(/SUPABASE_URL[^\n]*\/storage\/v1\//);
    expect(run).toMatch(/exit 1|::error::/);
  });

  it('AC-33 ledger drift: GET /rest/v1/rpc/stock_ledger_drift must return 0 rows', () => {
    const s = hcStep(/\/rest\/v1\/rpc\/stock_ledger_drift/);
    expect(s, 'drift step').toBeDefined();
    const run = String(s?.run ?? '');
    expect(run).toMatch(/SUPABASE_URL[^\n]*\/rest\/v1\/rpc\/stock_ledger_drift/);
    expect(run).toMatch(/\[\]|length|jq/);
    expect(run).toMatch(/exit 1/);
  });

  it('AC-33 the service-role key is set on the drift step only, never echoed, and the step refuses prod', () => {
    const j = regJob('hosted-checks');
    expect(JSON.stringify(asObj(j.env)), 'job-level env').not.toMatch(SERVICE_ROLE);
    const holders = hc().filter((s) => SERVICE_ROLE.test(stepText(s)));
    expect(holders.map((s) => s.name), 'steps that touch the service key').toHaveLength(1);
    const drift = holders[0];
    expect(stepText(drift)).toMatch(/stock_ledger_drift/);
    expect(String(asObj(drift.env).SUPABASE_SERVICE_ROLE_KEY ?? '')).toMatch(/\$\{\{\s*secrets\.SUPABASE_SERVICE_ROLE_KEY\s*\}\}/);
    const run = String(drift.run ?? '');
    expect(run).not.toMatch(/set -[a-z]*x/);
    expect(run).not.toMatch(/(echo|printf)[^\n|]*\$\{?SUPABASE_SERVICE_ROLE_KEY/);
    expect(stepText(drift)).toMatch(/SANNIDHI_PROD_REF/);
    expect(run).toMatch(/exit 1/);
  });

  it('AC-33 hosted-checks only reads: every request is GET/HEAD', () => {
    for (const s of hc()) {
      const run = String(s.run ?? '');
      expect(run, s.name ?? '').not.toMatch(/(-X|--request)\s*["']?(POST|PUT|PATCH|DELETE)/i);
      expect(run, s.name ?? '').not.toMatch(/\s(-d|--data(-raw|-binary|-urlencode)?|-F|--form|-T|--upload-file)[\s=]/);
    }
  });

  // ---- zero growth: DB-writing suites never run on hosted jobs ------------------------------------------
  it.each([...HOSTED_JOBS, 'smoke'])('Zero-growth 1 %s runs no pgTAP, DBM, perf or seed', (name) => {
    const text = JSON.stringify(regJob(name));
    expect(text).not.toMatch(/supabase test db|npm run test:db|npm run test:perf|vitest\.(db|perf)\.config/);
    expect(text).not.toMatch(/seed:volume|seed-volume|seed:catalogue|seed-catalogue|supabase\/seed\.sql/);
  });

  it('§6.3 no workflow runs the dev seed script (Raja runs it by hand)', () => {
    expect(raw()).not.toMatch(/seed:catalogue|seed-catalogue/);
    expect(regRaw()).not.toMatch(/seed:catalogue|seed-catalogue/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// 03a step 1(c) — Storage in throwaway e2e stacks [D4] and the admin perf path filter [C20]
// (spec Part C §6 item 3, §4; Part A §7). Additive; Raja approved this test change, 2026-12-22.
// Contract (builder, plan step 6):
//   ci.yml `e2e`: `supabase start -x …` no longer excludes `storage-api`; `imgproxy` stays excluded.
//   regression.yml: any throwaway-stack job that runs Playwright (`supabase start` + playwright/test:e2e) does the
//     same. Every `supabase start -x` in either workflow keeps `imgproxy` excluded.
//   `db` jobs (both workflows) still start Postgres only (`supabase db start`, no Storage); `e2e-hosted` still
//     starts no local stack and keeps the zero-growth exclusion.
//   ci.yml `perf-filter` adds src/app/admin/catalogue/**, src/app/admin/inventory/**, src/server/services/admin-*
//     and src/server/services/stock* (the 02 PERF_PATHS assertion above is unchanged).
// ---------------------------------------------------------------------------------------------------------
describe('03a step 1(c): Storage in throwaway e2e stacks [D4], admin perf paths [C20]', () => {
  const excludedBy = (cmd: string): string[] => (/(?:-x|--exclude)[\s=]+([\w,-]+)/.exec(cmd)?.[1] ?? '').split(',');
  const startCmds = (list: Step[]): string[] =>
    list.map((s) => String(s.run ?? '')).filter((r) => /supabase start\b/.test(r));
  const runsPlaywright = (list: Step[]): boolean => list.some((s) => /npm run test:e2e|playwright test/.test(String(s.run ?? '')));
  const ADMIN_PERF_PATHS = [
    'src/app/admin/catalogue/**',
    'src/app/admin/inventory/**',
    'src/server/services/admin-*',
    'src/server/services/stock*',
  ];

  it('D4 ci.yml e2e starts storage-api (upload e2e on the real local Storage) and keeps imgproxy excluded', () => {
    const cmds = startCmds(steps('e2e'));
    expect(cmds.length, 'supabase start in e2e').toBe(1);
    expect(excludedBy(cmds[0])).not.toContain('storage-api');
    expect(excludedBy(cmds[0])).toContain('imgproxy');
  });

  it('D4 regression.yml throwaway-stack jobs that run Playwright start storage-api', () => {
    for (const [name, j] of Object.entries(regJobs())) {
      const list = (j.steps ?? []) as Step[];
      if (!runsPlaywright(list)) continue;
      for (const cmd of startCmds(list)) expect(excludedBy(cmd), `${name}: ${cmd}`).not.toContain('storage-api');
    }
  });

  it('D4 every `supabase start` in ci.yml and regression.yml keeps imgproxy excluded', () => {
    const all = [...Object.entries(jobs()), ...Object.entries(regJobs())].flatMap(([name, j]) =>
      startCmds((j.steps ?? []) as Step[]).map((cmd) => [name, cmd] as const),
    );
    expect(all.length).toBeGreaterThan(0);
    for (const [name, cmd] of all) expect(excludedBy(cmd), `${name}: ${cmd}`).toContain('imgproxy');
  });

  it('D4 the db jobs are unchanged: Postgres only (`supabase db start`), no Storage', () => {
    for (const [label, getJob] of [
      ['ci.yml db', () => job('db')],
      ['regression.yml db', () => regJob('db')],
    ] as const) {
      const text = JSON.stringify(getJob());
      expect(text, label).toMatch(/supabase db start/);
      expect(text, label).not.toMatch(/supabase start\b/);
    }
  });

  it('D4 e2e-hosted is unchanged: no local stack, zero-growth exclusion kept', () => {
    const text = JSON.stringify(regJob('e2e-hosted'));
    expect(text).not.toMatch(/supabase (db )?start\b/);
    expect(text).toMatch(/@writes\|@local-mail\|@local-only/);
  });

  it('C20 ci.yml perf-filter also matches the admin catalogue and inventory paths', () => {
    const filter = steps('changes').find((s) => s.id === 'perf-filter');
    expect(filter, 'perf-filter step').toBeDefined();
    const text = stepText(filter as Step);
    for (const p of ADMIN_PERF_PATHS) expect(text, p).toContain(p);
  });
});
