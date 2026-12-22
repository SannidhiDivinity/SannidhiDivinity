// 03a admin catalogue fixtures (spec Part C §3). Tester-owned; builder never edits.
// Step 6 (this commit): the host guard of seedAdminScenario only, so the guard is pinned before any seeding code
// exists (tests/unit/fixtures/admin-catalogue-fixtures.test.ts). Step 15 (tester) adds the Part B §14 shapes and
// the copy/expectation literals; until then the seed refuses to run AFTER the guard has accepted the host.
// Zero-growth rule 1: seeding writes through the local owner connection only; hosted URLs are refused before any
// connection is opened. Every e2e test that calls seedAdminScenario carries @writes (smoke-tags.test.ts).
import { assertLocalDbUrl } from './local-db';

export type AdminScenario = { runId: string; categoryId: string };

export async function seedAdminScenario(runId: string): Promise<AdminScenario> {
  // 1. Guard first: throws NonLocalDatabaseError for unset / non-postgres / non-127.0.0.1|localhost URLs.
  assertLocalDbUrl(process.env.DB_URL);
  if (!/^[a-z0-9-]{1,40}$/.test(runId)) throw new Error('seedAdminScenario: runId must be [a-z0-9-]{1,40}');
  // 2. Shapes land with plan step 15 (tester). Refuse loudly rather than seed half a scenario.
  throw new Error('seedAdminScenario: scenario shapes are added in 03a plan step 15');
}

// ---- Expectation literals (03a plan step 10; Part A AC-14, Part B §8). Copied from the spec, never imported
// from src/ (01 rule). Step 14 puts the same strings in en.ts under adminCatalogue.*.
export const HISTORY_ACTOR = {
  /** actor_id null and details.source ≠ 'app' (service_role / database). */
  system: 'System',
  /** details.source = 'app' but no profile matches actor_id. */
  formerStaff: 'Former staff member',
} as const;
