// e2e global teardown (plan steps 10 and 17; zero-growth rules 3–4).
// Builder wires it: `globalTeardown: './e2e/global-teardown.ts'` in playwright.config.ts.
// 1. Revokes every session of every fixture user (scope 'global'), so auth sessions and refresh tokens
//    created by this run do not pile up on hosted dev/staging.
// 2. Hosted: compares profiles / staff_roles / audit_log and the six 02 catalogue table counts (AC-32) with the
//    setup snapshot and fails the run
//    if any table grew (the night it happens, not weeks later).
import { existsSync, readFileSync } from 'node:fs';
import type { FullConfig } from '@playwright/test';
import { createAdminClient, findUserId, hasAdminEnv, revokeAllSessions } from '../tests/fixtures/admin-client';
import { assertNoGrowth, countRows, HOSTED_GUARDED_TABLES, type RowCounts } from '../tests/fixtures/growth-guard';
import { e2eTarget, FIXTURE_USERS, grantTargetEmail, GROWTH_BASELINE_PATH, SIGNED_IN_PRINCIPALS } from '../tests/fixtures/users';

export default async function globalTeardown(config: FullConfig): Promise<void> {
  if (!hasAdminEnv()) return;
  const target = e2eTarget();
  const admin = createAdminClient();

  const emails = SIGNED_IN_PRINCIPALS.map((p) => FIXTURE_USERS[p].email);
  if (target === 'local') {
    for (let i = 0; i < Math.max(1, config.workers); i++) emails.push(grantTargetEmail(i));
  }
  const failures: string[] = [];
  for (const email of emails) {
    try {
      if (await findUserId(admin, email)) await revokeAllSessions(admin, email);
    } catch (err) {
      failures.push(`${email}: ${(err as Error).message}`);
    }
  }

  if (target === 'hosted') {
    if (!existsSync(GROWTH_BASELINE_PATH)) {
      failures.push('growth guard: no baseline snapshot from global setup');
    } else {
      const before = JSON.parse(readFileSync(GROWTH_BASELINE_PATH, 'utf8')) as RowCounts;
      try {
        assertNoGrowth(before, await countRows(admin, HOSTED_GUARDED_TABLES), HOSTED_GUARDED_TABLES);
      } catch (err) {
        failures.push((err as Error).message);
      }
    }
  }

  if (failures.length > 0) throw new Error(`[e2e teardown]\n${failures.join('\n')}`);
}
