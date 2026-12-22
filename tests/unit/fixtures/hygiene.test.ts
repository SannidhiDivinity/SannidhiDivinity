// Step 1 (scaffold) — tests first.
// 1. Test-data hygiene (spec Part C §4, architecture "Regulated data never in fixtures"):
//    every email under tests/fixtures/**, e2e/** and supabase/tests/** is @sannidhi.test or
//    @example.test, and no Indian mobile number appears there.
// 2. Toolchain hygiene (plan step 1, spec §6.1/§6.3): exact pins, engines, scripts, tsconfig,
//    .nvmrc and .gitignore rules for secrets and test output.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SCANNED_DIRS = ['tests/fixtures', 'e2e', 'supabase/tests'];
const ALLOWED_EMAIL_DOMAINS = ['sannidhi.test', 'example.test'];
const TEXT_EXT = /\.(ts|tsx|js|mjs|cjs|json|sql|txt|csv|md|html|ya?ml)$/i;

function walk(dir: string): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  for (const name of readdirSync(abs)) {
    if (name === 'node_modules' || name.startsWith('.auth')) continue;
    const rel = join(dir, name);
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) out.push(...walk(rel));
    else if (TEXT_EXT.test(name)) out.push(rel);
  }
  return out;
}

const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
// Indian mobile numbers: optional +91 / 0 prefix, 10 digits starting 6-9.
const PHONE = /(?<![\w.-])(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?![\w.-])/g;

