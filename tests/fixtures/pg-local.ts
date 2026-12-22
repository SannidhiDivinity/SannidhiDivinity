// `pg` helpers for DBM tests (tests/db/**). Every connection goes through assertLocalDbUrl first.
// Needs devDependencies pg 8.23.1 + @types/pg 8.23.1 (plan step 1).
import pg from 'pg';
import { assertLocalDbUrl } from './local-db';

export type PgClient = pg.Client;

/** Validated DB_URL (throws before any connection when unset or not 127.0.0.1/localhost). */
export function localDbUrl(): string {
  return assertLocalDbUrl(process.env.DB_URL);
}

/** One new connection as the database owner (postgres), like supabase/seed.sql. */
export async function connectOwner(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: localDbUrl(), application_name: 'sannidhi-dbm' });
  await client.connect();
  return client;
}

/**
 * One new connection acting as the PostgREST service_role for the whole session
 * (role + request.jwt.claims, like tests.as('service_role') in supabase/tests/00_helpers).
 */
export async function connectServiceRole(): Promise<pg.Client> {
  const client = await connectOwner();
  await client.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  await client.query('set role service_role');
  return client;
}

export async function closeAll(clients: readonly pg.Client[]): Promise<void> {
  await Promise.allSettled(clients.map((c) => c.end()));
}

/** Short lowercase run id for unique slugs/SKUs: rows from repeated local runs never collide. */
export function runId(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36)}`.slice(-10);
}

export type DbError = { code?: string; message: string; detail?: string };
export const asDbError = (e: unknown): DbError => {
  const err = e as { code?: string; message?: string; detail?: string };
  return { code: err?.code, message: String(err?.message ?? e), detail: err?.detail };
};
