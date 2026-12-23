# Deploy 03b to dev — steps for Raja
Feature: 03b-stock-ops-pricing · Plan step 26 · Date: 2026-12-22

Claude makes **no** hosted change in these steps. You run each one from your own terminal or console, and only
after you have said OK to changing dev. Steps 3 and 8 change the dev Supabase project (step 3 its schema, step 8
a few rows you create yourself). Every other step only reads or runs the regression workflow.

**Dev Supabase project:** the same project as in `sdlc/features/03a-admin-catalogue/deploy-dev.md`. This guide
names it only through environment variables, set in your own shell, never in a file in the repo:
- `SUPABASE_PROJECT_REF`: the dev project ref (the same value as the GitHub `dev` environment variable).
- `SUPABASE_DB_PASSWORD`: the dev database password (the CLI reads it, so `link` does not prompt).
- `DB_URL`: the dev **Session pooler** URI (Project Settings → Database → Connection string, port 5432), only
  for the read-only checks in steps 2 and 4 (and a rollback, if you ever decide on one). Start the line with a
  space to keep it out of shell history.

Never paste the database password, the URI or any key into chat, an issue or a file in the repo.

Before you start: the 03b PR is merged to `main`, CI on `main` is green (`ci-result`, including `db`, `e2e` and
`perf`) and the Vercel Preview of `main` (the dev site) has finished deploying.

Until step 3 is done, the nightly regression against dev is **expected to fail** (see "Nightly until then").

---

## 0. Preferred route: the GitHub button (added 2026-12-23)
Steps 2 to 5 are automated by **Actions → apply-dev-migrations → Run workflow** on `main`, with versions
`20261224000100 20261224000200` and checks `03b-stock-ops-pricing`. It uses the `dev` environment's existing secrets,
refuses to push unless exactly those two versions are pending and `dev-checks/pre.sql` returns no rows, then runs
`dev-checks/post.sql`, compares row counts and ledger drift before and after, and diffs the generated types. Only
run it with Raja's OK and not during a dev regression run (they share a concurrency group). Steps 1 to 5 below are
the manual fallback; steps 7 and 8 still apply either way.

## 1. Tools on your Mac (once)
Same as 02 and 03a: `psql` and the Supabase CLI through `npx` (the repo pins CLI 3.7.0, the version CI uses).
The repo checked out on `main` and up to date (`git pull`), then `npm ci`.

## 2. Pre-checks (read only)
1. Link and list, from the repo folder on `main`:
   ```
   npx supabase login            # only if you are not signed in already
   npx supabase link --project-ref "$SUPABASE_PROJECT_REF"
   npx supabase migration list --linked
   ```
2. **03a must already be on dev.** The list must show `20261223000100` under both Local and Remote. If Remote is
   empty for it, stop here and apply 03a first with its own guide (`sdlc/features/03a-admin-catalogue/deploy-dev.md`
   step 2). That guide expects `db push` to list exactly **one** file, but `main` now also holds the two 03b
   files. So run the 03a push from the 03a merge commit, not from `main`:
   - `git log --oneline --first-parent main` → note the PR 6 (03a) merge commit.
   - `git switch --detach <that commit>`, `npm ci`, then 03a guide step 2 (it lists only
     `20261223000100_admin_catalogue.sql`), then `git switch main` and `npm ci` again.
   - Do the 03a guide's step 4 (regression) now if you like; its step 5 (manual check) can wait.
   Then come back to step 2.1 of this guide. Never answer `Y` to a push that lists the 03a file together with
   the 03b files.
3. The list must show both 03b versions (`20261224000100`, `20261224000200`) under **Local only**, Remote
   empty, and nothing else missing on either side.
4. Read-only SQL check (psql or the Supabase SQL editor). Everything runs in a read-only transaction that is
   rolled back, so it cannot change anything:
   ```
    psql "$DB_URL" -v ON_ERROR_STOP=1
   ```
   ```sql
   begin transaction read only;
   -- 03a objects present: expect 3 rows
   select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and proname in ('admin_products', 'admin_stock_variants', 'reorder_product_images');
   -- 03a audit triggers present: expect 4 rows
   select tgname from pg_trigger
    where tgname in ('product_variants_audit_insert', 'product_variants_audit_update',
                     'products_audit_active', 'categories_audit_active');
   -- 03b not applied yet: expect {receive,reserve,release} (no adjust) and 0 rows for reason_code
   select enum_range(null::public.stock_movement_type);
   select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'stock_movements' and column_name = 'reason_code';
   -- baseline counts: write these four numbers down for step 4
   select (select count(*) from public.stock_movements) as movements,
          (select count(*) from public.audit_log)       as audit,
          (select count(*) from public.product_variants) as variants,
          (select count(*) from public.inventory_levels) as levels;
   -- ledger drift: expect 0 rows
   select * from public.stock_ledger_drift();
   rollback;
   ```
   If any result differs, stop and send Claude the output (it holds no secrets).

