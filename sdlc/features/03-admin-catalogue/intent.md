# Intent: Admin catalogue and stock
Author: Claude (planner) for Raja · Status: draft · Date: 2026-12-22
Roadmap item: 03-admin-catalogue · Release: R1 · Moves product metric: Fulfilment accuracy (correct stock and prices reach the storefront). It also unblocks Orders per week, because real products can only go live through these screens.

## Problem
02 shipped the catalogue tables, the stock ledger and the storefront, but the only data in them is the fixture seed. Staff have no way to add a real category, product, variant, price or image, or to record stock. The admin "Catalogue" and "Inventory" sections still say "Coming soon". R1 ("Catalogue live") cannot launch until staff can enter and maintain the real catalogue themselves, because principle 1 says admin configures everything commercial and nothing is hard-coded. Without a stock receive/adjust screen that writes the ledger, on-hand counts drift from the shelf. Stock that drifts from the shelf leads to missing or wrong items on orders, which is exactly what the fulfilment-accuracy metric counts.

## Proposed outcome
Staff screens inside the 01 admin shell (`/admin/catalogue`, `/admin/inventory`), server-checked per role, working at 360 px:
- **Categories:** list (tree, 2 levels), create, edit (name, Tamil name, slug, parent, image, sort order), activate/deactivate. Never deleted. New rows start inactive (02 rules).
- **Products:** list with search and filters (category, active/inactive, stock status), create, edit (name, Tamil name, slug, category, description, specifications, sort order), activate/deactivate. A product cannot be activated without at least one active variant, which matches the storefront visibility rule (FR-2).
- **Variants:** add/edit per product (SKU, label, Tamil label, price, MRP, weight, low-stock threshold, sort order), activate/deactivate. Price ≤ MRP is enforced by the existing CHECK and shown inline.
- **Images:** upload to the `product-images` bucket (store_admin only), alt text required, reorder, deactivate/delete. Width and height are recorded so the storefront reserves space.
- **Stock:** receive stock (the existing `receive_stock`), adjust stock up or down with a reason from a list, and a per-variant movement history (read-only ledger view). Every change writes one `stock_movements` row. A decrease can never take on-hand below reserved.
- **Low-stock list:** variants with `available ≤ low_stock_threshold`, out-of-stock first, filterable by category. Each row links to its receive form.
- **Bulk price update:** select variants (by category or filter), apply a change, preview old → new for every row, then confirm. The update is all-or-nothing and audited.
- Every price change, activation change and stock adjustment is attributable (actor, time, old → new).

## Users & systems affected
store_admin (all of the above); inventory_operator (stock receive/adjust, low-stock list, ledger view; catalogue read-only, see Q5); fulfilment_operator, priest_coordinator, prohithar, customers (no access, 403 / no link); Raja (approves the lock move, the dev migration push and any real image uploads to hosted Storage); Supabase Postgres (new stock function(s), audit triggers) and Storage (first real uploads); GitHub Actions (e2e stack needs Storage for upload tests); the storefront, which reads the same tables through the unchanged 02 read functions.

## Success metrics (measurable)
1. **Ledger integrity:** after any sequence of receive/adjust/reserve/release in the DB suite, `stock_ledger_drift()` returns 0 rows. An adjust that would make `on_hand < reserved` or `on_hand < 0` is refused and changes nothing (100% pass, ephemeral DB, `@writes`).
2. **Role matrix:** 100% of role × screen × action pairs tested (pgTAP for functions and RLS, e2e for admin routes). inventory_operator cannot change any catalogue field or price. fulfilment_operator, priest_coordinator, prohithar and customers cannot open or call any 03 screen or function.
3. **Bulk price update:** an update of 500 variants commits in one transaction in ≤ 2 s on the ephemeral stack. Any row that breaks price ≤ MRP or price > 0 rejects the whole batch. Every changed variant has exactly one audit entry with old and new price.
4. **Low-stock accuracy:** the low-stock list equals the ground-truth query (`available ≤ threshold`, active variants) for every fixture boundary (0, = threshold, threshold + 1). Checked in DB and e2e.
5. **Time to list a product (manual checklist on dev, R1 sign-off):** a store admin on a 360 px phone creates a category, a product with 2 variants and 1 image, receives stock and activates it in ≤ 5 minutes. The product appears on `/shop` within 60 s (CDN cache).
6. **No regression:** every 01 and 02 test passes unchanged, and the hosted nightly leaves all guarded tables' row counts unchanged.

