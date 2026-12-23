// 04a source set scanned by the static security tests (tests/unit/security/kits-no-service-role.test.ts, FR-1 /
// NFR-S1 / NFR-S3; tests/unit/security/kits-no-delete.test.ts, AC-30 / AC-32 / 03a AC-20). Tester-owned (04a plan
// step 14); builder never edits. Paths are repo-relative. Directories are walked recursively for .ts/.tsx (tests
// excluded); single files are taken as is; a path that does not exist yet is skipped (pages, routes and components
// arrive in steps 15–25), but every KITS_REQUIRED file must exist AND hold code from step 14 on, so the scans can never
// pass vacuously. ROOT honours ADMIN_SOURCES_ROOT (a throwaway reference tree for the tester's proof only, never CI).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, stripComments, type SourceFile } from './admin-catalogue-sources';

export { ROOT, stripComments };
export type { SourceFile };

/** Every place 04a code lives (plan "Files that change": lib, server, routes, components). */
export const KITS_SOURCES = [
  'src/lib/validation/admin-kits.ts',
  'src/lib/validation/kits.ts',
  'src/server/services/catalogue-kits.ts',
  'src/server/services/admin-kits.ts',
  'src/server/services/admin-images.ts',
  'src/server/services/admin-write.ts',
  'src/app/admin/kits',
  'src/app/(store)/kits',
  'src/app/(store)/poojas',
  'src/app/api/v1/kits',
  'src/app/api/v1/poojas',
  'src/components/kits',
  'src/components/admin/kits',
  'src/components/admin/catalogue/kit-usage-notice.tsx',
] as const;

/** Files that exist once step 14 is built (validation 11, public service 12, admin services 13, actions 14). */
export const KITS_REQUIRED = [
  'src/lib/validation/admin-kits.ts',
  'src/lib/validation/kits.ts',
  'src/server/services/catalogue-kits.ts',
  'src/server/services/admin-kits.ts',
  'src/server/services/admin-images.ts',
  'src/server/services/admin-write.ts',
  'src/app/admin/kits/actions.ts',
] as const;

/** The public kit service and the storefront / API code that must read only through the definer functions. */
export const KITS_PUBLIC = ['src/server/services/catalogue-kits.ts', 'src/app/(store)/kits', 'src/app/(store)/poojas', 'src/app/api/v1/kits', 'src/app/api/v1/poojas'] as const;

/** Every .ts/.tsx file under the given repo-relative paths (tests excluded), each once. */
export function sourcesUnder(paths: readonly string[]): SourceFile[] {
  const out: SourceFile[] = [];
  const seen = new Set<string>();
  const walk = (abs: string) => {
    if (!existsSync(abs)) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) walk(join(abs, name));
    } else if (/\.tsx?$/.test(abs) && !/\.test\.tsx?$/.test(abs)) {
      const path = relative(ROOT, abs).split('\\').join('/');
      if (seen.has(path)) return;
      seen.add(path);
      out.push({ path, text: readFileSync(abs, 'utf8') });
    }
  };
  for (const p of paths) walk(join(ROOT, p));
  return out;
}

export function kitsSources(): SourceFile[] {
  return sourcesUnder(KITS_SOURCES);
}

/** A required file is present only when it exists and holds code once comments and whitespace are removed. */
export function missingRequired(): string[] {
  return KITS_REQUIRED.filter((p) => {
    const abs = join(ROOT, p);
    if (!existsSync(abs) || !statSync(abs).isFile()) return true;
    return stripComments(readFileSync(abs, 'utf8')).trim() === '';
  });
}
