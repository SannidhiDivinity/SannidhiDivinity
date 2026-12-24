# Deploy 04a to dev — steps for Raja
Feature: 04a-poojas-kits · Plan step 28 · Spec Part A §4.5 · Date: 2026-12-23

**Nothing in this guide may be run without Raja's OK, given for that step.** Claude makes no hosted change. Steps 1,
2, 3 and 5 change the dev Supabase project; step 4 only runs the regression workflow. Do not start a step while a
regression run against dev is in progress.

Same dev project and shell variables as `sdlc/features/03b-stock-ops-pricing/deploy-dev.md`: `SUPABASE_PROJECT_REF`,
`SUPABASE_DB_PASSWORD`, and `DB_URL` (the dev Session pooler URI, port 5432; start the line with a space to keep it
out of shell history). Never paste the password, URI or any key into chat, an issue or a repo file.

Before you start: the 04a PR is merged to `main`, CI on `main` is green and the Vercel Preview of `main` has deployed.

## 0. What is on dev now? (read only; do not assume)
Expected: 03a and 03b are already there (apply run 51363187672, green, 2026-12-23 15:01 UTC), so step 2 only. Confirm it first:
- **Actions → apply-dev-migrations**: is there a green run for `03b-stock-ops-pricing`? Or
- the evidence file `migration-list-before.txt` of the latest nightly / apply run, or `npx supabase migration list
  --linked` from the repo on `main`. Read the Remote column for `20261223000100` (03a), `20261224000100` and
  `20261224000200` (03b), and `20261225000100` (04a).

The workflow refuses to push unless the pending versions equal its `versions` input exactly, and `db push` applies
every pending file. So:
| Remote shows | Do |
|---|---|
| 03a, 03b present; 04a pending | Step 2 only. |
| 03b pending (03a present) | Step 1b, then step 2b (not step 2). |
| 03a pending | Stop. 03a has no `dev-checks` folder and both 03b and 04a pre-checks require 03a, so the workflow cannot apply it. Tell Claude; the 03a apply needs a manual plan (03b guide step 2.2 pattern). |

## 1b. Only if 03b is pending
Run the workflow on `main` with **versions** `20261224000100 20261224000200 20261225000100` and **checks**
`03b-stock-ops-pricing`. The 03b pre-checks run; all three files are applied (each in its own transaction); the 03b
post-checks run. The 04a post-checks have not run yet, so do step 2b right after.

## 2. Apply 04a (changes dev)
**Actions → apply-dev-migrations → Run workflow**, branch `main`:
- **versions** `20261225000100`
- **checks** `04a-poojas-kits`

It stops before the push unless `20261225000100` is the only pending version, `dev-checks/pre.sql` returns no rows
(03a and 03b present, no 04a object yet) and ledger drift is 0 rows. After the push: no migration drift, row
counts of every pre-existing table unchanged, ledger drift 0, `dev-checks/post.sql` returns no rows (six new tables
with RLS on, `store_settings` exactly one row, the other five **empty**, grants and the 15 functions as spec §4.3,
the 12 private helpers not executable by any API role), and the generated types equal `src/types/database.ts`.
Expected summary: pre-checks 0, post-checks 0, ledger drift 0/0, row counts unchanged, types match. If any step is
red, do not retry; send Claude the run link (the evidence holds no secrets).

**2b (after 1b only):** same workflow, **versions** `none`, **checks** `04a-poojas-kits`. It skips pre.sql and
re-runs post.sql and the types check. Must be green **before** step 3.

## 3. Kit fixtures (changes dev; after step 2 is green)
`post.sql` requires the kit tables to be empty, so the seed always comes after it (a later verify-only re-run of
post.sql will fail by design once the seed is in). From the repo on `main`, after `git pull` and `npm ci`:
```
 DB_URL='<pasted URI>' SANNIDHI_PROD_REF=no-prod-yet npm run seed:catalogue -- --target dev
```
Type `yes` when it shows target `dev` and the host. It runs `supabase/seed.sql`: the 02 section is a no-op; it adds
the fixture pooja types, poojas, kits A, B, C (spec Part C §3.1) once, and their audit rows. No product, variant,
price or stock row changes.

## 4. Regression run against dev (read only)
**Actions → regression → Run workflow**: branch `main`, target `dev`, base_url empty. Expected green: `quality`,
`db`, `perf`, `e2e-hosted`, `migration-drift` ("None"), `hosted-checks` (ledger drift 0 rows); `smoke` skipped.
Growth guard flat, including the six kit tables. Send Claude the run link (the plan's 04a dev evidence).

## 5. AC-38 manual checklist (Raja, on dev; writes data you create)
Only after step 4 is green, 360 px wide, invented names only, never editing fixture kits A–C: (a) as store_admin
build a 3-tier, 15-item kit, timed, **≤ 10 min**; (b) as a customer reach a kit's contents and price from home in
**≤ 3 taps**. Deactivate your kit afterwards. Record both in the R2 manual checklist.

## Nightly states
- **Merge → step 2:** red. `e2e-hosted` fails in global setup (the growth guard cannot count the missing kit
  tables); `migration-drift` lists `20261225000100` (and any 03a/03b still pending). Expected; nothing to fix in code.
- **Step 2 → step 3:** drift "None"; kit hosted specs fail (no fixture kits); all others pass.
- **After step 3:** all green. The nightly only compares migrations; it never applies them.

## Rollback (only on Raja's decision; tell Claude first)
Code first: revert the PR (the header fails soft with the tables present). Then, if needed, the database:
```
 psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/rollbacks/20261225000100_poojas_kits.down.sql
```
It **refuses with `ROLLBACK_BLOCKED` while any kit, pooja or pooja type row exists**, so after step 3 it refuses
until those rows are exported and removed by hand (Claude prepares that with you). Audit rows stay. Never roll the
database back before the code (kit pages would fail). Afterwards dev history still lists `20261225000100`; Claude
gives you the `supabase migration repair` command, run only with your OK.
