// 02 step 16 — pure parts of the perf harness (tests/fixtures/perf.ts): nearest-rank p95 and the local-only app URL
// guard (the perf suite never load-tests a hosted environment).
import { describe, expect, it } from 'vitest';
import { nearestRank, P95_BUDGET_MS, perfBaseUrl, SAMPLES, SEED_BUDGET_MS, WARMUPS } from '../../fixtures/perf';

describe('perf harness (AC-30, AC-31)', () => {
  it('AC-31 method constants: 5 warm-ups, 50 samples, 300 ms p95 budget; AC-30 60 s seed budget', () => {
    expect({ WARMUPS, SAMPLES, P95_BUDGET_MS, SEED_BUDGET_MS }).toEqual({ WARMUPS: 5, SAMPLES: 50, P95_BUDGET_MS: 300, SEED_BUDGET_MS: 60_000 });
  });

  it('AC-31 nearest-rank p95 of 1..50 is the 48th value; p50 the 25th; one sample is itself', () => {
    const xs = Array.from({ length: 50 }, (_, i) => 50 - i);
    expect(nearestRank(xs, 0.95)).toBe(48);
    expect(nearestRank(xs, 0.5)).toBe(25);
    expect(nearestRank([7], 0.95)).toBe(7);
    expect(Number.isNaN(nearestRank([], 0.95))).toBe(true);
  });

  it('AC-31 the app URL defaults to http://127.0.0.1:3000 and prefers PERF_BASE_URL over BASE_URL', () => {
    expect(perfBaseUrl({})).toBe('http://127.0.0.1:3000');
    expect(perfBaseUrl({ BASE_URL: 'http://localhost:3100/' })).toBe('http://localhost:3100');
    expect(perfBaseUrl({ PERF_BASE_URL: 'http://127.0.0.1:4000', BASE_URL: 'http://localhost:3100' })).toBe('http://127.0.0.1:4000');
  });

  it.each(['https://dev.example.test', 'http://10.0.0.5:3000', 'http://127.0.0.1.example.test'])(
    'Zero-growth 1 refuses a non-local app %s',
    (url) => {
      expect(() => perfBaseUrl({ BASE_URL: url })).toThrow(/non-local/);
    },
  );
});
