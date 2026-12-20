# Architecture: Sannidhi
Status: approved · Updated: 2026-12-20

## Stack
- Next.js (App Router) + TypeScript: one modular monolith; storefront, admin and /api/v1 share one domain services layer.
- Supabase: Postgres (constraints and functions enforce stock and booking rules), Auth (email + phone OTP), Storage (product images).
- Tailwind CSS with brand tokens: maroon, gold, ivory; serif headings, sans body.
- Zod for request validation. Vitest + React Testing Library (unit), pgTAP via Supabase CLI (DB/RLS), Playwright (e2e).
- GitHub Actions (CI), Vercel (hosting). Razorpay (payments, from feature 05).

## Core entities
Six groups, per the build plan: identity (profiles, staff_roles, addresses, audit_log), catalogue and inventory (categories → products → product_variants → inventory_levels, stock_movements, stock_reservations), poojas and kits (poojas → kits → kit_tiers → kit_tier_components → product_variants), orders and payments, priests and bookings. A kit never holds stock; it is a recipe of variants. Each feature adds only the tables it needs.

## Auth & permissions model
Customers: Supabase Auth, one profiles row each. Staff: staff_roles(user_id, role), role ∈ store_admin, inventory_operator, fulfilment_operator, priest_coordinator, prohithar. Row Level Security on every table; staff checks go through a SECURITY DEFINER function has_role(role). Admin pages are server-checked; hiding a link is never the control.

## Cross-cutting rules
- Money as integer paise (bigint). Every table: id uuid, created_at, updated_at; admin-editable tables also is_active, updated_by.
- Stock: CHECK (reserved <= on_hand AND reserved >= 0) plus row locks in the reserve function. Every stock change writes a stock_movements row.
- Errors: { error: { code, message, details? } }. Writes accept Idempotency-Key.
- Accessibility: WCAG 2.2 AA; 360 px minimum width.
- Secrets only in env vars; service-role key never reaches the browser.

## External integrations
Supabase (now). Razorpay, SMS provider (DLT), courier (Shiprocket) in later features.

## Environments & deploy
- local: Supabase CLI stack + next dev.
- dev: Supabase project created by Raja (2026-12-20) + Vercel preview; fixture data only. Claude never changes it without Raja's OK.
- staging: separate Supabase project + Vercel; required before the R1 prod release. Not created yet; Raja creates it before R1.
- prod: real customer data lives only here. Reached only through the release gate.
- Code reaches prod only via merge to main → staging → release gate → promote.

## Release & regression policy (every release)
Regression = the whole suite (unit, DB/security, e2e). Tests accumulate; never edited to pass.
1. Every PR: full suite in CI; merge only when green; the PR carries the AC → test → result table. Lint/typecheck/unit/build, DB tests and e2e run as parallel jobs; each DB/e2e job gets its own ephemeral Supabase stack built only from the migration files, so PR CI needs no shared database and no secrets.
2. Nightly: full suite against dev, failure notifies the owner. It also checks (a) dev has every migration (apply, then compare live objects with the files), (b) catalogue query speed on seeded realistic volume, (c) hosted-only behaviour (auth settings, storage policies, real latency). Docs-only skip: changes only under sdlc/** or *.md run a "what changed" job and skip the suites; a code PR's last commit must have a full green run.
3. Every release: (a) main green · (b) regression passes against staging's deployed URL · (c) manual checklist signed off on staging · (d) owner approval. Prod after deploy: smoke tests only; no data-writing tests ever run against prod.
4. Evidence: every run uploads JUnit/JSON/HTML results (90-day retention). Each release commits sdlc/releases/<Rn>.md and copies summaries to sdlc/releases/<Rn>/evidence/.
Release sign-off: Raja · Evidence retention: 90 days · Regulated data never in fixtures: real customer names, phone numbers, addresses, payment data.
Test paths (tester/builder boundary): **/*.test.ts(x), tests/**, e2e/**, supabase/tests/**, tests/fixtures/**.

## Decision log
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-12-20 | Admin configures all product, kit and pricing data | Raja | all |
| 2026-12-20 | Kit tier pricing mode per tier: fixed or calculated (± discount) | Raja | 04 |
| 2026-12-20 | Priest decline: admin can refund or offer another priest | Raja | 06 |
| 2026-12-20 | All SDLC roles run on Opus 5.5 | Skill default | all |
| 2026-12-20 | Supabase + Vercel; dev project exists, staging/prod later | Raja | all |
| 2026-12-20 | Raja signs off releases; evidence kept 90 days | Raja | all |
| 2026-12-20 | Review capacity ~6 h/day: up to 3 features in parallel after 01 ships | Raja | all |
| 2026-12-20 | Schema built per feature, not all ~30 tables up front | Untested tables for undecided features (cart, COD, bookings) would be guesses that later migrations must undo | all |
