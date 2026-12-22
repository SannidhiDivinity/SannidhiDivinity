# Intent: Admin catalogue (03a)
Author: Claude (planner) for Raja · Status: draft · Scope approved by Raja 2026-12-22 (split) · Date: 2026-12-22
Roadmap item: 03a-admin-catalogue · Release: R1 · Moves product metric: Fulfilment accuracy (correct prices and stock reach the storefront). It also unblocks Orders per week, because real products can only go live through these screens.
Holds: architecture lock and schema lock (roadmap 2026-12-22). Followed by 03b-stock-ops-pricing, which starts when 03a merges.
History in this folder: `fix-explicit-grants.md` (03 hotfix, shipped as PR 4) is kept as a record; it is not part of 03a's scope.

## Problem
02 shipped the catalogue tables, the stock ledger and the storefront, but the only data in them is the fixture seed. Staff have no way to add a real category, product, variant, price or image, or to record incoming stock. The admin "Catalogue" and "Inventory" sections still say "Coming soon". R1 ("Catalogue live") cannot launch until staff can enter and maintain the real catalogue themselves, because principle 1 says admin configures everything commercial and nothing is hard-coded. Without a receive-stock screen every real product would show "Out of stock" at launch.

## Proposed outcome
Staff screens inside the 01 admin shell (`/admin/catalogue`, `/admin/inventory`), server-checked per role, working at 360 px:
- **Categories:** list (tree, 2 levels), create, edit (name, Tamil name, slug, parent, image, sort order), activate/deactivate.
- **Products:** list with search and filters (category, active/inactive, stock status), create, edit (name, Tamil name, slug, category, description, specifications, sort order), activate/deactivate.
- **Variants:** add/edit per product (SKU, label, Tamil label, single price and MRP edit, weight, low-stock threshold, sort order), activate/deactivate. Price ≤ MRP and price > 0 are enforced by the existing CHECKs and shown inline.
- **Images:** upload to the `product-images` bucket (store_admin only), alt text required, reorder, deactivate. Width and height are recorded so the storefront reserves space.
- **Activation rules:** new rows start inactive; rows are deactivated, never deleted (02 decision 2026-12-21). A product cannot be activated without at least one active variant, matching the storefront visibility rule (02 FR-2).
- **Catalogue audit entries:** every change to a variant's price, MRP or is_active, and to a product's or category's is_active, writes one `audit_log` entry (actor, time, old → new).
- **Receive stock:** a screen per variant that calls the existing `receive_stock` function (quantity + note). Every receipt writes one `stock_movements` row through the existing function; no new stock function.
- **inventory_operator:** read-only catalogue screens (to find a variant to stock) plus receive stock; no edit buttons, and catalogue writes are refused on the server.

## Users & systems affected
store_admin (all of the above); inventory_operator (read-only catalogue, receive stock); fulfilment_operator, priest_coordinator, prohithar, customers (no access: 403 / no link); Raja (approves the dev migration push and any real image uploads to hosted Storage); Supabase Postgres (audit triggers) and Storage (first real uploads); GitHub Actions (e2e stack may need Storage for upload tests, see Constraints); the storefront, which reads the same tables through the unchanged 02 read functions.

## Success metrics (measurable)
1. **Role matrix:** 100% of role × screen × action pairs tested (pgTAP for functions and RLS, e2e for admin routes). inventory_operator cannot change any catalogue field, price or image. fulfilment_operator, priest_coordinator, prohithar and customers cannot open or call any 03a screen or write.
2. **Audit completeness:** in the DB suite, every price, MRP or is_active change on variants, and every is_active change on products and categories, produces exactly one `audit_log` entry with actor and old → new values; other edits produce none (100% pass, ephemeral DB, `@writes`).
3. **Activation rules:** new rows are inactive on insert; no API role can delete a catalogue row; a product with no active variant cannot be activated (DB + e2e).
4. **Receive stock:** after any sequence of receipts in the DB and e2e suites, `stock_ledger_drift()` returns 0 rows, and each receipt adds exactly one ledger row.
5. **Time to list a product (manual checklist on dev, R1 sign-off):** a store admin on a 360 px phone creates a category, a product with 2 variants and 1 image, receives stock and activates it in ≤ 5 minutes. The product appears on `/shop` within 60 s (CDN cache).
6. **No regression:** every 01, 02 and hotfix test passes unchanged, and the hosted nightly leaves all guarded tables' row counts unchanged.

