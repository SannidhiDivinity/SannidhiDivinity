# Spec: Poojas and ready-made kits (04a)
Intent: ./intent.md (approved 2026-12-23) · Status: approved (Raja, 2026-12-23 20:22 UTC, S1–S9 as recommended, including the six test changes of Part C §6 and the architecture rows of Part A §8) · Date: 2026-12-23
Parts: §0 decisions (this page) · A technical (architect) · B screens (designer) · C tests (tester). Where parts differ, AC text wins, then Part B copy.
Not built: nothing in this document exists in the code yet. The database design was run on a throwaway PostgreSQL 16; CI on PostgreSQL 17 is still to come.

## §0 Decisions for Raja (approved 2026-12-23 as recommended)
| # | Decision | Recommended | Alternative and its cost |
|---|---|---|---|
| S1 | A product's MRP drops, so a kit's price is now above the MRP total of its items | Stop selling that tier (shows "Out of stock") and list it first in the price check. The product edit always goes through. | Keep selling and only flag it: customers could be charged above MRP |
| S2 | Admin switches off the tier shown first | The next active tier takes over. Switching off the last active tier also hides the kit. The dialog says so first. | Refuse until admin picks another tier: one more step |
| S3 | Rounding of calculated prices | Nearest whole rupee, but never above the items total (items ₹49.50 → kit ₹49) | Always half up: a kit can cost up to ₹0.50 more than its items |
| S4 | Prices on the kit page | Show the kit price and what the customer saves; show single prices for optional extras only | Show every item's price: open, but long, and invites price haggling per item |
| S5 | Read-only kit and pooja API for a future app | Build now, with the storefront | Leave to 05: slightly less work now |
| S6 | Recipe limits | 40 lines per tier (included plus extras), quantity 1–999 | Higher limits break the 50-line stock reservation call |
| S7 | Six approved tests change, because kits stop being "Coming soon" and new tables and functions join pinned lists | Approve; each is listed with its reason in Part C §6 | None: without them CI cannot pass |
| S8 | Architecture additions: one Postgres function for all kit prices and stock status; a one-row `store_settings` table (kit discount limit now, hold times in 05/06); the other rows in Part A §8 | Approve | Separate settings per feature: more tables |
| S9 | Nightly tests on dev fail between the merge and the dev database update | Accept, and update dev the same day with Raja's OK | Skip the check until the tables exist: a real problem could go unnoticed |

UX choices adopted from Part B §18: new tiers start inactive and can be activated together with the kit; each out-of-stock item is marked on the kit page; recipes can be copied between tiers of one kit, not between kits; no alt text for kit images (contents are listed as text); if the first tier is out of stock the page opens on one that is in stock; no reordering of recipe lines.

## Problems found and fixed while merging the parts
| Problem | Fix |
|---|---|
| A kit would be listed "Out of stock" when only its first tier was out | The list looks at every active tier and shows the lowest in-stock price |
| After the first tier was switched off on a hidden kit, the kit could not be activated again | Activating any tier takes over from an inactive first tier |
| "From ₹X" could appear when no dearer tier existed | "From" only when some tier costs more than the price shown |
| Items hidden from the shop leaked their SKU and price through a kit | Only name, label and quantity are shown |
| The dev database workflow rejects any migration that adds a table | Its row-count check compares only tables that existed before |
| The site header could break on dev before the migration is applied | Any error there means "no kits yet" and the page still loads |
| Cacheable kit API responses could carry a session cookie | The session refresh skips those routes |
| Discount limit was a decimal in one part and a whole number in another | One decimal, 0.1–90 |

---
# Part A — Technical (architect)
Feature: 04a-poojas-kits · Author: Claude (architect) for Raja · Status: approved with the spec · Date: 2026-12-23
Inputs: intent.md (approved 2026-12-23, Q1–Q4 option (a)), the shared contract (since deleted), Part B (designer draft, read 2026-12-23 and reconciled below), architecture.md, REVIEW.md, every migration to `20261224000200`, `src/server/services/*`, `src/lib/validation/*`, `src/server/http/errors.ts`, `src/lib/auth/permissions.ts`, 03b spec Part A (format).
Locks: needs the **schema lock** and the **architecture lock** (roadmap: both free) [Certain]. The planner claims them before build.
Principals as 02/03a: **anon**, **customer** (signed in, no role), **SA** store_admin, **IO** inventory_operator, **FO**, **PC**, **PR**, **service_role**. Money: integer paise in Postgres and services, rupees in the UI. All write ACs are `@writes` (throwaway stacks only).
Decisions for Raja are D1–D8 in §12 (conflicts in §11); every AC below already implements the recommendation. Validation of the SQL: §4.6.

## 1. User stories & acceptance criteria

### US-1 Pooja types and poojas (SA)
- **AC-1 Pooja types.** Given SA on `/admin/kits/types`, when they add a type (name 1–40, Tamil name optional 1–40, slug, display order), then a `pooja_types` row is created **inactive** (Part B §13), id = `idFromKey(userId, key)` (03a FR-4 replay rules). Edit uses the 03a `updated_at` token (stale → `CONFLICT`). Activate / deactivate are audited (`pooja_type.activated|deactivated`). Types are never deleted.
- **AC-2 Poojas.** Given SA on `/admin/kits/poojas/new`, when they save name (1–120), Tamil name, slug, optional type, description (≤ 2,000), display order, then a `poojas` row is created **inactive**; edit with token; one optional image at `poojas/<poojaId>/<imageId>.<ext>` in the `product-images` bucket (03a category single-image flow; the database refuses a path naming another row: `IMAGE_PATH_MISMATCH`). Activation has no prerequisite (06 reuses poojas; a pooja without kits shows "Kits coming soon", Part B §5). Activation changes are audited. Never deleted.

### US-2 Kits, tiers and recipes (SA)
- **AC-3 Kits.** Given SA on `/admin/kits/new`, when they save name (1–120), Tamil name, slug, optional pooja (active or not), description (≤ 2,000), display order, then a `kits` row is created **inactive** (`NEW_ROW_INACTIVE` for any other attempt). Edit with token. One optional image at `kits/<kitId>/<imageId>.<ext>`. The kit row holds `default_tier_id` ("Shown first") and `popular_tier_id` ("Popular"); both must name a tier of the same kit (composite FK). Changes to `is_active`, `default_tier_id`, `popular_tier_id` and `pooja_id` are audited (`kit.activated|deactivated|updated`, `{old, new}`).
- **AC-4 One save per tier.** Given SA on the tier editor, when they press Save, then `save_kit_tier` writes the tier details (name 1–40, Tamil name, slug unique within the kit, description ≤ 80, display order, Popular), its pricing and its **whole recipe** in one transaction: existing lines are deleted and the submitted lines inserted in the submitted order (contract). A new tier's id is `idFromKey(userId, key)` and it starts **inactive**. Recipe rules: 0–40 lines per tier counting included items and optional extras; quantity 1–999 per line; a variant at most once per role, so the same variant may be both included and an optional extra; inactive variants and variants of inactive products may be added (kits are built before launch; the tier shows out of stock, AC-17). Bad lines → `VALIDATION_FAILED` field `lines` (`KIT_LINES_INVALID`); an unknown variant → `VARIANT_UNAVAILABLE`.
- **AC-5 Replays and conflicts.** Re-submitting the same values (double click, retry after a lost response, with or without a token) writes nothing, writes no audit and returns `replayed = true`. A create retry with other values → `IDEMPOTENCY_CONFLICT`. An edit whose token (`kit_tiers.updated_at` as read) is stale and whose values differ → `CONFLICT` with `details.updatedAt` (Part B ConflictAlert; "Save my version" resubmits with that token). Any tier write, including activation, moves the token.
- **AC-6 Pricing modes (Raja 2026-12-20).** *Fixed:* whole rupees, ₹1–₹10,00,000. *Calculated:* items total less an optional discount: none; percent 0.1–90 with one decimal (stored as basis points); or amount ₹1–₹1,00,000 whole rupees (stored as paise). The calculated price is rounded **once**, to the nearest whole rupee, halves up (03b rule), and **never above the items total**: when rounding up would pass the items total it rounds down instead (D3). Below ₹0 counts as ₹0. Examples (Part C uses these): ₹399 − 10 % = ₹359.10 → **₹359**; ₹45 − 10 % = ₹40.50 → **₹41**; items ₹49.50, no discount → **₹49** (not ₹50); ₹49.49 − 0.1 % = ₹49.4405 → **₹49**; ₹519 − ₹100 → **₹419**; ₹40 − ₹50 → ₹0 (refused on save, AC-7). Only Postgres computes a kit price (`private.kit_price`); TypeScript never does.
- **AC-7 Save-time price rules.** When the saved recipe has at least one included item: a price above the **MRP total** of the included items (Σ MRP × qty) is refused with `KIT_PRICE_ABOVE_MRP` (409, field `fixedPrice`, `details = { pricePaise, mrpTotalPaise }`; only reachable in fixed mode, because a calculated price is ≤ items total ≤ MRP total); a price under ₹1 is refused with `VALIDATION_FAILED` (`KIT_PRICE_TOO_LOW`; field as §3). Nothing is written. An **inactive** tier may be saved with no included item (a draft); an **active** tier may not (`KIT_TIER_NEEDS_ITEM`, 409).
- **AC-8 Prices the admin saw.** Each submitted line carries the price and MRP the editor showed. `save_kit_tier` locks the variants `FOR SHARE` in id order, then compares: any difference → `CONFLICT` (`PRICES_CHANGED`, `details.variantIds`), nothing written, the page re-runs the preview. While a save holds those locks a concurrent product price edit waits (milliseconds) and then succeeds; product edits are **never refused** because of kits (intent rule).
- **AC-9 Popular.** At most one tier per kit is "Popular", held in `kits.popular_tier_id` and set from the tier form (`p_is_popular`): ticking it on one tier removes it from the other in the same transaction (Part B §10.1). The storefront shows it only on an active tier.
- **AC-10 Default tier and activation (D1).** (a) A tier can be activated only with ≥ 1 included item, a price ≥ ₹1 and a price ≤ its MRP total (`KIT_TIER_NEEDS_ITEM`, `KIT_PRICE_TOO_LOW`, `KIT_PRICE_ABOVE_MRP`). (b) Activating a tier makes it the default when the kit has no default or its default is inactive. (c) A kit can be activated only when its default tier is active (`KIT_NEEDS_ACTIVE_TIER`, 409); changing the default of an active kit needs an active tier. (d) Deactivating the default tier hands "Shown first" to the first other active tier in display order; if none is left, an active kit is deactivated in the same transaction. Both are audited, and Part B §10.5 warns before confirming. The return value names the new default and the kit's state. (e) Rules (a), (c) and "never deactivate the default of an active kit" are triggers, so they hold for every caller, including `postgres` seeds. (f) Kit activation and tier changes serialise on the kit row (§3 Concurrency): a concurrent activation and deactivation can never leave an active kit without an active default.
- **AC-11 Live price check.** `admin_kit_tier_preview` takes the unsaved pricing and lines and returns items total, MRP total, price, saving, discount (basis points), price-check status, kits available and stock status, computed by the **same** function as saved tiers (`private.kit_tier_quotes` with a draft), so preview and save never disagree. It writes nothing; SA only.
- **AC-12 Audit.** `kit_tier.created` / `kit_tier.updated` (written by `save_kit_tier`, one entry per save that changes something): `details = { source, kit_id, changes: {field: {old, new}} for pricing_mode, fixed_price_paise, discount_type, discount_value, slug, name; lines: {old: [...], new: [...]} when the recipe changed (so removals stay visible); quote: {price_paise, items_total_paise, mrp_total_paise, price_check} }`. `kit_tier.activated|deactivated`, `kit.*`, `pooja.*`, `pooja_type.*`, `store_setting.updated` come from one trigger function (03a source rule: `app` / JWT role / `database`). Description and name-only edits of kits and poojas are not audited (03a precedent). Audit rows are append-only (01).

