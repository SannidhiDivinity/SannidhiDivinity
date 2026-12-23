# Spec: Stock operations and bulk pricing (03b)
Intent: ./intent.md · Status: approved (Raja, 2026-12-22: §0 D1–D8 as recommended, including the two approved-test changes) · Date: 2026-12-22 · Architect plan-review amendments 2026-12-22: C21–C24 (no behaviour visible to users changes) · Tester Part C wording 2026-12-22: AC-5/AC-6 key and blank cases per C21/C22, AC-14 unit cases land with the card, A11Y-14/-16 hosted split (no behaviour change)
Holds: architecture lock and schema lock (roadmap: both locks = 03b-stock-ops-pricing).
Part A technical (architect), Part B UX (designer), Part C test strategy (tester), merged 2026-12-22. All three parts follow the resolutions below and assume D1–D8 are approved as recommended.

## §0 Decisions for Raja (recommendation first)
Intent Q1–Q5 are settled (option (a)). Each AC already implements the recommendation; if Raja picks an alternative, the named ACs, §4 and the matching Part B / Part C rows change before build.

- **D1 Adjust form rules.** Note optional (3–200 characters) but **required for "Other"**. Fixed directions: Damaged, Expired or spoiled, Lost or missing and Returned to supplier only remove stock; Found only adds; Count correction and Other go either way. Postgres enforces the directions. The confirm dialog **warns but never blocks** when a removal empties stock, crosses the low-stock alert or is over 1,000. **Recommend: yes.** Alternatives: a note on every adjust (like receive) means typing on a phone for every spoiled garland and puts the 1-minute target at risk; letting any reason go either way makes shrinkage reports unreliable. → AC-1, AC-2, AC-6; Part B §4.
- **D2 Stale-count guard on adjust.** The form sends the on-hand figure it showed. If on hand has changed since (a receipt or another adjust), nothing is written and the page shows "Nothing was changed" with the latest figures. Reservations never trigger this. **Recommend: yes.** Alternative: no guard. Two operators could then record the same spoilage twice, or a count correction could be made from an old screen. → AC-5; Part B §4.
- **D3 Staff emails in stock history.** Store admins and inventory operators both see the email of whoever made each receive or adjust. Reserve and release rows show "Order" or "System", never a person, so customer identities cannot leak. **Recommend: yes** (staff-only page; shrinkage needs a name). Alternatives: role only ("Inventory operator"), or emails for store admins only. → AC-9.
- **D4 "Set to ₹" never changes MRP.** "Change MRP by the same rule" is offered for % and ₹ changes only. With "Set to ₹", a variant whose MRP is below the new price fails the batch: untick it, or use a % or ₹ change with MRP ticked. **Recommend: yes** (architect and tester). The designer's alternative was "Also set MRP to this price". Every selected MRP would then equal the price, so those variants would show no "MRP / you save". → AC-19; Part B §8.2.
- **D5 Bulk limits and rounding.** % change 0.1–100 % up and 0.1–90 % down, one decimal place. ₹ change ₹1–₹1,00,000. Set to ₹1–₹10,00,000 (the price ceiling). Every new price, and every changed MRP, is rounded to the **nearest whole rupee, halves up** (₹54.45 → ₹54, ₹49.50 → ₹50), computed in Postgres. **Recommend: yes:** the 100 % ceiling, the −90 % floor and the ₹1,00,000 change cap catch typos (99 for 9). Alternatives: always round up, so discounts come out slightly smaller; or wider limits (the earlier draft allowed 500 %, ₹10,00,000 changes and two decimals), which catch fewer typos. → AC-18, AC-20.
- **D6 Bulk selection and preview.** At most 500 variants per batch: more is refused with the count and never split. Variant status defaults to "All variants". Every row is ticked by default and **can be unticked**. Apply is refused if any previewed price or MRP changed after the preview ("Preview again"). **Recommend: yes.** Alternatives: no unticking, so the admin narrows the filters until every row is valid; automatic splitting, which breaks all-or-nothing and the single batch reference; or defaulting to "Active only", so inactive variants about to go live keep their old prices. → AC-17, AC-21, AC-22; Part B §8.
- **D7 For information (architect's call unless Raja objects).** The batch id is stored in `audit_log.details` (`batch_id`, `batch_rule`) with no new table or column. `adjust_stock` is granted to signed-in staff only, not to `service_role`. Bulk price functions are SECURITY DEFINER with an explicit store_admin check. There is no low-stock badge in the admin sidebar in 03b: the home card and the inventory sub-nav count are enough. → AC-23, AC-29.
- **D8 Two existing approved tests change** (list below). Both follow from the intent itself. **Recommend: approve.** The tester edits them only after Raja's OK is logged.

## Existing approved tests that change (need Raja approval)
1. `supabase/tests/11_inventory_guards.test.sql` lines 14–15: the `enum_has_labels` list for `stock_movement_type` goes from `['receive', 'reserve', 'release']` to `['receive', 'reserve', 'release', 'adjust']` (description updated; `plan(38)` unchanged). pgTAP compares the exact list, and the 02 migration already planned this value.
2. `supabase/tests/19_api_grants.test.sql`: five new function rows, each → `{authenticated}`: `adjust_stock(uuid, integer, text, text, integer, text)`, `admin_stock_history(uuid, stock_movement_type[], timestamp with time zone, timestamp with time zone, integer, integer)`, `admin_low_stock(stock_status, integer, integer)`, `bulk_price_preview(text, uuid, boolean, text, bigint, boolean)`, `bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)`; `plan(52)` → `plan(57)`.

No other approved test changes: the 03a inventory intro text, the two-link `CatalogueSubnav` default, the `ACTION_ROLES` map, the receive page title and the 01 dashboard text all stay.

## Conflicts resolved (Part C §7 gaps and §8 conflicts)
| # | Topic | Resolution | Changed |
|---|---|---|---|
| C1 | "Set to ₹" and MRP | Raja's call → D4 (no MRP option with "Set to") | B §8.2, §13 |
| C2 | % limits and precision | 0.1–100 up, 0.1–90 down, one decimal (B's tighter typo guard) → D5 | A AC-18, §4 rule check, §5.2; C AC-18 |
| C3 | ₹ change cap | ₹1–₹1,00,000 (B); "Set to" keeps ₹10,00,000 = price CHECK → D5 | A, C as C2 |
| C4 | Adjust stale-count guard | Keep A (→ D2). B gains the "Stock changed" refusal (copy, focus to FormAlert heading, figures refresh, key kept); B's "stale" success line is dropped | B §0, §4, §10; A AC-5; C AC-5 |
| C5 | Error code names | Part A §3 names; B copy keyed by code + field (`ADJUST_BELOW_RESERVED`, `VALIDATION_FAILED` `reasonCode`/`note`, `BULK_PRICE_INVALID`, `BULK_TOO_MANY`, `CONFLICT`) | B §4, §8, §14, A11Y-11 |
| C6 | What makes a preview stale | Price or MRP only; an active-flag change alone is not stale (inactive variants may be repriced) | B §8.3; A AC-22 |
| C7 | Rule in the URL | A (FR-4): preview is a GET with the rule in the URL (works without JS, timed in AC-35); unticked rows survive "Preview again" only with JS | B §1, §8.2, §8.3; C A11Y-12 |
| C8 | History filter shape | B: one `type`, dates `from_date` / `to_date` (`from` is already the back-link origin) | A AC-10, §3, §5.2; C AC-10 |
| C9 | Inverted date range | Browser error on "To" before submit; server drops both dates silently (no FormAlert) | B §5 |
| C10 + G1 | Low-stock "Show" filter, split counts | Kept (B). `admin_low_stock` gains `p_status` and returns `out_count` / `low_count` over the whole list; `lowStockCounts` feeds card and sub-nav | A AC-12, AC-14, AC-30, AC-35, FR-2, §4, §5; C AC-12, A11Y-20, 19_api_grants row |
| C11 | Actor on reserve/release rows | A: "Order" or "System", never a person | B §5 |
| C12 | Type and reason labels | B copy ("Reserved for an order", "Expired or spoiled") | A AC-2, AC-8 |
| C13 | Preview row order | Function: product name order; screen: problem rows first (both) | A AC-17 |
| C14 | Bulk price link | B: catalogue sub-nav "Bulk prices" (new optional `CatalogueSubnav` prop, default off) + products-list link; SA only | A AC-16, FR-10 |
| C15, C16 | Rounding example; note for Other | Already consistent | — |
| C17 | Variant stock nav; receive title | Nav added to all three variant stock pages; receive title unchanged | A FR-10; B §11 |
| C18 | Bulk copy namespace | `messages.adminCatalogue.bulkPrice.*`; no `adminPrices` | B header; C FR-10 |
| C19 | "Change low-stock alert" link | B (SA only) | A AC-12 |
| C20 | `/admin/inventory` intro | Keep 03a text; no 03a test change | B §3; C §6 |
| G2 | Step 1 count before a rule | `bulk_price_preview` with no rule = selection read (count, first 5 names, same 500 cap) | A AC-17, §4, §5.3; C AC-17 |
| G4 | Short note on a non-Other reason | Copy "Write at least 3 characters, or leave the note empty." | B §4 |
| G5 | `CONFLICT` ids vs SKUs on screen | Page maps ids to SKUs from its preview rows | A AC-22 |
| G6 | Products-list link `status` meaning | Link passes `q` and `category` only | A FR-4; B §8 |
| G9 | Page past the last | Service re-reads the last page | A FR-2 |
| C21 | Idempotency key format (architect, plan review 2026-12-22) | Server accepts any 1–255-character key (03a `IdempotencyKey`, same range as the DB check); the page renders a UUID v4. "Malformed" in AC-6 and "not UUID" in Part C AC-6 mean missing, empty or > 255 characters | A FR-5; C AC-6 |
| C22 | Form coercion (architect, plan review) | `BulkPriceRule.applyToMrp` is `z.boolean()`: actions and the URL parser send `true` only for `'1'`. Blank `quantity` / `expectedOnHand` become `NaN` before Zod (03a receive pattern), so a blank is refused, never read as 0 | A §5.2 |
| C23 | Revalidation (architect, plan review) | 03a `runAction` unchanged (string `/admin/` paths only); no `'layout'` call (no `/admin/catalogue/layout.tsx`) and no `/admin` (dynamic page). Exact lists in FR-3 | A FR-3 |
| C24 | Enum-in-transaction fallback (architect, plan review) | If the CLI ever applied both files in one transaction, CHECKs compare `movement_type::text`; a third file would not help | A §4, §9 |

G3, G7, G8, G10 and G11 are accepted as written (Part C §7).

---

# Part A — Technical (architect)

Principals as in 02/03a: **anon**, **customer** (signed in, no role), **SA** store_admin, **IO** inventory_operator, **FO** fulfilment_operator, **PC** priest_coordinator, **PR** prohithar, **service_role**.

## 1. User stories & acceptance criteria
All write ACs are `@writes` and run on throwaway stacks only (zero growth). Admin screens are server-rendered, `/admin/**` only. Money in the UI is rupees; in services and the database it is integer paise.

### US-1 Stock adjust (SA and IO)
- **AC-1 Adjust up or down.** Given SA or IO opens `/admin/inventory/variants/<variantId>/adjust` and sees the variant's on hand, reserved and available, when they submit a direction (Increase / Decrease), a quantity (whole number 1–100 000), one reason code (AC-2) and an optional note, then the action calls `adjust_stock` with the caller's JWT, `p_delta` = +quantity or −quantity, `p_expected_on_hand` = the on hand the form showed, and `p_idempotency_key = 'admin-adjust:<key>'`. `on_hand` changes by exactly `p_delta`, `reserved` is unchanged, and exactly one `stock_movements` row is written: `movement_type = 'adjust'`, `quantity = |delta|`, `on_hand_delta = delta`, `reserved_delta = 0`, `on_hand_after`/`reserved_after` = the new levels, `reason_code` = the code, `reason` = the trimmed note or null, `reference` null, `actor_id` = the caller, `idempotency_key` as sent. The screen shows the new on hand, reserved and available from the function's result. Inactive variants and variants of inactive products can be adjusted (counts before launch), as with receive (03a AC-21).
- **AC-2 Reasons (Q1, D1).** The reason codes are exactly: `damaged` (Damaged), `expired` (Expired or spoiled), `lost` (Lost or missing), `count_correction` (Count correction), `found` (Found), `returned_to_supplier` (Returned to supplier), `other` (Other). `damaged`, `expired`, `lost`, `returned_to_supplier` allow only a decrease; `found` only an increase; `count_correction` and `other` either. `other` needs a note. A wrong direction or unknown code returns `VALIDATION_FAILED` with field `reasonCode`; a missing note for `other`, or a note of 1–2 or > 200 characters after trimming, returns field `note`. Nothing is written. The database enforces the same rules with a CHECK for every caller, including `postgres` (a direct row that breaks them fails with `23514`).
- **AC-3 Never below reserved (principle 2).** Given on hand `H` and reserved `R`, a decrease of `q` with `H − q < R` is refused with `ADJUST_BELOW_RESERVED` (409, field `quantity`, `details = { onHand: H, reserved: R, maxDecrease: H − R }`), and nothing is written. The amount is never clamped. A decrease to exactly `R` (available 0) succeeds. A decrease below 0 is the same case (R ≥ 0). The `inventory_levels_reserved_bounds` CHECK stays the database backstop.
- **AC-4 Idempotent.** Re-submitting with the same key (double click, retry, Back + resubmit) and the same variant, delta and reason code writes nothing and returns the current levels with `replayed = true` (the screen shows "Already recorded"). The same key with a different variant, delta or reason code returns `IDEMPOTENCY_CONFLICT`. Two concurrent calls with one key write exactly one movement. The replay check runs before the stale-count check (AC-5), so a retry after success is never a false conflict.
- **AC-5 Stale count (D2).** When `p_expected_on_hand` is not null and differs from the current `on_hand` (and the call is not a replay), the adjust is refused with `CONFLICT` (409, `details = { onHand, reserved, available }` = current figures) and nothing is written; the page shows Part B §4's "Stock changed" state. Reservations and releases change only `reserved`, so they never cause this. The admin action always sends `expectedOnHand`; `null` skips the check (database tests only).
- **AC-6 Input errors.** Quantity 0, negative, non-integer or > 100 000 → `VALIDATION_FAILED` field `quantity` (Zod; the function raises `INVALID_QUANTITY` for a direct call). Unknown variant → `VARIANT_UNAVAILABLE` (not-found message). Missing or malformed idempotency key → `VALIDATION_FAILED`. Nothing is written in any of these cases.
- **AC-7 Ledger.** After any sequence of receive, adjust, reserve and release calls, `stock_ledger_drift()` returns 0 rows. The ledger stays append-only (02 AC-19). A variant's first adjust locks its SKU like a first receipt (03a AC-35; the trigger checks for any movement). Moving stranded stock from a mistyped SKU (intent problem) is two adjusts: `count_correction` down on the old variant, `count_correction` up on the new one.

### US-2 Stock history (SA and IO)
- **AC-8 Per-variant ledger.** Given SA or IO opens `/admin/inventory/variants/<variantId>/history`, then the page shows the variant (product, label, SKU, current on hand / reserved / available) and its movements through `admin_stock_history`, newest first (`created_at desc, id desc`), 25 per page. Each row shows: time (Asia/Kolkata), type (Received / Adjusted / Reserved for an order / Released; labels per Part B §11), signed on-hand change, signed reserved change, on hand and reserved after, reason label (adjust only), note (`reason`), reference, and actor (AC-9). Read-only: no edit or delete control exists. An unknown variant id shows the admin 404.
- **AC-9 Actor (D3).** For `receive` and `adjust` rows: the actor's email when a profile exists; "Former staff member" when `actor_id` is set but no profile matches; "System" when `actor_id` is null. For every other type (`reserve`, `release`, and later `commit`) the function returns no email at all; the row shows "System" (actor null) or "Order" (actor set). `admin_stock_history` never returns an email for a non-staff movement type, so customer identities cannot leak when 05 starts reserving.
- **AC-10 Filters.** Type (URL `type`: one of receive, adjust, reserve, release, absent = all; a single Select, passed as a one-element `p_types`) and date range (URL `from_date`, `to_date` as calendar dates in Asia/Kolkata, both inclusive; `from` stays the back-link origin, Part B §1; the service converts to `[from 00:00 IST, to + 1 day 00:00 IST)`). Filter state is in the URL; the URL parser drops an invalid value (a bad date; both dates when `from_date` is after `to_date`, which the browser already flags on "To", Part B §5) rather than showing an error page. A direct call with `p_from >= p_to` raises `INVALID_RANGE` (→ `VALIDATION_FAILED`). No match shows an empty state; paging keeps the filters.
- **AC-11 Who.** `admin_stock_history` returns rows only to catalogue staff (SA, IO); any other signed-in user gets 0 rows; anon and service_role have no EXECUTE (`42501`). FO's existing raw `stock_movements` read (02 RLS) is unchanged and not used by any 03b screen.

### US-3 Low-stock list and admin home count (SA and IO)
- **AC-12 Low-stock list.** Given SA or IO opens `/admin/inventory/low-stock`, then it lists, through `admin_low_stock`, every **active variant of an active product** whose available stock (`on_hand − reserved`) is ≤ its `low_stock_threshold`, 25 per page, ordered by available ascending (out of stock first), then `lower(product name)`, variant `sort_order`, id. Each row shows SKU, product, label, on hand, reserved, available, threshold and status (Out of stock when available ≤ 0, else Low stock), with links to receive, adjust and history for that variant (`from=low-stock`) and, for SA only, "Change low-stock alert for {SKU}" to the 03a variant edit form (threshold stays SA-only, Q5). Filter `show` ∈ `out` | `low` (absent = both) → `p_status`; `out_count` and `low_count` always cover the whole list whatever `show` is (summary line, sub-nav count, AC-14). Category visibility is ignored (an active product in an inactive category is listed: staff stock it before launch). Inactive variants and variants of inactive products are excluded.
- **AC-13 Same rule as everywhere.** The list equals a direct query of the rule on seeded data, including: threshold 0 (listed only when available is 0), available exactly equal to the threshold (listed), reserved stock reducing available (listed when `on_hand > threshold` but `on_hand − reserved ≤ threshold`), inactive rows excluded. It is the same rule as `admin_stock_variants`' `low_stock` + `out_of_stock` statuses [Certain: 03a §4 section 6 and `private.stock_rank`].
- **AC-14 Admin home count.** Given SA or IO opens `/admin`, then a card shows the number of low-stock variants (`out_count` + `low_count` from `admin_low_stock(null, 1, 0)`, shown split as in Part B §7) and links to `/admin/inventory/low-stock`; when the number is 0 it says so. FO, PC and PR see no card and the page makes no low-stock call for them. The existing welcome heading, role badges and the `messages.admin.dashboardEmpty` text stay on the page (01 `admin-shell.spec.ts` asserts them [Certain]).
- **AC-15 Fresh.** The list and the count are read on every request (dynamic pages, no cache). After a receive or adjust, the next request shows the new state.

### US-4 Bulk price update (SA only)
- **AC-16 Access.** `/admin/catalogue/prices` is for SA only: IO gets 403 from a server check (the catalogue section admits IO, so the page additionally requires the `write.catalogue` action role); its links (catalogue sub-nav "Bulk prices" and the products-list "Update prices for these products", Part B §1, §8) render for SA only.
- **AC-17 Selection and preview (D6).** Given SA sets filters (search `q` as 03a AC-39: product English/Tamil name substring or SKU prefix, 2–100 chars; category, including its sub-categories; variant status active / inactive / all, default all). "Find variants" calls `bulk_price_preview` with no rule (`p_mode`, `p_value` null, `p_apply_to_mrp` false): same rows and 500 cap, new = old, `changed` false, `error_code` null; the page shows only the count and the first 5 product names (Part B §8.1). With a rule (AC-18), when they ask for a preview, then `bulk_price_preview` returns every matching variant with SKU, product, label, variant active, old → new price, old → new MRP, `changed`, and `error_code` (AC-20), ordered by `lower(product name)`, variant `sort_order`, id (the page lists problem rows first, Part B §8.3). More than 500 matches → `BULK_TOO_MANY` (400, `details = { count, max: 500 }`), no rows. 0 matches → empty state. The admin may untick rows; Apply sends the ticked rows (1–500). Preview writes nothing.
- **AC-18 Rule and rounding (D5).** Modes: **% change** up or down (0.1–100.0 up, 0.1–90.0 down, at most one decimal), **₹ change** up or down (whole rupees, 1–1,00,000), **Set to ₹** (whole rupees, 1–10,00,000). New price = rule applied to the old price, then rounded to the nearest whole rupee, halves up, computed in integer/numeric arithmetic in Postgres (never floating point). Examples: ₹49.50 +10 % → 54.45 → **₹54**; ₹45 +10 % → 49.50 → **₹50**; ₹49.50 + ₹10 → 59.50 → **₹60**; ₹120 −15 % → **₹102**; Set ₹99 → **₹99**. A row whose new price and MRP equal the old ones is "No change": not updated and not audited.
- **AC-19 MRP (Q4, D4).** MRP is unchanged unless "Change MRP by the same rule" is ticked; then the new MRP is the same rule and rounding applied to the old MRP. The tick is refused with "Set to ₹" (`VALIDATION_FAILED`, field `applyToMrp`).
- **AC-20 Row rules.** A row is invalid when: new price < ₹1 (`PRICE_NOT_POSITIVE`, e.g. ₹1 −90 % → ₹0); new price > ₹10,00,000 (`PRICE_TOO_HIGH`); new MRP > ₹10,00,000 when MRP changes (`MRP_TOO_HIGH`); new price > new MRP (`PRICE_ABOVE_MRP`). The preview marks each invalid row with its code and the SKU.
- **AC-21 All or nothing (Q4).** Apply runs in one Postgres transaction. If any sent row is invalid under AC-20 when re-computed at apply time, the whole batch is refused with `BULK_PRICE_INVALID` (409, `details.rows = [{ variantId, sku, code }]` for every invalid row) and **0 prices change and 0 audit entries are written**. Otherwise every changed row is updated (price and, when ticked, MRP) and unchanged rows are untouched. The result reports `changed` and `unchanged` counts.
- **AC-22 Preview must still hold (D6).** Apply sends, per row, the old price and MRP the preview showed. If any row's current price or MRP differs, the batch is refused with `CONFLICT` (409, `details.variantIds`; the page names the SKUs from its preview rows), nothing is written, and the page asks for a new preview. A change of only the active flag is not stale. An unknown variant id → `VARIANT_UNAVAILABLE`. Duplicate ids, mismatched array lengths or 0 rows → `VALIDATION_FAILED`; > 500 rows → `BULK_TOO_MANY`. Inactive variants may be repriced.
- **AC-23 Audit with batch id (D7).** Each changed variant gets exactly one `product_variant.updated` entry, written by the 03a trigger with the same `changes` as a single edit (only the fields that changed, `{old, new}` in paise), `actor_id` = SA, `source = 'app'`, `sku`, `product_id`, plus `batch_id` (one uuid shared by the batch) and `batch_rule = { mode, value, apply_to_mrp }` (`value` in basis points for %, in paise otherwise). A 500-variant batch writes exactly 500 entries with one `batch_id`. Entries from single edits, activation and creation have exactly the 03a key set (03a AC-27 and `23_catalogue_audit` unchanged). The 03a product History page shows batch entries like any other.
- **AC-24 Idempotent apply.** The preview page renders a hidden `idempotencyKey`; `batch_id = idFromKey(userId, key)` (03a `src/server/http/idempotency.ts`). Re-submitting the same key returns success with `replayed = true` and writes nothing, as long as the batch's audited variants are a subset of the sent rows; otherwise `IDEMPOTENCY_CONFLICT`. Two concurrent submits of one key produce one batch.
- **AC-25 Concurrency.** A 03a single-variant edit form loaded before a batch touched that variant gets `CONFLICT` on save (03a AC-34 unchanged; `updated_at` moved). Two overlapping batches: the second gets `CONFLICT` (AC-22) after the first commits; neither deadlocks (rows are locked in id order).
- **AC-26 Storefront.** New prices appear on storefront HTML on the next request and in `/api/v1/catalogue/*` within 60 s (02 cache, unchanged). 02 DTOs, routes and visibility are unchanged. Prices are frozen at checkout (principle 4): no order data exists yet [Certain], and 05 must copy price and MRP into order lines.

### US-5 Access control
- **AC-27 Pages.** Server-checked (`requireRole` / page action check); hiding a link is never the control.

  | Route | SA | IO | FO | PC | PR | customer | anon |
  |---|---|---|---|---|---|---|---|
  | `/admin/inventory/low-stock` | ✓ | ✓ | 403 | 403 | 403 | 403 | → sign-in |
  | `/admin/inventory/variants/<id>/adjust` | ✓ | ✓ | 403 | 403 | 403 | 403 | → sign-in |
  | `/admin/inventory/variants/<id>/history` | ✓ | ✓ | 403 | 403 | 403 | 403 | → sign-in |
  | `/admin/catalogue/prices` | ✓ | 403 | 403 | 403 | 403 | 403 | → sign-in |
  | `/admin` low-stock card | shown | shown | hidden | hidden | hidden | 403 | → sign-in |
- **AC-28 Actions.** `adjustStockAction` refuses FO, PC, PR and customer with `FORBIDDEN` and anon with `UNAUTHENTICATED` (`write.stock`). `applyBulkPricesAction` (and the preview read) refuse IO, FO, PC, PR and customer with `FORBIDDEN` (`write.catalogue`). Nothing is written. No new `ACTION_ROLES` key is added [Certain: `tests/unit/admin/action-roles.test.ts` pins the map exactly].
- **AC-29 Database functions** (the real control):

  | Function | SA | IO | FO / PC / PR / customer | anon | service_role |
  |---|---|---|---|---|---|
  | `adjust_stock` | ok | ok | `42501` | `42501` (no EXECUTE) | `42501` (no EXECUTE, D7) |
  | `admin_stock_history` | rows | rows | 0 rows | `42501` | `42501` |
  | `admin_low_stock` | rows | rows | 0 rows | `42501` | `42501` |
  | `bulk_price_preview` | ok | `42501` | `42501` | `42501` | `42501` |
  | `bulk_price_apply` | ok | `42501` | `42501` | `42501` | `42501` |

  New `private.*` functions are executable by no API role. The low-stock threshold stays editable by SA only (Q5; 02 `product_variants_update_admin` policy unchanged [Certain]).
- **AC-30 Explicit grants.** `supabase/tests/19_api_grants.test.sql` gains exactly five function rows, each → `{authenticated}`: `adjust_stock(uuid, integer, text, text, integer, text)`, `admin_stock_history(uuid, stock_movement_type[], timestamp with time zone, timestamp with time zone, integer, integer)`, `admin_low_stock(stock_status, integer, integer)`, `bulk_price_preview(text, uuid, boolean, text, bigint, boolean)`, `bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)` (plan 52 → 57). Every other row is unchanged: no table or column privilege changes (the new `reason_code` column is covered by the existing table-level SELECT grants).

### US-6 Must not change (regression)
- **AC-31 Storefront and public API unchanged.** Every 02 test passes unchanged: routes, DTOs, visibility, 60 s cache, no stock numbers or thresholds in public output, raw catalogue tables staff-only.
- **AC-32 Stock core unchanged.** `receive_stock`, `reserve_stock`, `release_stock`, `stock_ledger_drift` keep their signatures, bodies and grants; the `inventory_levels` write guard, the `reserved ≤ on_hand` CHECK and the append-only triggers are untouched. `stock_movement_type` gains only `adjust`; every existing row satisfies the new constraints.
- **AC-33 03a unchanged.** `admin_products`, `admin_stock_variants`, `reorder_product_images`, single price edits and their concurrency check, receive, the SKU lock and the audit key set for non-batch entries behave as before. All 01, 02, 03a and hotfix tests pass unchanged except the two in §6 (D8).
- **AC-34 Zero growth.** Hosted runs only open `/admin/inventory/low-stock`, a history page and `/admin/catalogue/prices` (no preview submitted) read-only, as the fixture SA and IO, and the dashboard card. They never adjust or apply prices. The nightly growth guard counts stay unchanged.

### US-7 Quality
- **AC-35 Speed** (perf job, throwaway stack, 02/03a volume seed of ~5 000 variants; 5 warm-ups then 50 timed calls unless stated):
  - `adjust_stock` p95 ≤ 50 ms in the database.
  - `admin_stock_history` p95 ≤ 150 ms for a variant with 5 000 movements (seeded on the perf stack only), for no filter, a type filter and a date range.
  - `admin_low_stock` p95 ≤ 150 ms (limit 25, limit 1, and `p_status` out of stock).
  - `bulk_price_preview` over a 500-variant selection p95 ≤ 500 ms.
  - `bulk_price_apply` of 500 changed variants: each of 5 timed runs (alternating +10 % / −10 % with MRP ticked, so every run changes all 500) commits in ≤ 2 s and writes exactly 500 audit entries with one `batch_id` (intent metric 3).
  - Page TTFB p95 ≤ 500 ms (`next start`, SA session): `/admin`, `/admin/inventory/low-stock`, a history page; `/admin/catalogue/prices` with a 500-row preview ≤ 1 500 ms.
- **AC-36 No oversell under race.** On two connections, ×20 each: (a) adjust-down vs `reserve_stock` on one variant whose available stock covers only one of them: exactly one succeeds, the other gets `ADJUST_BELOW_RESERVED` or `INSUFFICIENT_STOCK`; (b) adjust vs `receive_stock` with `p_expected_on_hand` set: never a lost update (the adjust either sees the receipt or gets `CONFLICT`); (c) two adjusts with one key: one movement. After each: `reserved ≤ on_hand`, `stock_ledger_drift()` = 0 rows, no `40P01`.
- **AC-37 360 px and accessibility.** Every 03b screen has no horizontal scroll at 360 px and 0 axe violations at 360 and 1280 px; field errors are tied to fields (`aria-describedby`); confirm dialogs trap focus. Titles are unique: `{Page} · Admin · Sannidhi` (03a AC-41). New links on `/admin/inventory` rows must not start with "Receive stock for" (03a e2e counts those links [Certain: `inventory-readonly.spec.ts`, `inventory-receive.spec.ts`]). Part B owns layout.
- **AC-38 Task time (manual checklist on dev, R1 sign-off; intent metric 5).** On a 360 px phone, IO records "5 garlands spoiled" in ≤ 1 minute; SA previews and commits a 10 % rise on one category in ≤ 2 minutes. Done only after Raja OKs the dev migration.

## 2. Functional requirements
- **FR-1 Layering** (as 03a FR-1). Pages and server actions → services in `src/server/services/` → Supabase with the caller's user-scoped client. No service-role key anywhere in 03b.
- **FR-2 Reads.** Low-stock list: `admin_low_stock(p_status, 25, offset)`; counts for the admin card and the "Low stock ({n})" sub-nav link (on `/admin/inventory` and the low-stock page): `admin_low_stock(null, 1, 0)` → `out_count`, `low_count` (the low-stock page reuses them from its own rows when `show` is absent and rows exist). History: `admin_stock_history`. Adjust/history page header: the existing `getVariantForReceive` read (rename allowed: `getVariantForStock`, keep the old export as an alias so 03a unit tests stay green). Bulk prices: `bulk_price_preview`, one call per render (no rule = step 1 selection). Each page ≤ 3 round-trips, no N+1. A page number past the last renders the last page (the service re-reads it).
- **FR-3 Writes = server actions** (03a §5.1 pattern): `adjustStockAction` in `src/app/admin/inventory/actions.ts` (`runAction('write.stock', …)`), `applyBulkPricesAction` in `src/app/admin/catalogue/actions.ts` (`runAction('write.catalogue', …)`). Each validates with Zod, calls one service, returns `ActionResult`, revalidates affected `/admin/` paths only through the unchanged 03a `runAction` (string paths): adjust → `/admin/inventory`, `/admin/inventory/low-stock`, the variant's adjust/history/receive pages, `/admin/catalogue`; prices → `/admin/catalogue`, `/admin/catalogue/prices`. `/admin` and a `'layout'` revalidation are not used (C23): admin pages are dynamic, and `/admin/catalogue` has no layout file.
- **FR-4 Preview is a GET.** `/admin/catalogue/prices?q=&category=&status=&mode=&direction=&value=&mrp=1` renders the preview on the server (works without JavaScript, shareable, no write). The rule is in the URL (Part B §1): a preview URL can be reloaded or shared and never writes. The products-list link passes only `q` and `category` (there `status` means product status). Invalid params are dropped by a lenient parser (03a pattern); a preview is shown only when a complete valid rule is present. Apply is a POST server action carrying the rule and, per ticked row, `variantId:expectedPricePaise:expectedMrpPaise` (hidden fields; ≤ 500 × ~60 bytes, well under the server action body limit).
- **FR-5 Idempotency.** Adjust: hidden `idempotencyKey` (the page renders a UUID v4; the server accepts any 1–255-character key, 03a `IdempotencyKey`, C21) → `'admin-adjust:' + key`. Bulk apply: hidden key → `batch_id = idFromKey(userId, key)`. After success the page re-renders with a fresh key (03a key lifecycle).
- **FR-6 Concurrency.** Adjust: `expectedOnHand` (D2). Bulk: expected old price + MRP per row (D6). Both refuse with `CONFLICT` and current values; neither ever clamps or merges.
- **FR-7 Money and rounding.** Rule values are parsed from strings without floating point: percent "12.5" → 1250 basis points; rupees "1,500" → 150000 paise (03a `Rupees` comma stripping, whole rupees only here). All new prices are computed in Postgres (`private.bulk_price_new`, §4); the TypeScript side never computes a price it writes. The preview's numbers and the applied numbers come from the same function.
- **FR-8 Reason codes** are one list in `src/lib/validation/admin-stock.ts` (`ADJUST_REASONS`, with allowed directions) mirrored by the SQL CHECK; copy under `messages.adminInventory.reasons.*`.
- **FR-9 Error mapping.** `src/server/http/errors.ts` `ADMIN_P0001` gains the §3 codes; the 02 `/api/v1` mapping is unchanged.
- **FR-10 Navigation.** No new admin section. `/admin/inventory` gains the inventory sub-nav ("All variants", "Low stock ({n})") and, per row, adjust and history links (accessible names per AC-37); its intro text stays "Find a variant to receive stock." (03a e2e asserts it). The catalogue sub-nav gains "Bulk prices" for SA only through a new optional `CatalogueSubnav` prop (default off, so the 03a two-link test holds); the products list gains "Update prices for these products" for SA. The three variant stock pages share a variant stock nav (Receive, Adjust, History); the receive page title stays as shipped. The dashboard gains the AC-14 card.
- **FR-11 Copy** under `messages.adminInventory.*` (adjust, history, low stock, reasons) and `messages.adminCatalogue.bulkPrice.*` (no `adminPrices` namespace); copy is keyed by error code and field; raw database text is never shown.

## 3. Non-functional requirements
**Security**
- NFR-S1: every 03b page calls `requireRole('inventory' | 'catalogue')`; `/admin/catalogue/prices` also requires `write.catalogue` (new helper `requirePageAction(section, action)` in `src/server/auth/session.ts`: `requireRole(section)` then `forbidden()` unless the action role is held). Every action calls `requireActionRole` before parsing input.
- NFR-S2: new definer functions use `set search_path = ''`, schema-qualified names, an explicit role check or `is_catalogue_staff()` gate, and are revoked from `public, anon, authenticated, service_role` before their one grant (decision 2026-12-22). Private helpers get no grant.
- NFR-S3: notes are staff text (3–200) with the 02 "No customer details" hint; history shows staff emails only for receive/adjust (AC-9).
- NFR-S4: the batch marker reaches the audit trigger through a transaction-local setting (`sannidhi.price_batch`) set only inside `bulk_price_apply`, the same pattern as `sannidhi.stock_write` [Certain: 02]. PostgREST exposes no way to set it (no `pg_catalog` functions in the exposed schemas; one transaction per request) [Likely].
- NFR-S5: admin pages stay dynamic (no `s-maxage`); stock figures only on SA/IO pages.

**Errors** (01 shape inside `ActionResult`; mapped in `ADMIN_P0001` / constraint table)
| Source | Code | HTTP-equivalent | Field / details |
|---|---|---|---|
| P0001 `INVALID_QUANTITY` (exists) | VALIDATION_FAILED | 400 | `quantity` |
| P0001 `INVALID_ADJUST_REASON` | VALIDATION_FAILED | 400 | `reasonCode` |
| P0001 `INVALID_REASON` (exists; note) | VALIDATION_FAILED | 400 | `note` |
| P0001 `ADJUST_BELOW_RESERVED` | ADJUST_BELOW_RESERVED | 409 | `quantity`; `{ onHand, reserved, maxDecrease }` from the JSON detail |
| P0001 `STOCK_CHANGED` (adjust stale count) | CONFLICT | 409 | `{ onHand, reserved, available }` |
| P0001 `IDEMPOTENCY_CONFLICT`, `VARIANT_UNAVAILABLE` | as 02 | 409 / 404-style | — |
| P0001 `INVALID_IDEMPOTENCY_KEY` (exists) | VALIDATION_FAILED | 400 | — |
| P0001 `INVALID_RANGE` (history) | VALIDATION_FAILED | 400 | `from_date` |
| P0001 `INVALID_PRICE_RULE` | VALIDATION_FAILED | 400 | `value` (or `applyToMrp` per AC-19, decided in Zod first) |
| P0001 `INVALID_SELECTION` | VALIDATION_FAILED | 400 | — |
| P0001 `BULK_TOO_MANY` | BULK_TOO_MANY | 400 | `{ count, max: 500 }` |
| P0001 `PRICES_CHANGED` | CONFLICT | 409 | `{ variantIds }` |
| P0001 `BULK_PRICE_INVALID` | BULK_PRICE_INVALID | 409 | `{ rows: [{ variantId, sku, code }] }` |
| `23514` `stock_movements_adjust_reason` / `stock_movements_delta_shape` | VALIDATION_FAILED | 400 | backstop only |
| `23514` `inventory_levels_reserved_bounds` | ADJUST_BELOW_RESERVED | 409 | backstop only |
| `42501` | FORBIDDEN | 403 | — |
`STOCK_CHANGED` and `PRICES_CHANGED` are new names on purpose: the existing `STALE_WRITE` maps to the image-order copy [Certain: `errors.ts`]. JSON details are parsed defensively (numbers and uuids only), as `variantIdsFrom` does.

**Performance:** AC-35. History uses the existing `stock_movements_variant_idx (variant_id, created_at desc)` [Certain]. Low stock scans variants ⋈ levels (≈ 5 k rows; fine [Likely]); no new index. Batch replay lookup uses a new partial index on `audit_log ((details->>'batch_id'))`.

**Concurrency:** adjust locks one `inventory_levels` row `FOR UPDATE` after the idempotency advisory lock, exactly like receive, so it serialises with reserve/release/receive and cannot deadlock with them (one row) [Likely]. Bulk apply locks `product_variants` rows `FOR NO KEY UPDATE` in id order; stock functions take only `FOR KEY SHARE` on variants (FK from `stock_movements`), which does not conflict [Certain: Postgres lock matrix], and 03a single edits lock one row.

**Accessibility:** AC-37. **Data and privacy:** no new personal data; fixtures invented; `.test` users.

## 4. Data model changes
Schema lock: 03b. **Two migrations** (enum value must be committed before any statement uses it), two rollbacks. One new column, one enum value, two constraint changes, one index, five public functions, four private functions, one private trigger function replaced. No new table. After applying locally run `npm run db:types` and commit `src/types/database.ts` (enum gains `adjust`, `stock_movements.reason_code`, five functions). Pushing to dev needs Raja's OK and comes **after** 03a's `20261223000100` (still pending on dev [Certain: roadmap]).

### Migration 1 — `supabase/migrations/20261224000100_stock_adjust_type.sql`
```sql
-- 03b-stock-ops-pricing · part 1 of 2: the 'adjust' movement type.
-- Own file because a new enum value cannot be used in the transaction that adds it (Postgres: "unsafe use of
-- new value"); part 2 (20261224000200) uses it in CHECK constraints and functions.
-- Rollback (manual only): supabase/rollbacks/20261224000100_stock_adjust_type.down.sql
alter type public.stock_movement_type add value if not exists 'adjust' after 'release';
```
[Likely] The Supabase CLI applies each migration file in its own transaction, so part 2 sees the committed value; if it did not, the first CI stack start fails loudly at part 2 (no silent risk). A third file would not help in that case; the fallback (C24) is to write the two section-1 CHECKs with `movement_type::text = 'adjust'` / `movement_type::text <> 'adjust'` (no enum literal is read; plpgsql bodies are not evaluated at create time), decided by the architect.

### Migration 2 — `supabase/migrations/20261224000200_stock_ops_pricing.sql`
```sql
-- 03b-stock-ops-pricing · part 2 of 2: adjust reasons, adjust_stock, stock history, low-stock list,
-- bulk price preview/apply, batch id on catalogue audit.
-- Explicit grants (decision 2026-12-22): every new function is revoked from public, anon, authenticated,
-- service_role before its one grant. Tables: no privilege change.
-- Rollback (manual only): supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql

-- ===== 1. stock_movements: reason code + adjust shape (AC-1, AC-2) =====
alter table public.stock_movements add column reason_code text;

alter table public.stock_movements drop constraint stock_movements_delta_shape;
alter table public.stock_movements add constraint stock_movements_delta_shape check (
     (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
  or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
  or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity)
  or (movement_type = 'adjust'  and reserved_delta = 0 and on_hand_delta in (quantity, -quantity)));

alter table public.stock_movements add constraint stock_movements_adjust_reason check (
     (movement_type <> 'adjust' and reason_code is null)
  or (movement_type = 'adjust' and reason_code is not null and (
          (reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and on_hand_delta < 0)
       or (reason_code = 'found' and on_hand_delta > 0)
       or (reason_code = 'count_correction')
       or (reason_code = 'other' and reason is not null))));

-- ===== 2. adjust_stock (AC-1–AC-7, D2): definer, SA/IO only, one locked row, one ledger row =====
create function public.adjust_stock(p_variant_id uuid, p_delta integer, p_reason_code text, p_note text,
                                    p_expected_on_hand integer, p_idempotency_key text)
returns table (variant_id uuid, on_hand_delta integer, on_hand integer, reserved integer, available integer,
               replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_note     text := nullif(btrim(p_note), '');
  v_prev     record;
  v_on_hand  integer;
  v_reserved integer;
begin
  if not ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 or p_delta not between -100000 and 100000 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_reason_code is null
     or not ((p_reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and p_delta < 0)
             or (p_reason_code = 'found' and p_delta > 0)
             or p_reason_code in ('count_correction', 'other')) then
    raise exception 'INVALID_ADJUST_REASON' using errcode = 'P0001';
  end if;
  if (v_note is not null and char_length(v_note) not between 3 and 200)
     or (v_note is null and p_reason_code = 'other') then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;
  perform private.check_stock_call('adjust', null, false, p_idempotency_key);   -- length check + advisory lock

  select m.variant_id, m.on_hand_delta, m.reason_code into v_prev
  from public.stock_movements m
  where m.movement_type = 'adjust' and m.idempotency_key = p_idempotency_key
  limit 1;
  if found then
    if v_prev.variant_id <> p_variant_id or v_prev.on_hand_delta <> p_delta
       or v_prev.reason_code <> p_reason_code then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return query
      select il.variant_id, p_delta, il.on_hand, il.reserved, il.on_hand - il.reserved, true
      from public.inventory_levels il where il.variant_id = p_variant_id;
    return;
  end if;

  select il.on_hand, il.reserved into v_on_hand, v_reserved
  from public.inventory_levels il where il.variant_id = p_variant_id for update;
  if not found then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  end if;
  if p_expected_on_hand is not null and p_expected_on_hand <> v_on_hand then
    raise exception 'STOCK_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('on_hand', v_on_hand, 'reserved', v_reserved,
                                  'available', v_on_hand - v_reserved)::text;
  end if;
  if v_on_hand + p_delta < v_reserved then
    raise exception 'ADJUST_BELOW_RESERVED' using errcode = 'P0001',
      detail = jsonb_build_object('on_hand', v_on_hand, 'reserved', v_reserved,
                                  'max_decrease', v_on_hand - v_reserved)::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set on_hand = il.on_hand + p_delta
    where il.variant_id = p_variant_id
    returning il.variant_id as vid, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reason, reason_code, idempotency_key, actor_id)
    select u.vid, 'adjust', abs(p_delta), p_delta, 0, u.oh, u.rs, v_note, p_reason_code,
           p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, p_delta, u.oh, u.rs, u.oh - u.rs, false from upd u;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- ===== 3. stock history (AC-8–AC-11, D3): definer read, catalogue staff only, 0 rows otherwise =====
create function public.admin_stock_history(p_variant_id uuid, p_types public.stock_movement_type[] default null,
                                           p_from timestamptz default null, p_to timestamptz default null,
                                           p_limit integer default 25, p_offset integer default 0)
returns table (movement_id uuid, created_at timestamptz, movement_type public.stock_movement_type,
               quantity integer, on_hand_delta integer, reserved_delta integer,
               on_hand_after integer, reserved_after integer, reason_code text, note text, reference text,
               actor_kind text, actor_email text, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_from is not null and p_to is not null and p_from >= p_to then
    raise exception 'INVALID_RANGE' using errcode = 'P0001';
  end if;
  if not (select public.is_catalogue_staff()) then
    return;
  end if;
  return query
  select m.id, m.created_at, m.movement_type, m.quantity, m.on_hand_delta, m.reserved_delta,
         m.on_hand_after, m.reserved_after, m.reason_code, m.reason, m.reference,
         case when m.actor_id is null then 'system'
              when m.movement_type not in ('receive', 'adjust') then 'order'
              when pr.id is null then 'former_staff'
              else 'staff' end,
         case when m.movement_type in ('receive', 'adjust') then pr.email end,
         count(*) over ()
  from public.stock_movements m
  left join public.profiles pr on pr.id = m.actor_id and m.movement_type in ('receive', 'adjust')
  where m.variant_id = p_variant_id
    and (p_types is null or cardinality(p_types) = 0 or m.movement_type = any (p_types))
    and (p_from is null or m.created_at >= p_from)
    and (p_to is null or m.created_at < p_to)
  order by m.created_at desc, m.id desc
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 100000);
end $$;

-- ===== 4. low-stock list (AC-12–AC-15): definer read, catalogue staff only, 0 rows otherwise =====
-- out_count / low_count cover the whole list whatever p_status is (admin card, sub-nav, summary line)
create function public.admin_low_stock(p_status public.stock_status default null,
                                       p_limit integer default 25, p_offset integer default 0)
returns table (variant_id uuid, sku text, label text, label_ta text, product_id uuid, product_name text,
               product_name_ta text, on_hand integer, reserved integer, available integer,
               low_stock_threshold integer, stock_status public.stock_status, total_count bigint,
               out_count bigint, low_count bigint)
language sql stable security definer set search_path = '' as $$
  with l as (
    select pv.id, pv.sku, pv.label, pv.label_ta, p.id as pid, p.name, p.name_ta, il.on_hand, il.reserved,
           il.on_hand - il.reserved as avail, pv.low_stock_threshold as thr, pv.sort_order,
           (case when il.on_hand - il.reserved <= 0 then 'out_of_stock' else 'low_stock' end)::public.stock_status as st
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.inventory_levels il on il.variant_id = pv.id
    where (select public.is_catalogue_staff())
      and pv.is_active and p.is_active
      and il.on_hand - il.reserved <= pv.low_stock_threshold
  ), c as (
    select l.*, count(*) filter (where l.st = 'out_of_stock') over () as oc,
                count(*) filter (where l.st = 'low_stock') over () as lc
    from l
  )
  select c.id, c.sku, c.label, c.label_ta, c.pid, c.name, c.name_ta, c.on_hand, c.reserved, c.avail, c.thr, c.st,
         count(*) over (), c.oc, c.lc
  from c
  where p_status is null or c.st = p_status          -- 'in_stock' matches nothing
  order by c.avail, lower(c.name), c.sort_order, c.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;

-- ===== 5. bulk price helpers (private; AC-18–AC-20, D4, D5) =====
-- rule: percent = signed basis points, one decimal (-9000..10000, multiple of 10, not 0); amount = signed
-- paise, whole rupees (|v| 100..10000000); set = paise, whole rupees (100..100000000), MRP never changes with set (D4)
create function private.bulk_price_check_rule(p_mode text, p_value bigint, p_apply_to_mrp boolean)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_mode is null or p_value is null or p_apply_to_mrp is null
     or not ((p_mode = 'percent' and p_value between -9000 and 10000 and p_value <> 0 and p_value % 10 = 0)
          or (p_mode = 'amount' and abs(p_value) between 100 and 10000000 and p_value % 100 = 0)
          or (p_mode = 'set' and p_value between 100 and 100000000 and p_value % 100 = 0 and not p_apply_to_mrp)) then
    raise exception 'INVALID_PRICE_RULE' using errcode = 'P0001';
  end if;
end $$;

-- new amount in paise, rounded to the nearest whole rupee, halves up (round(numeric) rounds half away from 0)
create function private.bulk_price_new(p_old bigint, p_mode text, p_value bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case p_mode
    when 'percent' then (round(p_old::numeric * (10000 + p_value) / 1000000) * 100)::bigint
    when 'amount'  then (round((p_old + p_value)::numeric / 100) * 100)::bigint
    when 'set'     then p_value
  end
$$;

create function private.bulk_price_row_error(p_new_price bigint, p_new_mrp bigint, p_mrp_changed boolean)
returns text language sql immutable set search_path = '' as $$
  select case when p_new_price < 100 then 'PRICE_NOT_POSITIVE'
              when p_new_price > 100000000 then 'PRICE_TOO_HIGH'
              when p_mrp_changed and p_new_mrp > 100000000 then 'MRP_TOO_HIGH'
              when p_new_price > p_new_mrp then 'PRICE_ABOVE_MRP' end
$$;

-- ===== 6. bulk price preview (AC-17–AC-20): definer, SA only, writes nothing =====
create function public.bulk_price_preview(p_q text, p_category_id uuid, p_active boolean,
                                          p_mode text, p_value bigint, p_apply_to_mrp boolean)
returns table (variant_id uuid, sku text, label text, product_id uuid, product_name text,
               variant_is_active boolean, old_price_paise bigint, new_price_paise bigint,
               old_mrp_paise bigint, new_mrp_paise bigint, changed boolean, error_code text, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_q     text;
  v_count bigint;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_mode is not null or p_value is not null or coalesce(p_apply_to_mrp, false) then
    perform private.bulk_price_check_rule(p_mode, p_value, p_apply_to_mrp);   -- a rule
  end if;                                                                     -- else: selection only (step 1)
  v_q := private.admin_search_like(p_q);   -- 03a: blank → null; 1 or > 100 chars → 22023

  select count(*) into v_count
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  join public.categories c on c.id = p.category_id
  where (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
    and (p_active is null or pv.is_active = p_active)
    and (v_q is null or pv.sku like upper(v_q) || '%' escape '\'
         or p.name ilike '%' || v_q || '%' escape '\' or p.name_ta ilike '%' || v_q || '%' escape '\');
  if v_count > 500 then
    raise exception 'BULK_TOO_MANY' using errcode = 'P0001',
      detail = jsonb_build_object('count', v_count, 'max', 500)::text;
  end if;

  return query
  with s as (
    select pv.id, pv.sku, pv.label, p.id as pid, p.name, pv.is_active, pv.price_paise as op, pv.mrp_paise as om,
           pv.sort_order
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.categories c on c.id = p.category_id
    where (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
      and (p_active is null or pv.is_active = p_active)
      and (v_q is null or pv.sku like upper(v_q) || '%' escape '\'
           or p.name ilike '%' || v_q || '%' escape '\' or p.name_ta ilike '%' || v_q || '%' escape '\')
  ), n as (
    select s.*, case when p_mode is null then s.op else private.bulk_price_new(s.op, p_mode, p_value) end as np,
           case when p_mode is not null and p_apply_to_mrp then private.bulk_price_new(s.om, p_mode, p_value)
                else s.om end as nm
    from s
  )
  select n.id, n.sku, n.label, n.pid, n.name, n.is_active, n.op, n.np, n.om, n.nm,
         (n.np <> n.op or n.nm <> n.om), private.bulk_price_row_error(n.np, n.nm, n.nm <> n.om), v_count
  from n
  order by lower(n.name), n.sort_order, n.id;
end $$;

-- ===== 7. bulk price apply (AC-21–AC-25, D6): definer, SA only, all or nothing =====
create function public.bulk_price_apply(p_mode text, p_value bigint, p_apply_to_mrp boolean,
                                        p_variant_ids uuid[], p_expected_price_paise bigint[],
                                        p_expected_mrp_paise bigint[], p_batch_id uuid)
returns table (variant_id uuid, sku text, old_price_paise bigint, new_price_paise bigint,
               old_mrp_paise bigint, new_mrp_paise bigint, changed boolean, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_n      integer := coalesce(cardinality(p_variant_ids), 0);
  v_done   uuid[];
  v_bad    uuid[];
  v_errors jsonb;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.bulk_price_check_rule(p_mode, p_value, p_apply_to_mrp);
  if p_batch_id is null then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;
  if v_n > 500 then
    raise exception 'BULK_TOO_MANY' using errcode = 'P0001',
      detail = jsonb_build_object('count', v_n, 'max', 500)::text;
  end if;
  if v_n = 0
     or coalesce(cardinality(p_expected_price_paise), -1) <> v_n
     or coalesce(cardinality(p_expected_mrp_paise), -1) <> v_n
     or array_position(p_variant_ids, null) is not null
     or array_position(p_expected_price_paise, null) is not null
     or array_position(p_expected_mrp_paise, null) is not null
     or (select count(distinct x) from unnest(p_variant_ids) x) <> v_n then
    raise exception 'INVALID_SELECTION' using errcode = 'P0001';
  end if;

  -- idempotency: one batch per key; a replay returns what the batch did
  perform pg_advisory_xact_lock(hashtextextended('price-batch:' || p_batch_id::text, 0));
  select array_agg(a.entity_id) into v_done
  from public.audit_log a
  where a.details ? 'batch_id' and a.details ->> 'batch_id' = p_batch_id::text
    and a.entity_type = 'product_variants';
  if v_done is not null then
    if not (v_done <@ p_variant_ids) then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return query
      select pv.id, pv.sku,
             coalesce((a.details -> 'changes' -> 'price_paise' ->> 'old')::bigint, pv.price_paise), pv.price_paise,
             coalesce((a.details -> 'changes' -> 'mrp_paise' ->> 'old')::bigint, pv.mrp_paise), pv.mrp_paise,
             a.id is not null, true
      from unnest(p_variant_ids) as l(id)
      join public.product_variants pv on pv.id = l.id
      left join public.audit_log a on a.entity_id = pv.id and a.entity_type = 'product_variants'
                                  and a.details ? 'batch_id' and a.details ->> 'batch_id' = p_batch_id::text
      order by pv.id;
    return;
  end if;

  -- lock in id order (deadlock-free between batches); NO KEY UPDATE does not block stock FK key-share locks
  perform 1 from public.product_variants pv where pv.id = any (p_variant_ids) order by pv.id for no key update;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(p_variant_ids) as l(id) left join public.product_variants pv on pv.id = l.id
  where pv.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(p_variant_ids, p_expected_price_paise, p_expected_mrp_paise) as l(id, ep, em)
  join public.product_variants pv on pv.id = l.id
  where pv.price_paise <> l.ep or pv.mrp_paise <> l.em;
  if v_bad is not null then
    raise exception 'PRICES_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select jsonb_agg(jsonb_build_object('variant_id', x.id, 'sku', x.sku, 'code', x.err) order by x.sku) into v_errors
  from (select pv.id, pv.sku,
               private.bulk_price_row_error(
                 private.bulk_price_new(pv.price_paise, p_mode, p_value),
                 case when p_apply_to_mrp then private.bulk_price_new(pv.mrp_paise, p_mode, p_value) else pv.mrp_paise end,
                 p_apply_to_mrp and private.bulk_price_new(pv.mrp_paise, p_mode, p_value) <> pv.mrp_paise) as err
        from public.product_variants pv where pv.id = any (p_variant_ids)) x
  where x.err is not null;
  if v_errors is not null then
    raise exception 'BULK_PRICE_INVALID' using errcode = 'P0001',
      detail = jsonb_build_object('rows', v_errors)::text;
  end if;

  perform set_config('sannidhi.price_batch',
    jsonb_build_object('id', p_batch_id,
                       'rule', jsonb_build_object('mode', p_mode, 'value', p_value, 'apply_to_mrp', p_apply_to_mrp))::text,
    true);
  return query
  with calc as (
    select pv.id, pv.sku, pv.price_paise as op, pv.mrp_paise as om,
           private.bulk_price_new(pv.price_paise, p_mode, p_value) as np,
           case when p_apply_to_mrp then private.bulk_price_new(pv.mrp_paise, p_mode, p_value) else pv.mrp_paise end as nm
    from public.product_variants pv where pv.id = any (p_variant_ids)
  ), upd as (
    update public.product_variants pv set price_paise = c.np, mrp_paise = c.nm
    from calc c
    where pv.id = c.id and (c.np <> c.op or c.nm <> c.om)
    returning pv.id
  )
  select c.id, c.sku, c.op, c.np, c.om, c.nm, (u.id is not null), false
  from calc c left join upd u on u.id = c.id
  order by c.id;
  perform set_config('sannidhi.price_batch', '', true);
end $$;

-- ===== 8. catalogue audit: batch marker on variant updates (AC-23, D7) =====
-- Same body as 03a section 4 plus the v_batch lines; entries outside a batch keep exactly the 03a keys.
create or replace function private.audit_catalogue_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_action  text;
  v_details jsonb;
  v_batch   jsonb := nullif(current_setting('sannidhi.price_batch', true), '')::jsonb;
begin
  if tg_table_name = 'product_variants' then
    if tg_op = 'INSERT' then
      v_action  := 'product_variant.created';
      v_changes := jsonb_build_object(
        'price_paise', jsonb_build_object('old', null, 'new', new.price_paise),
        'mrp_paise',   jsonb_build_object('old', null, 'new', new.mrp_paise),
        'is_active',   jsonb_build_object('old', null, 'new', new.is_active));
    else
      v_action := 'product_variant.updated';
      if old.price_paise is distinct from new.price_paise then
        v_changes := v_changes || jsonb_build_object('price_paise', jsonb_build_object('old', old.price_paise, 'new', new.price_paise));
      end if;
      if old.mrp_paise is distinct from new.mrp_paise then
        v_changes := v_changes || jsonb_build_object('mrp_paise', jsonb_build_object('old', old.mrp_paise, 'new', new.mrp_paise));
      end if;
      if old.is_active is distinct from new.is_active then
        v_changes := v_changes || jsonb_build_object('is_active', jsonb_build_object('old', old.is_active, 'new', new.is_active));
      end if;
    end if;
    v_details := jsonb_build_object('changes', v_changes, 'source', v_source,
                                    'sku', new.sku, 'product_id', new.product_id);
    if tg_op = 'UPDATE' and v_batch is not null then
      v_details := v_details || jsonb_build_object('batch_id', v_batch ->> 'id', 'batch_rule', v_batch -> 'rule');
    end if;
  else
    v_action  := case tg_table_name when 'products' then 'product' else 'category' end
                 || case when new.is_active then '.activated' else '.deactivated' end;
    v_details := jsonb_build_object('changes', jsonb_build_object('is_active',
                                      jsonb_build_object('old', old.is_active, 'new', new.is_active)),
                                    'source', v_source, 'slug', new.slug);
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor, v_action, tg_table_name, new.id, v_details);
  return null;
end $$;

create index audit_log_batch_idx on public.audit_log ((details ->> 'batch_id')) where details ? 'batch_id';

-- ===== privileges =====
revoke all on function
  public.adjust_stock(uuid, integer, text, text, integer, text),
  public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer),
  public.admin_low_stock(public.stock_status, integer, integer),
  public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean),
  public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.adjust_stock(uuid, integer, text, text, integer, text),
  public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer),
  public.admin_low_stock(public.stock_status, integer, integer),
  public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean),
  public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  to authenticated;
revoke all on function private.bulk_price_check_rule(text, bigint, boolean),
  private.bulk_price_new(bigint, text, bigint), private.bulk_price_row_error(bigint, bigint, boolean),
  private.audit_catalogue_change()
  from public, anon, authenticated, service_role;
-- private helpers: no grant (called only inside the definer functions, which run as their owner).
-- tables: no privilege change; reason_code is covered by the existing table-level SELECT grants.
```

Notes for the builder:
- `create or replace` of `private.audit_catalogue_change` keeps its owner and ACL and the 03a triggers [Certain: Postgres semantics]; the body must equal 03a's byte for byte apart from the `v_batch` declaration and the three-line `if tg_op = 'UPDATE' and v_batch …` block.
- `p_delta not between -100000 and 100000` avoids `abs(integer)` overflow on `-2147483648`; `abs(p_delta)` is only reached after that check.
- `check_stock_call('adjust', …)` reuses the 02 advisory-lock key scheme (`stock:adjust:<key>`), so adjust keys never collide with receive keys [Certain: 02 body].
- `p_delta` and `on_hand_delta` are integers; `quantity > 0` stays (intent constraint) [Certain].
- The bulk functions reuse `private.admin_search_like` (03a) for `q`, so the 2–100 rule and LIKE escaping are identical to the admin lists.
- `bulk_price_apply` re-computes every new value from the locked rows; it never trusts a client-sent new price.
- The `set_config('sannidhi.price_batch', '', true)` reset after `return query` matters: a later statement in the same transaction (tests run many statements in one transaction) must not inherit the batch marker. Part C should assert a single edit after a batch in one transaction carries no `batch_id`.
- `admin_stock_history` is `plpgsql` (to raise `INVALID_RANGE` before the staff gate, like 03a's `admin_search_like`); `admin_low_stock` is `sql`, gated like `admin_stock_variants`.
- Seeds unchanged: `supabase/seed.sql` and the volume seed write no adjust rows; e2e and DB tests create their own adjusts on throwaway stacks. The perf stack seeds 5 000 movements on one variant through `private.receive_stock_core` (as postgres) for AC-35.

### Rollback 1 — `supabase/rollbacks/20261224000100_stock_adjust_type.down.sql` (by hand only)
```sql
-- Postgres cannot drop an enum value in place. The 'adjust' label is harmless without rollback 2's objects
-- (no constraint admits it once 20261224000200 is rolled back), so this rollback is a deliberate no-op.
begin;
commit;
```

### Rollback 2 — `supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql` (by hand only; dev only with Raja's OK)
```sql
begin;
do $$ begin
  if exists (select 1 from public.stock_movements m where m.movement_type = 'adjust') then
    raise exception 'ROLLBACK_BLOCKED: adjust movements exist and the ledger is append-only';
  end if;
end $$;
drop function if exists public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid);
drop function if exists public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean);
drop function if exists public.admin_low_stock(public.stock_status, integer, integer);
drop function if exists public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer);
drop function if exists public.adjust_stock(uuid, integer, text, text, integer, text);
drop function if exists private.bulk_price_row_error(bigint, bigint, boolean), private.bulk_price_new(bigint, text, bigint),
  private.bulk_price_check_rule(text, bigint, boolean);
drop index if exists public.audit_log_batch_idx;
-- restore the 03a trigger body: paste section 4's `create or replace function private.audit_catalogue_change()`
-- from 20261223000100_admin_catalogue.sql verbatim here (the builder writes it out in full; no \i includes)
alter table public.stock_movements drop constraint if exists stock_movements_adjust_reason;
alter table public.stock_movements drop constraint if exists stock_movements_delta_shape;
alter table public.stock_movements add constraint stock_movements_delta_shape check (
     (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
  or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
  or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity));
alter table public.stock_movements drop column if exists reason_code;
commit;
-- audit_log entries with batch_id stay (append-only); prices changed by batches stay.
```

## 5. API & interfaces

### 5.1 Write surface
Server actions only, as 03a §5.1; no `/api/v1` routes (admin is web-only). Services are HTTP-free, so a later route is a thin wrapper.

### 5.2 Types and validation (`src/lib/validation/admin-stock.ts`, new; zod v4; reuses `IdempotencyKey`, `Rupees` from 03a)
```ts
export const ADJUST_REASONS = {
  damaged: ['down'], expired: ['down'], lost: ['down'], returned_to_supplier: ['down'],
  found: ['up'], count_correction: ['up', 'down'], other: ['up', 'down'],
} as const;                                                    // mirrors stock_movements_adjust_reason (D1)
export type AdjustReason = keyof typeof ADJUST_REASONS;
export const AdjustInput = z.object({
  variantId: z.uuid(), direction: z.enum(['up', 'down']),
  quantity: z.coerce.number().int().min(1).max(100_000),      // action maps a blank field to NaN first (C22)
  reasonCode: z.enum(Object.keys(ADJUST_REASONS) as [AdjustReason, ...AdjustReason[]]),
  note: z.string().trim().max(200).transform(s => (s === '' ? null : s)).pipe(z.string().min(3).nullable()),
  expectedOnHand: z.coerce.number().int().min(0),              // blank → NaN first, never 0 (C22)
  idempotencyKey: IdempotencyKey,
}).strict()
  .refine(v => (ADJUST_REASONS[v.reasonCode] as readonly string[]).includes(v.direction), { path: ['reasonCode'] })
  .refine(v => v.reasonCode !== 'other' || v.note !== null, { path: ['note'] });   // D1
// delta = direction === 'up' ? quantity : -quantity

export const MOVEMENT_TYPES = ['receive', 'adjust', 'reserve', 'release'] as const;
export const StockHistoryQuery = z.object({
  type: z.enum(MOVEMENT_TYPES).optional(),                      // URL ?type= (one value) → p_types [type]
  from_date: z.iso.date().optional(), to_date: z.iso.date().optional(),   // Asia/Kolkata, inclusive
  page: z.coerce.number().int().min(1).max(4001).optional(),
});   // lenient URL parse: each key alone; drops both dates when from_date > to_date; `from` = back-link origin
export const LowStockQuery = z.object({
  show: z.enum(['out', 'low']).optional(),                      // → p_status out_of_stock | low_stock
  page: z.coerce.number().int().min(1).max(401).optional(),
});   // lenient, as above

export const BulkPriceRule = z.object({
  mode: z.enum(['percent', 'amount', 'set']),
  direction: z.enum(['up', 'down']).optional(),                 // required for percent/amount
  value: z.string(), applyToMrp: z.boolean(),                  // no coercion: 'false' would coerce to true (C22);
                                                                // form/URL '1' → true, anything else → false
}).strict();
// superRefine (D4, D5): percent /^\d{1,3}(\.\d)?$/, 0.1..100 up / 0.1..90 down;
// amount: Rupees, whole, 1..100_000; set: Rupees, whole, 1..1_000_000; set → applyToMrp must be false (path applyToMrp).
// toDbRule(rule): { p_mode, p_value } — percent → signed basis points (string arithmetic, "12.5" → 1250);
// amount → signed paise; set → paise.
export const BulkPriceFilter = z.object({
  q: z.string().trim().min(2).max(100).optional(), category: z.uuid().optional(),
  status: z.enum(['active', 'inactive']).optional(),            // variant is_active → p_active
});
export const BulkPriceApplyInput = z.object({
  rule: BulkPriceRule,
  rows: z.array(z.object({ variantId: z.uuid(), expectedPricePaise: z.number().int().positive(),
                           expectedMrpPaise: z.number().int().positive() })).min(1).max(500),
  idempotencyKey: IdempotencyKey,
}).strict();   // form field `row` = "<uuid>:<pricePaise>:<mrpPaise>", repeated
```

### 5.3 Services (`import 'server-only'`, take `Db`)
```ts
// src/server/services/stock.ts (additions)
adjustStock(db, input: { variantId; delta: number; reasonCode: AdjustReason; note: string | null;
                         expectedOnHand: number; idempotencyKey: string })
  : Promise<{ onHand; reserved; available; replayed }>
  // rpc adjust_stock(variantId, delta, reasonCode, note, expectedOnHand, 'admin-adjust:' + key)
stockHistory(db, variantId, q: StockHistoryQuery)
  : Promise<{ items: StockMovementRow[]; total: number }>   // rpc admin_stock_history, 25/page, IST day bounds
listLowStock(db, q: LowStockQuery)
  : Promise<{ items: LowStockRow[]; total: number; out: number; low: number }>   // rpc admin_low_stock(p_status, 25, offset)
lowStockCounts(db): Promise<{ out: number; low: number }>  // rpc admin_low_stock(null, 1, 0) → out_count, low_count, or 0
getVariantForStock = getVariantForReceive                  // alias; header for adjust/history pages
// StockMovementRow: { id; createdAt; type; quantity; onHandDelta; reservedDelta; onHandAfter; reservedAfter;
//                     reasonCode: AdjustReason | null; note: string | null; reference: string | null;
//                     actor: { kind: 'staff' | 'former_staff' | 'system' | 'order'; email: string | null } }

// src/server/services/admin-pricing.ts (new; matches the perf path filter `src/server/services/admin-*`)
previewBulkPrices(db, filter: BulkPriceFilter, rule: BulkPriceRule | null)   // null = step 1 selection
  : Promise<{ rows: BulkPreviewRow[]; total: number; invalidCount: number; changedCount: number }>
applyBulkPrices(db, userId, input: BulkPriceApplyInput)
  : Promise<{ batchId: string; changed: number; unchanged: number; replayed: boolean }>
  // batchId = idFromKey(userId, input.idempotencyKey); rpc bulk_price_apply(mode, value, applyToMrp,
  //   ids[], expectedPrice[], expectedMrp[], batchId); replayed = rows[0].replayed

// src/server/auth/session.ts (addition)
requirePageAction(section: AdminPageSection, action: AdminAction): Promise<StaffCtx>   // NFR-S1, AC-16
```

### 5.4 Routes (Part B owns the screens)
`/admin/inventory/low-stock`, `/admin/inventory/variants/<variantId>/adjust`, `/admin/inventory/variants/<variantId>/history`, `/admin/catalogue/prices`; dashboard card on `/admin`. `/admin/catalogue` and `/admin/inventory` keep their h1 and `{Section} · Sannidhi` titles (01, 03a AC-41).

## 6. Backward compatibility
- **Storefront / public API:** no change (AC-31). Bulk edits reach it through the same columns.
- **Stock core:** additive only (AC-32). The constraint swap re-validates existing rows, all of which satisfy the new shape (same three branches) [Certain].
- **03a:** the audit trigger body gains only the batch branch; `admin_stock_variants`, receive and single edits are untouched (AC-33). `tests/unit/supabase/migration-03a-scope.test.ts` reads only the 03a file, so the 03b migrations do not affect it [Certain]; 03b Part C should add an equivalent scope test for the two 03b files.
- **Existing approved tests that must change (needs Raja approval, D8):**
  1. `supabase/tests/11_inventory_guards.test.sql` line 14: `enum_has_labels('public', 'stock_movement_type', array['receive', 'reserve', 'release'], …)` checks the exact label list [Certain], so it fails once `adjust` exists. Change to `array['receive', 'reserve', 'release', 'adjust']`. Reason: the 02 migration itself planned this value ("03 adds 'adjust'") [Certain].
  2. `supabase/tests/19_api_grants.test.sql`: five new rows (AC-30), `plan(52)` → `plan(57)`. The file's own contract requires this in the same PR [Certain: file header].
- **Tests that stay unchanged (checked):** `e2e/admin/admin-shell.spec.ts` (dashboard keeps `dashboardEmpty`, AC-14); `tests/unit/admin/action-roles.test.ts` (no new `ACTION_ROLES` key); `e2e/helpers/role-matrix.ts` (fixed list of section roots; new pages are tested in new 03b files); `13_catalogue_rls_matrix` (no table or existing function change); `23_catalogue_audit` (non-batch key set unchanged); `tests/unit/supabase/database-types.test.ts` (does not pin `stock_movement_type`) [Certain for each by reading the file]. `inventory-readonly.spec.ts` / `inventory-receive.spec.ts` count "Receive stock for …" links, so new row links need other names (AC-37) [Certain].
- **Test fixtures (tester-owned, not approved tests):** `tests/fixtures/fake-admin-db.ts` lists `stock_movements` columns; the tester adds `reason_code` if the fake is used for 03b.

## 7. Environments and CI
- No new env vars, dependencies or services. No CI workflow change: the perf path filter already covers `src/app/admin/catalogue/**`, `src/app/admin/inventory/**`, `src/server/services/admin-*` and `src/server/services/stock*` [Likely: 03a §7 added these; verify in `ci.yml`].
- Hosted nightly (dev): read-only visits per AC-34. The drift check will report 03b's two migrations until Raja OKs `supabase db push` (after 03a's).
- Dev rollout (Raja's OK each): (1) 03a `20261223000100` if still pending; (2) `20261224000100`; (3) `20261224000200`; (4) one green dev regression; (5) Raja's manual checklist (AC-38).

## 8. Proposed architecture changes (for Raja's approval; architecture.md is edited only after approval)
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-12-22 | Stock adjust via locked definer `adjust_stock` with a fixed reason code (`stock_movements.reason_code`, direction rules in a CHECK) and a stale-count token; never below reserved, refused not clamped | Principle 2; shrinkage reportable | 03b |
| 2026-12-22 | A new enum value ships in its own migration, before any migration that uses it | Postgres cannot use a new enum value in the transaction that adds it | 03b |
| 2026-12-22 | Stock history and low-stock lists through definer reads gated on catalogue staff; staff emails shown only on receive/adjust rows | IO cannot read profiles; customer identities must never surface | 03b |
| 2026-12-22 | Bulk price changes: SA only, ≤ 500 variants per batch, computed and rounded (whole rupees, half up) in Postgres, preview then apply with per-row stale check, all or nothing | Raja Q3/Q4; one source of truth for money maths | 03b |
| 2026-12-22 | Batch edits mark their audit entries with `details.batch_id` / `batch_rule` via a transaction-local setting; no batches table | Traceable bulk edits without changing the audit table | 03b |

## 9. Risks & areas of concern
| Risk | Impact | Mitigation |
|---|---|---|
| CLI applies migrations in one transaction (contrary to [Likely]) | Part 2 fails: "unsafe use of new value" | Fails at the first CI stack start, not silently; fallback: text comparison in the CHECKs (§4 note, C24) |
| Constraint swap on `stock_movements` takes an ACCESS EXCLUSIVE lock and re-scans | Brief stock-write pause on dev/prod when applied | Small table today; applied by hand with Raja's OK; seconds at most [Likely] |
| `sannidhi.price_batch` leaking into later statements of a transaction | Single edits mis-tagged as batch | Reset after the update; Part C asserts it (§4 note) |
| Stale-count guard (D2) refusing often once 07 commits stock on dispatch | Operators retry adjusts on busy items | Refusal shows current figures; revisit in 07 if noisy |
| Percent rounding surprises (₹45 +10 % → ₹50) | Admin expects ₹49.50 | Preview shows every new price before apply; whole-rupee rule is Raja's (Q4) |
| 500-row preview page weight at 360 px | Slow or long page | Part B: compact rows, invalid/changed counts on top; TTFB target AC-35 |
| Emails of staff visible to IO (D3) | Staff privacy | Staff-only page; Raja decides D3 |
| Rollback impossible once an adjust exists | Can't undo migration 2 on dev | Rollback refuses loudly; forward-fix instead (ledger is append-only by design) |
| Bulk apply audit replay lookup scans `audit_log` | Slow replay at volume | Partial expression index `audit_log_batch_idx` |

## 10. Out of scope
Suppliers and purchase orders; CSV import/export; stock transfers or a one-step "move stock between variants" (two adjusts); stocktake sessions; reference numbers on adjusts (e.g. supplier return notes); approval of large adjusts (Q2 (b)); scheduled or timed prices and sale windows; MRP-only bulk edits; undo of a batch (a reverse batch is a new batch); per-store-wide threshold or IO threshold edits (Q5); kit and tier pricing (04); reservation expiry (05); `commit` movements and returns restock (07); low-stock email alerts (07 or later); `/api/v1` admin routes; any hosted Supabase, Vercel or GitHub change without Raja's OK.

---

# Part B — UX flows & screens (designer)
Inputs: 03b intent.md, 03a spec Part B (conventions, components, A11Y format), ui-reference.md, product.md, architecture.md, the shipped 03a code (`src/app/admin/inventory/**`, `src/components/admin/**`, `src/components/ui/**`).
Brand rules (tokens, type, focus, motion, voice) are in ui-reference.md. The 03a ground rules (03a Part B §0) apply unchanged unless this part says otherwise: server is the control, no delete, money typed in rupees and shown with `Intl.NumberFormat('en-IN')`, Tamil values carry `lang="ta"`, dates in Asia/Kolkata as "22 Dec 2026, 4:05 pm" inside `<time datetime>`, copy keyed in `src/lib/i18n/messages/en.ts` (namespaces `adminInventory.*` and `adminCatalogue.*`, bulk prices under `adminCatalogue.bulkPrice.*`), plurals through the plural helper. Error codes are Part A §3's; copy is keyed by code and field. All 01, 02 and 03a A11Y criteria continue to apply.

Role short names: SA store_admin · IO inventory_operator · FO fulfilment_operator · PC priest_coordinator · PR prohithar.

## 0. Ground rules for every 03b screen
- **Server is the control.** Inventory pages call `requireRole('inventory')` (SA, IO). The bulk price page calls `requireRole('catalogue')` and also requires store_admin on the server for the page itself (IO gets the 403 page, not a read-only view, because the page exists only to write). Every write is re-checked in Postgres. Hiding a link is never the control.
- **Stock changes are deltas under a row lock.** Adjust sends the on-hand figure the page showed; if on hand changed since (a receipt or another adjust), nothing is written and the page shows the latest figures (the "Stock changed" state, §4; D2). Receive keeps no such check (03a). Every success box shows the server's returned figures.
- **Idempotent writes.** Adjust and bulk price apply each carry a server-issued Idempotency-Key in a hidden field, kept across retries and refreshes, replaced only after a success is shown (the 03a ReceiveForm pattern).
- **Refuse, never clamp.** A removal that would take available stock below 0 is refused with the real figures. A bulk batch with any invalid row changes nothing. The UI never silently trims a quantity or drops a row.
- **No customer details** in notes. Every free-text field carries the helper "Don't enter customer details."
- **Reasons are codes, labels are copy.** Adjust reasons are stored as codes (`damaged`, `expired`, `lost`, `count_correction`, `found`, `returned_to_supplier`, `other`) and shown through the message catalogue, so Tamil labels are added by key later. Movement types likewise (`receive`, `adjust`, `reserve`, `release`).
- **Tables become cards below 1024 px** (the 03a inventory list pattern: `<table>` with `display: contents`, `<caption class="sr-only">`, `thead` sr-only). Nothing scrolls sideways at 360 px; the bulk preview is no exception.

## 1. Route map
| Route | Screen | SA | IO | FO / PC / PR / customer / anon |
|---|---|---|---|---|
| `/admin` | Admin home: adds the "Stock to check" card (§7) | card shown | card shown | FO/PC/PR: home without the card · customer: 403 · anon: sign-in |
| `/admin/inventory` | Inventory list (03a §10) + inventory sub-nav + Adjust/History links (§3) | ✓ | ✓ | 403 (anon → sign-in) |
| `/admin/inventory/low-stock` | Low-stock list (§6) | ✓ | ✓ | 403 |
| `/admin/inventory/variants/<variantId>/receive` | Receive stock (03a §11) + variant stock nav (§2) | ✓ | ✓ | 403 |
| `/admin/inventory/variants/<variantId>/adjust` | Adjust stock (§4) | ✓ | ✓ | 403 |
| `/admin/inventory/variants/<variantId>/history` | Stock history for one variant (§5) | ✓ | ✓ | 403 |
| `/admin/catalogue/prices` | Bulk price update (§8) | ✓ | **403** (no sub-nav link) | 403 |
| `/admin/catalogue/products/<id>/variants` | 03a Variants list: adds "Adjust" and "History" links (names "Adjust stock for {SKU}", "Stock history for {SKU}"; §9) | ✓ | ✓ | 403 |
| `/admin/catalogue/products/<id>/history` | 03a History: bulk entries carry the batch reference (§9) | ✓ | 403 (unchanged) | 403 |

Unknown or malformed `<variantId>` → admin 404. The 403 page is the 01 AccessDenied content, which names nothing about the refused section.

**Back links and `from`.** The three variant stock pages accept `from` ∈ `inventory` (default) · `low-stock` · `product`. The back link reads "‹ Inventory", "‹ Low stock" or "‹ {product name}" and the variant stock nav carries `from` through, so the user returns to where they started. Invalid values fall back to `inventory`.

**URL state.** Inventory list: unchanged (03a `q`, `stock`, `page`). Low stock: `show` ∈ `out|low` (omitted = both), `page`. History: `type` ∈ `receive|adjust|reserve|release` (one value), `from_date`, `to_date` (YYYY-MM-DD, IST), `page`. Bulk prices: `q`, `category`, `status` ∈ `active|inactive` (selection) and, once a rule is chosen, `mode`, `direction`, `value`, `mrp` (Part A FR-4: a preview URL can be reloaded or shared and never writes; Apply is a POST). All are GET forms that work without JS; invalid values are ignored; a page beyond the last renders the last page.

**Inventory sub-nav** (`/admin/inventory` and `/admin/inventory/low-stock`): `<nav aria-label="Inventory sections">` with "All variants" and "Low stock ({n})". Same style as the 03a CatalogueSubnav (`subnavLink`), 2-column grid below 640 px, 48 px links, `aria-current="page"` on the current one. `{n}` is the low-stock count (§6 rule); when the count can't be loaded the link reads "Low stock" with no number.

**Catalogue sub-nav** (`/admin/catalogue*`): SA sees a third link "Bulk prices" after "Products · Categories". IO sees the two 03a links only. Below 640 px the three links sit in a 3-column grid if each fits at 360 px (≈ 104 px each with 16 px gutters; "Categories" and "Bulk prices" fit at 16 px Noto Sans 600 with 8 px padding), otherwise they wrap to 2 + 1. No horizontal scroll either way.

**Variant stock nav** (the three `/admin/inventory/variants/<id>/*` pages): `<nav aria-label="Stock actions for {SKU}">` with "Receive", "Adjust" and "History", same style, 3 columns at every width (short labels fit at 360 px). This replaces jumping back to the list to switch action.

## 2. Components
Reused as is: AdminPageHeader, AdminPagination, BusyRegion and FilterFormSync, StatusBadge, VariantStockFigures, StockBadge (02), EmptyState, ConfirmDialog, Toast, FormAlert, ErrorSummary, ConflictAlert (the bulk price stale refusal, §8), Button, Input, Select, Textarea, Field, Card, Badge, MoneyInput (for "Set to"), AccessDenied, the 03a `subnavLink` style and the 03a ReceiveForm structure (review → ConfirmDialog → success box; idempotency key in state; "Try again" re-sends the same key).

New (proposed). Shared ones are marked **shared** and the builder places them under `src/components/ui/` or `src/components/admin/`; the rest go under `src/components/admin/inventory/` or `src/components/admin/prices/`.
| Component | Contract |
|---|---|
| **SubNav** (**shared**, `admin/`) | Generalises CatalogueSubnav: props `label`, `items: {key, href, label}[]`, `current`, `columns`. CatalogueSubnav, the inventory sub-nav and the variant stock nav all render through it. Links, not ARIA tabs. |
| **RadioGroup** (**shared**, `ui/`) | `<fieldset>` with `<legend>` (the visible label), optional helper and error linked to the fieldset via `aria-describedby`, one native `<input type="radio">` per option with a visible `<label>` whose whole row (min 48 px tall, full width) is the click target, optional one-line hint per option (ink-600, linked to its radio). Error state: fieldset gets the error text with icon; the first radio gets focus on submit. Arrow keys move between options (native behaviour). Used by adjust (direction, reason) and bulk prices (change type, direction). |
| **SignedQuantity** (**shared**, `admin/`) | Renders a stock change as sign plus word, never colour alone: "+10" / "−5" (true minus sign U+2212) with visually hidden text "added" / "removed" before it, plus an icon (arrow up / arrow down, `aria-hidden`). Colour is a secondary cue only (success for +, ink-900 for −; never error red, a removal is not a mistake). Optional `label` prefix for the history ("On hand", "Reserved"). |
| **BeforeAfter** (**shared**, `admin/`) | "₹1,000 → ₹1,100" or "12 → 7": the `→` is `aria-hidden` followed by sr-only "changes to". Optional difference in brackets "(+₹100)" / "(−₹50)". Optional "unchanged" variant prints the single value with the visible word "(unchanged)". Used in the bulk preview, adjust dialog and success boxes. |
| **ResultBox** (**shared**, `admin/`) | Extracts the 03a receive success box: `role="status"`, success left border on success-bg, h2 with `tabIndex={-1}` that takes focus on mount, body slot, optional "replayed" line, action links stacked full width below 640 px. Receive (03a), adjust and bulk prices all use it. |
| **AdjustForm** | Client form for §4, built like ReceiveForm. |
| **MovementList** | The history table/cards for §5. |
| **LowStockCard** (`admin/`) | The admin home card (§7). |
| **PriceRuleForm** | Step 2 of §8: change type, direction, amount, MRP option, rounding note. |
| **PricePreview** | Step 3 of §8: summary counts, BatchProblems, row table/cards with include checkboxes, Apply button. |
| **BatchProblems** | `role="alert"` box listing every offending SKU with its reason as an in-page link to the row; used before apply (from the preview) and after a refused apply (from the server). |

## 3. Inventory list `/admin/inventory` (03a §10, extended)
**Changes only.** Everything else in 03a §10 stays (search, stock filter, order, states).
- Intro text stays "Find a variant to receive stock." (03a e2e asserts it); the sub-nav and the row links make adjust and history easy to find.
- The inventory sub-nav (§1) sits under the h1.
- Each row's action cell holds three links. Mobile (< 640): "Receive stock" full width on its own line (secondary button style, 48 px), then "Adjust" and "History" side by side, each taking half of the action line's width minus the 8 px gap between them (the two within 1 px of each other) and 48 px tall, never below 44 × 48. 640–1023 px (2-column cards): the same stacking inside each card. Desktop table: the "Action" column holds the three links in a row, wrapping if needed.
  - *Amendment (review, 2026-12-22):* was "each half width (≥ 156 px at 360)". 156 px assumed the full 328 px content width; inside a card (03a variant card, inventory and low-stock cards: `p-4` plus border) the line is 294 px, so each link is 143 px. The rule is now relative to the line it sits in, with the A11Y-14 floor (44 × 48) as the hard limit. The shipped layout already meets it; no change to the card padding.
- Visible text is "Receive stock", "Adjust" and "History" on every list that carries these links (inventory list, low-stock list, 03a Variants list). Accessible names include the SKU: "Receive stock for {SKU}" (03a), "Adjust stock for {SKU}", "Stock history for {SKU}". Each name contains its visible label (WCAG 2.5.3 Label in Name: "Adjust" ⊂ "Adjust stock for …", "History" ⊂ "Stock history for …"). The variant stock nav (§1) keeps its own short labels "Receive" / "Adjust" / "History".
- Adjust is allowed for inactive variants and products (stock counts are real whatever the shop shows), as receive is.

## 4. Adjust stock `/admin/inventory/variants/<variantId>/adjust`
**Purpose:** record stock that leaves or returns to the shelf without a sale (spoiled, damaged, lost, miscounted, found, sent back), with a reason, in under a minute on a phone (intent metric 5).
**Entry:** "Adjust" on the inventory list, the low-stock list and the 03a Variants list; the variant stock nav; the "Adjust again" link after a success.
**Layout (360), top to bottom:** AdminPageHeader (back link per `from`, h1 "Adjust stock") → variant summary (product name with Tamil name, variant label with Tamil label, "SKU: {SKU}", "Variant inactive" / "Product inactive" lines when relevant: same block as the receive page) → VariantStockFigures (On hand · Reserved · Available, StockBadge, "Low-stock alert at {n}") → variant stock nav (Adjust current) → form, one column, max 480 px:
1. RadioGroup "Change" (required, no default): "Remove from stock" (hint "Damaged, spoiled, lost or sent back") · "Add to stock" (hint "Found, or the count was too low"). Remove is listed first: it is the common case.
2. Input "Quantity" (required, whole number 1–100,000, `inputmode="numeric"`, `autocomplete="off"`). Helper, when "Remove" is chosen: "You can remove up to {available}." (from the page's figures; when reserved > 0 it reads "You can remove up to {available}. {reserved} are reserved for customer orders.")
3. RadioGroup "Reason" (required, no default). The options depend on the change:
   - Remove: "Damaged" · "Expired or spoiled" · "Lost or missing" · "Count correction" (hint "The shelf has fewer than the screen shows") · "Returned to supplier" · "Other"
   - Add: "Found" (hint "Stock that turned up after being counted as missing") · "Count correction" (hint "The shelf has more than the screen shows") · "Other"
   - Before a change is chosen, the fieldset shows the helper "Choose remove or add first." and no options. Without JS, all seven options show and the server validates the pair (`VALIDATION_FAILED`, field `reasonCode`).
   - Switching the change keeps the reason if it is valid for the new direction (Count correction, Other), otherwise clears it, and the polite region says "Reason cleared. Choose a reason for adding stock." (or "…removing stock.").
4. Textarea "Note" (≤ 200, character count, helper "Required when the reason is Other. For example: 'Rain damage in the store room'. Don't enter customer details."). It becomes `aria-required="true"` when Other is chosen; the visible label then reads "Note (required)". Otherwise it is optional.
5. Primary "Review" (48 px, full width on mobile).

**Desktop (≥ 1024):** the same single column as at 360 px: header (variant summary and figures), variant stock nav, then the form at max 480 px. The two RadioGroups render their options in two columns from 1024 px.
- *Amendment (review, 2026-12-22):* was "two columns: variant summary and figures on the left (360 px, sticky), the form on the right". Shipped as one column, which matches the 03a receive page (the same header block and nav), keeps the figures directly above the fields they constrain, and meets reflow and 360 px rules. Accepted; no builder change.

**Confirmation (ConfirmDialog):**
- Remove: title "Remove {qty} from {SKU}?" body "{product}, {label}. Reason: {reason}." then BeforeAfter lines "On hand: {before} → {after}" and "Available: {before} → {after}", and the note if given. Buttons "Remove from stock" (primary, not destructive: it is a normal task) / "Go back".
- Add: title "Add {qty} to {SKU}?", same body, buttons "Add to stock" / "Go back".
- Warnings inside the dialog body (warning colour text with a warning icon, never colour alone):
  - Removal leaves 0 available: "This leaves {SKU} out of stock. Customers will see 'Out of stock'."
  - Removal leaves available at or below the alert but above 0: "This takes {SKU} to low stock."
  - Quantity over 1,000 (either direction): "That's a large quantity. Check it before confirming." (03a receive rule)
- Loading: confirm button "Saving…", `aria-busy`, disabled while pending; focus parks on the dialog title (03a ConfirmDialog behaviour).
- "Go back" closes and moves focus to Quantity. Escape closes and returns focus to "Review".

**Success:** ResultBox replaces the form. h2 "Stock adjusted" (focus moves to it). Text: "{qty} removed from {SKU} ({reason}). On hand is now {onHand}, available {available}." or "{qty} added to {SKU} ({reason}). On hand is now {onHand}, available {available}." Figures are the server's. VariantStockFigures at the top update to the server's figures. Links: "Adjust again" (fresh form and key, focus to the "Change" legend's first radio), "View stock history" (to §5, `from` kept), "Back to {Inventory | Low stock | product}" per `from`.
- **Replayed:** "This adjustment was already recorded. It was not counted twice."
- **Without JavaScript:** a successful adjust re-renders the page with the server's new figures in the header (VariantStockFigures) and a fresh, empty form with a new key; no ResultBox is shown. Refusals and validation errors still render their FormAlert / field errors without JS.
  - *Amendment (review, 2026-12-22):* the success box was implied for no-JS too. Accepted as progressive enhancement: staff use JS-capable browsers, the page reload is a change of context rather than an in-page status message (WCAG 4.1.3 does not apply), and the new on-hand figure is visible at the top. Known limit for Raja: a no-JS user who does not notice the new figures could submit the same adjustment again, and it would be recorded as a second adjustment (fresh key, fresh on-hand reference). Candidate for the 08 accessibility pass: render the ResultBox from the action state on the no-JS path.

**States:**
| State | Behaviour / copy |
|---|---|
| Loading (page) | Server-rendered. Review is instant (client check); the dialog's confirm button carries the loading state. |
| Validation (inline, on Review) | Change: "Choose whether to remove or add stock." · Quantity: "Enter how many to remove." / "Enter how many to add." · "Enter a whole number from 1 to 100,000." · Reason: "Choose a reason." · Note (Other): "Add a note of at least 3 characters to explain 'Other'." · "Keep the note to 200 characters or fewer." · Note of 1–2 characters with any other reason: "Write at least 3 characters, or leave the note empty." Each field `aria-invalid` with a linked error; ErrorSummary "Fix {n} problems to continue" when 2 or more; focus on the first invalid field (for a RadioGroup, its first radio). |
| More than available (client check) | On Quantity, before the dialog opens: "You can remove up to {available}. {SKU} has {onHand} on hand and {reserved} reserved for customer orders." When reserved is 0: "You can remove up to {onHand}. That's all the stock on hand." The quantity is never changed for the user. |
| Below reserved (server refusal, `ADJUST_BELOW_RESERVED`) | The dialog closes. FormAlert (`role="alert"`, focus moves to it): heading "Nothing was removed", text "{SKU} now has {onHand} on hand and {reserved} reserved for customer orders, so you can remove up to {available}. Stock may have changed since you opened this page." The figures at the top refresh to the server's, the typed values stay, and Quantity is `aria-invalid` with the short error "You can remove up to {available}." When available is 0: "{SKU} has no stock available to remove. {reserved} are reserved for customer orders." |
| Reason not allowed for the change (`VALIDATION_FAILED` field `reasonCode`, no-JS or crafted) | On Reason: "'{reason}' can only be used when adding stock." / "…when removing stock." |
| Note required or too short (`VALIDATION_FAILED` field `note`) | On Note, as validation above. |
| Network error / unknown outcome | FormAlert: "We couldn't confirm the adjustment. Try again. It won't be counted twice." Button "Try again" re-sends the same key. |
| Server error | FormAlert: "Something went wrong and the stock was not changed. Please try again." |
| Session ended | FormAlert: "Your session has ended. Sign in again in a new tab, then try again." with the 03a new-tab link. Values and key are kept, so the retry is safe. |
| No permission | FO/PC/PR/customer → 403 page. A refused function call (`42501` / `FORBIDDEN`) → FormAlert "You don't have permission to adjust stock." |
| Variant not found | Admin 404. |
| Stock changed (`CONFLICT`, D2: on hand changed since the page loaded) | The dialog closes. FormAlert (`role="alert"`, focus moves to its heading): heading "Nothing was changed", text "{SKU} now has {onHand} on hand and {reserved} reserved ({available} available). Someone received or adjusted it after you opened this page. Check the count, then review again." The figures at the top refresh to the server's and become the form's new on-hand reference; the typed values and the key stay (nothing was written, so the re-submit is not a replay). |

## 5. Stock history `/admin/inventory/variants/<variantId>/history`
**Purpose:** see every stock change for one variant, newest first, to explain why the screen count is what it is.
**Entry:** "History" on the inventory list, the low-stock list and the 03a Variants list; the variant stock nav; "View stock history" after an adjust.
**Layout (360):** AdminPageHeader (back link per `from`, h1 "Stock history") → variant summary and VariantStockFigures (same block as §4) → variant stock nav (History current) → filter form (GET, `role="search"`, `aria-label="Filter stock history"`): Select "Type" (All types · Received · Adjusted · Reserved for an order · Released), `<fieldset>` legend "Date range" with two native date inputs "From" and "To" (stacked below 640 px, side by side above; helper "India time (IST)."), Button "Apply filters" (secondary, full width on mobile), link "Clear filters" (shown only when a filter is set) → summary "Showing 1–25 of 64 changes" (`role="status"` after changes) → MovementList inside BusyRegion → AdminPagination (25 per page).

**MovementList entry** (card below 1024 px, table row above). Columns (desktop) and card order (mobile):
1. When: `<time>` "22 Dec 2026, 4:05 pm"
2. Type: text label with an icon ("Received", "Adjusted", "Reserved for an order", "Released"); never a colour-only chip.
3. Change: SignedQuantity per non-zero delta, each labelled: "On hand +10", "On hand −5", "Reserved +2", "Reserved −2".
4. After: "On hand 34 · Reserved 2" (the server's after figures; card shows them on one line, wraps if needed).
5. Reason: for adjusts the reason label ("Expired or spoiled"), plus the note in ink-600 below; for receipts the receive note. Empty → "—" with sr-only "none".
6. Reference: supplier reference for receipts; order reference for reserve/release (later features); otherwise "—".
7. By: staff email, "System" when the actor is null, "Former staff member" when the profile is gone (03a §8 rule). Reserve and release rows never show a person: "Order" when an order made them, "System" otherwise (Part A AC-9).
On mobile the card heading (h3, small serif) is "{Type} · {When}" so a screen-reader user can jump card to card by heading; the remaining fields are a `<dl>` with the column names as `<dt>`.
**Desktop (≥ 1024):** table with caption "Stock history for {SKU}" and the 7 columns above; note and reason wrap inside their cell.

**States:**
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered. Filter or page change: BusyRegion (old rows dimmed, `aria-busy`, static "Loading…"). |
| Empty (no movements at all) | EmptyState: h2 "No stock changes yet", text "Receipts, adjustments and order holds for {SKU} will appear here." Action: link "Receive stock" (`from` kept). |
| No results (filters) | EmptyState: h2 "No changes match these filters", text "Try another type or a wider date range." Button "Clear filters". |
| Invalid date range | On "To": "The 'To' date must be on or after the 'From' date." (client check before submit; without JS the server drops both dates and shows the unfiltered list). A malformed date in the URL is ignored. |
| Error | Inline EmptyState: h2 "We couldn't load the stock history", text "Please try again.", Button "Try again", reference id in ink-600 (03a pattern). |
| No permission | FO/PC/PR/customer → 403. anon → sign-in with `next`. |
| Not found | Admin 404. |
| Read-only | There is nothing to edit; the ledger is append-only. No row has a button. |

## 6. Low-stock list `/admin/inventory/low-stock`
**Purpose:** one place to see what needs restocking or a count check: active variants of active products whose available stock is at or below their low-stock alert, out of stock first, then fewest available.
**Entry:** inventory sub-nav "Low stock ({n})", the admin home card (§7).
**Layout (360):** AdminPageHeader h1 "Low stock" (no back link; the sub-nav is the way back) → inventory sub-nav (Low stock current) → intro (ink-600): "Active variants at or below their low-stock alert. Out of stock first." → filter form (GET): Select "Show" (Out of stock and low stock · Out of stock only · Low stock only), Button "Apply" → summary "12 variants: 3 out of stock, 9 low" (`role="status"` after changes; the counts cover the whole list whatever "Show" is) → rows inside BusyRegion → AdminPagination (25 per page).
**Row (card below 1024 px):** product name (Tamil below, `lang="ta"`), variant label (Tamil below), "SKU: {SKU}", StockBadge (text plus icon: "Out of stock" / "Low stock"), "Available {available} · Alert at {threshold}", and, when reserved > 0, "({reserved} reserved for orders)". Actions: "Receive stock" (full width, 48 px), then "Adjust" and "History" side by side (as §3). SA only: a fourth link "Change alert level" (name "Change low-stock alert for {SKU}") to the 03a variant edit form, where "Low-stock alert at" lives. IO does not see it (threshold is SA-only, Q5).
**Desktop:** table, caption "Low-stock variants", columns Product, Variant, SKU, Available, Reserved, Alert at, Stock, Actions.
**Order:** out of stock first, then available ascending, then product name A–Z, then variant display order (matches intent). Inactive variants or products never appear (they can't be sold, so they aren't "low"); the full inventory list still shows them.
**After an action:** receive/adjust/history pages opened from here carry `from=low-stock`; their back link and final link return here, and the list re-renders with the server's figures (a restocked variant drops off the list; nothing animates).

**States:**
| State | Behaviour / copy |
|---|---|
| Loading | As §5. |
| Empty (nothing low) | EmptyState with the deepam motif (`aria-hidden`): h2 "Nothing is low on stock", text "Every active variant has more available than its low-stock alert." Link "See all variants". |
| No results for the "Show" filter | EmptyState: h2 "No variants are out of stock" or "No variants are low on stock", Button "Show both". |
| Error | As §5: "We couldn't load the low-stock list". |
| No permission | FO/PC/PR/customer → 403. |

## 7. Admin home: "Stock to check" card `/admin`
**Purpose:** SA and IO see at a glance whether anything needs restocking when they sign in.
**Who:** rendered only for viewers with SA or IO (server decides from roles; the count query is the same rule as §6 and is not callable by other roles). FO, PC and PR see the 01 home unchanged.
**Placement:** under the role badges, before the 01 placeholder card. It is a Card with h2 "Stock to check" (serif, maroon-700) and one of:
| State | Content |
|---|---|
| Some low or out | Big number line: "12 variants" (h-size text, ink-900) and below "3 out of stock · 9 low on stock" (each with its StockBadge icon). Link (secondary button, full width on mobile, 48 px) "See low stock". |
| Only low | "9 variants low on stock" plus the link. |
| None | Success icon plus "Nothing is low on stock." and a ghost link "Go to inventory". |
| Error | "We couldn't check stock levels." and a ghost link "Go to inventory". The rest of the home page still renders. |
The count is read when the page renders (no polling, no live region): it is page content, not an event.

## 8. Bulk price update `/admin/catalogue/prices` (SA only)
**Purpose:** change the price of many variants at once (a festival rise, a category discount) safely: see every old → new price first, then apply all or nothing.
**Entry:** catalogue sub-nav "Bulk prices" (SA only); on the products list (03a §3), SA sees a ghost link "Update prices for these products" under the result summary, which opens this page with the list's current `q` and `category` (not its `status`: on the products list it means product status; variant status starts at All).
**Shape:** one page, three numbered sections with h2s, top to bottom. They are sections, not a wizard: all three are visible once reached, so the user can see and change everything before applying. Each section has a step label in ink-600 above its h2 ("Step 1 of 3").

### 8.1 Step 1: "Choose variants"
GET form (`role="search"`, `aria-label="Choose variants"`): Input "Search" (type=search, helper "Product name, Tamil name or SKU"), Select "Category" (as 03a: top level and indented sub-categories, "All categories"; choosing a top-level category includes its sub-categories, said in the helper "Includes its sub-categories."), Select "Variant status" (All variants · Active only · Inactive only; default All, see D6), Button "Find variants" (secondary, full width on mobile).
Result line (`role="status"`, from the selection read, Part A AC-17): "{n} variants match." plus, when n > 500: "That's more than 500. Narrow the search or choose a category to continue." (warning icon + text). When n = 0: EmptyState "No variants match", "Check the spelling, or choose another category." Button "Clear search and filters".
The matching variants are not listed in step 1 (they appear in the preview with their prices). The page shows the first 5 product names as a hint: "Including: Brass kuthu vilakku, Camphor tablets, …" so the user can tell the selection is right before setting a rule.

### 8.2 Step 2: "Choose the change" (PriceRuleForm)
1. RadioGroup "Change type" (required, default none): "Change by percentage" · "Change by rupees" · "Set to a price".
2. For the two "change by" types, RadioGroup "Direction" (required): "Increase" · "Decrease". Hidden for "Set to a price".
3. Amount (label follows the type):
   - Percentage: Input "Percentage (%)" (`inputmode="decimal"`, 0.1–100 for increase, 0.1–90 for decrease, up to 1 decimal, visible "%" suffix `aria-hidden`).
   - Rupees: MoneyInput "Amount (₹)" (whole rupees 1–1,00,000).
   - Set to: MoneyInput "New price (₹)" (whole rupees 1–10,00,000, helper "Inclusive of all taxes.").
4. Checkbox (44 px target, label clickable) "Change MRP by the same rule". Helper "Leave this unticked to keep each variant's MRP. A price can't go above its MRP." For "Set to a price" the checkbox is not shown and MRP never changes (D4); the price helper adds "Each variant keeps its MRP. A variant whose MRP is below the new price can't take this change."
5. Note (ink-600, with info icon): "New prices are rounded to the nearest whole rupee (₹10.50 becomes ₹11)." (Rounding rule: D5.)
6. Primary "Preview changes" (48 px, full width on mobile). It is part of the same GET form as step 1's current filters (hidden fields), so a preview always matches the selection on screen and the rule goes into the URL.

### 8.3 Step 3: "Preview" (PricePreview)
Appears below step 2 after "Preview changes". Focus moves to its h2 "Preview" (`tabIndex={-1}`). The server computes every new price; the browser only displays them.
**Summary** (top, `role="status"`): rule in words, then counts. Example: "Increase price by 10%, rounded to whole rupees. MRP unchanged." then "312 variants will change · 4 already at that price (no change) · 2 problems". Counts update when rows are included or excluded.
**BatchProblems** (only when an included row breaks a rule; `role="alert"` box, error border on #FCEBEA, error icon): h3 "{n} variants can't take this change", list of links, each to its row (moves focus to the row's include checkbox): "BRS-KV-12: new price ₹2,420 is above its MRP ₹2,199" · "CMP-TAB-50: new price would be ₹0 or less" · "{SKU}: new price would be above ₹10,00,000" · "{SKU}: new MRP would be above ₹10,00,000" (keyed by `PRICE_ABOVE_MRP`, `PRICE_NOT_POSITIVE`, `PRICE_TOO_HIGH`, `MRP_TOO_HIGH`). Footer text: "Untick these variants, tick 'Change MRP by the same rule', or change the rule and preview again. Nothing is changed until every included variant is valid."
**Rows** (cards below 1024 px; table above with caption "Price changes, {n} variants"): problem rows first, then by product name and variant order.
- Checkbox "Include {SKU}" (accessible name includes the SKU; visible text "Include"; checked by default; 44 px target).
- Product name (English), variant label (English), "SKU: {SKU}", StatusBadge (inactive variants and products labelled, since they are included when the filter allows).
- Price: BeforeAfter "₹1,000 → ₹1,100 (+₹100)".
- MRP: BeforeAfter "₹1,200 → ₹1,320" when ticked, otherwise "₹1,200 (unchanged)".
- Row result, text plus icon: "Will change" (success) · "No change" (ink-600, row is skipped and writes no audit entry) · "Problem: {reason}" (error, same text as in BatchProblems).
- Unticked rows stay in place, dimmed to ink-600 text (contrast kept), with the result "Not included".
Desktop columns: Include, Product, Variant, SKU, Price, MRP, Status, Result.
- *Amendment (review, 2026-12-22):* was "Product name (Tamil below)". `bulk_price_preview` (Part A) returns no Tamil name or label, so the preview shows English names plus the SKU, which identifies every row uniquely. Adding Tamil here needs an architect change to the read function and is deferred (Tamil UI is a later roadmap item).
**Header controls** above the rows: "Include all" / "Include none" (secondary buttons, 44 px), and a Select "Show" (All rows · Problems only · Will change · No change · Not included) that filters the visible rows client-side (the summary counts never change with this filter; a polite announcement "Showing 2 rows: problems only").
**Apply:** primary "Apply new prices to {n} variants" under the rows and repeated under the summary (both are the same action; the top one saves scrolling 500 rows). It is always rendered and enabled:
- If any included row has a problem, activating it opens no dialog: focus moves to BatchProblems, and the polite region says "Fix 2 problems before applying."
- If 0 variants would change: inline message "No prices would change. Change the rule or the selection." (`role="alert"`), focus stays on the button.
- If the preview is stale (step 1 filters or step 2 fields changed after it was made): the preview gets an info banner at its top, "The selection or the change was edited after this preview. Preview again before applying.", the rows dim, and Apply moves focus to "Preview changes". The banner appears as soon as a field changes (polite announcement once: "Preview is out of date.").
- Otherwise a ConfirmDialog opens.

**Confirm (ConfirmDialog):** title "Change prices for {n} variants?". Body: the rule in words ("Increase price by 10%, rounded to whole rupees. MRP unchanged."), "All {n} change together, or none do.", "Customers see the new prices within a minute. Past orders keep their prices.", and when any inactive variant is included: "{k} of them are inactive, so customers won't see those yet." Buttons "Apply new prices" (primary; loading "Applying…") / "Go back" (focus returns to the Apply button used). Escape: same as Go back.

**Success:** ResultBox replaces steps 2 and 3 (step 1 stays, collapsed to its summary line). h2 "Prices updated" (focus moves to it). Text: "{n} variant prices changed in one update. Reference {short batch id, 8 characters, monospace}." "Each change is in its product's history." Links: "Start another price update" (keeps step 1 filters, clears the rule and preview, focus to "Change type"), "Back to products" (list with the same filters). Replayed: "This update was already applied. Nothing was changed twice."

**Refusals at apply time** (the dialog closes; preview stays; focus moves to the alert):
| Case (proposed code) | Behaviour / copy |
|---|---|
| A row breaks a rule on the server (`BULK_PRICE_INVALID`, details = SKU + reason) | BatchProblems with the server's list, heading "No prices were changed", text "{n} variants would break the price rules:" + SKU list (links to rows; rows are marked "Problem"). Footer as above. |
| Stale: a price or MRP changed after the preview (`CONFLICT`, details = variant ids, shown as SKUs from the preview rows; an active-flag change alone is not stale) | ConflictAlert (`role="alert"`): h2 "Prices changed since your preview", text "{SKU list, first 10, then 'and {n} more'} were changed by someone else after you previewed. No prices were changed." Button "Preview again" (keeps filters and rule from the URL and, with JavaScript, the unticked rows; focus moves to the new preview's h2). |
| Too many (`BULK_TOO_MANY`) | FormAlert: "A price update can include at most 500 variants. Narrow the selection or untick some variants." |
| Network / unknown outcome | FormAlert: "We couldn't confirm the price update. Try again. It won't be applied twice." Button "Try again" re-sends the same key. |
| Server error | FormAlert: "Something went wrong and no prices were changed. Please try again." |
| Session ended | 03a copy; key, rule and exclusions kept. |
| Forbidden (crafted IO call, `FORBIDDEN`) | FormAlert: "You don't have permission to change prices." |

**Preview-time states:**
| State | Behaviour / copy |
|---|---|
| Validation (step 2) | "Choose a change type." · "Choose increase or decrease." · "Enter a percentage from 0.1 to 100." / "…0.1 to 90." · "Enter whole rupees, like 50." · "Enter a price in whole rupees from ₹1 to ₹10,00,000." ErrorSummary "Fix {n} problems to preview" when 2 or more; focus to the first invalid field. |
| No selection | "Preview changes" with 0 matches: FormAlert "No variants match the search. Change step 1 first." focus to step 1's Search. |
| Over 500 | FormAlert "This selection has {n} variants. A price update can include at most 500. Narrow the search or choose a category." focus to step 1's Search. |
| Loading | "Preview changes" shows "Building preview…" (`aria-busy`); any old preview dims with the static "Loading…" line. |
| Preview error | FormAlert "We couldn't build the preview. Please try again." |
| Leaving with a preview | The 03a unsaved-changes guard applies once a preview exists and hasn't been applied: "Leave without applying? Your preview will be lost." Buttons "Stay" (default focus) / "Leave". |
| No permission | IO, FO, PC, PR, customer → 403 page; the link is not rendered for IO. |

**Layout at 360:** everything one column. Each preview card is about 220 px tall, so 500 rows is long: the "Show: Problems only" filter, the BatchProblems links and the top Apply button are the ways around that. Price lines use BeforeAfter and wrap at the arrow if needed; SKUs use `overflow-wrap:anywhere`.
**Desktop (≥ 1024):** steps 1 and 2 side by side (step 1 left, step 2 right), preview full width below with the table. The summary and top Apply button stick to the top of the preview while scrolling (`position: sticky`; not sticky under 640 px, to keep the small viewport free).

## 9. Touch-ups to 03a screens
- **Variants list** (03a §5): each variant gets the links "Adjust" (name "Adjust stock for {SKU}") and "History" (name "Stock history for {SKU}") next to "Receive stock", for SA and IO, carrying `from=product`. Mobile: the three stock links follow the 03b §3 layout (half of the card's action line each, ≥ 44 × 48); SA's "Edit" and "Activate" stay above them.
  - *Amendment (review, 2026-12-22):* the visible text was "Adjust stock" / "Stock history" here but "Adjust" / "History" in §3. Shipped and now specified: "Adjust" / "History" on every list (they fit the half-width links at 360 px; accessible names unchanged and still contain the visible text).
- **Product history** (03a §8, SA only): an entry written by a bulk update shows a second line in ink-600: "Bulk price update · ref {short batch id}". Entries from one batch are not grouped (each product shows its own variants' entries only).
- **Variant form** (03a §5): unchanged. "Low-stock alert at" stays SA-only.
- **Receive page** (03a §11): gains the variant stock nav and uses the shared ResultBox; copy and behaviour unchanged.
- **Inventory list title** stays "Inventory · Sannidhi" (03a AC-41).

## 10. Focus and announcements (summary)
| After | Focus moves to | Announced (polite region unless noted) |
|---|---|---|
| Review with errors (adjust, rule form) | First invalid field (first radio of a group) | ErrorSummary `role="alert"` when 2 or more |
| Adjust confirmed | ResultBox h2 "Stock adjusted" | ResultBox is `role="status"` |
| Adjust "Go back" / Escape | Quantity / Review | — |
| Adjust refused (below reserved, stock changed) | FormAlert heading | `role="alert"` |
| "Adjust again" | First radio of "Change" | — |
| Change direction clears reason | Stays on the radio | "Reason cleared. Choose a reason for adding stock." |
| History or low-stock filter / page change | Stays on the control used; after page change, the summary line | Summary line `role="status"` |
| Preview built | Preview h2 | Summary `role="status"` |
| Include / exclude a row, Include all / none | Stays on the control | Updated counts (debounced 500 ms, once). The row's result ("Not included" / its result) and both Apply button labels update at once; the summary counts line is the `role="status"` region, so it shows and announces the settled counts after 500 ms. *Amendment (review, 2026-12-22):* accepted as shipped; immediate visible counts with a separate debounced live region are not required (the immediate Apply label already shows the new total next to the user's action). |
| Apply with problems | BatchProblems heading | "Fix {n} problems before applying." |
| Apply with stale preview | "Preview changes" button | "Preview is out of date." (once, when it became stale) |
| Prices applied | ResultBox h2 "Prices updated" | `role="status"` |
| Apply refused | The alert's heading | `role="alert"` |
| BatchProblems link | The row's include checkbox | — |
| Any dialog cancel | The trigger | — |
No action leaves focus on `body`.

## 11. Copy additions (English; Tamil added later by key)
Headings and nav: "Adjust stock", "Stock adjusted", "Stock history", "Low stock", "Low stock ({n})", "All variants", "Inventory sections", "Stock actions for {SKU}", "Receive", "Adjust", "History", "Stock to check", "Bulk prices", "Bulk price update", "Step {n} of 3", "Choose variants", "Choose the change", "Preview", "Prices updated".
Reasons (code → label): damaged "Damaged" · expired "Expired or spoiled" · lost "Lost or missing" · count_correction "Count correction" · found "Found" · returned_to_supplier "Returned to supplier" · other "Other".
Movement types: receive "Received" · adjust "Adjusted" · reserve "Reserved for an order" · release "Released".
Field labels, toasts and state copy: as quoted in §3–§9.
Page titles (AC-41 pattern): "Adjust stock · {SKU} · Admin · Sannidhi", "Stock history · {SKU} · Admin · Sannidhi", "Low stock · Admin · Sannidhi", "Bulk price update · Admin · Sannidhi". The receive page title stays as shipped (03a AC-41).

## 12. Accessibility acceptance criteria
Playwright (Chromium, 360×740 and 1280×800) with `@axe-core/playwright` (wcag2a, wcag2aa, wcag21aa, wcag22aa), as the SA and IO fixture users (FO for refusals). Every test that adjusts or applies prices is `@writes` (ephemeral stacks only); hosted runs open these screens read-only.
Fixtures needed (invented data only): a variant with on hand 12, reserved 0, alert 5; a variant with on hand 10, reserved 8 (reserved via `reserve_stock` in the fixture); an out-of-stock active variant; a low-stock variant on an inactive product (must not appear in §6); a variant with threshold 0 and available 0; a variant with 30 ledger rows of all four types across 3 dates (2 pages); a category with 12 variants including one whose 10% rise breaks MRP and one already at a round price that won't change; a category with 501 variants (perf seed or generated in the ephemeral DB); Tamil names and labels on at least one product and variant.

- **A11Y-1 (axe clean):** Given every route in §1 in each state in its table (empty, validation errors, below-reserved refusal, success, replayed, stale, history filters with no results, low-stock empty, admin card in each state, preview with problems, stale preview banner, apply refused, success) as SA, and the inventory routes as IO, When axe runs at 360 and 1280 px, Then there are 0 violations.
- **A11Y-2 (no horizontal scroll, tables at 360):** Given each A11Y-1 screen at 360×740, including a 500-row preview and a history page with a 200-character note and a 40-character SKU, Then `document.documentElement.scrollWidth <= 360`; tables render as cards below 1024 px, each card has a heading (h3) and labelled values (`dt`/`dd` or the sr-only `thead`), and the three sub-navs fit without scrolling.
- **A11Y-3 (keyboard adjust journey, intent metric 5):** Given IO at 360 px with keyboard only, starting at `/admin/inventory`, When they search "GRL", Tab to "Adjust stock for {SKU}", choose "Remove from stock" with arrow keys, type 5, choose "Expired or spoiled", activate Review and confirm, Then the ResultBox shows the server's on-hand (7), focus is on "Stock adjusted", exactly one `adjust` ledger row exists, and the run needs no pointer.
- **A11Y-4 (keyboard bulk price journey, intent metric 5):** Given SA at 360 px with keyboard only, When they open Bulk prices, choose a category, Find variants, choose "Change by percentage", "Increase", 10, Preview, untick the one problem row via its BatchProblems link, Apply and confirm, Then focus is on "Prices updated", every included valid variant's price is 10% higher rounded to whole rupees, the unticked one is unchanged, and no pointer was needed.
- **A11Y-5 (labels and groups):** Given the adjust form and price rule form, Then `getByRole('group', { name })` resolves "Change", "Reason", "Change type", "Direction" and "Date range", and `getByLabel` resolves "Quantity", "Note", "Percentage (%)", "Amount (₹)", "New price (₹)", "Change MRP by the same rule", "Type", "From", "To", "Show", "Search", "Category", "Variant status". Required groups carry `aria-required` on their radios or `required`; each option hint is in its radio's description. Every repeated link or checkbox names its SKU ("Adjust stock for {SKU}", "Stock history for {SKU}", "Include {SKU}", "Change low-stock alert for {SKU}").
- **A11Y-6 (errors):** Given the adjust form submitted empty, Then ErrorSummary `role="alert"` reads "Fix 3 problems to continue" with links to Change, Quantity and Reason, focus is on the first "Change" radio, and each group/field has `aria-invalid` (radios: on the fieldset's inputs) and a linked error with icon and text. Given reason Other and no note, Then the note error shows and the label reads "Note (required)".
- **A11Y-7 (refusal shows the numbers):** Given the variant with on hand 10 and reserved 8, When the user removes 5, Then before any dialog Quantity shows "You can remove up to 2. {SKU} has 10 on hand and 8 reserved for customer orders." and nothing is written. Given the page is stale (another session reserved 1 more after load) and the user removes 2, Then the server refuses, the FormAlert "Nothing was removed" states on hand 10, reserved 9, up to 1, focus is on it, the figures at the top show 10 / 9 / 1, the typed values remain, and the ledger has no new row.
- **A11Y-8 (focus after actions):** Given each row in §10, When the action completes, Then focus is where §10 says and the named announcement is in the polite region or a `role="alert"`; no action leaves focus on `body`.
- **A11Y-9 (dialogs):** Given the adjust and apply ConfirmDialogs, When open, Then focus is inside, the background is inert, the title names the item and amount ("Remove 5 from {SKU}?", "Change prices for 11 variants?"), the body states before → after with sr-only "changes to" (no arrow-only meaning), Escape cancels with no write, and focus returns to the trigger; during loading focus stays inside the dialog.
- **A11Y-10 (idempotency):** Given the adjust or apply dialog, When the confirm button is activated twice quickly, or the request is retried with the same key after a simulated network loss, Then exactly one ledger row (adjust) or one batch (prices, one audit entry per changed variant, one `batch_id`) is written, and a replay shows "…already recorded. It was not counted twice." / "…already applied. Nothing was changed twice."
- **A11Y-11 (batch failure lists SKUs):** Given a preview where 2 included rows break price ≤ MRP or price > 0, When Apply is activated, Then no dialog opens, focus moves to BatchProblems naming both SKUs with their reasons, each link focuses that row's "Include {SKU}" checkbox, and 0 prices and 0 audit entries change. Given a server-side `BULK_PRICE_INVALID` (row changed by another session to break the rule after preview), Then "No prices were changed" lists the SKU and the database shows 0 changes.
- **A11Y-12 (stale preview):** Given a preview, When the user edits the percentage, Then the banner "The selection or the change was edited after this preview…" appears, "Preview is out of date." is announced once, and Apply moves focus to "Preview changes" without opening a dialog. Given another SA edits one previewed variant's price, When Apply is confirmed, Then "Prices changed since your preview" names that SKU, nothing is changed, and "Preview again" keeps the rule and exclusions.
- **A11Y-13 (no permission):** Given IO, Then the catalogue sub-nav has no "Bulk prices" link, the products list has no "Update prices for these products" link, `/admin/catalogue/prices` renders the 403 page, the low-stock list has no "Change low-stock alert" links, and a crafted bulk-price call returns `FORBIDDEN` with no change. Given FO, PC or PR, Then every 03b route renders the 403 page and the admin home has no "Stock to check" card.
- **A11Y-14 (targets):** Given 360 px, Then every link, button, radio row, checkbox (with its label), select, date input and sub-nav item is at least 44 × 44 px (primary buttons and the three stock action links 48 px tall), with no two targets overlapping; the half-width "Adjust" and "History" links are each at least 44 px wide and 48 px tall.
- **A11Y-15 (contrast and no colour alone):** Given all 03b screens, Then text is 4.5:1 and borders, focus rings and checkbox/radio outlines 3:1 (ui-reference tokens; no gold-400/500 text on ivory). Stock status, movement type, signed changes (sign + word + icon), row results ("Will change", "No change", "Problem", "Not included"), warnings and the admin card counts each carry text and an icon, never colour alone; a forced-colors (Windows High Contrast) screenshot still distinguishes them.
- **A11Y-16 (reduced motion and live regions):** Given `reducedMotion: 'reduce'`, Then transitions compute to ≤ 0.01 s and busy states show the static "Loading…" / "Building preview…" / "Applying…". Given list filters, row include changes, direction changes and successes, Then each produces exactly one announcement through the single polite region (errors through `role="alert"`), and include changes are debounced so ticking 5 rows quickly announces once.
- **A11Y-17 (headings and titles):** Given each 03b screen, Then there is exactly one h1, sections are h2 in visual order (bulk prices: "Choose variants", "Choose the change", "Preview"), history and low-stock cards use h3, and `document.title` follows §11 and is unique per page. The inventory sub-nav, catalogue sub-nav and variant stock nav are `nav` landmarks with unique labels and `aria-current="page"` on the current link.
- **A11Y-18 (Tamil-ready):** Given a product with a Tamil name and a variant with a Tamil label, Then on the adjust, history and low-stock screens each Tamil value has `lang="ta"` and wraps without horizontal scroll at 360 px; reasons and movement types render from catalogue keys (no hard-coded English in components). *Amendment (review, 2026-12-22):* the bulk price preview is out of this criterion's scope (it shows English names plus SKU, §8.3); the earlier wording made its preview check vacuous. Tester: Part C §2.2 row A11Y-18 should drop "preview" to match.
- **A11Y-19 (history usable):** Given the 30-row history, Then page 1 shows 25 newest-first rows and page 2 the rest; filtering Type "Adjusted" and a date range shows only matching rows with the summary updated in `role="status"`; each row states its change as "On hand −5" with sr-only "removed", and its actor; an inverted date range shows the "To" error and writes nothing to the URL.
- **A11Y-20 (low-stock correctness on screen):** Given the fixtures, Then the low-stock list shows the out-of-stock active variant first, includes threshold-0/available-0, counts reserved stock (10 on hand, 8 reserved, alert 5 → listed as available 2), excludes the inactive product's variant, and the admin home card and the sub-nav count show the same totals.

## 13. Open UX questions (resolved into §0)
UQ1 untick rows → D6 · UQ2 rounding → D5 · UQ3 "Set to" and MRP → D4 (the merged recommendation is no MRP option with "Set to"; the designer's "Also set MRP to this price" is the alternative) · UQ4 note → D1 · UQ5 default "All variants" → D6 · UQ6 no sidebar badge in 03b → D7 · UQ7 warnings, not blocks → D1.

## 14. Notes for other roles
- **Architect** (all answered in Part A):
  - N1: Adjust success needs the server's on-hand and reserved after and `replayed`; the stale-count refusal needs the current figures (Part A AC-5). The below-reserved refusal needs the current on hand and reserved in `details`, so the UI can state the numbers.
  - N2: History rows need on-hand/reserved after each movement (stored or computed), the reason code and note, reference, and the actor's email readable by IO as well as SA (03a N2 covered SA only).
  - N3: Bulk preview should be a server read that returns the computed new price/MRP and a per-row result, using the same rounding and rules as the apply function, so preview and apply cannot disagree. Apply sends the previewed price and MRP per row (`CONFLICT` when they moved); the reference comes from the `batch_id`.
  - N4: Codes are Part A §3's: `ADJUST_BELOW_RESERVED`, `CONFLICT`, `VALIDATION_FAILED` + field, `BULK_PRICE_INVALID`, `BULK_TOO_MANY`, `FORBIDDEN`, plus `replayed`.
  - N5: The low-stock count must be one cheap query reused by the home card, the sub-nav and the list total; FO/PC/PR must not be able to call it.
  - N6: The products-list "Update prices for these products" link passes `q` and `category`; category selection includes sub-categories.
- **Tester:** use the accessible names in §3–§12 as locators. Every adjust and apply test is `@writes`. Assert public pages still show no stock numbers or thresholds after adjusts (02 AC-13), and that bulk applies leave 0 changes and 0 audit rows when refused.
- **Builder:** extract SubNav, ResultBox, RadioGroup, SignedQuantity and BeforeAfter as shared components and move the 03a receive page and CatalogueSubnav onto them without changing their rendered output (03a tests must pass unchanged). Never render a disabled primary button as the only explanation of a rule. No drag, no infinite scroll; preview filtering is client-side over rows the server sent.

---

# Part C — Test strategy (tester)
Inputs: intent.md, Part A, Part B, 03a spec Part C (format and conventions), the shipped 01/02/03a/hotfix tests (`supabase/tests/00…28`, `tests/**`, `e2e/**`), architecture.md (Release & regression policy, zero growth, test paths).
Tests assume §0 D1–D8 as recommended and the "Conflicts resolved" table; if Raja picks an alternative, the affected rows are rewritten before build (never after). Error codes asserted are Part A §3's. No tests are written in this stage.

## 1. Levels and tags
Levels exactly as 03a Part C §1: **U** Vitest unit (`tests/unit/**`, fakes, no DB) · **DB** pgTAP (`supabase/tests/NN_*.test.sql`, one rolled-back transaction per file, ephemeral only) · **DBM** multi-connection Vitest (`tests/db/**`, host-guarded to 127.0.0.1/localhost through `tests/fixtures/pg-local.ts`, `tests/fixtures/db/race.ts` "held" and "together" patterns) · **E** Playwright (projects mobile-360 and desktop 1280; `exclusive` for `@local-only`) · **P** perf (`tests/perf/**`, throwaway volume stack) · **S** smoke.
Tags (01 rules, enforced by `tests/unit/ci/smoke-tags.test.ts`, unchanged):
- **`@writes`**: every E test that submits an adjust form, confirms a bulk apply, builds a preview on seeded rows, replays a captured action, or seeds through the owner connection, **including submissions expected to be refused** (a validation bug would otherwise write on dev). Ephemeral stacks only.
- **`@writes @local-only`**: tests whose assertions depend on global totals or the storefront: (a) the low-stock list total / admin card / sub-nav count equality (A11Y-20, AC-13 on screen), because `admin_low_stock` has no search filter and parallel workers' seeds change the total; (b) bulk prices reaching storefront HTML (AC-26), because they need an active visible product. Run alone in `exclusive`; deactivate their own category in `finally`.
- **hosted-safe (no tag)**: GET-only visits as the fixed fixture SA / IO / FO users against the 02 fixture catalogue: low-stock list structure, a history page for a fixture variant, `/admin/catalogue/prices` with **no preview** (AC-34), the dashboard card, the route × role matrix. Hosted growth guard (`HOSTED_GUARDED_TABLES` already includes `stock_movements` and `audit_log`) stays flat; every 03b write adds a row to one of those two tables, so any accidental hosted write is caught [Certain: an adjust always writes one movement; an applied batch with ≥ 1 change always writes audit entries; a refused call writes nothing].
- **`@smoke`**: only the anon gate (GET, no role fixture). No admin screen is smoke. **No 03b test that writes is smoke or hosted.**
- DB, DBM, P and U never run hosted (n/a by construction).
- **File naming keeps the existing guard live (no smoke-tags change needed):** new E specs are `e2e/admin/inventory-*.spec.ts`, `e2e/admin/catalogue-*.spec.ts` and `e2e/a11y/admin-catalogue-stock-*.spec.ts` / `admin-catalogue-prices-*.spec.ts`, all matched by the smoke-tags `ADMIN_SPEC` regex `^(admin/(catalogue|inventory)-|a11y/admin-catalogue-)`. New e2e write helpers go into `ADMIN_WRITE_HELPERS` in `e2e/helpers/admin-catalogue.ts` (tester-owned helper, additive): `seedStockScenario`, `adjustViaSql`, `receiveViaSql`, `reserveViaSql`, `setPriceViaSql`, `ledgerOf`, `drift`, `batchAudit`.

## 2. Traceability (every id; regression = stays in the suite forever)
New pgTAP files (next free numbers after 28): **29** `stock_adjust_schema`, **30** `adjust_stock`, **31** `admin_stock_history`, **32** `admin_low_stock`, **33** `bulk_price_preview`, **34** `bulk_price_apply`, **35** `price_batch_audit`, **36** `stock_ops_security`. New DBM: `tests/db/stock-adjust-race.test.ts`, `tests/db/bulk-price-race.test.ts`. New perf: `tests/perf/stock-ops-speed.test.ts`. New smoke: `e2e/smoke/admin-stock-gate.spec.ts`.

### 2.1 Acceptance criteria
| Id | Level | Planned test file(s) and cases | Where / tag |
|---|---|---|---|
| AC-1 adjust up/down | DB, U, E | **30**: as SA and IO, `adjust_stock(v, +7, 'found', null, H, k)` and `(v, −3, 'damaged', 'cracked', H, k2)` → `on_hand` ±exactly, `reserved` unchanged, returned row = levels; exactly one movement each with `movement_type='adjust'`, `quantity=|δ|`, `on_hand_delta=δ`, `reserved_delta=0`, `*_after` = new levels, `reason_code`, `reason` = trimmed note / null, `reference` null, `actor_id` = caller, key as sent; inactive variant and variant of inactive product accepted. `tests/unit/server/stock-ops-service.test.ts`: `adjustStock` → one rpc `adjust_stock(id, ±qty, code, note, expectedOnHand, 'admin-adjust:'+key)`, figures from the function row (never from input), no table write. `e2e/admin/inventory-adjust.spec.ts`: SA and IO remove 5 (`expired`) and add 2 (`found`) on seeded variants; ResultBox shows server figures; DB has one `adjust` row each with the action's key prefix | DB ephemeral; E `@writes` |
| AC-2 reasons | DB, U, E | **29** (CHECK as `postgres`, direct inserts with the stock switch on): for each of `damaged`, `expired`, `lost`, `returned_to_supplier` an up row → `23514`; `found` down → `23514`; `count_correction` and `other` both directions OK; `other` with null `reason` → `23514`; unknown code `'stolen'` → `23514`; adjust with null `reason_code` → `23514`; receive/reserve/release row with a `reason_code` → `23514`. **30**: same matrix through the function → `INVALID_ADJUST_REASON` / `INVALID_REASON`, 0 movements. `tests/unit/validation/admin-stock.test.ts`: `ADJUST_REASONS` equals the literal Part A §5.2 map (key set exactly the 7 codes, directions per code); `AdjustInput` direction × code (14 pairs) → path `reasonCode` on the 5 wrong pairs; `other` + empty note → path `note`; note `'  ab  '` (2 after trim) / 3 / 200 / 201 → fail/ok/ok/fail; `''` → `null`. E: no-JS submit of `damaged` + Add (`javaScriptEnabled:false`) → field error on Reason, 0 movements | DB; U; E `@writes` |
| AC-3 never below reserved | DB, U, E, DBM | **30**: H=10,R=8: −3 → `ADJUST_BELOW_RESERVED`, `DETAIL` JSON `{on_hand:10,reserved:8,max_decrease:2}`, 0 movements, levels unchanged; −2 → OK (available 0); H=4,R=0: −5 → same code (below 0 case), never clamped (on_hand stays 4). **29**: `inventory_levels_reserved_bounds` still refuses a forged write (backstop, unchanged 11). U errors test: P0001 `ADJUST_BELOW_RESERVED` → code `ADJUST_BELOW_RESERVED`, field `quantity`, `details={onHand,reserved,maxDecrease}` parsed numbers only (a non-numeric detail is dropped, not passed through). E `inventory-adjust.spec.ts` + A11Y-7. DBM: AC-36(a) | DB; U; E `@writes` |
| AC-4 idempotent | DB, U, E, DBM | **30**: same key + same variant/δ/code → `replayed=true`, 0 new movements, current levels; same key + other variant / other δ / other code → `IDEMPOTENCY_CONFLICT`; same key, different note → replay (note not part of identity, Part A AC-4); **replay before stale check**: after a success, the same call with the old `p_expected_on_hand` → `replayed`, not `CONFLICT`; adjust key `k` never collides with a receive key `k` (advisory lock and replay lookup scoped by type). U service: `replayed` passed through. E: double-click confirm and Back + resubmit → one movement, "already recorded" line (A11Y-10). DBM: AC-36(c) | DB; U; E `@writes` |
| AC-5 stale count (D2) | DB, U, E | **30**: `p_expected_on_hand ≠ on_hand` → `STOCK_CHANGED` detail `{on_hand,reserved,available}` = current, 0 movements; `reserve_stock` between page load and adjust does **not** trigger it (expected = on_hand still); `null` skips the check. U errors: `STOCK_CHANGED` → `CONFLICT` with `{onHand,reserved,available}`. U validation: `expectedOnHand` required, int ≥ 0; blank → `NaN` → refused on `expectedOnHand` (C22), never 0. E: open adjust page, `receiveViaSql(+4)`, submit → "Nothing was changed" FormAlert focused, figures refresh, 0 adjust rows | DB; U; E `@writes` |
| AC-6 input errors | DB, U, E | **30**: δ 0, −100 001, 100 001, `-2147483648` (overflow guard), null → `INVALID_QUANTITY`; unknown variant → `VARIANT_UNAVAILABLE` (detail `variant_ids`); null key / 256-char key → `INVALID_IDEMPOTENCY_KEY`; 0 movements each. U validation: quantity `"0"`, `"-1"`, `"1.5"`, `"100001"`, `"abc"` → path `quantity`; `1`/`100000` ok; key missing, empty or > 255 chars → fail, a non-UUID 1–255-char key passes (C21; never assert UUID shape); blank quantity (`NaN` from the action, C22) → path `quantity`, never read as 0; `.strict()` rejects an extra key (e.g. `delta`). U errors: each → Part A §3 field. E: inline copy per field, 0 movements | DB; U; E `@writes` |
| AC-7 ledger | DB, DBM, E | **30**: scripted receive → adjust ±→ reserve → release → adjust sequence; `stock_ledger_drift()` = 0 rows (scoped to own variants and globally); update/delete of an adjust row → `STOCK_LEDGER_APPEND_ONLY`; first adjust on a fresh variant SKU-locks it (`SKU_LOCKED` on SKU change as SA), sibling unaffected; stranded-SKU move = two `count_correction` adjusts, drift 0. E: every `@writes` stock spec ends with `drift()` → 0 rows (`afterAll`) | DB; DBM; E `@writes` |
| AC-8 per-variant ledger | DB, U, E | **31**: 30 seeded movements of 4 types across 3 dates; order `created_at desc, id desc` incl. two rows with equal `created_at`; default limit 25; page 2 = 5; limit clamp 0→1, 500→100; offset clamp; `total_count`; every column (`*_after`, `reason_code`, `note`=`reason`, `reference`). U service `stockHistory`: rpc args, 25/page, `(page−1)×25`, camelCase `StockMovementRow`. E `inventory-history.spec.ts`: seeded 30 rows → 25 + 5, newest first, columns per Part B §5, no button in any row, unknown id → admin 404. Hosted-safe: fixture `SAM-TUR-100G` (seed receive + seed reserve) history page renders both rows | DB; U; E `@writes` + hosted-safe read |
| AC-9 actor (D3) | DB, U, E | **31**: receive/adjust by a staff user with profile → `actor_kind='staff'`, email; actor id with no profile → `former_staff`, email null; null actor → `system`; **reserve and release with an actor set → `order`, email null** (customer profile seeded with `e2e-customer@sannidhi.test`-style test email and asserted absent from every column); reserve with null actor → `system`. U service: actor mapping. Hosted-safe E: on `SAM-TUR-100G`, the reserve row shows no `@` anywhere in its card/row | DB; U; E hosted-safe |
| AC-10 filters | DB, U, E | **31**: `p_types` null / `{}` = all; `{adjust}`; `{receive,release}`; `p_from` inclusive, `p_to` exclusive (rows at exactly `p_to` excluded); `p_from >= p_to` → `INVALID_RANGE` (raised before the staff gate, also for a customer: no data revealed). U `tests/unit/catalogue/stock-history-params.test.ts` (lenient, each key alone): bad date dropped, `from_date > to_date` → both dropped, unknown type dropped, page 0/4002/`abc` dropped, never throws; IST conversion: `from_date=2026-12-22` → `2026-12-21T18:30:00Z`, `to_date=2026-12-22` → `2026-12-22T18:30:00Z` exclusive; `from` (back-link origin) is never read as a date. E: `type` + `from_date`/`to_date` filter, URL state, paging keeps filters, empty state | DB; U; E `@writes` |
| AC-11 who (history) | DB, E | **36**: SA/IO rows; FO, PC, PR, customer 0 rows; anon and service_role `42501`; FO still reads raw `stock_movements` via 02 RLS (unchanged, 13) | DB; E access matrix |
| AC-12 low-stock list | DB, U, E | **32**: active variant of active product listed when available ≤ threshold; `p_status` `out_of_stock` / `low_stock` / null filters rows and `total_count`, `in_stock` → 0 rows; `out_count` / `low_count` equal the whole list's split whatever `p_status` is; ordering available asc, `lower(product name)` (two names differing by case), `sort_order`, id; `stock_status` = `out_of_stock` iff available ≤ 0; active product in an **inactive category** listed; inactive variant / inactive product excluded; limit/offset clamps (offset max 10 000); `total_count`. U service `listLowStock` / mapping. E: rows show SKU, product, label, on hand, reserved, available, threshold, status, links Receive / Adjust / History with `from=low-stock`; "Show" filter (`?show=out|low`) and its empty states; SA sees "Change low-stock alert for {SKU}", IO does not. Hosted-safe: `SAM-GHEE-200ML` (at threshold) listed, `SAM-GHEE-500ML` (one above) not, `brass-panchapatra` variants before it, `fx-inactive-product` variants absent | DB; U; E `@writes` + hosted-safe |
| AC-13 same rule | DB, E | **32**: function output (as SA) `results_eq` a direct query of the rule over the whole DB, plus own-row cases: threshold 0 & available 0 listed, threshold 0 & available 1 not; available = threshold listed; on_hand > threshold but on_hand − reserved ≤ threshold listed; set equality with `admin_stock_variants(null,'low_stock')` ∪ `(null,'out_of_stock')` restricted to active variant + active product (03a `private.stock_rank` rule). E `@writes @local-only`: on-screen list (all pages) = SQL rule result | DB; E `@local-only` |
| AC-14 admin home card | U, E | `tests/unit/admin/stock-ops-pages-require-role.test.ts` (cases appended in the plan step that builds the card, so every step ends green): `/admin` as SA/IO calls `admin_low_stock` once with `p_limit 1`; as FO/PC/PR **no rpc call** (spy) and no card; rpc `{data:null}` → card renders zero/error state, page never throws (keeps 01 `pages-require-role.test.ts` green). `tests/unit/components/admin-stock/LowStockCard.test.tsx` (states per Part B §7). E `inventory-low-stock.spec.ts`: hosted-safe SA/IO card present with a link to `/admin/inventory/low-stock`; FO/PC/PR no card; `messages.admin.dashboardEmpty` still visible (01 contract) | U; E hosted-safe |
| AC-15 fresh | E | `inventory-low-stock.spec.ts` `@writes`: seeded variant at available 2 / threshold 5 listed → `receiveViaSql(+10)` → next GET drops it; `adjust` down to 0 → reappears first; response has no `s-maxage` / `public` cache header (NFR-S5) | `@writes` |
| AC-16 bulk access | U, E | pages-require-role (new file): `/admin/catalogue/prices` SA render; IO → `forbidden()` **after** `requireRole('catalogue')` and before any rpc (`requirePageAction`); others forbidden; anon redirect. `tests/unit/server/session-page-action.test.ts`: `requirePageAction(section, action)` order and outcomes. `tests/unit/components/admin-catalogue/CatalogueSubnav.test.tsx` unchanged + new `CatalogueSubnav-prices.test.tsx` (SA variant shows the third link; default stays two). E hosted-safe: IO gets 403 page, no "Bulk prices" link in sub-nav, no "Update prices for these products" link | U; E hosted-safe |
| AC-17 selection & preview (D6) | DB, U, E | **33**: no rule (`p_mode`, `p_value` null, `p_apply_to_mrp` false) → selection rows with new = old, `changed` false, `error_code` null, same 500 cap; a value or `p_apply_to_mrp` true without a mode → `INVALID_PRICE_RULE`; category incl. sub-categories; `p_active` true/false/null; `q` via `private.admin_search_like` (blank → all, 1 / 101 chars → `22023`, SKU prefix, name/Tamil substring, literal `%_\`); order `lower(name)`, `sort_order`, id; 500 matches OK, **501 → `BULK_TOO_MANY` detail `{count:501,max:500}`**, no rows; 0 matches → 0 rows; **writes nothing** (audit_log and variants unchanged, `updated_at` unchanged). U `admin-pricing-service.test.ts`: one rpc per call, `changedCount`, `invalidCount`, `total`. U `tests/unit/catalogue/bulk-price-params.test.ts` (lenient GET parser). E `catalogue-bulk-prices.spec.ts` `@writes` on a seeded category of 12 variants; 501-variant category → Over-500 state | DB; U; E `@writes` |
| AC-18 rule & rounding (D5) | DB, U, E | **33** and `private.bulk_price_new` direct (as postgres): the five Part A examples (4950 +10 % → 5400; 4500 +10 % → 5000; 4950 + ₹10 → 6000; 12000 −15 % → 10200; set ₹99 → 9900); halves up on .50 exactly; 0.1 % (10 bp) on 100 paise → unchanged ("No change": `changed=false`); +100 % / −90 % accepted, 10010 bp / −9010 bp / 0 / 15 bp (two decimals) → `INVALID_PRICE_RULE`; amount 150 paise (not whole rupee) and 10000100 paise (> ₹1,00,000) → `INVALID_PRICE_RULE`; set with `p_apply_to_mrp` true → `INVALID_PRICE_RULE`; function is `immutable`, has no float cast (`pg_get_functiondef !~ 'float|double|real'`). U validation `BulkPriceRule` + `toDbRule`: `"12.5"`→1250, `"0.1"`→10, `"100"`→10000 up, `"100.1"` up fail, `"90.1"` down fail, `"1.25"` fail, `"1e2"` fail, `"0"` fail; amount `"1,500"`→150000 paise, `"1,00,000"` ok, `"1,00,001"` fail, `"49.50"` fail; set `"10,00,000"` ok, `"10,00,001"` fail; direction required for percent/amount, absent for set; **negative control**: a reference `toDbRule` using `Number(x)*100` goes red on `"0.7"`/`"1.1"` | DB; U; E `@writes` |
| AC-19 MRP (D4) | DB, U, E | **33/34**: tick off → MRP unchanged; tick on (percent/amount) → MRP same rule + rounding; set + tick → `INVALID_PRICE_RULE`. U: set + `applyToMrp:true` → path `applyToMrp` | DB; U; E `@writes` |
| AC-20 row rules | DB, U | **33**: `PRICE_NOT_POSITIVE` (₹1 −90 %), `PRICE_TOO_HIGH` (₹9,99,999 + ₹10), `MRP_TOO_HIGH` (tick, MRP crosses cap while price does not), `PRICE_ABOVE_MRP` (tick off, rise above MRP); precedence order as `private.bulk_price_row_error`; valid rows `error_code` null; rounding never inverts price ≤ MRP when ticked (property check over 200 generated pairs inside SQL). U component `BatchProblems.test.tsx` | DB; U |
| AC-21 all or nothing | DB, E | **34**: 12 rows with 1 invalid → `BULK_PRICE_INVALID`, `detail.rows` lists **every** invalid row `{variant_id, sku, code}` sorted by SKU; **0 prices changed, 0 audit entries, 0 `updated_at` changes** (snapshot before/after); valid batch → changed rows updated, unchanged rows untouched (`updated_at` same, no audit); result `changed`/`unchanged` counts; inactive variants repriced. E: A11Y-11 server-side refusal (row edited via `setPriceViaSql` after preview to break the rule) | DB; E `@writes` |
| AC-22 preview must hold (D6) | DB, U, E | **34**: any row's current price or MRP ≠ expected → `PRICES_CHANGED` `detail.variant_ids` (sorted), nothing written; unknown id → `VARIANT_UNAVAILABLE`; duplicate ids, length mismatch, a null element, 0 rows → `INVALID_SELECTION`; 501 rows → `BULK_TOO_MANY`; null batch id → `INVALID_IDEMPOTENCY_KEY`. U validation `BulkPriceApplyInput` (row field `"uuid:price:mrp"` parse; bad shape, 0 rows, 501 rows). U errors: `PRICES_CHANGED` → `CONFLICT` `{variantIds}`. E `catalogue-bulk-prices-conflict.spec.ts` (A11Y-12) (a deactivation alone after preview is not stale: apply succeeds) | DB; U; E `@writes` |
| AC-23 audit with batch id (D7) | DB, E | **35**: each changed variant → exactly one `product_variant.updated` with only changed fields `{old,new}` paise, `actor_id` = SA, `source='app'`, `sku`, `product_id`, `batch_id` (same uuid on all), `batch_rule = {mode, value, apply_to_mrp}` (bp for %, paise otherwise); key set exactly `{batch_id, batch_rule, changes, product_id, sku, source}`; **single edit, activation, creation keep exactly the 03a key sets** (`{changes,product_id,sku,source}`); **leak check (Part A §4 note)**: in one transaction, `bulk_price_apply` then a direct SA single price update → second entry has no `batch_id`; a variant INSERT during an active marker carries no `batch_id` (UPDATE-only branch); `audit_log_batch_idx` exists, partial, on `(details->>'batch_id')`; 23 unchanged. E: product History page shows batch entries (A11Y / Part B §9 "Bulk price update · ref …") | DB; E `@writes` |
| AC-24 idempotent apply | DB, U, E, DBM | **34**: same batch id + same rows → `replayed=true`, 0 new audit rows, returned old/new from audit; replay with a **superset** of the audited rows → replay; with a row set that does not contain the audited rows → `IDEMPOTENCY_CONFLICT`; replay after a later single edit returns current price as new and still writes nothing. U: `batchId = idFromKey(userId, key)` (03a vectors), distinct per user. DBM: two concurrent submits of one key → one batch | DB; U; DBM; E `@writes` |
| AC-25 concurrency | DBM, E | `tests/db/bulk-price-race.test.ts` (below §5). E `catalogue-bulk-prices-conflict.spec.ts`: 03a variant edit form loaded before a batch → save → `CONFLICT` (03a AC-34 copy); two SA contexts preview the same rows, first applies, second → "Prices changed since your preview" | DBM; E `@writes` |
| AC-26 storefront | E | `e2e/admin/catalogue-bulk-prices-visibility.spec.ts` `@writes @local-only`: own active category + product; apply +10 % → next storefront HTML shows the new price; `/api/v1/catalogue/*` keeps `s-maxage ≤ 60` (header only, no sleep); 02 no-stock-leak assertions on that page after adjusts | `@local-only` |
| AC-27 pages | U, E | `tests/unit/admin/stock-ops-pages-require-role.test.ts` (same harness as 03a `catalogue-pages-require-role.test.ts`): 4 new routes × 7 principals per Part A AC-27 table; `requireRole` before any read/rpc; allowed render with `{data:null}` never throws. `e2e/admin/inventory-stock-access.spec.ts` (same matrix over HTTP, hosted-safe GET). `e2e/smoke/admin-stock-gate.spec.ts` (anon → 307 sign-in) | U; E hosted-safe; S `@smoke` |
| AC-28 actions | U, E | `tests/unit/admin/stock-ops-actions.test.ts`: `adjustStockAction` × FO/PC/PR/customer → `FORBIDDEN`, anon → `UNAUTHENTICATED`; `applyBulkPricesAction` × IO/FO/PC/PR/customer → `FORBIDDEN`; checked **before input is parsed** (malformed body still gets `FORBIDDEN`), service not called; `tests/unit/admin/action-roles.test.ts` unchanged (no new key). E `e2e/admin/inventory-stock-forbidden-writes.spec.ts`: capture SA adjust and apply action requests, replay as IO (apply only) / FO / customer → error code, 0 rows | U; E `@writes` |
| AC-29 DB functions | DB | **36**: Part A AC-29 table cell by cell (5 functions × SA, IO, FO, PC, PR, customer, anon, service_role); `adjust_stock` as service_role → `42501` (D7); `prosecdef` true and `proconfig` ∋ `search_path=""` for all five; volatility (`adjust_stock`, `bulk_price_apply` volatile; history, low stock, preview stable); the three new `private.*` helpers: no EXECUTE for any API role (13 also covers globally); `product_variants_update_admin` policy text unchanged (threshold SA-only, Q5) | DB |
| AC-30 explicit grants | DB, U | **19 change** (§6 item 2). `tests/unit/supabase/migration-03b-scope.test.ts`: each of the five public functions revoked from `public, anon, authenticated, service_role` before its single grant to `authenticated`; private helpers revoked, never granted; no `grant … on table`, no policy, no `alter default privileges … grant`; 01 `migration-grants.test.ts` R1–R4 cover both files (rollbacks exist) | DB; U |
| AC-31 storefront unchanged | all | every 02 test unchanged; migration-03b-scope: no `catalogue_*` read function, `category_visible`, `product_visible` named outside bodies; 13 (raw tables staff-only) unchanged; E after adjusts: public HTML / JSON still carry no stock numbers or thresholds (02 AC-13 assertions reused in `catalogue-bulk-prices-visibility.spec.ts`) | as owning files |
| AC-32 stock core unchanged | DB, U | 11 (only line 14 changes, §6 item 1), 12, 25, 26 unchanged; **29**: every pre-existing ledger row satisfies both new constraints (0 violating rows after seed); migration-03b-scope: `receive_stock`, `reserve_stock`, `release_stock`, `stock_ledger_drift`, `private.receive_stock_core`, `inventory_levels_guard`, append-only triggers not created/replaced/altered/granted; the only `alter type` is `add value 'adjust' after 'release'`, alone in `20261224000100` (no other statement in that file); `stock_movements` DDL limited to `add column reason_code text`, drop/add `stock_movements_delta_shape`, add `stock_movements_adjust_reason` | DB; U |
| AC-33 03a unchanged | all | every 01/02/03a/hotfix test unchanged except §6; migration-03b-scope: `private.audit_catalogue_change` body equals the 03a body after removing the `v_batch` declaration and the 3-line batch block (text diff, whitespace-normalised); 03a `migration-03a-scope.test.ts` untouched | U |
| AC-34 zero growth | E | hosted-safe specs above are GET-only; `catalogue-bulk-prices-readonly.spec.ts` opens `/admin/catalogue/prices` with filters but **no rule params**, asserts no preview region and no action call (`expectNoActionCall`); `e2e/global-teardown.ts` guard unchanged | hosted-safe |
| AC-35 speed | P | `tests/perf/stock-ops-speed.test.ts` (method of 03a `admin-speed.test.ts`: 5 warm-ups, 50 `explain (analyze)` runs as an SA JWT, nearest-rank p95): `adjust_stock` ≤ 50 ms (alternating ±1 `count_correction` with fresh keys and `p_expected_on_hand` null, so on_hand is stable); `admin_stock_history` ≤ 150 ms for a variant with 5 000 movements (seeded via `private.receive_stock_core` as postgres on the perf stack only), cases no filter / `{adjust}` / 7-day range; `admin_low_stock` ≤ 150 ms limit 25, limit 1 and `p_status` out; `bulk_price_preview` 500-variant selection ≤ 500 ms; `bulk_price_apply` 5 timed runs alternating +10 % / −10 % with MRP ticked, each ≤ 2 s **and** exactly 500 audit rows with one `batch_id` per run (fails if any row is "No change"); pages TTFB ≤ 500 ms: `/admin`, `/admin/inventory/low-stock`, a history page; `/admin/catalogue/prices` + 500-row preview ≤ 1 500 ms. Every case must return rows. Evidence `test-results/perf/stock-ops-perf.json`. CI wiring: covered by the existing 03a `perf-filter` paths (`src/server/services/admin-*`, `stock*`, `src/app/admin/**`) and the `workflows.test.ts` 03a assertion — no workflow test change | P (`@writes`, host-guarded) |
| AC-36 no oversell under race | DBM | `tests/db/stock-adjust-race.test.ts` (§5) | DBM |
| AC-37 360 px + a11y | E | A11Y-1, -2, -5, -6, -9, -17 rows; plus: new `/admin/inventory` row links named "Adjust stock for {SKU}" / "Stock history for {SKU}" and never matching `/^Receive stock for /` (03a link counters stay exact) | as A11Y rows |
| AC-38 task time | manual | R1 manual checklist on dev (not automated; A11Y-3/A11Y-4 are the automated proxies). Blocked until Raja OKs the dev migrations | manual |

### 2.2 Accessibility criteria (Part B §12)
All in `e2e/a11y/`, both projects, axe tags wcag2a/2aa/21aa/22aa, threshold **0 violations**.
| Id | Planned file and cases | Tag |
|---|---|---|
| A11Y-1 axe | `admin-catalogue-stock-axe.spec.ts`: read-only states hosted-safe (low-stock list, low-stock empty via `?show=` no-result, history list / filtered no-results, adjust form untouched, prices page step 1 only, IO 403 on prices, admin card); write states `@writes` (adjust validation, below-reserved refusal, stale-count refusal, success, replayed; preview with problems, stale-preview banner, apply refused, success) | split |
| A11Y-2 no h-scroll | `admin-catalogue-stock-layout.spec.ts`: `scrollWidth ≤ 360` on every A11Y-1 screen, incl. a 500-row preview and a history row with a 200-char note and a 40-char SKU (seeded); tables → cards < 1024 with h3 + `dt/dd`; inventory sub-nav, catalogue sub-nav (3 links) and variant stock nav fit | hosted-safe part + `@writes` part |
| A11Y-3 keyboard adjust | `admin-catalogue-stock-keyboard.spec.ts`: IO, 360, keyboard only, seeded `E2E3B-GRL-…` on hand 12 → remove 5 "Expired or spoiled" → ResultBox on-hand 7, focus on "Stock adjusted", one `adjust` row; `page.mouse` never used (spy) | `@writes` |
| A11Y-4 keyboard bulk | `admin-catalogue-prices-keyboard.spec.ts`: SA, 360, category of 12 (1 breaks MRP, 1 already round → "No change"), +10 %, untick via BatchProblems link, apply → focus on "Prices updated"; DB: 10 changed, the unticked one and the no-change one untouched; 10 audit rows, one `batch_id` | `@writes` |
| A11Y-5 labels & groups | `admin-catalogue-stock-forms.spec.ts`: `getByRole('group')` "Change", "Reason", "Change type", "Direction", "Date range"; `getByLabel` list of Part B; option hints in `aria-describedby`; SKU in every repeated name ("Include {SKU}", "Change low-stock alert for {SKU}") | `@writes` (form pages on seeded rows) |
| A11Y-6 errors | same file: empty submit → ErrorSummary "Fix 3 problems to continue", focus first "Change" radio, `aria-invalid` + linked error; Other without note → "Note (required)" | `@writes` |
| A11Y-7 refusal numbers | `inventory-adjust.spec.ts`: on hand 10 / reserved 8 (reserved via `reserveViaSql`): client check before dialog "You can remove up to 2…", 0 movements; then `reserveViaSql(+1)` after load, remove 2 → server refusal FormAlert with 10 / 9 / 1, focus on it, figures refresh, values kept, 0 movements | `@writes` |
| A11Y-8 focus after actions | `admin-catalogue-stock-focus.spec.ts`: every Part B §10 row; `document.activeElement !== body` after each | `@writes` |
| A11Y-9 dialogs | same file: titles "Remove 5 from {SKU}?", "Change prices for 11 variants?"; inert background; sr-only "changes to"; Escape → no write (movement count / `updated_at` unchanged); focus returns; focus kept during loading (action delayed by `page.route`) | `@writes` |
| A11Y-10 idempotency | `inventory-adjust.spec.ts` + `catalogue-bulk-prices.spec.ts`: double-click confirm; abort the first action response (`captureAction({abort:true})`) then "Try again" → one movement / one batch; replay copy | `@writes` |
| A11Y-11 batch failure | `catalogue-bulk-prices.spec.ts`: 2 invalid included rows → no dialog, BatchProblems names both, link focuses "Include {SKU}", 0 changes; server-side `BULK_PRICE_INVALID` case via `setPriceViaSql` | `@writes` |
| A11Y-12 stale preview | `catalogue-bulk-prices-conflict.spec.ts`: client stale banner on field edit (announced once), Apply moves focus to "Preview changes"; second SA edits a previewed price → "Prices changed since your preview" names the SKU (service maps `variantIds` → SKUs), 0 changes, "Preview again" keeps rule and exclusions (rule from the URL; unticked rows kept with JavaScript) | `@writes` |
| A11Y-13 no permission | `inventory-stock-access.spec.ts` + `catalogue-bulk-prices-readonly.spec.ts` (hosted-safe GET); crafted IO apply → `FORBIDDEN` in `inventory-stock-forbidden-writes.spec.ts` (`@writes`) | split |
| A11Y-14 targets | `admin-catalogue-stock-layout.spec.ts`: boundingBox ≥ 44×44, primaries and stock action links 48 tall, half-width Adjust/History ≥ 44 wide, no overlaps | hosted-safe (fixture pages; targets inside the preview or dialogs `@writes`) |
| A11Y-15 contrast & cues | axe colour-contrast (A11Y-1); `SignedQuantity.test.tsx`, `BeforeAfter.test.tsx`, `LowStockCard.test.tsx`, `PricePreview.test.tsx` (text + icon for every status/result); forced-colors screenshot diff in `admin-catalogue-stock-motion.spec.ts` (`forcedColors:'active'`; asserts text labels present, not pixels) | split |
| A11Y-16 motion & live regions | `admin-catalogue-stock-motion.spec.ts` (reduced motion ≤ 0.01 s hosted-safe; static busy texts need a delayed submit, so `@writes`); live-region counts in `admin-catalogue-stock-focus.spec.ts` (5 quick include toggles → 1 announcement after 500 ms) | split |
| A11Y-17 headings & titles | `admin-catalogue-stock-landmarks.spec.ts`: one h1, h2 order on prices page, h3 cards; titles "Adjust stock · {SKU} · Admin · Sannidhi", "Stock history · {SKU} · …", "Low stock · Admin · Sannidhi", "Bulk price update · Admin · Sannidhi", unique; receive title **unchanged** (03a AC-41); unique nav labels incl. "Inventory sections", "Stock actions for {SKU}" | hosted-safe |
| A11Y-18 Tamil | `admin-catalogue-stock-layout.spec.ts`: seeded Tamil name/label carry `lang="ta"` and wrap at 360 px on adjust, history, low-stock (the bulk price preview is out of scope: English names + SKU, Part B §8.3; amended 2026-12-22 per the A11Y-18 amendment); reasons and types come from `messages` (U `messages-stock-ops.test.ts`) | split |
| A11Y-19 history usable | `inventory-history.spec.ts`: 30 rows → 25 + 5; Type "Adjusted" + range; `role="status"` summary; "On hand −5" with sr-only "removed"; inverted range → "To" error, URL unchanged | `@writes` |
| A11Y-20 low-stock on screen | `inventory-low-stock.spec.ts` `@writes @local-only`: out-of-stock first, threshold 0 / available 0 listed, 10/8/alert 5 → available 2 listed, inactive product's variant absent; list total = card number = sub-nav "(n)" = SQL rule count, and the out/low split matches | `@local-only` |

### 2.3 Functional / non-functional rows
| Id | Level | Planned tests |
|---|---|---|
| FR-1 / no service role | U | `tests/unit/security/stock-ops-no-service-role.test.ts` (03b sources: no admin client import, no `SUPABASE_SERVICE_ROLE_KEY`); `stock-ops-no-delete.test.ts` (no `.delete(`, no rpc containing "delete") |
| FR-2 round-trips | U | service tests count rpc/from calls per page loader (≤ 3; history page = header read + history rpc; low-stock = list rpc (+ count reused)); `getVariantForStock === getVariantForReceive` (alias kept, 03a stock-service test unchanged) |
| FR-3 revalidation | U | actions test: `revalidatePath` called with exactly Part A FR-3 paths; never a storefront path |
| FR-4 preview is GET | U, E | params parser; E no-JS preview render (`javaScriptEnabled:false`) |
| FR-5 key lifecycle | E | key kept across retry, replaced after success (03a pattern) |
| FR-7 money parsing | U | `toDbRule` cases (AC-18 row); service never sends a computed price (fake asserts rpc args contain only rule + expected values) |
| FR-8 reason list | U | `ADJUST_REASONS` literal equality; migration-03b-scope: the CHECK's code lists equal the map (parsed from SQL) |
| FR-9 / §3 errors | U | `tests/unit/server/errors-stock-ops.test.ts`: every Part A §3 row incl. the two `23514` constraint names → `VALIDATION_FAILED` and `inventory_levels_reserved_bounds` → `ADJUST_BELOW_RESERVED`; `STALE_WRITE` still → image-order copy (03a); 02 `/api/v1` mapping unchanged; detail parsing defensive (strings in numeric slots dropped; non-uuid ids dropped) |
| FR-10 / FR-11 copy | U | `tests/unit/i18n/messages-stock-ops.test.ts`: reasons and movement types keyed by code (7 + 4), every Part B §11 static string present, leaves non-empty trimmed; namespaces `adminInventory.*` and `adminCatalogue.bulkPrice.*` (no `adminPrices`) |
| NFR-S4 batch marker | DB, E | **35**: marker set only inside `bulk_price_apply` (function body scan) and reset after; E `@writes`: `POST /rest/v1/rpc/set_config` as SA → PostgREST error (not exposed) **[gap G7]** |
| NFR-S5 dynamic pages | E | low-stock, history, prices, `/admin` responses carry no `s-maxage` / `public` |

## 3. Fixtures and data isolation
- **Users:** the 01 fixed fixture users only (`e2e-store-admin@`, `e2e-inventory-operator@`, `e2e-fulfilment-operator@`, `e2e-priest-coordinator@`, `e2e-prohithar@`, `e2e-customer@sannidhi.test`) and their storage states. pgTAP users via `tests.create_user('p3x-…')`. Perf: the 03a perf-only `e2e-perf-<run>-store-admin@sannidhi.test` on the local stack. No new hosted users.
- **pgTAP** files 29–36 create their own `tst-p29-…`/`TST-P29-…` rows inside the rolled-back transaction; pass with or without seed. Global assertions (AC-13 rule equality, drift) compare the function with a direct query over everything, so they hold on any seed.
- **E write fixtures:** `tests/fixtures/admin-stock.ts` exports `seedStockScenario(runId)` (owner connection through `pg-local`, host-guarded; unit-tested in `tests/unit/fixtures/admin-stock-fixtures.test.ts` like 03a's). Per call, inside one new **inactive** category `e2e3b-<worker>-<rand>` with **active** products (so low-stock rows appear while the storefront stays untouched), SKUs `E2E3B-…`, invented names, Tamil on one product and variant:
  - `grl` on hand 12, reserved 0, alert 5 (A11Y-3); `res` on hand 10, reserved 8 via `reserve_stock` as service_role (A11Y-7, A11Y-20); `out` active, 0/0; `t0` threshold 0, available 0; `atT` available = threshold; `inactiveProd` low variant on an inactive product; `inactiveVar` inactive low variant;
  - `hist` with 30 movements of all four types over 3 IST dates (receive/adjust via the functions as the fixture SA; reserve/release as service_role with and without actor; one receive whose actor has no profile, seeded as postgres) — 2 pages;
  - `long`: 40-char SKU + a 200-char note on an adjust;
  - a **12-variant category** for bulk prices: one variant whose +10 % breaks MRP, one priced ₹1 (MRP ₹2), which +10 % takes to ₹1.10 and rounding brings back to ₹1, so it shows "No change", one inactive, sub-category with 2 of the 12;
  - a **501-variant category** created once per spec file (`beforeAll`, `@writes`) for `BULK_TOO_MANY`.
  Prices are invented round paise values; no price above ₹5,000 so 02 `PRICE_BOUNDS` would hold even if visible.
- **`@local-only` fixtures** (AC-26, A11Y-20): own **active** category + product, deactivated in `finally`.
- **Helpers** (`e2e/helpers/admin-catalogue.ts`, added to `ADMIN_WRITE_HELPERS`): `seedStockScenario`, `adjustViaSql`, `receiveViaSql`, `reserveViaSql` (owner → `set role service_role`), `setPriceViaSql` (owner, simulating a second admin without the UI where Part B allows), `ledgerOf`, `drift`, `batchAudit(batchId)`. Paths added to `paths`: `lowStock`, `adjust(id)`, `stockHistory(id)`, `prices`.
- **Hosted-safe tests** read only the 02 fixture catalogue: `SAM-TUR-100G` (seed receive + seed reserve, actor null → "System"), `SAM-GHEE-200ML` / `-500ML` threshold boundary, `brass-panchapatra` (out of stock), `fx-inactive-product`. They assert structure and these fixture facts, never totals.
- **DBM / perf** rows: `TST-SA-<RUN>` / `TST-BP-<RUN>` in inactive categories; perf's 5 000 movements and 500-variant batch live only on the throwaway perf stack.
- **Regulated data:** none. Notes are invented ("E2E rain damage"), no names, phones, addresses or payment data; `tests/unit/fixtures/hygiene.test.ts` (existing) scans the new fixture file.
- `tests/fixtures/fake-admin-db.ts` gains `reason_code` on `stock_movements` (tester-owned fixture, Part A §6) only if a 03b unit test reads movements through it; history/low-stock services use rpc fakes instead.

## 4. Hosted vs ephemeral summary
| Runs where | Tests |
|---|---|
| Prod smoke (`@smoke`) | `e2e/smoke/admin-stock-gate.spec.ts` only: anon GET → 307 `/sign-in?next=` for `/admin/inventory/low-stock`, `/admin/inventory/variants/<id>/adjust`, `/admin/inventory/variants/<id>/history`, `/admin/catalogue/prices` (invented ids). Nothing else; nothing that writes. |
| Hosted dev/staging nightly + release regression (read-only) | `inventory-stock-access.spec.ts` (GET matrix), the hosted-safe describes of `inventory-history.spec.ts`, `inventory-low-stock.spec.ts`, `catalogue-bulk-prices-readonly.spec.ts`, `admin-catalogue-stock-{axe,layout,landmarks,motion}.spec.ts` read-only parts; growth guard flat |
| Ephemeral only | all pgTAP 29–36, DBM, perf, every `@writes` / `@local-only` E test, unit (no DB) |

## 5. Race tests and negative controls
`tests/db/stock-adjust-race.test.ts` (AC-36; ×20 each, "held" and "together" variants, as an SA JWT on both connections):
- **(a) adjust vs reserve:** H=5, R=0; A `adjust_stock(−4, 'damaged', expected 5)`, B `reserve_stock(qty 3)`. Exactly one succeeds; the other gets `ADJUST_BELOW_RESERVED` or `INSUFFICIENT_STOCK`; after: `reserved ≤ on_hand`, ledger = levels, `stock_ledger_drift()` 0 rows, no `40P01`.
- **(b) adjust vs receive with expected on hand:** A `receive_stock(+5)`, B `adjust_stock(−2, expected = pre-receipt H)`: B either sees the receipt and gets `STOCK_CHANGED`, or runs first and the receipt adds on top; final on_hand ∈ {H+5−2 (B first), H+5 (B refused)}; never H−2 (lost update).
- **(c) same key twice:** two `adjust_stock` with one key → exactly one movement, the other `replayed=true`.
- **Negative controls** (`tests/fixtures/db/`): `adjust-stock-no-lock.sql` (installs `tests_nc.adjust_stock` without `for update`) → the harness must report a violation for (a)/(b) at least once in 20, else the test fails as "not overlapping"; `adjust-stock-no-advisory.sql` (no `check_stock_call` lock) → (c) sees 2 movements or a unique error. Same pattern as 02 `reserve-stock-no-lock.sql`.

`tests/db/bulk-price-race.test.ts` (AC-25, AC-24; ×10):
- **batch vs 03a single edit:** A `bulk_price_apply` held open; B the 03a single-edit statement (`update … where id = v and updated_at = <expected>`) → B waits, then updates 0 rows (service → `CONFLICT`); reversed order → batch gets `PRICES_CHANGED`. Never both applied; exactly one audit entry for v.
- **two overlapping batches** (rows {1..6} and {4..9}, same expected prices): second gets `PRICES_CHANGED` listing 4–6 only, 0 rows of its batch changed; never `40P01` (id-ordered locks); a reversed-id-order negative control (`bulk-price-apply-desc-lock.sql`) must deadlock or the test reports the harness as non-overlapping.
- **same batch id concurrently:** one batch, the other `replayed=true`; audit rows = changed count, one `batch_id`.
- **batch vs stock functions:** `bulk_price_apply` held while `receive_stock`/`reserve_stock`/`adjust_stock` run on the same variants → stock calls do not wait on the batch (`FOR NO KEY UPDATE` vs `FOR KEY SHARE`; asserted by `wait_event_type` ≠ `Lock` within 500 ms), no `40P01`.
- **Negative control** `bulk-price-apply-no-lock.sql` (no `for no key update`) → the single-edit race shows both writes applied at least once.

Other red-for-the-right-reason controls: 29–36 fail first on missing enum value/column/functions; 30's stale test must fail against a reference that checks expected on hand **after** replay is skipped (`replay before stale` ordering); 33's rounding cases fail against a reference using `round(x::float8)` or `trunc`; 35's leak test fails against a reference without the `set_config(…, '', true)` reset; 34's all-or-nothing test fails against a reference that updates row by row in a loop and raises at the bad row without the pre-check (asserts audit count 0, not only prices); actions tests fail against a reference that parses input before `requireActionRole`; page tests fail against a reference that calls the rpc before `requireRole`; `stock-history-params` fails against a single-schema parse (one bad key drops all); AC-14 unit fails against a dashboard that calls `admin_low_stock` for FO.

## 6. Existing approved tests that must change (each needs Raja's OK, logged in the session log before the edit)
Confirmed by reading the files on 2026-12-22.
1. **`supabase/tests/11_inventory_guards.test.sql` lines 14–15** — needs Raja approval. Change `select enum_has_labels('public', 'stock_movement_type', array['receive', 'reserve', 'release'],` → `select enum_has_labels('public', 'stock_movement_type', array['receive', 'reserve', 'release', 'adjust'],` (description → `'AC-19 stock_movement_type enum labels (02 + 03b adjust)'`). Reason: pgTAP `enum_has_labels` compares the exact label array in `enumsortorder`, so it fails once 03b adds `adjust` after `release`; the 02 migration planned the value. `plan(38)` unchanged.
2. **`supabase/tests/19_api_grants.test.sql`** — needs Raja approval. Add five rows to `p19_functions`, each `array['authenticated']`: `adjust_stock(uuid, integer, text, text, integer, text)`, `admin_stock_history(uuid, stock_movement_type[], timestamp with time zone, timestamp with time zone, integer, integer)`, `admin_low_stock(stock_status, integer, integer)`, `bulk_price_preview(text, uuid, boolean, text, bigint, boolean)`, `bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)`; `select plan(52);` → `select plan(57);` (and the section comment "(26)" → "(31)"). Reason: the file's own contract (any `public` function not listed fails); signatures match the file's `oidvectortypes` format with `search_path = public`. No other row changes.
The `/admin/inventory` intro text stays "Find a variant to receive stock.", so `tests/fixtures/admin-catalogue.ts` (`inventoryIntro`) and `inventory-readonly.spec.ts` stay unchanged.

No other approved test changes. Checked and expected to stay green, as **builder contracts** (failing any of these means fix the code):
- `tests/unit/components/admin-catalogue/CatalogueSubnav.test.tsx` renders `<CatalogueSubnav current=…/>` with no other prop and expects **exactly 2 links**: the SA "Bulk prices" link must come from a new optional prop (default off) or a separate wrapper; the export name, path and `current` values stay.
- `tests/unit/admin/pages-require-role.test.ts` (01) and `catalogue-pages-require-role.test.ts` (03a): rpc resolves `{data:null,error:null}`; `/admin` as SA/IO and `/admin/inventory` (sub-nav count) must render, not throw.
- `e2e/admin/admin-shell.spec.ts`: dashboard keeps h1, badges and `messages.admin.dashboardEmpty`; `e2e/a11y/axe.spec.ts` `admin-dashboard-store-admin` must stay axe-clean with the card.
- `e2e/admin/inventory-readonly.spec.ts`, `inventory-receive.spec.ts`, `catalogue-readonly.spec.ts`, `catalogue-variants.spec.ts`, `a11y/admin-catalogue-keyboard.spec.ts`: count / locate `/^Receive stock for /` links; new links ("Adjust stock for", "Stock history for", variant stock nav "Receive"/"Adjust"/"History") must not match it; `catalogue-readonly`'s `/^Edit\b/` check stays 0 for IO.
- Receive page: title, copy and success box unchanged after the ResultBox extraction (03a receive tests); the new variant stock nav must have a unique label (03a landmarks spec).
- `tests/unit/i18n/messages-admin-catalogue.test.ts`: every leaf in `adminCatalogue`/`adminInventory` (incl. new reasons) non-empty, trimmed.
- `23_catalogue_audit`, `26_sku_lock`, `12_stock_functions`, `13_catalogue_rls_matrix` (incl. "no private function executable"), `tests/unit/supabase/migration-grants.test.ts` (R4 needs both rollback files), `migration-03a-scope.test.ts`, `database-types.test.ts`, `action-roles.test.ts`, `permissions.test.ts`, `workflows.test.ts`, `smoke-tags.test.ts`: unchanged.

## 7. Gaps (status after the merge)
- **Closed:** G1 low-stock filter and split counts (`p_status`, `out_count`, `low_count`; C10) · G2 bulk step 1 count and names (`bulk_price_preview` with no rule) · G4 short-note copy (Part B §4) · G5 SKUs on screen from the preview rows (builder contract, Part A AC-22; tests assert SKUs) · G6 products-list link passes only `q` and `category` · G9 a page past the last re-reads the last page (service; unit-tested).
- **Accepted as written:** G3 low-stock list has no search, so total/order e2e checks run `@local-only` · G7 batch marker can be set only from raw SQL (PostgREST does not expose `set_config`; test asserts the REST path is closed) · G8 an all-"No change" batch writes nothing, so a replay re-runs harmlessly · G10 hosted history relies on the seeded `SAM-TUR-100G` reserve · G11 AC-38 manual timing waits on Raja's OK for the 03a and 03b dev migrations.

## 8. Conflicts
Resolved before build; see "Conflicts resolved" at the top of this spec. Rows formerly marked [Cn] follow those resolutions.

## 9. Planned test counts (approximate, for the plan)
| Layer | Files | Cases |
|---|---|---|
| pgTAP (DB) | 8 new (29–36) + 2 edited (11, 19) | ≈ 320 new assertions (29 ≈ 26 · 30 ≈ 60 · 31 ≈ 40 · 32 ≈ 30 · 33 ≈ 50 · 34 ≈ 55 · 35 ≈ 25 · 36 ≈ 35) + 5 rows in 19 |
| DBM race | 2 new + 4 negative-control SQL fixtures | 9 scenarios (adjust 3, bulk 4, + 2 control runs), ×10–20 iterations |
| Unit | ≈ 22 new files (validation, 2 services, errors, actions, pages, session, 3 URL parsers, migration scope, i18n, 2 security scans, fixtures, 8 components) | ≈ 360 |
| E2E functional | 9 new (`inventory-adjust`, `inventory-history`, `inventory-low-stock`, `inventory-stock-access`, `inventory-stock-forbidden-writes`, `catalogue-bulk-prices`, `-readonly`, `-conflict`, `-visibility`) | ≈ 120 per project (≈ 45 hosted-safe, ≈ 75 `@writes`, 4 `@local-only`) |
| E2E a11y | 8 new (`admin-catalogue-stock-{axe,layout,keyboard,forms,focus,landmarks,motion}`, `admin-catalogue-prices-keyboard`) | ≈ 70 per project |
| Perf | 1 new | 11 budgets (4 functions incl. 3 history cases, apply ×5 runs, 4 pages) |
| Smoke | 1 new | 4 (anon gate, GET only) |
