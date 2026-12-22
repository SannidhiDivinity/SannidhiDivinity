# Intent: Stock operations and bulk pricing (03b)
Author: Claude (planner) for Raja · Status: approved (Raja, 2026-12-22) · Date: 2026-12-22
Roadmap item: 03b-stock-ops-pricing · Release: R1 (last feature before "Catalogue live") · Moves product metric: Fulfilment accuracy (stock on screen matches the shelf, so orders from 05 do not promise missing items).
Needs: schema lock and architecture lock (new movement type, new stock and price functions). Roadmap shows both free [Certain]; the roadmap update happens on main with Raja's OK. Depends on 03a (shipped PR 6); the 03a dev migration was pending Raja's OK at the last plan log [Uncertain whether it has been applied since].

## Problem
After 03a, staff can only add stock (receive) and change prices one variant at a time [Certain: 03a AC-11, AC-21]. There is no way to record stock that leaves the shelf without a sale: damaged lamps, spoiled flowers and ghee, a miscount, items sent back to a supplier. The database only allows `receive`, `reserve` and `release` movements [Certain: `stock_movement_type` enum and `stock_movements_delta_shape` in migration 20261221000200], so the screen count drifts above the real count and the shop sells what is not there. A SKU typo found after the first receipt also leaves stock stranded on the old variant [Certain: 03a spec, D9 note]. Staff cannot see a variant's movement history, and a festival price change across hundreds of variants means hundreds of single edits, each one a chance for error.

## Proposed outcome
Inside `/admin/inventory` and `/admin/catalogue`, server-checked, working at 360 px:
- **Stock adjust (SA and IO):** up or down by a quantity, with one reason from a fixed list (Q1) and a note. It goes through a new locked function, writes exactly one `adjust` ledger row (signed delta, reason, actor) and is idempotent like receive. A decrease can never take `on_hand` below `reserved`; it is refused, not clamped. The existing CHECK `reserved <= on_hand` already enforces this in Postgres [Certain].
- **Stock history (SA and IO):** a per-variant ledger page, newest first, 25 per page. Each row shows time, type, signed change, on-hand/reserved after, reason, reference and the actor's email. Filters: movement type and date range. Read-only.
- **Low-stock list (SA and IO):** active variants of active products whose available stock (`on_hand - reserved`) is ≤ their `low_stock_threshold`, out of stock first, then the fewest available. Each row links to receive, adjust and history. 03a's inventory list already filters by stock status [Certain: 03a AC-39], so this is a focused view on the same rule, plus a count on the admin home. It is not a new rule.
- **Bulk price update (SA only):** pick variants with the 03a filters (category, search, active), choose "change by %" or "change by ₹" (up or down) or "set to ₹", and see an old → new preview for every row. Commit runs in one Postgres transaction: all rows change or none do. Prices are rounded to whole rupees. Any row that would break price > 0 or price ≤ MRP fails the whole batch and lists the SKUs at fault. Each changed variant gets one audit entry (03a trigger) that carries a shared `batch_id`.

## Users & systems affected
inventory_operator (adjust, history, low-stock list); store_admin (all, plus bulk price); fulfilment_operator, priest_coordinator, prohithar and customers get no access (403 / no link). Supabase Postgres gets an enum value, a delta-shape constraint change, `adjust_stock` and a bulk price function, all with explicit grants. The 03a admin screens and the 02 storefront read prices and stock through unchanged read functions.

## Success metrics (measurable)
1. **Ledger completeness:** 100% of stock changes, adjusts included, write exactly one `stock_movements` row with type, signed delta, reason and actor. `stock_ledger_drift()` returns 0 rows after every DB and e2e suite (ephemeral, `@writes`).
2. **No oversell:** 100% of adjust-down attempts that would take `on_hand` below `reserved`, or below 0, are refused, and nothing is written. The race test runs concurrent adjust and reserve with the invariant holding.
3. **Bulk atomicity and speed:** a batch with one invalid row changes 0 prices and writes 0 audit entries. A valid batch of 500 variants commits in ≤ 2 s on the ephemeral perf stack and writes exactly 500 audit entries with the same `batch_id`.
4. **Low-stock list correctness:** the list equals a direct query of the rule on seeded data, including threshold 0, out of stock, inactive rows excluded, and reserved stock counted.
5. **Task time (manual checklist on dev, R1 sign-off):** on a 360 px phone, an inventory operator records "5 garlands spoiled" in ≤ 1 minute, and a store admin previews and commits a 10% rise on one category in ≤ 2 minutes.
6. **Role matrix and no regression:** every role × screen × action pair is tested. All 01, 02, 03a and hotfix tests pass unchanged, except the `19_api_grants` rows for new functions, which go to Raja first. The hosted nightly shows zero growth.

