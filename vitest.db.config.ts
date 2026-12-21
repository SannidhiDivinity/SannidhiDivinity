// DBM suite (02 C12): tests/db/** against a local/ephemeral database only (DB_URL host 127.0.0.1/localhost,
// checked by each test before connecting). Run by `npm run test:db` after pgTAP. Files share one
// database, so they run one at a time.
import { defineConfig } from 'vitest/config';

const isCI = !!process.env.CI;

export default defineConfig({
  test: {
    name: 'db',
    environment: 'node',
    include: ['tests/db/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: isCI ? ['default', 'junit'] : ['default'],
    outputFile: isCI ? { junit: 'test-results/db/junit.xml' } : undefined,
  },
});
