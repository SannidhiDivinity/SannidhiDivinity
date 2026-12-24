// e2e global setup (plan step 10; spec Part C §4; zero-growth rules 1–4).
// Builder wires it: `globalSetup: './e2e/global-setup.ts'` in playwright.config.ts. Playwright starts the
// webServer before global setup, so /auth/confirm (step 11) is reachable here.
//
// 1. Without a service key (prod smoke: `--grep @smoke`, no service-role secret) it does nothing.
// 2. Fixture users: insert-only-missing (one per principal, tests/fixtures/users.ts) and their baseline roles.
//    Hosted: missing roles are added (first-ever run only), extras are reported, nothing is revoked.
//    Local (ephemeral stack): roles are made exactly the baseline, plus one grant-target user per worker.
// 3. Each signed-in principal gets a browser session through the app's own magic-link route
//    (admin generateLink → /auth/confirm; no email is sent) saved as storageState.
// 4. Hosted: row counts of profiles, staff_roles, audit_log and the six 02 catalogue tables are snapshotted for
//    the growth guard (HOSTED_GUARDED_TABLES, AC-32).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium, type FullConfig } from '@playwright/test';
import {
  confirmPath,
  createAdminClient,
  ensureRoles,
  ensureUser,
  hasAdminEnv,
  magicLinkTokenHash,
  type AdminClient,
} from '../tests/fixtures/admin-client';
import { countRows, HOSTED_GUARDED_TABLES } from '../tests/fixtures/growth-guard';
import {
  AUTH_DIR,
  e2eTarget,
  FIXTURE_USERS,
  grantTargetUser,
  GROWTH_BASELINE_PATH,
  SIGNED_IN_PRINCIPALS,
  storageStatePath,
} from '../tests/fixtures/users';

async function saveStorageStates(config: FullConfig, admin: AdminClient): Promise<void> {
  const use = config.projects[0]?.use ?? {};
  const baseURL = use.baseURL ?? process.env.BASE_URL ?? 'http://127.0.0.1:3000';
  const browser = await chromium.launch(use.launchOptions);
  try {
    for (const principal of SIGNED_IN_PRINCIPALS) {
      const user = FIXTURE_USERS[principal];
      const context = await browser.newContext({ baseURL, extraHTTPHeaders: use.extraHTTPHeaders });
      const page = await context.newPage();
      const hash = await magicLinkTokenHash(admin, user.email);
      const res = await page.goto(confirmPath(hash));
      // AC-3: a link opened with no stored `next` lands on '/'.
      const landed = new URL(page.url());
      if (landed.pathname !== '/' || landed.searchParams.has('error')) {
        throw new Error(
          `global setup: signing in ${principal} via /auth/confirm landed on ${landed.pathname}${landed.search} ` +
            `(HTTP ${res?.status()}); is the step 11 confirm route deployed?`,
        );
      }
      const cookies = await context.cookies();
      if (!cookies.some((c) => c.name.startsWith('sb-'))) {
        throw new Error(`global setup: no Supabase auth cookie after signing in ${principal}`);
      }
      // The one-shot "You're signed in." toast covers the bottom of a 360 px screen, so it must not be saved into the
      // state every test starts from (Raja's OK, 2026-12-24: 04a, PR 21).
      await context.clearCookies({ name: 'sannidhi_flash' });
      await context.storageState({ path: storageStatePath(principal) });
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  rmSync(AUTH_DIR, { recursive: true, force: true });
  mkdirSync(AUTH_DIR, { recursive: true });

  if (!hasAdminEnv()) {
    console.warn('[e2e setup] no Supabase service env: fixture users skipped (expected for prod smoke runs only).');
    return;
  }
  const target = e2eTarget();
  const admin = createAdminClient();

  for (const principal of SIGNED_IN_PRINCIPALS) {
    const user = FIXTURE_USERS[principal];
    const id = await ensureUser(admin, user.email, user.displayName);
    await ensureRoles(admin, id, user.roles, target);
  }

  if (target === 'local') {
    // One grant-target per worker (zero-growth rule 1: ephemeral stacks only; tests using them are @writes).
    for (let i = 0; i < Math.max(1, config.workers); i++) {
      const user = grantTargetUser(i);
      const id = await ensureUser(admin, user.email, user.displayName);
      await ensureRoles(admin, id, user.roles, 'local');
    }
  }

  await saveStorageStates(config, admin);

  if (target === 'hosted') {
    // Snapshot after the insert-only-missing step: from here on the run must not add a single row.
    writeFileSync(GROWTH_BASELINE_PATH, JSON.stringify(await countRows(admin, HOSTED_GUARDED_TABLES)));
  }
}