## Constraints
- Principles 1, 2, 3, 4, 5 and architecture rules: money in paise, stock changes only through locked functions with a ledger row, rows deactivated never deleted (images excepted), new rows inactive, Tamil fields optional, every screen at 360 px and WCAG 2.2 AA.
- Admin pages are server-checked (`requireRole`). Writes go through domain services in `src/server/services` with the user's JWT so RLS applies. The service-role key never reaches the browser. Writes accept Idempotency-Key.
- **Locks:** this feature needs the **schema lock** (see the schema flags below) and, if Q4 or the Storage-in-CI change are approved, the **architecture lock**. Both are held by 02, which has merged. Moving them to 03 is a roadmap edit on main with Raja's OK. The roadmap row's "Arch change? no" should read "yes (schema)".
- **Zero growth:** all admin write tests are `@writes` and run on ephemeral stacks only. Hosted runs may open admin screens read-only as the fixture staff users and must not create, edit, upload or adjust anything.
- **Storage in CI:** 02 decided "no Storage in CI" and the e2e stack excludes storage-api. Testing real uploads needs Storage on the ephemeral PR/e2e stack. That is an architecture change for Raja (still no hosted uploads by tests).
- Fixtures: invented products, .test users and generated/owned images only. `stock_movements.reason` and adjust notes are staff text, so helper text says not to enter customer details.
- Size: see "Scope check" below.

### Scope check (planner challenge)
The row bundles 4 entity CRUDs, image upload (first real Storage writes, dimensions, CI change), a new stock movement type, a low-stock list and an audited bulk-price function. 02 (schema + read-only storefront) took 19 steps. Each 03 screen also needs create/edit/validation/error/empty states, 360 px layouts, an axe pass and role tests. Estimate: **~3.5–4 weeks as one feature, so it does not fit ~2 weeks.**

**Recommended split (two sequential features, both in R1):**
- **03a admin-catalogue:** category, product and variant CRUD (incl. single price edits), images (upload/reorder/alt text), activate/deactivate rules, catalogue audit entries, plus the **receive stock** screen. Receive stock needs no schema change, because `receive_stock` already exists. Without it every real product would show "Out of stock" at R1. Schema: audit triggers only. ~2 weeks.
- **03b stock-ops-pricing:** stock adjust (+/−, reason list, new `adjust` movement type), ledger history view, low-stock list, bulk price update (preview + all-or-nothing). Schema: enum value, `adjust_stock`, `bulk_update_prices`. ~1.5 weeks.
- Why this cut: 03a alone makes R1 launchable (staff can list and stock real products). 03b holds all the new stock and batch-write SQL, so its concurrency/ledger review stays focused. The two cannot run in parallel because they share tables, admin screens and the schema lock, so 03b starts when 03a merges.

### Schema-change flags (why "Arch change? no" is wrong)
1. **`adjust` movement type:** `alter type stock_movement_type add value 'adjust'` plus a new `stock_movements_delta_shape` constraint (adjust: `reserved_delta = 0`, `on_hand_delta = ±quantity`; today `quantity > 0` and the constraint only allows receive/reserve/release). A new locked `adjust_stock` function (SA + IO) is needed, plus probably a `reason_code` column if Q2's list is adopted. (03b)
2. **Price/activation audit:** `audit_log` exists (01) but only staff-role triggers write to it, and API roles cannot insert. Catalogue audit needs new definer triggers (or service-level inserts via a definer function) on `product_variants` (price, MRP, is_active) and products/categories (is_active). Recommended in place of a separate price-history table (Q4). (03a)
3. **Bulk price function:** a definer `bulk_update_prices(lines jsonb, idempotency_key)` so the batch is one locked, all-or-nothing transaction with audit rows. PostgREST row-by-row updates cannot guarantee that. (03b)
4. **Frozen prices (principle 4):** no price-history table is needed for freezing. 05 copies the price into order lines at checkout. This feature must not add any path that rewrites past prices, and today there are none.
5. **Possible:** a `featured` flag (C8 deferred) or admin-configurable price-filter presets (02 R2 said "in 03") would each add a column or settings table. Proposed out of scope below.
6. **Storage:** no schema change. The bucket path rule (`products/<uuid>/<name>.<ext>`) and the 5 MB / 4-type limits already exist. The CI stack change is noted under Constraints.