describe('NFR-PR2 test data uses only made-up contact details', () => {
  const files = SCANNED_DIRS.flatMap(walk);

  it('NFR-PR2 every email in fixtures, e2e and pgTAP files is @sannidhi.test or @example.test', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const m of text.matchAll(EMAIL)) {
        const domain = m[1].toLowerCase();
        if (!ALLOWED_EMAIL_DOMAINS.includes(domain)) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('NFR-PR2 no phone numbers in fixtures, e2e and pgTAP files', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const m of text.matchAll(PHONE)) offenders.push(`${file}: ${m[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  it('NFR-PR2 the scanner itself catches a real-looking email and phone', () => {
    expect('ravi@gmail.com'.match(EMAIL)).not.toBeNull();
    expect('+91 98765 43210'.match(PHONE)).not.toBeNull();
    expect('9876543210'.match(PHONE)).not.toBeNull();
    expect('20261220000100'.match(PHONE)).toBeNull();
    expect('e2e-customer@sannidhi.test'.replace(EMAIL, '$1')).toBe('sannidhi.test');
  });
});

describe('PLAN-1 toolchain scaffold (plan step 1)', () => {
  type Pkg = {
    engines?: Record<string, string>;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const readPkg = (): Pkg => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Pkg;
  const deps = (): Record<string, string> => {
    const pkg = readPkg();
    return { ...pkg.dependencies, ...pkg.devDependencies };
  };

  it('PLAN-1 every dependency is pinned to an exact version', () => {
    const loose = Object.entries(deps()).filter(([, v]) => !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(v));
    expect(loose).toEqual([]);
  });

  it('PLAN-1 versions match spec §6.1', () => {
    const expected: Record<string, string> = {
      next: '16.5.3',
      'eslint-config-next': '16.5.3',
      react: '19.3.1',
      'react-dom': '19.3.1',
      typescript: '6.0.3',
      tailwindcss: '4.3.5',
      '@tailwindcss/postcss': '4.3.5',
      '@supabase/ssr': '0.12.7',
      '@supabase/supabase-js': '2.120.1',
      supabase: '3.7.0',
      zod: '4.6.7',
      eslint: '10.17.0',
      'typescript-eslint': '8.76.0',
      vitest: '5.1.2',
      '@vitejs/plugin-react': '6.3.1',
      jsdom: '31.3.0',
      '@testing-library/react': '16.3.3',
      '@testing-library/jest-dom': '8.0.0',
      '@playwright/test': '1.66.1',
    };
    const allDeps = deps();
    for (const [name, version] of Object.entries(expected)) {
      expect(allDeps[name], name).toBe(version);
    }
    expect(allDeps['@axe-core/playwright'], '@axe-core/playwright').toBeDefined();
    expect(allDeps.tsx, 'tsx').toBeDefined();
  });

  it('PLAN-1 engines.node is >=22 and .nvmrc is 24', () => {
    expect(readPkg().engines?.node).toBe('>=22');
    expect(readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim()).toBe('24');
  });

  it('PLAN-1 scripts match spec §6.3 plus test:watch', () => {
    const s = readPkg().scripts ?? {};
    expect(s.dev).toBe('next dev');
    expect(s.build).toBe('next build');
    expect(s.start).toBe('next start');
    expect(s.lint).toMatch(/^eslint \./);
    expect(s.typecheck).toBe('tsc --noEmit');
    expect(s.test).toBe('vitest run');
    expect(s['test:watch']).toMatch(/^vitest/);
    expect(s['test:db']).toMatch(/^supabase test db/);
    expect(s['test:e2e']).toMatch(/^playwright test/);
    expect(s['test:smoke']).toMatch(/^playwright test .*--grep @smoke/);
    expect(s['db:types']).toMatch(/supabase gen types typescript --local/);
    expect(s['check:bundle']).toBe('node scripts/check-client-bundle.mjs');
    expect(s['grant:admin']).toBe('tsx scripts/grant-store-admin.ts');
    expect(s['regression:summary']).toBe('tsx scripts/regression-summary.ts');
  });

  it('PLAN-1 tsconfig is strict and maps @/* to src/*', () => {
    const tsconfig = readFileSync(join(ROOT, 'tsconfig.json'), 'utf8');
    expect(tsconfig).toMatch(/"strict"\s*:\s*true/);
    expect(tsconfig).toMatch(/"@\/\*"\s*:\s*\[\s*"\.\/src\/\*"\s*\]/);
  });

  it('NFR-S3 .gitignore hides secrets and test output but keeps .env.example', () => {
    const ignored = (p: string) => {
      try {
        execFileSync('git', ['check-ignore', '-q', '--no-index', p], { cwd: ROOT });
        return true;
      } catch {
        return false;
      }
    };
    for (const p of ['.env', '.env.local', '.env.dev', 'test-results/unit/junit.xml', 'playwright-report/index.html', '.next/BUILD_ID', 'node_modules/x/index.js']) {
      expect(ignored(p), `${p} should be ignored`).toBe(true);
    }
    expect(ignored('.env.example'), '.env.example must be committed').toBe(false);
    expect(existsSync(join(ROOT, '.env.example'))).toBe(true);
  });

  it('NFR-S3 .env.example holds names only, never a real key', () => {
    const env = readFileSync(join(ROOT, '.env.example'), 'utf8');
    // JWT-looking or sb_secret_ values must never be committed.
    expect(env).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
    expect(env).not.toMatch(/sb_secret_[A-Za-z0-9]/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// 02 step 1 — DB test toolchain (plan 02 "Files that change" → Toolchain; spec §7, C12).
// Contract (builder): devDependencies pg 8.23.1 and @types/pg 8.23.1 (exact pins);
//   test:db   = "supabase test db && vitest run -c vitest.db.config.ts"   (pgTAP, then DBM tests/db/**)
//   test:perf = vitest run -c vitest.perf.config.ts                       (tests/perf/**)
//   seed:volume = tsx scripts/seed-volume.ts · seed:catalogue = tsx scripts/seed-catalogue.ts
// ---------------------------------------------------------------------------------------------------------
describe('PLAN-02-1 DB test toolchain', () => {
  type Pkg = { scripts?: Record<string, string>; devDependencies?: Record<string, string>; dependencies?: Record<string, string> };
  const pkg = (): Pkg => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Pkg;

  it('PLAN-02-1 pg and @types/pg are exact-pinned devDependencies at 8.23.1', () => {
    const p = pkg();
    expect(p.devDependencies?.pg).toBe('8.23.1');
    expect(p.devDependencies?.['@types/pg']).toBe('8.23.1');
    expect(p.dependencies?.pg, 'pg is test-only, never an app dependency').toBeUndefined();
  });

  it('PLAN-02-1 test:db runs pgTAP, then the DBM suite with vitest.db.config.ts', () => {
    expect(pkg().scripts?.['test:db']).toBe('supabase test db && vitest run -c vitest.db.config.ts');
  });

  it('PLAN-02-1 test:perf runs the perf suite with vitest.perf.config.ts', () => {
    expect(pkg().scripts?.['test:perf']).toMatch(/^vitest run -c vitest\.perf\.config\.ts\b/);
  });

  it('PLAN-02-1 seed:volume and seed:catalogue run their tsx scripts', () => {
    const s = pkg().scripts ?? {};
    expect(s['seed:volume']).toMatch(/^tsx scripts\/seed-volume\.ts\b/);
    expect(s['seed:catalogue']).toMatch(/^tsx scripts\/seed-catalogue\.ts\b/);
  });

  it('PLAN-02-1 vitest.db.config.ts and vitest.perf.config.ts exist', () => {
    expect(existsSync(join(ROOT, 'vitest.db.config.ts'))).toBe(true);
    expect(existsSync(join(ROOT, 'vitest.perf.config.ts'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
// 03a step 6 — image dependencies (spec Part A §5.3, §8 item 7; Part C §3; plan step 6 [D2][D4]).
// Contract (builder, package.json + package-lock.json):
//   dependencies.image-size    = "2.4.0" exactly (server-only image sniffing; never a devDependency)
//   devDependencies.sharp      = the exact version already resolved at node_modules/sharp in package-lock.json
//                                (the one `next` pulls in; used only by tests/fixtures/images/make-images.ts)
//   sharp is never an app dependency; both appear in the lockfile at the pinned versions.
// ---------------------------------------------------------------------------------------------------------
describe('PLAN-03a-6 image dependency pins', () => {
  type Pkg = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  type Lock = { packages?: Record<string, { version?: string; dev?: boolean }> };
  const pkg = (): Pkg => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Pkg;
  const lock = (): Lock => JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as Lock;

  it('PLAN-03a-6 image-size is an exact-pinned app dependency at 2.4.0', () => {
    const p = pkg();
    expect(p.dependencies?.['image-size']).toBe('2.4.0');
    expect(p.devDependencies?.['image-size'], 'image-size is used by the server, not only tests').toBeUndefined();
    expect(lock().packages?.['node_modules/image-size']?.version).toBe('2.4.0');
  });

  it('PLAN-03a-6 sharp is an exact-pinned devDependency equal to the version resolved under next', () => {
    const p = pkg();
    const resolved = lock().packages?.['node_modules/sharp']?.version;
    expect(resolved, 'sharp resolved in package-lock.json').toMatch(/^\d+\.\d+\.\d+$/);
    expect(p.devDependencies?.sharp).toBe(resolved);
    expect(p.dependencies?.sharp, 'sharp is test-only, never an app dependency').toBeUndefined();
  });
});
