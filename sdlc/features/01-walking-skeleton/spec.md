# Spec: Walking skeleton
Intent: ./intent.md · Status: approved (Raja, 2026-12-20; colours/logo from mockup to follow) · Date: 2026-12-20
Merged by the orchestrator from three role drafts: Part A technical (architect), Part B UX flows & screens (designer, with sdlc/product/references/ui-reference.md), Part C test strategy (tester).
Holds on approval: architecture lock and schema lock.

## Role conflicts and open decisions (resolve before the plan)
Where roles disagree, both positions are given with the orchestrator's proposed resolution. Approving the spec approves the proposed column unless Raja says otherwise.

| # | Topic | Architect | Designer / Tester | Proposed resolution |
|---|---|---|---|---|
| C1 | Magic-link route | /auth/confirm | /auth/callback | /auth/confirm (current @supabase/ssr pattern) |
| C2 | Admin placeholder sections | has /admin/priests, no kits | has /admin/kits, no priests | Both pages. kits: store_admin; priests: store_admin + priest_coordinator |
| C3 | Revoke reason | DELETE has no body, no reason stored | reason ≥ 5 chars, saved in audit log | Reason required (≥ 5 chars), sent in the request and stored in audit_log.reason (the build plan already has that column) |
| C4 | Granting a role someone already has | 200, idempotent | inline error "already is…" | 200 idempotent; UI shows an info note, not an error |
| C5 | Wrong vs expired code | one message | two messages | One message: Supabase returns the same error for both |
| C6 | axe threshold | no serious/critical | zero violations | Zero serious/critical fails CI; moderate/minor reported, fixed before R1 |
| C7 | Signed-in user opens /sign-in | not specified | redirect to / | Redirect to / (add AC) |
| C8 | Regression scope | regression.yml runs e2e, smoke, drift, hosted checks | add unit + pgTAP | Add unit + pgTAP, matching the approved policy |
| C9 | Nightly migration check on dev | compare only, fail on drift; applying stays a manual, approved step | — | Compare only. Policy wording to change on approval (architecture lock) |

Raja's decisions (2026-12-20):
- D1 Brand: **Sannidhi** (all docs updated; fixture domain `sannidhi.test`).
- D2 Fonts: Noto Serif / Noto Sans approved. **Where Part B's header, hero or sign-in card layout differs from ui-reference.md "Mockup layout patterns", the mockup patterns win** (maroon announcement bar above an ivory header with lotus logo, tagline and nav; serif hero with maroon pill CTA; cream sign-in card with logo). Look, feel and logo follow Raja's mockup; colour tokens in ui-reference.md are replaced by values taken from the mockup once it is in the repo (`sdlc/product/references/`).
- D3 Raja does not want the dev database to grow or to hurt performance. Resolved by the **Zero-growth hosted test data** rules below, which override any conflicting line in Parts A and C.
- D4 Supabase built-in email is fine for now (rate limits accepted; revisit before public launch).
- D5 Vercel production branch `release`: approved.
- D6 TypeScript pinned to 6.0.3.
- C9 (nightly applies migrations or only compares): not answered; the safer default, **compare only**, is used.

