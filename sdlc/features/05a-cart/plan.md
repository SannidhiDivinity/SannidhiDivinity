# Plan: Cart (05a)
Active feature: **05a-cart**. Branch `claude/project-thread-imnpwu` is fixed by the session, so every role prompt names this folder.
Spec: ./spec.md · Intent: ./intent.md · Status: **draft, waiting for Raja** · Date: 2026-12-24
Approvals so far: intent (Raja, 2026-12-24); spec (Raja, 2026-12-24, S1–S13 as recommended, including the test changes of Part C §6 and the architecture rows of Part A §8). **Raja asked for the build to wait until they start it on 2026-12-25: no code, test or workflow change before that and before this plan is approved.**
Locks: 05a holds the schema and architecture locks (roadmap change in PR 23).
Precedence: AC text, then Part B copy. SQL: Part A §4.2 word for word. Error codes: Part A §3.
Local proof: lint, typecheck, unit, build, and all migrations + seed on a throwaway PostgreSQL 16. pgTAP, races, e2e and speed are proven only by CI on the pull request. A step whose proof names CI is not done until that run is green.
Out of scope: Part A §10, and any hosted change by Claude.

## Plan-level decisions
- **P1 Two pull requests.** The nightly test change (step 1) ships alone from its own small PR and merges first. The cart is one PR, opened as a draft at step 4.
- **P2 One migration, two steps.** `20261226000100_cart.sql`: step 5 = settings, areas, tables, helpers, RLS and their grants; step 6 = public functions and the rest of the grants. At step 6 the file equals Part A §4.2. No change without `Blocked - needs architect`.
- **P3 Approved-test edits land with the code that needs them**, so every step ends green. Each is logged with the S11 approval first.
- **P4 Database types** come from the CI generator (04a P3): the first push of a database step may fail only on the types check; the second must be fully green.
- **P5 Existing components stay as they are.** Cart controls are new components, passed in only when the cart is on, so today's tests keep passing.
- **P6 Limits live in one place each:** SQL enforces them; `src/lib/validation/cart.ts` mirrors them for messages; a unit test compares the two.

## Files that change
(T) = tester only. (mod) = existing file.
- **CI (builder):** `.github/workflows/regression.yml` (mod), `playwright.config.ts` (mod), `src/app/api/v1/health/route.ts` (mod) in step 1; `.github/workflows/ci.yml` (mod) in step 4.
- **Database (builder):** `supabase/migrations/20261226000100_cart.sql`, `supabase/rollbacks/20261226000100_cart.down.sql`, `src/types/database.ts` (mod, generated), `sdlc/features/05a-cart/dev-checks/{pre,post}.sql`.
- **Lib and server (builder):** `src/lib/validation/{cart,admin-delivery}.ts`, `src/lib/validation/admin-kits.ts` (mod: export `WholeRupees`), `src/lib/auth/permissions.ts` (mod), `src/lib/i18n/messages/en.ts` (mod), `src/server/http/errors.ts` (mod), `src/server/cart/cookie.ts`, `src/server/services/{cart,admin-delivery}.ts`, `src/server/services/admin-write.ts` (mod).
- **Routes (builder):** `src/app/(store)/cart/{page.tsx,error.tsx,loading.tsx,actions.ts}`, `src/app/admin/delivery/{page.tsx,actions.ts}`; mod: product and kit pages, `src/app/(auth)/sign-in/actions.ts`, `src/app/auth/confirm/route.ts`.
- **Components (builder):** `src/components/cart/*`, `src/components/admin/delivery/*`; mod: `src/components/layout/{site-header,header,announcement-bar}.tsx`, `src/components/kits/{kit-details,kit-contents}.tsx` (new optional props only).
- **Docs:** `sdlc/product/architecture.md` (mod: Part A §8 rows, architect), `sdlc/features/05a-cart/deploy-dev.md` (planner).
- **Tests (T):** new files as named in Part C §1, §2 and §5; approved edits as Part C §6.1.

## Migrations
One migration and one rollback (P2). It only adds; no existing database object changes. Dev is updated after the merge, by the manual workflow, with Raja's OK.

