# Plan: Poojas and ready-made kits (04a)
Active feature: **04a-poojas-kits**. Branch `claude/project-thread-qutis6` is fixed by the session, so the CLAUDE.md branch rule cannot find this folder: every role prompt names it, and so does the PR title.
Spec: ./spec.md · Intent: ./intent.md · Status: **approved** (Raja, 2026-12-23 20:50 UTC, decision card "Approve and start building") · Date: 2026-12-23
Approvals so far: intent (Raja, 2026-12-23 19:21 UTC, Q1–Q4 (a)); spec (Raja, 2026-12-23 20:22 UTC, "Approve S1 to S9": every recommendation, the six approved-test edits of Part C §6 (S7) and the architecture rows of Part A §8 (S8)). Plan gate: approved 2026-12-23 20:50 UTC, including P10 (fourth e2e shard and the two extra approved-test edits).
Locks: 04a needs the **schema lock** and the **architecture lock**. PR 20 (roadmap only) splits row 04 and claims both; it must be merged by Raja before step 2.
Precedence: AC text, then Part B copy (spec header); spec "Problems found and fixed" and Part C §8 (K1–K6, as resolved) override older wording. Error codes: Part A §3. SQL: Part A §4.2 verbatim.
Sandbox: no Docker. Local proof = `npm run lint`, `typecheck`, `test`, `build`, plus applying all migrations + `seed.sql` to a throwaway PostgreSQL 16 under /tmp (minimal role/auth stub, as in spec §4.6) and running plain-SQL checks. pgTAP (`test:db`), DBM, e2e and perf are proven only by CI on the pull request (ephemeral Supabase CLI stacks, PG 17). A step whose proof names CI is not done until that CI run is green.
Tags: spec Part C §1 (`@writes`, `@writes @local-only`, hosted-safe, `@smoke`), enforced by the new `tests/unit/ci/smoke-tags-kits.test.ts`. Test titles start with their AC / A11Y id.
Out of scope everywhere: spec Part A §10 (04b, 05, profit, pre-packed kits, kits in search, recipe copy across kits, line reordering, any hosted Supabase / Vercel / GitHub change by Claude).

