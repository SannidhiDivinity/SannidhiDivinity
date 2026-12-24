# Spec: Cart (05a)
Intent: ./intent.md (approved 2026-12-24) · Status: approved (Raja, 2026-12-24, S1–S13 as recommended; the build waits for Raja to start it) · Date: 2026-12-24
Parts: §0 decisions (this page) · A technical (architect) · B screens (designer) · C tests (tester). Where parts differ, AC text wins, then Part B copy.
Not built: nothing in this document exists in the code yet. The database design was run on a throwaway PostgreSQL 16; CI on PostgreSQL 17 is still to come.

## §0 Decisions for Raja (approved 2026-12-24 as recommended)
| # | Decision | Recommended | Alternative and its cost |
|---|---|---|---|
| S1 | A master switch for the cart | Yes, off by default. Nothing about the cart shows until you turn it on, so R1 stays browse-only. A delivery fee must be set first (₹0 is allowed). | No switch: R1 would show a cart nobody can pay from |
| S2 | Limits per cart | 30 different lines, up to 99 of a product, up to 10 of a kit | Higher limits: slower cart; bulk buyers must contact the shop either way |
| S3 | How long a guest's cart is kept | 30 days after its last change. Signed-in carts stay until emptied. | Longer: more stored data; shorter: returning guests find an empty cart |
| S4 | Protection against fake guest carts | At 10,000 guest carts, those untouched for a day are cleared first; if there are none, new guests are asked to sign in | No cap: anyone could fill the database. A per-visitor limit is still needed before real sales (08a). |
| S5 | Prices that change while an item is in the cart | Always charge today's price, and show "Price changed from ₹60 to ₹55" until the customer presses OK | Charge the old price: you would sell at outdated prices |
| S6 | Items that can't be bought right now | They stay in the cart, clearly marked and left out of the total. If the cart wants more than is in stock, it says so without showing the number. | Show "only 3 left": helps customers, but reveals your stock |
| S7 | Kit extras | Start unticked | Pre-ticked: sells more, but regulators treat it as a deceptive practice |
| S8 | "Add to cart" on product and kit cards | No, only on the product and kit pages, because most items need a size or tier choice first | On cards as in the mockup: one tap less, but the shop would have to guess the size |
| S9 | Free delivery rule | "₹999 or more" (the amount itself counts) | "Above ₹999", as in the mockup: an order of exactly ₹999 pays the fee |
| S10 | New pincodes | Start switched on. Paste a list with optional area names, check it, then add. | Start off: one more step for every pincode |
| S11 | Existing tests that must change | Ten now, because a new admin page, tables and test job appear on pinned lists; nine files later, when you turn the cart on in dev (Part C §6). None is weakened. | None: the checks cannot pass without them |
| S12 | Test runs | One extra pull-request job with the cart on (about 13 more machine minutes, about 1 more minute of waiting). Before the build, a small separate change makes the nightly browser tests run four at a time (about 12–14 minutes instead of 23, an estimate) and measures site speed before they start. | Leave as is: the nightly run would soon pass its 30-minute limit |
| S13 | Architecture additions | The six rows in Part A §8 | — |

## Problems found and fixed while merging the parts
| Problem | Fix |
|---|---|
| Someone flooding the shop with fake carts could have locked new guests out for a month | Old guest carts are cleared after one day once the limit is reached |
| Pausing the cart could have lost a guest's items at their next sign-in | Nothing is merged or forgotten while the cart is off |
| Two items could be "not enough" together with no hint why | The cart names the shared item and the other line |
| "Undo" after removing an item had no way to know what to add back | The cart now carries what Undo needs |
| The item count beside the total included items that can't be bought | Only items in the total are counted |
| Nine test files would have failed in dev once the cart was on; six were not on any list | All are listed with their change (Part C §6.2) |

---
# Part A — Technical (architect) · 05a cart
Feature: 05a-cart · Author: Claude (architect) for Raja · Status: draft for review · Date: 2026-12-24
Inputs: intent.md (approved 2026-12-24, Q1–Q4 (a); 05a half only), `.contract.md` (orchestrator), architecture.md, 04a spec Part A (format, FR-11), migrations `20261221000200_inventory`, `20261222000100_explicit_api_grants`, `20261225000100_poojas_kits` (and the 01/02/03a helpers they call), `src/server/services/*`, `src/server/supabase/*`, `src/server/http/errors.ts`, `src/lib/auth/permissions.ts`, `src/lib/flash.ts`, sign-in actions, `/auth/confirm`, `SiteHeader`, product and kit pages, the pinned tests named in §7. Part B (designer) was not read: it is written in parallel.
Locks: schema lock and architecture lock, both held by 05a on the roadmap [Certain].
Principals as 04a: **anon**, **customer** (signed in, no role), **SA** store_admin, other staff, **service_role**. Money: integer paise in Postgres and services. Write ACs are `@writes` (throwaway stacks only).
Not built: nothing here exists in the code. The SQL in §4.2 was run on a throwaway PostgreSQL 16 (§4.6); CI (PG 17, Supabase CLI) is still the proof.

## 1. Acceptance criteria

### US-1 Switch and delivery settings (SA)
- **AC-1 Switch off by default.** Given the migration on any database, `store_settings.cart_enabled` is false. While false: every cart write function called with valid arguments raises `CART_DISABLED`; `cart_header` returns `enabled = false`; `cart_view` returns `{"enabled": false}` and nothing else; `cart_merge_guest` returns `merged = false` without error; the header, product page, kit page and pincode checker render no cart entry point; `/cart` shows Part B §9's closed page without cart data. Carts that exist are kept and reappear when switched on.
- **AC-2 Settings.** Given SA on `/admin/delivery`, when they save the delivery fee (whole rupees ₹0–₹10,000), the free-delivery amount (whole rupees ₹1–₹10,00,000, or blank = never free) and the switch, with the 03a `updated_at` token, then `store_settings` changes and one `store_setting.updated` audit row records `{old, new}` for each changed column (`cart_enabled`, `delivery_fee_paise`, `free_delivery_min_paise`). Switching on while the fee is blank is refused (`store_settings_cart_needs_fee` → field `deliveryFee`). Stale token → `CONFLICT`.
- **AC-3 Delivery areas.** Given SA, when they add one pincode or paste many (≤ 200 lines, one `pincode[, area name]` per line, six digits, first digit 1–9; area name ≤ 60; Tamil name on a single add or edit), then "Check list" reports ready, already listed, repeated and invalid lines and saves nothing, and "Add" writes all ready rows in one statement as **active** `delivery_areas` rows; pincodes already listed are not changed or reactivated. SA edits the names or the pincode (token) and switches a row on or off; rows are never deleted (no DELETE grant). Every insert and every change of pincode, names or active flag writes `delivery_area.created|updated|activated|deactivated` with `{source, pincode, changes}`. Blank lines are ignored; a repeated pincode keeps its first name. Customers and other staff read 0 rows, their inserts raise `42501` and their updates change 0 rows; anon gets `42501`.

### US-2 Adding to the cart (customers and guests)
- **AC-4 Product.** Given the cart is on and a product variant is visible on the shop (variant active, `product_visible`), when anyone adds it with quantity 1–99, then: with no cart, a cart is created (guest: a new secret is returned once and set as the cookie, AC-11); the same variant already in the cart → quantities add, capped at 99, and the result says `capped = true`; else a new line. The result carries the line's status, so the page can say the cart now wants more than is in stock. The line's last-seen price becomes the current price. Refused, writing nothing (a just-created cart is rolled back too): unknown, inactive or hidden variant → `VARIANT_UNAVAILABLE`; no unit available → `CART_OUT_OF_STOCK`; quantity outside 1–99 → `VALIDATION_FAILED`; a 31st distinct line → `CART_FULL`.
- **AC-5 Kit.** Same rules for a kit tier named by kit slug + tier slug (both active), quantity 1–10, and 0–40 chosen optional extras named by SKU. Each SKU must be an optional line of that tier whose variant is visible on the shop, each at most once (`CART_EXTRA_INVALID`). Same tier with the same extras → same line (quantities add, capped at 10); different extras → separate lines. Kit or tier unknown or inactive → `KIT_UNAVAILABLE`; one kit with those extras cannot be supplied, or the tier's price is blocked (under ₹1 or above its MRP total, 04a D2) → `CART_OUT_OF_STOCK`.
- **AC-6 Replays.** Each add carries an Idempotency-Key. Re-sending the cart's most recent add key changes no line, quantity or price and returns `replayed = true` with the line's current quantity (double click, retried request). A different key adds again.
- **AC-7 No stock is held.** No cart function writes `inventory_levels` or `stock_movements`; `stock_ledger_drift()` stays empty.

### US-3 The cart shows current prices and stock (intent 05a bullets 3; contract 4–6)
- **AC-8 Prices.** `cart_view` prices every line now: product = variant price; kit = the tier price from `private.kit_tier_quotes` (the 04a single source) + each chosen extra at variant price × its recipe quantity. Line total = unit × quantity. When a line's current unit price differs from its last-seen price, the line carries both (`price_changed`) until the customer accepts (`cart_accept_prices`, Part B's "OK") or changes that line's quantity. Reading never updates the last-seen price.
- **AC-9 Status per line**, first match: `unavailable` (product not on the shop; kit or tier inactive; an item's variant or product inactive; a chosen extra no longer in the recipe) · `out_of_stock` (one unit of the line alone cannot be supplied, or the tier price is blocked) · `short` (demand summed per variant over every counted line, kits expanded and extras included, exceeds what is available) · `low_stock` (any needed item within its own low-stock alert) · `in_stock`. A `short` line also names the scarce item and the other lines that need it (`short_with`: names and the customer's own line ids, never a number). Example (fixture): Kumkum 70 available; product line 66 + kit line ×2 (1 included + 1 extra each) + kit line ×1 → 71 > 70 → all three lines `short`; product back to 4 → none short. A kit line of quantity 1 with no extras, alone in the cart, has its tier's kit-page status, except that an inactive included item makes it `unavailable`.
- **AC-10 Totals.** Counted lines = `in_stock`, `low_stock`, `short`. `unavailable` and `out_of_stock` lines stay listed (name, label, kit and tier names), are excluded from the item total and are removed only by the customer. Price is hidden (null) for `unavailable` lines. Delivery fee = 0 when no line is counted or the item total ≥ the free-delivery amount, else the admin fee; `amount_to_free_delivery_paise` = shortfall when a free amount is set; total = items + fee. "Inclusive of all taxes" as 02. Every number comes from Postgres.
- **AC-11 Never a stock number in public.** No public function returns `on_hand`, `reserved`, available counts, thresholds, `available_kits`, MRP totals, price-check status, allocation shares, `updated_by`, owner ids, the secret hash or catalogue row ids, with one exception: a visible product line's variant id, already public on its product page (asserted recursively over `cart_view` JSON). That id and a live kit line's extra SKUs let Undo add the same line again. A product line shows slug, SKU, MRP and image only while it is visible on the shop; a kit item inside a line shows name, label, quantity per kit, role and status only.
- **AC-12 Pincode.** On a cart with lines, the customer enters a pincode; `cart_set_pincode` stores it on the cart (blank clears it) and answers `delivers` (active area; with area names), `not_delivered`, or `no_areas` (no active area at all). `cart_view` recomputes the answer on every read, so an area added or switched off later is reflected. Bad format → `VALIDATION_FAILED` field `pincode`; no cart → `NOT_FOUND`. 05a never refuses anything because of the pincode (05b does at checkout).
- **AC-13 Before 05b.** `/cart` shows no working checkout control (contract 10; copy in Part B).

### US-4 Guest secrecy, sign-in merge and access
- **AC-14 Guest secret.** A guest cart is reachable only with its secret: 32 random bytes from Postgres (two `gen_random_uuid()`, 244 random bits), 43 base64url characters, returned once by the add that creates the cart and never again (a replay returns null). Only `sha256(secret)` is stored. A missing, malformed or unknown secret reads as "no cart" (never an error that distinguishes the cases); on an add it creates a new cart with a new secret (never re-opens a deleted one). Cookie: `__Host-sannidhi_cart` when the site is https (`secureCookies()`), else `sannidhi_cart`; httpOnly, SameSite=Lax, Path=/, Max-Age 30 days, re-set on each guest write. The secret is sent to Postgres only in a POST body (supabase-js `rpc` default; never `get: true`) and never logged.
- **AC-15 Signed-in carts.** A signed-in caller's cart is found only by `auth.uid()`; any secret they send is ignored for reading. Customer B can neither read, change nor remove customer A's lines (a foreign line id → `CART_LINE_NOT_FOUND` / `removed = false`).
- **AC-16 Merge at sign-in.** When sign-in succeeds (`verifyOtp` action and `/auth/confirm`) and the cart cookie is present, the server calls `cart_merge_guest(secret)`: the account cart is created if needed; same line → quantities add, capped (count reported as `capped`), the guest's last-seen price kept; other lines move; the account keeps its pincode, else takes the guest's; the guest cart is deleted; the cookie is deleted. Nothing is dropped silently: lines may exceed 30 after a merge (new lines are then refused until under 30). A merge never blocks or fails sign-in: any error is logged by code only and the cookie is kept, and the next cart write by the signed-in customer merges first (lazy merge). Merging an already-merged or unknown secret is a no-op. While the cart is switched off nothing is merged and the cookie is **kept**, so the guest's lines survive a pause. After sign-out the browser has no cart until the next add, unless the guest cookie was kept because the merge failed or the cart was off (the account cart is not shown on a shared device).
- **AC-17 Database access** (the real control):

  | Object | anon | customer | SA | service_role |
  |---|---|---|---|---|
  | `carts`, `cart_lines` (table) | `42501` | `42501` | `42501` | SELECT only |
  | `delivery_areas` (table) | `42501` | 0 rows; insert `42501`, update 0 rows | SELECT, INSERT, UPDATE | SELECT, INSERT, UPDATE |
  | `cart_header`, `cart_view`, `cart_add_product`, `cart_add_kit`, `cart_set_quantity`, `cart_remove_line`, `cart_accept_prices`, `cart_set_pincode` | execute (own guest cart by secret) | execute (own cart) | execute (own cart) | no EXECUTE |
  | `cart_merge_guest` | no EXECUTE | execute | execute | no EXECUTE |
  | every `private.cart_*` helper | no EXECUTE | no EXECUTE | no EXECUTE | no EXECUTE |

