// e2e fixture users (spec Part C §4, zero-growth rule 2). The only place fixture identities are defined.
// All addresses are @sannidhi.test (NFR-PR2/PR3): they never receive real mail.
// - One fixed user per principal, created once by e2e/global-setup.ts (insert-only-missing on hosted).
// - Grant-target users (one per Playwright worker) exist only on ephemeral stacks (E2E_TARGET=local);
//   any test that uses one is tagged @writes.
import { join } from 'node:path';

export const FIXTURE_DOMAIN = 'sannidhi.test';

export const STAFF_ROLES = [
  'store_admin',
  'inventory_operator',
  'fulfilment_operator',
  'priest_coordinator',
  'prohithar',
] as const;
export type FixtureStaffRole = (typeof STAFF_ROLES)[number];

/** Signed-in principals (one fixture user each). `anon` is the eighth column of the matrix, with no user. */
export const SIGNED_IN_PRINCIPALS = ['customer', ...STAFF_ROLES] as const;
export type SignedInPrincipal = (typeof SIGNED_IN_PRINCIPALS)[number];
export type Principal = SignedInPrincipal | 'anon';
export const PRINCIPALS: readonly Principal[] = [...STAFF_ROLES, 'customer', 'anon'];

export type FixtureUser = {
  principal: SignedInPrincipal;
  email: string;
  /** Made-up display name (NFR-PR2). */
  displayName: string;
  /** Baseline staff roles: global setup makes the user's roles exactly this (local) or adds what is missing (hosted). */
  roles: readonly FixtureStaffRole[];
};

export const FIXTURE_USERS: Record<SignedInPrincipal, FixtureUser> = {
  customer: { principal: 'customer', email: 'e2e-customer@sannidhi.test', displayName: 'E2E Customer', roles: [] },
  store_admin: {
    principal: 'store_admin',
    email: 'e2e-store-admin@sannidhi.test',
    displayName: 'E2E Store Admin',
    roles: ['store_admin'],
  },
  inventory_operator: {
    principal: 'inventory_operator',
    email: 'e2e-inventory@sannidhi.test',
    displayName: 'E2E Inventory',
    roles: ['inventory_operator'],
  },
  fulfilment_operator: {
    principal: 'fulfilment_operator',
    email: 'e2e-fulfilment@sannidhi.test',
    displayName: 'E2E Fulfilment',
    roles: ['fulfilment_operator'],
  },
  priest_coordinator: {
    principal: 'priest_coordinator',
    email: 'e2e-priest-coord@sannidhi.test',
    displayName: 'E2E Priest Coordinator',
    roles: ['priest_coordinator'],
  },
  prohithar: {
    principal: 'prohithar',
    email: 'e2e-prohithar@sannidhi.test',
    displayName: 'E2E Prohithar',
    roles: ['prohithar'],
  },
};

/** Grant-target user for one Playwright worker (`testInfo.parallelIndex`). Ephemeral stacks only; tests tag @writes. */
export function grantTargetEmail(parallelIndex: number): string {
  if (!Number.isInteger(parallelIndex) || parallelIndex < 0) throw new Error(`bad parallelIndex ${parallelIndex}`);
  return `e2e-grant-target-${parallelIndex}@${FIXTURE_DOMAIN}`;
}

export function grantTargetUser(parallelIndex: number): Omit<FixtureUser, 'principal'> {
  return { email: grantTargetEmail(parallelIndex), displayName: `E2E Grant Target ${parallelIndex}`, roles: [] };
}

/** Local part of an email, as the admin dashboard greets it ("Welcome, <local-part>"). */
export function localPart(email: string): string {
  return email.slice(0, email.indexOf('@'));
}

export type E2ETarget = 'local' | 'hosted';

/**
 * Where the e2e run points. CI PR jobs set E2E_TARGET=local (ephemeral stack); regression.yml sets hosted.
 * Unset: a BASE_URL means a deployed (hosted) app, so the safer mode is chosen.
 */
export function e2eTarget(env: NodeJS.ProcessEnv = process.env): E2ETarget {
  if (env.E2E_TARGET === 'local' || env.E2E_TARGET === 'hosted') return env.E2E_TARGET;
  if (env.E2E_TARGET) throw new Error(`E2E_TARGET must be "local" or "hosted", got "${env.E2E_TARGET}"`);
  return env.BASE_URL ? 'hosted' : 'local';
}

/** How tests that need an OTP get one: Mailpit (local/CI) or the admin API's generateLink (hosted; sends no mail). */
export function otpSource(env: NodeJS.ProcessEnv = process.env): 'mailpit' | 'admin-api' {
  const v = env.E2E_OTP_SOURCE ?? (e2eTarget(env) === 'hosted' ? 'admin-api' : 'mailpit');
  if (v !== 'mailpit' && v !== 'admin-api') throw new Error(`E2E_OTP_SOURCE must be mailpit or admin-api, got "${v}"`);
  return v;
}

/** Harness state lives under test-results/ (gitignored, uploaded as evidence without secrets: no keys are written). */
export const AUTH_DIR = join(process.cwd(), 'test-results', '.auth');

export function storageStatePath(principal: SignedInPrincipal): string {
  return join(AUTH_DIR, `${principal}.json`);
}

export const GROWTH_BASELINE_PATH = join(AUTH_DIR, 'growth-baseline.json');

/** Storage state for an anonymous browser context. */
export const ANON_STATE = { cookies: [], origins: [] } as const;
