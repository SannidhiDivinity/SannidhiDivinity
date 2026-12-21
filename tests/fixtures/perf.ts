// Perf harness for tests/perf/** (02 AC-30, AC-31; C12 gate is tester-owned; C14 server time = TTFB).
// Ephemeral volume stack only: the DB URL goes through assertLocalDbUrl and the app URL must be local too, so the
// perf suite can never write to or load-test a hosted environment.
//
// The volume seed is run and timed HERE (once per database): the first perf file that finds no `vol-` rows runs
// `tsx scripts/seed-volume.ts`, timing it with the test's own clock, and records the run in
// test-results/perf/volume-seed.json. CI therefore must not run `seed:volume` as a separate step
// (tests/unit/ci/workflows.test.ts).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PgClient } from './pg-local';
import { localDbUrl } from './pg-local';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const PERF_DIR = join(ROOT, 'test-results', 'perf');
export const SEED_RECORD = join(PERF_DIR, 'volume-seed.json');
export const PERF_JSON = join(PERF_DIR, 'perf.json');

export const WARMUPS = 5;
export const SAMPLES = 50;
export const P95_BUDGET_MS = 300;
export const SEED_BUDGET_MS = 60_000;

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/** The app under test: PERF_BASE_URL, else BASE_URL, else next start's default. Refuses any non-local host. */
export function perfBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.PERF_BASE_URL || env.BASE_URL || 'http://127.0.0.1:3000';
  const u = new URL(raw);
  if (!LOCAL_HOSTS.has(u.hostname)) throw new Error(`perf: refusing non-local app host "${u.hostname}" (only 127.0.0.1/localhost)`);
  return raw.replace(/\/+$/, '');
}

export type SeedRecord = { startedAt: string; finishedAt: string; durationMs: number; exitCode: number | null; output: string };

export async function volumeProductCount(owner: PgClient): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(`select count(*)::int as n from public.products where slug like 'vol-%'`);
  return rows[0].n;
}

function runSeed(): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const tsx = join(ROOT, 'node_modules', '.bin', 'tsx');
    const child = spawn(tsx, [join(ROOT, 'scripts', 'seed-volume.ts')], {
      cwd: ROOT,
      env: { ...process.env, DB_URL: localDbUrl() },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => (output += String(d)));
    child.stderr.on('data', (d) => (output += String(d)));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output: output.slice(-4000) }));
  });
}

/**
 * Runs the volume seed once per database and returns the timed record. When `vol-` rows already exist, returns the
 * record left by the run that seeded them (null if none: the seed ran outside the perf suite, so it was not timed).
 */
export async function ensureVolumeSeed(owner: PgClient): Promise<SeedRecord | null> {
  if ((await volumeProductCount(owner)) === 0) {
    const started = new Date();
    const t0 = performance.now();
    const { code, output } = await runSeed();
    const durationMs = Math.round(performance.now() - t0);
    const record: SeedRecord = { startedAt: started.toISOString(), finishedAt: new Date().toISOString(), durationMs, exitCode: code, output };
    mkdirSync(PERF_DIR, { recursive: true });
    writeFileSync(SEED_RECORD, JSON.stringify(record, null, 2));
    return record;
  }
  return existsSync(SEED_RECORD) ? (JSON.parse(readFileSync(SEED_RECORD, 'utf8')) as SeedRecord) : null;
}

/** Nearest-rank percentile (p in 0..1) of the samples. */
export function nearestRank(samples: readonly number[], p: number): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length)));
  return sorted[rank - 1];
}

export type Timed = { status: number; ttfbMs: number; body: string };

/** One GET; TTFB = time until the response headers arrive (fetch resolves), then the body is read. */
export async function timedGet(url: string): Promise<Timed> {
  const t0 = performance.now();
  const res = await fetch(url, { redirect: 'manual', headers: { 'cache-control': 'no-cache' } });
  const ttfbMs = performance.now() - t0;
  const body = await res.text();
  return { status: res.status, ttfbMs, body };
}

export type PerfResult = { target: string; url: string; n: number; p50: number; p95: number; max: number; budgetMs: number; pass: boolean };

/** 5 warm-ups, then 50 sequential timed GETs; every response must be HTTP 200. */
export async function measure(target: string, url: string): Promise<PerfResult> {
  for (let i = 0; i < WARMUPS; i++) {
    const r = await timedGet(url);
    if (r.status !== 200) throw new Error(`${target}: warm-up ${i + 1} returned HTTP ${r.status}`);
  }
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const r = await timedGet(url);
    if (r.status !== 200) throw new Error(`${target}: sample ${i + 1} returned HTTP ${r.status}`);
    samples.push(r.ttfbMs);
  }
  const round = (n: number) => Math.round(n * 10) / 10;
  const p95 = round(nearestRank(samples, 0.95));
  return {
    target,
    url,
    n: samples.length,
    p50: round(nearestRank(samples, 0.5)),
    p95,
    max: round(Math.max(...samples)),
    budgetMs: P95_BUDGET_MS,
    pass: p95 <= P95_BUDGET_MS,
  };
}

/** Evidence: test-results/perf/perf.json (uploaded 90 days by the perf job). */
export function writePerfJson(results: readonly PerfResult[], seed: SeedRecord | null): void {
  mkdirSync(dirname(PERF_JSON), { recursive: true });
  writeFileSync(
    PERF_JSON,
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA ?? null,
        runner: process.env.RUNNER_NAME ?? process.env.HOSTNAME ?? null,
        measuredAt: new Date().toISOString(),
        method: `TTFB, ${WARMUPS} warm-ups, ${SAMPLES} sequential samples, nearest-rank p95`,
        volumeSeedMs: seed?.durationMs ?? null,
        results,
      },
      null,
      2,
    ),
  );
}
