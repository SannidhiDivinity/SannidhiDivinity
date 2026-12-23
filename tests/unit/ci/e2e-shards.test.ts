// CI e2e shards guard (ci.yml e2e job runs `playwright test --shard=${{ matrix.shard }}/4`; plan.md
// "builder · shard dependency fix · 2026-12-23"). Additive; Raja approved the 3-shard test change, 2026-12-23.
// Lists the real Playwright suite (`playwright test --list --reporter=json`, no browser, no server) unsharded and
// with --shard=1/4 to 4/4, and checks that sharding neither loses nor repeats a test:
//   - shard totals sum to the unsharded total;
//   - the union of the shards equals the unsharded list, with no test in two shards and none twice in one shard;
//   - @local-only tests (project `exclusive`, AC-21) are listed only in the last shard (4/4), and only under
//     `exclusive`; mobile-360/desktop never list them in any shard;
//   - with the hosted zero-growth exclusion (E2E_GREP_INVERT) no shard lists a @local-only test;
//   - --shard combined with CLI --grep / --grep-invert / -g refuses to start (teardown projects ignore CLI grep,
//     so @local-only tests would leak through it).
// Builder contract (playwright.config.ts): when --shard is given, `exclusive` holds the @local-only tests only in
// the last shard and every other test is listed in exactly one shard; --shard with CLI grep throws.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PLAYWRIGHT = join(ROOT, 'node_modules', '.bin', 'playwright');
const SHARDS = 4; // 04a P10: fourth shard (Raja approved 2026-12-23 20:50 UTC, plan gate)
const HOSTED_EXCLUSION = '@writes|@local-mail|@local-only';

type Entry = { key: string; project: string; tags: string[] };

function cleanEnv(env: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env, ...env };
  delete e.BASE_URL;
  delete e.CI;
  if (!('E2E_GREP_INVERT' in env)) delete e.E2E_GREP_INVERT;
  return e;
}

