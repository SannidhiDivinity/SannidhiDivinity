// 03a source set scanned by the static security tests (tests/unit/security/admin-no-service-role.test.ts, FR-1;
// tests/unit/security/admin-no-delete.test.ts, AC-20). Tester-owned (plan step 13); builder never edits.
// Paths are repo-relative. Directories are walked recursively for .ts/.tsx; single files are taken as is.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repo root. ADMIN_SOURCES_ROOT points the scans at a throwaway reference tree (tester proof only, never CI). */
export const ROOT = process.env.ADMIN_SOURCES_ROOT ?? fileURLToPath(new URL('../..', import.meta.url));

/** Every place 03a code lives (plan "Files that change"). */
export const ADMIN_03A_SOURCES = [
  'src/app/admin/catalogue',
  'src/app/admin/inventory',
  'src/app/admin/_shared',
  'src/server/services/admin-write.ts',
  'src/server/services/admin-catalogue.ts',
  'src/server/services/admin-images.ts',
  'src/server/services/stock.ts',
  'src/server/images',
  'src/server/http/idempotency.ts',
  'src/components/admin/catalogue',
  'src/components/admin/admin-page-header.tsx',
  'src/components/ui/error-summary.tsx',
  'src/components/ui/money-input.tsx',
  'src/components/ui/conflict-alert.tsx',
  'src/lib/catalogue/rupees.ts',
  'src/lib/catalogue/admin-search-params.ts',
  'src/lib/catalogue/inventory-search-params.ts',
  'src/lib/validation/admin-catalogue.ts',
] as const;

/** Files that must exist once step 13 is built, so the scans can never pass vacuously. */
export const ADMIN_03A_REQUIRED = [
  'src/app/admin/catalogue/actions.ts',
  'src/app/admin/inventory/actions.ts',
  'src/server/services/admin-write.ts',
  'src/server/services/admin-catalogue.ts',
  'src/server/services/admin-images.ts',
  'src/server/services/stock.ts',
  'src/server/images/sniff.ts',
] as const;

export type SourceFile = { path: string; text: string };

export function adminSources(): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (abs: string) => {
    if (!existsSync(abs)) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) walk(join(abs, name));
    } else if (/\.tsx?$/.test(abs) && !/\.test\.tsx?$/.test(abs)) {
      out.push({ path: relative(ROOT, abs).split('\\').join('/'), text: readFileSync(abs, 'utf8') });
    }
  };
  for (const p of ADMIN_03A_SOURCES) walk(join(ROOT, p));
  return out;
}

/** Source text without // and /* *\/ comments (string contents are kept), so a comment never trips a scan. */
export function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i] as string;
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
      i += 1;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}
