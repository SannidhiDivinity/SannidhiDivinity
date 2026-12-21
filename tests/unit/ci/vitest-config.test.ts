// 02 step 1 — vitest configs split (spec C12, Part C §7 gap 1, plan step 1).
// `npm run test` (vitest.config.ts) must never pick up tests/db/** (needs a live DB) or tests/perf/**
// (needs the volume stack); vitest.db.config.ts runs only tests/db/**, vitest.perf.config.ts only
// tests/perf/**; both in the node environment with JUnit written to test-results/{db,perf}/.
// Behavioural: asks vitest itself (`vitest list --filesOnly --json`) which files each config would run,
// with throwaway probe files dropped into tests/db, tests/perf and tests/unit for the duration.
// Both DB and perf configs set `fileParallelism: false` (files share one database / app server).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const VITEST = join(ROOT, 'node_modules/vitest/vitest.mjs');
const PROBE_NAME = 'zz-vitest-config-probe.test.ts';
const PROBES = ['tests/db', 'tests/perf', 'tests/unit/ci'].map((d) => join(d, PROBE_NAME));
const created: string[] = [];
const createdDirs: string[] = [];

function list(config?: string): string[] {
  const args = [VITEST, 'list', '--filesOnly', '--json', ...(config ? ['-c', config] : [])];
  const out = execFileSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, CI: '', DB_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const start = out.indexOf('[');
  const files = JSON.parse(out.slice(start)) as { file: string }[];
  return files.map((f) => relative(ROOT, f.file).split('\\').join('/'));
}

async function loadConfig(file: string): Promise<unknown> {
  const prev = process.env.CI;
  process.env.CI = 'true';
  try {
    const mod = (await import(`${pathToFileURL(join(ROOT, file)).href}?t=${Date.now()}`)) as { default: unknown };
    const cfg = mod.default;
    return typeof cfg === 'function' ? await (cfg as (env: object) => unknown)({ command: 'serve', mode: 'test' }) : cfg;
  } finally {
    if (prev === undefined) delete process.env.CI;
    else process.env.CI = prev;
  }
}

/** Every `environment` value anywhere in the config (top level and projects). */
function environments(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => environments(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'environment' && typeof v === 'string') out.push(v);
      else environments(v, out);
    }
  }
  return out;
}

beforeAll(() => {
  for (const p of PROBES) {
    const abs = join(ROOT, p);
    if (existsSync(abs)) continue;
    const dir = join(abs, '..');
    if (!existsSync(dir)) createdDirs.push(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(abs, "import { it } from 'vitest';\nit('probe', () => {});\n");
    created.push(abs);
  }
});

afterAll(() => {
  for (const abs of created) rmSync(abs, { force: true });
  for (const dir of createdDirs) rmSync(dir, { recursive: true, force: true });
});

describe('vitest configs (C12)', () => {
  it('C12 the default config (npm run test) lists no tests/db/** or tests/perf/** file', () => {
    const files = list();
    expect(files).toContain(`tests/unit/ci/${PROBE_NAME}`);
    expect(files.filter((f) => f.startsWith('tests/db/') || f.startsWith('tests/perf/'))).toEqual([]);
  }, 120_000);

  it('C12 vitest.db.config.ts lists only tests/db/** (incl. the concurrency and seed tests)', () => {
    const files = list('vitest.db.config.ts');
    expect(files).toEqual(expect.arrayContaining([
      `tests/db/${PROBE_NAME}`,
      'tests/db/stock-concurrency.test.ts',
      'tests/db/seed-idempotency.test.ts',
    ]));
    expect(files.filter((f) => !f.startsWith('tests/db/'))).toEqual([]);
  }, 120_000);

  it('C12 vitest.perf.config.ts lists only tests/perf/**', () => {
    const files = list('vitest.perf.config.ts');
    expect(files).toContain(`tests/perf/${PROBE_NAME}`);
    expect(files.filter((f) => !f.startsWith('tests/perf/'))).toEqual([]);
  }, 120_000);

  it.each([
    ['vitest.db.config.ts', 'test-results/db/'],
    ['vitest.perf.config.ts', 'test-results/perf/'],
  ])('C12 %s runs in the node environment and writes JUnit to %s (in CI)', async (file, dir) => {
    const cfg = await loadConfig(file);
    const envs = environments(cfg);
    expect(envs.length, 'environment is set explicitly').toBeGreaterThan(0);
    expect([...new Set(envs)]).toEqual(['node']);
    const text = JSON.stringify(cfg);
    expect(text).toMatch(/junit/);
    expect(text).toContain(dir);
    // DB/perf files share one database (and one app server): they must not run files in parallel
    expect(text, 'fileParallelism: false').toMatch(/"fileParallelism":false/);
  });
});