/** One entry per (project, test): the unit Playwright schedules and shards. */
function list(args: string[] = [], env: Record<string, string> = {}): { entries: Entry[]; errors: unknown[] } {
  const out = execFileSync(PLAYWRIGHT, ['test', '--list', '--reporter=json', ...args], {
    cwd: ROOT,
    env: cleanEnv(env),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  type RawSpec = { title: string; tags: string[]; file: string; line: number; column: number; tests: { projectName: string }[] };
  type Suite = { title?: string; specs?: RawSpec[]; suites?: Suite[] };
  const json = JSON.parse(out.slice(out.indexOf('{'))) as { suites: Suite[]; errors: unknown[] };
  const entries: Entry[] = [];
  const walk = (s: Suite, path: string[]) => {
    for (const sp of s.specs ?? []) {
      const tags = sp.tags.map((t) => (t.startsWith('@') ? t : `@${t}`));
      for (const t of sp.tests) {
        entries.push({
          key: `${t.projectName} ${sp.file}:${sp.line}:${sp.column} ${[...path, sp.title].join(' > ')}`,
          project: t.projectName,
          tags,
        });
      }
    }
    for (const c of s.suites ?? []) walk(c, c.title ? [...path, c.title] : path);
  };
  for (const s of json.suites) walk(s, []);
  return { entries, errors: json.errors };
}

/** Runs playwright --list expecting failure; returns the combined output. */
function listFails(args: string[]): string {
  try {
    execFileSync(PLAYWRIGHT, ['test', '--list', ...args], {
      cwd: ROOT,
      env: cleanEnv(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    expect(err.status, 'non-zero exit').not.toBe(0);
    return `${err.stdout ?? ''}\n${err.stderr ?? ''}`;
  }
  throw new Error(`playwright test --list ${args.join(' ')} exited 0; expected it to refuse --shard with CLI grep`);
}

const dupes = (keys: string[]): string[] => keys.filter((k, i) => keys.indexOf(k) !== i);
const isLocalOnly = (e: Entry) => e.tags.includes('@local-only');

let full: Entry[];
const shards: Entry[][] = [];

beforeAll(() => {
  const unsharded = list();
  expect(unsharded.errors).toEqual([]);
  full = unsharded.entries;
  for (let n = 1; n <= SHARDS; n++) {
    const s = list([`--shard=${n}/${SHARDS}`]);
    expect(s.errors, `shard ${n}/${SHARDS}`).toEqual([]);
    shards.push(s.entries);
  }
}, 180_000);

describe('CI e2e shards (--shard=n/4): every test runs exactly once', () => {
  it('PLAN-CI the unsharded list is non-trivial and holds @local-only tests under `exclusive`', () => {
    expect(full.length).toBeGreaterThan(100);
    expect(dupes(full.map((e) => e.key))).toEqual([]);
    const local = full.filter(isLocalOnly);
    expect(local.length).toBeGreaterThan(0);
    expect([...new Set(local.map((e) => e.project))]).toEqual(['exclusive']);
  });

  it('PLAN-CI every shard lists some tests, and the shard totals sum to the unsharded total', () => {
    for (const [i, s] of shards.entries()) expect(s.length, `shard ${i + 1}/${SHARDS}`).toBeGreaterThan(0);
    expect(shards.reduce((n, s) => n + s.length, 0)).toBe(full.length);
  });

  it('PLAN-CI no test is listed twice, within a shard or across shards', () => {
    for (const [i, s] of shards.entries()) expect(dupes(s.map((e) => e.key)), `shard ${i + 1}/${SHARDS}`).toEqual([]);
    expect(dupes(shards.flat().map((e) => e.key))).toEqual([]);
  });

  it('PLAN-CI the union of the shards equals the unsharded list', () => {
    const union = new Set(shards.flat().map((e) => e.key));
    const all = new Set(full.map((e) => e.key));
    expect([...all].filter((k) => !union.has(k))).toEqual([]);
    expect([...union].filter((k) => !all.has(k))).toEqual([]);
  });

  it('AC-21 @local-only tests are listed only in the last shard, only under `exclusive`, and all of them', () => {
    for (const [i, s] of shards.slice(0, -1).entries()) {
      expect(s.filter(isLocalOnly).map((e) => e.key), `shard ${i + 1}/${SHARDS}`).toEqual([]);
      expect(s.filter((e) => e.project === 'exclusive').map((e) => e.key), `shard ${i + 1}/${SHARDS}`).toEqual([]);
    }
    const last = shards[SHARDS - 1];
    const local = last.filter(isLocalOnly);
    expect(local.filter((e) => e.project !== 'exclusive').map((e) => e.key)).toEqual([]);
    expect(last.filter((e) => e.project === 'exclusive' && !isLocalOnly(e)).map((e) => e.key)).toEqual([]);
    expect(local.map((e) => e.key).sort()).toEqual(full.filter(isLocalOnly).map((e) => e.key).sort());
  });

  it('Zero-growth 2 with E2E_GREP_INVERT (hosted exclusion) the last shard lists no @local-only test', () => {
    const hosted = list([`--shard=${SHARDS}/${SHARDS}`], { E2E_GREP_INVERT: HOSTED_EXCLUSION });
    expect(hosted.errors).toEqual([]);
    expect(hosted.entries.filter(isLocalOnly).map((e) => e.key)).toEqual([]);
    expect(hosted.entries.filter((e) => e.project === 'exclusive').map((e) => e.key)).toEqual([]);
  }, 60_000);
});

describe('CI e2e shards: --shard refuses CLI grep filters (teardown projects ignore them)', () => {
  const cases: [string, string[]][] = [
    ['--grep-invert <x>', ['--shard=1/3', '--grep-invert', '@writes']],
    ['--grep=<x>', ['--shard=3/3', '--grep=@smoke']],
    ['--grep <x>', ['--shard', '2/3', '--grep', '@smoke']],
    ['-g <x>', ['--shard=3/3', '-g', '@smoke']],
  ];
  for (const [name, args] of cases) {
    it(`PLAN-CI --shard with ${name} exits non-zero with the config error`, () => {
      expect(listFails(args)).toMatch(/--shard cannot be combined with CLI --grep/);
    }, 60_000);
  }
});
