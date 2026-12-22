// 03a step 13 — FR-1: 03a uses the caller's user-scoped client everywhere, never a service-role key (spec Part A
// FR-1, NFR-S3 (01), §7 "No new env vars, no service-role key in app code"; Part C row FR-1). Static scan of the 03a
// source set in tests/fixtures/admin-catalogue-sources.ts (comments ignored).
// Contract for the builder: no 03a file
//   - imports '@/server/supabase/admin' (or a relative path to supabase/admin) or calls createAdminClient;
//   - creates its own Supabase client: no value import from '@supabase/supabase-js' or '@supabase/ssr'
//     (`import type` is fine); clients come from '@/server/supabase/server' (createClient) or the action guard;
//   - names a service-role or secret key env var (SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY, SERVICE_ROLE).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_03A_REQUIRED, ROOT, adminSources, stripComments } from '../../fixtures/admin-catalogue-sources';

const offenders = (re: RegExp) =>
  adminSources()
    .filter((f) => re.test(stripComments(f.text)))
    .map((f) => f.path);

describe('FR-1 no service-role access in 03a code', () => {
  it.each(ADMIN_03A_REQUIRED)('FR-1 the scan covers %s (it exists)', (p) => {
    expect(existsSync(join(ROOT, p))).toBe(true);
  });

  it('FR-1 no 03a file imports the admin (service-role) client', () => {
    expect(offenders(/from\s+['"](@\/server\/supabase\/admin|(\.{1,2}\/)+[^'"]*supabase\/admin)['"]|import\(\s*['"][^'"]*supabase\/admin['"]\s*\)/)).toEqual([]);
  });

  it('FR-1 no 03a file calls createAdminClient', () => {
    expect(offenders(/\bcreateAdminClient\b/)).toEqual([]);
  });

  it('FR-1 no 03a file builds its own Supabase client (no value import from supabase-js / ssr)', () => {
    expect(offenders(/import\s+(?!type\b)[^;]*?from\s+['"]@supabase\/(supabase-js|ssr)['"]/)).toEqual([]);
  });

  it('FR-1 no 03a file names a service-role or secret key env var', () => {
    expect(offenders(/SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SERVICE_ROLE/)).toEqual([]);
  });

  it('FR-1 the scan is not vacuous: the patterns catch what they should', () => {
    const t = (re: RegExp, s: string) => re.test(stripComments(s));
    expect(t(/from\s+['"](@\/server\/supabase\/admin|(\.{1,2}\/)+[^'"]*supabase\/admin)['"]/, "import { createAdminClient } from '@/server/supabase/admin';")).toBe(true);
    expect(t(/from\s+['"](@\/server\/supabase\/admin|(\.{1,2}\/)+[^'"]*supabase\/admin)['"]/, "import x from '../../supabase/admin';")).toBe(true);
    expect(t(/import\s+(?!type\b)[^;]*?from\s+['"]@supabase\/(supabase-js|ssr)['"]/, "import { createClient } from '@supabase/supabase-js';")).toBe(true);
    expect(t(/import\s+(?!type\b)[^;]*?from\s+['"]@supabase\/(supabase-js|ssr)['"]/, "import type { SupabaseClient } from '@supabase/supabase-js';")).toBe(false);
    expect(t(/SUPABASE_SERVICE_ROLE_KEY/, '// mentions SUPABASE_SERVICE_ROLE_KEY in a comment only')).toBe(false);
    expect(adminSources().length).toBeGreaterThanOrEqual(ADMIN_03A_REQUIRED.length);
  });
});