## Plan-level decisions (only what the spec leaves open; for the architect to confirm in plan review)
- **P1 One migration, built in four steps.** `supabase/migrations/20261225000100_poojas_kits.sql` grows by spec §4.2 section groups: step 4 = §1–§3 (tables, domain, row triggers, image guard, price core incl. `kit_tier_quotes` and `kit_tier_allocation`) + the table lines of §9 + all of §10 (RLS) + the §9 private revokes for those functions; step 5 = §4–§6 (guards, audit, `save_kit_tier`, `set_kit_tier_active`); step 6 = §7 (admin reads); step 7 = §8 (public reads) and the final §9 block. Each step adds only its own revoke / grant lines; the §9 private revoke, function revoke and grant are single statements that grow by step in final order (step 4: the 8 helpers of §2–§3; step 5: three trigger functions plus the two write functions; step 6: seven admin reads; step 7: `kit_lines_json` and the catalogue grant); at step 7 the file equals §4.2 byte for byte (whitespace-normalised check in the scope test). The rollback (§4.4) exists from step 4 (`if exists` throughout, `ROLLBACK_BLOCKED` guard first) and is complete at step 7.
- **P2 Every step ends green; approved-test edits land with the code that needs them** (03b P7). Part C §6: #1 `19_api_grants` grows row by row (six table rows at step 4, two function rows at 5, seven at 6, six at 7, ending at `plan(78)`; the tester keeps the section comments equal to the row counts and checks at step 7 that `git diff main` equals §6 #1); #2 `05_functions` at step 7; #5 `growth-guard` and #6 `seed-fixture` at step 8; #3 `admin-shell.spec.ts` at step 15; #4 `home.spec.ts` at step 25. The tester cites the S7 approval in the session log before each edit.
- **P3 Generated types (architect ruling).** No local stack, so `database.ts` comes from the CI generator at **every** DB step (4–7). `scripts/check-db-types.sh` copies its output to `test-results/db/database.generated.ts` before the diff (done in step 3), so the evidence upload carries it. Each DB step is two pushes: the first may fail only on the types check; the builder commits the generated file unchanged; the second must be fully green. Pinned by `tests/unit/supabase/database-types-04a.test.ts` from step 7.
- **P4 Offerings and the header.** `SiteHeader` (used by store pages, sign-in, `forbidden.tsx` and `not-found.tsx`) awaits `getOfferingsForRequest()` (React `cache`, public client) alongside `getAccountSummary()` and passes `items = mainNavItems(offerings)` to `Header` → `MainNav`. `nav-items.ts` exports the function, not the constant (no test imports the constant [Certain: grep]). The try/catch covers creating the client as well as the rpc, so a missing env var, a missing function or any error yields `{ hasKits: false, hasPoojas: false }` and a server log line.
- **P5 "Also activate n tiers" (spec C9)** is one server action, `activateKitAction`, that calls `setTierActive` for each ticked tier in display order and then activates the kit, stopping at the first refusal and returning per-tier results; one revalidation. Not one transaction (C9).
- **P6 Copy tests split by subtree** so none is red before its keys exist: `tests/unit/i18n/messages-admin-kits.test.ts` (adminKits.*, the "margin"/"profit" rule of A11Y-12) at step 15; `messages-kits.test.ts` (kits.*, `kitsText` without "customisable") at step 23.
- **P7 Files that grow across steps:** smoke `e2e/smoke/kits-gate.spec.ts` (admin cases at 15, storefront and API at 24); `tests/perf/kits-speed.test.ts` (DB cases at 10, page TTFB at 26); `migration-04a-scope.test.ts` (per section, whole-file at 7).
- **P8 Lessons from 03b, binding on tester and builder:** load a page and its component one after the other in unit tests, never in `Promise.all` (cold-import double evaluation); set state after an `await` inside `startTransition` (lost-response flake); every debounce / poll timer is cancelled on unmount (`useFocusWhenReady` pattern; PriceCheckPanel's 500 ms debounce); never `opacity` on text for busy / stale states (axe contrast); `@writes` seeds hang under one inactive top-level category `e2e4a-root` (03b category-tree slowdown); perf seeds `analyze` only kit tables, never `products` / `product_variants` (02 AC-30); Playwright `selectOption` does not focus.
- **P9 Branch and PR.** The branch stays as it is. CI runs only on pull requests and main, so a **draft PR** titled "04a poojas-kits: …" is opened at step 3's push.
- **P10 Fourth e2e shard (needs Raja's OK at this gate).** Nine recent main runs: test step 215–414 s per shard, slowest job 601 s of 900 s (one slow browser install). After 04a about 630 s per job, or about 920 s with a slow install, over the limit. Four shards: about 490 s, or about 790 s. This edits two more approved tests, `tests/unit/ci/workflows.test.ts` (shard list, titles, `/3` → `/4`; the 15-minute timeout stays) and `tests/unit/ci/e2e-shards.test.ts` (`SHARDS = 3` → `4`). Lands in step 3.
- **P11 Fewer browser tests, same coverage.** e2e access matrix: every route for store_admin, one route per other role, desktop only (unit `kits-pages-require-role` covers all pairs). Query validation and 405 probes: unit only, one GET per API route in e2e. Forbidden writes: one action per role. Labels (A11Y-15) and heading order (A11Y-18): component tests plus one e2e page each. API, access and stock-leak specs: desktop only.
- **P12 Test hygiene (tester review).** `e2e/catalogue/**` stays hosted-safe (existing guard PLAN-13): every `@local-only` storefront case lives in `e2e/admin/kits-visibility.spec.ts`. Store-wide changes (discount limit, price-check empty state) are `@writes @local-only`. Hosted-safe price-check assertions filter by fixture kit slug and never pin the total. `@writes` tests put only `E2E4A-` SKUs in recipes. The kit stock-leak pattern allows `quantity` (recipe quantity) and forbids `available_kits|availableKits`. Kit cards and rail props carry no `quantity` or `available*` key (02 `no-stock-leak` reads the home page).

## Files that change
(T) = tester-owned test path (builder never edits). New unless marked (mod).
- **Database (builder):** `supabase/migrations/20261225000100_poojas_kits.sql`, `supabase/rollbacks/20261225000100_poojas_kits.down.sql`, `supabase/seed.sql` (mod: kit section, FR-12, Part C §3.1), `src/types/database.ts` (mod: generator output only).
- **CI and dev (builder):** `.github/workflows/apply-dev-migrations.yml` (mod: after-counts filtered to tables present before; full list kept as `evidence/row-counts-after-all.json`), `.github/workflows/ci.yml` (mod: perf filter lines, spec §4.5), `sdlc/features/04a-poojas-kits/dev-checks/{pre,post}.sql`.
- **Lib (builder):** `src/lib/validation/admin-kits.ts`, `src/lib/validation/kits.ts`, `src/lib/validation/admin-catalogue.ts` (mod: export `SortOrder`, `ListQ`, `ListPage`, `ImageContentType`, `ImageSize`), `src/lib/i18n/messages/en.ts` (mod: `kits.*`, `adminKits.*`, `kitsText`).
- **Server (builder):** `src/server/services/catalogue-kits.ts`, `src/server/services/admin-kits.ts`, `src/server/services/admin-write.ts` (mod: `AdminTable`), `src/server/services/admin-images.ts` (mod: single-image generalised, category wrappers kept), `src/server/http/errors.ts` (mod: §3 rows), `src/server/supabase/proxy.ts` (mod: skip refresh on `/api/v1/kits`, `/api/v1/poojas`).
- **Routes (builder):** `src/app/admin/kits/page.tsx` (mod), `src/app/admin/kits/{actions.ts,new/page.tsx,[id]/page.tsx,[id]/tiers/new/page.tsx,[id]/tiers/[tierId]/page.tsx,price-check/page.tsx,poojas/page.tsx,poojas/new/page.tsx,poojas/[id]/page.tsx,types/page.tsx}`, `src/app/(store)/{kits/page.tsx,kits/[slug]/page.tsx,poojas/page.tsx,poojas/[slug]/page.tsx}` (+ `error.tsx` as 02), `src/app/api/v1/{kits/route.ts,kits/[slug]/route.ts,poojas/route.ts,poojas/[slug]/route.ts}`, `src/app/(store)/page.tsx` (mod: card, rail), 03a touch-ups (mod): `src/app/admin/catalogue/products/[id]/page.tsx`, `…/[id]/variants/page.tsx`, `…/[id]/variants/[variantId]/page.tsx`, `src/app/admin/catalogue/prices/page.tsx`.
- **Components (builder):** `src/components/kits/*` (KitCard, PoojaCard, TypeFilter, TierChooser, KitPriceBlock, SavingLine, KitContents, KitRail), `src/components/admin/kits/*` (KitsSubnav via the 03b SubNav, PriceCheckStatus, TierEditor, RecipeEditor, ItemSearch, PricingFields, PriceCheckPanel, kit and pooja forms, ActivationPanel-lite, type list), `src/components/admin/catalogue/kit-usage-notice.tsx`; mod: `src/components/layout/{nav-items.ts,main-nav.tsx,main-nav-drawer.tsx,header.tsx,site-header.tsx}`, 03a product / variant dialogs that show the warning.
- **Docs (planner):** `sdlc/features/04a-poojas-kits/deploy-dev.md`.
- **Tests (T):** gated edits per P2; pgTAP `supabase/tests/{37_kits_schema,38_kit_price_core,39_save_kit_tier,40_kit_activation,41_kit_availability,42_kit_admin_reads,43_kit_public_reads,44_kits_security,45_kit_fixture_contract}.test.sql`; DBM `tests/db/{kit-tier-race,kit-seed-idempotency}.test.ts` + `tests/fixtures/db/{set-kit-tier-active-no-kit-lock,save-kit-tier-no-kit-lock,save-kit-tier-desc-lock}.sql`; perf `tests/perf/kits-speed.test.ts`, `tests/fixtures/perf-kits.ts`; fixtures `tests/fixtures/{kits,admin-kits,kits-sources}.ts`, `tests/fixtures/growth-guard.ts` (mod), `e2e/helpers/admin-kits.ts`; unit (names per Part C §2): `tests/unit/supabase/{migration-04a-scope,database-types-04a}.test.ts`, `tests/unit/ci/{kits-ci,smoke-tags-kits}.test.ts`, `tests/unit/validation/{admin-kits,kits}.test.ts`, `tests/unit/server/{errors-kits,catalogue-kits-service,admin-kits-service,admin-images-kits}.test.ts`, `tests/unit/admin/{kits-actions,kits-pages-require-role,catalogue-kit-usage-pages}.test.ts(x)`, `tests/unit/security/{kits-no-service-role,kits-no-delete}.test.ts`, `tests/unit/api/kits-routes.test.ts`, `tests/unit/server/proxy-public-cache-kits.test.ts`, `tests/unit/components/layout/main-nav-offerings.test.tsx`, `tests/unit/i18n/{messages-admin-kits,messages-kits}.test.ts`, `tests/unit/fixtures/kits-fixtures.test.ts`, component tests under `tests/unit/components/{kits,admin-kits}/`; e2e and a11y specs as Part C §2.
- **Unchanged by contract (builder keeps green):** Part C §6 "Checked, unchanged" list, notably `pages-require-role.test.ts` (kits page renders with rpc `{data:null}`), `stock-ops-pages-require-role.test.ts` (`/admin` makes exactly one rpc), `action-roles.test.ts`, `apply-dev-migrations.test.ts` (literal diff kept), `migration-grants.test.ts`, `messages.test.ts`, `out-of-scope.spec.ts`, `17_fixture_contract`.

## Migrations
One migration and one rollback, spec §4.2 / §4.4 verbatim, built per P1. No existing object altered (AC-32). Local proof per DB step: apply all 12 migrations and `seed.sql` to throwaway PG 16, re-run the spec §4.6 plain-SQL checks that apply, then rollback (on an empty kit DB) and re-apply. pgTAP proof: the CI `db` job. Dev: never applied by Claude; after merge Raja runs `apply-dev-migrations.yml` with `checks=04a-poojas-kits` and his OK (S9: the nightly is red from merge until then; apply the same day).

## Steps
Each step: tester writes the listed tests first and logs the expected red reason per file (03b red-first protocol, incl. negative controls run once against a throwaway reference); builder implements until green; max 3 fix attempts, then `Blocked - needs <role>`. "Verify" = all six verification commands, with `test:db` / `test:e2e` / perf from CI as stated. **Push** = push the branch for a CI run at the end of the step instead of waiting for the end. ∥ = may run in parallel with the named step (no shared files).

- [x] 1. **Gate (orchestrator, tester).** Raja's plan approval logged (wording, time). PR 20 merged by Raja (roadmap split, locks). Main merged into the branch. Tester logs the authority for the approved-test edits: six from S7, two from P10. — tests first: none — proof: session-log entry; roadmap on main shows both locks at 04a. **Blocks all other steps.**
- [x] 2. **Architecture rows (architect).** Add the six Part A §8 rows to architecture.md's decision log (04a holds the lock). — tests first: none (docs) — proof: docs-only diff; reviewer compares with §8. ∥ 3.
- [x] 3. **CI and dev-apply infrastructure.** Fourth e2e shard (P10); generated-types copy in `check-db-types.sh` (P3); `apply-dev-migrations.yml` (filtered after-counts, raw list kept, Part C §3.4 G2), ci.yml perf filter lines (§4.5, plus `src/components/kits/**` and `src/components/admin/kits/**`), `dev-checks/pre.sql` (kit tables absent, baseline counts, drift 0) and `post.sql` (six tables present and empty except one `store_settings` row, grants as §4.3, never calls a write function). — tests first: `tests/unit/ci/kits-ci.test.ts` (filter and evidence file; perf paths; `save_kit_tier|set_kit_tier_active` forbidden in dev-check SQL); gated P10 edits; `apply-dev-migrations.test.ts` unchanged (each dev-check file is one SELECT without write, grant or `do` keywords; grants are read with `has_*_privilege`) — proof: `npm run test`, lint, typecheck. **Push**: open the draft PR; CI green on four shards. Out of scope: running the dev-apply workflow. ∥ 2.
- [x] 4. **DB-1: tables, triggers, price core, RLS** (P1 group 1; `kit_tier_quotes` as amended by A1). Test rows are built in FR-12 order (insert inactive, lines, activate tier, set default, activate kit) so step 5's guards do not turn them red. — tests first: `37_kits_schema` (AC-1–3 schema, CHECKs, `NEW_ROW_INACTIVE`, image path, composite FKs, no DELETE grant); `38_kit_price_core` (AC-6 every example via `private.kit_price`, shape CHECK, no float; AC-13 order and exact limit; AC-36 allocation example, ties, 200-tier property); `41_kit_availability` (AC-14, AC-17, AC-18 via `private.kit_tier_quotes` as postgres, incl. 03a single edit and 03b `bulk_price_apply` drift); 19 six table rows; `migration-04a-scope.test.ts` group-1 rules (only `create …` + the two `alter table public.kits` FKs + one settings insert; revoke before grant; rollback skeleton) — proof: local PG 16 apply / rollback / re-apply; lint, typecheck, unit, build; **Push**: CI `db` green (01, 07, 13, 19 and 37/38/41). Out of scope: guards, writes, reads.
- [x] 5. **DB-2: guards, audit, `save_kit_tier`, `set_kit_tier_active`** (§4–§6). — tests first: `39_save_kit_tier` (AC-4, 5, 6 through the function, 7, 8, 9, 12; early role gate IO/customer `42501`); `40_kit_activation` (`NEW_ROW_INACTIVE` fires before the tier guard; AC-1–3 audit, AC-10 (a)–(e) incl. K2 hand-over, AC-12 trigger sources); 19 two rows; scope group 2 — proof: local PG 16; **Push**: CI `db`. Out of scope: concurrency (step 9).
- [x] 6. **DB-3: admin reads** (§7). — tests first: `42_kit_admin_reads` (AC-11 preview == saved quote, 20 random drafts, writes nothing; AC-13 limit edit; AC-15 set equality and order; AC-16 usage; AC-36 `share_paise`; IO 0 rows); 19 seven rows; scope group 3 — proof: local PG 16; **Push**: CI `db`.
- [x] 7. **DB-4: public reads, final grants, rollback, types** (§8, §9). — tests first: `43_kit_public_reads` (md5 of the 02 read functions, AC-26/32; NFR-S3; AC-9 public, AC-19 key scan, AC-21–24 incl. K3/K4 cases, AC-36 absent); `44_kits_security` (AC-29 cell by cell, AC-30, NFR-S2); 19 last six rows → `plan(78)`, diff = §6 #1; gated `05_functions` edit (§6 #2); `database-types-04a.test.ts`; scope whole-file (file = §4.2, AC-31, AC-32: 02–03b migration files unchanged, rollback = §4.4) — proof: local PG 16 incl. full rollback round trip; `database.ts` from CI generator; **Push**: CI `db` incl. `check-db-types.sh` green.
- [x] 8. **Kit fixtures (seed).** `seed.sql` kit section exactly as Part C §3.1 (insert inactive, lines, then activate where not active; existing variants only). — tests first: `tests/fixtures/kits.ts` (contract literals, `KIT_TABLES`), `45_kit_fixture_contract` (every §3.1 expected figure), `tests/db/kit-seed-idempotency.test.ts` (re-run writes nothing, no audit), gated §6 #6 `seed-fixture.test.ts` and #5 `growth-guard.test.ts` + `tests/fixtures/growth-guard.ts` (AC-33) — proof: local PG 16 seed twice; unit; **Push**: CI `db`, e2e (02/03 fixture specs unchanged).
- [x] 9. **Races (DBM, verification only).** Builder fixes SQL only if red. — tests first: `tests/db/kit-tier-race.test.ts` (AC-35 (a)–(g), ×20 held + ×20 together, invariants of Part C §5) + the three committed controls, which must go red — proof: CI `test:db`. A race that passes without its lock → `Blocked - needs architect`. ∥ 10.
- [x] 10. **Early speed check (perf DB cases).** — tests first: `tests/fixtures/perf-kits.ts` (Part C §4 seed: 300 kits × 3 tiers × 15 lines on the 02 volume seed, analyze kit tables only) and `tests/perf/kits-speed.test.ts` DB cases (`catalogue_kits` first and last page, `catalogue_kit`, `catalogue_poojas`, `admin_kits`, `admin_kit_tiers`, `admin_kit_price_check` ≤ 300 ms; `save_kit_tier` 40 lines and preview ≤ 150 ms) — proof: **Push**: CI `perf` green. Sandbox after amendment A1: p95 56–93 ms on the 5,077-variant seed. If CI exceeds 300 ms: `Blocked - needs architect`; budgets are never raised and the ordering does not change without Raja. ∥ 9.
- [x] 11. **Validation, errors, admin copy errors.** Spec §5.1 (`admin-kits.ts`, `kits.ts`), `admin-catalogue.ts` exports, `errors.ts` §3 rows + `CATALOGUE_CONSTRAINT` prefixes + defensive details, `adminKits.errors.*` keys (G6: pricing-level message when no ₹ field). — tests first: `tests/unit/validation/{admin-kits,kits}.test.ts` (AC-4 lines, AC-6 parsers incl. `Number(x)*100` control, AC-13 limit, pages lenient / API strict); `tests/unit/server/errors-kits.test.ts` (every §3 row, FR-7) — proof: unit, typecheck, lint.
- [x] 12. **Public service** `catalogue-kits.ts` (§5.2) incl. `getOfferingsForRequest` fail-soft (P4). — tests first: `catalogue-kits-service.test.ts` (AC-19 DTOs field by field, AC-21–24 mapping, Part B §7.2 selected tier, FR-2 one rpc per loader, past-last page re-read, rpc error → `{false,false}`) — proof: unit, typecheck. ∥ 13.
- [x] 13. **Admin services** `admin-kits.ts`, `admin-write.ts` union, `admin-images.ts` generalisation (FR-9). — tests first: `admin-kits-service.test.ts` (AC-1–5, 11, 13, 15, 16 args and mapping; tier id = `idFromKey`; numbers only from rpc rows; `kitUsage` ≤ 500 ids), `admin-images-kits.test.ts` (entity kits/poojas); 03a `admin-images-service.test.ts` unchanged — proof: unit, typecheck. ∥ 12.
- [x] 14. **Server actions** `src/app/admin/kits/actions.ts` (FR-3, P5, `previewTierAction`). — tests first: `kits-actions.test.ts` (AC-28 every action × roles refused before parsing; revalidation only `/admin/kits*`; key kept on refusal, fresh after success), `kits-no-service-role.test.ts`, `kits-no-delete.test.ts`, `tests/fixtures/kits-sources.ts` (each listed file must exist and not be empty, so these can fail first) — proof: unit, lint, typecheck. **Cut-line checkpoint** (Risks).
- [x] 15. **Admin shells, sub-nav, kits list, access.** Every `/admin/kits/**` route guarded (`requireRole('kits')`, bad ids → admin 404), "Kit sections" sub-nav with "Price check (n)", `/admin/kits` list from `admin_kits` (renders on `{data:null}`), all `adminKits.*` copy keys, frozen here so steps 20 and 21 do not both edit `en.ts`. — tests first: `kits-pages-require-role.test.ts` (AC-27), `messages-admin-kits.test.ts` (P6), `smoke-tags-kits.test.ts`, `tests/fixtures/admin-kits.ts` + `kits-fixtures.test.ts` (`seedKitScenario`, P8 root category), `e2e/helpers/admin-kits.ts`, `e2e/admin/kits-access.spec.ts` (hosted-safe GET matrix), `kits-gate.spec.ts` admin part, gated §6 #3 `admin-shell.spec.ts` — proof: unit, build; CI e2e at step 17's push.
- [x] 16. **Pooja types and poojas admin** (Part B §12, §13). — tests first: component tests (type list inline edit, pooja form), `e2e/admin/kits-poojas.spec.ts` (AC-1, AC-2 create inactive, edit with token, activate, image on local Storage; `@writes`) — proof: unit, build.
- [x] 17. **Kits list and kit page** (Part B §8, §9): kit form, image, tiers list with PriceCheckStatus, default tier, activation dialog with "Also activate n tiers" (P5; each tier's token comes from the page, and if any tier is refused the kit is not activated and the message says so), D1 warnings. — tests first: components (ActivationPanel, PriceCheckStatus text + icon), `e2e/admin/kits-kit.spec.ts` (AC-3, AC-10 on screen) — proof: unit, build; **Push**: CI e2e (steps 15–17).
- [x] 18. **Tier editor A: details, contents, price, save** (Part B §10.1–§10.3, §10.5 save; no-JS path; `?copy=`). — tests first: TierEditor / RecipeEditor / ItemSearch / PricingFields component tests (40-line cap, dup line, blank qty, item-named controls), `e2e/admin/kits-tier-editor.spec.ts` (AC-4, AC-5 double click and lost response, AC-7 / A11Y-13, AC-9, A11Y-8 editor part; `@writes`) — proof: unit, build. Out of scope: live panel, conflict UI.
- [x] 19. **Tier editor B: live price check, conflicts, activation** (Part B §10.4, §10.5, §15). — tests first: PriceCheckPanel test (server numbers only; fake timers, 5 changes → 1 call; timer cancelled on unmount), `e2e/admin/kits-conflict.spec.ts` (AC-8 `PRICES_CHANGED`, A11Y-14), `e2e/admin/kits-forbidden-writes.spec.ts` (AC-28 replayed as IO / customer, 0 rows), `e2e/a11y/admin-kits-focus.spec.ts` (A11Y-12, tier editor part) — proof: unit, build; **Push**: CI e2e.
- [x] 20. **Price-check page and discount limit** (Part B §11). — tests first: `e2e/admin/kits-price-check.spec.ts` (AC-15 three fixture rows in order hosted-safe; `?show=`; limit edit with token and empty state `@writes @local-only`), `admin-kits-focus.spec.ts` price-check part (A11Y-12) — proof: unit, build. ∥ 21.
- [x] 21. **03a touch-ups: "used in kits"** (Part B §14, AC-16). — tests first: `catalogue-kit-usage-pages.test.tsx` (one `admin_kit_usage` call per page after the guard, SA only, failed read → "We couldn't check…" and never throws; `stock-touchups-pages.test.tsx`, `bulk-prices-page.test.tsx` unchanged), `e2e/admin/kits-usage-warnings.spec.ts` (A11Y-20, K6 own rows for confirm) — proof: unit, build; **Push**: CI full suite (admin complete). ∥ 20.
- [x] 22. **Public API and proxy** (AC-25, G1). `proxy.ts` skip list, four GET routes (02 headers, 405 on other methods). — tests first: `kits-routes.test.ts`, `proxy-public-cache-kits.test.ts` (no Set-Cookie on the four paths; `proxy-public-cache.test.ts` unchanged), `e2e/api/kits.spec.ts` (hosted-safe) — proof: unit, build. Proxy change lands in this step, never after the routes. ∥ 23.
- [x] 23. **Storefront components and copy** (Part B §2, §16, incl. the `kitsText` change; K5 per-item "Out of stock" only). — tests first: component tests for KitCard ("From" only when `priceVaries`), PoojaCard, TypeFilter, TierChooser, KitPriceBlock, SavingLine (only > 0), KitContents (extras have no controls), KitRail; `messages-kits.test.ts` (P6) — proof: unit, build. ∥ 22.
- [x] 24. **Storefront pages** `/poojas`, `/poojas/[slug]`, `/kits`, `/kits/[slug]` (per-request rendering, NFR-S5). — tests first: `e2e/catalogue/{poojas,kits,kits-no-stock-leak}.spec.ts`, `e2e/a11y/kits-chooser.spec.ts` (A11Y-4–6), `kits-no-js.spec.ts` (A11Y-8 storefront), A11Y-7 cases, `kits-gate.spec.ts` storefront part, AC-26 (`/shop?q=` shows no kit) — proof: unit, build. Not linked from anywhere yet.
- [x] 25. **Menu and home go live** (AC-20, FR-8, P4): `mainNavItems(offerings)`, header fail-soft, offerings card "Explore kits", "Popular Pooja Kits" rail. — tests first: `main-nav-offerings.test.tsx` (4 combinations; error / missing function → no links, page renders; one call per request), `e2e/catalogue/kits-home-nav.spec.ts` (A11Y-3, A11Y-9 data branch hosted-safe, rail ≤ 4), `e2e/admin/kits-visibility.spec.ts` (`@writes @local-only`: A11Y-9 no-data branch, AC-14 HTML, AC-20/23 after an activation), gated §6 #4 `home.spec.ts` — proof: unit, build; **Push**: CI full suite.
- [x] 26. **Speed gate complete** (AC-34). — tests first: `kits-speed.test.ts` TTFB cases (`/kits`, `/kits/[slug]`, `/poojas`, `/admin/kits`, tier editor ≤ 500 ms; 03a product page TTFB informational) — proof: CI `perf`. Red → builder (SQL / page) or `Blocked - needs architect`; no budget change.
- [x] 27a. **Storefront accessibility sweep** (27a and 27b check finished screens, so they are not red first; the tester logs one negative control per spec). — tests first: `e2e/a11y/kits-{axe,layout,landmarks,motion}.spec.ts` (A11Y-1, 2, 15–18, 21 storefront states; empty states `@local-only`) — proof: all six commands; CI e2e. ∥ 27b.
- [x] 27b. **Admin accessibility sweep.** — tests first: `e2e/a11y/admin-kits-{axe,layout,forms,landmarks,keyboard,motion}.spec.ts` (A11Y-1, 2 incl. 40 lines × 60-char names, 10, 11, 15–19, 21) — proof: all six commands; **Push**: CI full suite green twice with 0 flaky (03b merge bar). ∥ 27a.
- [x] 28. **Dev deploy guide (planner)** `deploy-dev.md` (03b format): spec §4.5 rollout order (pending 03a/03b first, then `apply-dev-migrations.yml` with `checks=04a-poojas-kits`, kit seed `npm run seed:catalogue -- --target dev`, one dev regression, AC-38 checklist by Raja); expected nightly states before / after; rollback refusal rule. — tests first: none (doc) — proof: reviewer reads it. ∥ any step after 8.

## Risks and rollback
| Risk (riskiest first) | Mitigation |
|---|---|
| **Steps 5 and 7: the write functions, guards and public reads** are the bulk of the SQL; pgTAP runs only in CI | §4.2 verbatim (any change → `Blocked - needs architect`); local PG 16 apply + spec §4.6 checks each step; push after every DB step; scope test compares the final file with §4.2 |
| **Step 10: `catalogue_kits` speed** on the PG 17 CI runner | Amendment A1 (p95 56–93 ms in the sandbox against 300 ms); measured before any UI depends on it |
| **Steps 18–19: tier editor** (40-line client state, debounced preview, conflict, no-JS, focus map) at 360 px | Server computes every number; split into two steps; P8 lessons (transitions, timers, no opacity); CI e2e pushed after 19 |
| **Step 9 races** rely on lock reasoning partly [Likely] (AC-35 d, g) | Committed negative controls must go red; `Blocked - needs architect` if a race passes without its lock |
| **CI e2e time** | Fourth shard (P10) and fewer browser repeats (P11) |
| **Header fail-soft** now also runs on sign-in, 403 and 404 pages (spec §6 names only "site header") | P4: try/catch around client creation and rpc; U test for a thrown client |
| **Hosted nightly red from merge until the dev apply** (S9, growth guard fail-closed) | Step 28 guide; tell Raja at PR time; apply the same day |
| **Two-week size** (below) | Cut-line checkpoint after step 14 |
| PG 16 sandbox vs PG 17 CI | CI authoritative; nothing version-specific in §4.2 [Likely] |

**Size [Likely over two human-team weeks].** 28 steps; Part C plans ≈ 420 pgTAP assertions, ≈ 420 unit cases, ≈ 210 e2e per project and 13 perf budgets, more than 03b (26 steps, which needed several CI fix rounds after the last step). In human-team terms that is ≈ 2.5–3 weeks. Elapsed time will be much shorter: 03b (26 steps) went from approved intent on 2026-12-22 to merged on 2026-12-23, so expect one to two days plus Raja's review time [Likely]. The intent's cut line (home rail; pooja type filter) saves only about a day: it removes KitRail and its home section from step 25 and TypeFilter from steps 23–24 (the SQL stays, as removing `catalogue_pooja_types` would change the approved migration and the 19 rows). Bigger savings need Raja's OK: drop the API (step 22, S5, ≈ 0.5 day), copy-a-tier (A11Y-11), the "Also activate n tiers" checkbox (P5). **Checkpoint:** if steps 1–14 take more than a day of elapsed work, the orchestrator asks Raja which of these to cut before step 15.

**Rollback.** Code: revert the PR. Because the header fails soft, reverting code with the migration still on dev is safe. Database (dev only, Raja's OK): §4.4 rollback refuses while kit, pooja or type rows exist (`ROLLBACK_BLOCKED`); remove the kit seed rows by hand first; audit rows stay. Order: revert code first, then the database, never the reverse (kit pages would 500).

## Proof of done — AC and A11Y → step map
Short names: pgTAP `NN` = `supabase/tests/NN_*.test.sql`; U = unit; E = e2e; P = perf. Full cases: spec Part C §2. Hosted = hosted-safe part runs in dev / staging regression.
| ID | Step(s) | Main tests | Hosted |
|---|---|---|---|
| AC-1 | 4, 5, 13, 16 | 37 · 40 · admin-kits-service · kits-poojas | no |
| AC-2 | 4, 5, 13, 16 | 37 · 40 · admin-images-kits · kits-poojas | no |
| AC-3 | 4, 5, 13, 17 | 37 · 40 · kits-kit | no |
| AC-4 | 5, 11, 13, 18 | 39 · admin-kits validation · kits-tier-editor | no |
| AC-5 | 5, 9, 13, 18 | 39 · kit-tier-race (f) · errors-kits · kits-tier-editor | no |
| AC-6 | 4, 5, 11 | 38 · 39 · admin-kits validation | no |
| AC-7 | 5, 11, 18 | 39 · errors-kits · kits-tier-editor | no |
| AC-8 | 5, 9, 19 | 39 · kit-tier-race (b) · kits-conflict | no |
| AC-9 | 5, 7, 18 | 39 · 43 · kits-tier-editor | no |
| AC-10 | 5, 9, 17, 19 | 40 · kit-tier-race (c, e) · kits-kit | no |
| AC-11 | 6, 13, 19 | 42 · PriceCheckPanel | no |
| AC-12 | 5 | 39 · 40 | no |
| AC-13 | 4, 6, 11, 20 | 38 · 42 · kits-price-check | no |
| AC-14 | 4, 25 | 41 · kits-visibility (`@local-only`) | no |
| AC-15 | 6, 20 | 42 · kits-price-check | yes (fixture rows) |
| AC-16 | 6, 13, 21 | 42 · catalogue-kit-usage-pages · kits-usage-warnings | open + cancel |
| AC-17, AC-18 | 4 | 41 | no |
| AC-19 | 7, 12, 24 | 43 · catalogue-kits-service · kits-no-stock-leak | yes |
| AC-20 | 12, 25 | main-nav-offerings · kits-home-nav | data branch |
| AC-21, AC-22 | 7, 11, 12, 24 | 43 · kits validation · poojas.spec | yes |
| AC-23 | 7, 10, 24, 25 | 43 · kits.spec · kits-home-nav (rail) | yes |
| AC-24 | 7, 12, 24 | 43 · catalogue-kits-service · kits.spec | yes |
| AC-25 | 22 | kits-routes · proxy-public-cache-kits · api/kits.spec | yes |
| AC-26 | 7, 24 | scope md5 · kits.spec (`/shop?q=`) · 02 suite unchanged | yes |
| AC-27 | 15 | kits-pages-require-role · kits-access · kits-gate | yes / smoke |
| AC-28 | 14, 19 | kits-actions · kits-forbidden-writes | no |
| AC-29, AC-30 | 7 | 44 (early role gates in 39, 42) | no |
| AC-31 | 4–7 | 19 (gated) · migration-04a-scope | no |
| AC-32 | 4–7, all | migration-04a-scope · whole existing suite | — |
| AC-33 | 8 | growth-guard (gated) · hosted specs GET-only | yes |
| AC-34 | 10, 26 | kits-speed | no |
| AC-35 | 9 | kit-tier-race + 3 controls | no |
| AC-36 | 4, 6, 7 | 38 · 42 · 43 | no |
| AC-37 | 27a, 27b | A11Y rows | — |
| AC-38 | after merge | manual checklist on dev (step 28 guide); A11Y-3, A11Y-10 are the automated proxies | manual |
| A11Y-1, A11Y-2 | 27a, 27b | kits-axe, kits-layout, admin-kits-axe, admin-kits-layout | read-only states |
| A11Y-3 | 25 | kits-home-nav | yes |
| A11Y-4, 5, 6 | 24 | kits-chooser | yes |
| A11Y-7 | 24 | kits.spec | yes |
| A11Y-8 | 18, 24 | kits-tier-editor (no-JS save, `?copy=`) · kits-no-js | storefront |
| A11Y-9 | 25 | kits-home-nav | data branch |
| A11Y-10, A11Y-11 | 27b | admin-kits-keyboard | no |
| A11Y-12 | 15, 19 | messages-admin-kits · admin-kits-focus | no |
| A11Y-13 | 18 | kits-tier-editor | no |
| A11Y-14 | 19 | kits-conflict | no |
| A11Y-15, 16, 17, 18, 21 | 27a, 27b | *-forms, *-landmarks, *-layout, *-motion | read-only parts |
| A11Y-19 | 27b | admin-kits-layout | yes |
| A11Y-20 | 21 | kits-usage-warnings | open + cancel |
FR / NFR (Part C §2.3): FR-1 / NFR-S1 14 · FR-2 12, 13 · FR-3 14 · FR-4, FR-5 13, 18 · FR-6 11 · FR-7 11 · FR-8 25 · FR-9 13 · FR-10 15, 23 · FR-11 documented only · FR-12 8 · NFR-S2 7 · NFR-S4 8 (`hygiene.test.ts`) · NFR-S5 22, 24.

## Deviations from plan
- **Steps 4–7 built together (orchestrator, 2026-12-23).** P1 split one migration over four steps to keep each reviewable. The full file has since been run as a whole three times on PG 16 (75 assertions, rollback, amendment A1), so the split would only add about eight CI rounds. Tests 37–44, the 19 and 05 edits and the scope tests are written first and seen red, then the whole §4.2 file lands. Every proof named in steps 4–7 still applies.

- **Full stack runs in the sandbox (2026-12-23).** The "Sandbox: no Docker" line and P3 are out of date: Docker with the local Supabase stack (PG 17.12, same images as CI) works, so pgTAP, DBM, e2e, perf and `gen types --local` run here before each push. P3's two-push types routine is not needed.
- **Amendment A2 to spec §4.2 (2026-12-23).** The tests found three places where the approved SQL broke the approved ACs: a fixed tier with no price could go live (AC-6, AC-10 e), kit audit entries lost `null` old/new values (AC-3, AC-12), an inactive variant kept its image (AC-24). SQL fixed; no AC and no test weakened.

- **P5 token order (orchestrator, 2026-12-23).** Activating a tier can set the kit's default tier, which moves the kit's token, so activating the kit afterwards with the page's token would always say "someone else changed this". `activateKitAction` now, when tiers are ticked: (1) reads the kit and refuses CONFLICT if its token is not the submitted one, before any write; (2) activates the tiers; (3) re-reads the token and activates the kit with it; (4) if a tier is refused after others were activated, revalidates the kit pages so a retry carries fresh tokens. No SQL change.

- **A11Y-8, new tiers without JavaScript (2026-12-24).** Without JavaScript an existing tier can be re-priced and `?copy=` works, but a brand-new tier cannot be priced and the pricing mode cannot be switched. Admin only; storefront pages work fully without JavaScript. Listed in the PR for Raja.

## Session log
### 2026-12-23 (orchestrator)
- Done: intent approved by Raja (decision card, 19:21 UTC: Q1–Q4 option (a), split into 04a and 04b). Spec drafted by architect, designer and tester, merged; conflicts in spec "Problems found and fixed".
- Validation: migration, seed, 75 SQL assertions, merge-edit checks and rollback on a throwaway PostgreSQL 16. No pgTAP, unit, e2e or CI run for 04a yet.
- Spec gate: approved by Raja 2026-12-23 20:22 UTC (decision card, "Approve S1 to S9"): all recommendations, the six approved-test edits (Part C §6) and the architecture rows (Part A §8).
- Next step: the planner writes this plan.
- Flag for roadmap.md (main, needs Raja's OK): split row 04 into 04a / 04b; 04a holds the architecture and schema locks. Flag for architecture.md: spec Part A §8.

#### planner · plan draft · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md (decision log to 2026-12-23), roadmap.md (row 04 unsplit; both locks "none"), 04a intent.md, spec.md (§0, Problems fixed, Part A §1–§12 incl. §4.2 section layout, §4.3–§4.6, §5, §6, §7, §8; Part B §0–§3, §12–§20; Part C §1–§9), 03b plan.md (format; lessons: P7 per-step 19 rows, CI types from generator output, e2e shard timeouts, cold-import and post-await flakes, timer leak, opacity contrast, category-tree slowdown, perf `analyze`). Code checked: `nav-items.ts` (constant, no test imports it), `main-nav.tsx`, `header.tsx`, `site-header.tsx` (also used by sign-in, `forbidden.tsx`, `not-found.tsx`), `src/app/admin/kits/page.tsx` (ComingSoon), `src/server/supabase/proxy.ts` (`PUBLIC_CATALOGUE_API` only), `apply-dev-migrations.yml` (l. 97, 123–125 literal diff), ci.yml perf filter (l. 44–52), migrations to `20261224000200`, pgTAP files 00–36, 03a product / variant / prices page paths, `package.json` scripts.
- Produced: this plan.md (draft, 28 steps + 27a/27b).
- Results: every AC-1–38 and A11Y-1–21 mapped to a step and test files; each step names tests first, proof and scope; the six approved-test edits placed with the code that needs them (P2); DB → services → admin → storefront → menu; proxy change with the API routes (22), dev-apply fix early (3), header fail-soft with the menu change (25); early perf check (10) with a named fallback; CI pushes marked.
- State: done (draft; not committed by planner; orchestrator commits).
- Assumptions / open issues:
  - [Certain] Locks and the roadmap split are not done yet; step 1 needs Raja's OK on main.
  - [Certain] The current branch name lacks the feature slug (P9).
  - [Certain] `SiteHeader` renders on sign-in, 403 and 404 too, so the fail-soft (AC-20) must hold there; spec §6 does not name them (P4).
  - [Likely] Spec problems, minor: Part A's own header still reads "Status: draft for review" under the approved spec header; Part A AC-20 says one call per request while Part B §1 speaks of "the same 60 s cache" (Part A wins, no cache beyond the request); `src/components/kits/**` and `src/components/admin/kits/**` are not in the perf filter, so a later component-only PR skips perf (same gap as 03b's risk row).
  - [Likely] P1–P9 are plan-made; the architect should confirm P1 (section groups), P4 and P5.
  - [Uncertain] Whether `catalogue_kits` stays under 300 ms on the CI runner; the fallback changes AC-23 ordering and needs Raja.
  - [Uncertain] Total effort: likely 2.5–3 weeks; the intent's cut line saves about a day.
- Next: architect — plan review (P1, P4, P5, fallback SQL shape); tester — plan annotations (red reasons, 19 row arithmetic per step); Raja — plan gate; then step 1.

#### orchestrator · plan review applied · 2026-12-23
- Architect: 6 Important findings applied (PR 20 for the locks, types per DB step, draft PR for CI, amendment A1, statement growth per step, test row order) plus the nits. P1, P2, P4–P9 accepted; P3 replaced.
- Tester: 6 Important findings and 9 nits applied (P11, P12, steps 3, 4, 5, 14, 15, 19, 20, 23, 25, 27). CI time measured on nine main runs → P10.
- Architect's optional second speed change (inlining `kit_line_rank`) not taken: A1 leaves enough headroom and it would break the "every function sets search_path" rule.
- Next: Raja — plan gate, including P10 and two approved-test edits beyond the six in S7.

#### orchestrator · step 1 · 2026-12-23
- Produced: PR 20 squash-merged to main on Raja's approval (roadmap split, both locks at 04a); main merged into this branch.
- Authority for approved-test edits: the six in spec Part C §6 (Raja, S7, 20:22 UTC); `workflows.test.ts` and `e2e-shards.test.ts` for the fourth shard (Raja, P10, 20:50 UTC). No other approved test may change without a new OK.
- State: done
- Next: architect step 2, tester and builder step 3.

#### tester, builder · step 3 · 2026-12-23
- Produced: `kits-ci.test.ts` (52 red before the build), the two P10 edits; fourth shard, perf paths, filtered row counts, types copy, dev-checks.
- Results: tests/unit/ci 273 pass, lint clean, types check exit 0; `pre.sql` clean before 04a; `post.sql` clean after the A2 SQL in a rolled-back transaction, with six negative controls.
- Open: `pre.sql` writes the drift query out (the read-only dev role cannot execute `stock_ledger_drift()`, commit d7d40b5). Four-shard timing is proven only by CI.

#### tester, architect · steps 4–8 tests · 2026-12-23
- Produced: 37–45 pgTAP, scope and types tests, `tests/fixtures/kits.ts`, kit seed DBM test, approved edits 19, 05, growth-guard, seed-fixture. All seen red on the 03b database; 37–44, 19 and 05 green with A2 (1,046 assertions). Broken variants (rounding, MRP refusal, hand-over, reserved stock) each turn tests red.
- Logged under §6 #5: the growth-guard edit needed two more lines than listed (`all` includes the kit counts; the baseline-missing count).
- Wording gap for the PR: AC-24 "out-of-stock status" for a hidden item is really "its stock status" (AC-17: category visibility does not matter).
- Next: builder lands §4.2/§4.4, types and the kit seed.

#### builder, tester · steps 4–14 · 2026-12-23
- Produced: migration and rollback (byte-equal to §4.2/§4.4), types, kit seed; validation, errors, public and admin services, 18 actions; race and speed tests; tests first for 15–17.
- Results: pgTAP 2,697 pass twice after a reset; DBM 89 pass; races (a)–(g) pass and their controls go red; perf p95 worst 141 ms (`admin_kits`, budget 300), save 10 ms (budget 150); unit server/validation/admin/security 2,351 pass.
- 39 and 40 (04a's own tests) ordered audit rows by disk position; now read only the rows one action adds. Same assertion counts, stricter lookups.
- Steps 9 and 10 were not red first (SQL already landed); the controls prove the race tests.
- Next: builder 15–17; testers 18–25.

#### builder, tester · steps 15–25 · 2026-12-23
- Produced: admin screens, tier editor, price check, "used in kits", public API, shop pages, menu, home; tests first for each; tests for 26 and 27 written.
- Results: unit 5,566 pass, typecheck, lint and build clean. First e2e runs: 7 tests contradicted the spec or the approved SQL (a price above MRP, a discount over the limit expected as ok, unsorted key list, wrong locators, a URL read too early, Next's route announcer counted as an alert). They go back to the tester; no page was bent to fit them.
- `kits-actions.test.ts` (04a's own, step 14) changed for the P5 token order.
- Next: tester fixes the 7 and runs 26 and 27; draft PR for CI.

#### tester, builder, reviewer, planner · steps 26–28 and review · 2026-12-24
- CI run 1 (da249f0 plus plan log): `db`, `quality`, `perf` green; e2e red on known test faults and three page faults.
- Tests changed, all 04a's own and unmerged, none weakened. `da249f0`: kits-kit (thumbnail locator, status filter by full name in both directions, audit entity = table name), kits-poojas (audit entity). `efd2c5c`: api/kits (sorted keys, `stockStatus`), kits-chooser (locator), kits-visibility (₹55, not above MRP), kits-conflict (₹45, not above MRP total), admin-kits-focus (72% is over the limit), kits-price-check (alert count scoped to main), kits-tier-editor (waits for the URL), kits-motion and admin-kits-motion (SVG locator, "Checking…" place), admin-kits-layout (line text), plus the review tests. Then kits-kit and admin-kits-focus follow the new tier-changed text and the rounded-up percentage.
- `tests/fixtures/fake-admin-db.ts` also gained the kit tables (additive; missing from "Files that change").
- Page faults fixed: h3 names on admin list cards, price-check list layout, busy state on /poojas.
- Review: 4 Important, 9 Nits. Fixed: I1 (a refused tier now reloads the page and says what happened), I2 (a retry after a lost response is a replay), I3 and I4 (this log), N1, N2, N3, N8. Accepted: N4 (TypeScript multiplies or subtracts server amounts for display lines only), N5 (without JavaScript a new tier cannot be priced; staff use JavaScript), N6 (an edit made in the milliseconds between the kit check and its activation is not detected; the database still enforces every rule), N7.
- Results here: unit 5,605 pass; full e2e 2,678 pass with only the two follow-up spec edits red, then 52 of 52 in those files; perf worst read 106 ms (budget 300), worst page 167 ms (budget 500); ten accessibility negative controls red.
- Flakes: `catalogue-images.spec.ts:197` on mobile. The saved sign-in state keeps the "You're signed in." message for 60 s and it covers the bottom of a 360 px screen; four shards run this test inside that minute. Fix: clear the `sannidhi_flash` cookie in `e2e/global-setup.ts` (approved 01 test code, needs Raja's OK). `inventory-low-stock:302` slowed only on a local database not reset between runs.
- Backlog, not 04a [Likely]: with more than 1,000 categories the admin category pages miss the newest ones (`loadCategoryTree` reads one page of 1,000).
- Dev today: 03a and 03b migrations were applied on 2026-12-23 15:01 UTC (run 51363187672), so 04a needs only version `20261225000100`.
- Next: verifier on a full green CI run; Raja for the merge.

#### reviewer, verifier, builder, tester · second review · 2026-12-24
- CI run 51480101928 on 96cb251: every job green, 2,699 e2e pass, one flaky (`catalogue-images:197`, cause above).
- Verifier: PASS. SQL equals §4.2/§4.4, types match, rollback round trip clean, exactly the 8 authorised approved tests changed. AC-38 is manual. The "within 60 s" of AC-14 and AC-25 is proven by the cache header only.
- Re-review: 2 Important, 6 Nits, all fixed. The replay after a lost response now needs every ticked tier to be active too; one percentage per panel; the announcement uses the tier's own status; hidden h2 on the price check; deploy guide states what dev holds; A11Y-8 limit recorded above; 27b unticked until its proof exists.
- Accepted, with reasons: N7 (after a partial refusal the dialog does not list the tiers already activated; the refreshed page shows them as active). N9: A2 is named in the PR; commit trailers name the model that did the work (Opus 5.6), the decision log still says 5.5.
- New `tests/db/kit-tier-token.test.ts` closes the AC-5 gap (activation moves the token; a save with the old one is refused).
- Results: unit 5,617 pass, typecheck, lint, build clean; the four affected e2e files 114 pass.
- Next: green CI; Raja for the test-setup line and the merge.

#### orchestrator · merge gate · 2026-12-24
- CI run on d024a43: every job green, 2,703 e2e pass, one flaky (`catalogue-images:197`).
- Raja (03:38 UTC) chose "Merge and update dev": the one-line fix in `e2e/global-setup.ts` (approved 01 test code), merge once CI is green, then the kits migration on dev.
- Next: green CI, merge, `apply-dev-migrations` with `20261225000100` and `04a-poojas-kits`; then Raja runs the kit seed.

#### orchestrator · shipped · 2026-12-24
- PR 21: CI green on c64fdba with 0 flaky (2,704 e2e). Squash-merged as 8dc8b47; CI on main green.
- Dev: apply run 51505133195 green (only `20261225000100` applied; pre-checks and post-checks clean, existing row counts unchanged, types match).
- Left for Raja: the kit seed on dev (deploy-dev.md step 3), then one dev regression run and the AC-38 checklist.

#### orchestrator · dev evidence and AC-38 · 2026-12-24
- Kit seed run once on dev with Raja's OK (3 pooja types, 4 poojas, 3 kits, 6 tiers, 35 lines; product, price and stock rows unchanged).
- Dev regression run 51506405067 on 096aa43: every job green, 2,028 hosted e2e pass, no migration drift, ledger drift 0.
- AC-38: Raja tested on a phone and accepted ("i tested in phone. it is fine", 05:04 UTC). No time or tap count was given, so the 10-minute and 3-tap targets are accepted, not measured.
- Watch: hosted e2e took 23 of 30 minutes; the health check p95 was 749 ms (limit 800).
- State: done.
