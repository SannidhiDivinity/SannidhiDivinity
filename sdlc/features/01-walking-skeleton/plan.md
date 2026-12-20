# Plan: Walking skeleton
Spec: ./spec.md · Status: approved (Raja, 2026-12-20)

Resolutions applied from the spec (they override Parts A–C): C1 `/auth/confirm` · C2 pages for both `/admin/kits` (SA) and `/admin/priests` (SA, PC); `/admin/bookings` = SA, PC, PR · C3 revoke reason ≥ 5 chars stored in `audit_log.reason` · C4 duplicate grant = 200 + info note · C5 one message "That code is wrong or has expired" · C6 axe: serious/critical fail CI · C7 signed-in `/sign-in` → `/` (AC-38) · C8 regression also runs unit + pgTAP · C9 drift compare only · Zero-growth hosted test data (§ in spec) overrides spec §7 step 8 and Part C §4 "audit rows accumulate".
Copy: where an AC gives text, `en.ts` uses the AC text; otherwise designer copy. Tests assert strings imported from `en.ts`.
Sandbox: no Docker daemon. lint / typecheck / unit / build are proven locally; pgTAP and e2e are proven in the CI `db` / `e2e` jobs (that is why `ci.yml` is step 5, not step 10).
Test tags (tester, zero-growth): `@writes` = any test that grants/revokes, writes audit rows, uses a grant-target user or creates an auth user/profile (ephemeral stacks only) · `@local-mail` = submits the email form (Mailpit) · `@local-only` = needs control of every store_admin · `@smoke` = anon GETs only. Hosted dev/staging runs `--grep-invert "@writes|@local-mail|@local-only"`; prod runs `--grep @smoke`. A test may carry several tags. Every test title starts with its AC/A11Y id.

