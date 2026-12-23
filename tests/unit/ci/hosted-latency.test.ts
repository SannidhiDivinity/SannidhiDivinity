// The hosted latency steps of regression.yml, run for real with a stand-in curl. One warm-up call absorbs a server
// waking up: its time is printed (visitors feel it too) but not judged. The 20 timed calls and the limit are unchanged.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseYaml } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
type Step = { name?: string; run?: string };
const workflow = parseYaml(readFileSync(join(ROOT, '.github/workflows/regression.yml'), 'utf8')) as unknown as {
  jobs: Record<string, { steps: Step[] }>;
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Runs a step; `calls[i]` is what curl answers to call i ("<status> <seconds>"), later calls get "200 0.300". */
function runStep(name: RegExp, calls: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'latency-'));
  dirs.push(dir);
  const script = workflow.jobs['hosted-checks'].steps.find((s) => name.test(s.name ?? ''))?.run ?? '';
  expect(script, `step ${name}`).not.toBe('');
  writeFileSync(join(dir, 'answers'), calls.map((c) => `${c}\n`).join(''));
  writeFileSync(
    join(dir, 'curl'),
    `#!/usr/bin/env bash\necho x >> "${dir}/count"\nn=$(wc -l < "${dir}/count")\na=$(sed -n "\${n}p" "${dir}/answers")\nprintf '%s' "\${a:-200 0.300}"\n`,
  );
  chmodSync(join(dir, 'curl'), 0o755);
  const res = spawnSync('bash', ['-c', script], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      BASE_URL: 'https://dev.example',
      VERCEL_AUTOMATION_BYPASS_SECRET: 'made-up',
      GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
    },
  });
  return { status: res.status, out: res.stdout + res.stderr, calls: readFileSync(join(dir, 'count'), 'utf8').trim().split('\n').length };
}

describe.each([
  ['health', /^Health latency/],
  ['catalogue', /^Catalogue API latency/],
])('%s latency', (_label, step) => {
  it('a slow warm-up call plus one slow timed call passes, and the warm-up time is printed', () => {
    const res = runStep(step, ['200 2.500', '200 0.300', '200 1.100']);
    expect(res.status, res.out).toBe(0);
    expect(res.out).toMatch(/warm-up call: 2500 ms/);
    expect(res.out).toMatch(/p95 over 20 calls: 300 ms/);
    expect(res.calls).toBe(21);
  });

  it('two slow timed calls still fail', () => {
    const res = runStep(step, ['200 0.300', '200 1.100', '200 1.100']);
    expect(res.status).toBe(1);
    expect(res.out).toMatch(/p95 1100 ms > 800 ms/);
  });

  it('a timed call that is not HTTP 200 still fails', () => {
    expect(runStep(step, ['200 0.300', '503 0.300']).status).toBe(1);
  });
});