## 3. Apply the two 03b migrations to dev (changes the dev project)
Do not start this while a regression run against dev is in progress (file 2 briefly locks `stock_movements`).
1. From the repo folder on `main`: `npx supabase db push`. It must list exactly **two** files, in this order.
   Answer `Y`.
   - `20261224000100_stock_adjust_type.sql`: adds the stock movement type `adjust`. Nothing else.
   - `20261224000200_stock_ops_pricing.sql`: `stock_movements.reason_code` (nullable) and two CHECKs (adjust
     shape and reason/direction rules; every existing row already satisfies them); staff-only functions
     `adjust_stock`, `admin_stock_history`, `admin_low_stock`, `bulk_price_preview`, `bulk_price_apply`, each
     revoked from all API roles and then granted to `authenticated` only; three private price helpers, never
     granted; the catalogue audit trigger gains the batch id branch; index `audit_log_batch_idx`. No new table,
     no table grant, no policy change, no data changed.

   If it lists anything else (the 03a file, any earlier file, or only one 03b file), answer `n` and tell Claude.
2. The two files **must** run as separate transactions: Postgres refuses to use a new enum value in the
   transaction that adds it. The CLI applies each file on its own (CI proves this on every stack start with the
   same CLI version). If file 2 fails with `unsafe use of new value "adjust"`, do not retry and do not edit
   anything: send Claude the error. File 1 alone is harmless (nothing uses `adjust` yet); the fix goes through
   the architect.
3. If a push fails part-way for any other reason, do not retry by hand. Copy the error text to Claude.
4. Check: `npx supabase migration list --linked` shows all eleven versions (01, six 02, the PR 4 hotfix, 03a and
   the two 03b files) under both Local and Remote.

## 4. Post-checks (read only)
Same psql session style as step 2.4:
```sql
begin transaction read only;
-- enum: expect {receive,reserve,release,adjust}
select enum_range(null::public.stock_movement_type);
-- column: expect 1 row  reason_code | text | YES
select column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'stock_movements' and column_name = 'reason_code';
-- constraints: expect 2 rows
select conname from pg_constraint
 where conrelid = 'public.stock_movements'::regclass
   and conname in ('stock_movements_delta_shape', 'stock_movements_adjust_reason');
-- public functions and grants: expect 5 rows, each definer = t, config = {search_path=""},
-- anon = f, authenticated = t, service_role = f
select p.proname, p.prosecdef as definer, p.proconfig as config,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute')  as service_role
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('adjust_stock', 'admin_stock_history', 'admin_low_stock',
                     'bulk_price_preview', 'bulk_price_apply')
 order by 1;
-- private helpers: expect 3 rows, all three role columns f
select p.proname,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute')  as service_role
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private' and p.proname like 'bulk_price_%'
 order by 1;
-- audit trigger has the batch branch: expect t
select position('sannidhi.price_batch' in pg_get_functiondef('private.audit_catalogue_change()'::regprocedure)) > 0;
-- index: expect 1 row
select indexname from pg_indexes where schemaname = 'public' and indexname = 'audit_log_batch_idx';
-- no data written: expect 0 and 0, and the four counts equal the step 2.4 baseline
select count(*) filter (where movement_type = 'adjust')    as adjust_rows,
       count(*) filter (where reason_code is not null)     as coded_rows
  from public.stock_movements;
select (select count(*) from public.stock_movements) as movements,
       (select count(*) from public.audit_log)       as audit,
       (select count(*) from public.product_variants) as variants,
       (select count(*) from public.inventory_levels) as levels;
-- ledger drift: still 0 rows
select * from public.stock_ledger_drift();
rollback;
```
Do **not** call `adjust_stock` or `bulk_price_apply` (or any other function) to "try it": those write. If any
result differs, send Claude the output.

## 5. Generated types match dev (read only)
`src/types/database.ts` was generated from the migrations in CI. Check that dev now produces the same file:
```
npx supabase gen types typescript --linked > /tmp/sannidhi-dev-types.ts
diff -u src/types/database.ts /tmp/sannidhi-dev-types.ts && echo "types match"
rm /tmp/sannidhi-dev-types.ts
```
Expected: `types match`. Any difference means dev and the migration files disagree: do not edit
`src/types/database.ts`; send Claude the diff (it holds no secrets).

## 6. What does not change
- **Seed:** no change. Do not run `seed:catalogue` again; the fixture catalogue from 02 stays as it is.
- **Storage:** no bucket or policy change; nothing is uploaded.
- **GitHub and Vercel:** no new secret, variable or setting. No new env var for the app.

