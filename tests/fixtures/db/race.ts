// 03a step 5 — shared helpers for the DBM race tests (tests/db/image-limit-concurrency, image-reorder-concurrency,
// sku-lock-race). Tester-owned fixture; ephemeral/local databases only (every connection goes through pg-local,
// which refuses any host but 127.0.0.1/localhost before connecting).
//
// Pattern used by all three files ("held" interleaving): connection A opens a transaction and does its write
// (holding whatever locks the code under test takes), connection B starts the competing write, the harness waits
// until B is either waiting on a lock (pg_stat_activity.wait_event_type = 'Lock') or already finished, then A
// commits and B is awaited. A correct implementation makes B wait and then refuse; an implementation without the
// lock lets B finish (or succeed) on a stale view. "Together" runs fire both statements in the same tick instead.
import type pg from 'pg';
import { asDbError, connectOwner, type DbError } from '../pg-local';

export type Outcome<T = Record<string, unknown>> =
  | { ok: true; rows: T[]; ms: number }
  | { ok: false; error: DbError; ms: number };

/** Run one query and capture its outcome (never throws). */
export async function attempt<T extends Record<string, unknown>>(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<Outcome<T>> {
  const t0 = performance.now();
  try {
    const r = await client.query<T>(sql, params);
    return { ok: true, rows: r.rows, ms: performance.now() - t0 };
  } catch (e) {
    return { ok: false, error: asDbError(e), ms: performance.now() - t0 };
  }
}

export async function backendPid(client: pg.Client): Promise<number> {
  const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
  return rows[0].pid;
}

/**
 * Poll until the backend `pid` waits on a heavyweight lock, or `pending` has settled, or `timeoutMs` passes.
 * Returns which happened; callers record it for diagnostics (the verdict is about outcomes, not timing).
 */
export async function waitForLockOrDone(
  observer: pg.Client,
  pid: number,
  pending: Promise<unknown>,
  timeoutMs = 3_000,
): Promise<'blocked' | 'done' | 'timeout'> {
  let settled = false;
  void pending.then(
    () => (settled = true),
    () => (settled = true),
  );
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (settled) return 'done';
    const { rows } = await observer.query<{ w: string | null }>(
      'select wait_event_type as w from pg_stat_activity where pid = $1',
      [pid],
    );
    if (rows[0]?.w === 'Lock') return 'blocked';
    await new Promise((r) => setTimeout(r, 20));
  }
  return settled ? 'done' : 'timeout';
}

/** A promise barrier: everything awaiting `gate` starts in the same tick once `open()` is called. */
export function barrier(): { gate: Promise<void>; open: () => void } {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { gate, open };
}

/**
 * A store_admin fixture user for this run (`e2e-dbm-<run>-store-admin@sannidhi.test`), inserted as the owner like
 * supabase/tests/00_helpers tests.create_user (the on_auth_user_created trigger makes the profile).
 */
export async function createStoreAdmin(owner: pg.Client, run: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `with u as (
       insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
               $1, '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now())
       returning id
     ) select id from u`,
    [`e2e-dbm-${run}-store-admin@sannidhi.test`],
  );
  const id = rows[0].id;
  await owner.query(`insert into public.staff_roles (user_id, role) values ($1, 'store_admin')`, [id]);
  return id;
}

/** One new connection acting as a signed-in user for the whole session (role authenticated + JWT sub). */
export async function connectAsUser(userId: string): Promise<pg.Client> {
  const client = await connectOwner();
  await client.query(`select set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
  ]);
  await client.query('set role authenticated');
  return client;
}

/** Inactive category + inactive product with a unique `tst-<prefix>-<tag>` slug; returns the product id. */
export async function createHiddenProduct(owner: pg.Client, prefix: string, tag: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `with c as (
       insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id
     )
     insert into public.products (category_id, slug, name, is_active)
     select c.id, $1, $2, false from c returning id`,
    [`tst-${prefix}-${tag}`, `DBM ${prefix} ${tag}`],
  );
  return rows[0].id;
}

export const isDeadlock = (o: Outcome<unknown & Record<string, unknown>>): boolean =>
  !o.ok && o.error.code === '40P01';

export const describeOutcome = (o: Outcome<Record<string, unknown>>): string =>
  o.ok ? 'ok' : `${o.error.code ?? '?'}:${o.error.message}`;

// ---- 03b step 8 additions (stock-adjust-race, bulk-price-race); the helpers above are unchanged ----

export type PairMode = 'a-held' | 'b-held' | 'together';
export type PairCall = { client: pg.Client; sql: string; params?: unknown[] };
export type PairResult = {
  a: Outcome;
  b: Outcome;
  /** held modes: whether the second call waited on a lock while the first was open ('blocked' proves overlap). */
  wait: 'blocked' | 'done' | 'timeout' | 'first-refused' | 'together';
};

/**
 * Two competing calls in one of three interleavings. 'a-held': A runs inside an open transaction, B starts, the
 * harness waits until B blocks on a lock (or finishes), then A commits (rolls back if it failed) and B is awaited.
 * 'b-held' is the mirror image. 'together': both fire in the same tick, each in its own implicit transaction.
 */
export async function runPair(observer: pg.Client, a: PairCall, b: PairCall, mode: PairMode): Promise<PairResult> {
  if (mode === 'together') {
    const { gate, open } = barrier();
    const pa = (async () => {
      await gate;
      return attempt(a.client, a.sql, a.params);
    })();
    const pb = (async () => {
      await gate;
      return attempt(b.client, b.sql, b.params);
    })();
    open();
    const [ra, rb] = await Promise.all([pa, pb]);
    return { a: ra, b: rb, wait: 'together' };
  }
  const [first, second] = mode === 'a-held' ? [a, b] : [b, a];
  const secondPid = await backendPid(second.client);
  await first.client.query('begin');
  const firstOut = await attempt(first.client, first.sql, first.params);
  const secondPending = attempt(second.client, second.sql, second.params);
  const wait = firstOut.ok ? await waitForLockOrDone(observer, secondPid, secondPending) : 'first-refused';
  await first.client.query(firstOut.ok ? 'commit' : 'rollback');
  const secondOut = await secondPending;
  return mode === 'a-held'
    ? { a: firstOut, b: secondOut, wait }
    : { a: secondOut, b: firstOut, wait };
}