## Behaviour that must not change
- 02 storefront: home, `/shop`, search, `/products/<slug>`, `/api/v1/catalogue/*`: same routes, DTOs, visibility rules (FR-2), 60 s cache headers, and no stock numbers or `low_stock_threshold` in any public HTML/JSON (AC-13).
- No-oversell: `reserved ≤ on_hand` CHECK, row locks, append-only ledger, `inventory_levels` writable only through stock functions, and `reserve_stock`/`release_stock` executable by service_role only.
- Frozen prices principle: prices live per variant. Admin edits change future prices only, and no 03 path touches order data (none exists yet).
- Raw catalogue tables stay staff-only (AC-35): anon has no grant, and non-catalogue roles read 0 rows. Admin screens read raw tables as SA/IO through RLS. The storefront keeps using the definer read functions.
- Catalogue rows are never deleted. Catalogue edits stay store_admin only, and inventory_operator changes stock only (decision 2026-12-21).
- Zero-growth hosted tests, `@writes` only on ephemeral DBs, never data-writing tests against prod.
- All approved 01 and 02 tests stay as they are. Any needed change goes to Raja first.

## Out of scope
CSV import/export of products (bulk price by CSV included, unless Q3 picks it); supplier/purchase orders; multi-location stock; stock `commit` on dispatch (07); kits and kit margin checks (04); cart/checkout and reservation expiry (05); `featured` flag and admin-configurable price-filter presets (02 R2 deferral: proposed to stay fixed until a settings feature, which needs Raja's OK); image cropping/editing and the image optimisation pass (08); Tamil admin UI; scheduled price changes and sale windows; hard delete of catalogue rows; real image uploads to hosted dev by Claude or by tests.

## Open questions (each with a recommendation)
1. **Split?** (a) one feature, ~3.5–4 weeks; (b) 03a catalogue CRUD + images + receive stock, then 03b adjust + ledger view + low-stock + bulk price, both R1; (c) as (b) but 03b after R1. **Recommend (b).** 03a alone makes R1 usable, and 03b keeps the new stock/batch SQL in one focused review.
2. **Stock adjust: reasons and who.** Recommend a fixed reason list: Damaged, Expired, Lost/missing, Count correction, Returned to supplier, Other (note required). Adjust goes up or down. A decrease cannot take on-hand below reserved. Allowed for store_admin and inventory_operator. Alternative: free text only, as `receive_stock` does today.
3. **Bulk price update: who and how.** (a) percent up/down; (b) fixed rupee amount up/down; (c) set to a value; (d) CSV of SKU, price, MRP. **Recommend store_admin only, (a) + (c) on a filtered selection** (category/search), rounded to whole rupees, with an old → new preview and all-or-nothing commit. MRP is left unchanged unless the admin ticks "also change MRP". A row whose price would exceed MRP fails the batch. CSV later.
4. **Price change history.** (a) `audit_log` entry per change (actor, time, old → new price/MRP, bulk batch id); (b) a separate `price_history` table; (c) only `updated_by/updated_at` (no history). **Recommend (a):** it reuses the 01 append-only log. Order prices are frozen by 05 anyway, so a history table adds no safety.
5. **Images and inventory_operator access.** Recommend: up to 8 images per product, jpeg/png/webp/avif ≤ 5 MB (bucket limits already set), longest side ≥ 800 px, alt text 3–200 chars required. inventory_operator gets **read-only** catalogue screens (to find a variant to stock), with no edit buttons and server-refused writes.