## Steps
Each step: the tester writes the listed tests and shows they fail for the right reason; the builder implements; the verifier checks. At most 3 fix attempts, then `Blocked - needs <role>`. **Push** = run CI at the end of the step.

- [ ] 0. **Gate.** Raja starts the build and approves this plan. PR 23 merged by Raja, or with Raja's OK. Branch brought up to date with main. — proof: session log.
- [ ] 1. **Nightly speed fix, separate PR** (Part C §7): 4 workers in the hosted browser job, `hosted-checks` runs first, health timing split into connect, TLS and server time, `Server-Timing` on the health route. The 800 ms limit stays. — tests first: `tests/unit/ci/hosted-e2e.test.ts` — proof: PR CI green; one dev regression run, whose time and health figures are reported to Raja. If 4 workers cause sign-in limits or flaky tests, go back to 2 and report.
- [ ] 2. **Architecture rows** (architect): the six rows of Part A §8. — proof: docs-only diff.
- [ ] 3. **Test groundwork** (tester): `tests/fixtures/cart.ts`, `e2e/helpers/cart.ts` (`requireCart`), global setup and teardown record the switch state (Part C §3), `smoke-tags-cart.test.ts`. — proof: unit; existing e2e list unchanged. Setup reads "off" while the column does not exist.
- [ ] 4. **CI job `e2e-cart`** and speed-check paths in `ci.yml`. — tests first: `tests/unit/ci/cart-ci.test.ts`; approved edit §6.1 no. 10 — proof: unit. **Push**, draft PR. The job passes with no cart tests yet.
- [ ] 5. **Database A: settings, delivery areas, cart tables, helpers.** — tests first: pgTAP 46, 47; approved edits no. 1 (table rows), 3, 4, 5; `migration-05a-scope.test.ts` — proof: local PostgreSQL; **Push**: CI `db`.
- [ ] 6. **Database B: cart functions, merge, clean-up, rollback, types.** — tests first: pgTAP 48–52; approved edits no. 1 (function rows), 2; `database-types-05a.test.ts` — proof: local PostgreSQL with the rollback round trip and Part A §4.6 checks repeated on the final SQL; **Push**: CI `db`.
- [ ] 7. **Races.** — tests first: `tests/db/cart-race.test.ts` and the five negative controls (Part C §4) — proof: CI `db`. A control that stays green → `Blocked - needs architect`.
- [ ] 8. **Early speed check** of the cart functions. — tests first: `tests/perf/cart-speed.test.ts` database cases — proof: CI `perf` within AC-23. Limits are never raised.
- [ ] 9. **Validation, errors and copy** (`cart.*`, `adminDelivery.*`). — tests first: `parse-pincode-paste`, `errors-cart`, `messages-cart` and validation tests — proof: unit, typecheck.
- [ ] 10. **Services and guest cookie.** — tests first: `cart-service`, `cart-cookie`, `admin-delivery-service`, `cart-no-service-role` — proof: unit.
- [ ] 11. **Admin page "Cart & delivery"**: section, access, switch, charges, pincodes (Part B §10). — tests first: approved edits no. 6–9; `delivery-pages-require-role`; `e2e/admin/delivery-*.spec.ts` — proof: unit, build; **Push**: CI e2e.
- [ ] 12. **Header cart link and announcement bar** (AC-21, Part B §4, §9). — tests first: `site-header-cart.test.tsx`, `e2e/cart/header.spec.ts`, `e2e/catalogue/cart-off.spec.ts` — proof: unit, build. With the cart off, today's pages must not change.
- [ ] 13. **Add to cart on the product page** (Part B §2), including without JavaScript. — tests first: `cart-actions` (add), `cart-entry-points`, `e2e/cart/add-keyboard.spec.ts` — proof: unit, build.
- [ ] 14. **Add to cart on the kit page** with extras (Part B §3). — tests first: component tests, `e2e/cart/kit-add.spec.ts` — proof: unit, build; **Push**: CI e2e.
- [ ] 15. **Cart page A:** lines, totals, empty, closed and error states, change quantity, remove and undo (Part B §5–§7, §9). — tests first: `order-summary.test.tsx`, line component tests, `e2e/cart/{change-remove,no-dead-controls,leak}.spec.ts` — proof: unit, build.
- [ ] 16. **Cart page B:** price changed, unavailable, short and competing lines, notices, pincode check (Part B §6, §7). — tests first: `e2e/cart/{states,notices,competing}.spec.ts` and pincode cases — proof: unit, build; **Push**: CI e2e. **Checkpoint:** if steps 1–16 have used the two weeks, tell Raja what is left.
- [ ] 17. **Merge at sign-in** (AC-16, Part B §8). — tests first: `sign-in-merge.test.ts`, `e2e/cart/merge.spec.ts`; existing sign-in tests unchanged — proof: unit, build. A merge failure must never block sign-in.
- [ ] 18. **Switch off while people shop, no JavaScript, accessibility sweep.** — tests first: `e2e/cart/{switch,no-js,axe,layout,labels,landmarks}.spec.ts`, admin equivalents, `e2e/smoke/cart-gate.spec.ts` — proof: all six commands; **Push**: full CI.
- [ ] 19. **Page speed with the cart on** (AC-23). — proof: CI `perf`.
- [ ] 20. **Dev guide** `deploy-dev.md` and `dev-checks`: apply the migration the same day as the merge, run one regression with the cart off, then Raja sets the fee and turns the cart on for a manual check. The nine test files of Part C §6.2 change before the cart stays on in dev. — proof: reviewer reads it.
- [ ] 21. **Review and merge gate.** Reviewer's three passes, fixes, AC → test → result table in the PR, full CI green twice. Raja merges.