## Constraints
- Principles 1–5. Money in integer paise. Stock changes only through locked definer functions with a ledger row. The ledger stays append-only. Explicit API grants (decision 2026-12-22). Every screen at 360 px and WCAG 2.2 AA.
- Roles: catalogue and price edits are store_admin only, and inventory_operator changes stock only (decision 2026-12-21). The database enforces this, not the UI.
- Writes accept an idempotency key. Notes and reasons are staff text with a "No customer details" hint. Fixtures are invented.
- Zero growth: all write tests are `@writes`, ephemeral only. Hosted runs open these screens read-only.
- Architect to note: `ALTER TYPE … ADD VALUE 'adjust'` cannot be used in the same transaction that adds it [Likely], so the migration may need a split. `quantity > 0` stays, with the signed change in `on_hand_delta` [Likely].
- Size: ~2 weeks. Cut line if over: adjust, history and low-stock ship first, and bulk price follows as 03c with Raja's OK.

## Behaviour that must not change
02 storefront routes, DTOs, visibility, 60 s cache and no stock numbers or thresholds in public output. Raw catalogue tables stay staff-only. `reserve_stock`, `release_stock`, `receive_stock` and `stock_ledger_drift` keep their signatures and grants. The 03a audit trigger behaviour (one entry per changed price/MRP/active) stays, with only the `batch_id` detail added. The 03a single price edit and its concurrency check stay. Prices are frozen at checkout: bulk edits change future prices only (no orders exist yet [Certain]).

## Out of scope
Suppliers and purchase orders; CSV import/export (unless chosen in Q3); stock transfers between locations or a one-step "move stock between variants" (use two adjusts); stocktake sessions; scheduled or timed price changes and sale windows; MRP-only bulk edits unless ticked with price (Q4); kit and tier pricing and margin checks (04); reservation expiry (05); `commit` on dispatch and returns restock (07); email low-stock alerts (07 or later); the 03a review nits (separate small PR if wanted).

## Open questions for Raja (answered 2026-12-22: Raja approved option (a), the recommendation, for Q1–Q5)
1. **Adjust reasons.** (a) Fixed list: Damaged, Expired / spoiled, Lost or missing, Count correction (up or down), Found (up), Returned to supplier, Other (note required); (b) free text only; (c) fixed list without Other. **Recommend (a):** fixed reasons make shrinkage reportable (for example, how much flower stock spoils), and Other keeps rare cases possible.
2. **Who may adjust down.** (a) store_admin and inventory_operator, any size; (b) inventory_operator up to a limit (e.g. 20 units) per adjust, larger needs store_admin; (c) store_admin only for decreases. **Recommend (a):** the person at the shelf must be able to fix the count the same day. Every adjust is in the ledger with actor and reason, and an approval step can come later if shrinkage looks wrong.
3. **Bulk price method.** (a) On-screen % / ₹ change or set-to-value over a filtered selection; (b) CSV upload; (c) both. **Recommend (a):** it covers festival rises and category discounts, and avoids file parsing and spreadsheet errors. CSV can follow later.
4. **Bulk price guard rails.** (a) Preview mandatory, then confirm; round to whole rupees; MRP unchanged unless "change MRP by the same rule" is ticked; any row breaking price ≤ MRP fails the batch; at most 500 variants per batch; (b) as (a) but rows that break the rule are skipped and the rest are applied. **Recommend (a):** all-or-nothing is what the roadmap promises, and a partly applied price list is hard to spot and undo.
5. **Low-stock threshold.** (a) Per variant, editable by store_admin only (as in 03a today); (b) also editable by inventory_operator; (c) one store-wide value only. **Recommend (a):** it needs no change to the 03a roles and rules [Certain: 03a AC-10/12], and the default of 5 already fits most items. Revisit if operators ask.