## Files that change
(T) = tester-owned test path; builder never edits. All files are new.
- **Toolchain:** `package.json`, `package-lock.json`, `.nvmrc`, `.gitignore`, `.env.example`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.ts`, `vitest.setup.ts`, `playwright.config.ts` — scaffold, scripts (spec §6.3), reporters (§6.3, Part C §5).
- **Brand / UI:** `src/styles/tokens.css` (the only file holding colour/font/spacing tokens, Tailwind v4 `@theme`), `src/app/globals.css` (imports tokens), `public/brand/logo.svg` (placeholder wordmark until Raja's mockup), `src/lib/i18n/messages/en.ts`, `src/components/ui/{button,input,select,textarea,card,badge,empty-state,toast,confirm-dialog,skip-link}.tsx`, `src/components/layout/{header,footer,main-nav-drawer,account-menu}.tsx`, `src/components/admin/{admin-nav,admin-drawer,access-denied,coming-soon}.tsx`, `src/components/auth/{email-step,code-step}.tsx`.
- **App routes:** `src/app/layout.tsx`, `src/app/not-found.tsx`, `src/app/error.tsx`, `src/app/forbidden.tsx`, `src/app/(store)/page.tsx`, `src/app/(auth)/sign-in/{page.tsx,actions.ts}`, `src/app/(auth)/actions.ts`, `src/app/auth/confirm/route.ts`, `src/app/admin/{layout.tsx,page.tsx,not-found.tsx}`, `src/app/admin/staff/{page.tsx,actions.ts}`, `src/app/admin/{catalogue,inventory,kits,orders,priests,bookings}/page.tsx`, `src/app/api/v1/health/route.ts`, `src/app/api/v1/admin/staff-roles/route.ts`, `src/app/api/v1/admin/staff-roles/[id]/route.ts`.
- **Server / lib:** `src/proxy.ts`, `src/server/supabase/{server,proxy,admin}.ts`, `src/lib/supabase/browser.ts`, `src/server/auth/session.ts`, `src/server/http/{errors,respond,origin}.ts`, `src/server/services/staff-roles.ts`, `src/server/security/headers.ts`, `src/lib/auth/{permissions,safe-next}.ts`, `src/lib/validation/{auth,staff-roles}.ts`, `src/lib/flash.ts`, `src/types/database.ts` (generated).
- **Database:** `supabase/config.toml`, `supabase/templates/magic-link.html`, `supabase/seed.sql` (empty), `supabase/migrations/20261220000100_identity.sql`, `supabase/rollbacks/20261220000100_identity.down.sql`.
- **Scripts:** `scripts/{grant-store-admin.ts,regression-summary.ts,check-client-bundle.mjs,check-db-types.sh}`.
- **CI:** `.github/workflows/{ci.yml,regression.yml}`.
- **Governance:** `.claude/agents/{planner,architect,designer,tester,builder,verifier,reviewer}.md`, `.claude/settings.json`, `.claude/hooks/production-gate.sh`, `REVIEW.md`, `sdlc/releases/README.md`, `sdlc/features/01-walking-skeleton/deploy-dev.md`.
- **Tests (T):** `tests/unit/**`, `tests/fixtures/**` (users.ts, admin-client.ts, mailpit.ts, growth-guard.ts, purge-dev.ts, bundle/{clean,leaky}/), `tests/hooks/production-gate.test.ts`, `supabase/tests/00_helpers … 07_anon_privileges.test.sql`, `e2e/**` (global-setup.ts, global-teardown.ts, helpers/role-matrix.ts, specs per Part C §1).

## Migrations
`supabase/migrations/20261220000100_identity.sql` (the only one; rollback `supabase/rollbacks/20261220000100_identity.down.sql`, never auto-applied). Spec §4 SQL plus the **C3 delta** in spec §4 (architect-approved 2026-12-20; that SQL is exact and wins over the summary below):
1. `audit_log.reason text check (reason is null or char_length(reason) between 5 and 500)` (C3).
2. `create index audit_log_entity_idx on public.audit_log (entity_type, entity_id)` (zero-growth rule 5; keeps `created_at desc` and `subject_user_id` indexes).
3. `public.revoke_staff_role(p_id uuid, p_reason text) returns uuid` — `language plpgsql security invoker set search_path = ''`: trims reason, raises `P0001 'REASON_REQUIRED'` unless 5–500 chars, `set_config('sannidhi.audit_reason', v_reason, true)`, `delete … returning id`, clears the setting (RLS applies as caller; null → not found). `audit_staff_role_change()` writes `reason` on DELETE only and raises `REASON_REQUIRED` when an app caller (`auth.uid()` not null) deletes without one, so a direct PostgREST delete can't skip C3. Grant execute to authenticated only; rollback drops it. Reason: PostgREST runs each call in its own transaction, so the reason and the delete must share one function call.

## Steps
Each step: tester writes the listed tests first (red), builder implements until green. Out of scope everywhere: spec Part A §10.

- [x] 1. **Scaffold toolchain.** `package.json` with exact versions from spec §6.1 (resolve `@axe-core/playwright` and `tsx` with `npm view <pkg> version` and pin exact), `engines.node >=22`, scripts from §6.3 plus `test:watch`. `tsconfig` strict, `@/*` → `src/*`. Vitest: `node` env for `*.test.ts`, `jsdom` for `*.test.tsx`, include `tests/**/*.test.ts(x)`, junit to `test-results/unit/junit.xml` when `CI`. Playwright per §6.3 (projects `mobile-360`, `desktop`; webServer only without `BASE_URL`; bypass header). `.gitignore`: `.env*` except `.env.example`, `test-results/`, `playwright-report/`, `.next/`. Minimal stub `src/app/layout.tsx` + `src/app/(store)/page.tsx` so the build passes. Out of scope: any UI. — tests first: `tests/unit/fixtures/hygiene.test.ts` — proof: `npm ci && npm run lint && npm run typecheck && npm run test && npm run build`
- [x] 2. **Brand tokens, fonts, root layout, messages.** `src/styles/tokens.css`: every colour in ui-reference.md as `--color-<token>` (header comment: "placeholder values; replace from Raja's mockup — this is the only file to edit"), radius, spacing, font vars. `layout.tsx`: `next/font/google` Noto Serif (600, 700) + Noto Sans (400, 500, 600), latin, `display: swap`; `<html lang="en">`; SkipLink first; `metadata.title.template = '%s · Sannidhi'`; reads nonce from `headers()`. `en.ts`: `export const messages = {…} as const` keyed by screen. Logo placeholder `public/brand/logo.svg` (text wordmark). — tests first: `tests/unit/styles/tokens.test.ts`, `tests/unit/i18n/messages.test.ts` — proof: `npm run test && npm run build`
- [x] 3. **Shared UI components** (ui-reference.md behaviour): Button (variants, `loading` keeps width + `aria-busy`), Input/Select/Textarea (label, helper, error via `aria-describedby`, `aria-invalid`), Card, Badge, EmptyState, Toast (`role="status"`, ≥ 5 s, pause on hover/focus, errors persist; `ToastProvider` + `useToast()`), ConfirmDialog (native `<dialog>`, `showModal`, Escape cancels, focus return), SkipLink. Reduced motion via `motion-reduce:` utilities. — tests first: `tests/unit/components/{button,input,toast,confirm-dialog}.test.tsx` — proof: `npm run test && npm run typecheck`
- [x] 4. **Storefront home, 404, error page.** Header (wordmark link "Sannidhi home", "Sign in" link, "Menu" drawer with Coming-soon badges, `nav aria-label="Main"`), Footer, hero, catalogue placeholder (Part B §3); `not-found.tsx` (404), `error.tsx` (client boundary, "Try again", request id from `digest`). Signed-in state wired in step 11. — tests first: `e2e/smoke/smoke.spec.ts` (items 1, 5, 6), `e2e/a11y/{landmarks,layout}.spec.ts` anon cases — proof: `npm run build` locally; e2e in CI after step 5
- [x] 5. **CI `ci.yml` + evidence scripts** exactly per spec §6.5 (jobs `changes`, `quality`, `db`, `e2e`, `ci-result`; docs-only skip; timeouts; `permissions: contents: read`). `db` job also converts TAP → `test-results/db/junit.xml` and runs `scripts/check-db-types.sh` (gen types `--local`, `diff` against `src/types/database.ts`). Playwright `--pass-with-no-tests` until e2e specs exist. `scripts/regression-summary.ts` (§6.7, `--job <name>`, exit 0) and `scripts/check-client-bundle.mjs` (exit 1 on hit). — tests first: `tests/unit/ci/workflows.test.ts` (ci.yml part), `tests/unit/scripts/{regression-summary,check-client-bundle}.test.ts` — proof: `npm run test`; first PR run green with 3 evidence artifacts
- [x] 6. **Supabase local config.** `supabase/config.toml` per §6.4 (email OTP 6 digits/600 s, confirmations off, `max_frequency = "1s"`, `[auth.rate_limit]` local-only `email_sent = 1000`, `sign_in_sign_ups = 1000`, `token_verifications = 1000` (CLI defaults of 2 emails/h and 30 per 5 min per IP would fail the e2e suite), sms off, password off, both templates → `templates/magic-link.html` showing `{{ .Token }}` and `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`), empty `seed.sql`. — tests first: `tests/unit/supabase/config.test.ts` (TOML parsed: settings above) — proof: `npm run test`
- [x] 7. **Identity migration** (Migrations above) + rollback + hand-written `src/types/database.ts` matching it (CI step 5 diff makes it exact). No `FORCE RLS`. — tests first: `supabase/tests/00_helpers.test.sql` (`tests.as(principal)`), `01_schema.test.sql` (AC-27; `audit_log` indexes on `created_at` and `(entity_type, entity_id)`), `02_profiles.test.sql` (AC-7–9), `03_staff_roles_rls.test.sql` (AC-22; direct SA `delete` without reason → `REASON_REQUIRED`), `04_audit_log.test.sql` (AC-16, AC-20, AC-23, AC-24, AC-28; `revoke_staff_role` with reason < 5 / > 500 → `REASON_REQUIRED`, valid reason stored trimmed in `audit_log.reason`, grant rows have null reason), `05_functions.test.sql` (AC-26; `revoke_staff_role` executable by authenticated only, invoker, `search_path=''`), `06_last_admin.test.sql` (AC-21 single session, via `revoke_staff_role`), `07_anon_privileges.test.sql` (AC-25) — proof: CI `db` job (`npm run test:db`)
- [x] 8. **Supabase clients, proxy, security headers.** `server.ts` (`createServerClient`, cookies getAll/setAll), `browser.ts`, `admin.ts` (`import 'server-only'`, not imported by app), `proxy.ts` `updateSession(req)` (refresh cookies, `auth.getClaims()`, anon `/admin/**` → 307 `/sign-in?next=<path>`), `src/proxy.ts` matcher per §5.5. `security/headers.ts`: `buildCsp(nonce, supabaseUrl, isDev)` + static headers (NFR-S4), set on every response. `safe-next.ts`: `safeNext(v?: string | null): string`. If Next 16.5.3 rejects `proxy.ts`, use `middleware.ts` and log a deviation. — tests first: `tests/unit/lib/safe-next.test.ts`, `tests/unit/security/headers.test.ts` — proof: `npm run test && npm run build`
- [x] 9. **Auth & HTTP layer.** `session.ts` signatures exactly as spec §5.4 (`getCurrentUser`, `getMyRoles`, `requireUser`, `requireStaff`, `requireRole`; pages redirect / render 403, API throws `AppError`). `permissions.ts`: `AdminSection = 'dashboard'|'staff'|'catalogue'|'inventory'|'kits'|'orders'|'priests'|'bookings'|'api.staffRoles'`, `SECTION_ROLES`, `canAccess`, `visibleSections` per AC-12 + C2. `errors.ts`: `AppError(code, status, message, details?)`, `fromPostgrest(err)` (P0001 LAST_STORE_ADMIN → 409, P0001 REASON_REQUIRED → 400 VALIDATION_FAILED with `details.fieldErrors.reason`, 42501 → 403, else INTERNAL + request id, no PII). `respond.ts`: `ok`, `created`, `noContent`, `withErrors(handler)`. `origin.ts`: `assertSameOrigin(req)` → 403 FORBIDDEN_ORIGIN. Validation per §5.2 plus `RevokeStaffRoleInput = z.object({ reason: z.string().trim().min(5).max(500) }).strict()` and `Idempotency-Key ≤ 255`. — tests first: `tests/unit/lib/permissions.test.ts`, `tests/unit/server/{session,errors,origin}.test.ts`, `tests/unit/validation/{auth,staff-roles}.test.ts` — proof: `npm run test && npm run typecheck`
- [ ] 10. **e2e harness (tester-only step).** `tests/fixtures/{users,admin-client,mailpit}.ts`, `e2e/global-setup.ts` (idempotent: insert missing fixture users/roles only; storageState per role; grant-target-<worker> users only when `E2E_TARGET=local`), `e2e/global-teardown.ts` (revoke fixture sessions; growth guard when hosted), `e2e/helpers/role-matrix.ts` (literal AC-12 + C2: 8 pages × 7 principals + 3 API ops × 7 = 77 cases). Builder adds only `globalSetup/globalTeardown` paths and `grepInvert` env handling in `playwright.config.ts`. — proof: CI `e2e` job runs harness green
- [ ] 11. **Sign-in, confirm, sign-out, account menu.** Sign-in page: two steps in one client component (EmailStep, CodeStep); `requestOtp`/`verifyOtp` actions per §5.3 (`shouldCreateUser: true`; identical response for known/unknown email; rate-limit → RATE_LIMITED; one wrong/expired message); `sannidhi_next` cookie (httpOnly, Lax, 10 min); resend countdown from `OTP_RESEND_SECONDS` (default 60 = Supabase hosted per-user email OTP interval; `.env.example`; CI sets 2, ≥ local `max_frequency` 1 s), read server-side and passed to CodeStep as a prop (no `NEXT_PUBLIC_`); signed-in visit → 307 `/` (AC-38). `auth/confirm/route.ts`: `verifyOtp({ token_hash, type })` → 303 `next` or `/sign-in?error=link_invalid`. `flash.ts`: one-shot `sannidhi_flash` cookie read by layout → Toast ("You're signed in." / "You've signed out."). AccountMenu (Part B §5; "Admin" link only if `is_staff`), `signOut()` action. — tests first: `tests/unit/auth/sign-in-actions.test.ts`, `tests/unit/auth/confirm-route.test.ts`, `e2e/auth/sign-in-otp.spec.ts @local-mail` (new-user case also `@writes`), `e2e/auth/{magic-link,open-redirect,sign-out,signed-in-redirect}.spec.ts` (fixture users via `E2E_OTP_SOURCE`; hosted-safe), `e2e/a11y/keyboard.spec.ts` sign-in parts (A11Y-2 `@local-mail`; A11Y-3, A11Y-17), `e2e/a11y/errors.spec.ts` sign-in parts (resend success `@local-mail`), `e2e/a11y/focus.spec.ts` AccountMenu + Main drawer parts (A11Y-7) — proof: `npm run test` locally; CI `e2e`
- [ ] 12. **Admin shell.** `admin/layout.tsx` calls `requireStaff()` (no role → AccessDenied 403 with storefront header); each page calls `requireRole(section)` first; AdminNav from `visibleSections(roles)` with `aria-current`; drawer < 1024 px, sidebar ≥ 1024; dashboard (welcome, role badges, EmptyState); six ComingSoon pages; AccessDenied (Part B §8) returned with status 403 via `forbidden()` from `next/navigation` (`experimental.authInterrupts: true` in `next.config.ts`; `src/app/forbidden.tsx` renders AccessDenied with the storefront header). If 16.5.3 lacks `forbidden()`, stop and log `Blocked - needs architect` (no builder-invented fallback; a proxy role check would add a round trip, NFR-P2); `admin/not-found.tsx`. — tests first: `tests/unit/admin/pages-require-role.test.ts`, `e2e/admin/role-matrix.spec.ts`, `e2e/a11y/focus.spec.ts` drawer parts — proof: `npm run test`; CI `e2e`
- [ ] 13. **Staff-roles service + API.** `staff-roles.ts` signatures per §5.4 with `revokeStaffRole(db, id, reason)` → `db.rpc('revoke_staff_role', { p_id, p_reason })`; `listRecentRoleAudit` returns `reason`. Routes: thin, `withErrors` → `requireRole('api.staffRoles')` → `assertSameOrigin` (POST/DELETE) → Zod → service. DELETE takes JSON body `{ reason }`. Status codes per §5.2. — tests first: `tests/unit/server/staff-roles-service.test.ts`, `tests/unit/api/staff-roles-route.test.ts`, `e2e/api/staff-roles.spec.ts @writes`, `e2e/api/last-admin-concurrency.spec.ts @writes @local-only`, `e2e/admin/role-revoked-live.spec.ts @writes` — proof: `npm run test`; CI `e2e`
- [ ] 14. **Staff & roles page.** Server page lists staff (cards < 640 px, table ≥ 1024) + last 20 audit entries; grant form; `grantStaffRoleAction` (created=false → info note, C4); revoke ConfirmDialog with required reason (≥ 5), self-revoke line, last-admin text; actions call the service then `revalidatePath('/admin/staff')`; focus management per Part B §7. — tests first: `e2e/admin/staff-roles.spec.ts @writes`, `e2e/a11y/keyboard.spec.ts` A11Y-4 `@writes`, `e2e/a11y/focus.spec.ts` A11Y-6 (open/cancel/Escape hosted-safe; confirmed revoke `@writes`), `e2e/a11y/errors.spec.ts` staff parts (reason missing hosted-safe; grant/revoke `role=status` `@writes`) — proof: CI `e2e`
- [ ] 15. **Health route + full a11y sweep.** `GET /api/v1/health` per FR-9 (503 when rpc fails; `Cache-Control: no-store`). Fix any axe serious/critical on all screens. — tests first: `e2e/smoke/smoke.spec.ts` (all items), `e2e/a11y/{axe,labels,motion,landmarks,layout}.spec.ts`, `tests/unit/ci/smoke-tags.test.ts` (`@smoke` uses no role fixture, POST/DELETE or service client; any test using a grant-target user, POST/DELETE on `/api/v1/admin/**`, or service-client writes carries `@writes`; any test filling the email form carries `@local-mail`) — proof: CI `e2e`; `npm run test:smoke` green
- [ ] 16. **First-admin script.** `scripts/grant-store-admin.ts` per AC-28/29 (`--email`, `--yes`, typed `yes` prompt, prints URL never key, exit codes; uses its own service client from env). — tests first: `tests/unit/scripts/grant-store-admin.test.ts` (+ AC-28 rows in `04_audit_log.test.sql`) — proof: `npm run test`
- [ ] 17. **`regression.yml` + zero-growth.** Per spec §6.6 with C8 (add `quality` unit and `db` pgTAP jobs on an ephemeral stack) and C9 (drift compare only). Hosted e2e: `E2E_TARGET=hosted`, `E2E_OTP_SOURCE=admin-api`, `--grep-invert "@writes|@local-mail|@local-only"`; prod: `--grep @smoke` enforced, no service-role secret. Notify job per §6.6. — tests first: `tests/unit/ci/workflows.test.ts` (regression part: grep-invert holds all three tags, prod guard, no service-role secret in prod, concurrency `regression-<target>`, C8 unit + pgTAP jobs, drift compare-only, notify job), `tests/fixtures/growth-guard.ts` + `tests/unit/fixtures/growth-guard.test.ts`, `tests/fixtures/purge-dev.ts` (refuses prod ref; lists before delete), `e2e/global-teardown.ts` (revokes fixture sessions, then guard) — proof: `npm run test`; one `workflow_dispatch target=dev` run after Raja's setup (AC-35)
- [ ] 18. **Governance files.** Seven `.claude/agents/*.md` (frontmatter `name`, `description`, `model: claude-opus-5-5`, `tools`; verifier/reviewer read-only + Bash for verification commands; bodies copy CLAUDE.md boundaries); `.claude/hooks/production-gate.sh` (deny/ask/allow per §6.8; prod ref env `SANNIDHI_PROD_REF`) registered as `PreToolUse` on Bash in `.claude/settings.json`; `REVIEW.md` checklist (§6.8 + "no `@writes` test runs hosted"); `sdlc/releases/README.md` template. — tests first: `tests/hooks/production-gate.test.ts`, `tests/unit/governance/agents.test.ts` — proof: `npm run test`
- [ ] 19. **Dev deploy guide for Raja** `sdlc/features/01-walking-skeleton/deploy-dev.md`: spec §7 steps 1–7 (step 8 replaced by zero-growth: fixture users created once, no nightly audit rows), Vercel production branch `release` (D5), GitHub `dev`/`prod` environments, `ci-result` required check, `npm run grant:admin`. Claude makes no hosted change. — tests first: none (doc) — proof: reviewer reads it; Raja follows it

## Risks
| Risk | Mitigation |
|---|---|
| No Docker locally: DB/e2e failures surface only in CI, slowing fix loops | CI early (step 5); builder pushes small commits; each step's local proof is unit/build |
| Pinned versions (Next 16.5.3, TS 6.0.3, ESLint 10, Tailwind 4) clash on peers or `proxy.ts` / `forbidden()` | Step 1 verifies `npm ci` + build first; fallbacks named in steps 8 and 12; deviations logged |
| `next/font/google` needs network at build (CI fine; sandbox proxy may block) | If build fails offline, switch to `next/font/local` with Noto files in `src/fonts/` (deviation) |
| `revoke_staff_role` + `audit_log.reason` are additions to spec SQL | Architect confirms in plan review before step 7; same single migration file, nothing applied yet |
| Hand-written `database.ts` drifts from schema | `check-db-types.sh` diff in CI `db` job |
| First-time OTP user gets the confirmation template | Both templates → same file; `sign-in-otp.spec.ts` asserts 6-digit code for a new user |
| Hosted run grows data (fixture first-run, sessions) | Insert-only-missing setup; guard snapshots counts after setup and fails on any growth; teardown revokes sessions |
| CI > 10 min | Excluded services, `db start` only for db job, Playwright cache, role-matrix on `desktop` only |
| Nonce CSP makes `/` dynamic | Accepted in 01; revisit in 02 |
| Placeholder colours/logo differ from mockup | All tokens in `src/styles/tokens.css`, logo in `public/brand/`; swap is a one-file change + contrast re-check in `tokens.test.ts` |

## Proof of done
U = `npm run test` · DB = `npm run test:db` · E = `npm run test:e2e` · S = `npm run test:smoke`. "Hosted" = also runs in dev/staging regression (zero-growth tags).
| ID | Test file(s) | Command | Hosted |
|---|---|---|---|
| AC-1 | tests/unit/auth/sign-in-actions.test.ts · e2e/auth/sign-in-otp.spec.ts `@local-mail` | U · E | no |
| AC-2 | e2e/auth/sign-in-otp.spec.ts `@local-mail` (both projects) · e2e/auth/magic-link.spec.ts (360 px) | E | magic-link part |
| AC-3 | e2e/auth/magic-link.spec.ts | E | yes |
| AC-4 | tests/unit/auth/sign-in-actions.test.ts · tests/unit/validation/auth.test.ts · e2e/auth/sign-in-otp.spec.ts (wrong code) `@local-mail` | U · E | no |
| AC-5 | tests/unit/lib/safe-next.test.ts · e2e/auth/open-redirect.spec.ts | U · E | yes |
| AC-6 | e2e/auth/sign-out.spec.ts | E | yes |
| AC-7 | supabase/tests/02_profiles.test.sql · sign-in-otp.spec.ts new-user `@writes @local-mail` | DB · E | no |
| AC-8, AC-9 | supabase/tests/02_profiles.test.sql | DB | no |
| AC-10 | tests/unit/api/staff-roles-route.test.ts · e2e/admin/role-matrix.spec.ts · e2e/smoke/smoke.spec.ts `@smoke` | U · E · S | yes |
| AC-11, AC-12 | tests/unit/lib/permissions.test.ts · e2e/admin/role-matrix.spec.ts (77 cases, read-only) | U · E | yes |
| AC-13 | e2e/admin/role-revoked-live.spec.ts `@writes` | E | no |
| AC-14 | tests/unit/api/staff-roles-route.test.ts · tests/unit/admin/pages-require-role.test.ts · tests/unit/server/session.test.ts | U | — |
| AC-15 | e2e/admin/staff-roles.spec.ts `@writes` | E | no |
| AC-16 | tests/unit/server/staff-roles-service.test.ts · supabase/tests/04_audit_log.test.sql · e2e/api/staff-roles.spec.ts `@writes` | U · DB · E | no |
| AC-17, AC-18 | tests/unit/server/staff-roles-service.test.ts · e2e/api/staff-roles.spec.ts `@writes` · e2e/admin/staff-roles.spec.ts (C4 info note) `@writes` | U · E | no |
| AC-19 | tests/unit/validation/staff-roles.test.ts · tests/unit/api/staff-roles-route.test.ts | U | — |
| AC-20 (+C3) | supabase/tests/04_audit_log.test.sql · tests/unit/server/errors.test.ts (REASON_REQUIRED → 400) · e2e/api/staff-roles.spec.ts `@writes` | U · DB · E | no |
| AC-21 | supabase/tests/06_last_admin.test.sql · e2e/api/last-admin-concurrency.spec.ts `@writes @local-only` | DB · E | no |
| AC-22 | supabase/tests/03_staff_roles_rls.test.sql · e2e/api/staff-roles.spec.ts (403 matrix) `@writes` | DB · E | no |
| AC-23, AC-24 | supabase/tests/04_audit_log.test.sql | DB | no |
| AC-25 | supabase/tests/07_anon_privileges.test.sql | DB | no |
| AC-26 | supabase/tests/05_functions.test.sql | DB | no |
| AC-27 | supabase/tests/01_schema.test.sql | DB | no |
| AC-28 | tests/unit/scripts/grant-store-admin.test.ts · supabase/tests/04_audit_log.test.sql | U · DB | — |
| AC-29 | tests/unit/scripts/grant-store-admin.test.ts | U | — |
| AC-30, AC-31, AC-32 | tests/unit/ci/workflows.test.ts · tests/unit/scripts/regression-summary.test.ts + recorded PR and docs-only PR runs | U + run links | — |
| AC-33 | tests/unit/ci/workflows.test.ts · tests/unit/ci/smoke-tags.test.ts + one `workflow_dispatch target=dev` run (notify: inspection) | U + run link | — |
| AC-34 | e2e/smoke/smoke.spec.ts `@smoke` | S | yes (+prod) |
| AC-35 | e2e/smoke/smoke.spec.ts (`EXPECTED_SHA`) · e2e/auth/magic-link.spec.ts on dev + `regression.yml target=dev` evidence | S + run link | yes |
| AC-36 | tests/unit/scripts/check-client-bundle.test.ts + `check:bundle` in `quality` | U · `npm run check:bundle` | — |
| AC-37 | e2e/a11y/axe.spec.ts · e2e/a11y/keyboard.spec.ts | E | axe anon/read-only parts |
| AC-38 | e2e/auth/signed-in-redirect.spec.ts · tests/unit/auth/sign-in-actions.test.ts (no OTP call) | U · E | yes |
| A11Y-1 | e2e/a11y/axe.spec.ts (dialog-open and field-error states hosted-safe) | E | yes |
| A11Y-2 | e2e/a11y/keyboard.spec.ts `@local-mail` | E | no |
| A11Y-3, A11Y-17 | e2e/a11y/keyboard.spec.ts (code step reached via `@local-mail`) | E | no |
| A11Y-4 | e2e/a11y/keyboard.spec.ts `@writes` | E | no |
| A11Y-5 | e2e/a11y/labels.spec.ts | E | yes |
| A11Y-6 | e2e/a11y/focus.spec.ts (confirmed-revoke case `@writes`) | E | open/cancel only |
| A11Y-7 | e2e/a11y/focus.spec.ts | E | yes |
| A11Y-8 | e2e/a11y/focus.spec.ts (width/style) + manual checklist (3:1 ring contrast) | E + manual | yes |
| A11Y-9 | e2e/a11y/axe.spec.ts (`color-contrast`) · tests/unit/styles/tokens.test.ts | E · U | yes |
| A11Y-10 | e2e/a11y/errors.spec.ts | E | field errors yes |
| A11Y-11 | e2e/a11y/errors.spec.ts (grant/revoke `@writes`, resend `@local-mail`) · tests/unit/components/toast.test.tsx | E · U | sign-in/out only |
| A11Y-12, A11Y-13 | e2e/a11y/layout.spec.ts (200 % via root font-size) | E | yes |
| A11Y-14 | e2e/a11y/motion.spec.ts · tests/unit/components/button.test.tsx ("Loading…") | E · U | yes |
| A11Y-15, A11Y-16 | e2e/a11y/landmarks.spec.ts | E | yes |
| Zero-growth 1–5 | tests/unit/ci/smoke-tags.test.ts (tag rules) · tests/unit/ci/workflows.test.ts (grep-invert) · tests/fixtures/growth-guard.ts + tests/unit/fixtures/growth-guard.test.ts · 01_schema (indexes) · dev run guard green | U · DB + dev run | guard runs hosted |
Done = all six verification commands green in CI on the PR's last commit, evidence artifacts (`evidence-ci-<run>-{quality,db,e2e}`, 90 days) uploaded, PR carries the AC → test → result table, one dev regression run green.

## Deviations from plan
- Step 1 (builder): added pinned devDeps not named in §6.1 but required: `@testing-library/dom` 10.4.2 (peer of RTL 16), `@types/node` 24.19.5, `@types/react` 19.3.4, `@types/react-dom` 19.3.0; `@axe-core/playwright` 4.14.1 and `tsx` 4.23.16 resolved via `npm view`. npm prints ERESOLVE peer *warnings* (eslint-plugin-import/react/jsx-a11y from eslint-config-next 16.5.3 declare eslint ≤ 9); `npm ci`, lint and build are clean.
- Step 1: Vitest 5 has no `environmentMatchGlobs`; `vitest.config.ts` uses two `projects` (`node` → `*.test.ts`, `jsdom` → `*.test.tsx`) with the same setup file.
- Step 1: `playwright.config.ts` reads optional `PW_CHROMIUM_PATH` → `launchOptions.executablePath` (sandbox only; unset in CI). Mobile project = Desktop Chrome at 360×740 with `hasTouch`.
- Step 2: the `x-nonce` read in `layout.tsx` is deferred to step 8 (nothing consumes it until the CSP exists; an unused read fails lint and would make `/` dynamic early). Header comment in tokens.css says values are from mockup-v1 (no longer placeholders).
- Step 2: `public/brand/logo.svg` = lotus mark + "Sannidhi" `<text>` with Noto Serif named (allowed by ui-reference); the header renders `mark.svg` + an HTML wordmark in Noto Serif so the real web font applies. `src/app/icon.svg` = copy of `mark.svg` (favicon/app icon).
- Step 3: added helpers not listed: `src/components/ui/{field,icons}.tsx`, `src/lib/cn.ts`. Button loading keeps the idle label with `opacity-0` (not `visibility:hidden`) so the accessible name stays "<label> Loading…" in every browser (confirm-dialog test expects the confirm label in the busy button's name).
- Step 4: header/drawer split into `src/components/layout/{announcement-bar,brand-mark,main-nav,nav-items,decor}.tsx`. Mockup layout wins over Part B §3: ivory header with logo + tagline (tagline hidden < 640 px), maroon announcement bar, nav Home + six "Coming soon" items (inline ≥ 1024, drawer below), trust strip, maroon-800 footer. Announcement bar shows only "Authentic & traditional products" + Tamil "Coming soon" toggle: the shipping threshold must be admin-configured (no settings table yet) and prohithar booking ships in 06. No search, Wishlist or Cart. Sign-in links use `prefetch={false}` (`/sign-in` lands in step 11; avoids 404 prefetches in smoke).
- Steps 5–9 (builder): added runtime dependency `server-only` 0.0.1 (exact pin; `import 'server-only'` in admin.ts/server.ts/session.ts needs it to resolve under TS 6 and Vitest; Next also aliases it).
- Steps 8–9: env var names — the app reads `NEXT_PUBLIC_SUPABASE_ANON_KEY` first, then `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (.env.example name); `admin.ts` reads `SUPABASE_SERVICE_ROLE_KEY`, then `SUPABASE_SECRET_KEY`. CI uses the spec names (ANON / SERVICE_ROLE). Both pairs are accepted by the tests and `check:bundle`.
- Step 8: added helper `src/lib/supabase/env.ts` (public URL/key for server + proxy clients; `browser.ts` reads `process.env.NEXT_PUBLIC_*` directly so they are inlined). `src/proxy.ts` works on Next 16.5.3 (no `middleware.ts` fallback). The `layout.tsx` x-nonce read (deferred in step 2) is `await headers()` only: Next takes the nonce from the forwarded request CSP header itself; the call makes every page dynamic so the nonce is stamped (accepted risk "Nonce CSP makes `/` dynamic"). `upgrade-insecure-requests` is emitted only for prod + https Supabase (local http stack in CI would break). Proxy matcher also skips image files (svg/png/jpg/…).
- Step 9: `getMyRoles(supabase, userId?)` takes an optional user id so `requireStaff/requireRole` reuse the id from `getClaims()` (one roles query, NFR-P2); a roles query error throws (mapped via `fromPostgrest`), never yields roles. API error copy added to `en.ts` under `api.errors` (new keys only). `assertSameOrigin` with `NEXT_PUBLIC_SITE_URL` unset throws a plain Error (→ 500 INTERNAL, fails closed).
- Step 7: rollback file wraps the spec drop list in `begin … commit` (spec text ran statement by statement; a half-applied rollback was seen in the scratch test when the pgTAP `tests` schema still depended on the enum).
- Step 5: `check-db-types.sh` cannot be proven here (no Docker): `src/types/database.ts` is hand-written in the current CLI output format (PostgrestVersion "13.0.5", `Args: never`); the first CI `db` run may report a cosmetic diff → regenerate with `npm run db:types` on a local stack and commit. ci.yml e2e also excludes `realtime,storage-api` (disabled in config.toml) and passes `--pass-with-no-tests`.

## Session log
#### planner · plan · 2026-12-20
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md, references/ui-reference.md, intent.md, spec.md (Parts A–C, role conflicts, zero-growth rules).
- Produced: plan.md
- State: done
- Assumptions / open issues:
  - [Certain] Conflict resolutions C1–C9 and zero-growth rules applied; hosted runs exclude `@writes` and `@local-mail`; grant-target users exist only on ephemeral stacks.
  - [Likely] C3 needs `audit_log.reason` + `revoke_staff_role()` RPC in the identity migration (spec SQL lacks them); architect to confirm.
  - [Likely] Role matrix grows to 8 pages (kits SA only; priests SA+PC) → 77 e2e cases; C7 needs an AC number (proposed AC-38).
  - [Likely] Resend countdown 60 s via `OTP_RESEND_SECONDS` (spec gap 3); CI uses 2 s.
  - [Uncertain] Next 16.5.3 `proxy.ts` and `forbidden()` availability; fallbacks in steps 8 and 12.
  - [Uncertain] Mockup colours/logo not yet in repo; placeholders from ui-reference.md.
- Next: architect — review plan for architecture/schema compliance
#### architect · plan review · 2026-12-20
- Read: CLAUDE.md, architecture.md, roadmap.md (01 holds both locks), spec.md (role conflicts, zero-growth, Parts A–C), plan.md.
- Produced: spec.md Part A — AC-38 (C7) and §4 "C3 delta" (exact SQL); plan.md inline fixes — Migrations points to the C3 delta, step 6 local `[auth.rate_limit]`, step 9 `REASON_REQUIRED` mapping, step 11 countdown source + AC-38 spec, step 12 `forbidden()` decided (fallback = blocked, not builder call), `src/app/forbidden.tsx` in files, proof table AC-38.
- State: done — plan compliant with architecture.md; no lock crossed (01 holds architecture + schema locks; still one migration).
- Assumptions / open issues:
  - [Certain] C3: approved planner design with two changes — trigger refuses an app-source revoke with no reason (C3 holds at the DB layer, not only in the API), and one error code `REASON_REQUIRED` (covers < 5 and > 500). Index `(entity_type, entity_id)` approved.
  - [Likely] Supabase hosted defaults: one email OTP/magic link per user per 60 s → countdown 60 s confirmed; built-in SMTP sends only ~2 emails/hour per project → a second resend within the hour can still return RATE_LIMITED (accepted by D4; custom SMTP needed before R1 prod).
  - [Likely] Supabase CLI local defaults `[auth.rate_limit] email_sent = 2` (/h) and 30 per 5 min per IP for sign-ins/verifications would break CI e2e; raised locally only (step 6). Hosted settings unchanged.
  - [Uncertain] `forbidden()` still behind `experimental.authInterrupts` in Next 16.5.3; verified in step 1/12.
- Next: tester — annotate tests first (incl. pgTAP: REASON_REQUIRED on direct SA delete and on short reason via rpc, reason stored, index exists; AC-38 spec).
#### tester · plan annotation · 2026-12-20
- Read: CLAUDE.md, architecture.md (test paths, release policy), spec.md (role conflicts, zero-growth, AC-1…AC-38, A11Y-1…17, Part C), plan.md (planner + architect review).
- Produced: plan.md inline — tag rules line under Sandbox; step 7 names each pgTAP file and where the C3/REASON_REQUIRED, reason-stored and index cases live; step 11 tags per spec (`@local-mail`, new-user `@writes`) and adds focus.spec A11Y-7; step 13 last-admin race `@writes @local-only`; step 14 per-case `@writes`; step 15 smoke-tags.test.ts also enforces `@writes`/`@local-mail` tagging; step 17 hosted grep-invert adds `@local-only` (was missing, so the race test would have run on dev) and workflows.test.ts asserts it; Proof of done rewritten with one row per id (all 38 AC + 17 A11Y + zero-growth), file, command and hosted yes/no.
- State: done — every step 1–18 names its tests-first files; step 19 is doc-only (no test, reviewer read). All test files are on test paths (`tests/**`, `e2e/**`, `supabase/tests/**`, `tests/fixtures/**`).
- Assumptions / open issues:
  - [Certain] Hosted runs exclude `@writes|@local-mail|@local-only`; prod runs `@smoke` only.
  - [Likely] Role matrix (77 cases) is read-only and runs hosted on fixture users; hosted global-setup writes roles only on its first-ever run (rule 2).
  - [Likely] Zero-growth rule 3 (sessions cleaned) has no direct assertion (auth.sessions not reachable via PostgREST); proven by teardown code review + dev run.
  - [Uncertain] A11Y-8 ring contrast and AC-33 scheduled-failure notify stay manual/inspection; AC-30–32, AC-35 need recorded run links.
- Next: orchestrator — plan gate with Raja.
#### tester · steps 1-4 · 2026-12-20
- Read: CLAUDE.md, architecture.md (test paths), references/ui-reference.md (mockup tokens/layout win over Part B), spec.md (AC-1…38, Part B §3–§10, Part C §1–§5), plan.md steps 1–4.
- Produced (tests first, all red until the builder implements): `tests/unit/fixtures/hygiene.test.ts` (step 1: NFR-PR2 emails/phones in fixtures, e2e, pgTAP; PLAN-1 exact pins §6.1, engines, `.nvmrc`, scripts §6.3, tsconfig strict + `@/*`; NFR-S3 `.gitignore` via `git check-ignore --no-index`, `.env.example` has no keys) · `tests/unit/styles/tokens.test.ts` (step 2: every mockup hex as `--color-<token>` + aliases maroon/gold-light/saffron/cream-100, plus `success-bg`/`error-bg`; 4.5:1 text and 3:1 UI pairs; `--font-serif`/`--font-sans` start with a next/font var; `--spacing` 4 px, 8/12 px radii; no hex literals in `src/**` outside tokens.css; `text-gold-500|saffron` only on `aria-hidden`; `public/brand/{logo,mark}.svg`) · `tests/unit/i18n/messages.test.ts` (step 2: key → exact string contract for every screen, incl. AC-4/C5, AC-17, staff copy; no `!`, no "Sanidhi", no ≥ 12-char catalogue string inline in `src/**`) · `tests/unit/components/{button,input,toast,confirm-dialog}.test.tsx` (step 3; prop contracts in each file header) · `e2e/smoke/smoke.spec.ts` (step 4: items 1, 5, 6 on `/`, `{ tag: '@smoke' }`) · `e2e/a11y/{landmarks,layout}.spec.ts` (step 4: `/` and 404 anon cases; desktop vs 360 by viewport width).
- State: done — not run (no toolchain yet); all files parse (esbuild syntax check).
- Expected failures now: every unit file fails at import/read (`@/…` modules, `package.json`, `src/styles/tokens.css`, `public/brand/*.svg` missing); e2e needs `playwright.config.ts` + app.
- Builder must provide (not test paths): `vitest.config.ts` with `@` → `src` alias, env `node` for `*.test.ts` / `jsdom` for `*.test.tsx`, include `tests/**/*.test.ts(x)`; `vitest.setup.ts` importing `@testing-library/jest-dom/vitest` + RTL `cleanup` after each; `playwright.config.ts` per §6.3 (projects `mobile-360` 360×740 and `desktop` 1280×800). No `@testing-library/user-event` is used (not in §6.1). A favicon/app icon must exist (smoke item 5 fails on any ≥ 400 response). Default `<Button>` type is `button`; loading keeps the idle label in the DOM.
- Assumptions / open issues:
  - [Likely] Message keys in messages.test.ts are the contract later tests import; builder may add keys, not rename.
  - [Likely] Error page (`error.tsx`) has no e2e in step 4 (no anon way to throw); covered by review until a test hook exists.
  - [Likely] `/sign-in` joins smoke items 5/6 and landmarks/layout in step 11; health/redirect/headers smoke items in step 15.
- Next: builder — implement steps 1-4
#### builder · steps 1-4 · 2026-12-20
- Read: CLAUDE.md, architecture.md, ui-reference.md + mockup-v1.png, spec.md §6.1–6.3 and Part B §3/§9–§10, plan.md (tester handoff), tests in 7ce4db7.
- Produced: toolchain (`package.json` exact pins + lock, `.nvmrc`, `.gitignore`, `.env.example`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.ts`, `vitest.setup.ts`, `playwright.config.ts`); `src/styles/tokens.css`, `src/app/globals.css`; `src/app/{layout,not-found,error}.tsx`, `src/app/(store)/page.tsx`, `src/app/icon.svg`; `src/lib/i18n/messages/en.ts`, `src/lib/cn.ts`; `src/components/ui/{button,input,select,textarea,field,card,badge,empty-state,toast,confirm-dialog,skip-link,icons}.tsx`; `src/components/layout/{header,footer,main-nav,main-nav-drawer,nav-items,announcement-bar,brand-mark,decor}.tsx`; `public/brand/{logo,mark}.svg`. No test paths touched.
- Results (local sandbox):

