# Hotfix: explicit API-role grants (precedes 03 build)
Author: Claude (architect) for Raja · Status: proposed (needs Raja's approval) · Date: 2026-12-22
Scope: one migration `supabase/migrations/20261222000100_explicit_api_grants.sql` + rollback `supabase/rollbacks/20261222000100_explicit_api_grants.down.sql`, two new test files. No app code changes.

**Locks.** The roadmap still names 02-catalogue-inventory for both the schema and architecture locks. 02 is merged (PR 2), so this hotfix migration is authorised through the coordinator/Raja flow and does not count as a 02 change. **The roadmap locks should move to 03-admin-catalogue.** That is a roadmap edit on main and needs Raja's OK. Applying the migration to hosted dev is a manual step that also needs Raja's OK. The nightly migration-drift job will flag it until then.

## 1. Problem (confirmed from the files)
Hosted dev (`znduoausezaqavgyamzf`) has no Supabase default privileges in `public`. On dev, a role gets a table privilege only when a migration grants it. The local CLI stack and CI still apply the defaults (`grant all on tables/functions/sequences to anon, authenticated, service_role`), so CI never showed the gap.

| Evidence | What it shows |
|---|---|
| `20261220000100_identity.sql:163-167` | Revokes from `anon, authenticated` only and grants to `authenticated` only. **service_role gets no grant on profiles, staff_roles or audit_log.** |
| `20261221000100_catalogue.sql:150-157` | Same pattern. service_role only appears in `revoke delete, truncate` (l.157). **service_role gets no grant on categories, products, product_variants or product_images.** |
| `20261221000200_inventory.sql:353-354` | Correct: `revoke all … from anon, authenticated, service_role` then explicit grants. This is the pattern to use everywhere. |
| `20261220000100_identity.sql:159-174` | `health()` is never revoked from PUBLIC. `20261221000100_catalogue.sql:25` `is_spec_list` is never revoked or granted. Both work today only through Postgres' built-in PUBLIC EXECUTE. |

Callers that break on dev (service key → PostgREST as `service_role`):
- `scripts/grant-store-admin.ts:105,110` selects profiles and inserts into staff_roles (upsert, return=representation).
- `tests/fixtures/growth-guard.ts:26` counts all 9 guarded tables. The 7 tables listed above fail on dev.
- `tests/fixtures/admin-client.ts:62-120` (fixture-user setup) selects profiles, updates `display_name`, and selects, upserts and deletes staff_roles.
- `e2e/helpers/staff.ts:30-60`, `e2e/api/last-admin-concurrency.spec.ts:21`, `e2e/admin/staff-roles.spec.ts:200` and `e2e/auth/sign-in-otp.spec.ts:87` touch staff_roles, audit_log and profiles.
- `.github/workflows/regression.yml:362` calls `rpc/stock_ledger_drift`. That one is fine, because it has an explicit grant.

The anon and authenticated paths are already explicit for tables. Their function grants work on dev too, through explicit grants or PUBLIC.

## 2. Required privileges (least privilege)
Sources: RLS policies, `src/**` (`.from`/`.rpc`), scripts, `tests/fixtures/**`, e2e helpers, workflows, and the existing pgTAP matrices (`05`, `07`, `10`, `11`, `13`), which must keep passing unchanged.

**Tables.** PUBLIC gets nothing. anon gets nothing on any table: AC-25 covers identity, and AC-35 plus the "anon no table grants" decision cover catalogue and stock. No role gets TRUNCATE, REFERENCES or TRIGGER.

| Table | authenticated (RLS decides rows) | service_role (bypasses RLS) |
|---|---|---|
| profiles | SELECT; UPDATE(display_name, preferred_locale) | SELECT; UPDATE(display_name, preferred_locale) |
| staff_roles | SELECT, INSERT, DELETE | SELECT, INSERT, DELETE |
| audit_log | SELECT | SELECT |
| categories, products, product_variants | SELECT, INSERT, UPDATE | SELECT, INSERT, UPDATE |
| product_images | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, UPDATE, DELETE |
| inventory_levels, stock_movements | SELECT | SELECT |

Some service_role cells are not used by any current caller: catalogue INSERT/UPDATE and image DELETE. They are kept because pgTAP 13 (spec Part A §2.1) requires them. Today, through defaults, service_role also holds INSERT/TRUNCATE on profiles, UPDATE/DELETE/TRUNCATE on audit_log, and REFERENCES/TRIGGER everywhere. This migration removes all of those. There are no sequences in `public`.

**Functions** (EXECUTE). PUBLIC gets nothing on any function. Trigger functions get no grants, because Postgres checks EXECUTE when a trigger is created, not when it fires. `private.*` stays closed to every API role.

| Function | anon | authenticated | service_role |
|---|---|---|---|
| health() | yes | yes | – |
| catalogue_products / _category_counts / _price_range / catalogue_product | yes | yes | yes |
| category_visible, product_visible | yes | yes | – (kept as today; see §6) |
| has_role, is_staff, is_catalogue_staff, revoke_staff_role | – | yes | – |
| is_spec_list (CHECK on products.specifications; checked for the writing role) | – | yes | yes |
| receive_stock | – | yes | yes |
| reserve_stock, release_stock, stock_ledger_drift | – | – | yes |
| set_updated_at, audit_log_block_mutation, handle_new_user, handle_user_email_change, prevent_last_store_admin_removal, audit_staff_role_change, set_row_meta | – | – | – |

**Schemas.** `public`: USAGE for anon, authenticated and service_role. `private`: no privileges for API roles.

## 3. Default privileges: decision
Never rely on default privileges to *grant*. Migrations must **revoke** them instead (fail closed), for objects that `postgres` creates in `public`. After this migration, local and CI behave like hosted dev: a later migration that forgets a grant fails in CI, not only on dev. On dev this is a no-op. On a new staging or prod project it makes the safe behaviour explicit. Granting through `alter default privileges` is rejected for three reasons:
- Grants would stay implicit. They would never appear next to the table they cover.
- They would give every new table ALL privileges, which is the opposite of least privilege.
- They apply only to objects created by the role named in the statement. Objects created from the dashboard or by `supabase_admin` would still differ.

The global PUBLIC EXECUTE default on functions is not revoked. That would change behaviour in every schema, including the pgTAP `tests` schema. Instead, the lint test (§5) requires every public function to be explicitly revoked from `public`.

## 4. Migration SQL
`supabase/migrations/20261222000100_explicit_api_grants.sql`
```sql
-- Hotfix before 03-admin-catalogue · explicit API-role privileges (architecture decision 2026-12-22).
-- Hosted dev applies no Supabase default privileges, so every privilege an API role needs comes from a migration.
-- Per object: revoke all from public, anon, authenticated, service_role, then grant exactly the matrix in
-- sdlc/features/03-admin-catalogue/fix-explicit-grants.md §2. Idempotent; changes no data.
-- Rollback (manual only): supabase/rollbacks/20261222000100_explicit_api_grants.down.sql

-- ===== schemas =====
grant usage on schema public to anon, authenticated, service_role;
revoke all on schema private from public, anon, authenticated, service_role;

-- ===== default privileges: fail closed, so local/CI behave like hosted dev =====
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

-- ===== tables (revoking a table privilege also revokes the column privileges) =====
revoke all on table
  public.profiles, public.staff_roles, public.audit_log,
  public.categories, public.products, public.product_variants, public.product_images,
  public.inventory_levels, public.stock_movements
  from public, anon, authenticated, service_role;

-- identity (01): anon nothing (AC-25)
grant select on public.profiles to authenticated, service_role;
grant update (display_name, preferred_locale) on public.profiles to authenticated, service_role;
grant select, insert, delete on public.staff_roles to authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

-- catalogue (02): anon nothing (AC-35); no delete/truncate on categories, products, variants (FR-7)
grant select, insert, update on public.categories, public.products, public.product_variants, public.product_images
  to authenticated, service_role;
grant delete on public.product_images to authenticated, service_role;

-- inventory (02): read only; writes only through the SECURITY DEFINER stock functions
grant select on public.inventory_levels, public.stock_movements to authenticated, service_role;

-- ===== functions =====
revoke all on function
  public.set_updated_at(), public.audit_log_block_mutation(), public.has_role(public.staff_role), public.is_staff(),
  public.handle_new_user(), public.handle_user_email_change(), public.prevent_last_store_admin_removal(),
  public.audit_staff_role_change(), public.revoke_staff_role(uuid, text), public.health(),
  public.set_row_meta(), public.is_spec_list(jsonb), public.category_visible(uuid), public.product_visible(uuid),
  public.is_catalogue_staff(),
  public.receive_stock(uuid, integer, text, text, text), public.reserve_stock(jsonb, text, text),
  public.release_stock(jsonb, text, text), public.stock_ledger_drift(),
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text), public.catalogue_product(text)
  from public, anon, authenticated, service_role;

grant execute on function public.health() to anon, authenticated;
grant execute on function public.category_visible(uuid), public.product_visible(uuid) to anon, authenticated;
grant execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text), public.catalogue_product(text)
  to anon, authenticated, service_role;
grant execute on function public.has_role(public.staff_role), public.is_staff(), public.is_catalogue_staff(),
  public.revoke_staff_role(uuid, text) to authenticated;
grant execute on function public.is_spec_list(jsonb) to authenticated, service_role;
grant execute on function public.receive_stock(uuid, integer, text, text, text) to authenticated, service_role;
grant execute on function public.reserve_stock(jsonb, text, text), public.release_stock(jsonb, text, text),
  public.stock_ledger_drift() to service_role;
-- trigger functions: no grant (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires)

revoke all on all functions in schema private from public, anon, authenticated, service_role;
```

`supabase/rollbacks/20261222000100_explicit_api_grants.down.sql`
```sql
-- Rollback for 20261222000100_explicit_api_grants.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Restores the pre-hotfix local state (Supabase CLI defaults). Warning: re-grants service_role broad table
-- privileges. On hosted dev, skip section 1 (dev never had default privileges). Runs in one transaction.
begin;
-- 1. default privileges (local/CI only)
alter default privileges for role postgres in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
-- 2. service_role table privileges as the 01/02 migrations left them under the defaults
grant all on public.profiles, public.staff_roles, public.audit_log,
  public.categories, public.products, public.product_variants, public.product_images to service_role;
revoke delete, truncate on public.categories, public.products, public.product_variants from service_role;
-- 3. function EXECUTE as before
grant execute on function public.health(), public.is_spec_list(jsonb) to public;
grant execute on all functions in schema public to service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;
commit;
```

## 5. Tests (tester writes first; both fail on main today)
1. **`supabase/tests/19_api_grants.test.sql`** (pgTAP, exact matrix):
   - (a) For every table/view in `public` (pg_class relkind r,p,v,m), the set of `(grantee, privilege)` from `information_schema.role_table_grants` for PUBLIC, anon, authenticated and service_role must equal §2 exactly. A table that is missing from the expected list fails the test, so each later feature extends the matrix.
   - (b) Column privileges (`information_schema.column_privileges`) must be exactly UPDATE on profiles.display_name and profiles.preferred_locale for authenticated and service_role, plus whatever the table-level SELECT implies. No other column-only grants.
   - (c) For every function in `public`, the direct EXECUTE grantees from `aclexplode(coalesce(proacl, acldefault('f', proowner)))` must equal §2. Grantee 0 means PUBLIC. An unlisted function fails the test.
   - (d) There are no sequences in `public`, or each one has an explicit matrix entry.
   - (e) `has_schema_privilege` gives USAGE on `public` to all three API roles and no privilege on `private` to any of them.
   - (f) `pg_default_acl` for role postgres in `public` grants nothing to anon, authenticated or service_role (tables, sequences, functions).
   - (g) Every table and function in `public` is owned by `postgres`, so (f) covers them.

   It fails today on (a), because service_role holds ALL on profiles and the other identity and catalogue tables. It also fails on (c), because health and is_spec_list are executable by PUBLIC, and on (f).
2. **`tests/unit/supabase/migration-grants.test.ts`** (Vitest, static, no DB). It parses `supabase/migrations/*.sql` in order and checks four rules:
   - R1: every `create table public.X` is followed, in the same or a later file, by a `revoke all on [table] … public.X …` whose role list contains public, anon, authenticated and service_role.
   - R2: the same rule for every `create [or replace] function public.F(`, using `revoke all|execute on function`.
   - R3: no `alter default privileges … grant`.
   - R4: every migration has a `supabase/rollbacks/<same name>.down.sql`.

   It fails today on R1 for 7 tables (identity and catalogue) and on R2 for several functions, for example health and is_spec_list. This rule is the one that ensures each grant comes from an explicit statement and not from defaults.

Existing tests 05, 07, 10, 11 and 13 must pass unchanged; none of their expectations change. No CI workflow change is needed. Once (f) holds, every later migration on the CI stack runs without defaults, the same as on dev. An optional extra, not required: a regression job that replays the migrations on a stack whose defaults were stripped first.

## 6. Assumptions and open issues
- [Certain] Every service-role caller in §1 needs only the cells in §2. pgTAP 13 dictates the service_role cells for catalogue and stock.
- [Likely] The CLI and `supabase db push` apply migrations as `postgres`. Check (g) verifies this. If it fails, the builder logs `Blocked - needs architect`.
- [Likely] A function inside a CHECK constraint needs EXECUTE for the writing role, which is why is_spec_list is granted to the writers. pgTAP 13's insert cells cover this.
- [Uncertain] What dev actually holds today. Nothing was queried against dev (read-only rule). After Raja applies the migration, rerun the nightly against dev.
- Follow-up for 03: no policy uses category_visible or product_visible any more. Revoking them from anon needs an approved change to pgTAP 05's exception list.

## Session log
#### architect · hotfix explicit grants spec · 2026-12-22
- Read: CLAUDE.md, architecture.md, roadmap.md, 03 intent.md, all 7 migrations and rollbacks, pgTAP 04/05/07/10/11/13, src/**, scripts/**, tests/fixtures/**, e2e helpers, ci.yml, regression.yml.
- Produced: this doc and an architecture.md decision-log row. 03 has no plan.md yet, so this log lives here.
- State: proposed. Waiting for Raja's approval, the lock move to 03 on main, and the dev apply.
- Next: tester writes the two test files in §5 (red), then the builder adds the migration and rollback exactly as in §4.

#### tester · hotfix explicit grants tests (§5) · 2026-12-22
- Read: CLAUDE.md, architecture.md, this doc, all 7 migrations, pgTAP 00/07/13, tests/unit/supabase conventions.
- Produced: `supabase/tests/19_api_grants.test.sql` (pgTAP, plan 49: (a) 9 tables + unlisted-relation check, (b) column grants, (c) 23 functions + unlisted-function check, (d) sequences, (e) 8 schema/private checks, (f) pg_default_acl + probe table/function created and rolled back, (g) postgres ownership); `tests/unit/supabase/migration-grants.test.ts` (R1–R4 plus a parser self-check on synthetic SQL).
- Results (red, before the migration): unit 2/14 fail, R1 (9 tables) and R2 (15 functions), self-check and R3/R4 pass. pgTAP on scratch PG16 `/tmp/pgv` (Supabase stub, 7 migrations): 26/49 fail: (a) 7 identity/catalogue tables, (b), (c) 13 functions (PUBLIC on health/is_spec_list, service_role on trigger/staff functions), (f) 3. With §4 SQL applied on a throwaway copy (reference, then dropped): 19 49/49; 00–18 all pass (17 with seed.sql); unit 15/15 with §4 migration + rollback temporarily in place (removed). Lint 0, typecheck 0. DBs dropped, cluster stopped.
- State: tests red, ready for builder.
- Assumptions / open issues:
  - [Certain] R1 also fails for inventory_levels and stock_movements (not just the 7 in §5): 0200 revokes from anon, authenticated, service_role but not `public`. §4 already covers them.
  - [Certain] (a)/(c) read the catalogs (relacl/proacl via aclexplode, grantee 0 = PUBLIC) not information_schema, so PUBLIC is seen regardless of the current role. Extension member objects are excluded.
  - [Likely] Supabase CLI's defaults for postgres are schema-scoped (`in schema public`), so the (f) probes pass after §4 in CI as they do on the stub. If CI shows global defaults, log `Blocked - needs architect`.
  - [Likely] R2 matches revokes by name + input types; the blanket `on all functions in schema` form does not count (§5 "names the function").
- Next: builder adds §4 migration and rollback exactly; then `npm run test` and `npm run test:db` green in CI.

#### builder · hotfix explicit grants migration (§4) · 2026-12-22
- Read: CLAUDE.md, architecture.md, this doc (§4, tester handoff d8dead4), 02 plan.md DB-run notes.
- Produced: `supabase/migrations/20261222000100_explicit_api_grants.sql` and `supabase/rollbacks/20261222000100_explicit_api_grants.down.sql`, copied verbatim from §4. No test paths, existing migrations or app code touched.
- Results: scratch PG16 + pgTAP cluster `/tmp/pgv` (Supabase role/auth stub, fresh DB, all 8 migrations + seed.sql): `pg_prove supabase/tests/*.test.sql` 18 files (00–07, 10–19), 885/885 PASS, `19_` 49/49. DBM `DB_URL=<throwaway> npx vitest run -c vitest.db.config.ts` 11/11. Rollback runs clean (service_role INSERT on profiles and PUBLIC EXECUTE on is_spec_list restored; `19_` red as expected); re-apply twice (idempotent) then full suite 885/885 again. DB dropped, cluster stopped. `npm run lint` 0 · `npm run typecheck` 0 · `npm run test` 65 files, 1503/1503 · `npm run build` exit 0.
- Not run here: `npm run test:db` via Supabase CLI and `scripts/check-db-types.sh` (both need Docker; none here), `npm run test:e2e` (needs a Supabase stack). CI authoritative.
- State: built; `src/types/database.ts` unchanged (grant-only migration, no table/column/function signature change).
- Assumptions / open issues:
  - [Likely] Generated types are unaffected by grants; check-db-types in CI confirms.
  - [Likely] (g)/(f) hold on the CLI stack as on the stub; if CI shows global defaults, `Blocked - needs architect`.
  - [Certain] Applying to hosted dev and moving the roadmap locks to 03 still need Raja's OK; nightly drift check flags dev until applied.
- Next: push/PR with full CI (test:db, e2e, db-types); Raja approves dev apply.