### US-5 Limits, abuse and clean-up
- **AC-18 Limits** (architect's choice, contract 7; D2): 30 lines per cart; product quantity 1–99; kit quantity 1–10. Three full kits (40 recipe lines each) fit as 3 lines; their demand (up to 120 variants) is 05b's to reserve.
- **AC-19 Clean-up without a new service.** A guest cart idle 30 days (no write) is deleted by the next guest-cart creation, oldest first, at most 20 per creation (`for update skip locked`). Removing the last line of a guest cart deletes the cart and the cookie. Signed-in carts are kept (deleted with the account).
- **AC-20 Abuse cap.** Once 10,000 guest carts exist, each new one first deletes up to 20 guest carts idle for 1 day (instead of 30); if none is that old, the new cart is refused (`CART_BUSY`, Part B: "sign in to use your cart"). Existing guest carts under a day old and all signed-in carts keep working (D3). A flood therefore blocks new guests for about a day at most, not a month; a per-visitor rate limit is still needed before real sales (08a).

### US-6 Header, pages and regression
- **AC-21 Header count.** `SiteHeader` adds one `cart_header` call to its existing `Promise.all` (user-scoped client, React `cache` per request, shared with the product and kit pages' "is the cart on" check). It returns `enabled`, `line_count`, `item_count` (the badge shows `item_count`) and `free_delivery_min_paise` (null unless at least one area is active; for the announcement bar). Any error, including a database without this migration (`PGRST202`), counts as `{enabled: false}`, is logged by code only, and the page still renders. Storefront pages are already per-request (the header reads the session cookie) [Certain: `getAccountSummary`], and `/api/v1` cacheable routes render no header, so no cached page becomes uncached. The 02/04a `/api/v1` responses keep their cache headers and never set a cart cookie.
- **AC-22 Concurrency** (two or more connections, ×20, then `stock_ledger_drift()` = 0 rows and no `40P01`): (a) parallel adds to one cart → one line, quantities summed (capped), replays never double-add; (b) parallel first adds by one customer → one cart; (c) parallel merges of one guest cart by one or two customers, mixed with guest adds and account adds → exactly-once merge, quantities conserved, no deadlock; (d) two guest carts merged into one account at once → both merged; (e) cart adds and `cart_view` finish within 500 ms with no lock wait during a tier save, a price edit, `bulk_price_apply` or `reserve_stock` holding their locks. AC-20's cap is soft under races and is tested one call at a time.
- **AC-23 Speed** (perf job, throwaway stack, 02/04a volume seed): `cart_view` on a 30-line cart with 3 × 40-line kits p95 ≤ 150 ms; `cart_header` p95 ≤ 20 ms; `cart_add_*` p95 ≤ 150 ms; measured as in 04a (`explain analyze` execution time); storefront page TTFB gates of 02/04a (≤ 500 ms) still pass with the header call.
- **AC-24 Must not change.** Every 02–04a function, trigger, policy and grant is untouched; `store_settings` only gains three columns, three constraints and one audit trigger. 02/04a DTOs, `/api/v1` responses and search are unchanged. All existing tests pass except the approved changes in §7.
- **AC-25 Zero growth.** Hosted runs never write carts or delivery areas; `carts`, `cart_lines`, `delivery_areas` join the hosted guarded tables. On dev the switch stays off until Raja turns it on.

## 2. Functional requirements
- **FR-1 Layering.** Pages and server actions → services → Supabase with the caller's **user-scoped** client (`createClient()`; anon for guests). No service-role key (the `*-no-service-role` security tests apply to the new files). Public reads never use `.from()` on cart tables.
- **FR-2 Storefront actions** (`src/app/(store)/cart/actions.ts`, `'use server'`): `addProductToCart`, `addKitToCart`, `updateCartLine`, `removeCartLine`, `acceptCartPrices`, `checkPincode`. Order: Zod parse → read cart cookie (invalid format = none) → one service call → cookie: set when `newSecret` is returned; re-set (Max-Age refresh) after any guest write; delete when the caller is signed in (the write merged first) or `cartDeleted` → `revalidatePath('/cart')` (and the current page for the header count) → `ActionResult`. Without JavaScript a successful add redirects to `/cart`, and a refused one back to the page with `?cart=<code>` from a fixed list that the page turns into Part B's copy. Next's built-in server-action Origin check applies [Certain: Next.js server actions compare Origin and Host]; no role check (public).
- **FR-3 Sign-in merge.** `verifyOtp` (sign-in action) and `/auth/confirm` call `mergeGuestCart` only when the cart cookie is present, after the session is set, inside `try/catch`; delete the cookie after a successful call while `cart_header.enabled` is true; keep it on error and while the cart is off. The flash text follows Part B §8 when lines moved, combined or were capped; redirects are unchanged.
- **FR-4 Admin.** New section `delivery` (`SECTION_ROLES.delivery = ['store_admin']`, `PAGE_SECTIONS` after `kits`; label from Part B). Page `requireRole('delivery')`; writes through `runAction('write.catalogue', …)` (SA only; `ACTION_ROLES` unchanged). Settings: 03a `updateWithToken('store_settings', …)` with only the three new columns in the payload (the 04a discount-limit form keeps its own). Areas: list = one PostgREST select (filter by pincode prefix or name, active/inactive, 50 per page, ordered by pincode); paste = one `upsert(rows, { onConflict: 'pincode', ignoreDuplicates: true }).select('pincode')`, "already listed" = submitted − returned; edit and on/off = `updateWithToken('delivery_areas', …)`. `AdminTable` gains `'delivery_areas'`.
- **FR-5 Product and kit pages.** Render the add controls only when `getCartHeaderForRequest().enabled`. Product page sends the selected variant's `id` (already in `VariantDto`); kit page sends kit slug, tier slug and the chosen extras' SKUs (already in `KitLineDto`). No change to `catalogue_product` / `catalogue_kit` or their DTOs. Controls are separate components, so the existing `ProductDetails` / `KitPriceBlock` unit tests keep passing unchanged.
- **FR-6 Money and stock** only from Postgres: services pass the database's numbers through; TypeScript never adds prices or decides statuses.
- **FR-7 Copy** under a new `cart.*` namespace (and `adminDelivery.*`); never under `kits.*` (`messages-kits.test.ts` forbids "add to cart" there).
- **FR-8 For 05b and 04b** (specified here, built there). 05b: lock the cart (`private.cart_open`), read `private.cart_lines_priced` (refuse unless every line is `in_stock`/`low_stock`), reserve `private.cart_demand` in one transaction (chunked over 50 variants and 1,000 units per variant, 04a FR-11), freeze unit prices and the 04a allocation on order lines; lock order cart → kit → tier → variants → inventory. 04b: add a kind (e.g. `custom_kit`) by widening `cart_lines_kind_check` and `cart_lines_shape`, a child table for its component changes, a third branch in `private.cart_line_needs` and the kit price rule in `private.cart_lines_priced`; `line_key` prefix `c:` + a hash of the customisation. No 05a column changes meaning.

## 3. Non-functional requirements
**Security**
- NFR-S1: every new public function is `SECURITY DEFINER`, `set search_path = ''`, schema-qualified, revoked from the four roles before its grant; private helpers never granted (§4.3).
- NFR-S2: guest access = possession of the secret (AC-14); the hash index makes lookups constant-time per call and no response reveals whether a secret ever existed. Brute force over 2^244 is not a risk; the abuse surface is cart *creation*, bounded by AC-20 [Certain].
- NFR-S3: cart tables are closed to every API role except service_role SELECT (tests, growth guard). RLS on, no policies, never FORCE.
- NFR-S4: personal data: an account cart is tied to a user id; a pincode is stored on a cart. No names, phones or addresses (05b). Carts are deleted with the account (FK cascade) and guest carts after 30 idle days. Fixtures use invented pincodes.
- NFR-S5: abuse: anyone holding the public anon key can call the cart functions directly (as through the site). Bounded by caps (30 lines, 10,000 guest carts) and clean-up; a per-IP rate limit needs Vercel or Supabase settings outside the repo and belongs to 08a's security review [Likely].

**Errors** (01 shape; storefront and admin actions return `ActionResult`)
| Source | Code | HTTP | Field / details |
|---|---|---|---|
| P0001 `CART_DISABLED` | CART_DISABLED | 409 | — (UI reloads; entry points disappear) |
| P0001 `CART_NOT_FOUND` | NOT_FOUND | 404 | — |
| P0001 `CART_LINE_NOT_FOUND` | CART_LINE_NOT_FOUND | 404 | — (UI refreshes the cart) |
| P0001 `CART_FULL` | CART_FULL | 409 | `{ max: 30 }` (constant in the service) |
| P0001 `CART_BUSY` | CART_BUSY | 503 | — |
| P0001 `CART_QUANTITY_INVALID` | VALIDATION_FAILED | 400 | `quantity` |
| P0001 `CART_EXTRA_INVALID` | VALIDATION_FAILED | 400 | `extras` |
| P0001 `CART_OUT_OF_STOCK` | CART_OUT_OF_STOCK | 409 | — (never a number) |
| P0001 `KIT_UNAVAILABLE` | KIT_UNAVAILABLE | 409 | — |
| P0001 `VARIANT_UNAVAILABLE`, `INVALID_IDEMPOTENCY_KEY` (exist) | as 02 | 409 / 400 | `{ variantIds }` |
| P0001 `INVALID_PINCODE` | VALIDATION_FAILED | 400 | `pincode` |
| 23514 `store_settings_cart_needs_fee` | VALIDATION_FAILED | 400 | `deliveryFee` |
| 23514 `store_settings_delivery_fee_check`, `store_settings_free_delivery_min_check`, any `delivery_areas_` check | VALIDATION_FAILED | 400 | backstop (Zod first) |
| 23505 `delivery_areas_pincode_key` (edit) | PINCODE_TAKEN | 409 | `pincode` |
| `PGRST202` (function absent: dev before the migration) | header and pages: enabled = false; actions: INTERNAL | — | logged by code |
| 42501 | FORBIDDEN | 403 | — |
`CATALOGUE_CONSTRAINT` gains `delivery_areas|carts|cart_lines`. Messages never contain a stock figure.

**Performance:** AC-23. `cart_view` evaluates the cart once through `cart_lines_priced` (≤ 30 lines, ≤ 1,230 recipe rows) and `cart_line_needs`; sandbox: 24 ms for 30 lines (27 products + 3 kits), `cart_header` 0.7 ms [Likely, PG 16, no load]. Index `carts_guest_idle_idx` serves clean-up and the cap count; `carts_user_id_key` / `carts_guest_secret_hash_key` serve lookups.

**Concurrency.** Lock order: account cart → guest cart → cart lines. Every write locks its cart first by updating it (`updated_at`), so adds, quantity changes and merges on one cart serialise and the 30-line check is exact. Cart functions take no explicit catalogue or stock lock; inserting a line takes `FOR KEY SHARE` on the variant / tier (FK), which conflicts with none of `FOR NO KEY UPDATE` (tier save, price edit), `FOR SHARE` (tier save on variants) or inventory locks [Certain: Postgres lock matrix; sandbox-measured]. No catalogue or stock function locks a cart row, so no cycle is possible; 05b keeps cart-first. Concurrent first adds by one customer meet on `carts_user_id_key` (`on conflict do nothing`, then the row lock).

**Accessibility:** Part B. **Data:** Tamil columns on area names (principle 5).

## 4. Data model
Schema lock: 05a. **One migration, one rollback.** New: 3 tables, 9 public functions, 13 private functions (12 helpers, 1 trigger function), 5 triggers (one on `store_settings`); `store_settings` gains 3 columns and 3 constraints. Text + CHECK, no enum. After applying locally run `npm run db:types` and commit `src/types/database.ts`.

### 4.1 Entities
| Table | Purpose | Key rules |
|---|---|---|
| `store_settings` (+3 columns) | `cart_enabled` (default false), `delivery_fee_paise` (null = not set), `free_delivery_min_paise` (null = never free) | switch on needs a fee; whole rupees; audited |
| `delivery_areas` | One row per pincode, optional area names, active flag | pincode unique `^[1-9][0-9]{5}$`; new rows active; never deleted; SA only; audited |
| `carts` | One per account (`user_id`) or per guest (`guest_secret_hash`, 32-byte SHA-256); remembered pincode; last add key | exactly one owner; deleted with the account; guests idle 30 days deleted lazily |
| `cart_lines` | `product` (variant) or `kit` (tier + sorted extra variant ids); quantity; last-seen unit price | `(cart_id, line_key)` unique; product qty ≤ 99, kit qty ≤ 10, ≤ 40 extras; no `is_active`/`updated_by` (customer data, not admin-editable: C1) |

### 4.2 Migration — `supabase/migrations/20261226000100_cart.sql`
```sql
-- 05a-cart · cart switch and delivery settings on store_settings; delivery areas; server-side carts (signed-in and
-- guest) with product and kit lines; one cart price and availability core (reuses private.kit_tier_quotes); public
-- cart functions; guest-cart merge at sign-in; lazy clean-up of idle guest carts.
-- Explicit grants (decision 2026-12-22). No API role reads or writes carts or cart_lines directly (service_role may
-- read them for tests and the growth guard): every cart read and write goes through the SECURITY DEFINER functions
-- below, which find a signed-in cart only by auth.uid() and a guest cart only by the SHA-256 of its secret.
-- Lock order: account cart → guest cart → cart lines. Cart functions never lock catalogue or stock rows (the foreign
-- keys take FOR KEY SHARE only), and no catalogue or stock function ever locks a cart row (05b: cart first, then
-- kit → tier → variants → inventory).
-- Rollback (manual only): supabase/rollbacks/20261226000100_cart.down.sql

-- ===== 1. store settings: cart switch, delivery fee, free-delivery amount (audited) =====
alter table public.store_settings
  add column cart_enabled boolean not null default false,
  add column delivery_fee_paise bigint,
  add column free_delivery_min_paise bigint,
  add constraint store_settings_delivery_fee_check
    check (delivery_fee_paise is null or (delivery_fee_paise between 0 and 1000000 and delivery_fee_paise % 100 = 0)),
  add constraint store_settings_free_delivery_min_check
    check (free_delivery_min_paise is null
           or (free_delivery_min_paise between 100 and 100000000 and free_delivery_min_paise % 100 = 0)),
  add constraint store_settings_cart_needs_fee check (not cart_enabled or delivery_fee_paise is not null);

create trigger store_settings_audit_cart after update on public.store_settings
  for each row execute function private.audit_kit_change('cart_enabled', 'delivery_fee_paise', 'free_delivery_min_paise');

-- ===== 2. delivery areas (admin data, never deleted; new rows active) =====
create table public.delivery_areas (
  id           uuid primary key default gen_random_uuid(),
  pincode      text not null unique check (pincode ~ '^[1-9][0-9]{5}$'),
  area_name    text check (area_name is null or char_length(btrim(area_name)) between 1 and 60),
  area_name_ta text check (area_name_ta is null or char_length(btrim(area_name_ta)) between 1 and 60),
  is_active    boolean not null default true,
  updated_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger delivery_areas_row_meta before insert or update on public.delivery_areas
  for each row execute function public.set_row_meta();

create function private.audit_delivery_area() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_col     text;
begin
  if tg_op = 'UPDATE' then
    foreach v_col in array array['pincode', 'area_name', 'area_name_ta', 'is_active'] loop
      if (to_jsonb(old) -> v_col) is distinct from (to_jsonb(new) -> v_col) then
        v_changes := v_changes || jsonb_build_object(v_col,
                       jsonb_build_object('old', to_jsonb(old) -> v_col, 'new', to_jsonb(new) -> v_col));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return null;
    end if;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor,
          'delivery_area.' || case when tg_op = 'INSERT' then 'created'
                                   when not v_changes ? 'is_active' then 'updated'
                                   when new.is_active then 'activated' else 'deactivated' end,
          'delivery_areas', new.id,
          jsonb_build_object('source', v_source, 'pincode', new.pincode)
            || case when tg_op = 'INSERT' then jsonb_build_object('is_active', new.is_active)
                    else jsonb_build_object('changes', v_changes) end);
  return null;
end $$;
create trigger delivery_areas_audit after insert or update on public.delivery_areas
  for each row execute function private.audit_delivery_area();

-- ===== 3. carts and lines =====
-- One cart per signed-in customer (user_id) or per guest secret (only its SHA-256 is stored). Lines: a product
-- variant, or a kit tier with chosen optional extras (variant ids, sorted). line_key identifies "the same line"
-- (quantities add); 04b adds kinds by widening the two CHECKs, not by changing these columns.
create table public.carts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid unique references public.profiles(id) on delete cascade,
  guest_secret_hash bytea unique,
  delivery_pincode  text check (delivery_pincode is null or delivery_pincode ~ '^[1-9][0-9]{5}$'),
  last_add_key      text check (last_add_key is null or char_length(last_add_key) between 1 and 255),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint carts_one_owner check ((user_id is null) <> (guest_secret_hash is null)),
  constraint carts_secret_hash_length check (guest_secret_hash is null or octet_length(guest_secret_hash) = 32)
);
create index carts_guest_idle_idx on public.carts (updated_at) where user_id is null;
create trigger carts_set_updated_at before update on public.carts
  for each row execute function public.set_updated_at();

create table public.cart_lines (
  id                    uuid primary key default gen_random_uuid(),
  cart_id               uuid not null references public.carts(id) on delete cascade,
  kind                  text not null check (kind in ('product', 'kit')),
  line_key              text not null check (line_key ~ '^[a-z]:[0-9a-f:-]{36,120}$'),
  variant_id            uuid references public.product_variants(id) on delete restrict,
  kit_tier_id           uuid references public.kit_tiers(id) on delete restrict,
  extra_variant_ids     uuid[] not null default '{}',
  quantity              integer not null check (quantity >= 1),
  seen_unit_price_paise bigint not null check (seen_unit_price_paise >= 0),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint cart_lines_cart_line_key unique (cart_id, line_key),
  constraint cart_lines_shape check (coalesce(
       (kind = 'product' and variant_id is not null and kit_tier_id is null and cardinality(extra_variant_ids) = 0
        and quantity <= 99)
    or (kind = 'kit' and variant_id is null and kit_tier_id is not null and cardinality(extra_variant_ids) <= 40
        and quantity <= 10),
    false))
);
create index cart_lines_variant_idx on public.cart_lines (variant_id) where variant_id is not null;
create index cart_lines_tier_idx on public.cart_lines (kit_tier_id) where kit_tier_id is not null;
create trigger cart_lines_set_updated_at before update on public.cart_lines
  for each row execute function public.set_updated_at();

-- ===== 4. helpers (private; no grant) =====
create function private.cart_qty_max(p_kind text) returns integer
language sql immutable set search_path = '' as $$
  select case p_kind when 'product' then 99 when 'kit' then 10 end
$$;

create function private.cart_require_enabled() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not coalesce((select s.cart_enabled from public.store_settings s limit 1), false) then
    raise exception 'CART_DISABLED' using errcode = 'P0001';
  end if;
end $$;

-- a guest secret is 43 base64url characters (32 random bytes); anything else matches no cart
create function private.cart_secret_hash(p_secret text) returns bytea
language sql immutable set search_path = '' as $$
  select case when p_secret ~ '^[A-Za-z0-9_-]{43}$' then sha256(convert_to(p_secret, 'UTF8')) end
$$;

-- 32 bytes from two v4 UUIDs (pg_strong_random; 244 random bits), base64url without padding
create function private.cart_new_secret() returns text
language sql volatile set search_path = '' as $$
  select translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')
$$;

-- the caller's cart, read only: signed in → the account cart (the secret is ignored); guest → by secret hash
create function private.cart_find(p_secret text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_hash bytea;
  v_id   uuid;
begin
  if v_uid is not null then
    select c.id into v_id from public.carts c where c.user_id = v_uid;
  else
    v_hash := private.cart_secret_hash(p_secret);
    if v_hash is not null then
      select c.id into v_id from public.carts c where c.guest_secret_hash = v_hash and c.user_id is null;
    end if;
  end if;
  return v_id;
end $$;

-- Merge the guest cart named by p_secret into the caller's account cart: same line → quantities add (capped; the
-- guest's last-seen price is kept), other lines move, the account keeps its pincode (else takes the guest's), the
-- guest cart is deleted. Locks the account cart, then the guest cart. No-op when there is nothing to merge.
create function private.cart_merge(p_secret text)
returns table (merged boolean, moved integer, combined integer, capped integer)
language plpgsql volatile set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid      uuid := (select auth.uid());
  v_hash     bytea := private.cart_secret_hash(p_secret);
  v_user     uuid;
  v_guest    uuid;
  v_pin      text;
  v_moved    integer := 0;
  v_combined integer := 0;
  v_capped   integer := 0;
begin
  if v_uid is null or v_hash is null
     or not exists (select 1 from public.carts c where c.guest_secret_hash = v_hash and c.user_id is null) then
    return query select false, 0, 0, 0;
    return;
  end if;
  insert into public.carts (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.carts c set updated_at = now() where c.user_id = v_uid returning c.id into v_user;   -- lock 1
  select c.id, c.delivery_pincode into v_guest, v_pin
  from public.carts c where c.guest_secret_hash = v_hash and c.user_id is null for update;           -- lock 2
  if v_guest is null then   -- merged by a concurrent sign-in meanwhile
    return query select false, 0, 0, 0;
    return;
  end if;
  with pairs as (
    select u.id, least(u.quantity + g.quantity, private.cart_qty_max(u.kind)) as q,
           u.quantity + g.quantity > private.cart_qty_max(u.kind) as was_capped, g.seen_unit_price_paise as seen
    from public.cart_lines u join public.cart_lines g on g.line_key = u.line_key
    where u.cart_id = v_user and g.cart_id = v_guest
  ), upd as (
    update public.cart_lines l set quantity = p.q, seen_unit_price_paise = p.seen
    from pairs p where l.id = p.id
    returning p.was_capped
  )
  select count(*)::integer, (count(*) filter (where upd.was_capped))::integer into v_combined, v_capped from upd;
  update public.cart_lines l set cart_id = v_user
  where l.cart_id = v_guest
    and not exists (select 1 from public.cart_lines u where u.cart_id = v_user and u.line_key = l.line_key);
  get diagnostics v_moved = row_count;
  update public.carts c set delivery_pincode = coalesce(c.delivery_pincode, v_pin) where c.id = v_user;
  delete from public.carts c where c.id = v_guest;   -- its combined lines go with it (cascade)
  return query select true, v_moved, v_combined, v_capped;
end $$;

-- The caller's cart for a write, locked (FOR UPDATE through the touch). Refuses while the cart is switched off.
-- Signed in: merges a guest cart named by p_secret first. Guest: an unknown or missing secret gets a new cart only
-- when p_create (the first add), after deleting up to 20 guest carts idle for 30 days, or for 1 day once 10,000
-- guest carts exist (so a flood clears in a day, not a month); if it is still full the new cart is refused
-- (CART_BUSY). Returns a null cart when none exists and p_create is false.
create function private.cart_open(p_secret text, p_create boolean)
returns table (cart_id uuid, new_secret text)
language plpgsql volatile set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid    uuid := (select auth.uid());
  v_hash   bytea := private.cart_secret_hash(p_secret);
  v_id     uuid;
  v_secret text;
  v_full   boolean;
begin
  perform private.cart_require_enabled();
  if v_uid is not null then
    if v_hash is not null then
      perform private.cart_merge(p_secret);
    end if;
    if p_create then
      insert into public.carts (user_id) values (v_uid) on conflict (user_id) do nothing;
    end if;
    update public.carts c set updated_at = now() where c.user_id = v_uid returning c.id into v_id;
  else
    if v_hash is not null then
      update public.carts c set updated_at = now()
      where c.guest_secret_hash = v_hash and c.user_id is null returning c.id into v_id;
    end if;
    if v_id is null and p_create then
      v_full := (select count(*) from public.carts x where x.user_id is null) >= 10000;
      delete from public.carts c where c.id in (
        select x.id from public.carts x
        where x.user_id is null and x.updated_at < now() - case when v_full then interval '1 day' else interval '30 days' end
        order by x.updated_at limit 20 for update skip locked);
      if v_full and (select count(*) from public.carts x where x.user_id is null) >= 10000 then
        raise exception 'CART_BUSY' using errcode = 'P0001';
      end if;
      v_secret := private.cart_new_secret();
      insert into public.carts (guest_secret_hash) values (sha256(convert_to(v_secret, 'UTF8'))) returning id into v_id;
    end if;
  end if;
  return query select v_id, v_secret;
end $$;

-- Per line and needed variant (one unit of the line): product line → its variant ×1; kit line → each included item
-- × recipe qty, plus each chosen extra × its recipe qty (in_recipe = false when the extra left the recipe).
-- Contains stock numbers: private, never returned by a public function.
create function private.cart_line_needs(p_cart_id uuid)
returns table (line_id uuid, variant_id uuid, role text, per_unit integer, ord integer, in_recipe boolean,
               sellable boolean, visible boolean, available integer, low boolean, price_paise bigint)
language sql stable set search_path = '' as $$
  with l as (select * from public.cart_lines l where l.cart_id = p_cart_id),
  n as (
    select l.id, l.variant_id as vid, 'product'::text as role, 1 as per_unit, 0 as ord, true as in_recipe
    from l where l.kind = 'product'
    union all
    select l.id, c.variant_id, 'included', c.quantity, c.sort_order, true
    from l join public.kit_tier_components c on c.tier_id = l.kit_tier_id and c.role = 'included'
    where l.kind = 'kit'
    union all
    select l.id, e.vid, 'extra', coalesce(c.quantity, 0), coalesce(c.sort_order, 0), c.id is not null
    from l cross join lateral unnest(l.extra_variant_ids) as e(vid)
    left join public.kit_tier_components c on c.tier_id = l.kit_tier_id and c.role = 'optional' and c.variant_id = e.vid
    where l.kind = 'kit'
  )
  select n.id, n.vid, n.role, n.per_unit, n.ord, n.in_recipe,
         coalesce(v.is_active and p.is_active, false),
         coalesce(v.is_active and public.product_visible(p.id), false),
         coalesce(greatest(il.on_hand - il.reserved, 0), 0),
         coalesce(il.on_hand - il.reserved <= v.low_stock_threshold, false),
         v.price_paise
  from n
  left join public.product_variants v on v.id = n.vid
  left join public.products p on p.id = v.product_id
  left join public.inventory_levels il on il.variant_id = n.vid
$$;

-- The cart price and availability core (05b checkout reuses it). Per line: current unit price (kit = tier price from
-- private.kit_tier_quotes + chosen extras at variant price × recipe qty), line total, status, counted.
--   unavailable  : product not on the shop; kit or tier inactive; an item's variant or product inactive; an extra
--                  left the recipe
--   out_of_stock : one unit of the line alone cannot be supplied, or the tier's price is blocked (under ₹1, above
--                  its MRP total, no included item: 04a D2 shows these as out of stock too)
--   short        : demand summed per variant over every counted line exceeds what is available
--   low_stock    : any needed variant within its own low-stock alert; else in_stock
-- counted = in_stock, low_stock or short: only these lines enter the total and the demand.
create function private.cart_lines_priced(p_cart_id uuid)
returns table (line_id uuid, kind text, quantity integer, unit_price_paise bigint, line_total_paise bigint,
               status text, counted boolean)
language sql stable set search_path = '' as $$
  with l as (select * from public.cart_lines l where l.cart_id = p_cart_id),
  tq as (select q.* from private.kit_tier_quotes(array(select distinct l.kit_tier_id from l where l.kit_tier_id is not null)) q),
  nd as (select * from private.cart_line_needs(p_cart_id)),
  lv as (
    select nd.line_id, nd.variant_id, sum(nd.per_unit)::integer as per_unit, bool_and(nd.in_recipe) as in_recipe,
           bool_and(nd.sellable) as sellable, bool_and(nd.visible) as visible, min(nd.available) as available,
           bool_or(nd.low) as low
    from nd group by nd.line_id, nd.variant_id
  ), la as (
    select lv.line_id, bool_and(lv.visible) as all_visible, bool_and(lv.sellable and lv.in_recipe) as all_sellable,
           bool_and(lv.available >= lv.per_unit) as one_fits, bool_or(lv.low) as any_low
    from lv group by lv.line_id
  ), lp as (
    select nd.line_id, sum(nd.price_paise * nd.per_unit) filter (where nd.role in ('product', 'extra')) as own
    from nd group by nd.line_id
  ), st as (
    select l.id, l.kind, l.quantity, l.created_at,
           case when l.kind = 'product' then coalesce(la.all_visible, false)
                else coalesce(k.is_active and t.is_active and la.all_sellable, false) end as sold,
           coalesce(la.one_fits, false)
             and (l.kind = 'product' or coalesce(tq.included_count > 0 and tq.price_paise between 100 and tq.mrp_total_paise,
                                                 false)) as fits,
           coalesce(la.any_low, false) as low,
           case when l.kind = 'product' then lp.own else tq.price_paise + coalesce(lp.own, 0) end as unit_price
    from l
    left join la on la.line_id = l.id
    left join lp on lp.line_id = l.id
    left join public.kit_tiers t on t.id = l.kit_tier_id
    left join public.kits k on k.id = t.kit_id
    left join tq on tq.tier_id = l.kit_tier_id
  ), dem as (
    select lv.variant_id, sum(lv.per_unit * st.quantity) as need, min(lv.available) as available
    from lv join st on st.id = lv.line_id
    where st.sold and st.fits
    group by lv.variant_id
  ), short as (
    select distinct lv.line_id from lv join dem on dem.variant_id = lv.variant_id where dem.need > dem.available
  )
  select st.id, st.kind, st.quantity,
         case when st.sold then st.unit_price end,
         case when st.sold and st.fits then st.unit_price * st.quantity end,
         case when not st.sold then 'unavailable'
              when not st.fits then 'out_of_stock'
              when exists (select 1 from short s where s.line_id = st.id) then 'short'
              when st.low then 'low_stock' else 'in_stock' end,
         st.sold and st.fits
  from st
  order by st.created_at, st.id
$$;

-- Variant demand of the counted lines (05b reserves exactly this; kits expanded, extras included, merged per variant).
create function private.cart_demand(p_cart_id uuid)
returns table (variant_id uuid, quantity integer)
language sql stable set search_path = '' as $$
  select nd.variant_id, sum(nd.per_unit * pr.quantity)::integer
  from private.cart_line_needs(p_cart_id) nd
  join private.cart_lines_priced(p_cart_id) pr on pr.line_id = nd.line_id and pr.counted
  group by nd.variant_id
  order by nd.variant_id
$$;

create function private.cart_counts(p_cart_id uuid, out line_count integer, out item_count integer)
language sql stable set search_path = '' as $$
  select count(*)::integer, coalesce(sum(l.quantity), 0)::integer from public.cart_lines l where l.cart_id = p_cart_id
$$;

-- Shared add: lock/create the cart, replay check, 30-line cap, upsert (quantities add, capped), then refuse the
-- whole call (rolling back a just-created cart) if the line cannot be sold or one unit cannot be supplied.
create function private.cart_add_line(p_secret text, p_kind text, p_line_key text, p_variant_id uuid, p_tier_id uuid,
                                      p_extras uuid[], p_quantity integer, p_idempotency_key text)
returns table (new_secret text, line_id uuid, quantity integer, capped boolean, replayed boolean, status text,
               line_count integer, item_count integer)
language plpgsql volatile set search_path = '' as $$
#variable_conflict use_column
declare
  v_cart   uuid;
  v_secret text;
  v_old    integer;
  v_line   uuid;
  v_qty    integer;
  v_max    integer := private.cart_qty_max(p_kind);
  v_status text;
  v_price  bigint;
begin
  if p_quantity is null or p_quantity not between 1 and v_max then
    raise exception 'CART_QUANTITY_INVALID' using errcode = 'P0001';
  end if;
  if p_idempotency_key is not null and char_length(p_idempotency_key) not between 1 and 255 then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;
  select o.cart_id, o.new_secret into v_cart, v_secret from private.cart_open(p_secret, true) o;
  if p_idempotency_key is not null
     and exists (select 1 from public.carts c where c.id = v_cart and c.last_add_key = p_idempotency_key) then
    return query select null::text, l.id, l.quantity, false, true, pr.status, n.line_count, n.item_count
      from private.cart_counts(v_cart) n left join public.cart_lines l on l.cart_id = v_cart and l.line_key = p_line_key
      left join private.cart_lines_priced(v_cart) pr on pr.line_id = l.id;
    return;
  end if;
  select l.quantity into v_old from public.cart_lines l where l.cart_id = v_cart and l.line_key = p_line_key;
  if v_old is null and (select count(*) from public.cart_lines l where l.cart_id = v_cart) >= 30 then
    raise exception 'CART_FULL' using errcode = 'P0001';
  end if;
  insert into public.cart_lines as cl (cart_id, kind, line_key, variant_id, kit_tier_id, extra_variant_ids, quantity,
                                       seen_unit_price_paise)
  values (v_cart, p_kind, p_line_key, p_variant_id, p_tier_id, coalesce(p_extras, '{}'), p_quantity, 0)
  on conflict (cart_id, line_key) do update set quantity = least(cl.quantity + excluded.quantity, v_max)
  returning cl.id, cl.quantity into v_line, v_qty;
  select pr.status, pr.unit_price_paise into v_status, v_price
  from private.cart_lines_priced(v_cart) pr where pr.line_id = v_line;
  if v_status = 'unavailable' and p_kind = 'kit' then
    raise exception 'KIT_UNAVAILABLE' using errcode = 'P0001';
  elsif v_status = 'unavailable' then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  elsif v_status = 'out_of_stock' then
    raise exception 'CART_OUT_OF_STOCK' using errcode = 'P0001';
  end if;
  update public.cart_lines l set seen_unit_price_paise = v_price where l.id = v_line;
  update public.carts c set last_add_key = p_idempotency_key where c.id = v_cart and p_idempotency_key is not null;
  return query select v_secret, v_line, v_qty, coalesce(v_old, 0) + p_quantity > v_max, false, v_status, n.line_count,
                      n.item_count
    from private.cart_counts(v_cart) n;
end $$;

-- ===== 5. public cart functions (anon and authenticated; the secret is the guest's only credential) =====
create function public.cart_header(p_secret text default null)
returns table (enabled boolean, line_count integer, item_count integer, free_delivery_min_paise bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not coalesce((select s.cart_enabled from public.store_settings s limit 1), false) then
    return query select false, 0, 0, null::bigint;
    return;
  end if;
  -- the free-delivery amount only when the shop delivers somewhere (announcement bar)
  return query select true, n.line_count, n.item_count,
      (select s.free_delivery_min_paise from public.store_settings s
       where exists (select 1 from public.delivery_areas a where a.is_active) limit 1)
    from private.cart_counts(private.cart_find(p_secret)) n;
end $$;

create function public.cart_view(p_secret text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_set  public.store_settings;
  v_cart public.carts;
  v_out  jsonb;
begin
  select * into v_set from public.store_settings s limit 1;
  if not coalesce(v_set.cart_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;
  select * into v_cart from public.carts c where c.id = private.cart_find(p_secret);
  with pr as (select * from private.cart_lines_priced(v_cart.id)),
  nd as (select * from private.cart_line_needs(v_cart.id)),
  items as (
    select nd.line_id, jsonb_agg(jsonb_build_object(
             'product_name', p.name, 'product_name_ta', p.name_ta, 'variant_label', v.label,
             'variant_label_ta', v.label_ta, 'quantity', nd.per_unit, 'role', nd.role,
             'stock_status', case when not (nd.sellable and nd.in_recipe) then 'unavailable'
                                  when nd.available < nd.per_unit then 'out_of_stock'
                                  when nd.low then 'low_stock' else 'in_stock' end)
             order by (nd.role = 'extra'), nd.ord, lower(p.name)) as items
    from nd join public.product_variants v on v.id = nd.variant_id join public.products p on p.id = v.product_id
    where nd.role in ('included', 'extra')
    group by nd.line_id
  ), use as (   -- counted demand per line and variant, with the cart-wide total (never returned)
    select nd.line_id, nd.variant_id, sum(nd.per_unit * pr.quantity) as need, min(nd.available) as available,
           sum(sum(nd.per_unit * pr.quantity)) over (partition by nd.variant_id) as total
    from nd join pr on pr.line_id = nd.line_id and pr.counted
    group by nd.line_id, nd.variant_id
  ), rivals as (   -- lines that share a scarce item: the item's name and the other lines' ids
    select u.line_id, jsonb_agg(jsonb_build_object('product_name', p.name, 'product_name_ta', p.name_ta,
             'variant_label', v.label, 'variant_label_ta', v.label_ta, 'line_ids', o.ids) order by lower(p.name), v.id) as j
    from use u
    join lateral (select jsonb_agg(x.line_id order by x.line_id) as ids from use x
                  where x.variant_id = u.variant_id and x.line_id <> u.line_id) o on o.ids is not null
    join public.product_variants v on v.id = u.variant_id join public.products p on p.id = v.product_id
    where u.total > u.available
    group by u.line_id
  ), lines as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', l.id, 'kind', l.kind, 'quantity', l.quantity, 'max_quantity', private.cart_qty_max(l.kind),
             'status', pr.status, 'unit_price_paise', pr.unit_price_paise,
             'seen_unit_price_paise', l.seen_unit_price_paise,
             'price_changed', coalesce(pr.unit_price_paise <> l.seen_unit_price_paise, false),
             'line_total_paise', pr.line_total_paise,
             'short_with', coalesce((select rv.j from rivals rv where rv.line_id = l.id), '[]'::jsonb),
             'product', case when l.kind = 'product' then (
                 select jsonb_build_object(
                          'name', p.name, 'name_ta', p.name_ta, 'variant_label', v.label, 'variant_label_ta', v.label_ta,
                          'variant_id', case when x.vis then v.id end, 'slug', case when x.vis then p.slug end, 'sku', case when x.vis then v.sku end,
                          'mrp_paise', case when x.vis then v.mrp_paise end,
                          'image_path', case when x.vis then (select i.storage_path::text from public.product_images i
                                                              where i.product_id = p.id and i.is_active
                                                              order by i.sort_order, i.id limit 1) end)
                 from public.product_variants v join public.products p on p.id = v.product_id
                 cross join lateral (select v.is_active and public.product_visible(p.id) as vis) x
                 where v.id = l.variant_id) end,
             'kit', case when l.kind = 'kit' then (
                 select jsonb_build_object(
                          'name', k.name, 'name_ta', k.name_ta, 'slug', case when k.is_active then k.slug end,
                          'tier_name', t.name, 'tier_name_ta', t.name_ta,
                          'tier_slug', case when k.is_active and t.is_active then t.slug end,
                          'image_path', case when k.is_active then k.image_path::text end,
                          'extra_skus', case when k.is_active and t.is_active then coalesce((
                             select jsonb_agg(ev.sku order by ev.sku) from public.product_variants ev
                             where ev.id = any (l.extra_variant_ids) and ev.is_active
                               and public.product_visible(ev.product_id)), '[]'::jsonb) end,
                          'items', coalesce((select it.items from items it where it.line_id = l.id), '[]'::jsonb))
                 from public.kit_tiers t join public.kits k on k.id = t.kit_id where t.id = l.kit_tier_id) end)
             order by l.created_at, l.id), '[]'::jsonb) as j
    from pr join public.cart_lines l on l.id = pr.line_id
  ), tot as (
    select coalesce(sum(pr.line_total_paise), 0)::bigint as items_total, count(*) filter (where pr.counted) as counted,
           count(*)::integer as line_count, coalesce(sum(pr.quantity), 0)::integer as item_count,
           coalesce(sum(pr.quantity) filter (where pr.counted), 0)::integer as counted_item_count,
           (count(*) filter (where pr.unit_price_paise is not null and pr.unit_price_paise <> l.seen_unit_price_paise))::integer
             as price_changed_count,
           (count(*) filter (where not pr.counted))::integer as not_counted_count,
           (count(*) filter (where pr.status = 'short'))::integer as short_count
    from pr join public.cart_lines l on l.id = pr.line_id
  ), fee as (
    select tot.*, case when tot.counted = 0 then 0
                       when v_set.free_delivery_min_paise is not null and tot.items_total >= v_set.free_delivery_min_paise then 0
                       else v_set.delivery_fee_paise end as fee
    from tot
  )
  select jsonb_build_object(
           'enabled', true, 'lines', lines.j, 'line_count', fee.line_count, 'item_count', fee.item_count,
           'counted_item_count', fee.counted_item_count,
           'line_cap', 30, 'price_changed_count', fee.price_changed_count, 'not_counted_count', fee.not_counted_count,
           'short_count', fee.short_count,
           'items_total_paise', fee.items_total, 'delivery_fee_paise', fee.fee,
           'delivery_fee_setting_paise', v_set.delivery_fee_paise,
           'free_delivery_min_paise', v_set.free_delivery_min_paise,
           'amount_to_free_delivery_paise', case when v_set.free_delivery_min_paise is not null and fee.counted > 0
                                                  and fee.items_total < v_set.free_delivery_min_paise
                                                 then v_set.free_delivery_min_paise - fee.items_total end,
           'total_paise', fee.items_total + fee.fee,
           'pincode', v_cart.delivery_pincode,
           'pincode_status', case when v_cart.delivery_pincode is null then null
                                  when exists (select 1 from public.delivery_areas a
                                               where a.pincode = v_cart.delivery_pincode and a.is_active) then 'delivers'
                                  when not exists (select 1 from public.delivery_areas a where a.is_active) then 'no_areas'
                                  else 'not_delivered' end,
           'area_name', (select a.area_name from public.delivery_areas a
                         where a.pincode = v_cart.delivery_pincode and a.is_active),
           'area_name_ta', (select a.area_name_ta from public.delivery_areas a
                            where a.pincode = v_cart.delivery_pincode and a.is_active),
           'has_delivery_areas', exists (select 1 from public.delivery_areas a where a.is_active))
    into v_out
  from lines cross join fee;
  return v_out;
end $$;

create function public.cart_add_product(p_secret text, p_variant_id uuid, p_quantity integer,
                                        p_idempotency_key text default null)
returns table (new_secret text, line_id uuid, quantity integer, capped boolean, replayed boolean, status text,
               line_count integer, item_count integer)
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.cart_require_enabled();
  if not exists (select 1 from public.product_variants v
                 where v.id = p_variant_id and v.is_active and public.product_visible(v.product_id)) then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  end if;
  return query select * from private.cart_add_line(p_secret, 'product', 'v:' || p_variant_id::text, p_variant_id,
                                                   null, '{}'::uuid[], p_quantity, p_idempotency_key);
end $$;

-- extras are named by SKU (the kit page shows the SKU of every extra a customer can choose)
create function public.cart_add_kit(p_secret text, p_kit_slug text, p_tier_slug text, p_extra_skus text[],
                                    p_quantity integer, p_idempotency_key text default null)
returns table (new_secret text, line_id uuid, quantity integer, capped boolean, replayed boolean, status text,
               line_count integer, item_count integer)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tier   uuid;
  v_skus   text[] := coalesce(p_extra_skus, '{}');
  v_extras uuid[];
begin
  perform private.cart_require_enabled();
  select t.id into v_tier
  from public.kits k join public.kit_tiers t on t.kit_id = k.id
  where k.slug = p_kit_slug and t.slug = p_tier_slug and k.is_active and t.is_active;
  if v_tier is null then
    raise exception 'KIT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  if cardinality(v_skus) > 40 or array_position(v_skus, null) is not null
     or cardinality(v_skus) <> (select count(distinct s) from unnest(v_skus) s) then
    raise exception 'CART_EXTRA_INVALID' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(c.variant_id order by c.variant_id), '{}') into v_extras
  from public.kit_tier_components c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  where c.tier_id = v_tier and c.role = 'optional' and v.sku = any (v_skus)
    and v.is_active and public.product_visible(p.id);
  if cardinality(v_extras) <> cardinality(v_skus) then
    raise exception 'CART_EXTRA_INVALID' using errcode = 'P0001';
  end if;
  return query select * from private.cart_add_line(
    p_secret, 'kit', 't:' || v_tier::text || ':' || md5(array_to_string(v_extras, ',')), null, v_tier, v_extras,
    p_quantity, p_idempotency_key);
end $$;

create function public.cart_set_quantity(p_secret text, p_line_id uuid, p_quantity integer)
returns table (quantity integer, line_count integer, item_count integer)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_cart uuid;
  v_kind text;
begin
  select o.cart_id into v_cart from private.cart_open(p_secret, false) o;
  select l.kind into v_kind from public.cart_lines l where l.id = p_line_id and l.cart_id = v_cart;
  if v_kind is null then
    raise exception 'CART_LINE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity not between 1 and private.cart_qty_max(v_kind) then
    raise exception 'CART_QUANTITY_INVALID' using errcode = 'P0001';
  end if;
  update public.cart_lines l set quantity = p_quantity where l.id = p_line_id;
  update public.cart_lines l set seen_unit_price_paise = pr.unit_price_paise
  from private.cart_lines_priced(v_cart) pr
  where l.id = p_line_id and pr.line_id = l.id and pr.unit_price_paise is not null;
  return query select p_quantity, n.line_count, n.item_count from private.cart_counts(v_cart) n;
end $$;

-- removing the last line of a guest cart deletes the cart (cart_deleted: the caller drops the cookie)
create function public.cart_remove_line(p_secret text, p_line_id uuid)
returns table (removed boolean, cart_deleted boolean, line_count integer, item_count integer)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_cart    uuid;
  v_removed boolean;
begin
  select o.cart_id into v_cart from private.cart_open(p_secret, false) o;
  if v_cart is null then
    return query select false, false, 0, 0;
    return;
  end if;
  delete from public.cart_lines l where l.id = p_line_id and l.cart_id = v_cart;
  v_removed := found;
  if not exists (select 1 from public.cart_lines l where l.cart_id = v_cart)
     and exists (select 1 from public.carts c where c.id = v_cart and c.user_id is null) then
    delete from public.carts c where c.id = v_cart;
    return query select v_removed, true, 0, 0;
    return;
  end if;
  return query select v_removed, false, n.line_count, n.item_count from private.cart_counts(v_cart) n;
end $$;

-- "OK" on the price-change notice: every line's last-seen price becomes its current price
create function public.cart_accept_prices(p_secret text)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cart uuid;
  v_n    integer := 0;
begin
  select o.cart_id into v_cart from private.cart_open(p_secret, false) o;
  if v_cart is not null then
    update public.cart_lines l set seen_unit_price_paise = pr.unit_price_paise
    from private.cart_lines_priced(v_cart) pr
    where pr.line_id = l.id and pr.unit_price_paise is not null and pr.unit_price_paise <> l.seen_unit_price_paise;
    get diagnostics v_n = row_count;
  end if;
  return v_n;
end $$;

-- remembers the pincode on the cart (null clears it) and answers whether the store delivers there
create function public.cart_set_pincode(p_secret text, p_pincode text)
returns table (pincode text, pincode_status text, area_name text, area_name_ta text)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_cart uuid;
  v_pin  text := nullif(btrim(coalesce(p_pincode, '')), '');
begin
  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    raise exception 'INVALID_PINCODE' using errcode = 'P0001';
  end if;
  select o.cart_id into v_cart from private.cart_open(p_secret, false) o;
  if v_cart is null then
    raise exception 'CART_NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.carts c set delivery_pincode = v_pin where c.id = v_cart;
  return query
    select v_pin,
           case when v_pin is null then null
                when a.id is not null then 'delivers'
                when not exists (select 1 from public.delivery_areas x where x.is_active) then 'no_areas'
                else 'not_delivered' end,
           a.area_name, a.area_name_ta
    from (select 1) one
    left join public.delivery_areas a on a.pincode = v_pin and a.is_active;
end $$;

-- sign-in: the guest cart named by p_secret joins the caller's account cart. Never fails sign-in: a switched-off
-- cart or a missing guest cart returns merged = false.
create function public.cart_merge_guest(p_secret text)
returns table (merged boolean, moved integer, combined integer, capped integer)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not coalesce((select s.cart_enabled from public.store_settings s limit 1), false) then
    return query select false, 0, 0, 0;
    return;
  end if;
  return query select * from private.cart_merge(p_secret);
end $$;

-- ===== 6. privileges (explicit) =====
revoke all on table public.delivery_areas, public.carts, public.cart_lines
  from public, anon, authenticated, service_role;
grant select, insert, update on public.delivery_areas to authenticated, service_role;
grant select on public.carts, public.cart_lines to service_role;

revoke all on function
  public.cart_header(text),
  public.cart_view(text),
  public.cart_add_product(text, uuid, integer, text),
  public.cart_add_kit(text, text, text, text[], integer, text),
  public.cart_set_quantity(text, uuid, integer),
  public.cart_remove_line(text, uuid),
  public.cart_accept_prices(text),
  public.cart_set_pincode(text, text),
  public.cart_merge_guest(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.cart_header(text),
  public.cart_view(text),
  public.cart_add_product(text, uuid, integer, text),
  public.cart_add_kit(text, text, text, text[], integer, text),
  public.cart_set_quantity(text, uuid, integer),
  public.cart_remove_line(text, uuid),
  public.cart_accept_prices(text),
  public.cart_set_pincode(text, text)
  to anon, authenticated;
grant execute on function public.cart_merge_guest(text) to authenticated;
revoke all on function private.audit_delivery_area(), private.cart_require_enabled(), private.cart_qty_max(text), private.cart_secret_hash(text),
  private.cart_new_secret(), private.cart_find(text), private.cart_merge(text), private.cart_open(text, boolean),
  private.cart_line_needs(uuid), private.cart_lines_priced(uuid), private.cart_demand(uuid), private.cart_counts(uuid),
  private.cart_add_line(text, text, text, uuid, uuid, uuid[], integer, text)
  from public, anon, authenticated, service_role;

-- ===== 7. RLS =====
alter table public.delivery_areas enable row level security;
alter table public.carts          enable row level security;
alter table public.cart_lines     enable row level security;

create policy delivery_areas_select_admin on public.delivery_areas for select to authenticated
  using ((select public.has_role('store_admin')));
create policy delivery_areas_insert_admin on public.delivery_areas for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy delivery_areas_update_admin on public.delivery_areas for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
-- carts, cart_lines: no policy (no API role but service_role holds a privilege; service_role bypasses RLS)
```

### 4.3 Grant matrix added to `19_api_grants` (exact)
Tables: `delivery_areas` → authenticated, service_role: SELECT, INSERT, UPDATE · `carts`, `cart_lines` → service_role: SELECT. `store_settings` unchanged (table-level grants cover the new columns). Column-level: none.
Functions → `{anon, authenticated}`: `cart_header(text)`, `cart_view(text)`, `cart_add_product(text, uuid, integer, text)`, `cart_add_kit(text, text, text, text[], integer, text)`, `cart_set_quantity(text, uuid, integer)`, `cart_remove_line(text, uuid)`, `cart_accept_prices(text)`, `cart_set_pincode(text, text)` · → `{authenticated}`: `cart_merge_guest(text)`. Private: none.

### 4.4 Rollback — `supabase/rollbacks/20261226000100_cart.down.sql` (by hand only; dev only with Raja's OK; run before any 04a rollback, because `cart_lines` references `kit_tiers`)
```sql
-- 05a rollback (manual only; dev only with Raja's OK). Drops every 05a object and the three store_settings columns.
-- Refuses while any cart or delivery area exists (customer carts and admin data would be lost); audit_log entries stay.
begin;
do $$ begin
  if exists (select 1 from public.carts) or exists (select 1 from public.delivery_areas) then
    raise exception 'ROLLBACK_BLOCKED: carts or delivery areas exist; export them first, then delete them by hand';
  end if;
end $$;
drop function if exists public.cart_merge_guest(text), public.cart_set_pincode(text, text),
  public.cart_accept_prices(text), public.cart_remove_line(text, uuid), public.cart_set_quantity(text, uuid, integer),
  public.cart_add_kit(text, text, text, text[], integer, text), public.cart_add_product(text, uuid, integer, text),
  public.cart_view(text), public.cart_header(text);
drop function if exists private.cart_add_line(text, text, text, uuid, uuid, uuid[], integer, text),
  private.cart_counts(uuid), private.cart_demand(uuid), private.cart_lines_priced(uuid), private.cart_line_needs(uuid),
  private.cart_open(text, boolean), private.cart_merge(text), private.cart_find(text), private.cart_new_secret(),
  private.cart_secret_hash(text), private.cart_qty_max(text), private.cart_require_enabled();
drop table if exists public.cart_lines;
drop table if exists public.carts;
drop table if exists public.delivery_areas;
drop function if exists private.audit_delivery_area();
drop trigger if exists store_settings_audit_cart on public.store_settings;
alter table public.store_settings
  drop constraint if exists store_settings_cart_needs_fee,
  drop constraint if exists store_settings_free_delivery_min_check,
  drop constraint if exists store_settings_delivery_fee_check,
  drop column if exists free_delivery_min_paise,
  drop column if exists delivery_fee_paise,
  drop column if exists cart_enabled;
commit;
```

### 4.5 Types and environments
- `src/types/database.ts` regenerated (3 tables, 3 `store_settings` columns, 9 functions; `private` not typed). A static `database-types-05a.test.ts` pins them (tester).
- No new env var, dependency or service. Dev rollout, each step with Raja's OK: (1) `20261226000100` through `apply-dev-migrations.yml` with `sdlc/features/05a-cart/dev-checks/pre.sql` / `post.sql` (row counts of existing tables unchanged, ledger drift 0, the three new tables empty, `cart_enabled = false`, grants as §4.3); (2) one green dev regression with the switch off; (3) Raja sets the fee and turns the switch on for the manual check, then decides whether it stays on (D5). Until (1) the nightly drift check reports the migration and the hosted browser tests stop in their setup, because they guard the three new tables (04a S9 precedent), so apply it promptly after the merge.
- CI: `src/app/(store)/cart/**`, `src/app/admin/delivery/**` and `src/server/services/cart*.ts` join the perf path filter (no test pins the list [Likely]).

### 4.6 Validation done for this draft (sandbox, not CI)
Throwaway **PostgreSQL 16.16** cluster under `/tmp` (no Docker; stub: roles anon/authenticated/service_role, `auth.users`, `auth.uid()`/`auth.jwt()` from `request.jwt.claims`; no Storage schema, so the 02 bucket migration skipped itself as designed). Stopped and its data directory deleted afterwards.
- Applied all 12 existing migrations + `supabase/seed.sql`, then §4.2 in one transaction: clean [Certain].
- 87 plain-SQL assertions passed (no pgTAP) [Certain]: switch off refuses writes, header/view disabled, cannot switch on without a fee, settings audited once with both columns; anon `42501` on the three tables, on `cart_merge_guest` and on private helpers; first add returns a 43-character secret; header with no, another or a malformed secret is empty; replay; quantities add; cap at 99 reported; inactive variant, inactive product, hidden category, unknown variant and out-of-stock refused, leaving no cart behind; quantity 100 refused; kit with an out-of-stock extra, an included item as extra and an inactive kit refused; same tier + same extras = one line, other extras = another line; kit unit price = `kit_tier_quotes` price + extra (₹716 + ₹60); `cart_view` JSON holds none of 16 forbidden keys (recursive); the AC-9 shared-shortage example (3 lines `short`, then none); totals and free delivery; `cart_demand` merges per variant (Kumkum 9, wicks 6); price change shown with the old price, calculated kits follow, accept clears 3; an inactive item makes kits `unavailable` with price hidden while the product line stays; fee below the free amount and the shortfall; pincode `no_areas` / `delivers` / `not_delivered`, remembered, bad format, no cart; customer cannot read or add areas; SA adds (duplicate ignored) and switches off, audited; merge (2 moved, 1 combined and capped, pincode taken), second merge no-op, guest cart gone, old secret opens nothing; customer B cannot read, change or remove A's lines; removing a guest's last line deletes the cart; 25 idle carts → a new guest cart deletes 20; at 10,000 guest carts new ones get `CART_BUSY` while existing guest and signed-in carts work; switch off keeps carts and refuses writes; merge while off is a quiet no-op; no stock movement written, ledger drift 0; no private function executable by an API role; every public `cart_*` function is definer with `search_path = ''`. Extra checks: reserving all of an item → its lines `out_of_stock` and excluded; a fixed tier priced above its MRP total → its lines `out_of_stock` and new adds `CART_OUT_OF_STOCK`.
- Concurrency (separate `psql` processes) [Certain for these runs]: 20 parallel guest adds → 1 line, quantity 21; 20 parallel first adds by one customer → 1 cart, quantity 20; one mixed race (10 merges + 10 account adds + 10 guest adds) → 0 errors, 0 deadlocks, quantities conserved; the AC-22 (c)/(d) mix (two customers merging the same guest cart, a second guest cart, account adds, guest adds, foreign quantity changes) repeated **20 times** → 0 errors, 0 deadlocks, totals conserved every run, no deadlock in the server log; with a tier and kit held `FOR NO KEY UPDATE`, recipe variants `FOR SHARE`, a price update and inventory rows `FOR UPDATE` in an open transaction, `cart_add_kit` took 0.06 s and `cart_view` 0.04 s (no waiting).
- Rollback: refused while a delivery area exists (`ROLLBACK_BLOCKED`); on an empty database the `pg_dump --schema-only` equals the pre-migration dump, and §4.2 re-applies cleanly [Certain].
- **Amendment A1 (orchestrator, 2026-12-24, merging the parts):** §4.2 gained `short_with`, the add result's `status`, the header's free-delivery amount and the 1-day clean-up at the cap. The amended file was re-run with all migrations and the seed on a fresh PG 16: a product and kit sharing a scarce item both `short` and naming each other, both cleared after lowering one; replay; refusal at 10,000 fresh guest carts and acceptance once some are a day old; ledger drift 0; rollback again identical [Certain]. A second amendment (A2, after Part C's review) added `variant_id`, `extra_skus` and `counted_item_count` to `cart_view`; on a fresh PG 16 the migration applied, both identifiers came back for sellable lines, the variant id turned null and the counted number dropped after the product was switched off. The 87 assertions and the concurrency runs above were on the version before A1 and were not repeated.
- Timing: `cart_view` 24 ms on a 30-line cart (27 products, 3 kits), `cart_header` 0.7 ms, 31st line → `CART_FULL` [Likely: indicative only].
- **Not run:** pgTAP, `npm run test:db` / unit / e2e / build, PG 17, the Supabase CLI stack and real PostgREST (so `PGRST202` fail-soft, POST-only secrets and cookie handling are untested), Storage, the perf seed, `bulk_price_apply` alongside cart writes, any TypeScript.

## 5. API and interfaces
Storefront and admin writes are server actions; reads are server components. No `/api/v1` cart route in 05a (a future app reuses the services; adding routes then needs the secret as a header, decided with that app).

### 5.1 Validation (`src/lib/validation/cart.ts`, new; zod v4)
```ts
export const CART_LINE_CAP = 30; export const PRODUCT_QTY_MAX = 99; export const KIT_QTY_MAX_IN_CART = 10;
export const CartSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);           // cookie value; failure → treated as none
const Qty = (max: number) => z.coerce.number().int().min(1).max(max);
export const AddProductInput = z.object({ variantId: z.uuid(), quantity: Qty(PRODUCT_QTY_MAX), idempotencyKey: IdempotencyKey }).strict();
export const AddKitInput = z.object({ kitSlug: Slug, tierSlug: Slug.max(40), quantity: Qty(KIT_QTY_MAX_IN_CART),
  extraSkus: z.array(Sku).max(40).refine(a => new Set(a).size === a.length), idempotencyKey: IdempotencyKey }).strict();
export const SetQuantityInput = z.object({ lineId: z.uuid(), quantity: Qty(PRODUCT_QTY_MAX) }).strict();  // SQL caps kits at 10
export const RemoveLineInput = z.object({ lineId: z.uuid() }).strict();
export const Pincode = z.string().trim().regex(/^[1-9][0-9]{5}$/);
export const PincodeInput = z.object({ pincode: z.union([Pincode, z.literal('')]) }).strict();
// admin (src/lib/validation/admin-delivery.ts)
export const CartSwitchInput = z.object({ cartEnabled: z.boolean(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export const DeliveryChargesInput = z.object({ deliveryFee: WholeRupees(0, 10_000),
  freeDeliveryMin: WholeRupees(1, 1_000_000).nullable(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export const PASTE_MAX = 200;
export function parsePincodePaste(text: string): { rows: { pincode: string; areaName: string | null }[];  // pure; one "pincode[, area]" per line
  repeated: number; invalid: { line: number; text: string; reason: 'pincode' | 'area_name' }[]; tooMany: boolean };
export const AddAreasInput = z.object({ rows: z.array(z.object({ pincode: Pincode, areaName: AreaName.nullable(),
  areaNameTa: AreaName.nullable() }).strict()).min(1).max(PASTE_MAX) }).strict();
export const UpdateAreaInput = z.object({ id: z.uuid(), pincode: Pincode, areaName: AreaName.nullable(),
  areaNameTa: AreaName.nullable(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();   // AreaName = trimmed 1–60
export const AreaActiveInput = z.object({ id: z.uuid(), active: z.boolean(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
```
`Slug`, `IdempotencyKey`, `ExpectedUpdatedAt` reuse 02/03a; `WholeRupees` is the 04a helper (export it; check that `Rupees` accepts "0" for a free delivery fee); `Sku` reuses the 03a SKU pattern.

### 5.2 DTOs and services (`import 'server-only'`; take the Db so tests pass fakes; DTOs built field by field)
```ts
export type CartStatus = 'in_stock' | 'low_stock' | 'short' | 'out_of_stock' | 'unavailable';
export type CartItemDto = { productName: string; productNameTa: string | null; variantLabel: string;
  variantLabelTa: string | null; quantity: number; role: 'included' | 'extra'; status: Exclude<CartStatus, 'short'> };
export type CartLineDto = { id: string; kind: 'product' | 'kit'; quantity: number; maxQuantity: number; status: CartStatus;
  unitPricePaise: number | null; seenUnitPricePaise: number; priceChanged: boolean; lineTotalPaise: number | null;
  shortWith: { productName: string; productNameTa: string | null; variantLabel: string; variantLabelTa: string | null; lineIds: string[] }[];
  product: { variantId: string | null; name: string; nameTa: string | null; variantLabel: string; variantLabelTa: string | null; slug: string | null;
             sku: string | null; mrpPaise: number | null; image: ImageDto | null } | null;
  kit: { name: string; nameTa: string | null; slug: string | null; tierName: string; tierNameTa: string | null;
         tierSlug: string | null; image: ImageDto | null; extraSkus: string[] | null; items: CartItemDto[] } | null };
export type CartDto = { enabled: true; lines: CartLineDto[]; lineCount: number; itemCount: number; countedItemCount: number; lineCap: number;
  priceChangedCount: number; notCountedCount: number; shortCount: number; itemsTotalPaise: number; deliveryFeePaise: number;
  deliveryFeeSettingPaise: number; freeDeliveryMinPaise: number | null; amountToFreeDeliveryPaise: number | null;
  totalPaise: number; pincode: string | null; pincodeStatus: 'delivers' | 'not_delivered' | 'no_areas' | null;
  areaName: string | null; areaNameTa: string | null; hasDeliveryAreas: boolean } | { enabled: false };

// src/server/services/cart.ts (rpc only; never .from() on cart tables)
getCartHeader(db, secret: string | null): Promise<{ enabled: boolean; lineCount: number; itemCount: number; freeDeliveryMinPaise: number | null }>  // fail-soft
getCartHeaderForRequest = cache(async () => getCartHeader(await createClient(), await readCartCookie()))
getCart(db, secret): Promise<CartDto>
addProduct(db, secret, AddProductInput) / addKit(db, secret, AddKitInput)
  → { newSecret: string | null; lineId: string; quantity: number; capped: boolean; replayed: boolean; status: CartStatus | null; lineCount: number; itemCount: number }
setQuantity(db, secret, SetQuantityInput) → { quantity, lineCount, itemCount }
removeLine(db, secret, RemoveLineInput) → { removed, cartDeleted, lineCount, itemCount }
acceptPrices(db, secret) → number
setPincode(db, secret, PincodeInput) → { pincode, status, areaName, areaNameTa }
mergeGuestCart(db, secret) → { merged, moved, combined, capped }

// src/server/cart/cookie.ts: CART_COOKIE name per secureCookies(); readCartCookie(), cartCookie(secret), clearCartCookie()

// src/server/services/admin-delivery.ts (user-scoped; SA)
getDeliverySettings(db) → { cartEnabled, deliveryFeePaise, freeDeliveryMinPaise, updatedAt }   // one select
setCartEnabled(db, CartSwitchInput); setDeliveryCharges(db, DeliveryChargesInput) → same       // updateWithToken
checkPincodeList(db, text) → { ready, alreadyListed, alreadyListedOff, repeated, invalid, tooMany }     // reads only
listDeliveryAreas(db, { q?, status?, page }) → { items, meta }; addDeliveryAreas(db, AddAreasInput) → { added, alreadyListed }
updateDeliveryArea(db, UpdateAreaInput); setDeliveryAreaActive(db, AreaActiveInput)
```

### 5.3 Routes
Storefront: `/cart` (dynamic; closed page when off). Admin: `/admin/delivery` (settings and areas; Part B may split into sub-pages). Product and kit pages gain the add controls (FR-5); the header gains the cart link (AC-21).

## 6. Existing code affected
| File | Change |
|---|---|
| `src/components/layout/site-header.tsx`, `header.tsx` | `getCartHeaderForRequest()` in the `Promise.all`; cart link when enabled (comment "Cart (05) is not rendered" goes) |
| `src/app/(store)/products/[slug]/page.tsx`, `src/app/(store)/kits/[slug]/page.tsx` | add-to-cart components when enabled (FR-5); `ProductDetails`, `KitPriceBlock` unchanged |
| `src/app/(auth)/sign-in/actions.ts`, `src/app/auth/confirm/route.ts` | merge when the cart cookie is present (FR-3) |
| `src/lib/auth/permissions.ts` | `delivery` section (FR-4) |
| `src/lib/i18n/messages/en.ts` | `cart.*`, `adminDelivery.*`, `admin.sections.delivery` |
| `src/server/http/errors.ts` | §3 codes; `CATALOGUE_CONSTRAINT` prefixes; admin constraint rows |
| `src/server/services/admin-write.ts` | `AdminTable` gains `'delivery_areas'` |
| `src/lib/validation/admin-kits.ts` | export `WholeRupees` (no behaviour change) |
| `src/types/database.ts`, `.github/workflows/ci.yml` | regenerated; perf path filter (§4.5) |
| Tester-owned: `tests/fixtures/growth-guard.ts`, e2e helpers | new guarded tables; role-matrix row |

## 7. Backward compatibility
- Database: additive; `store_settings` gains nullable/defaulted columns (existing row: switch off, fee null), so every 04a read and write of `store_settings` keeps working [Certain: 04a writes only `kit_discount_warn_bp`]. No 02–04a object changes.
- Storefront: with the switch off nothing visible changes, so the existing "no Add to cart / no cart" unit, e2e and smoke tests (A11Y-7, A11Y-17) stay green while off [Likely].
- **Existing approved tests that must change:** the checked list is Part C §6 (ten now, nine files when the switch goes on in dev; D6).
- **Checked and unchanged:** `01_schema` (new tables have `id`, `created_at`, `updated_at`, RLS, no FORCE); `07_anon_privileges` (identity tables only); `action-roles.test.ts` (no new key); sign-in and confirm unit tests (merge only runs with a cart cookie, which they never set) [Likely]; `messages-kits.test.ts` (cart copy outside `kits.*`); `errors-kits.test.ts` (`store_settings_*` 23514 still → `VALIDATION_FAILED`) [Certain for each by reading the file, except where marked].

## 8. Proposed architecture.md decision rows (for Raja's approval; 05a holds the architecture lock)
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-12-24 | Carts live in Postgres: one per account, guests by a random 32-byte secret in an httpOnly cookie (only its SHA-256 stored). Every cart read and write goes through SECURITY DEFINER functions executable by anon and authenticated; no API role but service_role (read) has a cart table privilege | Server-side truth; guest access = possession of the secret; no service key in the app | 05a |
| 2026-12-24 | Cart lock order: account cart → guest cart → lines. Cart functions never lock catalogue or stock rows; catalogue and stock functions never lock carts; checkout locks cart → kit → tier → variants → inventory | Deadlock-free with 02–04a | 05a/05b |
| 2026-12-24 | One cart price and status core (`private.cart_lines_priced`, built on `kit_tier_quotes`) and one demand function (`private.cart_demand`, kits expanded, merged per variant) used by the cart page and 05b checkout | One source of truth for cart money and stock | 05a/05b |
| 2026-12-24 | A store-wide `cart_enabled` switch (default off) gates every cart entry point and write; code can ship before the shop opens | R1 is browse-only | 05a |
| 2026-12-24 | Guest carts: deleted 30 days after their last change (1 day once 10,000 exist) by the next guest-cart creation, no scheduler; at most 10,000 guest carts; signed-in carts kept | Zero new services; bounded growth | 05a |
| 2026-12-24 | Delivery areas are pincode rows (admin data, never deleted, audited); delivery fee and free-delivery amount on `store_settings` | Principle 1; Chennai first, more areas later | 05a |

## 9. Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Stock probing: raising a quantity until a line turns `short` reveals roughly how many are available (up to the caps) [Certain] | Competitors can estimate stock | Same information 05b's reservation reveals; caps bound it; no number ever shown (contract 5 default) |
| Anyone with the anon key can create guest carts directly | Table growth, or `CART_BUSY` for new guests during an attack | 10,000 cap, 30 lines, clean-up after 30 days (1 day at the cap) (worst case ≈ 300k lines, tens of MB [Likely]); per-IP limits in 08a |
| Merge at sign-in fails (network, deploy before migration) | Guest lines stay in the guest cart until the next cart write | Cookie kept; next signed-in write merges first; the header shows the account cart meanwhile |
| Supabase session not yet usable for the merge call right after `verifyOtp` in the same request [Likely usable: supabase-js keeps the new session in the client] | Merge falls to the lazy path | Unit test with the real client order; lazy merge covers it |
| Turning the switch on in hosted dev/staging breaks the "no cart" smoke tests | Red nightly | Part C §6.2, changed in the same approval |
| e2e specs that switch the cart on run beside specs asserting "no cart" on one stack | Flaky CI | Tester: separate Playwright project or job with its own stack (contract 12 split) |
| A guest cart whose cookie was lost | The cart becomes unreachable and is cleaned after 30 days | Expected; signed-in carts persist |
| `CART_BUSY` count is not locked | Cap can be exceeded by a handful under races | Soft limit by design |

## 10. Out of scope
Checkout, addresses, holds, orders, payments, GST (05b); customised and build-your-own kits (04b); `/api/v1` cart routes; saved-for-later, wishlist; per-pincode fees (intent Q2 (b)); admin views of customer carts or abandoned-cart emails; per-IP rate limiting (08a); any hosted change without Raja's OK.

## 11. Conflicts with the contract
| # | Contract | Resolution |
|---|---|---|
| C1 | architecture "admin-editable tables also `is_active`, `updated_by`" | `carts` and `cart_lines` are customer data, not admin-editable: neither column (04a C2 precedent). `delivery_areas` has both. |
| C2 | 4 "each line remembers the unit price last shown" | Remembered as the price at the customer's last add, quantity change or "OK"; reads never write, so the notice persists until acknowledged. Part B needs an "OK" (or equivalent) control. |
| C3 | 5 "same in/low/out statuses as the shop" | Kept, plus `short` (contract 5's "can't supply this quantity") and `unavailable` (removed from sale); a kit whose price is blocked shows `out_of_stock`, as on the kit page. |
| C4 | 6 "unavailable lines … excluded from the total" | `out_of_stock` lines are excluded too (they cannot be bought now); `short` lines count. |
| C5 | silent | Out-of-stock items cannot be added (`CART_OUT_OF_STOCK`); new pincodes start active (D4); switching the cart on needs a delivery fee (₹0 allowed). |
| C6 | 2 "reading never creates a cart" | Kept; the merge at sign-in (a write) creates the account cart only when a guest cart exists. |
No disagreement with the contract's decisions; C2–C5 are clarifications Part B must match.

## 12. Decisions for Raja (recommendation first)
| # | Decision | Recommended | Alternative and its cost |
|---|---|---|---|
| D1 | How long a guest's cart is kept | 30 days after its last change; signed-in carts kept until emptied | Longer: more stored data, more clean-up; shorter: returning guests find an empty cart |
| D2 | Cart limits (fixed, not admin-set) | 30 lines; 1–99 of a product; 1–10 of a kit per line | Higher: slower cart and 05b reservation in more chunks; bulk buyers above 99 must phone the store |
| D3 | Protection against fake guest carts | At 10,000 guest carts, guest carts untouched for a day are cleared first; if there are none, new guests are asked to sign in | No cap: the database can grow without limit; a paid Vercel/Supabase rate limit: cost and setup outside the repo |
| D4 | A new delivery pincode starts switched on | Yes (adding it means "we deliver there"); still never deleted, audited | Start off like catalogue rows: one more click per pincode |
| D5 | Cart switch on dev | Off after the migration; Raja turns it on for the manual check, and smoke tests change then (Part C §6.2) | On by default in dev: nightly "no cart" tests fail at once |
| D6 | Ten approved test files or pairs change now (Part C §6.1), more when the switch goes on in dev (§6.2) | Approve; each follows from the contract | None: CI cannot pass without them |
| D7 | Architecture rows §8 | Approve | — |

---
#### architect · Part A (05a spec) · 2026-12-24
- **Read:** CLAUDE.md, architecture.md, roadmap.md (05a holds both locks), 05a intent.md and `.contract.md`, 04a spec Part A, migrations 01–04a, services, Supabase clients, errors.ts, permissions.ts, flash cookies, sign-in action, `/auth/confirm`, header, product and kit pages, pinned tests listed in §7. Not read: Part B (parallel).
- **Produced:** `sdlc/features/05a-cart/part-a.md` (this file). No code, migration, test or hosted change.
- **Results:** §4.2 and §4.4 run on a throwaway PG 16.16: 87 assertions pass, 20× mixed merge/add race with 0 errors and 0 deadlocks, catalogue locks never block cart calls, rollback restores the schema exactly. Sandbox stopped and deleted. Not run: pgTAP, npm suites, PG 17, PostgREST, e2e.
- **State:** draft for Raja (D1–D7) and for reconciliation with Part B.
- **Assumptions / open issues:** [Certain] the guest secret never leaves Postgres except in the creating add's result; cart writes never touch stock. [Likely] Next server actions run sequentially per client, so a double-clicked first add reuses the cookie (otherwise one orphan guest cart, cleaned after 30 days); supabase-js uses the fresh session for the merge right after `verifyOtp`. [Uncertain] nothing open with Part B: settled in the merged spec.
- **Next:** designer reconciles Part B with C2–C5 and AC-1/AC-21; tester writes Part C (§7 changes, the cart e2e project with the switch on, `database-types-05a`, a 05a migration-scope test that pins §4.2/§4.4 as 04a's does); planner writes plan.md once Raja approves.

---
# Part B — UX flows & screens (designer) · 05a cart
Author: Claude (designer) · Date: 2026-12-24 · Status: draft for the spec gate (merged into spec.md as Part B).
Inputs: intent.md (approved 2026-12-24; 05a half only), .contract.md, ui-reference.md, mockup-v1.png (product page and kit page "Add to Cart" with − 1 + stepper, header Cart with count badge, "Free Shipping on orders above ₹999"), 04a spec Part B (format and kit page), shipped code: `layout/header.tsx`, `site-header.tsx`, `main-nav-drawer.tsx`, `announcement-bar.tsx`, `catalogue/product-details.tsx`, `kits/kit-details.tsx`, `kit-contents.tsx`, `kit-price-block.tsx`, `admin/admin-nav.tsx`, `admin/kits/discount-limit-form.tsx` (settings-like form), `lib/i18n/messages/en.ts`, `lib/auth/permissions.ts`, `lib/flash`, and the e2e/unit tests listed in §12.
Brand rules (tokens, type, focus, motion, voice) are in ui-reference.md. The 02 storefront, 03a/03b admin and 04a ground rules apply unless this part says otherwise. All earlier A11Y criteria still apply. Vocabulary (contract 1): **cart**, **Add to cart**, **Delivery fee**, **Free delivery**, **Extras**. The words "shipping", "basket", "bag" and "customise" never appear.

## 0. Ground rules
- **Cart switch first.** Every cart element in this part renders only when `cart_enabled` is on. Off (the default) = every storefront page is byte-for-byte today's page, apart from `/cart` itself (§9) [Certain: contract 9].
- **No money or stock maths in the browser.** Line totals, items total, delivery fee, free-delivery gap, total, "price changed" and every stock status come from the server (contract 4, 5). The browser only displays them.
- **Never a stock number** on any customer screen, including "not enough" messages (contract 5 default) [Certain].
- **No dead button.** Out-of-stock items show no Add button, no disabled one; checkout is an honest line, not a button (contract 10).
- **Copy** in a new `cart.*` namespace (storefront) and `adminDelivery.*` (admin). Not under `kits.*`: `tests/unit/i18n/messages-kits.test.ts:29` forbids "add to cart" in `kits.*` [Certain].
- **360 px first.** Buttons 48 px tall, other targets ≥ 44 × 44 px, no sideways scroll, nothing sticky below 1024 px (WCAG 2.4.11).

## 1. Route map
| Route | Screen | Who |
|---|---|---|
| `/products/[slug]` | + ProductAddToCart (§2) | everyone; cart on |
| `/kits/[slug]` | + KitAddToCart (§3) | everyone; cart on |
| header (every storefront page) | + CartLink with count (§4) | everyone; cart on |
| `/cart` | Cart (§5–§8); paused page when off (§9) | everyone (guest or signed in); `noindex` |
| `/admin/delivery` | Cart & delivery (§10) | SA ✓ · IO/FO/PC/PR/customer 403 · anon → sign-in |
New admin section key `delivery`, AdminNav label **"Cart & delivery"**, placed after "Poojas & kits" [Likely: the page holds the cart switch too, so "Delivery" alone hides it]. Title "Cart & delivery · Sannidhi"; `/cart` title "Your cart · Sannidhi".

## 2. Product page: Add to cart (`ProductAddToCart`)
**Place (360 and desktop):** in the details column after VariantSelector, before the SKU line. Contents: QuantityStepper, then primary pill "Add to cart" (full width at 360; auto width ≥ 640).
- **QuantityStepper:** label "Quantity" above; − button ("Decrease quantity"), `<input type="number" inputmode="numeric" min=1 max={maxQty}>`, + button ("Increase quantity"); 44 px each, 16 px text. − is `disabled` at 1, + at {maxQty}, with helper "Up to {maxQty} per order." shown only at the cap. Limits (Part A AC-18): {maxQty} = 99 for a product, 10 for a kit; {maxLines} = 30; {guestDays} = 30; {maxPaste} = 200. Without JS the ± buttons are not rendered; the input still works.
- **Variant change (JS):** quantity is kept; the form's hidden variant follows the selection.
- **Selected variant out of stock:** no stepper and no button; today's "This option is out of stock…" text stays. Every variant out of stock: as today.
- **Busy:** button label "Adding…", `aria-busy`, width kept, disables only itself.
- **Added (JS):** under the button, AddedPanel (`role="status"`, success icon + text, ivory-100 card): **"Added to your cart: {product}, {label} × {n}."** then link **"View cart"** (48 px, secondary pill). Header count updates. Quantity resets to 1. Focus stays on "Add to cart". The panel stays until the next add or variant change.
  - Merged with an existing line: "Added to your cart. You now have {total} of {product}, {label}."
  - Added but short (server says the cart wants more than is in stock; nothing is held): extra line "We may not have that many right now. Check your cart before you order." (Part A returns the line status on add.)
- **Refusals** (`role="alert"` under the button, error icon; focus stays on the button):
  | Case | Copy |
  |---|---|
  | At or over the cap | "Your cart now has {maxQty} of this, the most for one order." (status, not alert) |
  | New guest carts refused for now (`CART_BUSY`) | "Please sign in to use your cart." + link "Sign in" |
  | Cart has {maxLines} lines | "Your cart is full ({maxLines} different items). Remove something to add this." + link "View cart" |
  | Item no longer sellable | "Sorry, this item can't be added right now." |
  | Cart switched off meanwhile | "Adding to the cart is paused right now. Please try again later." |
  | Network / server | "We couldn't add this to your cart. Please try again." |
  | Quantity invalid (no JS) | "Enter a whole number from 1 to {maxQty}." on the input (`aria-invalid`) |
- **Without JS:** the block is a POST form; success goes to `/cart`; a refusal returns to the same page (`?variant=` kept) with the refusal copy above.

## 3. Kit page: Add to cart (`KitAddToCart`)
**Place:** after KitPriceBlock, before "What's in the kit" (mockup order: tiers → extras → quantity + Add to cart). Desktop: same, right column.
- **Extras** (only when the selected tier has extras): `<fieldset>` legend **"Add extras"**, hint "Not included in the kit price. Each is added with every kit, at its own price." One native checkbox row per extra, label "{product}, {label}, Qty {n}" with "+₹80" right-aligned (price for the recipe quantity, from the server). **Unticked by default** [Certain: Consumer Protection dark-pattern guidance treats pre-ticked add-ons as "basket sneaking"; Likely as legal reading]. An out-of-stock extra shows the row text with "Out of stock" and **no checkbox**. No links inside rows (a link inside a checkbox label breaks toggling); the product name links stay in "What's in the kit".
- When the cart is on, KitContents does **not** render its read-only "Optional extras" section (the same items, prices and stock are in the fieldset above), so extras are not listed twice. With the cart off KitContents is unchanged.
- QuantityStepper and "Add to cart" as §2. Quantity means "how many kits"; extras multiply with it (hint says "with every kit").
- **Tier change (JS):** extras ticks reset (other tier, other extras); quantity kept; the 04a announcement is unchanged.
- **Selected tier out of stock:** no fieldset, stepper or button; 04a's out-of-stock lines stay.
- **Added:** "Added to your cart: {kit} ({tier}) × {n}." plus " With 1 extra." / " With {e} extras." when e > 0 (one tier → no "({tier})"). Merged: "You now have {total} of this kit with these extras." Same tier with other extras is a new line (contract 3), so no merge text.
- Refusals: as §2, with "this kit" for "this item".
- No h2 inside KitAddToCart (keeps the page's h2 list "What's in the kit"…).
- **Without JS:** POST form with the server-selected tier as a hidden field; tier change still uses 04a's "Show this kit" GET reload, which re-renders the form for the new tier.

## 4. Header CartLink
- **Mobile (< 1024):** logo left; right group Account · **Cart** · Menu (3 × 44 px + gaps ≈ 140 px; the logo keeps ≈ 188 px at 360) [Likely, check in A11Y-2]. **Desktop:** Account · Cart, right of search (no Wishlist).
- Icon + label "Cart" under it (mockup), link to `/cart`. Badge (maroon-700, white text, min 20 px circle) shows the **item count** = sum of line quantities (a kit counts 1 per kit; extras not counted); hidden at 0; "99+" above 99.
- Accessible name: "Cart, empty" · "Cart, 1 item" · "Cart, {n} items"; badge `aria-hidden`. `aria-current="page"` on `/cart`.
- Updates after any add/change/remove without reload (JS); one polite announcement comes from the action, not from the badge.
- Count read fails: plain "Cart" with no badge (header never throws; same fail-soft rule as the 04a offerings read).
- The count is per visitor: the header must not be served from a shared cache (§13 A6).

## 5. `/cart` layout
**360, top to bottom:** h1 "Your cart" with "{n} items" (ink-600) → CartNotices (§6.1, only when needed) → jump link "Total {total} · See summary" (only when 4+ lines; to `#cart-summary`) → GuestNote (guests only: "Sign in to keep your cart on any device." link "Sign in" → `/sign-in?next=/cart`) → `<ul aria-label="Items in your cart">` of CartLines → OrderSummary (§7) → link "Continue shopping" → `/shop`.
**Desktop (≥ 1024):** lines left (≈ 2/3); OrderSummary right (sticky, 360 px); notices above both.
Line order: the order added (stable; a merge keeps the line's place).

### 5.1 CartLine (product)
`<li><article aria-labelledby>`: image 64 px (`alt=""`, lotus fallback) · the line name is an **h3** under one visually hidden **h2 "Items"** · name "{product}" (link to its page when visible) and "{label}" · unit price "₹55 each" · QuantityStepper (labels "Quantity for {product}, {label}", "Decrease…/Increase quantity of {product}, {label}") · line total (600) · ghost "Remove" (name "Remove {product}, {label}") · status lines (§6).

### 5.2 CartLine (kit)
Same frame, plus: name "{kit}", second line "{tier} kit" (omitted for a one-tier kit) · `<details>` summary **"What's in this kit ({n} items)"**, the included items as "{product}, {label} · Qty {q}" (closed by default; opens itself when an included item causes the line's problem) · when extras chosen: "Extras with each kit:" list "{product}, {label} · Qty {q}" · unit price "₹1,579 each", with sub-text "Including extras" when it has any. Extras are not edited in 05a; to change them the customer removes the line and adds again (link "Open kit page" → `/kits/{slug}?tier={tier}`) [Likely; 04b may add editing].
- **Unavailable extra** (inactive or out of stock): that extra row shows "Not available", and the line says "To order this kit without it, remove this line and add the kit again." with the "Open kit page" link. (A "Remove this extra" button was dropped: 04b adds editing.)

### 5.3 Changing a line
- Stepper (JS): server write 500 ms after the last press (debounced); the line shows `aria-busy` and the summary values show "Updating…" (static text under reduced motion). On settle one polite message: "Quantity updated. Total {total}." Focus stays on the control pressed.
- Without JS: ± are submit buttons of the line's own form (`op=inc|dec`), plus an "Update" button beside the input; each reloads `/cart` with the result.
- Write fails: the input returns to the saved value; under the line `role="alert"` "We couldn't change the quantity. Please try again."
- Remove: no dialog. The line's place becomes a RemovedRow "Removed {name}." with button **"Undo"** (when the item can still be sold; otherwise "Sorry, this item can't be added right now."; re-adds the same line and quantity, at the end of the list, at today's price); focus moves to "Undo"; polite "Removed {name}. Total {total}." The row disappears on leaving the page. Without JS: reload with a status line "Removed {name}." (no Undo).

## 6. `/cart` states
| State | Behaviour / copy |
|---|---|
| Empty (no cart or no lines) | EmptyState (lamp motif `aria-hidden`): h2 "Your cart is empty", text "Find pooja items, or a ready-made kit with everything in one box.", primary "Shop products" → `/shop`, secondary "See pooja kits" → `/kits` (only when a kit is visible). No summary, no pincode. Reading never creates a cart (contract 2). |
| Loading | Server-rendered. Client navigation: skeleton (3 line blocks + summary block, `aria-busy`, "Loading…" under reduced motion). |
| Error (read fails) | Segment error boundary: h2 "We couldn't load your cart", "Your items are safe. Please try again.", "Try again", "Go to store home", reference id. |
| Items, all fine | §5. |
| **Price changed** | On the line (info icon, info colour): "Price changed from ₹60 to ₹55." (kit: the unit price including extras). Notice (§6.1). Stays on every view until the customer presses **"OK"** in the notice or changes that line; then "last shown" becomes today's price (§13 A3). |
| **No longer available** (product, variant or kit tier inactive, or an included item inactive) | Line stays; status (BanIcon) "No longer available. Not counted in your total."; stepper hidden; line total replaced by "—" with sr text "not counted"; only "Remove" remains. |
| **Out of stock** | Same frame, copy "Out of stock right now. Not counted in your total. You can keep it here and check back." (kit: "This kit is out of stock right now…", and the item that causes it shows "Out of stock" inside the opened details). Stepper hidden. [Likely: counted as unavailable for the total, §11 K2.] |
| **Not enough stock** (one line) | Warning icon: "We don't have {n} of these right now. Try fewer, or remove it." where {n} is the customer's own quantity, never the stock figure. Line stays in the total. |
| **Two lines competing** for one variant (product + kit, or two kits) | Each affected line: "{item} is also in {other line}. Together they need more than we have right now. Lower one of the quantities." ({other line} = "Varalakshmi Pooja Kit (Standard)" or "your {product}, {label}"; more than one other line → "in 2 other items in your cart"). Lowering either line clears both when it fits. |
| **Quantity cap reached** | + disabled; helper under the stepper "Up to {maxQty} per order." |
| **Lines cap reached** | Notice (info): "Your cart is full ({maxLines} different items). Remove one to add something new." |
| **Many lines** (≥ 4) | Jump link to the summary; kit contents closed; no pagination (the lines cap bounds the page). A cart of 3 kits of 40 items each is 3 lines. |
| Merge at sign-in | §8. |
| Cart switched off | §9. |
| No permission | n/a: a cart is found only by the visitor's own cookie or account; another person's cart is unreachable by URL (there is no cart id in any URL). |
Line status priority: no longer available > out of stock > competing > not enough; "price changed" can show with any of them.

### 6.1 CartNotices
One box above the lines (warning style when any line has a problem, info otherwise), `role="status"` on change, not `alert` on page load. Contents, each a bullet with a link that moves focus to the first affected line's h3:
- "{n} items can't be bought right now and are not counted in your total."
- "{n} items need a smaller quantity."
- "Some prices have changed since you added them. Your cart shows today's prices." + button **"OK"** (name "OK, I've seen the new prices").

## 7. OrderSummary (`#cart-summary`) and delivery
Card, h2 **"Summary"**:
- `<dl>`: "Items ({n})" (n = units of counted lines) {items total of counted lines} · "Delivery fee" {₹60 | "Free"} · **"Total"** {total} (h3-size, 600) · "Inclusive of all taxes" (small, ink-600).
- **Free-delivery line** (only when a free-delivery amount is set and the fee > 0): below the target "Add {gap} more to get free delivery." · at or above it "You get free delivery on this order." (success icon). Gap and decision from the server, on counted lines only [Likely, §13 A4].
- **Delivery pincode** (h3 "Check delivery"):
  - Not checked yet: Input "Delivery pincode" (`inputmode="numeric"`, `autocomplete="postal-code"`, maxlength 6, helper "We deliver in Chennai.") + secondary "Check". POST form; works without JS.
  - Delivers: success icon "We deliver to {pincode} ({area})." ("({area})" only when named) + link-button "Change" (reveals the input with the pincode filled, focus to it).
  - Doesn't: "Sorry, we don't deliver to {pincode} yet. We deliver only in Chennai for now." + "Change". The fee line and total stay (the fee is flat).
  - Invalid: on the input "Enter a 6-digit pincode, like 600020." (`aria-invalid`, focus stays).
  - Check fails: "We couldn't check that pincode. Please try again."
  - **No active pincodes exist:** no input; text "We're setting up our Chennai delivery areas. You'll be able to check your pincode here soon." The fee line still shows.
  - Result announced once (polite); focus stays on "Check".
- **Checkout line** (where the button will be; contract 10): info icon, **"Checkout is coming soon. Your cart is saved, so you can come back to it."** Guests add: "On this device it's kept for {guestDays} days." No button, no disabled button, no link.

## 8. Guest cart joins the account cart at sign-in
- After sign-in (any route), when the guest cart had lines: the flash toast reads **"You're signed in. Items you added before signing in are in your cart."** instead of "You're signed in." The header count shows the merged total.
- Nothing is ever left out of a merge: the account cart may go over {maxLines} lines, and new items are then refused until it is under the limit.
- When a quantity hit the limit, the toast adds: " Some quantities were lowered to the most allowed for one order."
- Account cart empty before sign-in: the guest cart simply becomes it; toast as above, no notice.
- Sign out: the header shows the guest state ("Cart, empty"); the account cart is untouched and returns at the next sign-in. Sign-out toast unchanged.
- Without JS: the toast does not render (flash needs JS); the cart itself shows the merged lines.

## 9. Cart switched off
- Storefront: no CartLink, no Add to cart, no announcement-bar delivery offer, no cart copy anywhere; KitContents shows its read-only extras as in 04a.
- `/cart`: HTTP 200, `noindex`, h1 "Your cart", text **"The cart is closed right now. You can still browse all our products and kits."**, link "Shop products". Cart contents are not shown and are kept [Likely, §13 A8]. No link points here.
- Writes (stale page, no-JS form): "Adding to the cart is paused right now. Please try again later." (refused server-side; contract 9).
- Announcement bar when on: first item becomes "Free delivery on orders of ₹999 or more" (truck icon) only when the cart is on, a free-delivery amount is set and at least one pincode is active; below 640 px it is the one item shown. Otherwise today's bar.

## 10. Admin: Cart & delivery `/admin/delivery`
Server-checked `requireRole('delivery')` (SA only); every write re-checked in Postgres. One column (max 640) at 360; desktop: same column, the cart panel in a right column (320 px).
**360, top to bottom:** h1 "Cart & delivery" → §10.1 → §10.2 → §10.3.

### 10.1 h2 "Cart on the shop"
- StatusBadge (text + icon) "Cart is off" / "Cart is on"; text off: "Customers can browse but can't add anything to a cart." on: "Customers can add items to a cart. Checkout isn't built yet, so they can't pay."
- Readiness list (icon + text; only a missing delivery fee blocks turning on: "Set a delivery fee first. It can be 0."): "Delivery fee: ₹60" · "Free delivery from ₹999" or "Delivery is never free" · "{n} pincodes switched on" or warning "No pincodes are switched on: customers can't check delivery."
- Button "Turn the cart on" (primary) / "Turn the cart off" (secondary). ConfirmDialog:
  - On: title "Turn the cart on?", body "Within a minute, every customer will see Add to cart and a cart in the header. They can't pay until checkout is built." + the readiness warnings. Confirm "Turn on".
  - Off: title "Turn the cart off?", body "Add to cart and the cart disappear from the shop within a minute. Customers' carts are kept and come back when you turn it on again." Confirm "Turn off" (destructive style).
  - Toast "The cart is on." / "The cart is off."; focus to the h2. Stale (someone else changed it): ConflictAlert "Someone else changed these settings. Reload to see the latest." with "Reload".

### 10.2 h2 "Delivery charges"
- MoneyInput **"Delivery fee (₹)"** (required, whole rupees, 0 allowed), helper "Charged once per order. Enter 0 to deliver every order free."
- MoneyInput **"Free delivery from (₹) (optional)"**, helper "Orders whose items total is this amount or more get free delivery. Leave empty to always charge the fee."
- Preview line (updates on save): "The shop's top bar will say: 'Free delivery on orders of ₹999 or more'." or "The top bar shows no delivery offer."
- Primary "Save delivery charges". Toast "Delivery charges saved." Validation: "Enter whole rupees, like 60." · "Enter an amount from ₹1 to {max}, or leave it empty." Optimistic concurrency: ConflictAlert (entity "delivery charges") with "Delivery fee — theirs: ₹50 · yours: ₹60".

### 10.3 h2 "Delivery pincodes"
Summary "{a} of {t} pincodes are on" (`role="status"` after changes).
- **Add one** (Card, h3 "Add a pincode"): Input "Pincode" (6 digits, numeric) · Input "Area name (optional)" (≤ 60, e.g. "Adyar") · Input "Tamil area name (optional)" (`lang="ta"`; §13 A9) · "Add pincode". New pincodes start **on** (§11 K3). Toast "600020 added and switched on." Errors: "Enter a 6-digit pincode, like 600020." · "600020 is already in the list." + link "Show it" (filters the list).
- **Paste many** (Card, h3 "Add many pincodes"): Textarea "Pincodes" helper "One per line. You can add an area name after a comma, like: 600020, Adyar. Up to {maxPaste} lines." → secondary **"Check list"** (nothing saved). ResultBox:
  - "Ready to add: 42" · "Already in the list: 3 (1 of them is off)" · "Repeated in your list: 2 (added once)" · "Not valid: 1".
  - Bad lines listed: "Line 7: '60002' is not a 6-digit pincode." · "Line 12: area name is longer than 60 characters."
  - Primary **"Add 42 pincodes"** (adds only the "ready" ones, all in one go); then toast "42 pincodes added and switched on." and the textarea clears. Ready = 0: "Nothing new to add." and no button. Over the line limit: "Paste at most {maxPaste} lines at a time."
  - Without JS: "Check list" posts and re-renders with the ResultBox; "Add" posts the checked list again (server re-checks).
- **List:** GET form: Input "Search pincodes" (helper "Pincode or area name") · Select "Show" (All · On · Off) · "Search". Summary "Showing 1–50 of 120 pincodes". Cards at 360 / table ≥ 1024 (caption "Delivery pincodes"; columns Pincode, Area, Status, Actions): pincode, area (Tamil below, `lang="ta"`), StatusBadge "On"/"Off", button "Turn off"/"Turn on" (name "Turn off 600020"), "Edit area" (inline form, Save/Cancel, focus returns to "Edit area"). Never delete. AdminPagination (50).
  - Turning off the last "on" pincode: ConfirmDialog "Turn off 600020?" body "It's the last pincode that's on. Customers won't be able to get delivery anywhere." Other on/off: no dialog; toast "600020 switched off."; focus stays on the toggled button (its label flips).
| State | Behaviour / copy |
|---|---|
| Empty list | EmptyState h3 "No delivery pincodes yet", text "Customers can't check delivery until you add at least one. Add them one at a time or paste a list." |
| No results | "No pincodes match", "Check the number, or clear the search." Button "Clear search". |
| Loading / error | 03a patterns: BusyRegion; "We couldn't load the delivery settings" + Try again + reference id. |
| Session ended / forbidden | 03a §4; forbidden copy "You don't have permission to change delivery settings." |
| No permission | IO/FO/PC/PR/customer → 403 (01 AccessDenied); anon → sign-in with `next`. No "Cart & delivery" AdminNav item for them. |

## 11. Decisions and conflicts
- **D1 No Add button on product or kit cards (05a).** Cards stay one link (02 A11Y-11; nested controls break that); most products have variants and kits have tiers and extras, so a card button would need a picker or would guess. *Downside:* one more tap than the mockup's card buttons. Revisit for single-variant products later. [Likely]
- **D2 Extras unticked; read-only extras list hidden when the cart is on** (§3). *Downside:* no product links on extras while the cart is on.
- **D3 Price change needs an "OK" press** (§6). *Downside:* one extra write; otherwise a page view would have to write, or the notice would vanish unseen.
- **D4 Remove has Undo, no dialog.** *Downside:* Undo is lost on leaving the page.
- **K1 Admin nav label "Cart & delivery"** at the contract's `/admin/delivery` (contract allows renaming).
- **K2 Out-of-stock lines are excluded from the total** like inactive ones; "not enough" lines are included. Contract 6 says only "unavailable".
- **K3 New pincodes start on**, unlike catalogue rows (new rows start inactive): adding a pincode is the decision to deliver there, and the cart switch already guards launch.
- **K4 Free delivery at "this amount or more"** with copy "of ₹999 or more", not the mockup's "above ₹999", so the words match the rule.
- **K5 Tamil area name** (not in the contract): Tamil-ready data, principle 5.
No other disagreement with the contract.

## 12. Existing tests these screens break (changes need Raja's OK, contract 13)
With the switch **off** (PR CI default) all of these keep passing. They fail wherever the cart is **on** (hosted dev after Raja turns it on; prod smoke at R2), so each must become conditional on the switch or move to a cart-off fixture.
| Test | Line | Why |
|---|---|---|
| `e2e/helpers/catalogue.ts` `expectOutOfScopeAbsent` | 67–79 | forbids links/buttons named /add to cart/, /\bcart\b/ and any spinbutton; used by the rows below |
| `e2e/catalogue/out-of-scope.spec.ts` | 20, 26 | home, listing, product pages, nav |
| `e2e/smoke/smoke.spec.ts` | 194, 213 | @smoke `/`, `/shop`, a live product |
| `e2e/catalogue/kits.spec.ts` | 73, 166 | `/kits`, kit page (CartLink in header; Add to cart on kit page) |
| `e2e/catalogue/kits-home-nav.spec.ts` | 80–84 | home: no "Add to cart" button in main (passes: none in main; header link only) [Likely passes] |
| `e2e/catalogue/poojas.spec.ts` | 113 | `/poojas` (header CartLink) |
| `e2e/a11y/kits-chooser.spec.ts` | 89–95 | h2 list must equal [What's in the kit, Optional extras]; extras region with no checkbox (D2 hides that region) |

Always break (new admin section `delivery`):
| Test | Line | Why |
|---|---|---|
| `tests/unit/lib/permissions.test.ts` | 27–37, 42–44, 50–52, 85–87 | exact section keys, labels and "eight pages" |
| `e2e/helpers/role-matrix.ts` | 22–31, 42–51, 92 | page rows, SECTION_OF, case count 77 |
| `e2e/admin/admin-shell.spec.ts` | 60 | "Admin nav lists all 8 sections" title and the matrix it reads |
Stay green by design: unit tests of ProductDetails (`product-details.test.tsx:169–175`), KitDetails (`kit-details.test.tsx:118–124`), KitPriceBlock (`kit-price-block.test.tsx:111–114`), KitContents (`kit-contents.test.tsx:145–147, 160`), cards (`product-card.test.tsx:44–50`, `kit-card.test.tsx:131–137`) and `messages-kits.test.ts:29`, **if** the builder adds the cart through new components passed in only when the cart is on (rendered without that prop, today's components are unchanged), and KitContents hides extras only through a new prop [Certain from test text].

## 13. Needed from the architect (Part A) — settled in the merge
All provided by Part A except A7 (remove one extra: dropped), the saved merge notice (replaced by the sign-in toast) and the price breakdown of a kit with extras (one combined price). `competing` = Part A status `short` with a non-empty `short_with`. A kit whose price is blocked shows as out of stock, as on the kit page.
- A1 Values: {maxQty} per line, {maxLines} per cart, {guestDays} guest cart life, {maxPaste} lines per paste, fee and free-amount upper limits.
- A2 One cart read returning per line: kind, names, label, tier name, product/kit slugs when visible, image, included items (+ per-item out-of-stock flag), chosen extras (+ price, availability), unit price, last-shown unit price, line total, status ∈ ok / price_changed / unavailable / out_of_stock / short / competing (+ the other line ids and the shared item name); and totals: counted item count, items total, fee, free-delivery gap, total, remembered pincode result, any pending merge notice. No stock numbers.
- A3 Write ops: add (returns status and merged total), set quantity, remove, undo-remove (= add), acknowledge prices, check pincode, dismiss merge notice, remove one extra (A7).
- A4 Free-delivery and the counted total use counted lines only (K2); boundary ≥ (K4).
- A5 Error codes for: quantity cap, lines cap, unsellable, cart off, invalid pincode, conflict, forbidden; partial-add result.
- A6 Header count is per visitor and must not be CDN-cached; confirm storefront HTML is already per request (SiteHeader reads cookies) [Likely].
- A7 "Remove this extra" on a line, merging with an identical line [Uncertain; drop it and the line says "Remove this kit and add it again without that extra" if too costly].
- A8 Carts kept when the switch goes off; `/cart` when off reads nothing.
- A9 `delivery_areas.area_name_ta` (K5), `is_active` default true (K3), paste preview as a read and add-many as one all-or-nothing write of the ready rows.
- A10 New section `delivery` in `permissions.ts` (SA) and `admin.sections.delivery = 'Cart & delivery'`.

## 14. Accessibility acceptance criteria
Playwright (Chromium, 360×740 and 1280×800) with axe (wcag2a/2aa/21aa/22aa). Cart-on tests are `@writes` (ephemeral only). Fixtures: invented products (one with 3 variants, one out of stock, one inactive after adding), kit A (Standard with 2 extras, one out of stock), a variant shared by a product line and kit A, invented pincodes.
- **A11Y-1 axe clean:** every §1 screen in every state of §2, §3, §6, §7, §9, §10 → 0 violations at both widths.
- **A11Y-2 360 px:** each A11Y-1 screen, including a cart at {maxLines} lines with 60-character names and a kit line opened: `scrollWidth <= 360`; header shows Account, Cart and Menu with the logo unclipped.
- **A11Y-3 names:** `getByLabel` resolves "Quantity", "Delivery pincode", "Delivery fee (₹)", "Free delivery from (₹) (optional)", "Pincode", "Pincodes", "Search pincodes"; group "Add extras"; repeated controls name their item ("Quantity for {product}, {label}", "Remove {name}", "Turn off {pincode}").
- **A11Y-4 cart link:** accessible name "Cart, empty" / "Cart, 1 item" / "Cart, {n} items" matches the cart; badge `aria-hidden`; `aria-current="page"` on `/cart`; absent when the switch is off.
- **A11Y-5 add flow by keyboard:** on a product page, Tab to "Increase quantity", press it twice, Tab to "Add to cart", Enter → focus stays on the button, one polite message "Added to your cart: {product}, {label} × 3.", header name updates; "View cart" reachable next.
- **A11Y-6 kit add:** extras checkboxes unticked on load; an out-of-stock extra has no checkbox; ticking one and adding gives "With 1 extra." (plural helper: "With {e} extras.") and a cart line listing that extra; tier change clears ticks.
- **A11Y-7 no dead controls:** an out-of-stock variant or tier has no "Add to cart" (neither enabled nor disabled); `/cart` has no button or link named /checkout|pay|place order/i and shows the checkout line text.
- **A11Y-8 states read without colour:** price changed, unavailable, out of stock, short, competing, pincode results and admin statuses each carry text and an icon; each keeps its text and icon under forced colors; no stock digit appears in any line message (regex over `main` with the fixture stock figures).
- **A11Y-9 notices link to lines:** each CartNotices link moves focus to the affected line's h3; "OK" on prices removes the notice and the "Price changed" lines.
- **A11Y-10 change and remove:** 5 quick "Increase" presses → 1 write and 1 announcement; Remove → focus on "Undo", announcement once; Undo → line back in the list, focus on its stepper input.
- **A11Y-11 competing lines:** both lines show the competing text naming the other; lowering one clears both.
- **A11Y-12 no-JS:** with JavaScript off: add from product and kit pages, change a quantity, remove, check a pincode and, as SA, check and add a pasted list all work by form posts.
- **A11Y-13 merge:** guest adds 2 lines, signs in to an account with 1 overlapping line at {maxQty} → toast text, merged count in header, quantity at {maxQty}, toast says quantities were lowered.
- **A11Y-14 admin dialogs:** "Turn the cart on" and "Turn off" (last pincode) dialogs are modal, Escape cancels, focus returns to the trigger; confirm → toast and focus as §10.
- **A11Y-15 paste result:** pasting fixture text with 1 bad, 2 repeated and 3 existing lines shows the four counts and "Line {n}: …" for the bad one; "Add {k} pincodes" adds exactly k; nothing is saved by "Check list".
- **A11Y-16 headings and titles:** one h1 per page; `/cart` h2s "Items" (visually hidden) and "Summary"; admin h2s in order "Cart on the shop", "Delivery charges", "Delivery pincodes"; titles as §1 and unique; the kit page h2 list with the cart on is ["What's in the kit"].
- **A11Y-17 targets and motion:** steppers, Remove, Undo, Check, toggles ≥ 44 × 44 px, primary buttons 48 px; under reduced motion busy states are static "Adding…", "Updating…".
- **A11Y-18 switch off:** with `cart_enabled` off, the product, kit, home, `/shop` and `/kits` pages pass today's `expectOutOfScopeAbsent`, and `/cart` shows the closed text with no cart contents.

## 15. Without JavaScript (summary)
Works: add to cart (POST, then `/cart`), quantity change (± and Update submit buttons), remove (no Undo), pincode check, all admin forms including paste preview. Needs JS: live header count update without reload, debounced quantity writes, Undo, the sign-in toast, extras ticks resetting on tier change (no-JS tier change reloads the page anyway).

---
#### designer · 05a Part B · 2026-12-24
- **Read:** CLAUDE.md, product.md, architecture.md, roadmap.md, 05a intent.md and .contract.md, 04a spec Part B, ui-reference.md, mockup-v1.png, header/site-header/main-nav-drawer/announcement-bar, product-details, kit-details/kit-contents/kit-price-block, admin-nav, permissions.ts, en.ts, flash-toast, and the e2e/unit tests in §12.
- **Produced:** `sdlc/features/05a-cart/part-b.md` (this file). No code, tests or commits.
- **Results:** every requested screen and state specified with English copy, 360 px first; 18 A11Y criteria; test-impact list with lines.
- **State:** draft for the spec gate; to be merged with Part A into spec.md.
- **Assumptions / open issues:** [Certain] new admin section breaks permissions.test.ts and role-matrix (§12). [Likely] cart-off keeps all existing "no cart" tests green; they need cart-aware versions before the switch goes on anywhere tested. [Likely] storefront HTML is already per request, so the header count is safe. [Uncertain] "Remove this extra" (A7) cost. K2–K5 and D1–D4 await Raja/architect.
- **Next:** architect reconciles §11 and §13 in Part A; tester turns §14 and §12 into Part C; Raja decides D1–D4 and K2–K4 at the spec gate.

---
# Part C — Test strategy (tester) · 05a cart
Feature: 05a-cart · Author: Claude (tester) for Raja · Status: draft for the spec gate · Date: 2026-12-24
Inputs: intent.md, part-a.md (AC-1–25, FR, NFR, §4.2 SQL, §7), part-b.md (screens, A11Y-1–18, §12), architecture.md (Release & regression policy, zero growth), 04a spec Part C (format), `.github/workflows/{ci,regression}.yml`, `playwright.config.ts`, `e2e/global-{setup,teardown}.ts`, `e2e/helpers/{auth,catalogue,role-matrix}.ts`, `tests/fixtures/{growth-guard,users,admin-client}.ts`, every test named in Part A §7 / Part B §12, `tests/unit/ci/{workflows,e2e-shards,hosted-latency,hosted-config,kits-ci}.test.ts`, `supabase/seed.sql`, regression run 51506405067 and CI runs 51480101928–51503605722 (job timings via `gh api`, read-only; artifacts not reachable from this sandbox).
Tests assume Part A D1–D7 as recommended. No test is written at this stage.

## 1. Levels and tags
Levels as 04a: **U** Vitest unit · **DB** pgTAP (`supabase/tests/NN_*`, one rolled-back transaction, own `tst-p4x/p5x-…` rows) · **DBM** multi-connection Vitest (`tests/db/**`, `race.ts` held/together) · **E** Playwright · **P** perf (throwaway stack) · **S** `@smoke`.
- **New tags** (§3): `@cart-on` (needs the switch on; runs only in the new `e2e-cart` job, or hosted when dev is on) and `@cart-off` (needs it off). Untagged tests must pass in both states.
- `@writes`: every E test that adds, changes or removes a cart line, checks a pincode (it writes the cart), merges, or saves admin delivery data, **including refused writes**. `@local-only`: tests that change global cart state (switch, fee, free amount, "no active area") — they run in the serial `exclusive` project and restore in `finally`.
- Hosted-safe (no tag): GET-only. Reading never creates a cart (AC-1/C6), so anon page views on a cart-on dev write nothing [Certain from §4.2: `cart_header`/`cart_view` are `stable` and call no write helper].
- New pgTAP files **46** `cart_schema` · **47** `cart_settings_areas` · **48** `cart_add` · **49** `cart_pricing_status` · **50** `cart_merge_access` · **51** `cart_cleanup_cap` · **52** `cart_security`. DBM `tests/db/cart-race.test.ts`. P `tests/perf/cart-speed.test.ts`. E `e2e/cart/*.spec.ts` (`@cart-on`), `e2e/catalogue/cart-off.spec.ts`, `e2e/admin/delivery-*.spec.ts`, `e2e/smoke/cart-gate.spec.ts`.

## 2. Traceability (cheapest level that proves it)
### 2.1 Acceptance criteria
| AC | Level | File: what it proves | Tag |
|---|---|---|---|
| 1 switch off | DB, U, E | **50**: with valid arguments every write raises `CART_DISABLED`; `cart_view` = exactly `{"enabled":false}`; header `(false,0,0,null)`; `cart_merge_guest` → `merged=false`, cookie-relevant result; carts and lines unchanged and re-read when on. U `cart-entry-points.test.tsx`: header, product page, kit page, announcement bar and pincode checker render no cart element when `enabled=false`. E `cart-off.spec.ts`: `/cart` 200, `noindex`, closed text, no line/price. E `cart/switch.spec.ts`: switched off mid-session → write refused with the paused copy; lines return when on | DB; U; E hosted-safe; E `@cart-on @writes @local-only` |
| 2 settings | DB, U, E | **47**: fee 0 / 1 000 000 OK, 1 000 100 / 50 paise / −100 → `23514`; free 100 / 100 000 000 OK, 99 / 100 000 100 → `23514`; on with null fee → `store_settings_cart_needs_fee`; one `store_setting.updated` row whose `changes` holds exactly the changed columns (fee + free in one update → one row, two keys); no row when nothing changed. U `admin-delivery-service.test.ts`: `updateWithToken` payload has only the three columns; stale → `CONFLICT`; `cart_needs_fee` → field `deliveryFee`; `WholeRupees` accepts "0". E `delivery-settings.spec.ts`: save charges | DB; U; E `@writes` (switch toggle `@local-only`) |
| 3 areas | U, DB, E | U `parse-pincode-paste.test.ts`: property (ready + already + repeated + invalid = non-blank lines), 200 OK / 201 `tooMany`, `0xxxxx`, 5/7 digits, area 60/61 chars, CRLF. **47**: CHECKs, new rows active, no DELETE grant, `delivery_area.created|updated|activated|deactivated` with `{source,pincode,changes}` and none on a no-op update; SA insert/update; customer and IO: select 0 rows, insert `42501`, update 0 rows; anon `42501`. U service: one `upsert(…, {onConflict:'pincode', ignoreDuplicates:true})`, "already listed" = submitted − returned, existing inactive row not reactivated. E A11Y-15 | U; DB; E `@writes` |
| 4 product add | DB | **48**: new cart (guest gets a 43-char secret), same variant adds and caps at 99 with `capped`, status returned, seen price = current; `VARIANT_UNAVAILABLE` (unknown, inactive variant, inactive product, hidden category), `CART_OUT_OF_STOCK` (available 0, all reserved), quantity 0/100/null → `CART_QUANTITY_INVALID`, 31st line → `CART_FULL`; after each refusal: carts, lines, audit unchanged (just-created cart rolled back) | DB |
| 5 kit add | DB | **48**: kit/tier unknown or inactive → `KIT_UNAVAILABLE`; extras: duplicate SKU, null, included-only SKU, other tier's SKU, hidden extra, 41 → `CART_EXTRA_INVALID`; 0 and 40 extras OK; extras order-independent (same `line_key`); same extras → one line capped at 10, other extras → new line; out-of-stock extra, OOS included item, price-blocked tier (fixed above MRP total, inserted inactive then activated as postgres) → `CART_OUT_OF_STOCK` | DB |
| 6 replay | DB, U, E | **48**: same key → `replayed=true`, `new_secret` null, no line/quantity/price change; another key adds again; an older key after a newer add adds again; the same key naming a different line → replay with `line_id` null (G4). U action: key generated once per click, kept across retry. E double-click → one line, quantity 1 | DB; U; E `@cart-on @writes` |
| 7 no stock held | DB, DBM | **48**/**50**: every public cart function leaves `inventory_levels`, `stock_movements` row counts and `stock_ledger_drift()` unchanged; DBM invariant after every race | DB; DBM |
| 8 prices | DB | **49**: product = variant price; kit = `kit_tier_quotes` price + Σ extra price × recipe qty (fixture-shape example ₹716 + ₹60); price edit on a calculated tier's variant moves the line; `price_changed` with both prices until `cart_accept_prices` (returns count) or `cart_set_quantity`; `cart_view`/`cart_header` leave `updated_at` and `seen_unit_price_paise` unchanged | DB |
| 9 status | DB, E | **49**: each branch and the precedence (unavailable > out_of_stock > short > low_stock); the AC-9 example on own rows (70 available: 66 + 2×2 + 1 → three `short`, `short_with` names the item and the other line ids, no number; product to 4 → none); a single line wanting more than available is `short` with `short_with = []`; property vs 04a: for every active tier, a q1 kit line **without extras** has the tier's status, except an inactive included item (cart `unavailable`, kit page `out_of_stock`, G1). E A11Y-11 | DB; E `@cart-on @writes` |
| 10 totals | DB, U | **49**: counted = in/low/short; unavailable and OOS listed, not totalled, price null only for unavailable; fee 0 at items = free amount, admin fee at free − 1 paise, never free when null, 0 when nothing counted; `amount_to_free_delivery_paise`; total = items + fee. U `order-summary.test.tsx`: renders server numbers verbatim (fed a DTO whose total ≠ items + fee, shows the given total: proves no TS maths) | DB; U |
| 11 no numbers | DB, U, E | **52**: exact key whitelist per JSON object of `cart_view` (cart, line, product, kit, item, short_with) and the column lists of the other functions; values contain no on_hand/reserved/threshold of the cart's variants; hidden product → slug/sku/mrp/image null; inactive kit → slug/tier slug/image null. U DTOs built field by field (extra keys dropped). E `cart/leak.spec.ts`: HTML + RSC of product, kit and `/cart` carry no kit/tier/category ids, stock numbers or the cart secret | DB; U; E `@cart-on @writes` |
| 12 pincode | DB, E | **49**: delivers (+names) / not_delivered / no_areas; blank clears; bad format → `INVALID_PINCODE`; no cart → `CART_NOT_FOUND`; `cart_view` recomputes after an area is switched off; nothing refused because of the pincode. E pincode states; `no_areas` copy | DB; E `@cart-on @writes` (`no_areas` `@local-only`) |
| 13 no checkout | U, E | U `order-summary.test.tsx`: no button or link /checkout\|pay\|place order/i, checkout line text. E A11Y-7 | U; E |
| 14 guest secret | DB, U, E | **48**: secret matches `^[A-Za-z0-9_-]{43}$`, `guest_secret_hash = sha256(secret)`, plaintext stored nowhere (scan of `carts` columns); missing, malformed and unknown secrets give byte-identical header/view results; add with an unknown secret makes a new cart with a new secret; the secret of a deleted cart never reopens it. U `cart-cookie.test.ts`: `__Host-sannidhi_cart` when `secureCookies()`, else `sannidhi_cart`; httpOnly, SameSite=Lax, Path=/, Max-Age 2 592 000, re-set on each guest write; bad format → none. U static scan: no `get: true` and no logging of a secret in `src/server/services/cart*.ts`, `src/server/cart/**`. E cookie attributes in the browser; secret not in HTML | DB; U; E `@cart-on @writes` |
| 15 own cart | DB, E | **50**: B cannot read, change (`CART_LINE_NOT_FOUND`) or remove (`removed=false`) A's lines; a signed-in caller's secret is ignored for reads. E two contexts | DB; E `@cart-on @writes` |
| 16 merge | DB, U, E | **50**: moved/combined/capped counts, guest's seen price kept, pincode rule, guest cart deleted, > 30 lines kept and the next new line refused, second/unknown merge no-op, off → no-op, lazy merge on the next write. U `sign-in-merge.test.ts` (`verifyOtp` action and `/auth/confirm`): merge only with the cookie, after the session; cookie deleted only after success while enabled; kept on error and while off; error logged by code only; redirect and flash otherwise unchanged; flash text variants (moved/combined, capped). E A11Y-13 | DB; U; E `@cart-on @writes` |
| 17 access | DB | **52**: Part A AC-17 table cell by cell for anon, customer, SA, IO/FO/PC/PR, service_role; definer + `search_path=''`; volatility; no private `cart_*` executable by any API role. **19** and **05** changes (§6) | DB |
| 18 limits | DB | **48**: 99/100, 10/11, 30/31 lines, 40/41 extras; 3 × 40-line kits = 3 lines; `cart_set_quantity` 1–99 product, 1–10 kit | DB |
| 19 clean-up | DB, U | **51**: 25 guest carts idle 31 days → one new guest cart deletes the 20 oldest; idle signed-in carts untouched; last line of a guest cart removed → cart deleted, `cart_deleted=true`; of an account cart → cart kept. U action deletes the cookie on `cartDeleted` | DB; U |
| 20 abuse cap | DB, U | **51**: 10 000 guest carts (inserted in the rolled-back tx) → new one deletes ≤ 20 idle > 1 day; none that old → `CART_BUSY`; existing guest (< 1 day) and signed-in carts still add. Sequential only (soft limit, G9). U `CART_BUSY` → 503 + copy. Never E (global) | DB; U |
| 21 header | U, E | U `site-header-cart.test.tsx`: one `cart_header` per request through the cached loader shared with the product/kit "is on" check; `PGRST202`, other errors and throws → `{enabled:false}`, logged by code, header renders; never via `createPublicClient` (keeps `main-nav-offerings` P4). E accessible names (A11Y-4); after a cart write `/api/v1/catalogue/products` has no `Set-Cookie` and keeps its cache header | U; E `@cart-on @writes` |
| 22 races | DBM | §4 | DBM |
| 23 speed | P | `cart-speed.test.ts`: `explain analyze` Execution Time as the 04a method (5 warm-ups, 50 samples, nearest rank): `cart_view` 30 lines with 3 × 40-line kits ≤ 150 ms; `cart_header` ≤ 20 ms; `cart_add_product`/`cart_add_kit` ≤ 150 ms (alternating add/remove keeps the cart at 29–30 lines); TTFB `/products/[slug]`, `/kits/[slug]`, `/cart` ≤ 500 ms with the switch on | P |
| 24 unchanged | U, DB | U `migration-05a-scope.test.ts`: file equals Part A §4.2 (whitespace-normalised); statements only `create table|function|trigger|index|policy`, `alter table public.store_settings` (3 columns, 3 constraints), `alter table … enable row level security`, revoke/grant; no `create or replace`, `alter function`, `drop` of an earlier object; every 01–04a migration and rollback sha256-frozen; rollback drops exactly §4.2's objects. U `database-types-05a.test.ts`. Every existing test unchanged except §6 | U; DB |
| 25 zero growth | U, E | U growth-guard change (§6 #5); hosted global setup and teardown count the three tables; `smoke-tags-cart.test.ts`: every `e2e/cart/**` test that calls a write helper is `@writes` | U; E |

FR/NFR: FR-1/NFR-S1 U `cart-no-service-role.test.ts` + no `.from('carts'|'cart_lines')` in `src/` · FR-2 U `cart-actions.test.ts` (order parse → cookie → one service call → cookie set/refresh/delete → `revalidatePath`; malformed cookie = none) · FR-3 U row 16 · FR-4 U `delivery-pages-require-role.test.ts` (7 principals, guard before any read), permissions change · FR-5 U existing ProductDetails/KitPriceBlock/KitContents tests stay unchanged (builder contract: cart controls are new components; KitContents hides extras only through a new prop) · FR-6 U rows 10, 21 · FR-7 U `messages-cart.test.ts` (no "!", no shipping|basket|bag|customis, no stock digit in templates; every Part B string) · FR-8 DB **49** `cart_demand` (merged per variant, counted lines only) · NFR errors U `errors-cart.test.ts` (every Part A §3 row; `CATALOGUE_CONSTRAINT` prefixes; `PINCODE_TAKEN`).

### 2.2 Accessibility (Part B §14). axe: both viewports, wcag2a/2aa/21aa/22aa, 0 violations
| Id | File: cases | Tag |
|---|---|---|
| A11Y-1 | `cart/axe.spec.ts` (product, kit, `/cart` in every §6/§7 state); `admin/delivery-axe.spec.ts` (read states hosted-safe; validation, dialogs, paste result `@writes`); `cart-off.spec.ts` (closed `/cart`) | split |
| A11Y-2 | `cart/layout.spec.ts`: 30 lines with 60-char names (own rows), kit line open, `scrollWidth ≤ 360`; header Account · Cart · Menu, logo box not clipped | `@cart-on @writes` |
| A11Y-3 | `cart/labels.spec.ts`, `admin/delivery-labels.spec.ts` | split |
| A11Y-4 | `cart/header.spec.ts`: "Cart, empty" / "1 item" / "{n} items", badge `aria-hidden`, `aria-current` on `/cart`; absent when off → `cart-off.spec.ts` | `@cart-on @writes`; off hosted-safe |
| A11Y-5/6 | `cart/add-keyboard.spec.ts`, `cart/kit-add.spec.ts` (`startAnnouncementLog`: one message) | `@cart-on @writes` |
| A11Y-7 | `cart/no-dead-controls.spec.ts` (OOS variant, OOS tier, `/cart` checkout line) | `@cart-on @writes` |
| A11Y-8 | `cart/states.spec.ts`: text + icon per state; forced colors asserts text, not pixels (G10); no fixture stock digit in `main` | `@cart-on @writes` |
| A11Y-9/10/11 | `cart/notices.spec.ts`, `cart/change-remove.spec.ts` (5 presses → 1 write, counted by request log; Undo), `cart/competing.spec.ts` | `@cart-on @writes` |
| A11Y-12 | `cart/no-js.spec.ts`; admin paste no-JS in `admin/delivery-areas.spec.ts` | `@cart-on @writes`; `@writes` |
| A11Y-13 | `cart/merge.spec.ts` (own per-worker customer, §5) | `@cart-on @writes` |
| A11Y-14 | `admin/delivery-dialogs.spec.ts`: open + Escape hosted-safe (`expectNoActionCall`); confirm "Turn on/off" and "last pincode" `@local-only` | split |
| A11Y-15 | `admin/delivery-areas.spec.ts` (own invented pincodes per test) | `@writes` |
| A11Y-16 | `cart/landmarks.spec.ts` (kit page h2s = ["What's in the kit"]); `admin/delivery-landmarks.spec.ts` | split |
| A11Y-17 | `cart/layout.spec.ts` targets; `*-motion` reduced-motion static text | `@cart-on @writes` |
| A11Y-18 | `cart-off.spec.ts`: product, kit, home, `/shop`, `/kits` pass `expectOutOfScopeAbsent`; `/cart` closed | `@cart-off`, hosted-safe |

## 3. The cart switch: one design for PR CI and hosted runs
`store_settings.cart_enabled` is one global row, so a run never flips it while other tests run.
1. **Global setup decides and records the state once.** Local targets: `E2E_CART_SWITCH=on` → owner SQL (host-guarded `pg-local`) sets fee ₹60, free ₹999, the fixture areas (§5) and the switch on; unset → asserts the switch is off (fail fast if a stack was left on). Hosted: reads `cart_enabled` with the service client (read-only; column missing → `off`). Writes `.auth/cart-switch.json`. Teardown re-reads it and fails "switch changed during the run" on a difference.
2. **Tests declare what they need.** Helper `requireCart('on'|'off')` (in `e2e/helpers/cart.ts`) skips when the recorded state differs; `@cart-on` / `@cart-off` tags make the intent greppable. `@local-only` cart tests that toggle global state restore it in `finally` and run serially in `exclusive`.
3. **PR CI:** the four shards are unchanged (switch off; `@cart-on` tests list and skip). One new job **`e2e-cart`** in `ci.yml`: own ephemeral stack, `E2E_CART_SWITCH=on`, `npm run test:e2e -- --grep @cart-on` (unsharded, so CLI grep is allowed and `exclusive` still runs after the parallel projects), timeout 15, `--job e2e-cart` summary and its own artifact; `ci-result` needs it. Pinned by a new `tests/unit/ci/cart-ci.test.ts`, plus a listing check that the shards ∪ `e2e-cart` cover every test and that `@cart-on @local-only` tests land in `exclusive` [Likely: CLI grep and project grep combine; the listing test proves it].
4. **Hosted dev (switch may go on later):** nothing toggles. Off: `@cart-on` hosted-safe tests skip. On: the existing "no cart" tests (§6.2) skip through `requireCart('off')`; cart-on hosted-safe tests run (header link, Add to cart visible but never pressed, `/cart` empty for anon, `/admin/delivery` GET). **Prod smoke** has no service key, so `cart-gate.spec.ts` and the changed smoke A11Y-17 assert consistency instead: either every entry point is absent, or the header Cart link and the product page's Add to cart are both present; never a stepper without Add to cart.
Rejected: toggling inside one shard (parallel workers would see both states); per-request override (test hook in production code).

## 4. Concurrency (`tests/db/cart-race.test.ts`, AC-22; ×20 held + ×20 together, (e) held only)
Invariants after every run: no `40P01`; `stock_ledger_drift()` 0 rows; inventory and ledger unchanged; ≤ 30 lines per cart unless a merge put them there; Σ quantities = expected (capped); one cart per user; no guest cart merged twice.
- (a) 20 parallel adds of one variant to one guest cart, mixed keys and repeated keys → one line, quantity = distinct keys (capped), repeats replayed; 29-line cart + 5 parallel adds of new variants → exactly 30 lines, 4 `CART_FULL`.
- (b) 20 parallel first adds by one customer → one cart, no `23505`.
- (c) one guest cart merged by 2 sessions of one customer and by 2 customers, mixed with guest and account adds → merged exactly once, quantities conserved.
- (d) two guest carts sharing a `line_key` merged into one account at once → both merged, one combined line, no `23505`.
- (e) a tier save (`FOR NO KEY UPDATE` tier, `FOR SHARE` variants), a price edit, `bulk_price_apply` and `reserve_stock` each held open → `cart_add_kit`, `cart_add_product`, `cart_view` finish ≤ 500 ms and never show `wait_event_type = 'Lock'`.
**Negative controls** (`tests/fixtures/db/`, each must fail at least once in 20, else the harness reports "not overlapping"): (a) `cart-add-no-cart-lock.sql` (no cart touch) → 31 lines or a double-added repeated key; (b) `cart-open-plain-insert.sql` (no `on conflict`) → `23505`; (c) `cart-merge-no-guest-lock.sql` (no `for update`, no re-check) → a guest cart merged twice (quantity doubled); (d) `cart-merge-no-account-lock.sql` → `23505` on `cart_lines_cart_line_key`; (e) `cart-add-kit-share-lock.sql` (takes `FOR SHARE` on tier and variants) → waits on the held price edit (proves the wait probe works). Users `e2e-dbm-<run>-cart-<n>@sannidhi.test`; rows `TST-CR-<RUN>-…`.
Red for the right reason: 46–52 fail on missing objects; the AC-9 example fails against a reference that checks lines one by one; AC-10 fails against `>` instead of `≥`; U row 21 fails against a header that throws on `PGRST202`.

## 5. Fixtures (invented only)
- **No `seed.sql` change** (keeps 17/45 and `seed-fixture.test.ts` untouched). Cart tests use the 02/04a fixture catalogue read-only (a cart holds no stock): AC-9 example = fixture `SAM-KUM-100G` (70 on hand) + kit A Standard (Kumkum included + extra) [Certain: seed.sql l. 157, 294, 411–416].
- `tests/fixtures/cart.ts`: limits (30/99/10/200), fee 6 000 / free 99 900 paise, areas `699901` "Testnagar" (+ invented Tamil), `699902`, `699903` on, `699904` off (6999xx: invented, not a Chennai pincode) [Uncertain whether India Post uses 6999xx; no address is attached].
- `seedCartScenario(runId)` (owner, `pg-local`): own **active** category `e2e5a-<worker>-<rand>` (`sort_order ≥ 9000`; must be visible to be added) with SKUs `E2E5A-…` for the rows a test mutates (price change, deactivation, stock to 0, 60-char names, 30 lines); own pincodes per test for admin paste.
- Signed-in cart tests use per-worker customers `e2e-cart-<n>@sannidhi.test` (local stacks only, created like `grantTargetUser`, cart emptied in `beforeEach`), never the shared fixture customer (its account cart would be shared by parallel workers).
- pgTAP: users via `tests.create_user('p5x-…')`; 10 000 guest carts inserted directly inside the file's transaction; idle carts inserted with an old `updated_at` (the trigger fires on UPDATE only). Perf: `perf-cart-*` (3 × 40-line kits on `VOL-` variants, a 30-line cart, a guest secret).

## 6. Existing approved tests that change (each needs Raja's OK, logged before the edit)
Checked against the files on 2026-12-24.
### 6.1 Changes now (PR CI cannot pass, or loses coverage, without them)
1. `supabase/tests/19_api_grants.test.sql` [Certain]: three `p19_tables` rows after l. 52 and nine `p19_functions` rows exactly as Part A §4.3; l. 21 `plan(78)` → `plan(90)`; comments l. 146 "(15)" → "(18)", l. 166 "(46)" → "(55)". Reason: the file's own contract.
2. `supabase/tests/05_functions.test.sql` l. 45–47 [Certain]: the eight anon-executable `cart_*` functions join the allow-list and its description; `plan(28)` unchanged.
3. `supabase/tests/37_kits_schema.test.sql` l. 44–46 [Certain]: `columns_are('store_settings', …)` gains `cart_enabled`, `delivery_fee_paise`, `free_delivery_min_paise`.
4. `tests/unit/supabase/migration-04a-scope.test.ts` [Certain]: l. 194 "last file" → "04a exists and every later file sorts after `20261225000100`"; l. 210–213 migrations = frozen ∪ 04a ∪ files newer than 04a. The 04a file stays pinned by P1 (equals 04a spec) and by `migration-05a-scope` (sha256).
5. `tests/unit/fixtures/growth-guard.test.ts` l. 72–94 + fixture `tests/fixtures/growth-guard.ts` l. 17–26 [Certain]: `CART_GUARDED_TABLES = delivery_areas, carts, cart_lines` join `HOSTED_GUARDED_TABLES`; `all` gains their counts; "fifteen" → "eighteen"; fail-closed length + `CART_TABLES.length`.
6. `tests/unit/lib/permissions.test.ts` [Certain: `Record<AdminSection,…>` fails typecheck]: l. 27–37 `delivery: [SA]` after `kits`; titles l. 42 and l. 85 "eight" → "nine".
7. `e2e/helpers/role-matrix.ts` l. 22–31 (row `/admin/delivery` ✓/403×5/403/→ sign-in), l. 42–51 (`SECTION_OF` type + entry), l. 92 (`9 * 7 + 3 * 7 // 84`) [Certain these need editing; they do **not** fail without it: the nav check ignores unknown items, so the new page would go untested].
8. `e2e/admin/role-matrix.spec.ts` l. 34 title "77" → "84", l. 41 `toHaveLength(8)` → `9` [Certain; not in Part A or B].
9. `e2e/admin/admin-shell.spec.ts` l. 12 `LIVE_03A` gains `/admin/delivery`; l. 60 title "8" → "9" [Certain].
10. `tests/unit/ci/workflows.test.ts` l. 4 (contract), l. 99–100 (job list), l. 279–283 (`ci-result` needs) gain `e2e-cart` [Certain, if §3 is approved].
Unchanged, with builder contracts: `main-nav-offerings.test.tsx` P4 (l. 194–201: header cart read must not use `createPublicClient`, must fail soft when `cookies()` throws); `sign-in-actions` / `confirm-route` (merge only with the cookie, which they never set); `product-details`, `kit-details`, `kit-price-block`, `kit-contents`, card tests (new components/props only); `messages-kits.test.ts`; `errors-kits.test.ts`; `database-types-04a.test.ts` (column lists are inclusive); `kits-no-stock-leak.spec.ts` (Add-to-cart forms carry slugs/SKUs, never kit or tier ids); `migration-grants`, `kits-ci`, `apply-dev-migrations` (04a row-count filter already handles new tables); `e2e-shards.test.ts`; `01`, `07`, `13`, `44` (policy list limited to kit tables) [Certain by reading; Likely at runtime].

### 6.2 Changes when the switch goes on in dev (same approval round as Part A D5)
Each gains `requireCart('off')` + `@cart-off`; none is weakened while off.
| File | Lines | Why |
|---|---|---|
| `e2e/helpers/catalogue.ts` `expectOutOfScopeAbsent` | 68–79 | /add to cart/, /\bcart\b/, any spinbutton; callers below |
| `e2e/catalogue/out-of-scope.spec.ts` | 20, 26 | header Cart, product page |
| `e2e/smoke/smoke.spec.ts` | 194, 213 | becomes the consistency form (§3.4), also for prod at R2 |
| `e2e/catalogue/kits.spec.ts` | 73, 166; **97–99** | header Cart, Add to cart; "Optional extras" h2 hidden (Part B D2) |
| `e2e/catalogue/poojas.spec.ts` | 113, **161** | header Cart (161 missing from Part B) |
| `e2e/a11y/kits-chooser.spec.ts` | 87–101, **104–114** | D2 hides the extras region |
| `e2e/catalogue/kits-no-js.spec.ts` | **48** | D2 |
| `e2e/a11y/kits-motion.spec.ts` | **85–91** | D2 |
| `e2e/a11y/kits-landmarks.spec.ts` | **60–62** | D2 h2 order |
Bold = missing from Part A §7 item 8 and Part B §12. `kits-home-nav.spec.ts` l. 80–84 keeps passing (D1: no card buttons; the header link is outside `main`) [Likely]. Before turning it on, one manual `workflow_dispatch` of a throwaway-stack run with `E2E_CART_SWITCH=on` and no grep lists any break this table missed.

## 7. Hosted e2e job and the health limit
**Facts** [Certain, run 51506405067]: e2e step 04:08:57–04:32:00 (23 min, 2 workers); hosted-checks' health step ran 04:09:06–04:09:21, i.e. during e2e global setup and the first tests on the same deployment.
**Parallel job shards are unsafe with today's fixture users** [Certain from code]: teardown signs every fixture user out with `scope: 'global'` (`admin-client.ts` l. 147–154), so the first shard to finish kills the others' sessions; `withUserLock` is a file lock in `.auth/` of one runner, and a new magic link overwrites the previous one, so two runners signing in the same user race. Per-shard user sets would fix it but add users to dev (Raja OK) and change `users.ts`.
**Proposal (CI hotfix PR, before 05a's build; not 05a scope):**
- One `e2e-hosted` job, **4 workers** (`E2E_WORKERS` env read by `playwright.config.ts`; today `workers: CI ? 2`). Locks, setup, teardown and the growth guard stay single. Expected ≈ 12–14 min [Likely: the run is network-bound, US runner → `bom1`; public repo runners have 4 vCPU]. Timeout stays 30. Watch Supabase's token-verification rate limit (sign-ins per 5 min) [Uncertain].
- `e2e-hosted` `needs: hosted-checks` with `if: always() && (inputs.target || 'dev') != 'prod'` so latency is measured on an idle deployment (+≈ 1 min wall). More workers without this would make the health p95 worse.
- Measure, don't loosen: each timed call also records `time_connect`, `time_appconnect`, `time_starttransfer` (with `time_total` last, so `hosted-latency.test.ts`'s stand-in curl still parses) and `x-vercel-id`; builder adds `Server-Timing: db;dur=` to `/api/v1/health`. Then decide whether the cost is TLS to a US edge, edge → Mumbai, cold start or the DB probe.
- Approved tests changed: **none** [Likely: no test pins hosted workers or `e2e-hosted.needs`; zero-growth, evidence-name and redaction assertions hold]. New `tests/unit/ci/hosted-e2e.test.ts` pins the workers env, the ordering and the timing fields.
- Fallback if Raja wants 2 job shards: per-shard users `e2e-<role>-s<k>@sannidhi.test`, teardown revokes only its set, grep via `E2E_GREP_INVERT` (CLI grep is refused with `--shard`); changes `workflows.test.ts` l. 548–561 (`--job e2e-hosted` and artifact name exact) and `users.test.ts`; ≈ 12–13 min per shard.

## 8. Cost estimate
PR CI: `e2e-cart` ≈ 2 min setup + 5–6 min tests (≈ 160 runs at both viewports) ≈ 8 runner-min; shards +≈ 1 (cart-off and admin delivery tests); db +≈ 2 (7 pgTAP files ≈ 450 assertions, DBM 5 × 40 + 5 controls × 20); unit +≈ 0.5 (≈ 25 files); perf +≈ 1.5 when it runs. Total ≈ +13 runner-min; wall ≈ +1 min (`e2e-cart` runs beside the 6–7 min shards) [Likely]. Hosted nightly: +≈ 1.5 min at 2 workers (≈ 0.8 at 4) now; +≈ 1 min once the switch is on.

## 9. Gaps and contradictions — settled 2026-12-24 in Parts A and B
All 14 are fixed as proposed, with these choices: G2 `variant_id` (visible lines only) and `extra_skus`; G3 `counted_item_count`; G5 the state is dropped; G8 a no-JS add goes to `/cart`, a refusal returns with `?cart=<code>`; G14 no actor name.
- **G1** AC-9 "a single kit line of quantity 1 has the same status as its tier" is false for extras (they change a line's low/out status; the tier ignores extras) and for an inactive included item (cart `unavailable`, kit page `out_of_stock`). → "…a kit line of quantity 1 with no extras has its tier's kit-page status, except that an inactive included item makes it `unavailable`."
- **G2** Part B §5.3 Undo and §6 "Remove" re-add a line, but `cart_view` returns no variant id (product) and no extra SKUs (kit), and AC-11 forbids row ids. → Part A: product block returns `sku` (already) and a new `cart_add_product` path by SKU, or AC-11 allows the variant id while visible (already public in `VariantDto`); kit block returns `extra_skus` while the kit is active. Part B: copy for an Undo that is refused.
- **G3** Part B §7 "Items ({n})" = counted items; `cart_view` has only `item_count` over all lines. → add `counted_item_count` to `cart_view` (FR-6), or Part B uses `item_count`.
- **G4** AC-6 "changes nothing": a replay still touches `carts.updated_at`; a key naming another line returns `line_id` null. → "changes no line, quantity or price".
- **G5** Part B §7 "We no longer deliver to {pincode}" cannot be told from "never delivered" (`not_delivered` for both). → `pincode_status 'switched_off'` when an inactive row exists, or Part B drops that state.
- **G6** AC-1 "every write raises `CART_DISABLED`": `cart_set_pincode` raises `INVALID_PINCODE` first. → "with valid arguments".
- **G7** AC-3 / AC-17: a customer's UPDATE of `delivery_areas` affects 0 rows (RLS `using`), not `42501`. → "insert `42501`, update 0 rows". Paste rules are silent on blank lines and duplicate pincodes with different names. → "blank lines ignored; a repeated pincode keeps its first name".
- **G8** Part B §2 no-JS "AddedPanel from a one-shot server message" has no mechanism in Part A (flash needs JS, Part B §8). → FR-2: no-JS posts redirect with a server-read one-shot message.
- **G9** AC-20 cap is soft under races (Part A §9); tests assert it sequentially only. AC-22 (e) "never wait" → "finish ≤ 500 ms with no lock wait" (04a (g)).
- **G10** A11Y-8 "forced-colors screenshot distinguishes them" → "each state carries text and an icon under forced colors" (pixels are not compared, 04a precedent).
- **G11** AC-16 "after sign-out the browser has no cart" is false when a merge failed or the cart was off at sign-in (cookie kept). → add "unless the guest cookie was kept".
- **G12** AC-23 measurement point unstated. → "`explain analyze` Execution Time, 04a method".
- **G13** Part A §7 does not state the hosted consequence of adding the three tables to the guard (04a T1): from merge until Raja applies `20261226000100` the whole hosted e2e job fails in global setup. Recommend the same: apply promptly.
- **G14** Part B §10.1 ConflictAlert "{actor} turned the cart on" needs an actor; `getDeliverySettings` returns none. → return `updated_by` email (SA reads profiles) or drop the actor.
- Untestable as written: "never logged" (AC-14) is proved only for our code (static scan); PostgREST/Supabase logs are outside the repo.

---
#### tester · 05a Part C · 2026-12-24
- **Read:** CLAUDE.md, architecture.md, roadmap.md, 05a intent.md, part-a.md, part-b.md, 04a spec Part C; ci.yml, regression.yml, playwright.config.ts; e2e global setup/teardown, helpers (auth, catalogue, role-matrix); fixtures (growth-guard, users, admin-client); every test in Part A §7 and Part B §12; workflow-pinning unit tests; seed.sql. `gh api` (read-only): job timings of regression run 51506405067 and recent CI runs.
- **Produced:** `sdlc/features/05a-cart/part-c.md` (this file). No tests, config, commits or hosted changes.
- **Results:** every AC and A11Y row mapped; switch design (§3); races with five negative controls (§4); exact approved-test changes, now (10) and when the switch goes on (9 files, 6 missing from Parts A/B); hosted CI proposal (§7); 14 gaps.
- **State:** draft for the spec gate.
- **Assumptions / open issues:** [Certain] parallel hosted job shards break on global sign-out and per-runner sign-in locks; health was measured during e2e load. [Likely] 4 hosted workers ≈ 12–14 min; CLI `--grep @cart-on` and project grep combine; hosted reads never create carts. [Uncertain] Supabase verification rate limit at 4 workers; 6999xx pincodes unallocated.
- **Next:** Raja: approve §6.1 changes, the `e2e-cart` job (§3) and the hosted hotfix (§7); architect/designer fix G1–G14; planner writes plan.md; tester writes the tests first.