| Command | Result |
|---|---|
| `npm ci` | ok (peer warnings only, see Deviations) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run typecheck` | 0 errors |
| `npm run test` | 7 files, 205/205 pass (CI=1 writes `test-results/unit/junit.xml`) |
| `npm run build` | exit 0 (`/`, `/_not-found`, `/icon.svg` static; next/font/google fetched fine) |
| `npm run test:e2e` (`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`, webServer `next start`) | 39 pass, 5 skipped (viewport-specific skips), 0 fail — smoke items 1/5/6, landmarks, layout on both projects |
| `npm run test:db` | not run (no Docker; not in scope for steps 1–4) |

- State: done — steps 1–4 ticked.
- Assumptions / open issues:
  - [Likely] Playwright 1.66.1 expects Chromium rev 1260; sandbox has 1243 and worked via `PW_CHROMIUM_PATH`. CI must run `npx playwright install --with-deps chromium` (step 5).
  - [Likely] `error.tsx` has no e2e yet (tester noted); title set client-side to "Something went wrong · Sannidhi", digest shown as "Reference: …".
  - [Uncertain] Lotus mark is a builder drawing; Raja may supply artwork later (swap `public/brand/*.svg` + `src/app/icon.svg`).
- Next: verifier — check steps 1–4
#### tester · steps 5-9 · 2026-12-20
- Read: CLAUDE.md, architecture.md (test paths, release policy), spec.md (§4 SQL + C3 delta, §5.1–5.5, §6.4–6.7, NFR-S2–S6, AC-5…AC-28, AC-30–32, AC-36, AC-38, zero-growth), plan.md steps 5–9 + builder handoff.
- Produced (tests first): step 5 `tests/unit/ci/workflows.test.ts` (ci.yml part), `tests/unit/scripts/{regression-summary,check-client-bundle}.test.ts`, `tests/fixtures/bundle/{clean,leaky}/static/**` · step 6 `tests/unit/supabase/config.test.ts` · step 7 `supabase/tests/00_helpers … 07_anon_privileges.test.sql` (205 assertions) · step 8 `tests/unit/lib/safe-next.test.ts`, `tests/unit/security/headers.test.ts` (+ NFR-S3 admin-client isolation) · step 9 `tests/unit/lib/permissions.test.ts`, `tests/unit/server/{session,errors,origin}.test.ts` (errors.test.ts also covers `respond.ts`), `tests/unit/validation/{auth,staff-roles}.test.ts` · helpers `tests/fixtures/parse/{yaml,toml}.ts` (no YAML/TOML dep in §6.1; each has a self-check test).
- Results: `npm run test` → 12 new files red, 72 failed / 210 passed; every failure is a missing module/file (`@/…` modules, `.github/workflows/ci.yml`, `supabase/config.toml`, `supabase/templates/magic-link.html`, `scripts/*`). The 7 existing files (205 tests) still pass. `npm run lint` 0 errors. `npm run typecheck` fails only on the missing modules (TS2307 + 3 implicit-any that follow from them).
- Test validation (scratch, outside the repo, deleted): Postgres 16 + pgTAP from apt with a minimal Supabase role/auth stub + spec §4 SQL with the C3 delta → `pg_prove` 8 files, 205/205 pass; with the C3 delta removed and trigger-function execute left to anon → 6 files fail. Throwaway reference implementations of every unit contract below → all new unit tests green, `tsc` clean.
- Contracts the builder must match (details in each file header):
  - `regression-summary.ts`: cwd-relative `test-results/**`; writes `summary.json` = `{ job, suites: [{ suite: 'unit'|'db'|'e2e', passed, failed, skipped, durationMs, failures: [{ name, message }] }] }`; parses pg_prove verbose TAP and writes `test-results/db/junit.xml` when missing; Playwright flaky = passed; e2e junit + json never double-counted; table header `| Suite | Passed | Failed | Skipped |`; always exit 0.
  - `check-client-bundle.mjs [dir]` (default `.next/static`): also checks `SUPABASE_SECRET_KEY` (the name `.env.example` uses); empty env ignored; never prints the key; missing dir → non-zero.
  - ci.yml: no `secrets.` at all; `db` runs `supabase db start` (not `supabase start`), tees to `test-results/db/pgtap.tap` with pipefail (`set -o pipefail` or `shell: bash`), runs `scripts/check-db-types.sh` (must contain `supabase gen types typescript --local`, `diff`, `src/types/database.ts`); summary step before upload; `supabase/setup-cli@v1` version = package.json `supabase`.
  - config.toml: `[inbucket]` or `[mailpit]` enabled; template must not use `{{ .ConfirmationURL }}` and must say "Sannidhi"; `seed.sql` holds comments only.
  - `buildCsp(nonce, supabaseUrl, isDev)` + `STATIC_SECURITY_HEADERS` (no CSP inside); origin only; http Supabase → `ws://`; `upgrade-insecure-requests` required only for prod + https Supabase.
  - `safeNext` also rejects ASCII control characters (`/\t/evil.example` becomes `//evil.example` in browsers).
  - `visibleSections` returns page sections only, `dashboard` first; `StaffRole` type derivable from `STAFF_ROLES`.
  - `session.ts`: server client = `createClient()` from `@/server/supabase/server`; Ctx = `{ user: { id, email }, supabase }`; page mode redirects anon to `/sign-in?next=<encoded /admin or /admin/<section>>` (`requireUser()` without next → `/sign-in`), no role → `forbidden()`; sections `api.*` throw `AppError` 401 UNAUTHENTICATED / 403 FORBIDDEN instead; roles via `.eq('user_id', claims.sub)` every call; `getSession()` never called.
  - `errors.ts`: `AppError(code, status, message, details?)`; `fromPostgrest` takes a plain `{ code?, message?, details?, hint? }`; REASON_REQUIRED → `details.fieldErrors.reason` contains `messages.staff.errors.reasonTooShort`; INTERNAL → `details.requestId`, `console.error` logs the id, no DB text/PII. `respond.ts`: `withErrors<A extends unknown[]>(handler: (...args: A) => Promise<Response>)`. Error messages must live in `en.ts` (messages.test.ts forbids ≥ 12-char inline copy in `src/**`).
  - `origin.ts`: compares `new URL(NEXT_PUBLIC_SITE_URL).origin` to the Origin header exactly; unset site URL → throws.
  - validation: `IdempotencyKey` (1–255 chars) exported from `@/lib/validation/staff-roles` with `RevokeStaffRoleInput`.
- State: done — tests only; no source, config, migration or workflow written.
- Assumptions / open issues:
  - [Certain] pgTAP 00_helpers is not rolled back on purpose (installs the `tests` schema; ephemeral/local stacks only). Helpers rely on `extensions` being in the search_path (Supabase default).
  - [Likely] `.env.example` uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`, spec §5.5/§7 say `…_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`; tests accept either name; builder should log the naming as a deviation.
  - [Likely] "password provider off" (plan step 6) has no local config.toml key; not asserted.
  - [Uncertain] Real `supabase test db` output format is assumed to be pg_prove verbose TAP; the first CI `db` run confirms.
- Next: builder — implement steps 5-9
#### builder · steps 5-9 · 2026-12-20
- Read: CLAUDE.md, architecture.md, spec.md (§4 SQL + C3 delta, §5.1–5.5, §6.4–6.7, NFR-S2–S6, zero-growth), plan.md (tester handoff steps 5–9), tests in 925ac2e.
- Produced: `.github/workflows/ci.yml`; `scripts/{regression-summary.ts,check-client-bundle.mjs,check-db-types.sh}`; `supabase/{config.toml,seed.sql,templates/magic-link.html}`; `supabase/migrations/20261220000100_identity.sql` + `supabase/rollbacks/20261220000100_identity.down.sql`; `src/types/database.ts` (hand-written); `src/lib/supabase/{browser,env}.ts`, `src/server/supabase/{server,proxy,admin}.ts`, `src/proxy.ts`, `src/server/security/headers.ts`; `src/lib/auth/{permissions,safe-next}.ts`, `src/lib/validation/{auth,staff-roles}.ts`, `src/server/http/{errors,respond,origin}.ts`, `src/server/auth/session.ts`; `en.ts` (+`api.errors`), `layout.tsx` (`await headers()`), `package.json`/lock (+`server-only`). No test paths touched.
- Results (local sandbox):

| Command | Result |
|---|---|
| `npm run lint` | 0 errors, 0 warnings |
| `npm run typecheck` | 0 errors |
| `npm run test` | 19 files, 483/483 pass |
| `npm run build` | exit 0 (`/`, `/_not-found` now dynamic ƒ; Proxy active) |
| `npm run check:bundle` | ok (31 files in .next/static) |
| `npm run test:e2e` steps 1–4 (`next start`, built with CI dummy Supabase env, `PW_CHROMIUM_PATH`) | 39 pass, 5 skipped (viewport skips), 0 fail — incl. smoke "no CSP violations" |
| pgTAP (scratch PG 16 + pgTAP 1.3.2 in /tmp, Supabase roles/auth stubbed, migration applied, `pg_prove supabase/tests/*.test.sql`) | 8 files, 205/205 pass; rollback then re-apply clean |
| curl `next start` | CSP with nonce + 5 static headers on `/`; anon `/admin/staff?x=1` → 307 `/sign-in?next=%2Fadmin%2Fstaff%3Fx%3D1` |
| `npm run test:db` (Supabase CLI) / `check-db-types.sh` | not run (no Docker) — first CI `db` job |

- State: done — steps 5–9 ticked.
- Assumptions / open issues:
  - [Likely] `database.ts` may differ cosmetically from `supabase gen types` 3.7.0 output; CI `db` job will show the diff (fix = regenerate, no schema change).
  - [Likely] `forbidden()` needs `experimental.authInterrupts` (step 12); `session.ts` already calls it, no page uses it yet.
  - [Uncertain] config.toml keys assume CLI 3.7.0 accepts `[inbucket]` and `db.major_version = 17`; first CI run confirms.
- Next: verifier — check steps 5–9
