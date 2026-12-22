import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

const isCI = !!process.env.CI;

// tests/db/** need a live local DB (vitest.db.config.ts, `npm run test:db`); tests/perf/** need the volume
// stack (vitest.perf.config.ts, `npm run test:perf`). Neither runs under `npm run test` (02 C12).
const exclude = [...configDefaults.exclude, 'tests/db/**', 'tests/perf/**'];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    setupFiles: ['./vitest.setup.ts'],
    reporters: isCI ? ['default', 'junit'] : ['default'],
    outputFile: isCI ? { junit: 'test-results/unit/junit.xml' } : undefined,
    // node for *.test.ts, jsdom for *.test.tsx (spec §6.3).
    projects: [
      {
        extends: true,
        test: { name: 'node', environment: 'node', include: ['tests/**/*.test.ts'], exclude },
      },
      {
        extends: true,
        test: { name: 'jsdom', environment: 'jsdom', include: ['tests/**/*.test.tsx'], exclude },
      },
    ],
  },
});