## 7. Regression run against dev
1. GitHub → **Actions → regression → Run workflow**: branch `main`, target `dev`, base_url empty, then Run.
2. Expected green jobs: `quality`, `db`, `perf`, `e2e-hosted`, `migration-drift`, `hosted-checks` (`smoke` is
   skipped, it runs for prod only).
   - `migration-drift`: "None: every local migration is applied", including both 03b versions.
   - `e2e-hosted`: includes the 03b read-only visits as the fixed fixture store_admin, inventory_operator and
     fulfilment_operator users: inventory sub-nav and row links, low-stock list and admin card, stock history of
     `SAM-TUR-100G`, the adjust page opened but never submitted, the bulk prices page with no rule (no preview,
     nothing applied), the access matrix and the read-only accessibility checks. No 03b test that submits an
     adjust, builds a preview with a rule, applies prices or seeds runs on dev: they carry `@writes` (or
     `@local-only`) and the hosted job excludes them.
   - Growth guard flat for every guarded table, **including `stock_movements` and `audit_log`**.
   - `hosted-checks`: `stock ledger drift: 0 rows`.
3. Send Claude the run link. It goes into the plan as the 03b dev evidence (the plan's "Done" line).

## 8. Manual R1 checklist item AC-38 (you, not Claude or tests)
Do this only after step 7 is green, on the dev site on a phone or a browser window 360 px wide, with data you
create yourself (an invented product, no real customer data). Do **not** use the fixture catalogue: the hosted
tests read its stock and prices.
1. As store_admin, set up the material: a new category (for example "Checklist garlands"), one product in it with
   two or three variants and prices, receive some stock (for example 20) on one variant, and activate them as in
   the 03a checklist.
2. **Adjust, as inventory_operator, timed:** start a timer, open **Inventory**, find the variant, choose
   **Adjust stock**, Remove 5, reason **Damaged**, note "5 garlands spoiled", review and confirm. Stop the timer:
   **1 minute or less**. The history page shows the line with your email and the note.
3. **Bulk price, as store_admin, timed:** start a timer, open **Catalogue → Bulk prices**, choose the checklist
   category, Percent, Increase 10, preview, apply and confirm. Stop the timer: **2 minutes or less**. The
   product's History shows one entry per changed variant with "Bulk price update · ref …".
4. Afterwards deactivate the product and the category (rows are never deleted). Note both times and the results
   in the R1 manual checklist.

This is the only step that writes stock and price data to dev, and it is done by you. Claude and the automated
tests never do it. Do not do it while a regression run is in progress (the growth guard counts rows during a run).
**After this step, rollback 2 refuses to run** (an adjust row now exists; see Rollback).

## Nightly until then, and after
- **Before step 3:** the nightly against dev is red. `migration-drift` reports the two 03b versions (and
  `20261223000100` too while 03a is pending) as local-only; `e2e-hosted` fails on the 03b pages, whose read
  functions do not exist on dev yet. This is expected; nothing to fix in code.
- **After step 3:** all green (step 7), drift "None".
- **After a rollback** (below): drift is red again, because the files stay in `supabase/migrations`. That stays
  red until Claude prepares the forward fix or the migration history is repaired with your OK.
- The nightly only compares migrations; it never applies them.

## Zero growth: what never runs against dev
- Hosted runs use `--grep-invert "@writes|@local-mail|@local-only"`: every 03b adjust, preview-with-rule, apply,
  replay and seed test is excluded, and `smoke-tags.test.ts` fails CI if a writing test loses its tag.
- `npm run test:db` (pgTAP and the adjust / bulk-price race tests), `npm run test:perf` (incl.
  `stock-ops-speed.test.ts`, which writes 5 000 movements and 500 price changes) and `seed:volume` refuse any
  host but `127.0.0.1` / `localhost`. Never point `DB_URL`, `BASE_URL` or `NEXT_PUBLIC_SUPABASE_URL` at dev when
  running `npm run test:e2e`, `test:db` or `test:perf` on your Mac.
- The growth guard counts `profiles`, `staff_roles`, `audit_log` and the six 02 catalogue tables (incl.
  `stock_movements`); any growth during a hosted run fails the nightly and opens the `regression-failure` issue.

## Rollback (only on your decision)
Tell Claude first. Run 03b's rollbacks in reverse order, each on its own, from the repo folder:
```
 psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql
 psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/rollbacks/20261224000100_stock_adjust_type.down.sql
```
- `20261224000200_stock_ops_pricing.down.sql` (one transaction): drops the five 03b functions, the three private
  helpers and `audit_log_batch_idx`, restores the 03a audit trigger body, restores the 02
  `stock_movements_delta_shape` CHECK, drops `stock_movements_adjust_reason` and `reason_code`. Audit entries
  already written (including any with a batch id) stay.
- **It refuses with `ROLLBACK_BLOCKED` as soon as any adjust movement exists** (for example after step 8). The
  stock ledger is append-only, so from then on the only way back is a forward fix in a new migration, through
  Claude and the architect. Do not delete ledger rows to get past the guard.
- `20261224000100_stock_adjust_type.down.sql` is a deliberate no-op: Postgres cannot drop an enum value, and
  `adjust` is harmless once rollback 2 has run.
- Never roll back 03a (`20261223000100_admin_catalogue.down.sql`) while the 03b migrations are on dev: roll back
  03b first.
- Afterwards the migration history on dev still lists the 03b versions. Claude tells you the exact
  `supabase migration repair` command to put it right; run it only with your OK.
