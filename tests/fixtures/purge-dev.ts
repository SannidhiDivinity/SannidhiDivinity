// Manual dev purge (spec "Zero-growth hosted test data" rule 6; plan step 17). Safety net for FIXTURE USERS
// ONLY (`e2e-*@sannidhi.test`), run by hand with Raja's OK — never by CI or a scheduled job.
//   npx tsx --env-file=.env.dev tests/fixtures/purge-dev.ts          # dry run: lists what would be deleted
//   npx tsx --env-file=.env.dev tests/fixtures/purge-dev.ts --yes    # lists, then deletes
// Deleting an auth user cascades to profiles → staff_roles (migration FKs). Real users are never selected.
// Refuses the production project (SANNIDHI_PROD_REF) and refuses to run when no project URL is set.
// The service key is read from env by createAdminClient and is never printed.
import { pathToFileURL } from 'node:url';
import { assertNotProd, createAdminClient, supabaseUrl } from './admin-client';
import { FIXTURE_DOMAIN } from './users';

export type PurgeUser = { id: string; email: string | null | undefined };

/** The only addresses the purge may touch: e2e-<slug>@sannidhi.test (exact domain, no subdomains). */
export const FIXTURE_EMAIL = new RegExp(`^e2e-[a-z0-9-]+@${FIXTURE_DOMAIN.replace(/\./g, '\\.')}$`);

export function isFixtureEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && FIXTURE_EMAIL.test(email.trim().toLowerCase());
}

export function selectFixtureUsers(users: readonly PurgeUser[]): { id: string; email: string }[] {
  return users
    .filter((u) => isFixtureEmail(u.email))
    .map((u) => ({ id: u.id, email: String(u.email).trim().toLowerCase() }))
    .sort((a, b) => a.email.localeCompare(b.email));
}

/** Minimal surface of `admin.auth.admin` used here, so the unit test can pass a fake. */
export type PurgeClient = {
  listUsers(page: number, perPage: number): Promise<PurgeUser[]>;
  deleteUser(id: string): Promise<void>;
};

export type PurgeOptions = {
  client: PurgeClient;
  url: string | undefined;
  yes: boolean;
  env?: Record<string, string | undefined>;
  log?: (line: string) => void;
  perPage?: number;
};

export type PurgeResult = { listed: string[]; deleted: string[]; dryRun: boolean };

export async function purgeDev(opts: PurgeOptions): Promise<PurgeResult> {
  const env = opts.env ?? process.env;
  const log = opts.log ?? ((line: string) => console.log(line));
  const perPage = opts.perPage ?? 200;
  if (!opts.url) throw new Error('purge-dev: SUPABASE_URL is not set');
  assertNotProd(opts.url, env as NodeJS.ProcessEnv); // throws for the production project ref

  const all: PurgeUser[] = [];
  for (let page = 1; ; page++) {
    const batch = await opts.client.listUsers(page, perPage);
    all.push(...batch);
    if (batch.length < perPage) break;
  }
  const targets = selectFixtureUsers(all);

  log(`purge-dev: ${targets.length} fixture user(s) on ${new URL(opts.url).host}:`);
  for (const t of targets) log(`  - ${t.email}`);
  const listed = targets.map((t) => t.email);

  if (!opts.yes) {
    log('purge-dev: dry run (pass --yes to delete).');
    return { listed, deleted: [], dryRun: true };
  }
  const deleted: string[] = [];
  for (const t of targets) {
    await opts.client.deleteUser(t.id);
    deleted.push(t.email);
    log(`purge-dev: deleted ${t.email}`);
  }
  return { listed, deleted, dryRun: false };
}

async function main(): Promise<void> {
  const admin = createAdminClient();
  const client: PurgeClient = {
    async listUsers(page, perPage) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (error) throw new Error(`purge-dev: listUsers failed: ${error.message}`);
      return data.users.map((u) => ({ id: u.id, email: u.email }));
    },
    async deleteUser(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw new Error(`purge-dev: deleteUser failed: ${error.message}`);
    },
  };
  await purgeDev({ client, url: supabaseUrl(), yes: process.argv.includes('--yes') });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error((err as Error).message);
    process.exit(1);
  });
}