## Constraints
- Principles 1–5 and architecture rules: money in paise, stock changes only through locked functions with a ledger row, rows deactivated never deleted, new rows inactive, Tamil fields optional, every screen at 360 px and WCAG 2.2 AA.
- Admin pages are server-checked (`requireRole`). Writes go through domain services in `src/server/services` with the user's JWT so RLS applies. The service-role key never reaches the browser. Writes accept Idempotency-Key.
- Migrations grant API-role privileges explicitly (decision 2026-12-22); any new trigger or definer function follows that rule.
- **Schema:** audit triggers only (definer triggers or a definer insert function, because API roles cannot insert into `audit_log` today). No new tables, enum values or stock functions in 03a.
- **Zero growth:** all admin write tests are `@writes` and run on ephemeral stacks only. Hosted runs may open admin screens read-only as the fixture staff users and must not create, edit, upload or receive anything.
- **Storage in CI (architecture question for the spec gate):** 02 decided "no Storage in CI", and the e2e stack excludes storage-api. Testing real image uploads needs Storage on the ephemeral PR/e2e stack. Options: (a) enable Storage on the ephemeral stack only (still no hosted uploads by tests); (b) keep Storage out of CI and test the upload service against a stub, with the bucket policy covered by pgTAP. The architect should recommend one; it is an architecture decision for Raja.
- Fixtures: invented products, .test users and generated/owned images only. Receive-stock notes are staff text, so helper text says not to enter customer details.
- Size: ~2 weeks (planner estimate at the split).

## Behaviour that must not change
- 02 storefront: home, `/shop`, search, `/products/<slug>`, `/api/v1/catalogue/*`: same routes, DTOs, visibility rules (FR-2), 60 s cache headers, and no stock numbers or `low_stock_threshold` in any public HTML/JSON (AC-13).
- No-oversell: `reserved ≤ on_hand` CHECK, row locks, append-only ledger, `inventory_levels` writable only through stock functions, and `reserve_stock`/`release_stock` executable by service_role only.
- Frozen prices principle: admin edits change future prices only, and no 03a path touches order data (none exists yet).
- Raw catalogue tables stay staff-only (AC-35): anon has no grant, and non-catalogue roles read 0 rows. Admin screens read raw tables as SA/IO through RLS. The storefront keeps using the definer read functions.
- Catalogue edits stay store_admin only, and inventory_operator changes stock only (decision 2026-12-21).
- Zero-growth hosted tests, `@writes` only on ephemeral DBs, never data-writing tests against prod.
- All approved 01, 02 and hotfix tests stay as they are. Any needed change goes to Raja first.

## Out of scope (03b stock-ops-pricing)
- Stock adjust up/down with a reason (new `adjust` movement type, `adjust_stock` function, delta-shape constraint change).
- Per-variant stock movement history (ledger view).
- Low-stock list.
- Bulk price update (preview, all-or-nothing, audited).

## Out of scope (other)
CSV import/export; supplier/purchase orders; multi-location stock; stock `commit` on dispatch (07); kits and kit margin checks (04); cart/checkout and reservation expiry (05); `featured` flag and admin-configurable price-filter presets (stay fixed until a settings feature, needs Raja's OK); image cropping/editing and the image optimisation pass (08); Tamil admin UI; scheduled price changes and sale windows; hard delete of catalogue rows (images included: deactivate only); real image uploads to hosted dev by Claude or by tests.

## Decided
1. **Split?** Decided by Raja 2026-12-22: option (b). 03a (this feature: catalogue CRUD, images, receive stock), then 03b (adjust, stock history, low-stock list, bulk price), both in R1.

## Open questions (recommendations to confirm at the spec gate)
4. **Price change history.** (a) `audit_log` entry per change (actor, time, old → new price/MRP; 03b adds a bulk batch id); (b) a separate `price_history` table; (c) only `updated_by/updated_at`. **Recommend (a):** it reuses the 01 append-only log, and order prices are frozen by 05 anyway, so a history table adds no safety.
5. **Images and inventory_operator access.** Recommend: up to 8 images per product, jpeg/png/webp/avif ≤ 5 MB (bucket limits already set), longest side ≥ 800 px, alt text 3–200 chars required. inventory_operator gets **read-only** catalogue screens with no edit buttons and server-refused writes, plus receive stock.

## Notes for 03b (moved from the 03 draft; not decided)
- Q2 Stock adjust reasons and who: recommend a fixed list (Damaged, Expired, Lost/missing, Count correction, Returned to supplier, Other with note required), up or down, never below reserved, store_admin and inventory_operator. Alternative: free text only.
- Q3 Bulk price update: recommend store_admin only, percent up/down and "set to value" on a filtered selection, rounded to whole rupees, old → new preview, all-or-nothing commit, MRP unchanged unless ticked, any row breaking price ≤ MRP fails the batch. CSV later. Target: 500 variants in ≤ 2 s on the ephemeral stack.

## Carry-over from 02 (not edited here)
- 02 spec Part C traceability has no AC-35 row (raw catalogue tables staff-only → `supabase/tests/13_catalogue_rls_matrix.test.sql`). Flagged twice in 02's plan.md tester logs [Likely]. Needs a planner/architect doc fix to 02's spec.md, with Raja's OK, since 02 has shipped. 03a's own traceability must include AC-35 under "Behaviour that must not change".