### US-3 Price check (intent Q2 (a); never called "margin")
- **AC-13 Status.** Per tier with ≥ 1 included item, the first match in this order: `above_mrp_total` (price > MRP total) · `above_items_total` (price > items total) · `discount_over_limit` ((items total − price) × 10,000 > limit_bp × items total, integer maths; exactly at the limit is `ok`) · `ok`. A tier with no included item has status **null** ("not priced yet"; Part B "Add an included item…"). `discount_bp` is signed: negative when the kit costs more than its items. The limit is one store-wide setting, `store_settings.kit_discount_warn_bp`, default **1500** (15 %), editable by SA on `/admin/kits/price-check` (0.1–90 %, one decimal; token; audited).
- **AC-14 Drift.** Product price or MRP edits (03a single edit, 03b bulk) are never blocked. A calculated tier follows them on the next read (storefront HTML at once; `/api/v1` within the 60 s cache). A fixed tier keeps its price and can drift into any status. A tier whose price is above its MRP total is shown **out of stock** on the storefront until fixed (D2) and listed in the price check.
- **AC-15 List (intent metric 3).** `admin_kit_price_check(p_status, limit, offset)` returns exactly the tiers whose status is not `ok` and not null — inactive kits and tiers included, with flags — ordered: active kit and tier first, then `above_mrp_total`, `above_items_total`, `discount_over_limit`, then kit name and display order; each row has price, items total, MRP total, discount and the current limit. No other tier appears.
- **AC-16 "Used in kits" warning.** `admin_kit_usage(variant_ids[])` lists, per variant, every kit tier line using it (kit, tier, active flags, role, pricing mode). Served to: the 03a product page (all its variant ids, one call), the product and variant deactivate dialogs, the variant edit form, and the 03b bulk price preview (the preview's ≤ 500 ids, one call: "These prices are used in n kits; calculated kits will follow; fixed kits may need a price check"). It warns and never blocks (Part B §14).

### US-4 Availability (intent rules; Q3 (a))
- **AC-17 Rule.** For each included line: *sellable* = variant active and product active (exactly what `reserve_stock` accepts [Certain: 02 body]); kits possible = ⌊max(on_hand − reserved, 0) ÷ qty⌋ if sellable, else 0. Tier availability = the minimum over included lines. Tier status: `out_of_stock` when availability is 0, when it has no included item, or when its price is under ₹1 or above its MRP total (D2); else `low_stock` when any included item is within its own low-stock alert (available ≤ `low_stock_threshold`, the 02 rule); else `in_stock`. Optional extras never affect the tier; each extra has its own status for its quantity. Category visibility does not matter (same as `reserve_stock`). Nothing is substituted silently.
- **AC-18 Correctness (intent metric 2).** On seeded data the status and availability equal a direct query of AC-17, including reserved stock, zero stock, an inactive variant, an inactive product, quantity > 1 and the same variant as included and optional.
- **AC-19 Never a number in public.** Public functions and DTOs carry statuses only: no `on_hand`, `reserved`, `available`, `available_kits`, threshold, staff id or `updated_by` (02 AC-13 pattern, asserted on `catalogue_kit` JSON and the four new table-returning reads).

### US-5 Storefront (customers and guests)
- **AC-20 Menu and home card.** `catalogue_offerings()` → `{ has_kits, has_poojas }` (any active kit / pooja). The "Pooja Kits" and "Poojas" nav items and the home "Pooja Kits" offerings card link only when true; otherwise they keep the "Coming soon" badge and no link, so merging 04a with no active kit changes nothing visible in R1 (intent). One call per request (React `cache`), shared by header and home. Any error, including a database without this migration, counts as `{false, false}` and is logged; the page still renders.
- **AC-21 Pooja list `/poojas`.** `catalogue_poojas(type, 24, offset)`: active poojas by display order, name; type filter chips from `catalogue_pooja_types()` (active types with ≥ 1 active pooja). A pooja whose type is inactive is listed under "All" without a type. Kit count per pooja. Bad page → 400 / last page (02 rule).
- **AC-22 Pooja page `/poojas/[slug]`.** `catalogue_pooja(slug)`: the pooja, its active type, and its active kits as cards. Unknown or inactive → 404.
- **AC-23 Kit list `/kits` and home rail.** `catalogue_kits(null, 24, offset)`: active kits, out of stock last, then display order, name; each card: the lowest price among in-stock active tiers (among all active tiers when none is in stock), `price_varies` = some active tier costs more than the shown price (the card shows "From"), the **best** tier's stock status, and the number of active tiers. A kit whose shown-first tier is out of stock while another is in stock is therefore listed as in stock. Home "Popular Pooja Kits" = `catalogue_kits(null, 4, 0)` (Part B §3: admin order, out of stock last).
- **AC-24 Kit page `/kits/[slug]`.** `catalogue_kit(slug)`: kit, visible pooja (else null: the kit stays visible without the link), active tiers in display order with price, items total, saving (> 0 only), status, `is_default`, `is_popular`, included lines and optional extras (product and variant names in English and Tamil, product slug only when the product is visible and the variant active, SKU, quantity, unit price, first image, line status; for an item not visible on the shop only its name, label, quantity and out-of-stock status are returned, with SKU, price, image and link null). The selected tier: `?tier=` when it names an active tier, else Part B §7.2's rule, applied in the service over public statuses (as 02 C7 picks a variant). Unknown or inactive kit → 404. No "Add to cart" (05). "Inclusive of all taxes".
- **AC-25 API (D5).** `GET /api/v1/kits`, `/api/v1/kits/{slug}`, `/api/v1/poojas`, `/api/v1/poojas/{slug}` return the same DTOs with the 02 headers (`s-maxage=60`, `stale-while-revalidate`); errors in the 01 shape. A calculated tier's new price appears within 60 s (intent metric 1).
- **AC-26 Unchanged storefront.** Product pages, search, listing, prices and the 02 DTOs are unchanged; kits are not in search (intent).

### US-6 Access control
- **AC-27 Pages** (server-checked: `requireRole('kits')`, SA only [Certain: `SECTION_ROLES.kits`]): every `/admin/kits/**` route → SA ✓; IO, FO, PC, PR, customer 403; anon → sign-in. The 03a/03b touch-ups (AC-16) render for SA only (IO keeps today's screens).
- **AC-28 Actions.** Every kit, tier, pooja, type, image and setting write and the preview read call `requireActionRole('write.catalogue')` first (SA only), so `ACTION_ROLES` gains no key [Certain: `action-roles.test.ts` pins the map].
- **AC-29 Database functions** (the real control):

  | Function | SA | IO / FO / PC / PR / customer | anon | service_role |
  |---|---|---|---|---|
  | `save_kit_tier`, `set_kit_tier_active`, `admin_kit_tier_preview` | ok | `42501` | `42501` (no EXECUTE) | `42501` (no EXECUTE) |
  | `admin_kits`, `admin_kit_tiers`, `admin_kit_tier_lines`, `admin_kit_price_check`, `admin_kit_usage`, `admin_kit_variant_search` | rows | 0 rows | `42501` | `42501` |
  | `catalogue_offerings`, `catalogue_pooja_types`, `catalogue_poojas`, `catalogue_pooja`, `catalogue_kits`, `catalogue_kit` | rows | rows | rows | rows |
- **AC-30 Tables.** anon has no privilege on the six new tables (`42501`). Signed-in users other than SA read 0 rows (RLS). SA may insert/update `pooja_types`, `poojas`, `kits`, update `store_settings`; nobody may insert, update or delete `kit_tiers` or `kit_tier_components` directly (no grant: only the two definer functions write); no table grants DELETE. RLS on, never FORCE.
- **AC-31 Explicit grants.** `19_api_grants` gains the six table rows and fifteen function rows of §4.3 exactly; no column-level grant; no private function executable by an API role.

### US-7 Regression and quality
- **AC-32 Must not change.** `reserve_stock`, `release_stock`, `receive_stock`, `adjust_stock`, the ledger and every 02/03a/03b function, trigger and grant are untouched (the migration only adds objects; it reuses `set_row_meta`, `set_updated_at`, `private.catalogue_insert_inactive`, `private.admin_search_like`, `private.stock_rank`, `product_visible`, `has_role` without altering them). 03a/03b flows change only by the AC-16 warning. All 01–03b tests pass, except the approved-test changes in §7.
- **AC-33 Zero growth.** Hosted runs only read kit pages and admin lists with fixture users; the six new tables join the hosted guarded tables (`HOSTED_GUARDED_TABLES`). Kit fixtures exist on dev only after Raja OKs the migration and the fixture seed.
- **AC-34 Speed** (perf job, throwaway stack: 02 volume seed ≈ 5,000 variants + 300 kits × 3 tiers × 15 lines; 5 warm-ups, 50 timed): `catalogue_kits` (24, first and last page), `catalogue_kit`, `catalogue_poojas`, `admin_kits`, `admin_kit_tiers`, `admin_kit_price_check` p95 ≤ 300 ms (intent metric 6); `save_kit_tier` with 40 lines and `admin_kit_tier_preview` p95 ≤ 150 ms; page TTFB p95 ≤ 500 ms for `/kits`, `/kits/[slug]`, `/poojas`, `/admin/kits`, the tier editor. Sandbox indication: 300 kits, `catalogue_kits` ≈ 165 ms after the merge edit, `catalogue_kit` ≈ 10 ms [Likely: PG 16, no load].
- **AC-35 Races** (two connections, ×20, then `stock_ledger_drift()` = 0 rows and no `40P01`): (a) two SAs save one tier with the same token → one succeeds, one `CONFLICT`; (b) tier save vs a product price edit on one of its variants → the save either sees the new price (`CONFLICT` if it differs from what was shown) or completes first and the edit then succeeds; (c) kit activation vs deactivation of its default tier → never an active kit whose default is inactive; (d) tier save vs `bulk_price_apply` over the same variants → no deadlock (both lock variants in id order); (e) deactivating the last two active tiers at once → never an active kit without an active default; (f) one create key submitted twice at once → one tier, one replay; (g) stock functions on the recipe's variants never wait for a tier save.
- **AC-36 Allocation (for 05 and GST, intent "things to know" 2).** `private.kit_tier_allocation(tier)` splits the tier price over its included lines in proportion to unit price × qty, flooring each share and giving the leftover paise one by one to the largest remainders (ties by line order): the shares always sum to the price exactly. Example: ₹359 over ₹120 / ₹99 / ₹180 → 10,797 / 8,908 / 16,195 paise. Shown to SA per line (`share_paise`); not public.
- **AC-37 360 px and accessibility.** Part B §17 (A11Y-n) applies; Part A adds no UI rule.
- **AC-38 Task time (manual on dev, intent metric 5).** SA builds a 3-tier, 15-item kit in ≤ 10 min; a customer reaches a kit's contents and price from home in ≤ 3 taps at 360 px. Only after Raja OKs the dev migration.

## 2. Functional requirements
- **FR-1 Layering** (03a FR-1). Pages and server actions → services → Supabase with the caller's user-scoped client (public reads: the 02 public client). No service-role key in 04a.
- **FR-2 Reads, ≤ 3 round trips per page, no N+1.** Storefront: one `catalogue_*` call per page plus `catalogue_offerings` (cached per request). Admin kit page: kit row (PostgREST, SA RLS) + `admin_kit_tiers`. Tier editor: kit row + `admin_kit_tiers` + `admin_kit_tier_lines` (copy source via `?copy=` uses the same read). Pooja and type admin lists: PostgREST selects with embedded counts (`kits(count)`, `poojas(count)`). 03a product page: + one `admin_kit_usage`.
- **FR-3 Writes = server actions** in `src/app/admin/kits/actions.ts` through the unchanged 03a `runAction('write.catalogue', …)`: create/update/activate type, pooja, kit; set default tier; save tier; activate/deactivate tier; set the discount limit; image upload/attach. Revalidate `/admin/kits` paths only (storefront pages are dynamic; `/api/v1` keeps its 60 s cache). Live preview: `previewTierAction` (read-only, same action role, debounced 500 ms by the UI).
- **FR-4 Idempotency.** Type, pooja and kit creates: 03a `createIdempotent` (id from key). Tier create: `p_tier_id = idFromKey(userId, key)`, replay handled in SQL (AC-5). Images: 03a C21 ids. After success the page renders a fresh key (03a lifecycle).
- **FR-5 Concurrency.** Kit, pooja, type, settings: 03a `updateWithToken`. Tier: token passed to `save_kit_tier` / `set_kit_tier_active`; seen prices per line (AC-8). Never merge or clamp.
- **FR-6 Money.** Rupee inputs parsed without floating point (03a `Rupees`, whole rupees here); percent "12.5" → 1250 bp (03b `toDbRule` pattern). Every kit total, price, saving, status and share comes from Postgres; the client shows the server's numbers (Part B §10.4).
- **FR-7 Error mapping.** `ADMIN_P0001` / constraint tables in `errors.ts` gain the §3 rows; the 02 `/api/v1` mapping is unchanged apart from the kit 404s.
- **FR-8 Navigation.** `nav-items.ts` becomes `mainNavItems(offerings)`; "Pooja Kits" → `/kits`, "Poojas" → `/poojas` only when the flag is true (AC-20); "Festivals", "Offers" and "Book a Prohithar" stay "Coming soon". The admin `kits` section keeps its label "Poojas & kits" and gains the Part B sub-nav.
- **FR-9 Images.** Reuse the 03a category single-image service, generalised to `kits` and `poojas` (`createSingleImageUpload` / `attachSingleImage` with an entity argument), same bucket, MIME and size rules; no Storage policy change [Certain: the bucket policies are bucket-wide for SA].
- **FR-10 Copy** under `messages.kits.*` and `messages.adminKits.*` (Part B §16), keyed by error code and field. `catalogue.home.offerings.kitsText` ("Ready-made and customisable kits…") must lose "customisable" until 04b (not pinned by any test [Certain: grep]).
- **FR-11 Contract for 05 (specified here, built in 05).** (a) *Expansion:* a cart line (tier T, kit quantity n, chosen extras) becomes reserve lines by summing per variant: each included line qty × n, plus each chosen extra's qty × its count; a variant that is both included and optional becomes **one** line (`parse_stock_lines` refuses duplicate variants [Certain]). Lines are merged per variant across the whole cart. 04a guarantees one tier has ≤ 40 distinct (variant, role) lines, so one kit always fits one `reserve_stock` call (≤ 50 lines); a cart over 50 variants or 1,000 units of one variant is 05's to solve (one definer wrapper reserving in one transaction, or a cart cap). (b) *Price:* at checkout 05 re-reads `private.kit_tier_quotes`, refuses a tier that is not sellable (status `out_of_stock`, which covers above-MRP and under-₹1 prices), freezes the price and the AC-36 allocation onto the order lines, and prices extras at variant price × qty. (c) Availability from `kit_tier_quotes` is advisory; `reserve_stock` decides.
- **FR-12 Seeds.** `supabase/seed.sql` gains an idempotent kit fixture section run as `postgres`, following Part B §17's fixture list and the 02 seed rules: fixed ids, `on conflict (id) do nothing`, tiers inserted inactive, lines inserted, then `update … set is_active = true where … and not is_active` (the guards run; a re-run changes nothing and writes no audit). It reuses existing fixture variants only (no new products, so `17_fixture_contract` is unaffected). The `above_mrp_total` fixture tier is an **inactive** tier inserted directly as `postgres`; no existing fixture price, MRP or stock changes (Part C §3.1).

## 3. Non-functional requirements
**Security**
- NFR-S1: pages `requireRole('kits')`; actions `requireActionRole('write.catalogue')` before parsing input.
- NFR-S2: every new definer function has `set search_path = ''`, schema-qualified names and an explicit `has_role('store_admin')` check (writes: `42501`; reads: 0 rows / null); revoked from `public, anon, authenticated, service_role` before its grant (decision 2026-12-22). Private helpers: no grant.
- NFR-S3: raw kit tables are SA-only (RLS) and anon-less; public reads only through the six definer functions, which never return stock numbers or staff ids (AC-19).
- NFR-S4: no new personal data; fixtures invented; admin text fields are catalogue text (02 "No customer details" hint on descriptions).
- NFR-S5: storefront kit pages render per request; `/api/v1` kits/poojas GETs are CDN-cacheable 60 s (architecture decision 2026-12-21).

**Errors** (01 shape; admin inside `ActionResult`)
| Source | Code | HTTP | Field / details |
|---|---|---|---|
| P0001 `KIT_NOT_FOUND` | NOT_FOUND | 404 | — |
| P0001 `KIT_TIER_CHANGED` | CONFLICT | 409 | `{ updatedAt }` |
| P0001 `PRICES_CHANGED` (exists, 03b) | CONFLICT | 409 | `{ variantIds }` |
| P0001 `KIT_PRICE_ABOVE_MRP` | KIT_PRICE_ABOVE_MRP | 409 | `fixedPrice`; `{ pricePaise, mrpTotalPaise }` |
| P0001 `KIT_PRICE_TOO_LOW` | VALIDATION_FAILED | 400 | `discountValue` for a ₹ or % discount; `pricingMode` when there is no discount |
| P0001 `KIT_TIER_NEEDS_ITEM` | KIT_TIER_NEEDS_ITEM | 409 | `lines` |
| P0001 `KIT_NEEDS_ACTIVE_DEFAULT_TIER`, `KIT_DEFAULT_TIER` | KIT_NEEDS_ACTIVE_TIER | 409 | — |
| P0001 `KIT_LINES_INVALID` | VALIDATION_FAILED | 400 | `lines` |
| P0001 `KIT_PRICING_INVALID`, `KIT_INPUT_INVALID` | VALIDATION_FAILED | 400 | `pricingMode` / — |
| P0001 `VARIANT_UNAVAILABLE`, `IDEMPOTENCY_CONFLICT` (exist) | as 02 | 409 | `{ variantIds }` |
| P0001 `NEW_ROW_INACTIVE`, `IMAGE_PATH_MISMATCH` (exist) | as 03a | 400 | — |
| 23505 `pooja_types_slug_key`, `poojas_slug_key`, `kits_slug_key`, `kit_tiers_kit_slug_key` | SLUG_TAKEN | 409 | `slug` |
| 23503 `kits_default_tier_fk`, `kits_popular_tier_fk` | VALIDATION_FAILED | 400 | `defaultTierId` |
| 23514 any `store_settings_`/`pooja_types_`/`poojas_`/`kits_`/`kit_tiers_`/`kit_tier_components_` check | VALIDATION_FAILED | 400 | backstop (Zod first) |
| 22023 `INVALID_PAGE`, `INVALID_QUERY` | VALIDATION_FAILED | 400 | `q` |
| 42501 | FORBIDDEN | 403 | — |
Details are parsed defensively (integers and uuids only), as 03b `pickInts` / `variantIdsFrom` do. `CATALOGUE_CONSTRAINT` (02 mapping) gains the new table prefixes so a 23505 on `/api/v1` stays `CONFLICT`.

**Performance:** AC-34. One quote function serves every read; it aggregates only the requested tiers (index `kit_tier_components_line_key` leads with `tier_id`; `kit_tier_components_variant_idx` serves the usage warning). `catalogue_kits` computes quotes for all active kits' active tiers before paging (status sorts the list); fine for about 300 kits, probably not 1,000 [Likely]; revisit with a materialised status above ~300 kits.

**Concurrency (lock order kit → tier → variants, everywhere):** `save_kit_tier` and `set_kit_tier_active` lock the `kits` row `FOR NO KEY UPDATE`, then the tier row, then variants `FOR SHARE` in id order. A direct PostgREST update of `kits` takes the same row lock before its guard reads tiers, so kit activation and tier changes serialise (sandbox-verified in both orders, §4.6). `FOR SHARE` on variants blocks a price edit (`FOR NO KEY UPDATE`) only for the save's duration; `bulk_price_apply` locks variants in id order too, so no cycle [Likely]. Stock functions take `FOR KEY SHARE` on variants only (FK), which conflicts with neither [Certain: Postgres lock matrix].

**Accessibility:** Part B. **Data:** Tamil columns on every customer-facing name (principle 5).

## 4. Data model
Schema lock: 04a. **One migration, one rollback.** New: 6 tables, 1 domain, 15 public functions, 12 private functions (8 helpers, 4 trigger functions), 19 triggers. No enum (text + CHECK, so later values need no separate migration, decision 2026-12-22). No change to any existing object. After applying locally run `npm run db:types` and commit `src/types/database.ts`.

### 4.1 Entities
| Table | Purpose | Key rules |
|---|---|---|
| `store_settings` | One row of store-wide settings (D4); 04a adds `kit_discount_warn_bp` (default 1500). 05/06 add their hold times as columns. | `singleton` unique CHECK true; SA reads/updates; audited |
| `pooja_types` | Admin-managed list (Homam, Vratam, House pooja…) | slug unique; starts inactive; never deleted |
| `poojas` | Pooja (type optional, image, Tamil name). 06 reuses it. | slug unique; starts inactive |
| `kits` | Kit, optional pooja, image; holds `default_tier_id`, `popular_tier_id` | slug unique; starts inactive; active ⇒ default tier active |
| `kit_tiers` | Tier: details + pricing (`fixed` / `calculated` with `none` / `percent` bp / `amount` paise) | `(kit_id, slug)` unique; pricing shape CHECK; starts inactive; writes only via functions |
| `kit_tier_components` | Recipe line: variant, role `included` / `optional`, qty 1–999, order | `(tier_id, variant_id, role)` unique; replaced as a whole; no `is_active`/`updated_by` (C2) |

A kit never holds stock [Certain: no stock column or function touches kit tables].

### 4.2 Migration — `supabase/migrations/20261225000100_poojas_kits.sql`
```sql
-- 04a-poojas-kits · pooja types, poojas, kits, tiers, recipe lines, store settings; one price/availability core;
-- tier save/activate; admin and public read functions; guards and audit.
-- Explicit grants (decision 2026-12-22): every new table and function is revoked from public, anon, authenticated,
-- service_role before its grants. anon gets no table privilege; public reads only via the definer read functions.
-- Rollback (manual only): supabase/rollbacks/20261225000100_poojas_kits.down.sql

-- ===== 1. tables =====
create table public.store_settings (
  id                   uuid primary key default gen_random_uuid(),
  singleton            boolean not null default true unique check (singleton),
  kit_discount_warn_bp integer not null default 1500
                       check (kit_discount_warn_bp between 10 and 9000 and kit_discount_warn_bp % 10 = 0),
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
insert into public.store_settings default values;

create domain public.kit_image_path as text
  check (value ~ '^(fixtures/[a-z0-9-]{1,60}\.svg|(poojas|kits)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$');

create table public.pooja_types (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  name_ta    text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 40),
  sort_order integer not null default 0,
  is_active  boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.poojas (
  id            uuid primary key default gen_random_uuid(),
  pooja_type_id uuid references public.pooja_types(id) on delete restrict,
  slug          text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta       text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description   text check (description is null or char_length(description) <= 2000),
  image_path    public.kit_image_path,
  sort_order    integer not null default 0,
  is_active     boolean not null default false,
  updated_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index poojas_type_idx on public.poojas (pooja_type_id);

create table public.kits (
  id              uuid primary key default gen_random_uuid(),
  pooja_id        uuid references public.poojas(id) on delete restrict,
  slug            text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta         text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description     text check (description is null or char_length(description) <= 2000),
  image_path      public.kit_image_path,
  sort_order      integer not null default 0,
  is_active       boolean not null default false,
  default_tier_id uuid,
  popular_tier_id uuid,
  updated_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index kits_pooja_idx on public.kits (pooja_id);
create index kits_listing_idx on public.kits (sort_order, name) where is_active;

create table public.kit_tiers (
  id                uuid primary key default gen_random_uuid(),
  kit_id            uuid not null references public.kits(id) on delete restrict,
  slug              text not null check (char_length(slug) <= 40 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name              text not null check (char_length(btrim(name)) between 1 and 40),
  name_ta           text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 40),
  description       text check (description is null or char_length(btrim(description)) between 1 and 80),
  sort_order        integer not null default 0,
  is_active         boolean not null default false,
  pricing_mode      text not null default 'calculated' check (pricing_mode in ('fixed', 'calculated')),
  fixed_price_paise bigint,
  discount_type     text not null default 'none' check (discount_type in ('none', 'percent', 'amount')),
  discount_value    bigint not null default 0,   -- percent: basis points; amount: paise
  updated_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint kit_tiers_kit_slug_key unique (kit_id, slug),
  constraint kit_tiers_id_kit_key unique (id, kit_id),
  constraint kit_tiers_pricing_shape check (coalesce(   -- A2: a NULL result fails (a CHECK lets NULL through)
       (pricing_mode = 'fixed' and fixed_price_paise between 100 and 100000000 and fixed_price_paise % 100 = 0
        and discount_type = 'none' and discount_value = 0)
    or (pricing_mode = 'calculated' and fixed_price_paise is null and (
            (discount_type = 'none' and discount_value = 0)
         or (discount_type = 'percent' and discount_value between 10 and 9000 and discount_value % 10 = 0)
         or (discount_type = 'amount' and discount_value between 100 and 10000000 and discount_value % 100 = 0))),
    false))
);
alter table public.kits add constraint kits_default_tier_fk
  foreign key (default_tier_id, id) references public.kit_tiers (id, kit_id);
alter table public.kits add constraint kits_popular_tier_fk
  foreign key (popular_tier_id, id) references public.kit_tiers (id, kit_id);

create table public.kit_tier_components (
  id         uuid primary key default gen_random_uuid(),
  tier_id    uuid not null references public.kit_tiers(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  role       text not null check (role in ('included', 'optional')),
  quantity   integer not null check (quantity between 1 and 999),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kit_tier_components_line_key unique (tier_id, variant_id, role)
);
create index kit_tier_components_variant_idx on public.kit_tier_components (variant_id);

-- ===== 2. row triggers: metadata, new rows inactive (03a function), image path =====
create trigger store_settings_row_meta before insert or update on public.store_settings
  for each row execute function public.set_row_meta();
create trigger pooja_types_row_meta before insert or update on public.pooja_types
  for each row execute function public.set_row_meta();
create trigger poojas_row_meta before insert or update on public.poojas
  for each row execute function public.set_row_meta();
create trigger kits_row_meta before insert or update on public.kits
  for each row execute function public.set_row_meta();
create trigger kit_tiers_row_meta before insert or update on public.kit_tiers
  for each row execute function public.set_row_meta();
create trigger kit_tier_components_set_updated_at before update on public.kit_tier_components
  for each row execute function public.set_updated_at();

create trigger pooja_types_insert_inactive before insert on public.pooja_types
  for each row execute function private.catalogue_insert_inactive();
create trigger poojas_insert_inactive before insert on public.poojas
  for each row execute function private.catalogue_insert_inactive();
create trigger kits_insert_inactive before insert on public.kits
  for each row execute function private.catalogue_insert_inactive();
create trigger kit_tiers_insert_inactive before insert on public.kit_tiers
  for each row execute function private.catalogue_insert_inactive();

create function private.kit_image_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.image_path not like 'fixtures/%'
     and (split_part(new.image_path, '/', 1) <> tg_table_name or split_part(new.image_path, '/', 2) <> new.id::text) then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger poojas_image_guard before insert or update of image_path on public.poojas
  for each row when (new.image_path is not null) execute function private.kit_image_guard();
create trigger kits_image_guard before insert or update of image_path on public.kits
  for each row when (new.image_path is not null) execute function private.kit_image_guard();

-- ===== 3. price and availability core (the only place kit money and stock maths happen) =====
-- calculated: items total less discount, rounded once to whole rupees half up; never above the items total
-- (rounding goes down instead), never below 0. fixed: the stored price.
create function private.kit_price(p_mode text, p_fixed bigint, p_discount_type text, p_discount_value bigint,
                                  p_items_total bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_mode = 'fixed' then p_fixed
    else (select (case when b.base <= 0 then 0
                       when round(b.base / 100) * 100 > p_items_total then floor(b.base / 100) * 100
                       else round(b.base / 100) * 100 end)::bigint
          from (select p_items_total::numeric - case p_discount_type
                         when 'percent' then p_items_total::numeric * p_discount_value / 10000
                         when 'amount'  then p_discount_value::numeric
                         else 0 end as base) b)
  end
$$;

-- null when the tier has no included item; otherwise the first problem in this order, else ok
create function private.kit_price_check(p_price bigint, p_items_total bigint, p_mrp_total bigint,
                                        p_included integer, p_limit_bp integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_included = 0 or p_price is null then null   -- A2: no price is "not priced yet", never ok
              when p_price > p_mrp_total then 'above_mrp_total'
              when p_price > p_items_total then 'above_items_total'
              when (p_items_total - p_price) * 10000 > p_limit_bp::bigint * p_items_total then 'discount_over_limit'
              else 'ok' end
$$;

-- 2 = cannot supply p_quantity (not sellable or short), 1 = item in its own low-stock zone, 0 = fine
create function private.kit_line_rank(p_sellable boolean, p_available integer, p_threshold integer, p_quantity integer)
returns integer language sql immutable set search_path = '' as $$
  select case when not p_sellable or p_available < p_quantity then 2
              when p_available <= p_threshold then 1 else 0 end
$$;

create function private.kit_check_pricing(p_mode text, p_fixed bigint, p_discount_type text, p_discount_value bigint)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(
       (p_mode = 'fixed' and p_fixed between 100 and 100000000 and p_fixed % 100 = 0
        and p_discount_type = 'none' and p_discount_value = 0)
    or (p_mode = 'calculated' and p_fixed is null and (
            (p_discount_type = 'none' and p_discount_value = 0)
         or (p_discount_type = 'percent' and p_discount_value between 10 and 9000 and p_discount_value % 10 = 0)
         or (p_discount_type = 'amount' and p_discount_value between 100 and 10000000 and p_discount_value % 100 = 0))),
       false) then
    raise exception 'KIT_PRICING_INVALID' using errcode = 'P0001';
  end if;
end $$;

-- recipe lines: [{variant_id, role, quantity, price_paise?, mrp_paise?}], 0..40, unique (variant, role).
-- price_paise / mrp_paise are the values the admin saw (stale check in save_kit_tier); optional.
create function private.kit_parse_lines(p_lines jsonb)
returns table (variant_id uuid, role text, quantity integer, seen_price_paise bigint, seen_mrp_paise bigint, ord integer)
language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 40 then
    raise exception 'KIT_LINES_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where case when jsonb_typeof(e) <> 'object' then true
                        else jsonb_typeof(e -> 'variant_id') is distinct from 'string'
                          or (e ->> 'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                          or coalesce(e ->> 'role', '') not in ('included', 'optional')
                          or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                          or (e ->> 'quantity') !~ '^[1-9][0-9]{0,2}$'
                          or (e ? 'price_paise' and ((e ->> 'price_paise') is null
                              or jsonb_typeof(e -> 'price_paise') <> 'number' or (e ->> 'price_paise') !~ '^[0-9]{1,12}$'))
                          or (e ? 'mrp_paise' and ((e ->> 'mrp_paise') is null
                              or jsonb_typeof(e -> 'mrp_paise') <> 'number' or (e ->> 'mrp_paise') !~ '^[0-9]{1,12}$')) end)
     or (select count(*) <> count(distinct (lower(e ->> 'variant_id'), e ->> 'role')) from jsonb_array_elements(p_lines) e) then
    raise exception 'KIT_LINES_INVALID' using errcode = 'P0001';
  end if;
  return query
    select (x.e ->> 'variant_id')::uuid, x.e ->> 'role', (x.e ->> 'quantity')::integer,
           (x.e ->> 'price_paise')::bigint, (x.e ->> 'mrp_paise')::bigint, x.o::integer
    from jsonb_array_elements(p_lines) with ordinality as x(e, o)
    order by x.o;
end $$;

-- One row per tier: totals, price, saving, price check, kits available, stock status. Stored tiers by id, or
-- one unsaved draft ({pricing_mode, fixed_price_paise, discount_type, discount_value, lines:[{variant_id, role,
-- quantity}]}) keyed by p_tier_ids[1] (or the nil uuid). Sellable = variant and product active (= reserve_stock).
-- A tier with no included item, a price under ₹1 or a price above its MRP total is out of stock (D2).
create function private.kit_tier_quotes(p_tier_ids uuid[], p_draft jsonb default null)
returns table (tier_id uuid, included_count integer, optional_count integer, items_total_paise bigint,
               mrp_total_paise bigint, price_paise bigint, saving_paise bigint, discount_bp integer,
               price_check text, available_kits integer, stock_status public.stock_status)
language plpgsql stable set search_path = '' set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  with dk as (select coalesce(p_tier_ids[1], '00000000-0000-0000-0000-000000000000'::uuid) as id),
  t as (
    select kt.id, kt.pricing_mode, kt.fixed_price_paise, kt.discount_type, kt.discount_value
    from public.kit_tiers kt where p_draft is null and kt.id = any (p_tier_ids)
    union all
    select dk.id, p_draft ->> 'pricing_mode', (p_draft ->> 'fixed_price_paise')::bigint,
           p_draft ->> 'discount_type', coalesce((p_draft ->> 'discount_value')::bigint, 0)
    from dk where p_draft is not null
  ), l as (
    select c.tier_id, c.variant_id, c.role, c.quantity
    from public.kit_tier_components c where p_draft is null and c.tier_id = any (p_tier_ids)
    union all
    select dk.id, (e ->> 'variant_id')::uuid, e ->> 'role', (e ->> 'quantity')::integer
    from dk, jsonb_array_elements(coalesce(p_draft -> 'lines', '[]'::jsonb)) e where p_draft is not null
  ), lv as (
    select l.tier_id, l.role, l.quantity, v.price_paise, v.mrp_paise,
           private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold,
                                 l.quantity) as rnk,
           case when v.is_active and p.is_active then greatest(il.on_hand - il.reserved, 0) / l.quantity else 0 end
             as kits
    from l
    join public.product_variants v on v.id = l.variant_id
    join public.products p on p.id = v.product_id
    join public.inventory_levels il on il.variant_id = v.id
  ), agg as (
    select t.id, t.pricing_mode, t.fixed_price_paise, t.discount_type, t.discount_value,
           (count(lv.role) filter (where lv.role = 'included'))::integer as inc,
           (count(lv.role) filter (where lv.role = 'optional'))::integer as opt,
           coalesce(sum(lv.price_paise * lv.quantity) filter (where lv.role = 'included'), 0)::bigint as items,
           coalesce(sum(lv.mrp_paise * lv.quantity) filter (where lv.role = 'included'), 0)::bigint as mrp,
           coalesce(max(lv.rnk) filter (where lv.role = 'included'), 2) as rnk,
           coalesce(min(lv.kits) filter (where lv.role = 'included'), 0)::integer as kits
    from t left join lv on lv.tier_id = t.id
    group by t.id, t.pricing_mode, t.fixed_price_paise, t.discount_type, t.discount_value
  ), ap as (   -- price once per tier (offset 0 keeps the planner from copying the call into each use)
    select a.*, private.kit_price(a.pricing_mode, a.fixed_price_paise, a.discount_type, a.discount_value, a.items) as price
    from agg a offset 0
  ), q as (
    select ap.*, (ap.inc = 0 or ap.price is null or ap.price < 100 or ap.price > ap.mrp) as blocked
    from ap
  )
  select q.id, q.inc, q.opt, q.items, q.mrp, q.price, greatest(q.items - q.price, 0),
         case when q.items > 0 then ((q.items - q.price) * 10000 / q.items)::integer end,
         private.kit_price_check(q.price, q.items, q.mrp, q.inc,
                                 (select s.kit_discount_warn_bp from public.store_settings s limit 1)),
         case when q.blocked then 0 else q.kits end,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[(case when q.blocked then 2 else q.rnk end) + 1]
  from q;
end $$;

-- Fixed or calculated tier price split over its included lines in proportion to price × quantity, to the exact
-- paise (largest remainder; ties by line order). For 05 order lines and GST (intent "things to know" 2).
create function private.kit_tier_allocation(p_tier_id uuid)
returns table (component_id uuid, variant_id uuid, quantity integer, line_total_paise bigint, share_paise bigint)
language sql stable set search_path = '' as $$
  with q as (select k.price_paise as price from private.kit_tier_quotes(array[p_tier_id]) k),
  l as (
    select c.id, c.variant_id, c.quantity, c.sort_order, (v.price_paise * c.quantity)::numeric as w
    from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
    where c.tier_id = p_tier_id and c.role = 'included'
  ), s as (
    select l.*, q.price, sum(l.w) over () as total from l cross join q
  ), b as (
    select s.*, floor(s.price * s.w / s.total) as base, (s.price * s.w) % s.total as rem from s
  ), r as (
    select b.*, b.price - sum(b.base) over () as left_over,
           row_number() over (order by b.rem desc, b.sort_order, b.variant_id) as rn
    from b
  )
  select r.id, r.variant_id, r.quantity, r.w::bigint, (r.base + case when r.rn <= r.left_over then 1 else 0 end)::bigint
  from r order by r.sort_order, r.variant_id
$$;

-- ===== 4. guards (every caller, including postgres) =====
create function private.kit_tiers_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_q record;
begin
  if new.is_active and not old.is_active then
    select q.included_count, q.price_paise, q.mrp_total_paise into v_q
    from private.kit_tier_quotes(array[new.id], jsonb_build_object(
           'pricing_mode', new.pricing_mode, 'fixed_price_paise', new.fixed_price_paise,
           'discount_type', new.discount_type, 'discount_value', new.discount_value,
           'lines', (select coalesce(jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'role', c.role,
                                                                 'quantity', c.quantity)), '[]'::jsonb)
                     from public.kit_tier_components c where c.tier_id = new.id))) q;
    if v_q.included_count = 0 then
      raise exception 'KIT_TIER_NEEDS_ITEM' using errcode = 'P0001';
    elsif v_q.price_paise > v_q.mrp_total_paise then
      raise exception 'KIT_PRICE_ABOVE_MRP' using errcode = 'P0001',
        detail = jsonb_build_object('price_paise', v_q.price_paise, 'mrp_total_paise', v_q.mrp_total_paise)::text;
    elsif v_q.price_paise is null or v_q.price_paise < 100 then   -- A2: no price never passes
      raise exception 'KIT_PRICE_TOO_LOW' using errcode = 'P0001';
    end if;
  elsif old.is_active and not new.is_active
        and exists (select 1 from public.kits k where k.default_tier_id = new.id and k.is_active) then
    raise exception 'KIT_DEFAULT_TIER' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger kit_tiers_guard before update of is_active on public.kit_tiers
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.kit_tiers_guard();

create function private.kits_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.default_tier_id is null
     or not exists (select 1 from public.kit_tiers t where t.id = new.default_tier_id and t.is_active) then
    raise exception 'KIT_NEEDS_ACTIVE_DEFAULT_TIER' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger kits_tier_guard before insert or update of is_active, default_tier_id on public.kits
  for each row when (new.is_active) execute function private.kits_guard();

-- ===== 5. audit (03a source rule); tier saves are audited inside save_kit_tier =====
create function private.audit_kit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_old     jsonb := to_jsonb(old);
  v_new     jsonb := to_jsonb(new);
  v_changes jsonb := '{}'::jsonb;
  v_col     text;
  v_entity  text := case tg_table_name when 'pooja_types' then 'pooja_type' when 'poojas' then 'pooja'
                                       when 'kits' then 'kit' when 'kit_tiers' then 'kit_tier'
                                       else 'store_setting' end;
begin
  foreach v_col in array tg_argv loop
    if (v_old -> v_col) is distinct from (v_new -> v_col) then
      v_changes := v_changes || jsonb_build_object(v_col, jsonb_build_object('old', v_old -> v_col, 'new', v_new -> v_col));
    end if;
  end loop;
  if v_changes = '{}'::jsonb then
    return null;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor,
          v_entity || case when not v_changes ? 'is_active' then '.updated'
                           when (v_new ->> 'is_active')::boolean then '.activated' else '.deactivated' end,
          tg_table_name, new.id,
          -- A2: strip only the absent top-level keys; changes keeps {old, new} even when one side is null
          jsonb_strip_nulls(jsonb_build_object('source', v_source, 'slug', v_new ->> 'slug', 'kit_id', v_new ->> 'kit_id'))
            || jsonb_build_object('changes', v_changes));
  return null;
end $$;
create trigger store_settings_audit after update on public.store_settings
  for each row execute function private.audit_kit_change('kit_discount_warn_bp');
create trigger pooja_types_audit after update of is_active on public.pooja_types
  for each row execute function private.audit_kit_change('is_active');
create trigger poojas_audit after update of is_active on public.poojas
  for each row execute function private.audit_kit_change('is_active');
create trigger kits_audit after update of is_active, default_tier_id, popular_tier_id, pooja_id on public.kits
  for each row execute function private.audit_kit_change('is_active', 'default_tier_id', 'popular_tier_id', 'pooja_id');
create trigger kit_tiers_audit after update of is_active on public.kit_tiers
  for each row execute function private.audit_kit_change('is_active');

-- ===== 6. writes: tier details + price + recipe in one call; tier activation =====
-- Lock order everywhere: kits row → kit_tiers row → product_variants (FOR SHARE, id order). Direct kits updates
-- (PostgREST) lock the kits row first too, so a kit activation and a tier change always serialise.
create function public.save_kit_tier(
  p_tier_id uuid, p_kit_id uuid, p_expected_updated_at timestamptz,
  p_slug text, p_name text, p_name_ta text, p_description text, p_sort_order integer, p_is_popular boolean,
  p_pricing_mode text, p_fixed_price_paise bigint, p_discount_type text, p_discount_value bigint, p_lines jsonb)
returns table (tier_id uuid, updated_at timestamptz, price_paise bigint, items_total_paise bigint,
               mrp_total_paise bigint, price_check text, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_old       public.kit_tiers;
  v_popular   uuid;
  v_found     boolean;
  v_new_lines jsonb;
  v_old_lines jsonb;
  v_ids       uuid[];
  v_bad       uuid[];
  v_changes   jsonb := '{}'::jsonb;
  v_q         record;
  v_name_ta   text := nullif(btrim(p_name_ta), '');
  v_desc      text := nullif(btrim(p_description), '');
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_tier_id is null or p_sort_order is null or p_is_popular is null then
    raise exception 'KIT_INPUT_INVALID' using errcode = 'P0001';
  end if;
  perform private.kit_check_pricing(p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', l.variant_id, 'role', l.role, 'quantity', l.quantity)
                            order by l.ord), '[]'::jsonb),
         array_agg(distinct l.variant_id)
    into v_new_lines, v_ids
  from private.kit_parse_lines(p_lines) l;

  select k.popular_tier_id into v_popular from public.kits k where k.id = p_kit_id for no key update;
  if not found then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_old from public.kit_tiers t where t.id = p_tier_id for no key update;
  v_found := found;
  if v_found and v_old.kit_id <> p_kit_id then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_found and p_expected_updated_at is not null then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_found then
    select coalesce(jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'role', c.role, 'quantity', c.quantity)
                              order by c.sort_order, c.id), '[]'::jsonb)
      into v_old_lines from public.kit_tier_components c where c.tier_id = p_tier_id;
    -- same values already stored: a retry (create or update) or a save with no change; writes nothing
    if v_old.slug = p_slug and v_old.name = btrim(p_name) and v_old.name_ta is not distinct from v_name_ta
       and v_old.description is not distinct from v_desc and v_old.sort_order = p_sort_order
       and v_old.pricing_mode = p_pricing_mode and v_old.fixed_price_paise is not distinct from p_fixed_price_paise
       and v_old.discount_type = p_discount_type and v_old.discount_value = p_discount_value
       and (v_popular is not distinct from p_tier_id) = p_is_popular and v_old_lines = v_new_lines then
      return query select q.tier_id, v_old.updated_at, q.price_paise, q.items_total_paise, q.mrp_total_paise,
                          q.price_check, true
                   from private.kit_tier_quotes(array[p_tier_id]) q;
      return;
    end if;
    if p_expected_updated_at is null then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    if v_old.updated_at <> p_expected_updated_at then
      raise exception 'KIT_TIER_CHANGED' using errcode = 'P0001',
        detail = jsonb_build_object('updated_at', v_old.updated_at)::text;
    end if;
  end if;

  -- variants: lock in id order (FOR SHARE blocks a concurrent price edit until this commits), all must exist,
  -- and every price the admin saw must still hold
  perform 1 from public.product_variants v where v.id = any (v_ids) order by v.id for share;
  select array_agg(x.id order by x.id) into v_bad
  from unnest(v_ids) as x(id) left join public.product_variants v on v.id = x.id where v.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;
  select array_agg(distinct l.variant_id order by l.variant_id) into v_bad
  from private.kit_parse_lines(p_lines) l join public.product_variants v on v.id = l.variant_id
  where (l.seen_price_paise is not null and l.seen_price_paise <> v.price_paise)
     or (l.seen_mrp_paise is not null and l.seen_mrp_paise <> v.mrp_paise);
  if v_bad is not null then
    raise exception 'PRICES_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  if v_found then
    update public.kit_tiers t
       set slug = p_slug, name = btrim(p_name), name_ta = v_name_ta, description = v_desc, sort_order = p_sort_order,
           pricing_mode = p_pricing_mode, fixed_price_paise = p_fixed_price_paise,
           discount_type = p_discount_type, discount_value = p_discount_value
     where t.id = p_tier_id;
    delete from public.kit_tier_components c where c.tier_id = p_tier_id;
  else
    insert into public.kit_tiers (id, kit_id, slug, name, name_ta, description, sort_order, is_active,
                                  pricing_mode, fixed_price_paise, discount_type, discount_value)
    values (p_tier_id, p_kit_id, p_slug, btrim(p_name), v_name_ta, v_desc, p_sort_order, false,
            p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  end if;
  insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
  select p_tier_id, l.variant_id, l.role, l.quantity, l.ord * 10 from private.kit_parse_lines(p_lines) l;
  -- "Popular": at most one tier per kit, held on the kit row (ticking it here moves it from another tier)
  if (v_popular is not distinct from p_tier_id) <> p_is_popular then
    update public.kits k set popular_tier_id = case when p_is_popular then p_tier_id end where k.id = p_kit_id;
  end if;

  select * into v_q from private.kit_tier_quotes(array[p_tier_id]) q;
  if v_q.included_count = 0 and v_found and v_old.is_active then
    raise exception 'KIT_TIER_NEEDS_ITEM' using errcode = 'P0001';
  end if;
  if v_q.included_count > 0 and v_q.price_paise > v_q.mrp_total_paise then
    raise exception 'KIT_PRICE_ABOVE_MRP' using errcode = 'P0001',
      detail = jsonb_build_object('price_paise', v_q.price_paise, 'mrp_total_paise', v_q.mrp_total_paise)::text;
  end if;
  if v_q.included_count > 0 and (v_q.price_paise is null or v_q.price_paise < 100) then
    raise exception 'KIT_PRICE_TOO_LOW' using errcode = 'P0001';
  end if;

  -- audit: changed fields {old,new}; the whole recipe before and after when it changed (removals stay visible)
  if v_found then
    select coalesce(jsonb_object_agg(f.k, jsonb_build_object('old', to_jsonb(v_old) -> f.k, 'new', n.v -> f.k)), '{}'::jsonb)
      into v_changes
    from (select to_jsonb(t) as v from public.kit_tiers t where t.id = p_tier_id) n,
         unnest(array['pricing_mode', 'fixed_price_paise', 'discount_type', 'discount_value', 'slug', 'name']) f(k)
    where (to_jsonb(v_old) -> f.k) is distinct from (n.v -> f.k);
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), case when v_found then 'kit_tier.updated' else 'kit_tier.created' end, 'kit_tiers',
          p_tier_id,
          -- A2: strip only absent keys (lines when unchanged; a draft's null price_check); changes is added after
          -- the strip so a field set to or from null keeps {old, new}
          jsonb_strip_nulls(jsonb_build_object(
            'source', case when (select auth.uid()) is not null then 'app'
                           else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end,
            'kit_id', p_kit_id,
            'lines', case when v_old_lines is distinct from v_new_lines
                          then jsonb_build_object('old', v_old_lines, 'new', v_new_lines) end,
            'quote', jsonb_build_object('price_paise', v_q.price_paise, 'items_total_paise', v_q.items_total_paise,
                                        'mrp_total_paise', v_q.mrp_total_paise, 'price_check', v_q.price_check)))
            || jsonb_build_object('changes', v_changes));

  return query select t.id, t.updated_at, v_q.price_paise, v_q.items_total_paise, v_q.mrp_total_paise,
                      v_q.price_check, false
               from public.kit_tiers t where t.id = p_tier_id;
end $$;

-- Activating a tier makes it the kit's default when the kit has none. Deactivating the default tier hands
-- "shown first" to the first other active tier (display order); when none is left, an active kit is deactivated
-- in the same transaction (audited by the kits trigger). The UI warns before either happens (Part B §10.5).
create function public.set_kit_tier_active(p_tier_id uuid, p_active boolean, p_expected_updated_at timestamptz)
returns table (tier_id uuid, is_active boolean, updated_at timestamptz, default_tier_id uuid, kit_is_active boolean,
               replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_kit public.kits;
  v_t   public.kit_tiers;
  v_next uuid;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'KIT_INPUT_INVALID' using errcode = 'P0001';
  end if;
  select * into v_t from public.kit_tiers t where t.id = p_tier_id;      -- kit_id never changes
  if not found then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_kit from public.kits k where k.id = v_t.kit_id for no key update;
  select * into v_t from public.kit_tiers t where t.id = p_tier_id for no key update;
  if v_t.is_active = p_active then
    return query select v_t.id, v_t.is_active, v_t.updated_at, v_kit.default_tier_id, v_kit.is_active, true;
    return;
  end if;
  if p_expected_updated_at is null or v_t.updated_at <> p_expected_updated_at then
    raise exception 'KIT_TIER_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('updated_at', v_t.updated_at)::text;
  end if;
  if not p_active and v_kit.default_tier_id = p_tier_id then          -- hand over first, so the guard passes
    select t.id into v_next from public.kit_tiers t
    where t.kit_id = v_kit.id and t.is_active and t.id <> p_tier_id
    order by t.sort_order, t.name, t.id limit 1;
    update public.kits k
       set default_tier_id = coalesce(v_next, k.default_tier_id), is_active = k.is_active and v_next is not null
     where k.id = v_kit.id
       and (k.default_tier_id is distinct from coalesce(v_next, k.default_tier_id) or (k.is_active and v_next is null));
  end if;
  update public.kit_tiers t set is_active = p_active where t.id = p_tier_id;   -- kit_tiers_guard decides activation
  if p_active and not exists (select 1 from public.kit_tiers d where d.id = v_kit.default_tier_id and d.is_active) then
    -- no default, or an inactive one (only possible while the kit is inactive)
    update public.kits k set default_tier_id = p_tier_id where k.id = v_kit.id;
  end if;
  return query
    select t.id, t.is_active, t.updated_at, k.default_tier_id, k.is_active, false
    from public.kit_tiers t join public.kits k on k.id = t.kit_id where t.id = p_tier_id;
end $$;

-- ===== 7. admin reads (store_admin only: 0 rows / null otherwise) =====
create function public.admin_kits(p_q text default null, p_active boolean default null, p_pooja_id uuid default null,
                                  p_without_pooja boolean default false, p_limit integer default 25,
                                  p_offset integer default 0)
returns table (kit_id uuid, slug text, name text, name_ta text, pooja_id uuid, pooja_name text, is_active boolean,
               image_path text, tier_count integer, active_tier_count integer, min_price_paise bigint,
               max_price_paise bigint, default_tier_name text, default_stock_status public.stock_status,
               attention_count integer, updated_at timestamptz, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), k as (
    select k.*, po.name as pooja_name
    from public.kits k left join public.poojas po on po.id = k.pooja_id cross join params x
    where (select public.has_role('store_admin'))
      and (p_active is null or k.is_active = p_active)
      and (p_pooja_id is null or k.pooja_id = p_pooja_id)
      and (not coalesce(p_without_pooja, false) or k.pooja_id is null)
      and (x.q is null or k.name ilike '%' || x.q || '%' escape '\' or k.name_ta ilike '%' || x.q || '%' escape '\'
           or k.slug ilike '%' || x.q || '%' escape '\')
  ), q as (
    select qq.*, t.kit_id, t.is_active as t_active
    from private.kit_tier_quotes(array(select t.id from public.kit_tiers t where t.kit_id in (select k.id from k))) qq
    join public.kit_tiers t on t.id = qq.tier_id
  )
  select k.id, k.slug, k.name, k.name_ta, k.pooja_id, k.pooja_name, k.is_active, k.image_path::text,
         (select count(*) from q where q.kit_id = k.id)::integer,
         (select count(*) from q where q.kit_id = k.id and q.t_active)::integer,
         (select min(q.price_paise) from q where q.kit_id = k.id and q.included_count > 0),
         (select max(q.price_paise) from q where q.kit_id = k.id and q.included_count > 0),
         dt.name, dq.stock_status,
         (select count(*) from q where q.kit_id = k.id and q.price_check <> 'ok')::integer,
         k.updated_at, count(*) over ()
  from k
  left join public.kit_tiers dt on dt.id = k.default_tier_id
  left join q dq on dq.tier_id = k.default_tier_id
  order by lower(k.name), k.id
  limit (select lim from params) offset (select off from params)
$$;

create function public.admin_kit_tiers(p_kit_id uuid)
returns table (tier_id uuid, slug text, name text, name_ta text, description text, sort_order integer,
               is_active boolean, is_default boolean, is_popular boolean, pricing_mode text, fixed_price_paise bigint,
               discount_type text, discount_value bigint, included_count integer, optional_count integer,
               items_total_paise bigint, mrp_total_paise bigint, price_paise bigint, saving_paise bigint,
               discount_bp integer, price_check text, available_kits integer, limiting_sku text,
               stock_status public.stock_status, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.slug, t.name, t.name_ta, t.description, t.sort_order, t.is_active,
         t.id is not distinct from k.default_tier_id, t.id is not distinct from k.popular_tier_id, t.pricing_mode,
         t.fixed_price_paise,
         t.discount_type, t.discount_value, q.included_count, q.optional_count, q.items_total_paise,
         q.mrp_total_paise, q.price_paise, q.saving_paise, q.discount_bp, q.price_check, q.available_kits,
         lim.sku, q.stock_status, t.updated_at
  from public.kits k
  join public.kit_tiers t on t.kit_id = k.id
  join private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2 where t2.kit_id = p_kit_id)) q
    on q.tier_id = t.id
  left join lateral (   -- the included item that limits availability (first in line order on a tie)
    select v.sku from public.kit_tier_components c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    join public.inventory_levels il on il.variant_id = v.id
    where c.tier_id = t.id and c.role = 'included'
    order by case when v.is_active and p.is_active then greatest(il.on_hand - il.reserved, 0) / c.quantity else -1 end,
             c.sort_order, c.id
    limit 1) lim on true
  where k.id = p_kit_id and (select public.has_role('store_admin'))
  order by t.sort_order, t.name, t.id
$$;

create function public.admin_kit_tier_lines(p_tier_id uuid)
returns table (component_id uuid, variant_id uuid, sku text, variant_label text, product_id uuid, product_name text,
               product_name_ta text, role text, quantity integer, sort_order integer, price_paise bigint,
               mrp_paise bigint, line_total_paise bigint, share_paise bigint, on_hand integer, reserved integer,
               available integer, low_stock_threshold integer, line_status public.stock_status,
               variant_is_active boolean, product_is_active boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, v.id, v.sku, v.label, p.id, p.name, p.name_ta, c.role, c.quantity, c.sort_order, v.price_paise,
         v.mrp_paise, v.price_paise * c.quantity, a.share_paise, il.on_hand, il.reserved, il.on_hand - il.reserved,
         v.low_stock_threshold,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[
           private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold, c.quantity) + 1],
         v.is_active, p.is_active
  from public.kit_tier_components c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  left join private.kit_tier_allocation(p_tier_id) a on a.component_id = c.id
  where c.tier_id = p_tier_id and (select public.has_role('store_admin'))
  order by c.sort_order, c.id
$$;

-- live price check for unsaved values: same core as everything else, writes nothing
create function public.admin_kit_tier_preview(p_tier_id uuid, p_pricing_mode text, p_fixed_price_paise bigint,
                                              p_discount_type text, p_discount_value bigint, p_lines jsonb)
returns table (included_count integer, optional_count integer, items_total_paise bigint, mrp_total_paise bigint,
               price_paise bigint, saving_paise bigint, discount_bp integer, price_check text,
               available_kits integer, stock_status public.stock_status)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_bad uuid[];
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.kit_check_pricing(p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  select array_agg(distinct l.variant_id) into v_bad
  from private.kit_parse_lines(p_lines) l left join public.product_variants v on v.id = l.variant_id
  where v.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;
  return query
    select q.included_count, q.optional_count, q.items_total_paise, q.mrp_total_paise, q.price_paise,
           q.saving_paise, q.discount_bp, q.price_check, q.available_kits, q.stock_status
    from private.kit_tier_quotes(array[p_tier_id], jsonb_build_object(
           'pricing_mode', p_pricing_mode, 'fixed_price_paise', p_fixed_price_paise,
           'discount_type', p_discount_type, 'discount_value', p_discount_value, 'lines', p_lines)) q;
end $$;

-- tiers needing attention (status ≠ ok; tiers without an included item are not listed)
create function public.admin_kit_price_check(p_status text default null, p_limit integer default 25,
                                             p_offset integer default 0)
returns table (kit_id uuid, kit_name text, kit_is_active boolean, tier_id uuid, tier_name text,
               tier_is_active boolean, pricing_mode text, price_paise bigint, items_total_paise bigint,
               mrp_total_paise bigint, discount_bp integer, price_check text, limit_bp integer, total_count bigint)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.is_active, t.id, t.name, t.is_active, t.pricing_mode, q.price_paise, q.items_total_paise,
         q.mrp_total_paise, q.discount_bp, q.price_check,
         (select s.kit_discount_warn_bp from public.store_settings s limit 1), count(*) over ()
  from private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2)) q
  join public.kit_tiers t on t.id = q.tier_id
  join public.kits k on k.id = t.kit_id
  where (select public.has_role('store_admin'))
    and q.price_check <> 'ok'
    and (p_status is null or q.price_check = p_status)
  order by (k.is_active and t.is_active) desc,
           array_position(array['above_mrp_total', 'above_items_total', 'discount_over_limit'], q.price_check),
           lower(k.name), t.sort_order, t.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;

-- "used in kits" warning for the 03a product/variant screens and the 03b bulk price preview
create function public.admin_kit_usage(p_variant_ids uuid[])
returns table (variant_id uuid, kit_id uuid, kit_name text, kit_is_active boolean, tier_id uuid, tier_name text,
               tier_is_active boolean, role text, pricing_mode text)
language sql stable security definer set search_path = '' as $$
  select c.variant_id, k.id, k.name, k.is_active, t.id, t.name, t.is_active, c.role, t.pricing_mode
  from public.kit_tier_components c
  join public.kit_tiers t on t.id = c.tier_id
  join public.kits k on k.id = t.kit_id
  where (select public.has_role('store_admin')) and c.variant_id = any (p_variant_ids)
  order by lower(k.name), k.id, t.sort_order, t.id, c.variant_id, c.role
$$;

-- recipe item search (any variant, inactive included), price and staff status; ≤ 20 rows, exact SKU first
create function public.admin_kit_variant_search(p_q text, p_limit integer default 10)
returns table (variant_id uuid, sku text, label text, label_ta text, product_id uuid, product_name text,
               product_name_ta text, price_paise bigint, mrp_paise bigint, variant_is_active boolean,
               product_is_active boolean, stock_status public.stock_status)
language sql stable security definer set search_path = '' as $$
  with x as (select private.admin_search_like(p_q) as q, upper(btrim(coalesce(p_q, ''))) as exact_sku)
  select v.id, v.sku, v.label, v.label_ta, p.id, p.name, p.name_ta, v.price_paise, v.mrp_paise, v.is_active,
         p.is_active,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[
           private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold) + 1]
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  cross join x
  where (select public.has_role('store_admin')) and x.q is not null
    and (v.sku like upper(x.q) || '%' escape '\' or p.name ilike '%' || x.q || '%' escape '\'
         or p.name_ta ilike '%' || x.q || '%' escape '\')
  order by (v.sku = x.exact_sku) desc, lower(p.name), v.sort_order, v.id
  limit least(greatest(coalesce(p_limit, 10), 1), 20)
$$;

-- ===== 8. public reads (anon, authenticated, service_role); never a stock number or staff id =====
create function private.kit_lines_json(p_tier_id uuid, p_role text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_name', p.name, 'product_name_ta', p.name_ta,
           'product_slug', case when public.product_visible(p.id) and v.is_active then p.slug end,
           'variant_label', v.label, 'variant_label_ta', v.label_ta,
           'sku', case when public.product_visible(p.id) and v.is_active then v.sku end,
           'quantity', c.quantity,
           'price_paise', case when public.product_visible(p.id) and v.is_active then v.price_paise end,
           'image_path', (select i.storage_path::text from public.product_images i
                          where i.product_id = p.id and i.is_active and v.is_active and public.product_visible(p.id)
                          order by i.sort_order, i.id limit 1),   -- A2: same visibility as slug, SKU, price (AC-24)
           'stock_status', (array['in_stock', 'low_stock', 'out_of_stock'])[
             private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold,
                                   c.quantity) + 1])
         order by c.sort_order, c.id), '[]'::jsonb)
  from public.kit_tier_components c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  where c.tier_id = p_tier_id and c.role = p_role
$$;

create function public.catalogue_offerings()
returns table (has_kits boolean, has_poojas boolean)
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kits k where k.is_active), exists (select 1 from public.poojas p where p.is_active)
$$;

create function public.catalogue_pooja_types()
returns table (slug text, name text, name_ta text, pooja_count bigint)
language sql stable security definer set search_path = '' as $$
  select t.slug, t.name, t.name_ta, count(*)
  from public.pooja_types t join public.poojas p on p.pooja_type_id = t.id and p.is_active
  where t.is_active
  group by t.id, t.slug, t.name, t.name_ta, t.sort_order
  order by t.sort_order, t.name
$$;

create function public.catalogue_poojas(p_type_slug text default null, p_limit integer default 24,
                                        p_offset integer default 0)
returns table (slug text, name text, name_ta text, type_slug text, type_name text, image_path text,
               kit_count bigint, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  return query
  select p.slug, p.name, p.name_ta, t.slug, t.name, p.image_path::text,
         (select count(*) from public.kits k where k.pooja_id = p.id and k.is_active), count(*) over ()
  from public.poojas p
  left join public.pooja_types t on t.id = p.pooja_type_id and t.is_active
  where p.is_active and (p_type_slug is null or t.slug = p_type_slug)
  order by p.sort_order, p.name, p.id
  limit p_limit offset p_offset;
end $$;

-- card price = lowest price among in-stock tiers (all active tiers when none is in stock); status = best tier status
create function public.catalogue_kits(p_pooja_slug text default null, p_limit integer default 24,
                                      p_offset integer default 0)
returns table (slug text, name text, name_ta text, pooja_slug text, pooja_name text, image_path text,
               tier_count integer, price_paise bigint, price_varies boolean,
               stock_status public.stock_status, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  return query
  with k as (
    select k.id, k.slug, k.name, k.name_ta, k.image_path, k.sort_order, po.slug as pslug, po.name as pname
    from public.kits k left join public.poojas po on po.id = k.pooja_id and po.is_active
    where k.is_active and (p_pooja_slug is null or po.slug = p_pooja_slug)
  ), t as (
    select t.id, t.kit_id from public.kit_tiers t join k on k.id = t.kit_id where t.is_active
  ), a as (
    select t.kit_id, count(*)::integer as n,
           coalesce(min(q.price_paise) filter (where q.stock_status <> 'out_of_stock'), min(q.price_paise)) as price,
           max(q.price_paise) > coalesce(min(q.price_paise) filter (where q.stock_status <> 'out_of_stock'),
                                         min(q.price_paise)) as varies, min(q.stock_status) as best  -- enum order: in, low, out
    from private.kit_tier_quotes(array(select t.id from t)) q join t on t.id = q.tier_id
    group by t.kit_id
  )
  select k.slug, k.name, k.name_ta, k.pslug, k.pname, k.image_path::text, a.n, a.price, a.varies, a.best,
         count(*) over ()
  from k join a on a.kit_id = k.id
  order by (a.best = 'out_of_stock'), k.sort_order, k.name, k.id
  limit p_limit offset p_offset;
end $$;

create function public.catalogue_kit(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', k.slug, 'name', k.name, 'name_ta', k.name_ta, 'description', k.description,
    'image_path', k.image_path,
    'pooja', (select jsonb_build_object('slug', po.slug, 'name', po.name, 'name_ta', po.name_ta)
              from public.poojas po where po.id = k.pooja_id and po.is_active),
    'tiers', (select jsonb_agg(jsonb_build_object(
                       'slug', t.slug, 'name', t.name, 'name_ta', t.name_ta, 'description', t.description,
                       'is_default', t.id is not distinct from k.default_tier_id, 'is_popular', t.id is not distinct from k.popular_tier_id,
                       'price_paise', q.price_paise, 'items_total_paise', q.items_total_paise,
                       'saving_paise', q.saving_paise, 'stock_status', q.stock_status,
                       'included', private.kit_lines_json(t.id, 'included'),
                       'optional', private.kit_lines_json(t.id, 'optional'))
                     order by t.sort_order, t.name, t.id)
              from public.kit_tiers t
              join private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2
                                                 where t2.kit_id = k.id and t2.is_active)) q on q.tier_id = t.id
              where t.kit_id = k.id and t.is_active))
  from public.kits k
  where k.slug = p_slug and k.is_active
$$;

create function public.catalogue_pooja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'name', p.name, 'name_ta', p.name_ta, 'description', p.description, 'image_path', p.image_path,
    'type', (select jsonb_build_object('slug', t.slug, 'name', t.name, 'name_ta', t.name_ta)
             from public.pooja_types t where t.id = p.pooja_type_id and t.is_active),
    'kits', (select coalesce(jsonb_agg(to_jsonb(c) - 'total_count' - 'pooja_slug' - 'pooja_name' - 'o' order by c.o), '[]'::jsonb)
             from public.catalogue_kits(p.slug, 48, 0) with ordinality as c(slug, name, name_ta, pooja_slug,
                  pooja_name, image_path, tier_count, price_paise, price_varies, stock_status, total_count, o)))
  from public.poojas p
  where p.slug = p_slug and p.is_active
$$;

-- ===== 9. privileges (explicit; anon nothing on tables) =====
revoke all on table public.store_settings, public.pooja_types, public.poojas, public.kits, public.kit_tiers,
  public.kit_tier_components from public, anon, authenticated, service_role;
grant select, update on public.store_settings to authenticated, service_role;
grant select, insert, update on public.pooja_types, public.poojas, public.kits to authenticated, service_role;
grant select on public.kit_tiers, public.kit_tier_components to authenticated, service_role;

revoke all on function
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_tiers(uuid),
  public.admin_kit_tier_lines(uuid),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb),
  public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_usage(uuid[]),
  public.admin_kit_variant_search(text, integer),
  public.catalogue_offerings(),
  public.catalogue_pooja_types(),
  public.catalogue_poojas(text, integer, integer),
  public.catalogue_kits(text, integer, integer),
  public.catalogue_kit(text),
  public.catalogue_pooja(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_tiers(uuid),
  public.admin_kit_tier_lines(uuid),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb),
  public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_usage(uuid[]),
  public.admin_kit_variant_search(text, integer)
  to authenticated;
grant execute on function
  public.catalogue_offerings(), public.catalogue_pooja_types(), public.catalogue_poojas(text, integer, integer),
  public.catalogue_kits(text, integer, integer), public.catalogue_kit(text), public.catalogue_pooja(text)
  to anon, authenticated, service_role;
revoke all on function private.kit_image_guard(), private.kit_price(text, bigint, text, bigint, bigint),
  private.kit_price_check(bigint, bigint, bigint, integer, integer),
  private.kit_line_rank(boolean, integer, integer, integer),
  private.kit_check_pricing(text, bigint, text, bigint), private.kit_parse_lines(jsonb),
  private.kit_tier_quotes(uuid[], jsonb), private.kit_tier_allocation(uuid), private.kit_tiers_guard(),
  private.kits_guard(), private.audit_kit_change(), private.kit_lines_json(uuid, text)
  from public, anon, authenticated, service_role;

-- ===== 10. RLS: raw tables store_admin only (other signed-in users 0 rows; anon has no grant) =====
alter table public.store_settings      enable row level security;
alter table public.pooja_types         enable row level security;
alter table public.poojas              enable row level security;
alter table public.kits                enable row level security;
alter table public.kit_tiers           enable row level security;
alter table public.kit_tier_components enable row level security;

create policy store_settings_select_admin on public.store_settings for select to authenticated
  using ((select public.has_role('store_admin')));
create policy store_settings_update_admin on public.store_settings for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy pooja_types_select_admin on public.pooja_types for select to authenticated
  using ((select public.has_role('store_admin')));
create policy pooja_types_insert_admin on public.pooja_types for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy pooja_types_update_admin on public.pooja_types for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy poojas_select_admin on public.poojas for select to authenticated
  using ((select public.has_role('store_admin')));
create policy poojas_insert_admin on public.poojas for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy poojas_update_admin on public.poojas for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy kits_select_admin on public.kits for select to authenticated
  using ((select public.has_role('store_admin')));
create policy kits_insert_admin on public.kits for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy kits_update_admin on public.kits for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy kit_tiers_select_admin on public.kit_tiers for select to authenticated
  using ((select public.has_role('store_admin')));
create policy kit_tier_components_select_admin on public.kit_tier_components for select to authenticated
  using ((select public.has_role('store_admin')));
-- no insert/update/delete policies on kit_tiers / kit_tier_components: only save_kit_tier and set_kit_tier_active write
```
Notes for the builder:
- The rollback refuses while kit, pooja or type rows exist (no silent data loss); audit entries stay (append-only).
- `private.kit_tier_quotes` is the **only** kit money/stock aggregation; `kit_price`, `kit_price_check` and `kit_line_rank` are the only formulas. Admin reads, public reads, the price-check list, the activation guard, the save rules and the preview all call it (AC-11). Do not re-derive any of it in TypeScript or another SQL function.
- Trigger names are ordered on purpose: `kits_insert_inactive` fires before `kits_tier_guard` (alphabetical), so an app caller inserting an active kit gets `NEW_ROW_INACTIVE`, not a tier error.
- `set_kit_tier_active` moves the default **before** deactivating the tier, so the `kit_tiers_guard` backstop passes; a direct `update kit_tiers` as `postgres` on an active kit's default still fails (`KIT_DEFAULT_TIER`).
- `save_kit_tier` compares the stored state with the submission before the token, so a retry after success is a replay, never a false `CONFLICT` (03b AC-4 ordering).
- Grants are explicit; the domain `kit_image_path` keeps the default USAGE like `catalogue_image_path` (02).
- Kit fixture image paths use `fixtures/<name>.svg` (existing committed placeholders), so no Storage in CI.

### 4.3 Grant matrix added to `19_api_grants` (exact)
Tables: `store_settings` → authenticated, service_role: SELECT, UPDATE · `pooja_types`, `poojas`, `kits` → authenticated, service_role: SELECT, INSERT, UPDATE · `kit_tiers`, `kit_tier_components` → authenticated, service_role: SELECT. Column-level: none.
Functions → `{authenticated}`: `save_kit_tier(uuid, uuid, timestamp with time zone, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb)`, `set_kit_tier_active(uuid, boolean, timestamp with time zone)`, `admin_kits(text, boolean, uuid, boolean, integer, integer)`, `admin_kit_tiers(uuid)`, `admin_kit_tier_lines(uuid)`, `admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb)`, `admin_kit_price_check(text, integer, integer)`, `admin_kit_usage(uuid[])`, `admin_kit_variant_search(text, integer)`. → `{anon, authenticated, service_role}`: `catalogue_offerings()`, `catalogue_pooja_types()`, `catalogue_poojas(text, integer, integer)`, `catalogue_pooja(text)`, `catalogue_kits(text, integer, integer)`, `catalogue_kit(text)`. `plan(57)` → `plan(78)`.

### 4.4 Rollback — `supabase/rollbacks/20261225000100_poojas_kits.down.sql` (by hand only; dev only with Raja's OK)
```sql
-- 04a rollback (manual only; dev only with Raja's OK). Drops every 04a object. Kit data is lost, so it refuses
-- while any kit exists; audit_log entries stay (append-only).
begin;
do $$ begin
  if exists (select 1 from public.kits) or exists (select 1 from public.poojas) or exists (select 1 from public.pooja_types) then
    raise exception 'ROLLBACK_BLOCKED: kit or pooja rows exist; export them first, then delete them by hand';
  end if;
end $$;
drop function if exists public.catalogue_pooja(text), public.catalogue_kit(text),
  public.catalogue_kits(text, integer, integer), public.catalogue_poojas(text, integer, integer),
  public.catalogue_pooja_types(), public.catalogue_offerings(),
  public.admin_kit_usage(uuid[]), public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb), public.admin_kit_tier_lines(uuid),
  public.admin_kit_tiers(uuid), public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_variant_search(text, integer),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb);
drop table if exists public.kit_tier_components;
alter table if exists public.kits drop constraint if exists kits_default_tier_fk, drop constraint if exists kits_popular_tier_fk;
drop table if exists public.kit_tiers;
drop table if exists public.kits;
drop table if exists public.poojas;
drop table if exists public.pooja_types;
drop table if exists public.store_settings;
drop function if exists private.kit_lines_json(uuid, text), private.audit_kit_change(), private.kits_guard(),
  private.kit_tiers_guard(), private.kit_tier_allocation(uuid), private.kit_tier_quotes(uuid[], jsonb),
  private.kit_parse_lines(jsonb), private.kit_check_pricing(text, bigint, text, bigint),
  private.kit_line_rank(boolean, integer, integer, integer),
  private.kit_price_check(bigint, bigint, bigint, integer, integer),
  private.kit_price(text, bigint, text, bigint, bigint), private.kit_image_guard();
drop domain if exists public.kit_image_path;
commit;
```

### 4.5 Types and environments
- `src/types/database.ts` regenerated (six tables, fifteen functions; `private` not typed). A new static test like `database-types-03b.test.ts` pins them (tester).
- No new env var, dependency or service. Dev rollout, each step with Raja's OK: (1) 03a/03b migrations if still pending; (2) `20261225000100` through `apply-dev-migrations.yml` with `sdlc/features/04a-poojas-kits/dev-checks/pre.sql` and `post.sql` (03b pattern) (row counts unchanged, ledger drift 0, every kit table empty, grants as §4.3); (3) kit fixtures via `npm run seed:catalogue -- --target dev`; (4) one green dev regression; (5) AC-38 manual checklist. Until (2), the nightly drift check reports the migration (compare-only).
- CI: the `perf` path filter already matches `supabase/**`, `src/app/(store)/**`, `src/server/services/admin-*` and `catalogue*` [Certain: ci.yml]; add `src/app/admin/kits/**` and `src/app/api/v1/kits/**`, `src/app/api/v1/poojas/**` (no test pins the list [Likely: `workflows.test.ts` checks the output exists, not its paths]). Name the public service `catalogue-kits.ts` so the existing filter covers it.

### 4.6 Validation done for this draft (sandbox, not CI)
Run on a throwaway **PostgreSQL 16.16** cluster under `/tmp` (no Docker; minimal stub: roles anon/authenticated/service_role, `auth.users`, `auth.uid()`/`auth.jwt()` from `request.jwt.claims`; no Storage schema, so the 02 bucket migration skipped itself as designed). Stopped afterwards. CI (Supabase CLI, PG 17) remains the proof.
- Applied all 11 existing migrations + `supabase/seed.sql`, then this migration (each file in one transaction, like the CLI): clean [Certain].
- 75 plain-SQL assertions (no pgTAP installed) all passed [Certain]: every AC-6 rounding example; the four statuses and the exact-limit edge; create/replay/conflict/stale token; fixed above MRP refused; seen-price `PRICES_CHANGED`; duplicate line; unknown variant; whole-rupee fixed price; popular via save and its audit; default hand-over and last-tier kit deactivation (audited); guard backstop as `postgres`; empty draft tier saved but not activatable; preview numbers (₹519 − ₹100 = ₹419, `discount_over_limit`); allocation sums exactly (10,797 + 8,908 + 16,195 = 35,900); IO/customer 0 rows and `42501` on writes; SA cannot write tiers or lines directly; anon `42501` on tables and admin functions, rows from public functions; no stock-number keys in `catalogue_kit` JSON; MRP drop → `above_mrp_total` + out of stock; price rise → calculated price follows (₹409 − 10 % → ₹368); inactive included product → out of stock; settings change audited; `stock_ledger_drift()` empty.
- Grant check: no private function executable by an API role; the 15 functions and 6 tables have exactly the §4.3 grants; every public definer function sets `search_path` [Certain].
- Races on two sessions (one run each, not ×20): save vs uncommitted price edit → save waited ≈ 2 s, then `PRICES_CHANGED`; save holding locks → price edit waited ≈ 1.4 s, then succeeded; kit activation vs default-tier deactivation in both orders → consistent end states, no deadlock [Certain for these runs; ×20 and `bulk_price_apply` (AC-35 d) not run].
- Rollback: refused with kit rows present (`ROLLBACK_BLOCKED`); on an empty database it restores a schema byte-identical to the pre-migration `pg_dump --schema-only`, and the migration re-applies cleanly [Certain].
- **Amendment A1 (architect, plan review 2026-12-23):** `kit_tier_quotes` is plpgsql with `plan_cache_mode = force_custom_plan` and computes the price once per tier. Same signature and results (3,030 saved outputs and 600 drafts compared, 0 differences; 75 assertions pass). On the 5,077-variant volume seed with 300 kits, `catalogue_kits` p95 fell from 143–287 ms to 56–93 ms (PG 16 sandbox; CI decides).
- **Amendment A2 (architect, test-first review of pgTAP 37–45, 2026-12-23):** the SQL now matches the approved ACs where the new tests found gaps; no AC or test changed. (1) `kit_tiers_pricing_shape` is wrapped in `coalesce(…, false)` like `kit_check_pricing`: a CHECK lets NULL through, so `fixed` with no price was accepted and could be activated as `postgres` (AC-6, AC-10 (e)). Every other CHECK and guard comparison was checked for the same hole: the other CHECKs cover NOT NULL columns or say `is null or`; `kit_tier_quotes` (`blocked`), `kit_tiers_guard`, `save_kit_tier` and `kit_price_check` now treat a NULL price as out of stock, `KIT_PRICE_TOO_LOW` and status null ("not priced yet") instead of passing; `catalogue_kit.is_default` uses `is not distinct from`. Stock inputs (`on_hand`, `reserved`, `low_stock_threshold`, `is_active`, prices) are NOT NULL and every variant has an inventory row. (2) `audit_kit_change` and `save_kit_tier` strip nulls only from the top-level keys and add `changes` afterwards, so `{old: null, new: …}` and `{old: …, new: null}` keep both keys (AC-3, AC-12); `lines` is still omitted when unchanged and a draft's null `price_check` is still omitted (pinned by 39). (3) `kit_lines_json` returns a null image for an inactive variant of a visible product, the same visibility rule as slug, SKU and price (AC-24: "an item not visible on the shop"). §4.4 is unchanged (no object added or renamed). Proof on the local Supabase stack (PG 17.12): files 37–44, 19 and 05 with this §4.2 inserted pass (1,046 assertions); extra scratch checks pass (fixed → calculated audit keeps `fixed_price_paise {old: 1000, new: null}`; inactive-variant image null, red on the pre-A2 SQL); in a scratch database cloned from the stack's schema, migration then rollback gives a `pg_dump --schema-only` identical to before (only pg_dump's random `\restrict` token differs), and the migration re-applies. A1 is untouched apart from one extra `price is null` test in `blocked`.
- Timing on 300 kits × 3 tiers × 15 lines (seed volume only, not the 5k-variant perf seed): `catalogue_kits` 33–45 ms before the merge edit (≈ 165 ms after), `catalogue_kit` ≈ 11 ms [Likely indicative only].
- Orchestrator re-run after two merge edits (`catalogue_kits` prices every active tier; `kit_lines_json` hides SKU, price and image of items not visible on the shop): migrations + seed + the 75 assertions pass again on PG 16; an out-of-stock shown-first tier beside an in-stock tier lists the kit as in stock with the in-stock price. A second re-run covers the hand-over from an inactive default tier, the "From" rule and the byte-identical rollback. `catalogue_kits` on 300 kits × 3 tiers × 15 items now takes about 165 ms (it quotes every tier, not one per kit), against the 300 ms gate [Certain for this sandbox; CI decides].
- Not run: pgTAP suites, `npm run test:db` / `test:e2e` / unit tests, PG 17, the Supabase CLI stack, the perf job, Storage.

## 5. API and interfaces
Admin writes are server actions (03a §5.1); storefront reads are server components; `/api/v1` gains four GET routes (D5). Services are HTTP-free.

### 5.1 Validation (`src/lib/validation/admin-kits.ts`, new; zod v4; reuses 03a `Slug`, `Rupees`, `IdempotencyKey`, `ExpectedUpdatedAt`, `ImageExt`)
```ts
export const KIT_LINES_MAX = 40; export const KIT_QTY_MAX = 999;
const Name = (max: number) => z.string().trim().min(1).max(max);
const NameTa = (max: number) => z.string().trim().min(1).max(max).nullable();
const WholeRupees = (min: number, max: number) => Rupees.refine(r => /^\d+$/.test(r)).transform(rupeesToPaise)
  .pipe(z.number().int().min(min * 100).max(max * 100));                     // "1,499" → 149900
const PercentOneDecimal = z.string().trim().regex(/^\d{1,2}(\.\d)?$/)          // "12.5" → 1250 bp, no floats
  .transform(toBasisPoints).pipe(z.number().int().min(10).max(9000));

export const PoojaTypeInput = z.object({ name: Name(40), nameTa: NameTa(40), slug: Slug, sortOrder: SortOrder }).strict();
export const PoojaInput = z.object({ poojaTypeId: z.uuid().nullable(), name: Name(120), nameTa: NameTa(120), slug: Slug,
  description: z.string().max(2000).nullable(), sortOrder: SortOrder }).strict();
export const KitInput = z.object({ poojaId: z.uuid().nullable(), name: Name(120), nameTa: NameTa(120), slug: Slug,
  description: z.string().max(2000).nullable(), sortOrder: SortOrder, defaultTierId: z.uuid().nullable() }).strict();

export const KitLine = z.object({ variantId: z.uuid(), role: z.enum(['included', 'optional']),
  quantity: z.coerce.number().int().min(1).max(KIT_QTY_MAX),                 // blank → NaN first (03b C22)
  seenPricePaise: z.number().int().positive(), seenMrpPaise: z.number().int().positive() }).strict();
export const KitPricing = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed'), price: WholeRupees(1, 1_000_000) }),
  z.object({ mode: z.literal('calculated'), discount: z.discriminatedUnion('type', [
    z.object({ type: z.literal('none') }),
    z.object({ type: z.literal('percent'), value: PercentOneDecimal }),
    z.object({ type: z.literal('amount'), value: WholeRupees(1, 100_000) }) ]) }) ]);
export const TierInput = z.object({ kitId: z.uuid(), name: Name(40), nameTa: NameTa(40), slug: Slug.max(40),
  description: z.string().trim().max(80).transform(s => s || null).nullable(), sortOrder: SortOrder,
  isPopular: z.boolean(), pricing: KitPricing, lines: z.array(KitLine).max(KIT_LINES_MAX),
  expectedUpdatedAt: ExpectedUpdatedAt.nullable(), idempotencyKey: IdempotencyKey }).strict()
  .refine(v => new Set(v.lines.map(l => `${l.variantId}:${l.role}`)).size === v.lines.length, { path: ['lines'] });
export function toDbPricing(p: KitPricing): { p_pricing_mode: 'fixed' | 'calculated'; p_fixed_price_paise: number | null;
  p_discount_type: 'none' | 'percent' | 'amount'; p_discount_value: number };
export function toDbLines(lines: KitLine[]): { variant_id: string; role: string; quantity: number;
  price_paise: number; mrp_paise: number }[];                                // → p_lines jsonb, order kept
export const TierActiveInput = z.object({ tierId: z.uuid(), active: z.boolean(), expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export const KitDiscountLimitInput = z.object({ limit: PercentOneDecimal, expectedUpdatedAt: ExpectedUpdatedAt }).strict();
export const KitListQuery = z.object({ q: ListQ.optional(), status: z.enum(['active', 'inactive']).optional(),
  pooja: z.union([z.uuid(), z.literal('none')]).optional(), page: ListPage.optional() });   // lenient parse (03a)
export const PriceCheckQuery = z.object({ show: z.enum(['above_mrp_total', 'above_items_total', 'discount_over_limit']).optional(),
  page: ListPage.optional() });
export const KitImageUploadRequest = z.object({ entity: z.enum(['kits', 'poojas']), id: z.uuid(),
  contentType: ImageContentType, size: ImageSize, idempotencyKey: IdempotencyKey }).strict();
export const AttachKitImageInput = z.object({ entity: z.enum(['kits', 'poojas']), id: z.uuid(), imageId: z.uuid(),
  ext: ImageExt, expectedUpdatedAt: ExpectedUpdatedAt }).strict();
```
Public (`src/lib/validation/kits.ts`, new): `ListPoojasQuery { type?: Slug; page; pageSize ≤ 48 }`, `ListKitsQuery { page; pageSize ≤ 48 }`, `KitPageQuery { tier?: Slug.max(40) }` (strict for `/api/v1`, lenient on pages), and DTOs:
```ts
export type KitLineDto = { productName: string; productNameTa: string | null; productSlug: string | null;
  variantLabel: string; variantLabelTa: string | null; sku: string | null; quantity: number; pricePaise: number | null;
  image: ImageDto | null; stockStatus: StockStatus };
export type KitTierDto = { slug: string; name: string; nameTa: string | null; description: string | null;
  isDefault: boolean; isPopular: boolean; pricePaise: number; itemsTotalPaise: number; savingPaise: number;
  stockStatus: StockStatus; included: KitLineDto[]; optional: KitLineDto[] };
export type KitDetailDto = { slug: string; name: string; nameTa: string | null; description: string | null;
  image: ImageDto | null; pooja: { slug: string; name: string; nameTa: string | null } | null;
  tiers: KitTierDto[]; selectedTierSlug: string };
export type KitCardDto = { slug: string; name: string; nameTa: string | null; image: ImageDto | null;
  pooja: { slug: string; name: string } | null; tierCount: number;
  pricePaise: number; priceVaries: boolean; stockStatus: StockStatus };
export type PoojaCardDto = { slug: string; name: string; nameTa: string | null; image: ImageDto | null;
  type: { slug: string; name: string } | null; kitCount: number };
export type PoojaDetailDto = Omit<PoojaCardDto, 'kitCount'> & { description: string | null; kits: KitCardDto[] };
export type PoojaTypeDto = { slug: string; name: string; nameTa: string | null; poojaCount: number };
export type OfferingsDto = { hasKits: boolean; hasPoojas: boolean };
```
Images: kit and pooja images have no alt column (Part B UQ5): `alt = ''`, dimensions unknown (rendered in a fixed 1:1 box, as categories).

### 5.2 Services (`import 'server-only'`; take the Db so tests pass fakes)
```ts
// src/server/services/catalogue-kits.ts (public; rpc only, DTOs built field by field, never a stock number)
getOfferings(db): Promise<OfferingsDto>                      // catalogue_offerings; + getOfferingsForRequest = cache(…)
listPoojaTypes(db): Promise<PoojaTypeDto[]>
listPoojas(db, q: ListPoojasQuery): Promise<{ items: PoojaCardDto[]; meta: ListMeta }>   // past-last page re-read (02 C5)
getPoojaBySlug(db, slug): Promise<PoojaDetailDto | null>
listKits(db, q: ListKitsQuery): Promise<{ items: KitCardDto[]; meta: ListMeta }>
listKitRail(db, limit = 4): Promise<KitCardDto[]>
getKitBySlug(db, slug, tierSlug?): Promise<KitDetailDto | null>  // selectedTierSlug per Part B §7.2 (over public statuses)

// src/server/services/admin-kits.ts (user-scoped client; SA)
listPoojaTypesAdmin, createPoojaType, updatePoojaType, setPoojaTypeActive           // 03a createIdempotent / updateWithToken
listPoojasAdmin, getPoojaAdmin, createPooja, updatePooja, setPoojaActive
listKitsAdmin(db, q: KitListQuery) → admin_kits; getKitAdmin(db, id) → kit row + admin_kit_tiers
createKit, updateKit (incl. defaultTierId), setKitActive
getTierAdmin(db, tierId) → admin_kit_tiers row + admin_kit_tier_lines
saveTier(db, userId, input: TierInput) → { tierId, updatedAt, pricePaise, itemsTotalPaise, mrpTotalPaise, priceCheck, replayed }
  // rpc save_kit_tier(p_tier_id = input.tierId ?? idFromKey(userId, key), …toDbPricing, p_lines = toDbLines)
setTierActive(db, input: TierActiveInput) → { isActive, updatedAt, defaultTierId, kitIsActive, replayed }
previewTier(db, tierId | null, pricing, lines) → admin_kit_tier_preview row
searchKitVariants(db, q, limit = 10) → admin_kit_variant_search
listPriceCheck(db, q: PriceCheckQuery) → admin_kit_price_check; getKitDiscountLimit / setKitDiscountLimit (store_settings, token)
kitUsage(db, variantIds: string[]) → Map<variantId, KitUsage[]>                    // ≤ 500 ids per call (03b cap)

// src/server/services/admin-images.ts (generalised 03a category single image)
createSingleImageUpload(db, userId, req: KitImageUploadRequest | CategoryImageUploadRequest)
attachSingleImage(db, input: AttachKitImageInput | AttachCategoryImageInput)       // category exports stay as wrappers
```
`admin-write.ts`: `AdminTable` gains `'pooja_types' | 'poojas' | 'kits' | 'store_settings'`. `admin-catalogue.ts` exports its existing `SortOrder`, `ListQ`, `ListPage`, `ImageContentType`, `ImageSize` (no behaviour change); percent and rupee parsing reuse the 03b `toDbRule` helpers in `admin-stock.ts`.

### 5.3 Routes
Storefront: `/poojas`, `/poojas/[slug]`, `/kits`, `/kits/[slug]` (Part B §1). API (D5): `GET /api/v1/poojas?type=&page=&pageSize=`, `/api/v1/poojas/{slug}`, `/api/v1/kits?page=&pageSize=`, `/api/v1/kits/{slug}?tier=` → `{ data, meta? }` as 02, 404 `NOT_FOUND`, 400 `VALIDATION_FAILED`. Admin: the contract's list under `/admin/kits/**`.

## 6. Existing code affected
| File | Change |
|---|---|
| `src/components/layout/nav-items.ts`, `main-nav.tsx`, site header | nav items from `OfferingsDto` (FR-8) |
| `src/app/(store)/page.tsx` | offerings card links when `hasKits`; "Popular Pooja Kits" rail (Part B §3) |
| `src/app/admin/kits/page.tsx` | ComingSoon → kits list (still `requireRole('kits')` first; must render when the mocked rpc returns `null`, as `pages-require-role.test.ts` mocks it [Certain]) |
| `src/app/admin/catalogue/products/[id]/**` | `admin_kit_usage` warning on the product page, dialogs and variant edit (AC-16) |
| `src/app/admin/catalogue/prices/page.tsx` | one `admin_kit_usage` call over the preview ids (AC-16) |
| `src/server/http/errors.ts` | §3 codes, constraint names, `CATALOGUE_CONSTRAINT` prefixes; `AdminCatalogueErrorCode` gains `KIT_PRICE_ABOVE_MRP`, `KIT_TIER_NEEDS_ITEM`, `KIT_NEEDS_ACTIVE_TIER` |
| `src/server/services/admin-write.ts`, `admin-images.ts` | `AdminTable` union; single-image generalisation |
| `src/lib/i18n/messages/en.ts` | `kits.*`, `adminKits.*`; `kitsText` wording (FR-10) |
| `src/server/supabase/proxy.ts` | the session-refresh skip covers `/api/v1/kits` and `/api/v1/poojas` too, so a CDN-cacheable response never carries Set-Cookie |
| `.github/workflows/apply-dev-migrations.yml` | the "after" row counts are compared for tables that existed before; the full list is kept as evidence (today any migration that adds a table fails the check). `post.sql` asserts the new tables are empty except one `store_settings` row |
| `src/types/database.ts` | regenerated |
| `supabase/seed.sql` | kit fixture section (FR-12) |
| `.github/workflows/ci.yml` | perf path filter lines (§4.5) |
| Tester-owned: `tests/fixtures/growth-guard.ts`, `tests/fixtures/catalogue.ts` (or a new `kits.ts` contract), perf seed | new tables in the hosted guard; kit fixture contract; 300-kit perf seed |

## 7. Backward compatibility
- Database: additive only; no existing function, trigger, policy, grant, column or constraint changes (AC-32). The migration is safe to apply to dev with live 02–03b data: it creates empty tables and one settings row [Certain].
- Storefront: 02 routes and DTOs unchanged; new nav links appear only once an active kit or pooja exists.
- 03a/03b: the only change is the read-only usage warning; product edits are never refused because of kits.
- **Existing approved tests that must change (each needs Raja's OK, logged before the tester edits it; D7):**
  1. `supabase/tests/19_api_grants.test.sql` — six table rows and fifteen function rows (§4.3), `plan(57)` → `plan(78)`. The file's own contract requires it in the same PR [Certain: header].
  2. `supabase/tests/05_functions.test.sql` (NFR-S2 anon line, ≈ l. 34–40): the anon-executable SECURITY DEFINER allow-list names exactly the six 02 read functions [Certain]; add the six 04a public reads (`catalogue_offerings`, `catalogue_pooja_types`, `catalogue_poojas`, `catalogue_pooja`, `catalogue_kits`, `catalogue_kit`) and update the description. Reason: architecture decision 2026-12-21 (public reads only via definer functions).
  3. `e2e/admin/admin-shell.spec.ts` — `/admin/kits` leaves `COMING_SOON` and joins the live-section check (h1 and title unchanged), as 03a D5 did for catalogue/inventory [Certain: l. 9–11]. (Designer K1 (a).)
  4. `e2e/catalogue/home.spec.ts` "Kits / Prohithar offerings are not links" (l. 130–133): with a visible fixture kit the Pooja Kits card and rail link; the assertion becomes "Prohithar is not a link; Pooja Kits links only when a kit is visible". (Designer K1 (b).)
  5. `tests/unit/fixtures/growth-guard.test.ts` (l. 72–74, 83): the pinned list of guarded hosted tables gains the six kit tables (AC-33).
  6. `tests/unit/supabase/seed-fixture.test.ts` (l. 37–45): `seed.sql` may also insert into the kit tables (FR-12).
- **Checked and unchanged:** `tests/unit/admin/action-roles.test.ts` (no new key, AC-28); `tests/unit/lib/permissions.test.ts` and `pages-require-role.test.ts` (kits stays SA only); `e2e/helpers/role-matrix.ts` (`/admin/kits` row unchanged); `e2e/a11y/landmarks.spec.ts` A11Y-15 (other nav items keep "Coming soon"; new links return 200); `01_schema` (every new table has `id`, `created_at`, `updated_at`, RLS, no FORCE — checked in the sandbox); `13_catalogue_rls_matrix`, `17_fixture_contract` (no product or catalogue row change), `23_catalogue_audit`, `migration-03a-scope` / `migration-03b-scope` (read only their own files); `tests/unit/i18n/messages.test.ts` (pins `home.catalogueText`, which 04a keeps; `kitsText` is not pinned) [Certain for each by reading the file]. `migration-grants.test.ts` R1–R4 are met by §4.2 (named revokes with four roles; rollback file) [Likely: rules read, test not run].

## 8. Proposed architecture.md decision rows (for Raja's approval; edited only with the architecture lock)
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-12-23 | Kit price, availability and price check computed by one Postgres quote function (`private.kit_tier_quotes`), used by storefront, admin, preview, guards and (05) checkout; calculated prices round once to whole rupees, half up, never above the items total | One source of truth for kit money; no TypeScript maths | 04a |
| 2026-12-23 | A kit tier is sellable only when every included item's variant and product are active and its price is ₹1–MRP total; optional extras never gate; availability = min ⌊available ÷ qty⌋ | Q3 (a); never sell above MRP; matches `reserve_stock` | 04a |
| 2026-12-23 | Tier details, pricing and recipe saved in one definer call with a token and the prices the admin saw (variants locked FOR SHARE); fixed price above MRP total refused at save, later drift flagged, product edits never blocked | No lost updates; principle 1 | 04a |
| 2026-12-23 | Store-wide settings in one `store_settings` row (typed columns added per feature: kit price-check limit now, hold times in 05/06) | Admin-configurable values without a key/value table | 04a/05/06 |
| 2026-12-23 | Kit price allocation to included items by largest remainder (exact paise), frozen by 05 on order lines | GST may need per-item values (intent note 2) | 04a/05 |
| 2026-12-23 | Public kit/pooja reads only via SECURITY DEFINER read functions (same rule as 02); raw kit tables SA-only; lock order kit → tier → variants | Security; deadlock-free | 04a |

## 9. Risks
| Risk | Impact | Mitigation |
|---|---|---|
| GST "mixed supply" on single-price kits [Likely, intent note 2] | Invoice tax may follow the highest-rated item | Allocation kept per item (AC-36); Raja to ask an accountant before real prices (intent) |
| A fixed kit drifts above its MRP total after an MRP edit | Kit silently unsellable (D2) | Price-check list, kit usage warning on the edit, admin kit card status |
| `catalogue_kits` quotes every active kit before paging | Slower list with thousands of kits | Within the gate at 300 kits; likely over it well before 1,000; perf gate AC-34; materialise status later |
| `FOR SHARE` on variants during a tier save | A price edit waits briefly | Saves touch ≤ 40 rows and finish in milliseconds |
| Deactivating the last active tier deactivates the kit (D1) | Admin surprise | Part B dialog warns; audited; reversible |
| Seeds as `postgres` can insert an active tier without lines (guards cover updates, not inserts) | Bad fixtures | Seed rule FR-12 (insert inactive, then activate); fixture contract test |
| Contract length target exceeded (§12 C1) | Longer review | SQL is the bulk; reviewed once here |
| PG 16 sandbox vs PG 17 CI | Unlikely syntax/planner differences | CI is authoritative; nothing version-specific used [Likely] |

## 10. Out of scope
04b (customer changes to items or quantities, min/max, credits for removed items, build your own); 05 (cart, checkout, reservations, GST, invoices, price freezing, the expansion wrapper of FR-11); purchase costs and profit (Q2 (b)); pre-packed kits with own stock; saved kits, reorder, festival collections; kits in search; pooja duration (06); cross-kit recipe copy and line reordering (Part B UQ4, UQ7); a kits batch editor; any hosted Supabase, Vercel or GitHub change without Raja's OK.

## 11. Conflicts
| # | With | Topic | Resolution |
|---|---|---|---|
| C1 | contract | "≤ 700 lines Part A" | Part A is longer because §4.2 holds the full SQL (~990 lines, required by the task). Prose kept short. |
| C2 | architecture.md cross-cutting rules | "admin-editable tables also `is_active`, `updated_by`" | `kit_tier_components` has neither: lines are replaced as a whole (contract) and every change is in the tier's audit entry with old and new recipes. Documented exception. |
| C3 | contract | Price-check statuses are four values | Unchanged; a tier with no included item has **null** (not a fifth value). |
| C4 | Part B K2 | Rounding above the items total | Resolved differently (D3): a calculated price never exceeds the items total, so `above_items_total`/`above_mrp_total` cannot arise from rounding. Part B's example "₹1,516.50 becomes ₹1,517" stays true (rounds up when under the items total). |
| C5 | Part B N1 | Default tier hand-over | Adopted (D1); plus "first activated tier becomes default". Part B §9's checklist line "1 or more active tiers with included items" is equivalent to the DB rule "default tier active" given (b). |
| C6 | Part B N1 | `is_popular` per tier | Same UX; stored as `kits.popular_tier_id` (one per kit by construction), set by the tier save. |
| C7 | Part B §10.1, §10.2, §9, §13 | Lengths and quantity | Adopted Part B: tier name ≤ 40, tier description ≤ 80, kit/pooja description ≤ 2,000, type name ≤ 40, quantity 1–999, types start inactive. |
| C8 | Part B §7.2 / UQ6 | Selected tier rule | Implemented in `getKitBySlug` over public statuses; either answer to UQ6 needs no SQL change. |
| C9 | Part B UQ1 | "Also activate n tiers" in the kit dialog | Supported as sequential calls (each tier, then the kit); not one transaction. Each step is valid alone; a refused tier is reported and the kit stays inactive if its default is not active. |
| C10 | Part B N3 | Limiting item, item search | `admin_kit_tiers.limiting_sku`; `admin_kit_variant_search` (≤ 20, default 10, exact SKU first, inactive included). |
| C11 | existing code | `kitsText` says "customisable" | Copy change (FR-10); customising is 04b. |
| C12 | intent "Proposed outcome" | "Popular Pooja Kits" | No popularity data before 05 orders exist: the rail is admin display order, out of stock last (Part B §3). |
No conflict with the intent's rules, scope or metrics.

## 12. Decisions for Raja (recommendation first)
- **D1 Deactivating the shown-first tier.** The next active tier (display order) becomes "shown first"; deactivating the last active tier also deactivates the kit. Both audited, and the dialog says so first. The first tier activated becomes "shown first" automatically. **Recommend yes** (designer and architect). Alternative: refuse until the admin picks another tier or deactivates the kit (one more step, no automatic change). → AC-10.
- **D2 Kit price drifts above its MRP total.** The tier shows "Out of stock" on the shop (it is not sold) and is listed first in the price check until fixed; the product edit itself goes through. **Recommend yes:** selling a box of MRP-labelled items above their combined MRP is a legal-metrology risk [Likely]. Alternative: keep selling and only flag it. → AC-14, AC-17.
- **D3 Rounding never above the items total.** A calculated price rounds half up to the rupee, except that it never goes above the items total (then it rounds down): items ₹49.50 with no discount → ₹49. **Recommend yes:** the kit is never dearer than its items. Alternative (designer K2): ₹50, treated as ok by the price check. → AC-6.
- **D4 `store_settings` table.** One row of typed store-wide settings; 04a adds the price-check limit (15 %); 05/06 add hold times. **Recommend yes.** Alternative: a kit-only settings table, and separate ones later. → §4.1, §8.
- **D5 Read-only kit and pooja API now.** Four `GET /api/v1` routes with the 02 cache. **Recommend yes:** the architecture keeps the API ready for an app, and intent metric 1 is stated "within the 60 s cache". Cost ≈ half a day. Alternative: pages only; API in 05. → AC-25.
- **D6 Recipe limits.** ≤ 40 lines per tier (included + extras), quantity 1–999 per line, the same item allowed once as included and once as an extra; 05 merges them per item when reserving. **Recommend yes.** Alternative: count only included items toward 40 (a tier with many extras could then exceed one reservation call). → AC-4, FR-11.
- **D7 Six approved tests change** (§7). Each follows from the intent. **Recommend approve.**
- **D8 For information (architect's call unless Raja objects).** Kit writes reuse the `write.catalogue` action role (SA only; no `ACTION_ROLES` change). A tier is "Low stock" when any included item is within its own low-stock alert. Admin-only numbers (kits available, limiting item, per-item share) never reach the shop. Kit and pooja images have no alt-text field (Part B UQ5).

---
# Part B — UX flows & screens (designer)
Author: Claude (designer) · Date: 2026-12-23 · Status: draft for the spec gate (Part B of spec.md).
Inputs: intent.md (approved 2026-12-23, Q1–Q4 option (a)), .contract.md, ui-reference.md, mockup-v1.png (kit page, "Popular Pooja Kits", pooja selection), 02 Part B §0–§8, 03a Part B §0–§14, 03b Part B (format), shipped code (`src/app/**`, `src/components/**`, `src/lib/i18n/messages/en.ts`, `nav-items.ts`, `permissions.ts`), e2e `admin-shell.spec.ts` and `catalogue/home.spec.ts`.
Brand rules (tokens, type, focus, motion, voice) are in ui-reference.md. The 01 shells, the 02 storefront conventions (02 Part B §2: cards are single links, StockBadge text never a number, PriceTag, Breadcrumbs, Pagination, GET forms) and the 03a/03b admin ground rules (03a Part B §0, 03b Part B §0) apply unchanged unless this part says otherwise. All earlier A11Y criteria still apply. Vocabulary follows the contract: **tier**, **included item**, **optional extra**, **price check** (never "margin" or "profit check"), **items total**, **saving**.

Role short names: SA store_admin · IO inventory_operator · FO / PC / PR as before.

## 0. Ground rules for every 04a screen
- **Server is the control.** Every `/admin/kits*` page calls `requireRole('kits')` (SA only, `permissions.ts` [Certain]); every write is re-checked in Postgres. Public pages read only through the definer read functions (no stock numbers, no staff ids).
- **No price maths in the browser.** Kit prices, items totals, savings and price-check results always come from the server, including the "live" check in the tier editor (§10.4). The browser only displays them.
- **No delete.** Poojas, types, kits and tiers are deactivated, never deleted. Recipe lines are removed in the editor and the removal is audited on save (contract).
- **New rows start inactive** (poojas, types, kits, tiers) and the page says so, with the next step.
- **Money:** staff type whole rupees for kit prices and ₹ discounts; display uses `Intl.NumberFormat('en-IN')` (02/03a). "Inclusive of all taxes" under every public kit price (decision 2026-12-21).
- **Tamil-ready:** every admin name field has an optional Tamil twin with `lang="ta"` and the 03a helper. The storefront renders English only (02 rule); any element showing a Tamil value carries `lang="ta"`.
- **Optimistic concurrency** on every edit form (03a §9 ConflictAlert pattern, `expected_updated_at`).
- **Copy** under new namespaces `kits.*` (storefront) and `adminKits.*` (admin) in `en.ts`; plurals through the plural helper; error copy keyed by Part A's codes and fields.

### 0.1 Mockup items that must not render in 04a
Not rendered at all: no disabled button, no "Coming soon" stand-in, no empty slot [Certain: intent "Out of scope", product.md non-goals].
| Mockup element | Where | Why |
|---|---|---|
| "Add to Cart", quantity stepper (− 1 +) | kit page | cart is 05 |
| "Add to Wishlist", header Wishlist / Cart | kit page, header | non-goal / 05 |
| Stars and "4.9 (256 reviews)" | kit page | non-goal |
| "Customize Kit · Add or remove optional items based on your needs" disclosure | kit page | 04b; optional extras are shown read-only (§7.4) and never as choices |
| "Upcoming Festivals" panel, "Festivals ▾" as a link | home, nav | later (KIT-10); nav item keeps its "Coming soon" badge |
| Book a Prohithar stepper (Select Pooja · Details · Choose Priest · Review & Pay) and "Search pooja" field | pooja selection panel | 06; 04a reuses only the pooja cards and type chips |
| "Ready-made & customizable kits" | home Offerings card | 04b; copy changes to "Ready-made kits for all your poojas" (§3) |
| Nav dropdown arrows ▾ (Pooja Kits, Poojas) | main nav | plain links, as 02 did for Shop |

## 1. Route map
| Route | Screen | Who |
|---|---|---|
| `/` | Home: "Pooja Kits" Offerings card goes live; "Popular Pooja Kits" section (§3) | everyone |
| `/poojas` | Pooja list with type filter (§4) | everyone |
| `/poojas/[slug]` | Pooja page with its kits (§5) | everyone; unknown or inactive → 404 |
| `/kits` | Kit list (§6) | everyone |
| `/kits/[slug]` (`?tier=<tier slug>`) | Kit page (§7) | everyone; unknown, inactive or no visible tier → 404 |
| `/admin/kits` | Kits list, h1 "Poojas & kits" (§8) | SA ✓ · IO/FO/PC/PR/customer 403 · anon → sign-in |
| `/admin/kits/new`, `/admin/kits/[id]` | Create kit / Kit page (details, tiers, activation, image) (§9) | SA (others as above) |
| `/admin/kits/[id]/tiers/new` (`?copy=<tierId>`), `/admin/kits/[id]/tiers/[tierId]` | Tier editor: details, contents, price, live price check (§10) | SA |
| `/admin/kits/price-check` | Tiers needing attention + discount limit (§11) | SA |
| `/admin/kits/poojas`, `/new`, `/[id]` | Poojas list / create / edit (§12) | SA |
| `/admin/kits/types` | Pooja types (§13) | SA |
| 03a product details, variants list, variant edit | Kit usage warning (§14) | SA (IO sees nothing new) |
Unknown or malformed admin ids → admin 404; a tier id that belongs to another kit → admin 404. The 403 page is the 01 AccessDenied content.

**Storefront nav** (`nav-items.ts`): "Pooja Kits" → `/kits` and "Poojas" → `/poojas` become links **only when** at least one kit / pooja is visible on the shop; otherwise they keep today's "Coming soon" badge with no link [Certain: contract]. Current-item underline on `/kits*` and `/poojas*`. The decision is made on the server on each request (Part A AC-20), so merging 04a with no active kit changes nothing a customer sees [Likely].

**URL state.** `/poojas`: `type` (pooja type slug, omitted = all), `page`. `/kits`: `page`. `/kits/[slug]`: `tier`. Admin lists: `q`, `status` ∈ `active|inactive`, `pooja` (kit list), `page`; price check: `show` (§11). All GET; invalid values are ignored; a page past the last renders the last.

**Admin sub-nav** (every `/admin/kits*` page): SubNav (03b, shared) `aria-label="Kit sections"`: "Kits" · "Poojas" · "Pooja types" · "Price check ({n})" (`{n}` = tiers needing attention; plain "Price check" when 0 or unreadable). 2 × 2 grid below 640 px, one row above; 48 px links; `aria-current="page"`. The AdminNav item "Poojas & kits" loses its "Coming soon" state.

## 2. Components
Reused as is: Breadcrumbs, Pagination, PriceTag (`from` prefix), StockBadge, SectionTitle, EmptyState, Card, Badge, Button, Input, Select, Textarea, MoneyInput, RadioGroup, SubNav, AdminPageHeader, AdminPagination, BusyRegion, StatusBadge, VisibilityLine, SlugInput, SortOrderInput, ErrorSummary, FormAlert, ConflictAlert, ConfirmDialog, Toast, UnsavedGuard, ResultBox, the 03a category single-image section (CategoryImageSection: one image, no alt text field, shown with `alt=""` beside its name), ActivationPanel structure.

New (storefront under `src/components/kits/`, admin under `src/components/admin/kits/`):
| Component | Contract |
|---|---|
| **KitCard** | ProductCard twin (02 §2): one link to `/kits/<slug>`, white 1:1 image tile (`alt=""`, lotus fallback), name (2-line clamp), "For {pooja}" line (ink-600, when linked to a visible pooja), StockBadge (best tier), PriceTag of the lowest-priced in-stock tier, or of the lowest-priced tier when none is in stock ("From" when tier prices differ, `priceVaries`; no MRP strike and no saving line). No buttons inside. |
| **PoojaCard** | One link to `/poojas/<slug>`: round image (88 px, ivory-100 circle, lotus fallback, `alt=""`) as in the mockup, name (serif, maroon-700), one-line description (ink-600, 2-line clamp), kit count "3 kits" or "Kits coming soon". |
| **TypeFilter** | `<nav aria-label="Pooja types">` of chip links ("All", then each type with a visible pooja), `aria-current="page"` on the current chip (maroon-700 fill, white text; others white with line-strong border). Wraps; never scrolls sideways. |
| **TierChooser** | `<form method="get">` with `<fieldset>` legend "Choose your kit" and one native radio card per visible tier (02 VariantSelector look, full width at 360). Card: tier name (600), short description (ink-600, optional), price, "Popular" Badge (text), "Out of stock" line with icon when so. With JS: selecting updates §7.3 in place and `history.replaceState` writes `?tier=` (no history entry). Without JS: a `<noscript>` "Show this kit" submit button reloads with `?tier=`. |
| **KitPriceBlock** | Price (h2 scale, ink-900), "Inclusive of all taxes", SavingLine, StockBadge and its out-of-stock line. |
| **SavingLine** | "You save ₹186 compared with buying these items separately (₹1,685)." Rendered only when saving > 0; never negative, never a percentage of an MRP. |
| **KitContents** | Two sections: "What's in the kit" (included items) and "Optional extras" (§7.4). Items are text rows; the product name links to its product page only when that product is visible on the shop. |
| **KitRail** | "Popular Pooja Kits" home section (§3). |
| **PriceCheckStatus** (`admin/kits/`) | Status as icon + text, never colour alone: `ok` "Price check OK" (success) · `above_mrp_total` "Above MRP total" (error) · `above_items_total` "Costs more than the items" (warning) · `discount_over_limit` "Discount over {limit}%" (warning). |
| **TierEditor** | §10: TierDetails, RecipeEditor (ItemSearch + RecipeLine list), PricingFields, PriceCheckPanel, one Save. |
| **KitUsageNotice** (`admin/catalogue/`) | §14: the "used in kits" line and dialog warning on 03a screens. |

## 3. Home `/` (changes only)
- **Offerings "Pooja Kits" card:** text becomes "Ready-made kits for all your poojas" (always; "customisable" waits for 04b). When a kit is visible: secondary button "Explore kits" + arrow → `/kits`, replacing the "Coming soon" Badge. Otherwise the Badge stays and there is no link. "Book a Prohithar" is unchanged (06).
- **"Popular Pooja Kits"** (left-aligned SectionTitle with "View all" link → `/kits`, ui-reference pattern 6), placed after "Shop by Category" and before "New arrivals" (mockup order). Up to 4 KitCards in admin display order, out-of-stock kits last [Certain: no orders exist, so "popular" means the admin's order]. 360: ProductGrid layout, 2 × 2; ≥ 1024: one row of 4, full width (the mockup's festival column is not rendered). 3 taps or fewer from home to a kit's contents and price: tap a card (1) and the default tier's contents and price are on the page [Certain by layout].
- **States:** no visible kit → the section is not rendered (no empty state, no heading). Kit read fails → the section is not rendered and the rest of home renders (the existing catalogue error notice covers catalogue reads only; the failure is logged) [Likely]. Missing kit image → lotus tile.

## 4. Pooja list `/poojas`
**Purpose:** pick the occasion first, then see the kits made for it. **Entry:** main nav "Poojas", "For {pooja}" on a kit page, pooja breadcrumb.
**360:** Breadcrumbs "‹ Home" → h1 "Poojas" with count "12 poojas" (ink-600) → intro "Choose a pooja to see the kits made for it." → TypeFilter (only when 2 or more types have a visible pooja) → result summary (`role="status"` after a filter change) → grid of PoojaCards, 2 columns (3 at ≥ 640, 4 at ≥ 1024) → Pagination (24 per page).
**Order:** admin display order, then name. A pooja with no visible kit is listed with "Kits coming soon" (06 will reuse poojas) [Likely].
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered; filter change dims the grid with `aria-busy` (02 pattern). |
| Empty (no visible pooja; direct URL only, nav has no link) | EmptyState h2 "Poojas are coming soon", text "Meanwhile, browse our pooja items.", link "Shop products" → `/shop`. HTTP 200. |
| No results for a type | EmptyState h2 "No poojas of this type yet", link "Show all poojas". An unknown `type` is ignored (all shown). |
| Error | Segment error boundary (02 §4): h2 "We couldn't load the poojas", "Try again", "Go to store home". |
| No permission | n/a (public). |
`document.title`: "Poojas · Sannidhi"; with a type: "{Type} poojas · Sannidhi".

## 5. Pooja page `/poojas/[slug]`
**360:** Breadcrumbs ("‹ Poojas"; desktop "Home › Poojas › {name}") → round image (120 px, `alt=""`) → h1 pooja name → type as text (ink-600, e.g. "Vratam") → description (preserves paragraphs, "Read more" after ~6 lines) → h2 "Kits for {pooja}" → KitCards grid (2 / 3 / 4 columns). **Desktop:** image left (240 px), text right; kits full width below.
| State | Behaviour / copy |
|---|---|
| No visible kit | Under the h2: EmptyState "Kits for this pooja are coming soon." link "See all pooja kits" → `/kits` (link only when a kit is visible). |
| No image / no description | Lotus circle / description not rendered (no empty heading). |
| Not found | Unknown or inactive slug → 404 page. |
| Error | As §4, h2 "We couldn't load this pooja". |
No priest booking link or "Book a Prohithar" button (06). `document.title`: "{Pooja} · Sannidhi".

## 6. Kit list `/kits`
**360:** Breadcrumbs "‹ Home" → h1 "Pooja Kits" with "8 kits" → intro "Everything for the pooja in one box. Choose a kit to see what's inside." → grid of KitCards (2 / 3 / 4 columns), admin display order, out of stock last → Pagination (24). No filters or sort in 04a (few kits) [Likely]; kits are not in search (intent out of scope).
States as §4 with: empty → h2 "Pooja kits are coming soon", text "Meanwhile, browse our pooja items.", link "Shop products"; error → "We couldn't load the kits". `document.title`: "Pooja Kits · Sannidhi".

## 7. Kit page `/kits/[slug]`
**Purpose:** see exactly what is in the box, what it costs, and whether it can be ordered, for the chosen tier.
**Entry:** KitCard (home, `/kits`, pooja page), shared link (with or without `?tier=`).

### 7.1 Layout
**360, top to bottom:** Breadcrumbs ("‹ Pooja Kits"; desktop "Home › Pooja Kits › {kit}") → image (1:1 white tile, `alt=""`; "Image coming soon" fallback as 02 §5) → h1 kit name → "For {pooja}" link (only when the pooja is visible) → short description (3-line clamp + "Read more") → TierChooser (§7.2) → KitPriceBlock (§7.3) → KitContents (§7.4) → full description if longer than the clamp.
**Desktop (≥ 1024):** two columns 45/55 as the mockup: image left (sticky), right column h1 → pooja link → description → TierChooser (tier cards side by side, up to 3 per row, wrapping) → KitPriceBlock → KitContents.

### 7.2 Tiers
- **Selected tier:** `?tier=` when it names a visible tier; else the admin's default tier unless it is out of stock; else the first in-stock tier in display order; else the default tier [Likely; Part A to confirm the service applies it]. An invalid or hidden `?tier=` is ignored with no error.
- **One tier:** no TierChooser at all and no tier name; the page reads as a single kit. `?tier=` is ignored.
- **Out-of-stock tier beside in-stock ones:** its card stays selectable and shows "Out of stock" with the BanIcon below its price (no strike-through on the name: the tier still exists and its contents are worth reading). Selecting it shows §7.3's out-of-stock state.
- **"Popular"** is a Badge on that tier's card only (text, gold-700 on ivory-100); at most one per kit (§20 N4).
- JS announcement on change (polite, 02 A11Y-6 pattern): "{Tier} selected. ₹1,499. In stock." Focus stays on the radio.

### 7.3 Price and stock (selected tier)
"₹1,499" → "Inclusive of all taxes" → SavingLine (when saving > 0) → StockBadge ("In stock" / "Only a few left" / "Out of stock"; never a number).
- Tier out of stock, another in stock: "This kit is out of stock right now. Another kit is available above."
- Every tier out of stock: "Out of stock right now. Check back soon." and link "See other pooja kits" → `/kits`.
- No "Add to cart" in 04a, and no "coming soon" line about ordering: the page is complete as information, as product pages are in R1 [Certain: 02 precedent].

### 7.4 Included items versus optional extras
Two visually distinct sections, neither of which looks editable or selectable:
- **h2 "What's in the kit"**, sub-line "{n} items, all included in the price" (n = included lines). An `<ul>` on a white card; each row: decorative check icon (`aria-hidden`), product name and variant label ("Camphor tablets, 50 g") as one link to the product page when that product is visible (plain text otherwise), "Qty 2" in ink-600. Order: the admin's line order. When the tier is out of stock, each unavailable included item shows "Out of stock" text after its quantity, so the customer sees why [Certain: Part A returns a status per item; only "Out of stock" is shown, never "Only a few left"].
- **h2 "Optional extras"** (only when the tier has extras), on an ivory-100 card with a dashed line-strong border, intro "Often used with this kit. Not included in the kit price; each is sold separately." Each row: name and label (link to the product page when visible), "Qty 1", its own price for that quantity ("₹80"), and StockBadge text only when out of stock. No checkbox, toggle, stepper or "+" icon. An out-of-stock extra never changes the tier's status [Certain: contract].
- Why this does not look broken: every row's only interactive part is an ordinary link to a page that works today; nothing invites a choice that can't be made, and the word "customise" never appears.

### 7.5 States
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered. Client navigation from a card: route skeleton (image block + 3 text lines, `aria-busy`). Tier change with JS is instant (data for all visible tiers is in the page). |
| No saving (kit price ≥ items total) | SavingLine not rendered; nothing negative is ever shown. |
| No extras | "Optional extras" not rendered. |
| Out of stock | §7.2, §7.3. |
| Not found | Unknown, inactive or tierless kit → 404 page (HTTP 404). |
| Error | Segment error boundary, h2 "We couldn't load this kit", "Try again", "Go to store home". |
| No permission | n/a. |
| Without JS | Tier change by GET reload (`noscript` "Show this kit"); everything else is plain HTML. |
`document.title`: "{Kit} · Sannidhi" (tier not in the title; one canonical page).

## 8. Admin: kits list `/admin/kits`
**360:** h1 "Poojas & kits" (keeps the AdminNav label, 03a "Catalogue" pattern) → Kit sections sub-nav (Kits current) → primary "Add kit" (full width, 48 px) → GET search form: Input "Search kits" (helper "Name or Tamil name"), Select "Pooja" (All poojas · No pooja · each pooja, inactive ones "(inactive)"), Select "Status" (All · Active · Inactive), "Search" button → summary "Showing 1–25 of 31 kits" → kit cards → AdminPagination (25).
**Card / row:** thumbnail (48 px, `alt=""`) · kit name as the one link to `/admin/kits/<id>` (Tamil below, `lang="ta"`) · pooja or "No pooja" · "3 tiers (2 active)" · price range "₹999 – ₹2,299" · PriceCheckStatus summary ("Price check OK" or "1 tier needs attention") · StatusBadge · VisibilityLine short form. **Desktop:** table, caption "Kits", columns Image, Kit, Pooja, Tiers, Price, Price check, Status.
| State | Behaviour / copy |
|---|---|
| Empty | EmptyState h2 "No kits yet", text "Add your first kit. It stays hidden from the shop until you activate it. You can link it to a pooja now or later." Button "Add kit". |
| No results | "No kits match", "Check the spelling, or clear the filters.", Button "Clear search and filters". |
| Loading / Error | 03a §3 (BusyRegion; "We couldn't load kits" + Try again + reference id). |
| No permission | IO/FO/PC/PR/customer → 403; anon → sign-in with `next`. No "Poojas & kits" AdminNav item for them (01). |

## 9. Admin: create / edit kit `/admin/kits/new`, `/admin/kits/[id]`
**Create form (one column, max 640):** Input "Kit name" (required, ≤ 120, count) · Input "Tamil name (optional)" · SlugInput "Web address name" (helper "Used in the web address: /kits/{slug}"; live warning on an active kit) · Select "Pooja (optional)" ("None", then poojas, inactive labelled "(inactive)" with helper "This pooja is inactive, so the kit shows without it.") · Textarea "Description (optional)" (≤ 2,000, helper "The first lines show on the kit page; customers can read more.") · SortOrderInput "Display order" · primary "Create kit", ghost "Cancel".
On create: redirect to `/admin/kits/<id>`, toast "Kit created. It's inactive. Add a tier to set its contents and price.", focus on the "Add tier" button.
**Kit page (edit), 360 top to bottom:** AdminPageHeader (back "‹ Kits", h1 kit name, StatusBadge, VisibilityLine: "Live on the shop" · "Hidden: kit is inactive" · "Hidden: no active tier with items") → sub-nav → **ActivationPanel** (h2 "Shop status") → **h2 "Tiers"** → **h2 "Kit details"** (the create form plus Select "Shown first" listing active tiers, helper "The tier customers see first on the kit page.") → **h2 "Image"** (CategoryImageSection behaviour and copy, "Kit image (optional)"). Desktop: ActivationPanel in a right column (320 px, sticky), the rest left.
**Tiers list:** one card per tier in display order: h3 tier name (Badges "Shown first", "Popular") · price and mode ("₹1,499 · Fixed price" / "₹1,517 · Items total less 10%") · "12 included · 2 extras" · stock for staff: StockBadge plus "Can make 4 now" and "Limited by {item}" when the read provides them [Uncertain, §20 N3] · PriceCheckStatus · StatusBadge · link "Edit" (name "Edit tier {name}"). Below: secondary "Add tier" and, when tiers exist, ghost "Add a tier copying {last tier}" (→ `tiers/new?copy=<id>`). Empty: "No tiers yet. A tier is one version of the kit, like Basic or Complete, with its own contents and price." Button "Add tier".
**Activation checklist** (icon + text each, 03a §7 rules: only the required check blocks, the button is never disabled):
| Check | Met | Not met | Kind |
|---|---|---|---|
| Tier | "1 or more active tiers with included items" | "Needs an active tier with at least one included item" + link "Add tier" / "Go to tiers" | Required |
| Price check | "Every active tier passes the price check" | "{n} active tiers need a price check" + link "See price check" | Warning |
| Stock | "At least one tier is in stock" | "Every tier is out of stock: the shop will show 'Out of stock'" | Warning |
| Image | "Has an image" | "No image: the shop will show 'Image coming soon'" | Warning |
| Pooja | "Pooja '{name}' is active" | "Pooja '{name}' is inactive: the kit shows without it" | Warning (only when linked) |
- Activate: required check failing → inline `role="alert"` "Activate a tier with at least one included item first." and focus to its link. Else ConfirmDialog "Activate {kit}?", body "It will appear on the shop within a minute." plus warnings. Toast "{kit} is active. It will show on the shop within a minute." Focus to "Shop status".
- Deactivate: ConfirmDialog "Deactivate {kit}?", "It disappears from the shop within a minute. Nothing is deleted, and you can activate it again." It also appears on the home rail and pooja pages, so the body adds "It is also removed from the home page and the {pooja} page." when relevant.
**States:** validation ("Enter a kit name." · slug as 03a · "Keep the description to 2,000 characters or fewer.") · slug taken: "Another kit already uses this web address. Try adding the pooja name, like varalakshmi-kit-standard." · conflict 03a §9 (entity "kit") · error / session ended / forbidden / 404 as 03a §4 (forbidden copy "You don't have permission to change kits.") · no permission → 403.

## 10. Admin: tier editor `/admin/kits/[id]/tiers/new` and `/[tierId]`
**Purpose:** set one tier's contents and price and see at once whether the price is sensible. **10-minute target** (intent metric 5): a 3-tier, 15-item kit is about 15 item searches in total, not 40, because tiers 2 and 3 start as copies (§10.2). Walk-through on a 360 px phone: kit form 1 min · Basic with 10 items (≈ 15 s each) and a price 3 min · Standard = copy of Basic + 3 items + price 1.5 min · Complete = copy of Standard + 2 items + price 1.5 min · activate 1 min · image 1 min ≈ 9 min [Likely; measured on dev in the manual checklist].
**Layout (360, one column, max 640), top to bottom:** AdminPageHeader (back "‹ {kit}", h1 "Add tier" or "{tier} · {kit}", StatusBadge) → sub-nav → §10.1 → §10.2 → §10.3 → §10.4 → Save bar (§10.5). Nothing is sticky below 1024 px (keeps the small viewport free and never hides a focused field, WCAG 2.4.11). **Desktop (≥ 1024):** form left (max 640), right column (360 px, sticky) holds the Price check panel and the Save button.

### 10.1 Tier details (h2 "Tier details")
Input "Tier name" (required, ≤ 40, helper "What customers choose, like Basic, Standard or Complete.") · Input "Tamil name (optional)" · SlugInput (helper "Used in the web address: /kits/{kit}?tier={slug}") · Input "Short description (optional)" (≤ 80, helper "One line under the tier name, like 'Essential items for a simple pooja'.") [§20 N1] · Checkbox "Show the 'Popular' label" (helper when another tier has it: "Only one tier can carry it. Ticking this removes it from {tier}.") · SortOrderInput "Display order".

### 10.2 Contents (h2 "Contents") — the recipe editor
- **Start from (new tier only, first control):** Select "Start with the contents of" — "Nothing (empty tier)" · "{tier} ({n} items)" for each tier of this kit; helper "Copies the items and quantities, not the price." It is a GET form (`?copy=<tierId>`, Button "Copy"), so it works without JS; with JS the lines appear in place and the polite region says "Copied 10 items from Basic." Copying only fills the editor; nothing is saved until Save. After saving any tier, the success toast offers "Add another tier copying {tier}".
- **Counter line:** "{i} included · {e} optional extras · {total} of 40 lines" (`aria-live` off; it is read on demand). At 40 the search is replaced by "This tier has 40 lines, the most allowed. Remove one to add another." [Certain: intent rule].
- **ItemSearch:** `role="search"` `aria-label="Find items to add"`: Input type=search "Find an item" (helper "Product name, Tamil name or SKU"; 2+ characters; results after 300 ms of no typing; Enter searches at once). Results: up to 10 rows in a list under the field, each: product name and variant label (Tamil below), "SKU: {SKU}", price, staff StockBadge, "Inactive" StatusBadge when the variant or product is inactive (still addable: kits are often built before launch), and a 48 px button "Add" (name "Add {product}, {label} ({SKU})"). A variant already in the tier shows the text "In this tier" instead of a button. Summary in the polite region: "8 items found" / "No items match '{q}'. Check the spelling or try the SKU." With an exact SKU match, Enter in the field adds that variant directly.
  - After "Add": the line is appended to **Included** with Qty 1, the field keeps its text selected and takes focus back (so the next item is typed straight over it), and the polite region says "Added Camphor tablets, 50 g. 8 included items."
- **Included items** (h3 "Included in the kit price") and **Optional extras** (h3 "Optional extras, not in the price"): two `<ul>`s of RecipeLine cards, in the order added (no reordering in 04a [Likely]). Each RecipeLine: product, label, Tamil (`lang="ta"`), "SKU: {SKU}", "₹55 each · ₹110 for 2" (display only; totals come from the server, §10.4), flags ("Inactive", "Out of stock") as text with icon · quantity: Input "Quantity for {SKU}" (`inputmode="numeric"`, 1–999) between 44 px buttons "Decrease quantity of {SKU}" / "Increase quantity of {SKU}" · button "Make optional" / "Make included" (names "Make {SKU} an optional extra" / "Include {SKU} in the kit price"): the line moves to the other list, focus stays on the same line's moved button, polite "Camphor tablets moved to optional extras." · button "Remove" (name "Remove {SKU} from this tier"): no dialog (nothing is saved yet); focus moves to the next line's Remove, else the previous, else "Find an item"; polite "Removed Camphor tablets. Not saved yet."
- Without JS: the details and price fields work; the contents show as a read-only list with the note "Changing the contents needs JavaScript." (staff browsers; 03b no-JS precedent) [Likely].

### 10.3 Price (h2 "Price")
RadioGroup "Pricing" (required): "Fixed price" (hint "You type the price. It doesn't change when item prices change.") · "Calculated from the items" (hint "Items total, less an optional discount. It follows item price changes."). Fixed: MoneyInput "Kit price (₹)" (whole rupees, helper "Inclusive of all taxes."). Calculated: RadioGroup "Discount": "No discount" · "Percentage off" · "Rupees off", then Input "Discount (%)" (`inputmode="decimal"`, one decimal) or MoneyInput "Discount (₹)". Note (info icon): "Calculated prices are rounded to the nearest whole rupee (₹1,516.50 becomes ₹1,517)."

### 10.4 Live price check (h2 "Price check", PriceCheckPanel)
Recomputed by the server 500 ms after any change to contents or price (a read; nothing is saved). The panel is a `<section>`; its result line is the only `role="status"` part, announced once per settled change.
- `<dl>`: "Items total" ₹1,685 (sub-text "Included items at today's selling prices") · "MRP total" ₹1,920 · "Kit price" ₹1,499 (calculated: "₹1,517: items total less 10%, rounded") · "Customers save" "₹186 (11% off the items total)" or "Nothing".
- Result line (icon + text):
  - ok: "Looks right. The kit price is below the items total and the discount is within your {limit}% limit."
  - above_items_total: "The kit costs ₹{x} more than buying the items separately. Customers would be better off buying them one by one."
  - above_mrp_total: "The kit price is ₹{x} above the MRP total. A fixed price above the MRP total can't be saved."
  - discount_over_limit: "The discount is {p}%, more than your {limit}% limit. Check that this price is intended." Link "Change the limit" → `/admin/kits/price-check`.
- Always shown under it (ink-600, info icon): **"This check compares selling prices and MRP only. It doesn't know what the items cost you, so it can't tell you whether the kit makes a profit."** and "Optional extras are not part of these totals."
- Not yet checkable: "Add an included item and a price to see the price check." Updating: values dim, "Checking…" (static under reduced motion). Read fails: "We couldn't check the price just now. It is checked again when you save." (warning, not a blocker).

### 10.5 Save and tier status
Save bar at the end of the form (360) / under the panel (desktop): unsaved summary "Not saved: 3 items added, 1 removed, price changed" (only when dirty), primary "Create tier" / "Save tier" (48 px, full width on mobile), ghost "Cancel". One save writes details, the whole recipe and the price (contract: recipe replaced as a whole). Unsaved-changes guard applies (03a).
- Success (create): redirect to the tier page, toast "Tier {name} created. It's inactive. Activate it when the contents and price are right.", focus h1. Success (edit): toast "Tier {name} saved." and a link in the toast area "Add another tier copying {name}"; focus stays on Save; the panel shows the saved figures.
- Tier status panel (below the h1, h2 "Shop status"): StatusBadge, "Activate tier" / "Deactivate tier". Activate needs at least one included item and a price: else inline `role="alert"` "Add at least one included item and a price first." When the price is above the MRP total (an item's MRP dropped after saving): "The kit price is above the MRP total of its items ({mrp total}). Lower the price or change the items first." Dialogs: "Activate {tier}?" body "Customers can choose it once the kit is live." plus the price-check warning when not ok. "Deactivate {tier}?" body "Customers can't choose it any more." plus, when relevant, "This is the kit's last active tier. The kit will disappear from the shop." or "It is shown first; {next tier} will be shown first instead."
**States:**
| State | Behaviour / copy |
|---|---|
| Validation | "Enter a tier name." · "Choose fixed or calculated pricing." · "Enter the kit price in whole rupees, like 1499." · "Choose a discount type." · "Enter a percentage from 0.1 to 90." · "Enter whole rupees, like 100." · quantity "Enter a whole number from 1 to 999." ErrorSummary "Fix {n} problems to save" when 2+; focus to the first invalid field. |
| Fixed price above MRP total (refused on save) | On "Kit price (₹)": "The kit price can't be more than the MRP total of its included items ({mrp total}). Lower the price or change the items." Nothing saved; the panel shows above_mrp_total. |
| Too many lines (server) | FormAlert "A tier can have at most 40 lines. Remove {n} to save." |
| Discount at or above the items total | On "Discount (₹)": "The discount must be less than the items total ({items total})." Percentage or no discount: on that field or the "Pricing" group: "The price comes to less than ₹1. Add items or lower the discount." |
| Item became unavailable since added | Saved normally; the line shows "Inactive" or "Out of stock" and the panel/tier status reflect it (never silently removed). |
| Stale edit (`CONFLICT`) | ConflictAlert (03a §9, entity "tier"): "{actor} saved this tier at {time}, after you opened it. Your changes are not saved yet." Difference lines include "Contents — theirs: 12 items · yours: 14 items" and "Kit price — theirs: ₹1,499 · yours: ₹1,399". Buttons "Load their version" / "Save my version" (replaces their contents with yours; audited). |
| Error / session ended / forbidden / not found | 03a §4 copy ("We couldn't save the tier. Please try again." values kept); forbidden "You don't have permission to change kits."; admin 404. |

## 11. Admin: price check `/admin/kits/price-check`
**360:** h1 "Price check" → sub-nav → intro "Tiers whose price may need a look. Prices are checked against today's item prices, so a product price change can add a tier here." → the profit note (§10.4, same text) → **Limit form** (Card, h2 "Discount warning"): Input "Warn when a kit's discount is more than (%)" (0.1–90, one decimal, default 15) + "Save limit"; toast "Limit saved. {n} tiers need attention." → Select "Show" (All problems · Above MRP total · Costs more than the items · Discount over the limit) + "Apply" → summary "{n} tiers need attention" (`role="status"` after changes) → rows → AdminPagination (25).
**Row / card:** h3 "{kit} · {tier}" · PriceCheckStatus · figures "Kit price ₹2,499 · Items total ₹2,310 · MRP total ₹2,450" · mode ("Fixed price" / "Calculated, 25% off") · Badges "Kit inactive" / "Tier inactive" when so · link "Fix" (name "Fix price for {kit}, {tier}") → the tier editor. Order: active kits and tiers first, then above_mrp_total, above_items_total, discount_over_limit. **Desktop:** table, caption "Tiers needing a price check".
| State | Behaviour / copy |
|---|---|
| Empty | Success icon, h2 "Every tier passes the price check", text "Kits appear here when an item price change or a discount puts them outside the rules." |
| No results for "Show" | "No tiers have this problem." Button "Show all problems". |
| Limit validation | "Enter a percentage from 0.1 to 90." |
| Loading / error / no permission | 03b §6 patterns ("We couldn't load the price check"). |

## 12. Admin: poojas `/admin/kits/poojas`, `/new`, `/[id]`
List (03a list pattern): h1 "Poojas" → sub-nav → "Add pooja" → search "Search poojas", Select "Type" (All · each type · "No type"), Select "Status" → cards: image, name (Tamil below), type, "2 kits (1 active)", StatusBadge; one link per card. Empty: "No poojas yet" / "Add the poojas you make kits for, like Ganapathy Homam. Customers can browse kits by pooja." Button "Add pooja".
Form: Input "Pooja name" (≤ 120) · "Tamil name (optional)" · SlugInput (/poojas/{slug}) · Select "Pooja type (optional)" ("None"; inactive types labelled) with link "Manage pooja types" · Textarea "Description (optional)" (≤ 2,000) · SortOrderInput · Image section (as §9). Create → edit page, toast "Pooja created. It's inactive.". Edit page adds the ActivationPanel-lite: StatusBadge, "Activate pooja" / "Deactivate pooja"; deactivate body adds "{n} active kits link to it. They stay on the shop without the pooja link." [Likely, §20 N5]. Activate with no visible kit warns "No active kits yet: the pooja page will say kits are coming soon." States, slug-taken ("Another pooja already uses this web address."), conflict, errors: as §9.

## 13. Admin: pooja types `/admin/kits/types`
One page: h1 "Pooja types" → sub-nav → intro "Types group poojas on the shop, like Homam, Vratam or House pooja." → Card "Add a type": Input "Type name" (≤ 40), "Tamil name (optional)", SortOrderInput, "Add type" (new types start inactive; toast "Type {name} added. It's inactive.") → list (table ≥ 1024, cards below): name (Tamil below), "4 poojas", StatusBadge, "Edit" (inline form, name "Edit type {name}"; Save / Cancel; focus returns to "Edit") and "Activate" / "Deactivate" (ConfirmDialog; deactivate body "Its chip disappears from the Poojas page. Its {n} poojas stay on the shop under All."). Empty: "No pooja types yet. Add one to start grouping poojas." Conflict / errors as §9.

## 14. Touch-ups to 03a screens (kit usage warnings; SA only)
Read on the server when the page or dialog opens; advisory, never blocking [Certain: intent]. Lists name at most 5 kits then "and {n} more"; each kit names its tiers.
- **Product deactivate dialog** (03a §7): adds "This product is included in {n} active kits: {Kit (Standard, Complete)}, …. Those tiers will show 'Out of stock' until it's active again." and, for extras, "It is an optional extra in {k} kits and will stop showing there."
- **Variant deactivate dialog** (03a §5): the same two lines for that variant.
- **Variant edit form** (03a §5), under Price: KitUsageNotice (info, `role="note"`): "Used in {n} kits: {list}. Changing the price changes calculated kit prices and can move fixed-price kits into the price check." Link "See price check".
- **Variants list:** a line "In {n} kits" on each variant card that is used (text, no icon-only cue).
- Impact read fails → "We couldn't check which kits use this." and the dialog stays confirmable (03a D8 pattern). IO screens are unchanged (IO has no kits access).

## 15. Focus and announcements (summary)
| After | Focus | Announced |
|---|---|---|
| Storefront tier change (JS) | Stays on the radio | "{Tier} selected. ₹1,499. In stock." (polite) |
| Pooja type chip / kit page link | New page (normal navigation, skip link first) | — |
| Item search settles | Stays in "Find an item" | "{n} items found" |
| Add item | "Find an item" (text selected) | "Added {item}. {n} included items." |
| Make optional / included | Same line's moved button | "{item} moved to optional extras / included items." |
| Remove line | Next line's Remove, else previous, else "Find an item" | "Removed {item}. Not saved yet." |
| Copy tier (JS) | Counter line (`tabIndex=-1`) | "Copied {n} items from {tier}." |
| Price check settles | Unchanged | Result line once (`role="status"`) |
| Save with errors | First invalid field | ErrorSummary `role="alert"` when 2+ |
| Save success | h1 (create) / Save button (edit) | Toast |
| Activate / deactivate | "Shop status" heading | Toast |
| Conflict / refusal | Alert heading | `role="alert"` |
No action leaves focus on `body`.

## 16. Copy and titles (English; Tamil later by key)
Storefront (`kits.*`): "Pooja Kits", "Poojas", "Popular Pooja Kits", "View all", "Explore kits", "Ready-made kits for all your poojas", "Choose your kit", "Show this kit", "Popular", "For {pooja}", "What's in the kit", "{n} items, all included in the price", "Optional extras", "Often used with this kit. Not included in the kit price; each is sold separately.", "Qty {n}", "You save {amount} compared with buying these items separately ({items total}).", "Kits for {pooja}", "{n} kits" / "Kits coming soon", "Pooja types", "All", and the state copy in §3–§7.
Admin (`adminKits.*`): section and sub-nav labels "Kits", "Poojas", "Pooja types", "Price check", "Price check ({n})", "Kit sections"; field labels and state copy as quoted in §8–§14; PriceCheckStatus labels (§2).
Titles: storefront "Poojas · Sannidhi", "{Type} poojas · Sannidhi", "{Pooja} · Sannidhi", "Pooja Kits · Sannidhi", "{Kit} · Sannidhi". Admin: `/admin/kits` "Poojas & kits · Sannidhi" (as the shipped section page), then "Add kit · Admin", "{Kit} · Admin", "Add tier · {Kit} · Admin", "{Tier} · {Kit} · Admin", "Price check · Admin", "Poojas · Admin", "Add pooja · Admin", "{Pooja} · Admin", "Pooja types · Admin" (each + " · Sannidhi").

## 17. Accessibility acceptance criteria
Playwright (Chromium, 360×740 and 1280×800) with `@axe-core/playwright` (wcag2a, wcag2aa, wcag21aa, wcag22aa). Storefront tests are read-only; every admin save/activate test is `@writes` (ephemeral stacks only).
Fixtures (invented): a pooja type pair; 3 poojas (one with kits, one without, one inactive); kit A with 3 tiers (Basic in stock, Standard "Popular" and default, Complete out of stock because one included item has 0 available), 12 included lines on Standard, 2 optional extras (one out of stock); kit B with one tier; kit C inactive; one tier per price-check status; a variant used in 2 kits; Tamil names on one pooja, kit and tier.
- **A11Y-1 (axe clean):** Given every route in §1 in each state in its tables (storefront: empty, filtered, single-tier, out-of-stock tier, all tiers out; admin: empty lists, validation errors, conflict, price check in each status, activation dialogs, 03a dialogs with the kit warning), When axe runs at 360 and 1280 px, Then there are 0 violations.
- **A11Y-2 (360 px, no sideways scroll):** Given each A11Y-1 screen at 360×740, including a tier editor with 40 lines and 60-character product names, Then `scrollWidth <= 360`; the type chips and sub-nav wrap; admin tables are cards with an h3 each.
- **A11Y-3 (3 taps, intent metric 5):** Given home at 360 px, When the user activates a KitCard in "Popular Pooja Kits", Then the kit page shows the default tier's price and the "What's in the kit" list without further taps; and from the main nav, Menu → "Pooja Kits" → a kit card reaches the same in 3 taps.
- **A11Y-4 (tier chooser):** Given kit A, Then `getByRole('group', { name: 'Choose your kit' })` holds 3 radios; arrow keys move the selection; price, StockBadge, saving line and contents change to the fixture values; the URL `tier` updates without a new history entry; the polite region reads "{Tier} selected. {price}. {stock}." Given kit B, Then no such group exists.
- **A11Y-5 (out-of-stock tier):** Given kit A's Complete tier, Then its radio card shows the text "Out of stock", it stays selectable, selecting it shows "This kit is out of stock right now. Another kit is available above.", and no element contains a stock number.
- **A11Y-6 (included vs extras):** Given Standard, Then "What's in the kit" and "Optional extras" are h2s; the extras section contains no checkbox, radio, spinbutton or button; each row's only interactive element is a product link; the extras intro text says the items are not in the kit price; an out-of-stock extra leaves the tier "In stock".
- **A11Y-7 (absent mockup items):** Given home, `/poojas`, a pooja page, `/kits` and a kit page, Then 0 elements named /add to cart/i, /wishlist/i, /customi[sz]e/i, /reviews?/i or /festival/i (outside the nav's "Coming soon" item), and 0 spinbuttons.
- **A11Y-8 (no-JS):** Given JavaScript disabled, When the user follows a type chip, opens a kit, chooses a tier and presses "Show this kit", Then the right tier renders (`?tier=`); on the tier editor the price fields save and the "Start with the contents of" copy works via `?copy=`.
- **A11Y-9 (nav and home links live only with data):** Given no visible kit or pooja, Then "Pooja Kits" and "Poojas" carry "Coming soon" with no link, the Offerings card has no link and the rail is absent. Given fixtures, Then both are links with 200 targets, `aria-current="page"` on their pages, "Explore kits" → `/kits`.
- **A11Y-10 (keyboard recipe journey, intent metric 5):** Given SA at 360 px with keyboard only, When they create a tier, type an SKU and press Enter, add 2 more items via "Add", raise one quantity with "Increase quantity of {SKU}", make one optional, remove one, choose "Calculated from the items", "Percentage off", 10, and Save, Then focus moves as §15 says at each step, each announcement occurs once, and the saved tier matches.
- **A11Y-11 (copy a tier):** Given Basic with 10 lines, When SA opens "Add a tier copying Basic", Then the editor holds the same 10 lines and quantities, no price, "Copied 10 items from Basic." is announced (JS), and nothing is saved until Save.
- **A11Y-12 (price check reads plainly):** Given one tier in each status, Then the panel's result line is the §10.4 text with an icon, the profit note is present on the tier editor and the price-check page, the word "margin" and "profit" appear only in that note, and the result is announced once after edits settle (debounced; 5 quick quantity changes → 1 announcement).
- **A11Y-13 (refusal shows numbers):** Given a fixed price above the MRP total, When saved, Then "Kit price (₹)" is `aria-invalid` with the MRP-total message naming the amount, focus is on it, and nothing is written.
- **A11Y-14 (stale edit):** Given two SA sessions on one tier, When both save, Then the second sees ConflictAlert with the contents and price differences, focus on its heading, and nothing of theirs is overwritten until "Save my version".
- **A11Y-15 (labels and names):** `getByLabel` resolves "Kit name", "Tier name", "Find an item", "Kit price (₹)", "Discount (%)", "Discount (₹)", "Warn when a kit's discount is more than (%)", "Pooja type (optional)"; groups "Pricing", "Discount", "Choose your kit"; every repeated control names its item ("Add {product}, {label} ({SKU})", "Quantity for {SKU}", "Remove {SKU} from this tier", "Edit tier {name}", "Fix price for {kit}, {tier}").
- **A11Y-16 (targets):** Given 360 px, Then chips, tier cards, KitCards, quantity buttons, Add/Remove/Make optional buttons and sub-nav links are ≥ 44 × 44 px, primary buttons 48 px tall, none overlapping.
- **A11Y-17 (colour never alone):** Stock, PriceCheckStatus, "Popular", "Inactive", included-vs-extra sections each carry text (and an icon where shown); a forced-colors screenshot still tells them apart; no gold-400/500 text on ivory.
- **A11Y-18 (headings, titles, landmarks):** Exactly one h1 per page; sections are h2 in visual order (kit page: "What's in the kit", "Optional extras"; tier editor: "Tier details", "Contents", "Price", "Price check"); titles as §16 and unique; "Kit sections" and "Pooja types" are `nav` landmarks with `aria-current`.
- **A11Y-19 (Tamil-ready):** Given Tamil names, Then admin lists, the tier editor and search results show them with `lang="ta"`, wrapping at 360 px; storefront pages render English names only.
- **A11Y-20 (03a kit warnings):** Given a variant used in 2 active kits, When SA opens its deactivate dialog, Then the body names both kits and tiers and says they will show "Out of stock"; confirming still works; the variant edit form shows the "Used in 2 kits" note; IO sees none of this.
- **A11Y-21 (reduced motion):** Given `reducedMotion: 'reduce'`, Then transitions ≤ 0.01 s and busy states show static "Loading…" / "Checking…".

## 18. UX questions (recommendations adopted; see §0)
- **UQ1 Tiers and activation steps.** New tiers start inactive (consistent with all new rows). To save three confirmations, the kit's Activate dialog offers a ticked checkbox "Also activate {n} tiers that have included items and a price". **Recommend yes.** Alternative: tiers start active while their kit is inactive (fewer controls, but a tier added later to a live kit would go live half-built).
- **UQ2 Per-item "Out of stock" in the kit contents** (§7.4). **Recommend yes:** customers see why a tier is unavailable; it reveals only a status already public on the product page. Alternative: tier-level line only.
- **UQ3 Item prices on the kit page.** **Recommend no per-item prices for included items** (the saving line already compares with buying separately; a long price list reads like an invoice); extras show their own price because they are bought separately. Alternative: show each item's price for full transparency.
- **UQ4 Copy recipes across kits** (e.g. start the Navagraha kit from the Ganapathy kit). **Recommend later:** copy within a kit meets the 10-minute target; cross-kit copy adds a kit picker on a phone.
- **UQ5 Kit image alt text.** **Recommend the category pattern (no alt field, `alt=""`)** because the contents are listed as text beside it. Alternative: an alt field like product images (more typing per kit).
- **UQ6 Default tier when it is out of stock** (§7.2). **Recommend: show the first in-stock tier instead**, so a shared kit link rarely opens on "Out of stock". Alternative: always the admin's default.
- **UQ7 Reordering recipe lines.** **Recommend none in 04a** (order added; copies keep order). Alternative: move up/down buttons (2 more 44 px buttons per line at 360 px).

## 19. Conflicts
- **K1 Existing approved tests that change (Raja's OK needed, tester edits only after it is logged):** (a) `e2e/admin/admin-shell.spec.ts`: `/admin/kits` is in `COMING_SOON` (h1 = section label, "Coming soon" badge, A11Y-16 title loop). After 04a the page is the kits list with no badge; h1 and title stay "Poojas & kits", so it moves to the live list like 03a's D5 change. (b) `e2e/catalogue/home.spec.ts` "every link in main leads somewhere real (Kits / Prohithar offerings are not links)" asserts 0 links named /pooja kits|prohithar/: with a seeded visible kit, "Explore kits" and "Popular Pooja Kits" links exist. The no-data case still holds; the assertion must become conditional on fixture kits [Certain: test text read].
- **K2 Calculated price and the "above items total" check.** Rounding half up can make a calculated tier with no discount ₹0.01–₹0.50 above its items total (items total ₹49.50 → price ₹50), which would flag `above_items_total` on a tier the admin cannot fix. Recommend Part A treat a calculated tier whose only excess comes from rounding as `ok` (or compare against the rounded items total).
- **K3 Contract gaps, not contradictions:** tier short description, "Popular" (at most one per kit), default tier, tier slug, per-item public status and staff "can make n" figures are not in the contract; see §20.
No other disagreement with the contract.

## 20. Notes for other roles
- **Architect:**
  - N1: Tier needs `name`, `name_ta`, `slug` (unique per kit, for `?tier=`), optional short description (≤ 80), `is_popular` (at most one per kit, enforced by the server: setting it clears the other), display order; kit needs a default tier (must be active; when it is deactivated, the first active tier by display order takes over).
  - N2: The public kit read returns, per visible tier: price, items total, saving, `stock_status`, Popular, short description, included lines (product name, label, qty, product slug when visible, and a sellable/out-of-stock flag only), extras (same plus price for the quantity and stock status). No numbers, costs or ids beyond what 02 already exposes.
  - N3: Admin reads: tiers with mode, price, counts, price-check status, availability count and the limiting item (staff-only numbers); item search over variants including inactive ones (product, label, Tamil, SKU, price, staff status), ≤ 10 results; kit usage of a product/variant (kits, tiers, role) for §14.
  - N4: A **price-check preview read** taking an unsaved recipe and pricing (lines, mode, discount, fixed price) and returning items total, MRP total, kit price, saving and status, computed by the same function as the saved check, so preview and save never disagree (03b N3 pattern). Debounced at 500 ms by the UI.
  - N5: Confirm that kits linked to an inactive pooja stay visible without the pooja link, and that poojas whose type is inactive stay visible under "All".
  - N6: Error codes for: fixed price above MRP total (with the MRP total in details), > 40 lines, activation without an included item, discount ≥ items total, slug taken (kit, tier, pooja), `CONFLICT`, `FORBIDDEN`. Copy is keyed by them.
  - N7: Nav/home/rail visibility ("any visible kit / pooja") should be one cheap cached read, shared by the header and home.
- **Tester:** use §16/§17 accessible names as locators; storefront kit tests are hosted-safe reads only on fixture data; K1 lists the two approved tests that need Raja's OK; assert no stock numbers on kit pages (02 AC-13 pattern) and that the profit note is present wherever a price check is shown.
- **Builder:** extend `nav-items.ts` with a server-decided href (no dead links); move `/admin/kits` off ComingSoon; reuse SubNav, RadioGroup, CategoryImageSection, ConflictAlert, ResultBox patterns; never compute a kit price, total or status in TypeScript; never render a disabled primary button as the only explanation of a rule; no drag and drop.

---
# Part C — Test strategy (tester)
Feature: 04a-poojas-kits · Author: Claude (tester) for Raja · Status: draft for the spec gate · Date: 2026-12-23
Inputs: intent.md (approved 2026-12-23), Part A (AC-1–38, FR, NFR, §4.2 SQL), Part B (screens, A11Y-1–21), architecture.md (Release & regression policy, zero growth, test paths), 03b spec Part C (format), the shipped tests (`supabase/tests/00–36`, `tests/**`, `e2e/**`), `supabase/seed.sql`, `.github/workflows/{ci,regression,apply-dev-migrations}.yml`, `src/proxy.ts`, `src/server/supabase/proxy.ts`, `scripts/dev-db/row-counts.sql`.
Tests assume Part A D1–D8 as recommended and the resolutions proposed in §8; if Raja picks otherwise, the affected rows are rewritten before build. Error codes are Part A §3's. No test is written at this stage.

## 1. Levels and tags
Levels as 03b Part C §1: **U** Vitest unit (fakes, no DB) · **DB** pgTAP (`supabase/tests/NN_*.test.sql`, one rolled-back transaction per file, own `tst-p4x-…` rows) · **DBM** multi-connection Vitest (`tests/db/**`, host-guarded by `pg-local.ts`, `race.ts` "held"/"together") · **E** Playwright (mobile-360, desktop; `exclusive` for `@local-only`) · **P** perf (`tests/perf/**`, throwaway stack) · **S** smoke.
- **`@writes`**: every E test that saves, activates, deactivates, previews a recipe (the preview is a read, but every test that opens a tier editor on seeded rows seeds first), replays an action, or seeds through the owner connection, **including refused submissions**. Ephemeral only.
- **`@writes @local-only`** (project `exclusive`): tests whose assertions depend on global storefront state: (a) A11Y-9 "no visible kit or pooja" (deactivates every active kit and pooja via the owner, restores in `finally`); (b) storefront lists after an admin activation (AC-20/23 on a new kit); (c) AC-14 drift reaching storefront HTML.
- **hosted-safe (no tag)**: GET-only as the fixed fixture users on the 04a fixture kits (§3): storefront pages and API, admin kit list / kit page / tier editor **opened but not saved**, price-check list, the access matrix, 03a dialogs opened and cancelled with `expectNoActionCall`. Hosted guard: §3.4.
- **`@smoke`**: anon only: `/kits`, `/poojas` → 200 (empty state is valid on prod), `/api/v1/kits` → 200 `{data:[]…}` shape, `/admin/kits/**` → 307 sign-in. No fixture dependence, nothing that writes.
- DB, DBM, P, U never run hosted.
- **Tag guard:** the 03a guard in `smoke-tags.test.ts` matches only `/admin/(catalogue|inventory)` specs [Certain: l. 354–355]. Rather than edit it, a new `tests/unit/ci/smoke-tags-kits.test.ts` applies the same rules to `e2e/**/kits-*.spec.ts`, `e2e/**/admin-kits-*.spec.ts`, `e2e/**/poojas*.spec.ts` and to tests naming `/admin/kits`, with write helpers listed in `KIT_WRITE_HELPERS` (`e2e/helpers/admin-kits.ts`). No approved test changes for this.

## 2. Traceability (regression = stays in the suite forever)
New pgTAP files (next free after 36): **37** `kits_schema` · **38** `kit_price_core` · **39** `save_kit_tier` · **40** `kit_activation` · **41** `kit_availability` · **42** `kit_admin_reads` · **43** `kit_public_reads` · **44** `kits_security` · **45** `kit_fixture_contract`. DBM: `tests/db/kit-tier-race.test.ts`, `tests/db/kit-seed-idempotency.test.ts`. Perf: `tests/perf/kits-speed.test.ts`. Smoke: `e2e/smoke/kits-gate.spec.ts`. Admin E: `e2e/admin/kits-*.spec.ts`; storefront E: `e2e/catalogue/{kits,poojas,kits-home-nav,kits-no-stock-leak}.spec.ts`, `e2e/api/kits.spec.ts`; a11y: `e2e/a11y/{kits,admin-kits}-*.spec.ts`.

### 2.1 Acceptance criteria
| Id | Level | Planned tests (file: cases) | Where / tag |
|---|---|---|---|
| AC-1 types | DB, U, E | **37**: insert as SA with `is_active` true → `NEW_ROW_INACTIVE`; as postgres → allowed; name 0/41 chars, bad slug → `23514`; no DELETE grant. **40**: activate/deactivate → one `pooja_type.activated|deactivated` entry, `source='app'`; name edit → no audit. U `admin-kits-service.test.ts`: create via `createIdempotent` (id = `idFromKey`, 03a vectors), update via `updateWithToken` (stale → `CONFLICT`). E `kits-poojas.spec.ts` (types page) add/edit/activate | DB; U; E `@writes` |
| AC-2 poojas | DB, U, E | **37**: lengths 120/2,000, `IMAGE_PATH_MISMATCH` for `poojas/<other id>/…` and for `kits/<own id>/…` on a pooja; `fixtures/lotus.svg` accepted; type FK restrict. **40**: activation with no kits allowed; audit. U: image upload/attach generalised (`entity:'poojas'`); category wrappers unchanged (03a `admin-images-service.test.ts` stays green). E `kits-poojas.spec.ts`: create → inactive toast, activate, image (local Storage only) | DB; U; E `@writes` |
| AC-3 kits | DB, U, E | **37**: `kits_default_tier_fk` / `kits_popular_tier_fk` refuse a tier of another kit (`23503`); insert active as SA → `NEW_ROW_INACTIVE` (fires before the tier guard: trigger-name order). **40**: audit `kit.updated` with `{old,new}` for `default_tier_id`, `popular_tier_id`, `pooja_id`; name/description edits → none. E `kits-kit.spec.ts` | DB; U; E `@writes` |
| AC-4 one save | DB, U, E | **39**: new tier → inactive, lines in submitted order (`sort_order` = 10·n), whole recipe replaced on edit (removed line gone, new line present, same tx); 0 and 40 lines OK, 41 → `KIT_LINES_INVALID`; qty 0/1000/`"2"`/1.5 → `KIT_LINES_INVALID`; duplicate (variant, role) → same; same variant as included **and** optional → OK; inactive variant and inactive product accepted; unknown uuid → `VARIANT_UNAVAILABLE` `detail.variant_ids`; nothing written on any refusal (counts of tiers, lines, audit). U validation `TierInput` (40/41 lines, dup refine path `lines`, blank qty → NaN refused, `.strict()`), `toDbLines` keeps order. E `kits-tier-editor.spec.ts` | DB; U; E `@writes` |
| AC-5 replay / conflict | DB, U, DBM, E | **39**: identical resubmit with and without token → `replayed=true`, 0 audit, `updated_at` unchanged; create retry with other values → `IDEMPOTENCY_CONFLICT`; stale token + other values → `KIT_TIER_CHANGED` `detail.updated_at`; **replay before stale** (old token, same values → replay); retry after a later price change is still a replay (replay precedes `PRICES_CHANGED`). U errors: `KIT_TIER_CHANGED` → `CONFLICT {updatedAt}`. DBM (f) §5. E: double-click Save, aborted response + "Try again" → one tier, one audit | DB; U; DBM; E `@writes` |
| AC-6 pricing modes | DB, U | **38** on `private.kit_price` and through `save_kit_tier`: every Part A example, hand-checked against the SQL [Certain]: 39 900 −1000 bp → 35 900; 4 500 −1000 bp → 4 100; 4 950 none → 4 900 (D3); 4 949 −10 bp → 4 900; 51 900 − 10 000 → 41 900; 4 000 − 5 000 → 0 (save → `KIT_PRICE_TOO_LOW`); plus 15 150 none → 15 100 (never above items) and Part B's 168 500 −1000 bp = 151 650 → 151 700 (rounds up when below items); shape CHECK: fixed 99/150/100 000 100 paise, percent 5/9 010/15 bp, amount 150/10 000 100 → `KIT_PRICING_INVALID`; `pg_get_functiondef` of `kit_price` has no `float|double|real`. U: `PercentOneDecimal` "12.5"→1250, "0.1"→10, "90"→9000, "90.1"/"0"/"1.25"/"1e1" fail; `WholeRupees` "1,499"→149900, "49.50" fail; negative control: a `Number(x)*100` reference fails on "0.7"/"1.1"; TS never computes a price (service test: preview/save responses come only from the rpc row) | DB; U |
| AC-7 save rules | DB, U, E | **39**: fixed above MRP total → `KIT_PRICE_ABOVE_MRP` with `detail {price_paise, mrp_total_paise}`, 0 writes; price < ₹1 → `KIT_PRICE_TOO_LOW`; inactive tier with 0 included (only extras or none) saved; active tier emptied → `KIT_TIER_NEEDS_ITEM`. U errors: field `fixedPrice` + `{pricePaise, mrpTotalPaise}` ints only; `discountValue`; `lines`. E A11Y-13 | DB; U; E `@writes` |
| AC-8 prices seen | DB, DBM, E | **39**: seen price or MRP ≠ current → `PRICES_CHANGED` `detail.variant_ids` sorted, 0 writes; omitted seen values skip the check. DBM (b). E `kits-conflict.spec.ts`: open editor, `setPriceViaSql`, Save → "prices changed" alert, preview re-run, nothing saved | DB; DBM; E `@writes` |
| AC-9 popular | DB, E | **39**: tick on tier B while A holds it → `kits.popular_tier_id` = B in the same save, one `kit.updated` audit; untick → null; replay ignores order. **43**: `is_popular` only on an active tier | DB; E `@writes` |
| AC-10 default & activation | DB, DBM, E | **40**: (a) each refusal code; (b) first activated tier becomes default; (c) kit activation with inactive/null default → `KIT_NEEDS_ACTIVE_DEFAULT_TIER`; set default of active kit to an inactive tier → same; (d) deactivate default → next active by `sort_order, name, id`; last active → kit deactivated, both audited, return row names new default and `kit_is_active`; (e) as postgres: `update kit_tiers set is_active=false` on an active kit's default → `KIT_DEFAULT_TIER`; activation of an empty tier → `KIT_TIER_NEEDS_ITEM`; (f) DBM (c), (e). **Conflict K2 case** (§8): inactive kit, default A deactivated, B activated → B becomes default | DB; DBM; E `@writes` |
| AC-11 live preview | DB, U, E | **42**: `admin_kit_tier_preview` row = `kit_tier_quotes` of the same values after save (property: 20 random drafts saved, preview == `admin_kit_tiers` row field by field); writes nothing (audit, tiers, lines, `updated_at`); nil `p_tier_id` OK; unknown variant → `VARIANT_UNAVAILABLE`; IO/customer `42501`. U component `PriceCheckPanel`: shows server numbers only, debounced 500 ms (fake timers: 5 changes → 1 call) | DB; U; E `@writes` |
| AC-12 audit | DB | **39**: `kit_tier.created|updated` key set exactly `{source, kit_id, changes, lines?, quote}`; `changes` only for the six named fields; `lines {old,new}` only when the recipe changed; `quote` = returned figures; description-only edit → `kit_tier.updated` with `changes {}` and no `lines`; replay → none. **40**: trigger audits, `source` `app` / `service_role` / `database`; audit rows still append-only (01 trigger) | DB |
| AC-13 status | DB, U | **38**: order of precedence (a tier both above MRP and over items → `above_mrp_total`); exact limit `(items−price)·10000 = limit·items` → `ok`, +1 paise discount → `discount_over_limit`; 0 included → null; `discount_bp` negative when price > items. **42**: limit edit as SA (token, audited `store_setting.updated`), 9/9 010/15 bp → `23514`; IO update → 0 rows. U `KitDiscountLimitInput` | DB; U |
| AC-14 drift | DB, E | **41**: 03a single price edit and 03b `bulk_price_apply` on a calculated tier's variant → next quote follows (₹409 −10 % → ₹368 as Part A §4.6); fixed tier keeps price and moves to `above_items_total`; MRP drop below a fixed price → `above_mrp_total` and `out_of_stock` (D2); product edits never refused. E `kits-visibility.spec.ts` `@writes @local-only`: price edit → kit page HTML shows the new price on next GET; `/api/v1/kits/{slug}` carries `s-maxage=60` (header only, no sleep) | DB; E `@local-only` |
| AC-15 list | DB, E | **42**: seeded statuses → exactly the non-ok, non-null tiers (set equality with a direct query over all tiers), inactive kits/tiers included with flags, order rule, `p_status` filter, clamps, `total_count`, `limit_bp`. E `kits-price-check.spec.ts` hosted-safe on fixtures: exactly 3 rows in Part C §3 order; `?show=` filters; empty and no-result states `@writes` (own DB not possible hosted) | DB; E |
| AC-16 usage | DB, U, E | **42**: one row per (variant, tier line), both roles, inactive kits included, order; IO 0 rows. U `catalogue-kit-usage-pages.test.tsx`: 03a product page, variants list, variant edit and `/admin/catalogue/prices` make **one** `admin_kit_usage` call (prices: ≤ 500 preview ids), SA only (IO: none), after the guard; a thrown or `{error}` read renders "We couldn't check which kits use this." and never throws (keeps `stock-touchups-pages.test.tsx` green: its session client is `{}`). E `kits-usage-warnings.spec.ts` (A11Y-20) | DB; U; E split |
| AC-17 rule | DB | **41**: every branch of `kit_line_rank` and `kit_tier_quotes`: reserved counted, `on_hand−reserved < 0` → 0, qty 3 with 8 available → 2 kits, inactive variant / inactive product → 0 and `out_of_stock`, inactive category ignored (sellable), `low_stock` when any included line ≤ its threshold, optional extras never change the tier, each extra's own status for its qty; 0 included, price 0, price > MRP → `out_of_stock` with `available_kits` 0 | DB |
| AC-18 correctness | DB | **41**: `results_eq` of `kit_tier_quotes(all tiers)` (status, available) with an independent direct SQL of AC-17 over the whole DB, plus own rows covering the six named cases; holds on any seed | DB |
| AC-19 no numbers | DB, U, E | **43**: recursive key scan of `catalogue_kit` / `catalogue_pooja` JSON and column lists of the four table functions: no `on_hand`, `reserved`, `available*`, `threshold`, `updated_by`, `*_id`. U `catalogue-kits-service.test.ts`: DTOs built field by field (extra rpc keys dropped). E `kits-no-stock-leak.spec.ts` (02 pattern): HTML and JSON of `/kits`, a kit, `/poojas`, a pooja, 4 API routes contain no fixture on-hand values or uuids | DB; U; E hosted-safe |
| AC-20 menu & home | U, E | U `main-nav-offerings.test.tsx`: `mainNavItems({hasKits,hasPoojas})` 4 combinations, Festivals/Offers/Prohithar never linked; `getOfferingsForRequest` called once per request (header + home share it); **rpc error or missing function → `{false,false}`, page renders** (§3.4). E `kits-home-nav.spec.ts` hosted-safe: links, `aria-current`, "Explore kits" → `/kits`; no-data branch: A11Y-9 `@local-only` | U; E split |
| AC-21 / AC-22 poojas | DB, U, E | **43**: order, type filter, inactive-type pooja under All with null type, `kit_count` counts active kits only, `INVALID_PAGE` (0/49 limit, −1/10 001 offset), types list only with ≥ 1 active pooja; unknown/inactive slug → null. U params (lenient pages, strict API). E `poojas.spec.ts`: chips, `?type=` unknown ignored, "Kits coming soon", 404 | DB; U; E hosted-safe |
| AC-23 kit list & rail | DB, E | **43**: card price = min in-stock tier price, else min of all; `stock_status` = best; OOS kits last; `tier_count`; **K4 case** (§8). E `kits.spec.ts`: cards found by slug (never totals: parallel `@writes` kits may exist, they use `sort_order ≥ 9000`), rail ≤ 4 in admin order | DB; E hosted-safe |
| AC-24 kit page | DB, U, E | **43**: tiers ordered, `is_default`, `saving_paise` 0 when price ≥ items, line of a hidden-category product: name, label, qty, status only (slug/sku/price/image null), tier still sellable; inactive kit → null. U `getKitBySlug` selected tier: valid `?tier=`, hidden/unknown ignored, default OOS → first in-stock, all OOS → default. E `kits.spec.ts` + A11Y-4/5/6; "Inclusive of all taxes"; no Add to cart (02 `expectOutOfScopeAbsent`) | DB; U; E hosted-safe |
| AC-25 API | U, E | U `kits-routes.test.ts`: 4 routes, strict query (`pageSize` 49 → 400, `tier` bad slug → 400), 404 `NOT_FOUND`, 01 error shape, 02 cache headers, `405` on non-GET. U `proxy-public-cache-kits.test.ts` (**gap G1**): no Set-Cookie on the four paths. E `e2e/api/kits.spec.ts` hosted-safe | U; E |
| AC-26 unchanged storefront | all | every 02 test unchanged; E: `/shop?q=<fixture kit name>` returns no kit card; **43**: 02 read functions' definitions unchanged (md5 of `pg_get_functiondef` pinned in `migration-04a-scope`) | as owners |
| AC-27 pages | U, E, S | U `kits-pages-require-role.test.ts`: every `/admin/kits/**` route × 7 principals, guard before any read, SA render with `{data:null}`; bad/foreign ids → admin 404. E `kits-access.spec.ts` (GET matrix, hosted-safe). S `kits-gate.spec.ts` | U; E; S |
| AC-28 actions | U, E | U `kits-actions.test.ts`: every action × IO/FO/PC/PR/customer → `FORBIDDEN`, anon → `UNAUTHENTICATED`, **before parsing** (malformed body still `FORBIDDEN`); `action-roles.test.ts` unchanged. E `kits-forbidden-writes.spec.ts`: captured SA save/activate/preview replayed as IO and customer → error, 0 rows | U; E `@writes` |
| AC-29 functions | DB | **44**: Part A table cell by cell (15 functions × SA, IO, FO, PC, PR, customer, anon, service_role); `prosecdef`, `search_path=""`, volatility | DB |
| AC-30 tables | DB | **44**: anon `42501` on all six; IO/FO/PC/PR/customer 0 rows; SA insert/update on types/poojas/kits/settings; nobody inserts/updates/deletes `kit_tiers`, `kit_tier_components` directly (`42501`); no DELETE anywhere; RLS on, not forced (01 also) | DB |
| AC-31 grants | DB, U | **19 change** (§6 #1); `migration-04a-scope.test.ts`: each object revoked from the four roles before its grants; no column grant; private helpers never granted; `migration-grants` R1–R4 hold (rollback file present) | DB; U |
| AC-32 must not change | U, DB | `migration-04a-scope`: no `create or replace`/`alter`/`drop` of any 01–03b object, only `create table|function|trigger|index|domain|policy` + `alter table public.kits` (2 FKs) + one `insert into public.store_settings`; 11/12/25/30/34 and every 02/03a/03b file unchanged | U; DB |
| AC-33 zero growth | U, E | `growth-guard.test.ts` change (§6 #5); hosted specs GET-only; §3.4 | U; E |
| AC-34 speed | P | §4 | P |
| AC-35 races | DBM | §5 | DBM |
| AC-36 allocation | DB, E | **38**: Part A example 10 797 / 8 908 / 16 195 [hand-checked, Certain]; ties by line order; property: 200 generated tiers, shares sum to price, each share within 1 paise of exact proportion; fixed and calculated. **42**: `share_paise` in `admin_kit_tier_lines`; **43**: absent from public JSON | DB |
| AC-37 a11y | E | A11Y rows | E |
| AC-38 task time | manual | R2 manual checklist on dev after Raja OKs the migration + kit seed; A11Y-3/A11Y-10 are the automated proxies | manual |

### 2.2 Accessibility (Part B §17); all axe runs both projects, wcag2a/2aa/21aa/22aa, 0 violations
| Id | Planned file: cases | Tag |
|---|---|---|
| A11Y-1 | `kits-axe.spec.ts` (storefront states on fixtures; empty states `@local-only`) · `admin-kits-axe.spec.ts` (lists, kit page, tier editor, price check read-only hosted-safe; validation, conflict, dialogs, each status panel `@writes`) | split |
| A11Y-2 | `kits-layout.spec.ts`, `admin-kits-layout.spec.ts`: `scrollWidth ≤ 360`; 40-line tier with 60-char names (seeded) | split |
| A11Y-3 | `kits-home-nav.spec.ts`: rail card → kit page shows default price and "What's in the kit" (1 tap); Menu → Pooja Kits → card (3) | hosted-safe |
| A11Y-4/5/6 | `kits-chooser.spec.ts` on kit A / kit B fixtures: group "Choose your kit", arrows, `replaceState` (history length unchanged), announcement once; Complete selectable + copy; extras section has 0 checkbox/radio/spinbutton/button | hosted-safe |
| A11Y-7 | `kits.spec.ts`: forbidden names on 5 pages, 0 spinbuttons (reuse `expectOutOfScopeAbsent` + /customi[sz]e/, /festival/ outside nav) | hosted-safe |
| A11Y-8 | `kits-no-js.spec.ts` (storefront hosted-safe); tier editor no-JS price save + `?copy=` `@writes` | split |
| A11Y-9 | `kits-home-nav.spec.ts`: data branch hosted-safe; no-data branch `@writes @local-only` | split |
| A11Y-10/11 | `admin-kits-keyboard.spec.ts`: full keyboard journey, `page.mouse` spied unused, saved tier equals input; copy-a-tier | `@writes` |
| A11Y-12 | `admin-kits-focus.spec.ts`: each result line text + icon, profit note on editor and price-check page; U `messages-kits.test.ts`: "margin"/"profit" occur only in the note key; 5 quick qty changes → 1 announcement | `@writes` + U |
| A11Y-13/14 | `kits-tier-editor.spec.ts`, `kits-conflict.spec.ts` (two SA contexts) | `@writes` |
| A11Y-15/18 | `admin-kits-forms.spec.ts`, `admin-kits-landmarks.spec.ts`, `kits-landmarks.spec.ts`: labels, groups, item-named controls, one h1, h2 order, titles per Part B §16 unique, "Kit sections"/"Pooja types" navs | split |
| A11Y-16/17/21 | `admin-kits-layout.spec.ts` (targets), `*-motion.spec.ts` (reduced motion; forced colors asserts text labels, not pixels) | split |
| A11Y-19 | `admin-kits-layout.spec.ts`: `lang="ta"` on fixture Tamil names; storefront shows no Tamil text | hosted-safe |
| A11Y-20 | `kits-usage-warnings.spec.ts`: open + cancel on fixture `SAM-CAMPHOR-10G` (hosted-safe, `expectNoActionCall`); confirm on an own seeded variant in 2 own kits `@writes` (never deactivate a fixture variant: other workers read it); IO sees none | split |

### 2.3 FR / NFR
FR-1/NFR-S1 U `kits-no-service-role.test.ts` + `kits-no-delete.test.ts` over `tests/fixtures/kits-sources.ts` (04a files; no `.delete(`, no admin client) · FR-2 U service tests count rpc/from calls per loader (storefront 1 + offerings; tier editor ≤ 3) · FR-3 U `revalidatePath` only `/admin/kits*` · FR-4/5 E key kept across retry, fresh after success · FR-6 U AC-6 rows · FR-7 U `errors-kits.test.ts` every Part A §3 row, detail parsing defensive, `CATALOGUE_CONSTRAINT` prefixes → `/api/v1` 409 · FR-8 U nav · FR-9 U images · FR-10 U `messages-kits.test.ts` (every Part B §16 string, no "!", none hard-coded in `src/`, `kitsText` loses "customisable") · FR-11 documented only (05) · FR-12 DB **45** + DBM `kit-seed-idempotency` · NFR-S2 DB **44** · NFR-S5 E storefront kit pages no `s-maxage`; API has it · NFR-S4 U `hygiene.test.ts` (existing) scans `tests/fixtures/kits.ts`.

## 3. Fixtures and isolation
### 3.1 Fixture kits (`supabase/seed.sql` kit section, FR-12; contract literals in new `tests/fixtures/kits.ts`, asserted by **45**)
Reuses existing 02 variants only; **no product, variant, price, MRP or stock row changes** (so 02/03a/03b fixture assertions and `17` are untouched [Certain: nothing they read is written]). Never uses `LMP-KUTHU-*` (opened as SA by hosted 03a admin specs, so no "used in kits" text appears on pages those tests pin [Likely: grep of `productIdFromList` shows only Kuthu]). Images: existing `fixtures/lotus.svg`, `fixtures/camphor.svg`.
| Row | Content (SKU × qty) | Expected (hand-computed from Part A SQL) |
|---|---|---|
| Types | Homam, Vratam (active); House pooja (inactive) | chips: Homam, Vratam |
| Poojas | Ganapathy Homam (Homam, Tamil name, image) · Varalakshmi Vratam (Vratam) · Griha Pravesam (House pooja → listed under All, no type) · `fx-inactive-pooja` (inactive) | 3 visible; Varalakshmi "Kits coming soon" |
| Kit A `ganapathy-homam-kit` (Tamil name; pooja Ganapathy Homam; sort 10) | **Basic** (sort 10, calc none): SAM-CAMPHOR-10G×1, SAM-KUM-100G×1, SAM-WICK-100×2, SAM-VIBHUTI-100G×1 | items ₹244, price ₹244, ok, in stock |
| | **Standard** (sort 20, default, Popular, Tamil name, calc 10 %): Basic lines + INC-SANDAL-50G, INC-SAMBRANI-12PC, FLW-JASMINE-1M, SAM-THREAD-1ROLL, SAM-POONAL-3PC, SAM-COPRA-2PC, SAM-AKSHATA-250G, SAM-PANNEER-100ML (12 included); extras SAM-KUM-100G×1 (same variant as included), UTN-PANCHA-SMALL×1 (0 stock) | items ₹795, MRP ₹922, price ₹716 (715.5 rounds up), saving ₹79, 993 bp ok, in stock, can make 30, limiting SAM-COPRA-2PC |
| | **Complete** (sort 30, calc 20 %): Standard included + UTN-PANCHA-LARGE×1 (0 stock) | items ₹1,494, price ₹1,195, 2 001 bp `discount_over_limit`, out of stock |
| Kit B `navagraha-shanti-kit` (pooja `fx-inactive-pooja` → no link; sort 20) | one tier, fixed ₹499: SAM-ROSE-200ML×1 (3 left, alert 5), SSN-HIDDEN-1PC×1 (hidden category, sellable), SAM-CAMPHOR-10G×1 | items ₹448, MRP ₹529, `above_items_total`, low stock, no saving line, hidden item name-only |
| Kit C `fx-inactive-kit` (inactive; pooja Varalakshmi) | tier "Draft" (no lines; status null); tier "Over MRP" inserted **inactive** as postgres, fixed ₹300: SAM-CAMPHOR-25G×1 (MRP ₹249) | `above_mrp_total`, listed in price check with "Kit inactive"/"Tier inactive" |
Price check list = B, A·Complete, C·Over MRP (sub-nav "Price check (3)"). `SAM-CAMPHOR-10G` is used in exactly 2 active kits (A11Y-20). Seed order: insert kits/tiers inactive, insert lines, `update … set is_active = true where … and not is_active` (guards run; re-run writes nothing, no audit). Part A FR-12's alternative "lower a fixture variant's MRP" is **not** used: it would change 02 fixture MRPs that 02 tests pin.
### 3.2 Test-owned rows
pgTAP: `tst-p37…p45` slugs, `TST-P4x-…` SKUs in an inactive category, users via `tests.create_user('p4x-…')`; global assertions compare with direct queries so they hold with or without seed. E `@writes`: `seedKitScenario(runId)` (`tests/fixtures/admin-kits.ts`, owner via `pg-local`, unit-tested in `tests/unit/fixtures/kits-fixtures.test.ts`): own inactive category `e2e4a-<worker>-<rand>` with active products (SKUs `E2E4A-…`, invented names, one Tamil), own kits `e2e4a-…` with `sort_order ≥ 9000` (never in the first 4 of the rail), poojas/types likewise. Helpers in `e2e/helpers/admin-kits.ts` `KIT_WRITE_HELPERS`: `seedKitScenario`, `saveTierViaSql`, `setTierActiveViaSql`, `kitAudit`, `deactivateAllKitsLocalOnly`; `setPriceViaSql` reused from 03b. DBM/perf: `TST-KR-<RUN>` / `perf-kit-<n>`.
### 3.3 Users and data
The 01 fixture users only; DBM SA `e2e-dbm-<run>-store-admin@sannidhi.test`; perf SA as 03a. No real names, phones, addresses or payment data; Tamil strings are invented.
### 3.4 Hosted nightly before and after the dev rollout
- **Storefront must fail soft before the migration** (builder contract, U AC-20): Vercel preview of `main` will call `catalogue_offerings` on dev where it does not exist; the header/home must treat any error as `{hasKits:false, hasPoojas:false}`. Then 01–03b hosted specs (home, landmarks, nav) stay green on dev before the migration [Likely].
- **Growth guard:** AC-33 adds the six tables to `HOSTED_GUARDED_TABLES`. `countRows` throws on a missing table (02 test "missing catalogue table makes countRows throw"), so from merge until Raja applies `20261225000100` the **whole** hosted e2e job fails in global setup, plus `migration-drift` (03b precedent, but broader blast radius). Recommendation: keep fail-closed and apply migration + kit seed in one Raja-approved session right after merge (decision T1, §8).
- **Migration applied, seed not yet:** kit hosted-safe specs fail (no fixture kits); every other spec passes. The kit seed needs `npm run seed:catalogue -- --target dev` with Raja's OK (it re-runs the idempotent 02 section, adds kit rows once and their activation audit rows).
- **Dev apply workflow will fail as designed today** (gap G2): `apply-dev-migrations.yml` diffs `row-counts.sql` (all public tables) before/after [Certain: l. 97, 123–125]; 04a adds six tables and one `store_settings` row. Fix (builder, no approved-test change): write `row-counts-after.json` filtered to the tables present before (raw list kept as a separate evidence file) so the literal `diff evidence/row-counts-before.json evidence/row-counts-after.json` pinned by `apply-dev-migrations.test.ts` l. 111 still holds; 04a `dev-checks/post.sql` asserts new tables empty except `store_settings` = 1. New U `kits-ci.test.ts` pins the filter and adds `save_kit_tier|set_kit_tier_active` to the forbidden-call list for dev-check SQL.

## 4. Perf seed and budgets (AC-34)
`tests/perf/kits-speed.test.ts` + `tests/fixtures/perf-kits.ts` (tester-owned; the 02 `supabase/perf/volume-seed.sql` and `volume-seed.test.ts` stay unchanged): after the 02 volume seed, as postgres on the perf stack only, deterministic (`setseed`): 60 poojas in 6 types, 300 kits × 3 tiers × 15 included `VOL-` lines (+ 2 extras on tier 3), modes 1/3 fixed (price ≤ MRP total, computed in SQL), 1/3 calculated none, 1/3 percent; ~10 % kits with one out-of-stock included line, ~5 % tiers over the discount limit; inserted inactive then activated (guards run); one 40-line tier for the save case; `analyze`; seed ≤ 60 s recorded. Cases (5 warm-ups, 50 timed, SA JWT, nearest-rank p95; every case must return rows): `catalogue_kits` first and last page (offset 288), `catalogue_kit`, `catalogue_poojas`, `admin_kits`, `admin_kit_tiers`, `admin_kit_price_check` ≤ 300 ms; `save_kit_tier` 40 lines (alternating two recipes with the returned token) and `admin_kit_tier_preview` ≤ 150 ms; TTFB `/kits`, `/kits/[slug]`, `/poojas`, `/admin/kits`, tier editor ≤ 500 ms. Also re-runs 03a product page TTFB on a `VOL-` product used in kits (usage call added) as information. Evidence `test-results/perf/kits-perf.json`. CI wiring: `supabase/**` already triggers perf; `kits-ci.test.ts` pins the new `src/app/admin/kits/**`, `src/app/api/v1/{kits,poojas}/**` filter lines (`workflows.test.ts` uses `toContain`, stays green [Certain]).

## 5. Race tests and negative controls (`tests/db/kit-tier-race.test.ts`, ×20 held + ×20 together)
Invariants after every run: no `40P01`; `stock_ledger_drift()` 0 rows; no active kit whose default tier is null or inactive; ≤ 1 popular per kit (by construction); audit rows = successful writes.
- (a) two SAs save one tier with the same token, different values → one ok, one `KIT_TIER_CHANGED`. (b) save vs product price edit on a recipe variant → held edit: save waits (`wait_event_type = Lock`) then `PRICES_CHANGED`; held save: edit waits then succeeds; never refused edit. (c) kit activation (PostgREST update) vs deactivation of its only active default tier → never active kit with inactive default. (d) save vs `bulk_price_apply` on overlapping variants → no deadlock. **Added (gaps G4):** (e) concurrent deactivation of the last two active tiers of an active kit → kit ends inactive or keeps one active default; (f) same create key twice concurrently → one created, one `replayed=true`, one audit, no `23505`; (g) save held while `reserve_stock`/`receive_stock`/`adjust_stock` run on its variants → stock calls finish ≤ 500 ms, never wait on `Lock`.
- **Negative controls** (`tests/fixtures/db/`): `set-kit-tier-active-no-kit-lock.sql` → (c) or (e) violation at least once in 20, else the harness reports "not overlapping"; `save-kit-tier-no-kit-lock.sql` → (f) shows `23505`; `save-kit-tier-desc-lock.sql` (variants locked descending) → (d) deadlocks at least once; for (b) there is no correctness violation without `FOR SHARE` (save-then-edit is a valid order), so its control is behavioural: the no-share reference never shows the save waiting [Likely].
- Red-for-the-right-reason: 37–45 fail first on missing objects; AC-6 cases fail against `round(x::float8)` and against a reference without the D3 floor; replay-before-stale fails against a token-first reference; 41 fails against a reference that ignores `reserved`; action tests fail when parsing precedes `requireActionRole`; AC-20 U fails against a header that throws on rpc error.

## 6. Existing approved tests that must change (each needs Raja's OK, logged before the edit)
Confirmed by reading each file on 2026-12-23.
1. **`supabase/tests/19_api_grants.test.sql`** [Certain]: six `p19_tables` rows and fifteen `p19_functions` rows exactly as Part A §4.3; `plan(57)` → `plan(78)` (hand-checked: (a) 15+1, (b) 1, (c) 46+1, (d) 1, (e) 8, (g) 2, (f) 3); section comments "(9)"/"(31)" → "(15)"/"(46)". Reason: the file's own contract.
2. **`supabase/tests/05_functions.test.sql` l. 34–40** [Certain]: add the six 04a public reads to the anon allow-list and its description. `plan(28)` unchanged. Reason: architecture decision 2026-12-21.
3. **`e2e/admin/admin-shell.spec.ts` l. 9–11, 99–106** [Certain]: `/admin/kits` leaves `COMING_SOON` (its badge test would fail) and joins the live list (h1/title "Poojas & kits", no badge); the A11Y-16 title loop keeps it.
4. **`e2e/catalogue/home.spec.ts` header contract l. 12 and test l. 130–133** [Certain the contract and title become false; Likely the literal `/pooja kits|prohithar/i` count fails, depending on link names]: becomes "Prohithar is not a link; Pooja Kits card and rail link to `/kits` when a fixture kit is visible".
5. **`tests/unit/fixtures/growth-guard.test.ts` l. 72–74 (and the nine-table wording l. 83)** [Certain, if AC-33 is done by extending `HOSTED_GUARDED_TABLES`]: identity + catalogue + six kit tables (`KIT_GUARDED_TABLES`). Not listed in Part A §7.
6. **`tests/unit/supabase/seed-fixture.test.ts` l. 37–45** [Certain]: every `insert into public.X` in `seed.sql` must be in `CATALOGUE_TABLES`; allow `CATALOGUE_TABLES ∪ KIT_TABLES` (new constant in `tests/fixtures/kits.ts`); the no-delete/no-identity rules stay. Not listed in Part A §7. (Alternative "separate kit seed file" would instead change `seed-catalogue.test.ts`, `config.toml` and `workflows.test.ts` expectations: worse.)
**Checked, unchanged, with builder contracts:** `pages-require-role.test.ts` (kits page renders with `rpc`/`from` → `{data:null}`); `stock-ops-pages-require-role.test.ts` l. 437 (`/admin` makes exactly one rpc: 04a adds nothing to the dashboard); `stock-touchups-pages.test.tsx` and `catalogue-pages-require-role.test.ts` (usage read after the guard, tolerant of a thrown read); `bulk-prices-page.test.tsx` (filters by function name); `landmarks.spec.ts` A11Y-15 and `role-matrix.spec.ts` (Admin nav unchanged, h1 "Poojas & kits"); `messages.test.ts` (no "!", no hard-coded ≥ 12-char copy, `home.catalogueText` kept); `admin-no-delete.test.ts` (Storage `.remove(` stays only in `admin-images.ts`); `out-of-scope.spec.ts`, `home.spec.ts` card helpers (KitCard holds no `/products/` link); `apply-dev-migrations.test.ts` (literal diff kept, §3.4); `workflows.test.ts`, `e2e-shards.test.ts`, `vitest-config.test.ts`, `migration-grants.test.ts`, `database-types*.test.ts` (no "featured"), `01`, `07`, `13`, `17`, `seed-idempotency.test.ts`, `action-roles.test.ts`, `permissions.test.ts`, `proxy-public-cache.test.ts` [Certain for each by reading; Likely for runtime].

## 7. Gaps (G1–G6, G7 resolved in Parts A and B at the merge; G8–G10 stand)
- **G1** `src/server/supabase/proxy.ts` skips the session refresh only for `/api/v1/catalogue` [Certain: `PUBLIC_CATALOGUE_API`]; the new cacheable `/api/v1/kits|poojas` would refresh and may carry Set-Cookie on a CDN-cacheable response. Part A §6 must add the file (or move routes under `/api/v1/catalogue/`). New U test.
- **G2** Dev apply row-count diff (§3.4). **G3** Storefront fail-soft before migration is not stated in Part A (§3.4). **G4** Races (e)–(g) not in AC-35. **G5** FR-12's MRP-lowering fixture method breaks 02 fixtures; use the inactive direct insert (§3.1).
- **G6** `KIT_PRICE_TOO_LOW` maps to field `discountValue` even with discount "none" (items total < ₹0.50 is legal: `price_paise > 0`) or percent; Part B copy exists only for "Discount (₹)". Recommend a pricing-level FormAlert when no ₹ discount field is shown.
- **G7** No copy for activation refused by `KIT_PRICE_ABOVE_MRP` (a drifted tier); Part B §10.5 covers only "needs an item and a price".
- **G8** AC-14 "within 60 s" is proven by header only (no sleep), as 02/03b. **G9** AC-38 waits on Raja's dev OK (migration + kit seed). **G10** Hosted price-check empty state and kit-list empty state cannot run hosted (fixtures exist); covered `@local-only`.

## 8. Conflicts (Part A vs Part B) and decisions (K1–K6 resolved as recommended at the merge; T1 → §0)
- **K1 Discount limit format:** Part A AC-13/`KitDiscountLimitInput` = 0.1–90 % one decimal (CHECK `% 10`); Part B §11 = whole number 1–90, "Enter a whole number from 1 to 90." **Recommend Part A** (same parser as tier percent discounts); Part B copy → "Enter a percentage from 0.1 to 90."
- **K2 Inactive default after a hand-over:** inactive kit, only active tier A (default) deactivated → default stays A (`coalesce(v_next, default)`); activating B later does not make it default (Part A AC-10 (b) only when no default). Part B's checklist then shows "1 or more active tiers" met, but activation is refused `KIT_NEEDS_ACTIVE_TIER`. **Recommend** AC-10 (b): "activating a tier makes it the default when the kit has no default **or its default is inactive**" (one-line SQL change); test in **40**.
- **K3 "From" on KitCard:** Part A `price_varies = min ≠ max` over all active tiers while the shown price is the lowest *in-stock* price, so "From ₹1,195" can appear when a cheaper tier is out of stock. **Recommend** `price_varies` = some active tier is priced above the shown price; test in **43**.
- **K4 Price-check fixture:** Part B §17 "one tier per status" cannot hold for `above_mrp_total` as an active tier (guard + D2); fixture uses an inactive tier (§3.1).
- **K5 Per-item stock on the kit page:** Part B §7.4 marks it [Uncertain] and shows only "Out of stock"; Part A returns all three statuses per line. Resolve: show text only for `out_of_stock`; tests assert no per-item "Only a few left".
- **K6 A11Y-20 "confirming still works"** on a fixture variant would break parallel readers; run on own seeded rows (§2.2).
- **T1 (for Raja):** hosted guard fail-closed means the whole hosted e2e job is red from merge until the 04a dev apply (§3.4). Recommend accept and apply promptly; alternative: guard kit tables only when they exist (fail-open, not recommended).
No contradiction found in error codes, field names, lengths (Part A C7 adopted Part B), DTO fields or AC-6 maths.

## 9. Planned counts (approximate)
pgTAP 9 new (≈ 420 assertions) + 2 edited · DBM 2 new + 3 control SQL (7 scenarios ×40) · Unit ≈ 26 new files (≈ 420 cases) + 2 edited · E2E functional 14 new (≈ 130 per project; ≈ 50 hosted-safe) + 2 edited · a11y 13 new (≈ 80 per project) · Perf 1 (13 budgets) · Smoke 1 (5 checks).