## Risks
| Risk (riskiest first) | Mitigation |
|---|---|
| Guest cart access (step 6): anyone can call these functions with the public key | Word-for-word SQL, access tested cell by cell (pgTAP 52), leak test, security pass in review |
| Two merges or adds at once lose or double items | Step 7 with controls that must fail; the concurrency runs in the spec predate its last SQL changes, so they are repeated here |
| Turning the cart on disturbs existing "no cart" tests | One separate CI job with the cart on; the switch never flips while other tests run |
| Dev browser tests stop between the merge and the dev migration | Apply the same day with Raja's OK (step 20) |
| Four workers trigger sign-in rate limits on dev | Step 1 ships alone and is measured first; fall back to 2 workers |
| Size | About two weeks in human-team terms [Likely]; checkpoint at step 16 |

**Rollback.** Turning the switch off hides the cart at once and keeps carts. Code: revert the PR; the header treats a missing cart as "off". Database (dev, Raja's OK): after the code, never before; the rollback refuses while carts or delivery areas exist.

## Proof of done
Every AC and A11Y criterion maps to its test in Part C §2; the PR carries the filled-in results.
| Criteria | Steps |
|---|---|
| AC-1, 2, 3 | 5, 6, 9–12, 18 |
| AC-4 to 7 | 6, 7, 13, 14 |
| AC-8 to 13 | 6, 15, 16 |
| AC-14 to 17 | 6, 10, 17 |
| AC-18 to 20 | 6 |
| AC-21 | 12 |
| AC-22 / AC-23 | 7 / 8, 19 |
| AC-24, 25 | 3, 5, 6, 20 |
| A11Y-1 to 18 | 11–18 |

## Deviations from plan
None yet.

## Session log
#### orchestrator · intent, spec, plan · 2026-12-24
- Read: product files, 04a spec and plan, shipped stock and kit SQL, CI workflows.
- Produced: intent.md and spec.md (approved), this plan (draft; written by the orchestrator in the planner role, not yet reviewed by the architect).
- State: waiting for Raja to start the build on 2026-12-25 and approve this plan.
- Open: commit 2038925 on `claude/project-thread-qutis6` (04a closing log and a roadmap status line) goes into the next documents PR after PR 23. Chennai pincode list, Razorpay test account and GST answer are still needed later.
- Next: architect reviews this plan; then Raja's gate (step 0).
