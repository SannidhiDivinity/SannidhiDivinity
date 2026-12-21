// Perf suite (02 C12, AC-30/31): tests/perf/** on the ephemeral volume stack only (`npm run test:perf`,
// CI `perf` job). Files share one database and one app server, so they run one at a time.
import { defineConfig } from 'vitest/config';

const isCI = !!process.env.CI;

export default defineConfig({
  test: {
    name: 'perf',
    environment: 'node',
    include: ['tests/perf/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
    reporters: isCI ? ['default', 'junit'] : ['default'],
    outputFile: isCI ? { junit: 'test-results/perf/junit.xml' } : undefined,
  },
});
