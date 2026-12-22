// 03b source set scanned by the static security tests (tests/unit/security/stock-ops-no-service-role.test.ts, FR-1;
// tests/unit/security/stock-ops-no-delete.test.ts, AC-7 / D7). Tester-owned (03b plan step 14); builder never edits.
// Paths are repo-relative. Directories are walked recursively for .ts/.tsx (tests excluded); single files taken as is;
// a path that does not exist yet is skipped (later steps add pages and components), but every STOCK_OPS_REQUIRED
// file must exist from step 14 on, so the scans can never pass vacuously.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, stripComments, type SourceFile } from './admin-catalogue-sources';

export { ROOT, stripComments };

/** Every place 03b code lives (plan "Files that change"). */
export const STOCK_OPS_SOURCES = [
  'src/lib/validation/admin-stock.ts',
  'src/lib/catalogue/stock-history-params.ts',
  'src/lib/catalogue/low-stock-params.ts',
  'src/lib/catalogue/bulk-price-params.ts',
  'src/lib/catalogue/ist-time.ts',
  'src/server/services/stock.ts',
  'src/server/services/admin-pricing.ts',
  'src/server/auth/session.ts',
  'src/app/admin/page.tsx',
  'src/app/admin/inventory',
  'src/app/admin/catalogue/actions.ts',
  'src/app/admin/catalogue/prices',
  'src/components/admin/sub-nav.tsx',
  'src/components/admin/result-box.tsx',
  'src/components/admin/signed-quantity.tsx',
  'src/components/admin/before-after.tsx',
  'src/components/admin/low-stock-card.tsx',
  'src/components/admin/inventory',
  'src/components/admin/prices',
  'src/components/ui/radio-group.tsx',
] as const;

/** Files that exist once step 14 is built (validation, parsers, services, actions). */
export const STOCK_OPS_REQUIRED = [
  'src/lib/validation/admin-stock.ts',
  'src/lib/catalogue/stock-history-params.ts',
  'src/lib/catalogue/low-stock-params.ts',
  'src/lib/catalogue/bulk-price-params.ts',
  'src/server/services/stock.ts',
  'src/server/services/admin-pricing.ts',
  'src/app/admin/inventory/actions.ts',
  'src/app/admin/catalogue/actions.ts',
] as const;

export function stockOpsSources(): SourceFile[] {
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
  for (const p of STOCK_OPS_SOURCES) walk(join(ROOT, p));
  return out;
}