### Zero-growth hosted test data (overrides Parts A and C)
1. **Every data-writing test runs only on an ephemeral database** (local Supabase stack or the per-job stack in CI), which is thrown away after the run. This covers role grants/revokes, audit rows, the last-admin race and profile creation. They are tagged `@writes` and are excluded from every hosted run (`--grep-invert @writes`).
2. **Hosted dev/staging runs are read-mostly:** smoke, page access per role, and sign-in. They use a **fixed set of fixture users** (one per role, `e2e-<role>@sannidhi.test`), created once by an idempotent setup step that only inserts what is missing. No new users per run, no role changes, so **no audit rows are written on hosted databases**.
3. **Sign-in sessions are cleaned up:** every hosted test that signs in signs out at the end (global teardown revokes the fixture users' sessions), so auth session and refresh-token rows do not pile up.
4. **Guard:** a teardown check counts rows in profiles, staff_roles and audit_log before and after the hosted run and fails the run if any grew. This makes growth visible the night it happens.
5. **Performance:** audit_log gets an index on (created_at) and (entity, entity_id); it only grows from real staff actions. Partitioning or archiving is revisited if it passes ~1M rows.
6. The manual dev purge script stays as a safety net for fixture users only, run with Raja's OK.

---

# Part A — Technical (architect)

## 1. User stories & acceptance criteria

Principals used below: **anon** (signed out), **customer** (signed in, no staff role), and the five staff roles: **SA** store_admin, **IO** inventory_operator, **FO** fulfilment_operator, **PC** priest_coordinator, **PR** prohithar.
Fixture users (all `@sannidhi.test`): `e2e-customer`, `e2e-store-admin`, `e2e-inventory`, `e2e-fulfilment`, `e2e-priest-coord`, `e2e-prohithar`, `e2e-grant-target`.

### US-1 Email sign-in and sign-out (customers and staff)
- **AC-1 Request code.** Given anon on `/sign-in`, when they submit a valid email, then Supabase Auth sends one email holding a 6-digit code and a magic link, the page switches to code entry for that email, and the response looks the same whether or not the account exists (no account probing).
- **AC-2 Verify code.** Given the code step, when the correct code is entered within 10 min, then a session cookie is set and the user is redirected to the stored `next` path (default `/`). The header then shows the account menu with "Sign out". This also passes at a 360 × 740 viewport.
- **AC-3 Magic link.** Given the email's link `/auth/confirm?token_hash=…&type=email`, when it is opened in the same browser, then the user is signed in and redirected to the stored `next`. In a different browser they are signed in and redirected to `/`.
- **AC-4 Bad input.** Given the sign-in form, when the email is malformed, then a field error shows and no auth request is made. When the code is wrong or expired, then "That code is wrong or has expired" shows, no session is created, and the user can request a new code. Supabase rate-limit errors map to `RATE_LIMITED` with a "wait and try again" message.
- **AC-5 Open-redirect safe.** Given `next` = `https://evil.example`, `//evil.example`, `/\evil`, or any value not starting with a single `/`, when sign-in completes, then the user lands on `/`.
- **AC-6 Sign-out.** Given a signed-in user, when they choose Sign out, then Supabase sign-out runs, the auth cookies are cleared, they land on `/`, and a later `GET /admin` redirects to `/sign-in?next=%2Fadmin`.
- **AC-38 Signed-in visit to sign-in (C7).** Given a signed-in user (customer or staff), when they request `/sign-in` (with or without `next`), then the server redirects them to `/` (307) without rendering the form and without calling Supabase Auth to send a code. `next` is ignored here.

### US-2 Profile on sign-up
- **AC-7** Given a new email, when Supabase creates the `auth.users` row (first sign-in), then exactly one `public.profiles` row exists with `id = auth.users.id`, `email` copied, `preferred_locale = 'en'`, and no `staff_roles` rows.
- **AC-8** Given a signed-in user, then they can select only their own profile and update only `display_name` and `preferred_locale` on it. Updating `id`, `email` or `created_at`, inserting, or deleting is refused. Selecting another user's profile returns 0 rows.
- **AC-9** Given `auth.users.email` changes, then `profiles.email` is updated to match.

### US-3 Admin access is decided on the server
- **AC-10 Anon.** Given anon, when they request any `/admin/**` page, then they get a 307 redirect to `/sign-in?next=<path>`. Any `/api/v1/admin/**` request returns 401 `UNAUTHENTICATED`.
- **AC-11 Customer.** Given a customer, when they request any `/admin/**` page, then the Access denied page renders with HTTP 403, no admin navigation and no section content. Any `/api/v1/admin/**` request returns 403 `FORBIDDEN`.
- **AC-12 Role matrix.** For every principal × admin route in the matrix below, an allowed pair renders the section (200), and a denied pair renders Access denied (403) with no section content. The admin nav lists exactly the allowed sections. This gives 100% coverage of role × protected-route pairs (success metric 2).

| Route | SA | IO | FO | PC | PR | customer | anon |
|---|---|---|---|---|---|---|---|
| `/admin` (dashboard) | ✓ | ✓ | ✓ | ✓ | ✓ | 403 | → sign-in |
| `/admin/staff` | ✓ | 403 | 403 | 403 | 403 | 403 | → sign-in |
| `/admin/catalogue` | ✓ | ✓ | 403 | 403 | 403 | 403 | → sign-in |
| `/admin/inventory` | ✓ | ✓ | 403 | 403 | 403 | 403 | → sign-in |
| `/admin/orders` | ✓ | 403 | ✓ | 403 | 403 | 403 | → sign-in |
| `/admin/priests` | ✓ | 403 | 403 | ✓ | 403 | 403 | → sign-in |
| `/admin/bookings` | ✓ | 403 | 403 | ✓ | ✓ | 403 | → sign-in |
| `GET/POST /api/v1/admin/staff-roles`, `DELETE …/{id}` | ✓ | 403 | 403 | 403 | 403 | 403 | 401 |

[Likely] Which roles reach the placeholder sections is my inference from the role names. The single source of truth is `src/lib/auth/permissions.ts`, so later features change one map plus its tests.
- **AC-13 Per-request check.** Given a staff user with an open session, when a store_admin revokes their role, then their next request to a section that needed that role is refused. Roles are read from Postgres on every request, never cached in the JWT or a cookie.
- **AC-14 Independent of the proxy.** Each admin page, the admin layout and every admin route handler calls `requireRole()` itself. A unit test calls each route handler directly, without the proxy, as anon, customer and each non-SA role, and gets 401/403.

### US-4 store_admin manages staff roles
- **AC-15 List.** Given SA on `/admin/staff`, then they see every staff role (email, display name, role, granted at, granted by) and the last 20 role-change audit entries.
- **AC-16 Grant.** Given SA, when they grant role R to the email of an existing profile (case-insensitive and trimmed), then a `staff_roles` row (user, R, `granted_by` = SA) exists, and one `audit_log` row is written with `action='staff_role.granted'`, `actor_id`=SA, `subject_user_id`=target, `details.role`=R and `details.source='app'`. The API returns 201, and the target has R's access on their next request.
- **AC-17 Unknown user.** When the email has no profile, then 404 `USER_NOT_FOUND` with the message "No account with that email. Ask them to sign in once first." No row and no audit entry are written.
- **AC-18 Duplicate grant is idempotent.** When R is already held, then 200 is returned with the existing row, and no new audit entry is written.
- **AC-19 Validation.** When the email is invalid or the role is not one of the five, then 400 `VALIDATION_FAILED` with `details.fieldErrors`.
- **AC-20 Revoke.** When SA revokes a staff_roles row, then the row is deleted and one `audit_log` row with `action='staff_role.revoked'` is written. The API returns 204. An unknown or already-deleted id returns 404 `NOT_FOUND`.
- **AC-21 Last admin.** When the revoke would leave zero store_admin rows, then 409 `LAST_STORE_ADMIN` is returned and nothing changes. This also holds under two concurrent revokes.
- **AC-22 Non-admins refused at every layer.** For each of IO, FO, PC, PR and customer: (a) the API's POST and DELETE return 403. (b) Direct PostgREST/SQL `insert`, `update` and `delete` on `staff_roles` under their JWT are refused or affect 0 rows. (c) No `audit_log` row is written. (d) Selecting `staff_roles` returns only their own rows.

### US-5 Audit log is append-only
- **AC-23** For anon, customer, every staff role and `service_role`, `update`, `delete` and `truncate` on `audit_log` raise an error. Only the SECURITY DEFINER trigger functions insert into it. A direct `insert` by anon or authenticated is refused.
- **AC-24** SA can select `audit_log`. Every other principal gets 0 rows (authenticated) or permission denied (anon).

### US-6 Database primitives
- **AC-25** anon cannot select, insert, update or delete `profiles`, `staff_roles` or `audit_log`.
- **AC-26** `has_role(r)` returns true only when the caller (`auth.uid()`) holds r. It takes no user argument, so it can't be used to probe other users. It is `SECURITY DEFINER` with `search_path = ''`, and anon can't execute it. `is_staff()` behaves the same way for "any role".
- **AC-27** Every table has `id`, `created_at` and `updated_at`. An update bumps `updated_at`.

### US-7 First store_admin seed script
- **AC-28** Given an email that has signed in once, when Raja runs `npm run grant:admin -- --email <e>`, then the script prints the target Supabase URL and asks for a typed `yes` (or takes `--yes`), then grants store_admin. The audit row has `actor_id = null` and `details.source = 'service_role'`. Running it again is a no-op ("already store_admin"), exit code 0.
- **AC-29** An unknown email gives exit 1 with "No account with that email. Sign in once first". A missing env var gives exit 1 naming the variable. The script never prints the service-role key.

### US-8 CI, regression, smoke, evidence
- **AC-30** A PR that changes code runs these jobs in parallel: `quality` (lint, typecheck, unit, build, bundle check), `db` (pgTAP) and `e2e` (Playwright). Each `db`/`e2e` job starts its own local Supabase stack from `supabase/migrations` only, with no repo secrets. Target wall-clock is ≤ 10 min (success metric 1).
- **AC-31** Every suite job uploads evidence (JUnit XML, TAP, Playwright HTML and JSON, and the summary) with `if: always()` and `retention-days: 90`. It also writes a pass/fail/skip table to the job summary.
- **AC-32** A PR that changes only `sdlc/**` or `**/*.md` runs `changes` (which lists the changed files in the summary). The suites are skipped, and the required check `ci-result` is green. A PR that touches anything else runs everything.
- **AC-33** `regression.yml` runs nightly against dev and on `workflow_dispatch` with `target ∈ {dev, staging, prod}` and an optional `base_url`. dev and staging run the full e2e suite against the deployed URL, plus the migration-drift check and the hosted checks. prod runs only `@smoke` tests and has no service-role secret. Runs share the concurrency group `regression-<target>`. A scheduled failure opens or comments on a `regression-failure` issue assigned to the repo owner.
- **AC-34 Smoke suite (`@smoke`, no writes).** `/` returns 200 and shows the brand. `/api/v1/health` returns `{status:"ok", db:"ok", version:<sha>}`. `/admin` as anon redirects to `/sign-in`. The security headers in NFR-S4 are present.

### US-9 Deploy to dev
- **AC-35** Given a merge to `main`, then Vercel builds the app with the dev Supabase env. On the dev URL: `/` loads, `/api/v1/health` reports the merged commit sha and `db:"ok"`, and a fixture user can sign in via magic link. One manual `regression.yml target=dev` run passes and uploads evidence (success metric 4).

### US-10 Cross-cutting checks
- **AC-36** The built client bundle (`.next/static/**`) contains neither the string `service_role` nor the value of `SUPABASE_SERVICE_ROLE_KEY` (`npm run check:bundle`, run in `quality`).
- **AC-37** axe-core (via `@axe-core/playwright`) finds no serious or critical violations on `/`, `/sign-in` (both steps), `/admin`, `/admin/staff` and Access denied, at 360 px and 1280 px. All of these flows also work with the keyboard alone.

---

## 2. Functional requirements
- **FR-1** Email OTP sign-in only, via `signInWithOtp({ email, options: { shouldCreateUser: true } })` and `verifyOtp({ email, token, type: 'email' })`. Magic links land on `GET /auth/confirm` and call `verifyOtp({ token_hash, type })`. The password and phone providers are disabled.
- **FR-2** `next` is validated by `safeNext()` (it must match `^/(?!/|\\)`, max 512 chars, else `/`). It is stored in an httpOnly, SameSite=Lax, 10-min cookie `sannidhi_next` when the code is requested, and read and cleared on verify or confirm.
- **FR-3** Sign-out is a server action that calls `supabase.auth.signOut()` and redirects to `/`.
- **FR-4** A trigger on `auth.users` creates `profiles` rows. The app never inserts profiles.
- **FR-5** Admin access: the proxy does a coarse redirect of anon users away from `/admin/**`. The admin layout calls `requireStaff()`, each page calls `requireRole(section)`, and each route handler calls `requireRole` before doing anything. Denied pages render `<AccessDenied/>` with status 403.
- **FR-6** Role management goes only through `src/server/services/staff-roles.ts`, using the **user-scoped** Supabase client so that RLS is the final control. The UI uses server actions and the API uses route handlers, and both call the same service.
- **FR-7** Audit entries for role changes are written by a DB trigger, so every path (app, SQL, seed script) is audited in the same transaction.
- **FR-8** Storefront `/`: brand header, hero, and a "catalogue coming soon" placeholder. Customer-visible copy lives in `src/lib/i18n/messages/en.ts`, not inline (Tamil-ready).
- **FR-9** `GET /api/v1/health` (public, no writes) returns `{ status, db, version }`. `db` comes from `rpc('health')` with the anon key, and `version` is `VERCEL_GIT_COMMIT_SHA ?? 'local'`.
- **FR-10** `scripts/grant-store-admin.ts` behaves as in AC-28 and AC-29.

## 3. Non-functional requirements

**Performance**
- NFR-P1: `/` p75 TTFB < 500 ms on Vercel. Lighthouse mobile LCP < 2.5 s and CLS < 0.1 (checked by hand in the release checklist, not gated in 01).
- NFR-P2: an admin request makes at most 2 Supabase round trips for auth: `auth.getClaims()` (local JWT verification against JWKS) and one roles query. `getSession()` is never used on the server for authorisation.
- NFR-P3: RLS policies wrap `auth.uid()` and `has_role()` in `(select …)` so they run once per statement. The `staff_roles (user_id, role)` unique index serves `has_role`.

**Security**
- NFR-S1: RLS is enabled on every table. Grants are explicit, because Supabase default privileges give anon and authenticated everything: `revoke all` first, then grant only what the policies need.
- NFR-S2: Every `SECURITY DEFINER` function has `set search_path = ''` and schema-qualified names, and `execute` is revoked from `public` and `anon`.
- NFR-S3: The service-role key exists only in scripts, the test harness and CI secrets. The app in 01 never needs it, so it is **not set in Vercel**. `src/server/supabase/admin.ts` imports `server-only`. AC-36 enforces this.
- NFR-S4: Headers on every response: a nonce-based `Content-Security-Policy` set in `proxy.ts`, plus `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. The CSP (prod) is:
  `default-src 'self'; script-src 'self' 'nonce-{n}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: {SUPABASE_URL}; font-src 'self'; connect-src 'self' {SUPABASE_URL} {SUPABASE_WSS}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`. In dev only, `'unsafe-eval'` is added to script-src. [Likely] A nonce CSP makes pages dynamic. That is acceptable in 01, and feature 02 may revisit it for cached catalogue pages.
- NFR-S5: Mutating `/api/v1/**` requests must carry an `Origin` that equals `NEXT_PUBLIC_SITE_URL`, else 403 `FORBIDDEN_ORIGIN` (server actions already check origin). Cookies are SameSite=Lax, Secure and httpOnly (the @supabase/ssr defaults, plus Secure in prod).
- NFR-S6: Logs never contain emails, OTPs, tokens or keys. Errors return `{ error: { code, message, details? } }` with no stack traces.

**Accessibility:** WCAG 2.2 AA, 360 px minimum width
- NFR-A1: Touch targets ≥ 44 × 44 px (above 2.5.8's 24 px). Focus is visible and not obscured (2.4.11). Colour contrast is ≥ 4.5:1, which applies to the maroon/gold/ivory tokens (designer to verify).
- NFR-A2: The OTP input uses `autocomplete="one-time-code"`, `inputmode="numeric"` and allows paste. There is no CAPTCHA and no memory test (3.3.8 Accessible Authentication). Errors are linked with `aria-describedby` and announced via `role="alert"`.
- NFR-A3: Pages have a `lang="en"` html element and landmarks, and every page has one `h1`.

**Privacy**
- NFR-PR1: Personal data stored is email and an optional display name only. Audit `details` hold ids and role, never email.
- NFR-PR2: Fixtures use only `@sannidhi.test` addresses and made-up names. Real customer data never goes in fixtures, seeds or tests (architecture policy).
- NFR-PR3: **`.test` addresses never get real mail.** Locally, Supabase routes all auth email to its built-in mail catcher (Mailpit, historically Inbucket, at the `supabase status` "Mailpit/Inbucket URL", default `http://127.0.0.1:54324`). e2e tests read the OTP from its HTTP API. Against hosted dev and staging, tests **never submit the email form**. They get a token via `auth.admin.generateLink({ type: 'magiclink', email })`, which sends no email, and open `/auth/confirm`. This protects the hosted project's email sender reputation, since bounces to `.test` can get a project's built-in SMTP restricted.
- NFR-PR4: [Uncertain] India DPDP Act 2023: a privacy notice and consent text are needed before real customers sign up (R1 release checklist item, not built in 01).

## 4. Data model changes
This feature holds the **schema lock**. There is one migration: `supabase/migrations/20261220000100_identity.sql`. The rollback script lives outside the migrations dir at `supabase/rollbacks/20261220000100_identity.down.sql` and is never auto-applied.

```sql
-- 01-walking-skeleton · identity: profiles, staff_roles, audit_log
create type public.staff_role as enum
  ('store_admin','inventory_operator','fulfilment_operator','priest_coordinator','prohithar');

-- shared updated_at trigger
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- profiles: one per auth user
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  email            text,
  display_name     text check (char_length(display_name) between 1 and 120),
  preferred_locale text not null default 'en' check (preferred_locale in ('en','ta')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index profiles_email_lower_key on public.profiles (lower(email)) where email is not null;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- staff_roles: revoke = delete (history lives in audit_log)
create table public.staff_roles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       public.staff_role not null,
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, role)
);
create index staff_roles_role_idx on public.staff_roles (role);
create trigger staff_roles_set_updated_at before update on public.staff_roles
  for each row execute function public.set_updated_at();

-- audit_log: append-only; actor_id has no FK so entries outlive users
create table public.audit_log (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid,                 -- auth.uid(); null = service_role / database
  action          text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),  -- e.g. staff_role.granted
  entity_type     text not null,
  entity_id       uuid,
  subject_user_id uuid,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()   -- never changes (append-only)
);
create index audit_log_created_at_idx on public.audit_log (created_at desc);
create index audit_log_subject_idx on public.audit_log (subject_user_id);

create function public.audit_log_block_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'AUDIT_LOG_APPEND_ONLY' using errcode = 'P0001'; end $$;
create trigger audit_log_no_update_delete before update or delete on public.audit_log
  for each row execute function public.audit_log_block_mutation();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_block_mutation();

-- role helpers (caller-only; no user argument)
create function public.has_role(r public.staff_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_roles sr
                 where sr.user_id = (select auth.uid()) and sr.role = r)
$$;
create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_roles sr where sr.user_id = (select auth.uid()))
$$;

-- profile on sign-up and email sync
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- last store_admin guard (serialised by advisory lock)
create function public.prevent_last_store_admin_removal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'store_admin' then
    perform pg_advisory_xact_lock(hashtext('staff_roles.store_admin'));
    if not exists (select 1 from public.staff_roles
                   where role = 'store_admin' and id <> old.id) then
      raise exception 'LAST_STORE_ADMIN' using errcode = 'P0001';
    end if;
  end if;
  return old;
end $$;
create trigger staff_roles_last_admin_guard before delete on public.staff_roles
  for each row execute function public.prevent_last_store_admin_removal();

-- audit every grant/revoke, same transaction
create function public.audit_staff_role_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor  uuid := auth.uid();
  v_source text := case when v_actor is not null then 'app'
                        else coalesce(nullif(auth.jwt() ->> 'role', ''), 'database') end;
  v_row    public.staff_roles := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.audit_log (actor_id, action, entity_type, entity_id, subject_user_id, details)
  values (v_actor,
          case when tg_op = 'INSERT' then 'staff_role.granted' else 'staff_role.revoked' end,
          'staff_roles', v_row.id, v_row.user_id,
          jsonb_build_object('role', v_row.role, 'source', v_source));
  return v_row;
end $$;
create trigger staff_roles_audit after insert or delete on public.staff_roles
  for each row execute function public.audit_staff_role_change();

-- health probe for /api/v1/health
create function public.health() returns text
language sql stable set search_path = '' as $$ select 'ok'::text $$;

-- ===== privileges =====
revoke all on public.profiles, public.staff_roles, public.audit_log from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, preferred_locale) on public.profiles to authenticated;
grant select, insert, delete on public.staff_roles to authenticated;
grant select on public.audit_log to authenticated;

revoke execute on function public.has_role(public.staff_role), public.is_staff(),
  public.handle_new_user(), public.handle_user_email_change(),
  public.prevent_last_store_admin_removal(), public.audit_staff_role_change(),
  public.audit_log_block_mutation(), public.set_updated_at() from public, anon, authenticated;
grant execute on function public.has_role(public.staff_role), public.is_staff() to authenticated;
grant execute on function public.health() to anon, authenticated;

-- ===== RLS =====
alter table public.profiles    enable row level security;
alter table public.staff_roles enable row level security;
alter table public.audit_log   enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_role('store_admin')));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- no insert/delete policies: trigger creates, auth.users cascade deletes

create policy staff_roles_select on public.staff_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role('store_admin')));
create policy staff_roles_insert_admin on public.staff_roles for insert to authenticated
  with check ((select public.has_role('store_admin')) and granted_by = (select auth.uid()));
create policy staff_roles_delete_admin on public.staff_roles for delete to authenticated
  using ((select public.has_role('store_admin')));
-- no update policy: roles are granted/revoked, never edited

create policy audit_log_select_admin on public.audit_log for select to authenticated
  using ((select public.has_role('store_admin')));
-- no insert/update/delete policies: only SECURITY DEFINER triggers insert
```

Notes for the builder:
- Do not `FORCE ROW LEVEL SECURITY`. The definer functions are owned by `postgres` (the table owner) and rely on bypassing RLS.
- Deleting the auth user of the last store_admin fails (guard trigger via cascade). This is intended.
- After applying locally, run `npm run db:types` to regenerate `src/types/database.ts` and commit it.
- `supabase/seed.sql` stays empty in 01. Test fixtures are created by the tester's harness (`tests/fixtures/**`, global setup) through the Auth admin API, never as SQL inserts into `auth.users`.

**Rollback** (`*.down.sql`, run by hand only, local/dev, with Raja's OK on dev):
```sql
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_email_changed on auth.users;
drop table if exists public.audit_log, public.staff_roles, public.profiles cascade;
drop function if exists public.handle_new_user(), public.handle_user_email_change(),
  public.prevent_last_store_admin_removal(), public.audit_staff_role_change(),
  public.audit_log_block_mutation(), public.has_role(public.staff_role), public.is_staff(),
  public.health(), public.set_updated_at();
drop type if exists public.staff_role;
```
Rolling back destroys the audit history. On dev, take a `pg_dump` of `public.audit_log` first.

**C3 delta (architect, plan review 2026-12-20).** Part of the same migration file `20261220000100_identity.sql`, not a second migration. Fold (a) and (b) into the `audit_log` block, replace the `audit_staff_role_change()` body above with (c), add (d) and (e) after it. Shown as `alter`/`create or replace` only to make the change readable.
```sql
-- (a) revoke reason (C3); trimmed by revoke_staff_role, null for grants and service_role/database revokes
alter table public.audit_log add column reason text
  check (reason is null or char_length(reason) between 5 and 500);

-- (b) entity lookup (zero-growth rule 5); keeps audit_log_created_at_idx and audit_log_subject_idx
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);

-- (c) audit trigger: stores the reason on revoke; an app (auth.uid() not null) revoke without one is refused,
--     so a direct PostgREST DELETE by a store_admin cannot skip C3
create or replace function public.audit_staff_role_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor  uuid := auth.uid();
  v_source text := case when v_actor is not null then 'app'
                        else coalesce(nullif(auth.jwt() ->> 'role', ''), 'database') end;
  v_row    public.staff_roles := case when tg_op = 'DELETE' then old else new end;
  v_reason text := case when tg_op = 'DELETE'
                        then nullif(current_setting('sannidhi.audit_reason', true), '') end;
begin
  if tg_op = 'DELETE' and v_actor is not null and v_reason is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, subject_user_id, details, reason)
  values (v_actor,
          case when tg_op = 'INSERT' then 'staff_role.granted' else 'staff_role.revoked' end,
          'staff_roles', v_row.id, v_row.user_id,
          jsonb_build_object('role', v_row.role, 'source', v_source),
          v_reason);
  return v_row;
end $$;

-- (d) revoke with reason: one call = one PostgREST transaction, so the reason and the delete share it.
--     SECURITY INVOKER: RLS (staff_roles_delete_admin) and the last-admin guard decide; returns null when
--     the id is unknown or not deletable by the caller (service maps null → 404 NOT_FOUND).
create function public.revoke_staff_role(p_id uuid, p_reason text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_id     uuid;
begin
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  perform set_config('sannidhi.audit_reason', v_reason, true);
  delete from public.staff_roles where id = p_id returning id into v_id;
  perform set_config('sannidhi.audit_reason', '', true);
  return v_id;
end $$;

-- (e) privileges
revoke execute on function public.revoke_staff_role(uuid, text) from public, anon;
grant execute on function public.revoke_staff_role(uuid, text) to authenticated;
```
Error mapping: P0001 `REASON_REQUIRED` → 400 `VALIDATION_FAILED` with `details.fieldErrors.reason`. Service: `revokeStaffRole(db, id, reason)` calls `db.rpc('revoke_staff_role', { p_id, p_reason })`; `DELETE /api/v1/admin/staff-roles/{id}` takes body `{ reason }` (Zod `trim().min(5).max(500)`, strict). Rollback adds `public.revoke_staff_role(uuid, text)` to its `drop function` list. The reason is free text typed by staff: the UI helper says it is saved in the audit log, and it must not be used to hold customer contact details (NFR-PR1).

## 5. API & interfaces

### 5.1 Conventions
- Success: `{ data: … }`. Error: `{ error: { code, message, details? } }`.
- Error codes and statuses: `VALIDATION_FAILED` 400 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `FORBIDDEN_ORIGIN` 403 · `NOT_FOUND` 404 · `USER_NOT_FOUND` 404 · `LAST_STORE_ADMIN` 409 · `RATE_LIMITED` 429 · `INTERNAL` 500.
- Postgres errors map in `src/server/http/errors.ts`. A P0001 with message `LAST_STORE_ADMIN` maps to 409. `42501` and RLS violations map to 403. Anything unknown maps to `INTERNAL`, logged with a request id but no PII.
- `Idempotency-Key` is accepted (validated as ≤ 255 chars) but unused in 01, because grant (insert … on conflict do nothing) and revoke (delete by id) are naturally idempotent. A stored-key table arrives with payments in 05 (see §8).
- JSON is camelCase in the API and snake_case in the DB. Mapping happens in the service layer.

### 5.2 Route handlers
| Method & path | Auth | Request (Zod) | Responses |
|---|---|---|---|
| `GET /api/v1/health` | public | — | 200 `{status:'ok',db:'ok'\|'down',version}`. 503 if db down |
| `GET /api/v1/admin/staff-roles` | SA | query `role?: StaffRole` | 200 `{data: StaffRoleDto[]}` |
| `POST /api/v1/admin/staff-roles` | SA, Origin | body `GrantStaffRoleInput` | 201 / 200 (already held) `{data: StaffRoleDto}`. 400, 401, 403, 404 `USER_NOT_FOUND` |
| `DELETE /api/v1/admin/staff-roles/{id}` | SA, Origin | path `id: z.uuid()` | 204. 401, 403, 404 `NOT_FOUND`, 409 `LAST_STORE_ADMIN` |
| `GET /auth/confirm` | public | query `token_hash`, `type: 'email'\|'magiclink'\|'signup'` | 303 to `next`, or to `/sign-in?error=link_invalid` |

```ts
// src/lib/validation/staff-roles.ts  (zod v4)
export const STAFF_ROLES = ['store_admin','inventory_operator','fulfilment_operator','priest_coordinator','prohithar'] as const;
export const StaffRole = z.enum(STAFF_ROLES);
export const GrantStaffRoleInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role: StaffRole,
}).strict();
export const StaffRoleId = z.uuid();
export type StaffRoleDto = { id: string; userId: string; email: string | null; displayName: string | null;
  role: z.infer<typeof StaffRole>; grantedAt: string; grantedByEmail: string | null };

// src/lib/validation/auth.ts
export const RequestOtpInput = z.object({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)), next: z.string().max(512).optional() });
export const VerifyOtpInput  = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), token: z.string().regex(/^\d{6}$/) });
```

### 5.3 Server actions
- `src/app/(auth)/sign-in/actions.ts`: `requestOtp(prev, formData)` and `verifyOtp(prev, formData)` return `{ ok: true } | { error: { code, message, fieldErrors? } }`. `verifyOtp` redirects on success.
- `src/app/(auth)/actions.ts`: `signOut()`.
- `src/app/admin/staff/actions.ts`: `grantStaffRoleAction(prev, formData)` and `revokeStaffRoleAction(prev, formData)`. They call the service, then `revalidatePath('/admin/staff')`.

### 5.4 Domain service and auth layer
```ts
// src/server/auth/session.ts   (import 'server-only')
getCurrentUser(): Promise<{ id: string; email: string | null } | null>   // via auth.getClaims()
getMyRoles(supabase): Promise<StaffRole[]>                                // select role from staff_roles where user_id = me
requireUser(opts?: { next?: string }): Promise<Ctx>                        // pages: redirect to /sign-in; API: throw AppError UNAUTHENTICATED
requireStaff(): Promise<Ctx & { roles: StaffRole[] }>                      // ≥1 role else FORBIDDEN
requireRole(section: AdminSection): Promise<Ctx & { roles: StaffRole[] }>  // uses canAccess()

// src/lib/auth/permissions.ts  (pure, unit-tested; single source of truth for AC-12)
export type AdminSection = 'dashboard'|'staff'|'catalogue'|'inventory'|'orders'|'priests'|'bookings'|'api.staffRoles';
export const SECTION_ROLES: Record<AdminSection, readonly StaffRole[]>;
export function canAccess(roles: readonly StaffRole[], section: AdminSection): boolean;
export function visibleSections(roles: readonly StaffRole[]): AdminSection[];

// src/server/services/staff-roles.ts  (takes a user-scoped client: RLS is the final check)
listStaffRoles(db: Db, filter?: { role?: StaffRole }): Promise<StaffRoleDto[]>
listRecentRoleAudit(db: Db, limit = 20): Promise<AuditEntryDto[]>
grantStaffRole(db: Db, actorId: string, input: GrantStaffRoleInput): Promise<{ row: StaffRoleDto; created: boolean }>
  // 1 lookup profile by lower(email) → USER_NOT_FOUND; 2 insert {user_id, role, granted_by: actorId} on conflict (user_id, role) do nothing returning *;
  // 3 if nothing returned, select existing → created=false
revokeStaffRole(db: Db, id: string): Promise<void>   // delete … returning id; 0 rows → NOT_FOUND; P0001 LAST_STORE_ADMIN → 409
```
`Db = SupabaseClient<Database>`. Route handlers are thin: parse → `requireRole('api.staffRoles')` → check Origin → call the service → `json()`. `withErrors(handler)` wraps them and turns thrown `AppError` or Postgres errors into the error format.

### 5.5 Supabase clients (`@supabase/ssr` 0.12.x, `@supabase/supabase-js` 2.x)
- `src/lib/supabase/browser.ts`: `createBrowserClient(URL, ANON)`. Used only for client-side session awareness, and never for authorisation.
- `src/server/supabase/server.ts`: `createServerClient` with the `cookies()` getAll/setAll adapter. Used in server components, actions and route handlers.
- `src/server/supabase/proxy.ts`: `updateSession(request)` for `src/proxy.ts`. It refreshes the session cookies, calls `auth.getClaims()`, and redirects anon users away from `/admin/**`. It also sets the CSP nonce header.
- `src/server/supabase/admin.ts`: `import 'server-only'`. `createAdminClient()` with `SUPABASE_SERVICE_ROLE_KEY`, `persistSession:false`. **The app does not import it in 01.** Scripts and the test harness use their own copy, which reads env directly.
- `src/proxy.ts` matcher: everything except `_next/static`, `_next/image`, `favicon.ico` and image files. [Likely] Next 16 renamed `middleware.ts` to `proxy.ts` (Node runtime). If the pinned version still expects `middleware.ts`, use that name. Behaviour is the same.

## 6. Project structure & tooling

### 6.1 Versions (npm registry, 2026-12-20). Pin exact versions in package.json and commit package-lock.json
| Package | Version | Note |
|---|---|---|
| next / eslint-config-next | 16.5.3 | App Router |
| react / react-dom | 19.3.1 | |
| typescript | **6.0.3** | Not 7.1.2 (`latest`), because eslint-config-next and typescript-eslint peer-require `<6.1.0`. Move to 7.x when they support it |
| tailwindcss / @tailwindcss/postcss | 4.3.5 | v4 CSS-first `@theme` tokens in `globals.css` |
| @supabase/ssr / @supabase/supabase-js | 0.12.7 / 2.120.1 | |
| supabase (CLI, devDependency) | 3.7.0 | CI uses `supabase/setup-cli@v1` with the same version |
| zod | 4.6.7 | |
| eslint / typescript-eslint | 10.17.0 / 8.76.0 | flat config `eslint.config.mjs` |
| vitest / @vitejs/plugin-react / jsdom | 5.1.2 / 6.3.1 / 31.3.0 | |
| @testing-library/react / @testing-library/jest-dom | 16.3.3 / 8.0.0 | |
| @playwright/test / @axe-core/playwright | 1.66.1 / latest | Chromium only in 01 |
| tsx | latest | for `scripts/*.ts` |
Node: 24 LTS (`.nvmrc` = `24`, `engines.node >=22`). [Likely] Node 22 also works locally.

### 6.2 Layout
```
src/
  proxy.ts
  app/
    layout.tsx  globals.css  (store)/page.tsx
    (auth)/sign-in/{page.tsx,actions.ts}  (auth)/actions.ts
    auth/confirm/route.ts
    admin/{layout.tsx,page.tsx}  admin/staff/{page.tsx,actions.ts}
    admin/{catalogue,inventory,orders,priests,bookings}/page.tsx   # placeholders
    api/v1/health/route.ts
    api/v1/admin/staff-roles/route.ts  api/v1/admin/staff-roles/[id]/route.ts
  components/{ui/*, layout/*, auth/*, admin/*}   # AccessDenied, AdminNav, …
  lib/{auth/permissions.ts, auth/safe-next.ts, validation/*, i18n/messages/en.ts, supabase/browser.ts}
  server/{auth/session.ts, http/{errors.ts,respond.ts}, services/staff-roles.ts, supabase/{server,proxy,admin}.ts}
  types/database.ts            # generated
supabase/{config.toml, migrations/, rollbacks/, templates/magic-link.html, tests/*.test.sql, seed.sql}
tests/{unit/**, fixtures/**}   e2e/{*.spec.ts, global-setup.ts, helpers/**}   # tester-owned
scripts/{grant-store-admin.ts, regression-summary.ts, check-client-bundle.mjs}
.github/workflows/{ci.yml, regression.yml}
.claude/{agents/*.md, hooks/production-gate.sh, settings.json}
REVIEW.md  sdlc/releases/README.md  .env.example  .nvmrc
```

### 6.3 package.json scripts
```
dev: next dev · build: next build · start: next start
lint: eslint .                         typecheck: tsc --noEmit
test: vitest run                       test:db: supabase test db
test:e2e: playwright test              test:smoke: playwright test --grep @smoke
db:types: supabase gen types typescript --local > src/types/database.ts
check:bundle: node scripts/check-client-bundle.mjs
grant:admin: tsx scripts/grant-store-admin.ts
regression:summary: tsx scripts/regression-summary.ts
```
- Vitest config: environment `jsdom` for `*.test.tsx` and `node` for `*.test.ts`. In CI the reporters are `default` plus `junit` → `test-results/unit/junit.xml`.
- Playwright config: reporters `list`, `junit` (`test-results/e2e/junit.xml`), `json` (`test-results/e2e/results.json`) and `html` (`playwright-report`, open: never). Projects: `mobile-360` (360 × 740, Chromium, hasTouch) and `desktop` (1280 × 800). `baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:3000'`. `webServer` runs `npm run start` only when `BASE_URL` is unset. `E2E_OTP_SOURCE = mailpit | admin-api` (local/CI = mailpit, hosted = admin-api). `@smoke` tag on the smoke specs. `x-vercel-protection-bypass` header goes in `extraHTTPHeaders` when `VERCEL_AUTOMATION_BYPASS_SECRET` is set.
- `test:db` writes TAP. CI tees it to `test-results/db/pgtap.tap`. pgTAP tests use `set local role authenticated` and `set local request.jwt.claims` to impersonate each principal.

### 6.4 supabase/config.toml (local only. The hosted dev project is configured by Raja, see §7)
- `[auth] site_url = "http://127.0.0.1:3000"`, `additional_redirect_urls = ["http://127.0.0.1:3000/**","http://localhost:3000/**"]`, `enable_signup = true`
- `[auth.email] enable_signup = true`, `otp_length = 6`, `otp_expiry = 600`, `enable_confirmations = false`, `max_frequency = "1s"` (local only, for tests)
- `[auth.email.template.magic_link]` and `[auth.email.template.confirmation]` → `content_path = "./supabase/templates/magic-link.html"`. The template shows `{{ .Token }}` and the link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`. [Uncertain] Which template a first-time OTP user receives depends on the confirmations setting, so both point to the same file.
- `[auth.sms] enable_signup = false` (phone deferred). External providers off.
- Local mail catcher on (default port 54324). Studio is allowed locally but excluded in CI.

### 6.5 .github/workflows/ci.yml
- `on: pull_request` and `push: branches [main]`. `concurrency: ci-${{ github.ref }}`, cancel-in-progress for PRs. `permissions: contents: read`.
- **changes**: `dorny/paths-filter@v3` (or `git diff --name-only base...head`) outputs `code` = any path outside `sdlc/**` and `**/*.md`. It writes the changed-file list to `$GITHUB_STEP_SUMMARY`.
- **quality** (if code): setup-node from `.nvmrc` with npm cache → `npm ci` → lint → typecheck → `vitest run --reporter=default --reporter=junit --outputFile.junit=test-results/unit/junit.xml` → `npm run build` (dummy public env: local URL and anon key) → `check:bundle`.
- **db** (if code): `supabase/setup-cli@v1` (version pinned) → `supabase db start` (Postgres only, applies `supabase/migrations`) → `supabase test db | tee test-results/db/pgtap.tap` (pipefail).
- **e2e** (if code): `supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta` (auth, rest, kong and mail stay) → `supabase status -o env` exported as `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `MAILPIT_URL` (local demo keys, not secrets) → cache `~/.cache/ms-playwright` → `npx playwright install --with-deps chromium` → `npm run build` → `npm run test:e2e`.
- Every suite job runs `npm run regression:summary -- --job <name>` and then `actions/upload-artifact@v4` with `if: always()`, name `evidence-ci-${{ github.run_id }}-<job>`, `path: test-results/ playwright-report/`, `retention-days: 90`.
- **ci-result** (`if: always()`, needs all): fails if any needed job failed or was cancelled. It passes when the suites were skipped because `code == false`. This is the only required status check in branch protection.
- `timeout-minutes`: quality 10, db 10, e2e 15.

### 6.6 .github/workflows/regression.yml
- `on: schedule: cron '30 20 * * *'` (02:00 IST) runs target dev. `workflow_dispatch` inputs: `target` (choice dev|staging|prod, default dev) and `base_url` (optional, overrides the environment var).
- `concurrency: { group: regression-${{ inputs.target || 'dev' }}, cancel-in-progress: false }`. `environment: ${{ inputs.target || 'dev' }}` selects that environment's secrets. The GitHub Environment `prod` requires Raja as reviewer.
- Jobs:
  - **e2e-hosted** (dev, staging): `global-setup` creates or updates the fixture users via the admin API (idempotent) → `playwright test` with `BASE_URL` and `E2E_OTP_SOURCE=admin-api`. Specs tagged `@local-mail` (the ones that submit the email form) are skipped via `--grep-invert @local-mail`.
  - **smoke** (prod): `playwright test --grep @smoke` only. No service-role secret exists in the prod environment, and the job fails fast if `target=prod` and the grep is missing.
  - **migration-drift** (dev, staging): `supabase link --project-ref $REF` (needs `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`) → `supabase migration list --linked`. It fails if any local migration is not applied remotely, or a remote one is missing locally. **Compare only, never apply** (see §8, conflict with the policy wording).
  - **hosted-checks** (dev, staging): `GET {SUPABASE_URL}/auth/v1/settings` with the anon key asserts email enabled, phone disabled and signup enabled. `/api/v1/health` is called 20 times, and the job fails if p95 > 800 ms. The catalogue query-speed check is a placeholder step that prints "n/a until 02".
  - Each job uploads evidence (`evidence-regression-<target>-${{ github.run_id }}-<job>`, 90 days) and writes a summary.
  - **notify** (`if: failure() && github.event_name == 'schedule'`): `gh issue create`, or a comment on the open issue labelled `regression-failure`, assigned to `${{ github.repository_owner }}`, with the run link. `permissions: issues: write`.

### 6.7 Scripts
- `scripts/regression-summary.ts`: reads every `test-results/**/junit.xml`, `test-results/db/*.tap` and Playwright `results.json`. It writes `test-results/summary.json` (`{suite, passed, failed, skipped, durationMs, failures:[{name,message}]}`) and a markdown table to `$GITHUB_STEP_SUMMARY`, or stdout when that is unset. It exits 0, because the job's own step status carries pass/fail.
- `scripts/check-client-bundle.mjs`: greps `.next/static/**` for `service_role` and for the literal value of `SUPABASE_SERVICE_ROLE_KEY`, if that is set. It exits 1 on a hit.
- `scripts/grant-store-admin.ts`: behaves as in AC-28 and AC-29. It reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (via `--env-file`), looks up the profile by `lower(email)`, and runs `insert … on conflict do nothing`.

### 6.8 Agent and repo governance files
- `.claude/agents/{planner,architect,designer,tester,builder,verifier,reviewer}.md`: frontmatter `name`, `description`, `model: claude-opus-5-5` and `tools`. verifier and reviewer get read-only tools (Read, Grep, Glob, and Bash only for running the verification commands). The body copies the boundaries in CLAUDE.md: the builder must not edit test paths, the tester must not edit source, and the builder is limited to 3 fix attempts and then logs `Blocked - needs <role>`.
- `.claude/hooks/production-gate.sh`: a `PreToolUse` hook on Bash, registered in `.claude/settings.json`. It reads the hook JSON from stdin (`jq -r .tool_input.command`). **deny** (exit 2 with a reason) applies to: `vercel … --prod`, `vercel promote`, `gh workflow run regression… target=prod`, and any `supabase`/`psql` command naming the prod project ref (env `SANIDHI_PROD_REF`, once it exists). **ask** (`permissionDecision: "ask"`) applies to anything that changes hosted state: `supabase db push`, `supabase link`, `supabase config push`, `supabase migration repair`, `supabase secrets set`, `supabase projects *`, `vercel env (add|rm)`, `gh secret set`, `psql` to `*.supabase.co`/`*.pooler.supabase.com`. Everything else is allowed. A shell test (`tests/hooks/production-gate.test.sh`, tester-owned) feeds sample commands.
  [Likely] Add a second hook `test-path-guard.sh` that blocks the builder from editing test paths. Hooks cannot tell agents apart, so it would block all edits, so it is not proposed. The boundary stays a review rule.
- `REVIEW.md`: the reviewer checklist. It covers: AC → test → result table present; RLS on every new table, with grants explicit; definer functions with `search_path=''`; no service-role import outside `scripts/`, the test harness or `server/supabase/admin.ts`; error format; no PII in logs and fixtures; 360 px screenshot; no test edited to pass (diff on test paths reviewed separately); evidence artifact link.
- `sdlc/releases/README.md`: release record template (`<Rn>.md`: features, main sha, staging run link, regression summary, manual checklist, Raja sign-off date) and evidence layout (`<Rn>/evidence/`).

## 7. Environments & secrets

| Env | App | DB | Secrets location |
|---|---|---|---|
| local | `next dev` | `supabase start` | `.env.local` (from `supabase status -o env`, gitignored). `.env.example` committed |
| CI (PR) | built in job | ephemeral local stack | none |
| dev | Vercel **Preview** deployment of `main` (stable branch URL) | Raja's dev Supabase | Vercel Preview env and GitHub Environment `dev` |
| staging / prod | before R1 | Raja creates them | GitHub Environments `staging` / `prod` |

**App env (Vercel Preview scope = dev):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key `sb_publishable_…` also works) and `NEXT_PUBLIC_SITE_URL`. **Not** `SUPABASE_SERVICE_ROLE_KEY`.

**GitHub Environment `dev`, for the nightly:**
- vars: `BASE_URL` (the dev branch URL) and `SUPABASE_PROJECT_REF`
- secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `VERCEL_AUTOMATION_BYPASS_SECRET`

The service-role key is needed to create the fixture users and fetch magic-link tokens without sending mail. The access token and DB password are needed for the drift check. Fixture users are `e2e-*@sannidhi.test` and are created by the job. `prod` later holds only `BASE_URL` (and the bypass secret if one is used).

**Steps for Raja.** Each step that touches the dev Supabase project needs his OK, given here as the act of doing it or approving it.
1. **Vercel:** import `SannidhiDivinity/SannidhiDivinity`, framework Next.js, Node 24. In Settings → Git, set the Production Branch to `release` [Uncertain on the name], so that merges to `main` produce Preview deployments (dev) until the R1 release gate exists.
2. **Vercel env (Preview scope):** add the three `NEXT_PUBLIC_*` vars, with values from the dev project's Settings → API.
3. **Vercel → Deployment Protection:** keep Vercel Authentication on for previews, create the "Protection Bypass for Automation" secret, and copy it to GitHub (step 6).
4. **Dev Supabase → Auth (OK needed):** Site URL = the dev branch URL. Redirect URLs: `https://<project>-git-main-<team>.vercel.app/**` and `http://localhost:3000/**`. Email provider on with 6-digit OTP and 10-min expiry. Phone off. Both the Magic Link and Confirm signup templates set to the repo's `supabase/templates/magic-link.html` content.
5. **Dev Supabase → migration (OK needed):** after the PR is green, apply `20261220000100_identity.sql`, either by Raja running `supabase link --project-ref <ref> && supabase db push`, or by Claude after his explicit OK (the production-gate hook prompts).
6. **GitHub → Settings → Environments:** create `dev` with the vars and secrets above. Create `prod` (empty for now) with Raja as required reviewer. In branch protection on `main`, require the `ci-result` check.
7. **First admin:** Raja signs in once on dev, then runs `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run grant:admin -- --email <his email>`.
8. **One-time OK:** the nightly creates `e2e-*@sannidhi.test` users and writes audit rows in dev. Audit rows are append-only, so they accumulate (a few per night).

## 8. Proposed architecture changes (this feature holds the architecture lock)
1. **Auth:** `architecture.md` says "Auth (email + phone OTP)". Change it to "email OTP / magic link now. Phone OTP deferred until the SMS (DLT) provider is chosen", per intent decision 1.
2. **Env table:** dev = Vercel Preview of `main` with Vercel's production branch held back. The app never holds the service-role key, which is used only in scripts and CI.
3. **Release policy 2(a) wording conflict:** the policy says the nightly should "apply, then compare" migrations on dev. The constraint says dev is changed only with Raja's OK for each migration push. **Proposal:** the nightly **compares only** and fails on drift. Applying stays a gated manual step. Needs Raja's choice.
4. **Idempotency-Key:** accepted everywhere. A stored-key table (`idempotency_keys`) is introduced in 05, where non-idempotent writes appear. 01's writes are idempotent by construction.
5. **Next 16 `proxy.ts`** replaces `middleware.ts` (session refresh, coarse redirect, CSP nonce). It is never the access control.
6. **Toolchain pin:** TypeScript 6.0.x until the Next ESLint tooling supports 7.x.
7. **audit_log** is written by DB triggers (not app code) and `actor_id` has no FK. Record this as the pattern for future audited tables.
8. **Hosted e2e never sends email.** It uses `generateLink` (admin API). Local and CI read the OTP from the Supabase mail catcher.
Add to the decision log once approved.

## 9. Risks & areas of concern
| Risk | Impact | Mitigation |
|---|---|---|
| Supabase hosted built-in SMTP has low send limits (a few emails/hour) and is not for production | Real sign-ups fail under load | Fine for dev. A custom SMTP (e.g. Resend/SES) must be chosen before R1 prod. **Question for Raja** |
| CI ≤ 10 min: `supabase start` pulls several Docker images (1–3 min) | Metric 1 missed | Exclude unused services, use `db start` only for the db job, cache the Playwright browsers. If still slow, cache images via `docker save` [Uncertain] |
| Nonce CSP forces dynamic rendering | Slower `/`, matters more in 02 | Accept in 01 and revisit in 02 (hash-based CSP or static pages without inline scripts) |
| Next 16 / TS 6 / ESLint 10 version edges (`proxy.ts`, eslint-config-next flat config) | Build friction | Pinned versions; the builder verifies in step 1 and logs deviations |
| Which template a new user gets on first OTP (confirmation vs magic link) | Email shows a link but no code | Both templates are the same file. An e2e test checks that a first-time user receives a 6-digit code |
| Nightly writes to dev (fixtures, append-only audit rows) | dev audit log grows | Small volume. Tests use a dedicated grant-target user and assert on rows they created (by id), not on totals |
| Last-admin guard also blocks deleting the last admin's auth user | Account deletion request can't complete | Grant a second admin first. Documented |
| Vercel preview protection | Nightly gets 401 | Bypass secret header (step 3) |
| Role inference for placeholder sections (§1 matrix) | Wrong defaults | One map plus tests. Designer and Raja confirm |
| Service-role key in GitHub `dev` environment | Leak exposes dev fixture data | Environment-scoped secret, dev holds fixture data only, never in prod env, never in Vercel |

## 10. Out of scope
Phone OTP/SMS; addresses; catalogue, inventory, kits, cart, checkout, payments, priests and bookings (placeholders only); admin audit-log viewer beyond the last 20 role changes on `/admin/staff`; inviting users who have not signed in yet; user deletion and data-export UI; Tamil UI strings; staging/prod environments and the release record for R1 (Raja creates the projects later); Lighthouse/perf gating in CI; custom SMTP; stored idempotency keys; social login.

---

# Part B — UX flows & screens (designer)

## 1. Route map
| Route | Screen | Who can see it |
|---|---|---|
| `/` | Storefront home | everyone |
| `/sign-in` | Sign-in (step 1 email, step 2 code) | signed-out; signed-in users are redirected to `/` |
| `/auth/callback` | Magic-link landing (no UI beyond loading/error) | anyone holding a link |
| `/admin` | Admin shell + dashboard placeholder | any staff role |
| `/admin/<section>` | "Coming soon" placeholder per later section | roles in §5 table |
| `/admin/staff` | Staff & roles | store_admin only |
| `/admin/*` (not allowed) | No-permission page (HTTP 403) | signed-in without the role |
| any unknown | 404 page | everyone |
| runtime failure | Error page | everyone |

Signed-out visit to any `/admin/*` → redirect to `/sign-in?next=<path>`; after sign-in return to `next` (relative same-origin paths only, else `/`).

## 2. Shared components
Button, Input (+Select, Textarea), Card, Header, AccountMenu, AdminNav, Toast, ConfirmDialog, EmptyState, Badge — behaviour defined in ui-reference.md. All copy from the message catalogue.

Accessible names below are the contract for Playwright `getByRole` locators (tester uses these; builder must match them).

## 3. Storefront home `/`
**Purpose:** first impression of the brand; entry to sign-in; placeholder until catalogue (02).
**Entry points:** direct URL, logo link from any page, after sign-in/sign-out.

**Layout — mobile (360 px):**
1. Header (maroon-800, 56 px): wordmark "Sannidhi" (serif, ivory, link "Sannidhi home") left; right: "Sign in" link (signed out) or AccountMenu button (signed in). Nav "Menu" button opens a drawer with: Home, Poojas & kits (Coming soon badge), Book a priest (Coming soon badge). Landmark `<header>` + `<nav aria-label="Main">`.
2. Hero (ivory-50, gold kolam border decorative): h1 "Everything for your pooja, in one trusted place"; one line body; no CTA that goes nowhere — secondary CTA "Sign in to get updates" only when signed out.
3. "Catalogue coming soon" section: Card with EmptyState (deepam icon aria-hidden), h2 "Our catalogue is on its way", text "Pooja items, kits and priest booking are coming soon to Chennai."
4. Footer (ivory-100): store name, "© 2026 Sannidhi", links placeholders hidden until real pages exist (no dead links).

**Desktop (≥1024):** nav items inline in header (no drawer); hero two columns (text left, decorative motif right); content max 1200 px.

**States:**
| State | Behaviour |
|---|---|
| Empty | The page *is* the empty state (catalogue placeholder). |
| Loading | Server-rendered; no spinner. AccountMenu slot renders after session check without layout shift (reserve 44 px). |
| Error | Session lookup failure → render as signed out (never block the home page). Render failure → Error page. |
| Success | After sign-in: Toast "You're signed in." After sign-out: Toast "You've signed out." |
| No-permission | n/a (public). |
| Mobile | No horizontal scroll at 360 px; drawer full height, focus-trapped, Escape/close button returns focus to "Menu". |

## 4. Sign-in `/sign-in`
**Purpose:** passwordless email sign-in for customers and staff (same flow; access decided server-side).
**Entry points:** header "Sign in", hero CTA, redirect from `/admin/*`, expired session.

**Flow:**
1. Step 1 — h1 "Sign in or create an account". Input "Email address" (`type=email`, `autocomplete=email`, `inputmode=email`). Button "Send code". Helper: "We'll email you a 6-digit code and a sign-in link. No password needed."
2. Step 2 (same route, step change moves focus to the step-2 h1 "Check your email") — text "We sent a code to **a***@example.test**." Input "6-digit code" (single field, `inputmode=numeric`, `autocomplete=one-time-code`, `maxlength=6`, pattern digits; paste of a full code accepted; not six separate boxes). Button "Sign in". Secondary: "Resend code" (disabled with visible countdown "Resend in 45 s" while the server rate-limit window is open), "Use a different email" (back to step 1, email prefilled, focus on email).
3. Alternatively the user taps the link in the email → `/auth/callback` → signed in → redirect to `next` or `/`.
4. Success → redirect to `next` or `/`, Toast "You're signed in."

**Layout:** mobile — single column Card, full width minus 16 px gutters, wordmark above; buttons full width 48 px. Desktop — Card centred, max 420 px, on ivory-50 with decorative border.

**States:**
| State | Behaviour / copy |
|---|---|
| Empty | Step 1 with empty field; "Send code" enabled (validation on submit, not disabled-until-valid). |
| Loading | Pressed button shows spinner + "Sending…" / "Signing in…", `aria-busy=true`, disabled only itself; field stays readable. |
| Error: invalid email | Inline: "Enter an email address like name@example.com." Focus to field, `aria-invalid`. |
| Error: wrong code | Inline: "That code isn't right. Check the email and try again." Field kept, text selected. |
| Error: expired code | Inline: "That code has expired. Send a new code." with "Resend code" enabled. |
| Error: rate-limited | Form-level alert (`role=alert`): "Too many attempts. Please wait a minute, then try again." Resend shows countdown. |
| Error: network/server | Form-level alert: "Something went wrong on our side. Please try again." Retains input. |
| Error: magic link invalid/expired (`/auth/callback`) | Redirect to `/sign-in` with alert "That sign-in link has expired or was already used. Enter your email to get a new one." |
| Success | Resend success → Toast "New code sent." Sign-in success → redirect + Toast. |
| No-permission | n/a. Already signed in → redirect to `/`. |
| Mobile | Numeric keypad for code; inputs 16 px font (no zoom); keyboard does not hide the submit button (page scrolls). |

## 5. Account menu & sign-out (signed-in header)
**Purpose:** show who is signed in; reach admin (staff only); sign out.
**Entry:** header on every storefront page.
**Component:** AccountMenu — button with initial in a gold-400 circle + visually-hidden text, accessible name "Account menu", `aria-haspopup="menu"`, `aria-expanded`. Menu items: non-interactive "Signed in as <email>"; "Admin" link (only when the server says the user has any staff role); "Sign out".
**Behaviour:** Enter/Space/ArrowDown opens and focuses first item; arrows move; Escape closes and returns focus to the button; click outside closes. Mobile: menu opens as a full-width sheet under the header. Desktop: 240 px dropdown right-aligned.
**States:** loading (sign-out in progress: item shows "Signing out…"); error (sign-out fails: Toast error "Couldn't sign you out. Try again." — menu stays open); success (redirect `/`, Toast "You've signed out."; any `/admin` page in the back stack requires sign-in again).

## 6. Admin shell `/admin`
**Purpose:** role-aware workspace for staff; empty sections for later features.
**Entry:** AccountMenu "Admin"; direct URL; redirect after sign-in with `next=/admin…`.

**Layout — mobile (<1024):** top app bar (maroon-800): "Menu" button (opens AdminNav drawer), title of current section, AccountMenu. Content below. Drawer chosen over bottom nav because up to 7 role sections don't fit a 5-slot bar at 360 px. Drawer: focus-trapped, Escape and "Close menu" return focus to "Menu".
**Desktop (≥1024):** persistent 240 px sidebar (ivory-100) with wordmark + "Admin" label, nav list, "Back to store" link at bottom; content area max 1000 px.
**AdminNav** (`<nav aria-label="Admin">`, current item `aria-current="page"`, maroon-50 background + gold-400 left marker). Items shown **only** to roles listed (server-decided; hiding is not the control — each route is also server-guarded):

| Section | Route | Visible to | 01 content |
|---|---|---|---|
| Dashboard | `/admin` | all staff roles | placeholder |
| Catalogue | `/admin/catalogue` | store_admin, inventory_operator | Coming soon (02/03) |
| Inventory | `/admin/inventory` | store_admin, inventory_operator | Coming soon (03) |
| Poojas & kits | `/admin/kits` | store_admin | Coming soon (04) |
| Orders | `/admin/orders` | store_admin, fulfilment_operator | Coming soon (05/07) |
| Priest bookings | `/admin/bookings` | store_admin, priest_coordinator, prohithar | Coming soon (06) |
| Staff & roles | `/admin/staff` | store_admin | live in 01 |

(Architect to confirm the role → section matrix; it drives the role × route tests.)

**Dashboard placeholder:** h1 "Welcome, <email local-part>"; line "Your roles: " + role Badges; EmptyState "Tools for your role will appear here as they are built." **Coming-soon pages:** h1 section name + EmptyState with gold-700 "Coming soon" Badge and one line on what it will do.

**States:**
| State | Behaviour |
|---|---|
| Empty | Dashboard/sections show EmptyState as above. |
| Loading | Server-rendered; route transitions show a 2 px gold progress bar at top (static under reduced motion), content `aria-busy`. |
| Error | Role lookup fails → Error page (never fall back to showing admin). |
| Success | n/a beyond Toasts from child screens. |
| No-permission | Signed out → `/sign-in?next=`. Signed in, no staff role, or staff without this section's role → No-permission page (§8). |
| Mobile | Drawer nav; content single column; no horizontal scroll at 360 px. |

## 7. Staff & roles `/admin/staff` (store_admin)
**Purpose:** list staff and their roles; grant and revoke roles with an audit trail.
**Entry:** AdminNav "Staff & roles".

**Layout — mobile:** h1 "Staff & roles". Card "Grant a role": Input "Staff member's email", Select "Role" (options with plain names: Store admin, Inventory operator, Fulfilment operator, Priest coordinator, Prohithar (priest)), Button "Grant role" (full width). Below: h2 "Current staff (N)" and a list of Cards, one per person: email (+ display name if any), role Badges each with its own "Revoke <role> from <email>" button (visible text "Revoke", 44 px target), "Granted <date> by <email>" in ink-600.
**Desktop (≥1024):** grant form inline in one row (email · role · button). Staff list as a table: Email | Roles | Granted | Actions; one row per person-role pair so each Revoke button has its own row; caption "Current staff".

**Grant flow:** submit → server validates → success Toast "Granted Inventory operator to x@example.test." list updates, form clears, focus returns to the email field.
**Revoke flow:** "Revoke" → ConfirmDialog: title "Revoke Store admin from x@example.test?", body "They will lose access to these admin sections immediately.", Textarea "Reason (required)" helper "Saved in the audit log.", buttons "Cancel" and destructive "Revoke role"; on open, focus goes to the reason field. Empty/short reason (< 5 characters) → inline error "Enter a reason of at least 5 characters." Confirm → Toast "Revoked Store admin from x@example.test." Dialog closes, focus moves to the next row's Revoke button, or to the "Current staff" heading if none remain.

**States:**
| State | Behaviour / copy |
|---|---|
| Empty | Never fully empty (the viewer is a store_admin); if only the viewer: list shows them + note "You're the only staff member. Grant a role to add someone." |
| Loading | List: 3 skeleton cards (static under reduced motion) with `aria-busy`. Grant/Revoke buttons: inline spinner, disabled only while their own request runs. |
| Error: invalid email | Inline "Enter an email address like name@example.com." |
| Error: no account | Inline "No account uses this email yet. Ask them to sign in once at Sannidhi, then grant the role." |
| Error: already has role | Inline "x@example.test is already an Inventory operator." |
| Error: no role chosen | Inline on Select "Choose a role." |
| Error: last store admin | Revoke button for the only remaining store_admin role is replaced by text "Last store admin — can't be revoked" (server enforces too; if server refuses, dialog shows alert with same text). |
| Error: server/network | Form-level `role=alert` "Couldn't save the change. Nothing was changed. Try again." Dialog stays open, reason kept. |
| Success | Toasts above; list reflects change without full reload. |
| No-permission | Non-store_admin staff → No-permission page; link hidden from their nav. |
| Mobile | Cards; dialog becomes a bottom sheet full width, buttons stacked (destructive last), sheet scrolls if keyboard covers it. |

Self-revoke of a non-last store_admin role is allowed but dialog adds the line "You are revoking your own access."

## 8. No-permission page (HTTP 403)
**Purpose:** clear dead end for signed-in users lacking the role; leaks nothing about the section.
**Entry:** any `/admin/*` the user's roles don't allow.
**Layout:** storefront Header (or admin shell if the user is staff but lacks this section's role), centred EmptyState: h1 "You don't have access to this page", text "If you work at Sannidhi and need access, ask a store admin to give you a role.", Buttons "Go to store home" (primary) and, for staff, "Go to admin dashboard". Signed-in email shown ("Signed in as …") with "Sign out" ghost button, so a wrong account can be switched.
**States:** loading/empty n/a (static); error → Error page; mobile single column, full-width buttons.

## 9. 404 and error pages
**404:** storefront Header + EmptyState: h1 "We couldn't find that page", text "It may have moved, or the link may be wrong.", Button "Go to store home". Under `/admin/*` unknown paths for staff, show inside admin shell with "Go to admin dashboard". HTTP 404.
**Error (500/boundary):** h1 "Something went wrong", text "Please try again. If it keeps happening, contact the store.", Buttons "Try again" (re-renders the segment) and "Go to store home". Shows a short reference id (request id) in ink-600 for support; never stack traces. Header renders in minimal form if session lookup itself failed.
**States:** both static; mobile single column; focus starts on h1 on client-side transitions.

## 10. Accessibility acceptance criteria
Tested with Playwright (Chromium, viewports 360×740 and 1280×800) + `@axe-core/playwright` (tags wcag2a, wcag2aa, wcag21aa, wcag22aa).

- **A11Y-1 (axe clean):** Given each screen in §3–§9 in each listed state reachable by fixtures (signed out, customer, each staff role, dialog open, field errors shown), When axe runs at 360 px and 1280 px, Then there are 0 violations.
- **A11Y-2 (keyboard sign-in):** Given `/sign-in` signed out, When the user uses only Tab/Shift+Tab/Enter to type the email, submit, type the code and submit, Then they reach `/` signed in without a pointer, and focus order follows visual order (email → Send code; code → Sign in → Resend code → Use a different email).
- **A11Y-3 (step focus):** Given step 1 submitted successfully, When step 2 appears, Then focus is on the heading "Check your email" (or the code field) and the step change is announced.
- **A11Y-4 (keyboard role grant):** Given a store_admin on `/admin/staff`, When they use only the keyboard to fill "Staff member's email", choose "Role", activate "Grant role", then Tab to a "Revoke" button, open it, type a reason and activate "Revoke role", Then both changes succeed and appear in the list.
- **A11Y-5 (labels):** Given any form field, When queried by `getByLabel`, Then it resolves by its visible label text (Email address, 6-digit code, Staff member's email, Role, Reason (required)); every icon-only button has an accessible name (Menu, Close menu, Account menu).
- **A11Y-6 (dialog focus):** Given the revoke ConfirmDialog, When it opens, Then focus is inside it (reason field), Tab cycles within it, the page behind is inert, and When it closes via Cancel or Escape, Then focus returns to the Revoke button that opened it; after a confirmed revoke, focus moves to the next Revoke button or the "Current staff" heading.
- **A11Y-7 (menus/drawers focus):** Given AccountMenu or a nav drawer is open, When Escape is pressed, Then it closes and focus returns to its trigger button, which has `aria-expanded="false"`.
- **A11Y-8 (focus visible):** Given any interactive element, When it receives keyboard focus, Then a visible outline ≥ 2 px is rendered (computed `outline-style` not `none` and width ≥ 2px) with ≥ 3:1 contrast against its surroundings.
- **A11Y-9 (contrast):** Given the token pairs in ui-reference.md, When axe `color-contrast` runs on every screen, Then no text below 4.5:1 (3:1 for ≥ 24 px/18.66 px bold) and no input border below 3:1; gold-500 never appears as text colour on ivory (unit check of token usage).
- **A11Y-10 (error announcements):** Given a field error (invalid email, wrong code, expired code, reason missing), When submitted, Then the field has `aria-invalid="true"`, the error text is linked by `aria-describedby`, and focus moves to the first invalid field; Given a form-level error (rate-limited, server error), Then it renders in an element with `role="alert"`.
- **A11Y-11 (success announcements):** Given a successful sign-in, sign-out, resend, grant or revoke, When it completes, Then the message appears in a `role="status"` (`aria-live="polite"`) region; success toasts stay ≥ 5 s and pause on hover/focus; error toasts stay until dismissed.
- **A11Y-12 (touch targets):** Given the 360 px viewport, When each visible button, link in nav/menus, and form control is measured, Then its bounding box is ≥ 44 × 44 px (inline text links in paragraphs exempt).
- **A11Y-13 (reflow, 360 px):** Given each screen at 360 × 740, When rendered, Then `document.documentElement.scrollWidth <= 360` (no horizontal scroll) and no content is clipped; at 200 % text zoom on 1280 px the same holds.
- **A11Y-14 (reduced motion):** Given `reducedMotion: 'reduce'` in the Playwright context, When drawers, dialogs, toasts and loading indicators appear, Then computed `transition-duration` and `animation-duration` are 0s (or ≤ 0.01s) and loading shows text "Loading…".
- **A11Y-15 (landmarks & headings):** Given any screen, When inspected, Then it has exactly one `h1`, one `main`, a `header`, named `nav` landmarks ("Main", or "Admin"), and a "Skip to content" link as the first focusable element that moves focus to `main`.
- **A11Y-16 (language & title):** Given any screen, Then `<html lang="en">` is set and `document.title` is unique per screen in the form "<Screen> · Sannidhi".
- **A11Y-17 (code input):** Given step 2 of sign-in, Then the code field has `inputmode="numeric"` and `autocomplete="one-time-code"`, and pasting "123456" fills it completely.

## 11. Notes for other roles
- Architect: confirm the role → section matrix (§6), the "no account yet" grant rule (§7, implies grant targets existing auth users only), last-store-admin protection, the 5-char reason minimum, and that one Supabase email template carries both the code and the magic link.
- Tester: fixture users per role on `.test` emails; use the accessible names above as locators.

---

# Part C — Test strategy (tester)
Inputs: intent.md, spec-architect.md (AC-1…AC-37), spec-designer.md (A11Y-1…A11Y-17), architecture.md (Release & regression policy, test paths).
All files below are on tester-owned paths. Builder never edits them. Levels: **U** = Vitest (`npm run test`), **DB** = pgTAP (`npm run test:db`, `supabase test db`), **E** = Playwright + `@axe-core/playwright` (`npm run test:e2e`).
Tags: `@smoke` (read-only, prod-safe) · `@local-mail` (submits the email form, needs Mailpit, skipped on hosted) · `@local-only` (needs to control every store_admin, skipped on hosted). Regr = joins the regression suite. Smoke = safe against prod (read-only, no fixture users).

## 1. Traceability: AC / A11Y → test
| ID | Level | Planned test file(s) | Regr | Smoke |
|---|---|---|---|---|
| AC-1 | U + E | tests/unit/auth/sign-in-actions.test.ts (same response, known vs unknown email) · e2e/auth/sign-in-otp.spec.ts `@local-mail` | y | n |
| AC-2 | E | e2e/auth/sign-in-otp.spec.ts (both projects incl. mobile-360) | y | n |
| AC-3 | E | e2e/auth/magic-link.spec.ts (same context → `next`; fresh context → `/`) | y | n |
| AC-4 | U + E | tests/unit/auth/sign-in-actions.test.ts (malformed → no client call; rate-limit → `RATE_LIMITED`) · e2e/auth/sign-in-otp.spec.ts (wrong code) | y | n |
| AC-5 | U + E | tests/unit/lib/safe-next.test.ts (table of hostile values) · e2e/auth/open-redirect.spec.ts | y | n |
| AC-6 | E | e2e/auth/sign-out.spec.ts (cookies gone, `/admin` → `/sign-in?next=%2Fadmin`) | y | n |
| AC-7 | DB | supabase/tests/02_profiles.test.sql (insert auth.users → 1 profile, locale `en`, 0 roles) | y | n |
| AC-8 | DB | supabase/tests/02_profiles.test.sql (column grants, other user = 0 rows) | y | n |
| AC-9 | DB | supabase/tests/02_profiles.test.sql | y | n |
| AC-10 | U + E | tests/unit/api/staff-roles-route.test.ts (401) · e2e/admin/role-matrix.spec.ts (anon pages, 307) · e2e/smoke/smoke.spec.ts (`/admin` only) | y | y (anon `/admin` redirect only) |
| AC-11 | E | e2e/admin/role-matrix.spec.ts (customer row) | y | n |
| AC-12 | U + E | tests/unit/lib/permissions.test.ts (`SECTION_ROLES` = matrix) · e2e/admin/role-matrix.spec.ts + e2e/api/staff-roles.spec.ts | y | n |
| AC-13 | E | e2e/admin/role-revoked-live.spec.ts (revoke via service client mid-session → next request 403) | y | n |
| AC-14 | U | tests/unit/api/staff-roles-route.test.ts, tests/unit/admin/pages-require-role.test.ts (handlers/pages imported directly, Supabase client mocked so the real `requireRole` runs) | y | n |
| AC-15 | E | e2e/admin/staff-roles.spec.ts | y | n |
| AC-16 | U + DB + E | tests/unit/server/staff-roles-service.test.ts (email trim/case) · supabase/tests/04_audit_log.test.sql (audit row shape) · e2e/api/staff-roles.spec.ts (201) | y | n |
| AC-17 | U + E | tests/unit/server/staff-roles-service.test.ts · e2e/api/staff-roles.spec.ts (404, no audit row by subject) | y | n |
| AC-18 | U + E | staff-roles-service.test.ts · e2e/api/staff-roles.spec.ts (200, audit count unchanged) | y | n |
| AC-19 | U | tests/unit/validation/staff-roles.test.ts, tests/unit/api/staff-roles-route.test.ts | y | n |
| AC-20 | DB + E | supabase/tests/04_audit_log.test.sql · e2e/api/staff-roles.spec.ts (204, 404 twice) | y | n |
| AC-21 | DB + E | supabase/tests/06_last_admin.test.sql (single session) · e2e/api/last-admin-concurrency.spec.ts `@local-only` (two parallel DELETEs, exactly one 409) | y | n |
| AC-22 | DB + E | supabase/tests/03_staff_roles_rls.test.sql (each principal × insert/update/delete/select) · e2e/api/staff-roles.spec.ts (403 matrix) | y | n |
| AC-23 | DB | supabase/tests/04_audit_log.test.sql (update/delete/truncate for anon, authenticated, every role, service_role; direct insert refused) | y | n |
| AC-24 | DB | supabase/tests/04_audit_log.test.sql | y | n |
| AC-25 | DB | supabase/tests/07_anon_privileges.test.sql | y | n |
| AC-26 | DB | supabase/tests/05_functions.test.sql (`has_role`/`is_staff` per caller; definer + `search_path=''` from `pg_proc`; anon lacks execute) | y | n |
| AC-27 | DB | supabase/tests/01_schema.test.sql (columns on every public table, generic loop; `updated_at` bump) | y | n |
| AC-28 | U + DB | tests/unit/scripts/grant-store-admin.test.ts (prompt, `--yes`, re-run no-op, URL printed) · supabase/tests/04_audit_log.test.sql (service_role → `actor_id null`, `source='service_role'`) | y | n |
| AC-29 | U | tests/unit/scripts/grant-store-admin.test.ts (exit 1 cases; stdout/stderr never contains the key) | y | n |
| AC-30 | U + manual | tests/unit/ci/workflows.test.ts (parse ci.yml: jobs, `needs`, no secrets in db/e2e, timeouts) · wall-clock from first PR run | y | n |
| AC-31 | U + manual | tests/unit/ci/workflows.test.ts (`if: always()`, `retention-days: 90`, paths) · artifact present on first PR | y | n |
| AC-32 | U + manual | tests/unit/ci/workflows.test.ts (path filter) · one docs-only PR run as evidence | y | n |
| AC-33 | U + manual | tests/unit/ci/workflows.test.ts (prod job greps `@smoke`, no service-role secret in prod env refs, concurrency) · one `workflow_dispatch` dev run | y | n |
| AC-34 | E | e2e/smoke/smoke.spec.ts `@smoke` | y | **y** |
| AC-35 | manual + E | release checklist + `regression.yml target=dev` run evidence; smoke asserts health `version` = expected sha when `EXPECTED_SHA` set | y | y (smoke part) |
| AC-36 | U + CI | tests/unit/scripts/check-client-bundle.test.ts (fixture dirs tests/fixtures/bundle/{clean,leaky}) · `check:bundle` step on real build | y | n |
| AC-37 | E | e2e/a11y/axe.spec.ts + e2e/a11y/keyboard.spec.ts | y | partial (anon `/`, `/sign-in` axe only) |
| A11Y-1 | E | e2e/a11y/axe.spec.ts (every screen × state × both projects; dialog-open and field-error states) | y | partial |
| A11Y-2 | E | e2e/a11y/keyboard.spec.ts `@local-mail` (keyboard-only sign-in) | y | n |
| A11Y-3 | E | e2e/a11y/keyboard.spec.ts | y | n |
| A11Y-4 | E | e2e/a11y/keyboard.spec.ts (grant + revoke on grant-target) | y | n |
| A11Y-5 | E | e2e/a11y/labels.spec.ts (`getByLabel`/`getByRole` names) | y | y (anon screens) |
| A11Y-6 | E | e2e/a11y/focus.spec.ts (dialog trap, inert, return focus) | y | n |
| A11Y-7 | E | e2e/a11y/focus.spec.ts (AccountMenu, Main and Admin drawers) | y | n |
| A11Y-8 | E | e2e/a11y/focus.spec.ts (computed outline ≥ 2 px; 3:1 contrast see gaps) | y | n |
| A11Y-9 | E + U | axe `color-contrast` in axe.spec.ts · tests/unit/styles/tokens.test.ts (gold-500 never a text colour on ivory) | y | n |
| A11Y-10 | E | e2e/a11y/errors.spec.ts (`aria-invalid`, `aria-describedby`, focus, `role=alert`) | y | n |
| A11Y-11 | E + U | e2e/a11y/errors.spec.ts (`role=status`) · tests/unit/components/toast.test.tsx (≥ 5 s, pause on hover/focus, errors persist; fake timers) | y | n |
| A11Y-12 | E | e2e/a11y/layout.spec.ts (bounding boxes ≥ 44 × 44 at 360 px) | y | y (anon screens) |
| A11Y-13 | E | e2e/a11y/layout.spec.ts (`scrollWidth <= 360`; 200 % text see gaps) | y | y (anon screens) |
| A11Y-14 | E | e2e/a11y/motion.spec.ts (`reducedMotion: 'reduce'`) | y | n |
| A11Y-15 | E | e2e/a11y/landmarks.spec.ts (one h1/main, named navs, skip link first) | y | y (anon screens) |
| A11Y-16 | E | e2e/a11y/landmarks.spec.ts (`lang`, unique titles) | y | y (anon screens) |
| A11Y-17 | E | e2e/a11y/keyboard.spec.ts (attributes + clipboard paste) | y | n |
Also (not an AC): tests/hooks/production-gate.test.ts spawns `.claude/hooks/production-gate.sh` with sample commands (deny/ask/allow).

## 2. Role × protected-route matrix
- One source table in `e2e/helpers/role-matrix.ts` copies AC-12 literally (route, method, principal → expected `200 | 403 | 307→/sign-in?next= | 401`). It is **not** imported from `src/lib/auth/permissions.ts`, so a wrong map cannot make its own test pass. `tests/unit/lib/permissions.test.ts` asserts the same table against `SECTION_ROLES`/`visibleSections`.
- `role-matrix.spec.ts` generates one test per cell (7 principals × 7 pages + 7 × 3 API ops = 70 cases) with `test.describe.parallel`, each using that role's `storageState`. Pages: assert status, the h1, absence of section content on 403, and that the Admin nav lists exactly the allowed sections. API: status and `error.code`. Runs on the `desktop` project only (access is viewport-independent; keeps CI ≤ 10 min); the nav assertion also runs once at 360 px via the drawer.
- Because the proxy only redirects anon, every signed-in denied cell proves the page/layout-level `requireRole` (AC-14 at e2e level). Unit tests cover the handlers without the proxy.
- DB side: `03_staff_roles_rls.test.sql` and `04_audit_log.test.sql` loop over the same principals with `set local role authenticated` + `set local request.jwt.claims` (and `anon`, `service_role`), asserting `throws_ok`/`is(count, 0)` for each operation. A `tests.as(principal)` helper lives in `supabase/tests/00_helpers.test.sql`.
- Coverage check: a final test asserts the generated case count equals routes × principals, so a new route without a row fails.

## 3. Smoke suite (`@smoke`, read-only, prod-safe)
`e2e/smoke/smoke.spec.ts`, no sign-in, no fixture users, no service-role key, GET requests only:
1. `/` → 200, wordmark "Sannidhi" and the h1 visible.
2. `/api/v1/health` → 200 `{status:"ok", db:"ok"}`, `version` non-empty (equals `EXPECTED_SHA` when set).
3. `/admin` anonymous → redirect to `/sign-in?next=%2Fadmin`; `/sign-in` renders step 1 (no submit).
4. Headers on `/` and `/sign-in`: CSP with a nonce, `frame-ancestors 'none'`, no `unsafe-eval` in prod; HSTS, nosniff, Referrer-Policy, X-Frame-Options DENY, Permissions-Policy (NFR-S4). Inline `<script>` tags carry the response nonce.
5. No console errors, page errors or CSP violation reports while loading `/` and `/sign-in`.
6. Light a11y: axe on `/` and `/sign-in` step 1 (serious/critical = 0).
The prod job refuses to run without `--grep @smoke` (AC-33). Any test that signs in or writes must never carry `@smoke`; `tests/unit/ci/smoke-tags.test.ts` greps `e2e/**` and fails if a `@smoke` test uses a role fixture, `request.post/delete`, or the service client.

## 4. Fixtures and test-data hygiene
- **Users:** `e2e-customer`, `e2e-store-admin`, `e2e-inventory`, `e2e-fulfilment`, `e2e-priest-coord`, `e2e-prohithar`, `e2e-grant-target-<n>` (one per Playwright worker, proposed, see §6) — all `@sannidhi.test`, made-up display names. Defined once in `tests/fixtures/users.ts`.
- **Reset at run start** (`e2e/global-setup.ts`, service-role client from `tests/fixtures/admin-client.ts`): create-or-update each user via `auth.admin.createUser({email_confirm:true})` (idempotent); set display_name/locale back to baseline; make each fixture's `staff_roles` exactly its baseline (grant-targets: none). Then sign each user in via `generateLink` → `/auth/confirm` and save `storageState` to `test-results/.auth/<role>.json` (gitignored). Writing specs assert on rows they created (by id or subject), never totals.
- **OTP source:** local/CI `E2E_OTP_SOURCE=mailpit` — `tests/fixtures/mailpit.ts` deletes the address's messages before the request, then polls the Mailpit API for a message to that address newer than the request and extracts `\b\d{6}\b` and the `/auth/confirm` link. Hosted dev/staging `E2E_OTP_SOURCE=admin-api` — never submits the email form (`@local-mail` specs are skipped); uses `auth.admin.generateLink({type:'magiclink'})`, which sends no mail.
- **Keys:** the service-role key exists only in the test harness and the GitHub `dev`/`staging` environment secrets (local/CI use the local demo key from `supabase status`). It is never in Vercel, `src/**`, or the prod environment.
- **No real personal data:** no real names, phones, addresses or payment data in fixtures, seeds or snapshots. `tests/unit/fixtures/hygiene.test.ts` fails if any email under `tests/fixtures/**`, `e2e/**` or `supabase/tests/**` is not `@sannidhi.test`/`@example.test`.
- **Dev purge** (manual, only with Raja's OK): `tsx tests/fixtures/purge-dev.ts --env-file .env.dev --yes` lists then deletes `e2e-*@sannidhi.test` auth users (cascades profiles and staff_roles). It refuses if the URL matches the prod ref.
- ⚠ **Flag — audit rows accumulate on dev.** `audit_log` is append-only (truncate blocked), so each nightly leaves grant/revoke rows (≈ 2–6 per run, plus revokes on purge). Rows hold ids + role only (no PII), and `actor_id` has no FK so they outlive purged users. Needs Raja's one-time OK (architect §7 step 8); there is no clean-up path short of a migration.

## 5. CI evidence
- Vitest: `--reporter=junit` → `test-results/unit/junit.xml`.
- pgTAP: `supabase test db | tee test-results/db/pgtap.tap`, then convert TAP → `test-results/db/junit.xml` (e.g. `tap-junit`, done in `scripts/regression-summary.ts` or a step). Requirement on the builder: the db job must yield JUnit, not only TAP.
- Playwright: `junit` → `test-results/e2e/junit.xml`, `json` → `test-results/e2e/results.json`, `html` → `playwright-report/`; `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`; axe results attached per test as JSON.
- `regression-summary.ts` merges these into `test-results/summary.json` + job-summary table; every job uploads `test-results/` and `playwright-report/` with `if: always()`, 90 days (AC-31). The PR's AC → test → result table is generated from JUnit test names, so every test title starts with its id (e.g. `AC-21 concurrent revokes …`).

## 6. Gaps, ambiguities and untestable items (for planner / architect)
1. **AC-21 concurrency** can't be proven in pgTAP (one session, rolled back). Covered by an e2e API test with two parallel DELETEs, `@local-only`: on hosted dev Raja's own store_admin always exists, so "last admin" is unreachable there.
2. **AC-4 wrong vs expired:** Supabase `verifyOtp` returns one error for both, so the designer's two messages can't be told apart. Expiry also can't be reached in a test without waiting 10 min. Proposal: one message (architect's), tested only with a wrong code.
3. **AC-4 rate limit** is unit-only (error mapping); local `max_frequency=1s` makes it impractical in e2e. Designer's "Resend in 45 s" countdown has no stated source of truth — needs a value the test can assert.
4. **AC-30/32/33/35** are workflow/deploy behaviour: statically checked by YAML unit tests, proven by one recorded run each (manual evidence). AC-33 "notify on scheduled failure" can't be triggered without a real failing nightly — verify once by dispatch with a forced failure input, or accept inspection.
5. **A11Y-8** 3:1 focus-outline contrast and **A11Y-13** 200 % text zoom aren't reliably automatable in Chromium; tests assert outline width/style and simulate zoom via root `font-size: 200%`. Contrast of focus ring → manual checklist item.
6. **Regression scope:** policy says regression = unit + DB + e2e, but architect §6.6 `regression.yml` runs only e2e/smoke/drift/hosted checks. Proposal: regression runs also run `quality` unit and `db` pgTAP (ephemeral stack) so release evidence holds all three suites.
7. **Grant-target sharing:** one `e2e-grant-target` forces serial writing specs. Proposed one grant-target per worker.
8. **AC-14 pages:** "each page calls requireRole" is checked by rendering page modules with a mocked client in Vitest; server-component rendering under Vitest may need `next/navigation` mocks — builder must keep pages thin enough for that.
9. **AC-34 vs task:** "no console errors" is not in AC-34; added to smoke here — architect to add it to the AC.

## 7. Conflicts between architect and designer fragments
- **Magic-link route:** architect `/auth/confirm` · designer `/auth/callback`.
- **Admin sections:** architect has `/admin/priests` (SA, PC) and no kits; designer has `/admin/kits` (SA only) and no priests; designer names `/admin/bookings` "Priest bookings". The matrix test needs one list.
- **Revoke reason:** designer requires a reason (≥ 5 chars, "Saved in the audit log"); architect's DELETE takes no body and the audit trigger stores only role + source.
- **Duplicate grant:** architect returns 200 idempotent (AC-18); designer shows an inline error "already is …". Decide whether the UI shows success or an error on `created=false`.
- **Copy:** AC-17 "No account with that email. Ask them to sign in once first." vs designer "No account uses this email yet. Ask them to sign in once at Sannidhi, then grant the role."; AC-4 single message vs designer's two. Tests assert one string per case, from `en.ts`.
- **axe threshold:** AC-37 "no serious or critical" vs A11Y-1 "0 violations". Tests will use 0 violations (stricter) unless told otherwise.
- **Signed-in on `/sign-in`:** designer redirects to `/`; no architect AC. Tested as designer states.

## Summary
All 54 ids mapped (37 AC + 17 A11Y). 32 ACs are fully automated (U/DB/E); AC-30–33 and AC-35 are partly automated and partly proven by recorded runs. All join regression; smoke = AC-34, the AC-35 health check, and anon-only a11y checks.
Role × route coverage is a literal 70-case e2e table plus per-principal pgTAP RLS loops, independent of `permissions.ts`.
Open: 7 designer/architect conflicts (§7) and 9 gaps (§6) — most urgent are the auth route name, the section list, and the revoke reason.
