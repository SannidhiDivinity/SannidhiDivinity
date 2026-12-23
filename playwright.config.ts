import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
// Local sandboxes only: point at a preinstalled Chromium. CI leaves this unset.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
// Hosted runs (regression.yml) may pass the zero-growth exclusion as an env var instead of --grep-invert.
const envGrepInvert = process.env.E2E_GREP_INVERT || undefined;
const grepInvert = envGrepInvert ? new RegExp(envGrepInvert) : undefined;
// @local-only tests need every store_admin to themselves (AC-21): they run only in the `exclusive` project,
// after the parallel projects. A project's grepInvert replaces the top-level one, so merge the env filter in.
const LOCAL_ONLY = '@local-only';
const parallelGrepInvert = new RegExp(envGrepInvert ? `${LOCAL_ONLY}|(?:${envGrepInvert})` : LOCAL_ONLY);
// Sharded runs (CI: --shard=k/n). Playwright never shards dependency projects: a shard holding one `exclusive`
// test re-runs all of mobile-360 and desktop. So when sharded, `exclusive` becomes a teardown of the parallel
// projects (it still starts only after both finish in that shard) and runs only in the last shard: every test
// runs exactly once. Teardown projects ignore CLI --grep/--grep-invert, so those are refused with --shard
// (hosted runs filter with E2E_GREP_INVERT, which the projects honour). Unsharded runs are unchanged.
const argv = process.argv;
const shardArg = argv.flatMap((a, i) => (a === '--shard' ? [argv[i + 1]] : a.startsWith('--shard=') ? [a.slice(8)] : []))[0];
if (shardArg && argv.some((a) => /^(--grep|--grep-invert|-g)(=|$)/.test(a))) {
  throw new Error('playwright.config.ts: --shard cannot be combined with CLI --grep/--grep-invert; use E2E_GREP_INVERT.');
}
const [shardCurrent, shardTotal] = (shardArg ?? '1/1').split('/').map(Number);
const shardedProject = <T extends object>(p: T) => (shardArg ? { ...p, teardown: 'exclusive' } : p);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Fixture users + per-role storage state (signs in through /auth/confirm, so the webServer starts first);
  // teardown revokes the sessions and runs the hosted growth guard. Both are no-ops without a service key.
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  grepInvert,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['list'],
    ['junit', { outputFile: 'test-results/e2e/junit.xml' }],
    ['json', { outputFile: 'test-results/e2e/results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  outputDir: 'test-results/e2e/artifacts',
  use: {
    baseURL,
    // Traces record request headers, so none are kept while the bypass secret is one of them.
    trace: bypass ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Sent on every request, so no bypass cookie is needed. Do not add x-vercel-set-bypass-cookie: Vercel answers it
    // with its own 307 to the same URL, which hides the app's redirects and 401s from maxRedirects: 0 requests.
    extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass } : undefined,
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    shardedProject({
      name: 'mobile-360',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 360, height: 740 },
        hasTouch: true,
        isMobile: false,
      },
      grepInvert: parallelGrepInvert,
    }),
    shardedProject({
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      grepInvert: parallelGrepInvert,
    }),
    {
      name: 'exclusive',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      // (?!) never matches: `exclusive` is empty in all but the last shard.
      grep: shardCurrent === shardTotal ? new RegExp(LOCAL_ONLY) : /(?!)/,
      grepInvert,
      dependencies: shardArg ? [] : ['mobile-360', 'desktop'],
      // One worker: nothing else may hold or grant store_admin while these run.
      workers: 1,
      fullyParallel: false,
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run start',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
