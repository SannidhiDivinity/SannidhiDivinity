# Architecture: Sannidhi
Status: approved · Updated: 2026-12-23

## Stack
- Next.js (App Router) + TypeScript: one modular monolith; storefront, admin and /api/v1 share one domain services layer.
- Supabase: Postgres (constraints and functions enforce stock and booking rules), Auth (email OTP/magic link; phone OTP when an SMS provider is chosen), Storage (product images).
- Tailwind CSS with brand tokens: maroon, gold, ivory; serif headings, sans body.
- Zod for request validation. Vitest + React Testing Library (unit), pgTAP via Supabase CLI (DB/RLS), Playwright (e2e).
- GitHub Actions (CI), Vercel (hosting). Razorpay (payments, from feature 05b).

## Core entities
Six groups, per the build plan: identity (profiles, staff_roles, addresses, audit_log), catalogue and inventory (categories → products → product_variants → inventory_levels, stock_movements, stock_reservations), poojas and kits (poojas → kits → kit_tiers → kit_tier_components → product_variants), orders and payments, priests and bookings. A kit never holds stock; it is a recipe of variants. Each feature adds only the tables it needs.

## Auth & permissions model
Customers: Supabase Auth, one profiles row each. Staff: staff_roles(user_id, role), role ∈ store_admin, inventory_operator, fulfilment_operator, priest_coordinator, prohithar. Row Level Security on every table; anon gets no table privileges on catalogue or stock tables (public reads go through SECURITY DEFINER read functions only); staff checks go through a SECURITY DEFINER function has_role(role). Admin pages are server-checked; hiding a link is never the control.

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
2. Nightly: full suite against dev, failure notifies the owner. It also checks (a) dev has every migration (compare live objects with the files and fail on drift; applying a migration to dev is a manual step Raja approves), (b) catalogue query speed on seeded realistic volume, (c) hosted-only behaviour (auth settings, storage policies, real latency). Hosted runs never write growing data: data-writing tests (`@writes`) run only on ephemeral databases; hosted runs use a fixed fixture user per role, sign out, and fail if any table grew. Docs-only skip: changes only under sdlc/** or *.md run a "what changed" job and skip the suites; a code PR's last commit must have a full green run.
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
| 2026-12-20 | Brand name is Sannidhi | Raja | all |
| 2026-12-20 | Phone OTP deferred until an SMS provider (DLT) is chosen; email sign-in only | Raja | 01 |
| 2026-12-20 | Nightly compares migrations on dev, never applies them | Dev changes need Raja OK | 01 |
| 2026-12-20 | Zero-growth hosted test data (@writes only on ephemeral DBs) | Raja: dev DB must not grow | 01 |
| 2026-12-21 | Internal `private` schema for helpers; public catalogue reads only via SECURITY DEFINER read functions that never expose stock counts | Security; principle 2 | 02 |
| 2026-12-21 | Stock changes only via locked functions (reserve/release/receive) with an append-only ledger; direct updates blocked | No overselling | 02 |
| 2026-12-21 | Catalogue rows are deactivated, never deleted; new rows start inactive | History and frozen prices | 02 |
| 2026-12-21 | Catalogue edits store_admin only; inventory_operator edits stock only (03) | Raja | 02/03 |
| 2026-12-21 | Product images in public Storage bucket `product-images`; test fixtures are committed SVGs | Zero growth, no Storage in CI | 02 |
| 2026-12-21 | Catalogue speed gate (≤300 ms p95) runs on a throwaway DB with a 5k-variant seed; hosted nightly only records latency | Zero growth on dev | 02 |
| 2026-12-21 | Public catalogue GETs CDN-cacheable 60 s; checkout always re-checks stock in Postgres | Speed without overselling | 02 |
| 2026-12-21 | Search = Postgres pg_trgm + prefix; revisit above ~20k variants | Raja | 02 |
| 2026-12-21 | Prices are tax-inclusive ("Inclusive of all taxes"); low-stock default 5 | Raja | 02 |
| 2026-12-21 | Raw catalogue tables readable only by catalogue staff (store_admin, inventory_operator) and service_role; anon has no table grant, other signed-in users see 0 rows; public reads only via the definer read functions | Review finding: the anon key exposed low_stock_threshold and staff UUIDs through PostgREST; Raja approved the fix | 02 |
| 2026-12-22 | Migrations grant API-role privileges explicitly; never rely on Supabase default privileges (revoke all, then grant per role per object; default privileges in public revoked so local/CI fail closed like hosted dev) | Hosted dev applies no default privileges: service_role had no grant on 7 tables, breaking scripts, fixtures and nightly; CI's defaults hid it | 03 (hotfix) |
| 2026-12-22 | No cash on delivery at launch; online payment only | Raja: refused parcels cost shipping both ways and perishables can't be resold | 05 |
| 2026-12-22 | Stock held 15 min during checkout; a requested priest held 24 h; both admin-configurable | Raja | 05/06 |
| 2026-12-22 | Priest booking advance is a percentage of the fee, default 25%, admin-configurable | Raja; fits small and large poojas | 06 |
| 2026-12-22 | Customer declines the offered alternative priest → full refund, no fee | Raja: the cancellation started on the store's side | 06 |
| 2026-12-22 | Delivery area at launch is Chennai only (flowers included); delivery areas are admin-configurable data, not code. Exact pincode list still open for the 05 spec | Raja | 05 |
| 2026-12-22 | Notifications email only at launch; SMS (needs DLT registration) and WhatsApp later | Raja | 05/06/07 |
| 2026-12-22 | Wishlist and star ratings out of the first release | Raja | later |
| 2026-12-22 | Stock adjust via locked definer `adjust_stock` with a fixed reason code (`stock_movements.reason_code`, direction rules in a CHECK) and a stale-count token; never below reserved, refused not clamped | Principle 2; shrinkage reportable | 03b |
| 2026-12-22 | A new enum value ships in its own migration, before any migration that uses it | Postgres cannot use a new enum value in the transaction that adds it | 03b |
| 2026-12-22 | Stock history and low-stock lists through definer reads gated on catalogue staff; staff emails shown only on receive/adjust rows | IO cannot read profiles; customer identities must never surface | 03b |
| 2026-12-22 | Bulk price changes: SA only, ≤ 500 variants per batch, computed and rounded (whole rupees, half up) in Postgres, preview then apply with per-row stale check, all or nothing | Raja Q3/Q4; one source of truth for money maths | 03b |
| 2026-12-22 | Batch edits mark their audit entries with `details.batch_id` / `batch_rule` via a transaction-local setting; no batches table | Traceable bulk edits without changing the audit table | 03b |
| 2026-12-23 | Dev migrations are applied by a manual, dev-only GitHub workflow (`apply-dev-migrations.yml`): started by hand from main, `dev` environment only, exact versions named per run, read-only pre/post checks (row counts unchanged, ledger drift 0, feature `dev-checks/*.sql`, types match), evidence kept 90 days. Each run still needs Raja's OK; nightly stays compare-only | No local copy linked to dev; GitHub already holds the dev keys; repeatable and logged | 03b |
| 2026-12-23 | Kit price, availability and price check computed by one Postgres quote function (`private.kit_tier_quotes`), used by storefront, admin, preview, guards and (05) checkout; calculated prices round once to whole rupees, half up, never above the items total | One source of truth for kit money; no TypeScript maths | 04a |
| 2026-12-23 | A kit tier is sellable only when every included item's variant and product are active and its price is ₹1–MRP total; optional extras never gate; availability = min ⌊available ÷ qty⌋ | Q3 (a); never sell above MRP; matches `reserve_stock` | 04a |
| 2026-12-23 | Tier details, pricing and recipe saved in one definer call with a token and the prices the admin saw (variants locked FOR SHARE); fixed price above MRP total refused at save, later drift flagged, product edits never blocked | No lost updates; principle 1 | 04a |
| 2026-12-23 | Store-wide settings in one `store_settings` row (typed columns added per feature: kit price-check limit now, hold times in 05/06) | Admin-configurable values without a key/value table | 04a/05/06 |
| 2026-12-23 | Kit price allocation to included items by largest remainder (exact paise), frozen by 05 on order lines | GST may need per-item values (intent note 2) | 04a/05 |
| 2026-12-23 | Public kit/pooja reads only via SECURITY DEFINER read functions (same rule as 02); raw kit tables SA-only; lock order kit → tier → variants | Security; deadlock-free | 04a |
| 2026-12-20 | Schema built per feature, not all ~30 tables up front | Untested tables for undecided features (cart, COD, bookings) would be guesses that later migrations must undo | all |
| 2026-12-24 | 05 split: 05a cart → 04b custom kits → 05b checkout and payments; order handling (07a) and go-live (08a) move into R2 | Raja; checkout is built once, and R2 can take real orders | 05a/05b/07a/08a |
| 2026-12-24 | Delivery: one flat fee, free above an order amount; both admin-configurable | Raja; mockup | 05a |
| 2026-12-24 | Payment that arrives after the hold ended: accept if everything is still in stock, else automatic full refund | Raja | 05b |
