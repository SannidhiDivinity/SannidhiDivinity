// 03a step 5 — DBM AC-16: at most 8 ACTIVE images per product under concurrency. @writes: ephemeral/local DB only.
// Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder, spec Part A §4 section 3): private.product_images_guard() locks the product row
// (`select … from public.products … for no key update`) before counting active images, so two attaches to a
// product with 7 active images serialise and exactly one of them becomes the 8th; the other gets P0001
// 'IMAGE_LIMIT'. The FK on product_images.product_id only takes KEY SHARE, which does not serialise them.
// Both connections act as a store_admin (role authenticated + JWT sub), like the app's attachImage.
// Rows: inactive category + product `tst-dbm-img-<run>-…`, fixture image paths `fixtures/dbm-<run>-….svg`.
//
// Negative control: tests/fixtures/db/image-guard-no-lock.sql swaps in the same guard without the product lock
// (plus a 50 ms pause). The same harness and verdict must flag it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attempt,
  backendPid,
  barrier,
  connectAsUser,
  createHiddenProduct,
  createStoreAdmin,
  describeOutcome,
  waitForLockOrDone,
  type Outcome,
} from '../fixtures/db/race';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const REPEATS = 5;
const EXISTING = 7;

let owner: PgClient;
let adminId: string;
let seq = 0;

type Race = { a: Outcome; b: Outcome; active: number; wait: string };

async function productWithImages(label: string): Promise<string> {
  seq += 1;
  const tag = `${RUN}-${label}-${seq}`;
  const productId = await createHiddenProduct(owner, 'dbm-img', tag);
  await owner.query(
    `insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active)
     select $1, 'fixtures/dbm-' || $2 || '-' || g || '.svg', 'Existing ' || g, 800, 800, g * 10, true
     from generate_series(1, $3::int) g`,
    [productId, tag, EXISTING],
  );
  return productId;
}

const attachSql = `insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                   values ($1, $2, 'Racing image', 800, 800, 1000)`;

async function activeCount(productId: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    'select count(*)::int as n from public.product_images where product_id = $1 and is_active',
    [productId],
  );
  return rows[0].n;
}

/** A attaches #8 inside an open transaction; B attaches another image meanwhile; then A commits. */
async function heldRace(label: string): Promise<Race> {
  const productId = await productWithImages(label);
  const [a, b] = await Promise.all([connectAsUser(adminId), connectAsUser(adminId)]);
  try {
    const bPid = await backendPid(b);
    await a.query('begin');
    const aOut = await attempt(a, attachSql, [productId, `fixtures/dbm-${RUN}-${label}-${seq}-a.svg`]);
    const bPending = attempt(b, attachSql, [productId, `fixtures/dbm-${RUN}-${label}-${seq}-b.svg`]);
    const wait = await waitForLockOrDone(owner, bPid, bPending);
    await a.query(aOut.ok ? 'commit' : 'rollback');
    const bOut = await bPending;
    return { a: aOut, b: bOut, active: await activeCount(productId), wait };
  } finally {
    await closeAll([a, b]);
  }
}

/** Both attaches fired in the same tick, each in its own autocommit statement. */
async function togetherRace(label: string): Promise<Race> {
  const productId = await productWithImages(label);
  const [a, b] = await Promise.all([connectAsUser(adminId), connectAsUser(adminId)]);
  try {
    const { gate, open } = barrier();
    const run = async (client: PgClient, who: string) => {
      await gate;
      return attempt(client, attachSql, [productId, `fixtures/dbm-${RUN}-${label}-${seq}-${who}.svg`]);
    };
    const pending = [run(a, 'a'), run(b, 'b')];
    open();
    const [aOut, bOut] = await Promise.all(pending);
    return { a: aOut, b: bOut, active: await activeCount(productId), wait: 'together' };
  } finally {
    await closeAll([a, b]);
  }
}

/** Everything wrong with a race result; [] means AC-16 held. */
function verdict(r: Race): string[] {
  const problems: string[] = [];
  const outs = [r.a, r.b];
  const ok = outs.filter((o) => o.ok).length;
  const limited = outs.filter((o) => !o.ok && o.error.code === 'P0001' && o.error.message === 'IMAGE_LIMIT').length;
  if (ok !== 1) problems.push(`${ok} attaches succeeded, expected exactly 1 (${outs.map(describeOutcome).join(', ')})`);
  if (limited !== 1) problems.push(`${limited} IMAGE_LIMIT refusals, expected 1 (${outs.map(describeOutcome).join(', ')})`);
  if (r.active !== EXISTING + 1) problems.push(`${r.active} active images, expected ${EXISTING + 1}`);
  return problems;
}

beforeAll(async () => {
  localDbUrl(); // host guard first: throws for unset or non-local DB_URL, before any connection
  owner = await connectOwner();
  adminId = await createStoreAdmin(owner, `img${RUN}`);
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('image limit concurrency (DBM, ephemeral only)', () => {
  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-16 @writes 7 active images, A attaches #8 in an open transaction while B attaches: exactly one becomes the 8th, the other IMAGE_LIMIT (run %i of 5)',
    async (n) => {
      const r = await heldRace(`held${n}`);
      expect(verdict(r), `B was ${r.wait} while A held its attach`).toEqual([]);
      expect(r.wait, 'B must wait for A (product row lock), not finish on its own').toBe('blocked');
    },
    30_000,
  );

  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-16 @writes 7 active images, two attaches fired at once: exactly one succeeds (run %i of 5)',
    async (n) => {
      const r = await togetherRace(`tog${n}`);
      expect(verdict(r)).toEqual([]);
    },
    30_000,
  );

  it('AC-16 @writes negative control: the same harness flags a guard without the product row lock', async () => {
    const sql = readFileSync(join(ROOT, 'tests/fixtures/db/image-guard-no-lock.sql'), 'utf8');
    await owner.query(sql);
    try {
      const r = await heldRace('nc');
      expect(verdict(r).length, 'the broken guard must be caught').toBeGreaterThan(0);
    } finally {
      for (const stmt of [
        'drop trigger if exists tests_nc_product_images_guard on public.product_images',
        'alter table public.product_images enable trigger product_images_guard',
        'drop schema if exists tests_nc cascade',
      ]) {
        await owner.query(stmt).catch(() => undefined);
      }
    }
  }, 30_000);
});
