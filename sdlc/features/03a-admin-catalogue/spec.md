# Spec: Admin catalogue (03a)
Intent: ./intent.md · Status: draft — all parts merged, plan-review ambiguities resolved (C15–C22), awaiting Raja · Date: 2026-12-22
Holds: architecture lock and schema lock (roadmap commit 18ae24a, pending merge as PR 5).
Part A technical (architect, aligned 2026-12-22 with Part B and Part C assuming D1–D9 are approved as recommended). Part B UX (designer). Part C test strategy (tester).

## Role conflicts
| # | Topic | Positions | Resolution |
|---|---|---|---|
| C1 | Image active on upload | Architect AC-15: uploaded image row is active at once. Designer §16: flags this vs "new rows start inactive". | Keep active-on-upload: an image only shows once its product is active, so the product's inactive start protects the shop. Raja confirms with D2. |
| C2 | Price history visibility | Designer: History tab hidden for inventory_operator (audit_log is store_admin-only, 01 AC-24). Architect D3: same. | Agreed: store_admin only. |
| C3 | Main image | Designer: no primary flag; first in order is main, "Make main image" moves to position 1. Architect: sort order only. | Agreed: sort order, no new column. |
| C4 | Page titles | Part A §5.4: `/admin/catalogue` and `/admin/inventory` keep `{Section} · Sannidhi` (01 tests). Part B A11Y-15: `{Page} · … · Admin · Sannidhi`. | Both, by level (AC-41): the two section roots keep `{Section} · Sannidhi` so 01 `admin-shell.spec.ts` stays as approved under D5; every sub-page is `{Page} · Admin · Sannidhi` (product sub-pages `{Product} · {Tab} · Admin · Sannidhi`). Part B A11Y-15 reads with this exception for the two roots. |
| C5 | Error codes | Part A: `CONFLICT` + field for duplicate slug/SKU, `STALE_WRITE`, `PRODUCT_NEEDS_ACTIVE_VARIANT`. Part B: `SLUG_TAKEN`, `SKU_TAKEN`, `CONFLICT` (stale edit), `PRODUCT_NO_ACTIVE_VARIANT`. | Architect names codes (B §0); one code per meaning: `SLUG_TAKEN` (field `slug`), `SKU_TAKEN` (field `sku`), `CONFLICT` = stale edit only (D7, AC-34; replaces `STALE_WRITE`), `PRODUCT_NEEDS_ACTIVE_VARIANT` (keeps the DB exception name; B's copy keyed to it), new `SKU_LOCKED` (D9). The 02 `/api/v1` mapping (any catalogue `23505` → `CONFLICT`) is unchanged; the admin action mapper checks constraint names first (§3 errors table). |
| C6 | Product list page size and order | Part A: 50 per page, `updated_at desc`. Part B: 25 per page, name A–Z. | Part B: 25 per page (a 360 px list of 50 cards is too long), order `lower(name), id` (stable position while staff scan and edit). `admin_products` default `p_limit` 25, clamp 1–100 (AC-5). Part C's `24_admin_products` order and paging cases follow this. |
| C7 | Receive route and fields | Part A: `/admin/inventory/[variantId]/receive`, optional supplier reference. Part B: `/admin/inventory/variants/<id>/receive`, no reference field. | Part B's route. Part A's optional field stays: designer adds Input "Supplier reference (optional)" after Note in §11 (helper "Invoice or delivery note number. Letters, numbers and . _ : - only."; error "Use letters, numbers and . _ : - only, up to 100 characters."). |
| C8 | Image reorder | Part A: `moveImage` swaps with neighbour (2 updates). Part B: full new order with a concurrency check. | Part B: one call to new invoker function `reorder_product_images(product, expected order, new order)` (AC-38). It refuses with `CONFLICT` when the active order differs from what the page showed, and is atomic, so "Make main image" is one move too. Conflict reloads the list (B §6). |
| C9 | Inventory default sort | Part A: unspecified. Part B: low stock first, then name; exact SKU first. | Part B, specified in AC-39 via new definer read `admin_stock_variants`: exact SKU match first, then out of stock, low stock, in stock, then product name, variant display order. |
| C10 | Axe threshold | Part A AC-33: no serious/critical. Part B A11Y-1: 0 violations. | 0 violations (stricter); AC-33 updated. |
| C11 | `19_api_grants` change size | Part C §6 item 2: one row, plan 49 → 50. Part A (now): three new public functions. | AC-30: three rows (`admin_products`, `admin_stock_variants`, `reorder_product_images`) → `{authenticated}`, plan 49 → 52. Same approved contract, the tester updates §6 item 2 before writing the test. |
| C12 | `permissions.test.ts` | Part C §6 item 3: adding `write.*` to `SECTION_ROLES` breaks an approved test; architect to choose. | No test change: action roles live in a separate `ACTION_ROLES` map in `src/lib/auth/permissions.ts` (§5.3); `SECTION_ROLES` and `PAGE_SECTIONS` are untouched. |
| C13 | Price history scope (Part C gap 4) | Part A AC-14: latest 10 per variant, panel on the variant. Part B §8: product History page, 20 per page, product + its variants; category "Recent changes" last 10. | Part B (AC-14 rewritten). No per-variant panel. |
| C14 | Part C gaps 1–3 | Tester: D9 SKU lock has no server rule; "1,799.50" fails the `Rupees` regex without JS; category image remove has no AC. Designer: UI lock (B §5), MoneyInput strips commas, "Remove image" (B §12). | Server rules added: AC-35 + trigger `product_variants_sku_lock` (`SKU_LOCKED`); `Rupees` strips commas on the server (AC-10, §5.2), so A11Y-18 holds without JS; AC-40 covers replace and remove. Gap 5 (perf session) stays with the tester. |
| C15 | Category history name (plan review 2026-12-22) | §5.3 `categoryHistory`; Part C AC-14 row `categoryRecentChanges`. | Canonical: `categoryHistory(db, categoryId, limit = 10)` (§5.3). Part C's `categoryRecentChanges` reads as `categoryHistory`; "Recent changes" stays the UI label only. |
| C16 | Action role guard signature | FR-3 `requireActionRole(section)`; §5.3 `requireActionRole(action)`. | Canonical: `requireActionRole(action: keyof typeof ACTION_ROLES)` with `'write.catalogue'` / `'write.stock'` (FR-3 fixed). Pages keep `requireRole(section)`. |
| C17 | Inventory copy namespace | FR-10 `messages.inventory.*`; Part B §0 `adminInventory.*`. | Canonical: `messages.adminInventory.*` (FR-10 fixed). No `messages.inventory` key is added. |
| C18 | Admin search length | Part C `24`/`27` expect `q` of 1 and 101 chars refused; §4 SQL truncated at 100 and accepted any length. | SQL enforces it, as 02 C6 does: `private.admin_search_like` raises `INVALID_QUERY` (`22023`, → `VALIDATION_FAILED`) when the trimmed `q` is 1 or > 100 chars (§4 section 5a). Empty/blank = no search. URL parsers drop an invalid `q`, so pages never send one. |
| C19 | List-query and category-image inputs | Undefined in §5.2. | Defined in §5.2: `ProductListQuery`, `CategoryImageUploadRequest`, `AttachImageInput`, `AttachCategoryImageInput`, `ImageExt`; services in §5.3. |
| C20 | Inventory page speed | AC-32 timed `/admin/inventory` functions only. | AC-32 adds `/admin/inventory` TTFB p95 ≤ 500 ms, same cases. Perf path filter gains the admin paths (§7). |
| C21 | Retried image upload | Same key → same path; `upsert:false` signed upload then hits an existing object. | §5.3 upload states: `createImageUpload` returns `attached` (row exists → replay), `uploaded` (object exists → skip PUT, go to attach) or `upload`; the browser also treats a Storage duplicate response as `uploaded`. `upsert` stays false. |
| C22 | `updated_at` token round-trip | Microseconds could be lost. | §5.2 token rule: the PostgREST string is carried verbatim (never through `Date`) and compared in Postgres as `timestamptz` (`.eq`), never as text. |

Part C text written against the earlier Part A (traceability rows for AC-3, AC-5, AC-14, FR-5; §6 items 2–3; §7 gaps 1–4; §8 "Tests assume" column) is superseded by the resolutions above; the tester updates Part C before writing tests.

## Decisions needed from Raja
- **D1 Price history = `audit_log` entries.** Every price, MRP or active change on a variant writes one audit entry (who, when, old → new). Creating a variant also writes one entry with its starting price, so the history is complete. No separate `price_history` table. 03b adds a batch id for bulk edits. **Recommend: yes.** Orders freeze their own prices in 05, so a history table would add no safety.
- **D2 Image rules.** Up to 8 *active* images per product. jpeg/png/webp/avif only, ≤ 5 MB, longest side 800–10 000 px, alt text 3–200 characters required. Images are deactivated, never deleted. A deactivated image's file stays in Storage, and anyone who already has its URL can still open it. Cleanup comes in a later feature. **Recommend: yes.**
- **D3 inventory_operator access.** Inventory operators get read-only catalogue screens (no edit, activate or upload controls, and the server refuses those writes) plus receive stock. They cannot see price history. **Recommend: yes.** RLS already works this way, so no database change is needed.
- **D4 Storage in CI.** Two options: (a) run Storage on the throwaway e2e stacks only, so upload tests use real signed uploads, real bucket limits and real Storage policies; or (b) keep Storage out of CI and test uploads against a stub. **Recommend (a).** This partly reverses the 02 decision "no Storage in CI". Hosted runs still never upload anything. See §8 item 5.
- **D5 One approved 01 test must change.** `e2e/admin/admin-shell.spec.ts` checks that `/admin/catalogue` and `/admin/inventory` show "Coming soon". 03a replaces those pages, so these two paths must leave that test's `COMING_SOON` list. The heading, title and 360 px checks stay as they are. The tester makes the change only after you approve it. **Recommend: approve.**
- **D6–D9 (UX):** see Part B §15: activation prerequisites, edit conflicts, hiding live items, SKU changes. Part A now implements each recommendation: D6 → AC-8, AC-36; D7 → FR-5, AC-34; D8 → AC-37; D9 → AC-35 (DB trigger `SKU_LOCKED`). If Raja picks an alternative, the matching AC and the migration section change before build.

---

# Part A — Technical (architect)

Principals as in 02: **anon**, **customer** (signed in, no role), **SA** store_admin, **IO** inventory_operator, **FO** fulfilment_operator, **PC** priest_coordinator, **PR** prohithar, **service_role**.

## 1. User stories & acceptance criteria
All write ACs are `@writes` and run on throwaway stacks only (zero growth). Admin screens are server-rendered, `/admin/**` only.

### US-1 Categories (SA edits; IO reads)
- **AC-1 List.** Given SA or IO opens the categories screen, then all categories appear, active and inactive, as a 2-level tree ordered by `sort_order`, then `name`. Each shows its status (Active/Inactive), its product count (all products, active and inactive), "Hidden: parent inactive" for an active child of an inactive parent, and its image if it has one. IO sees no create, edit, activate or upload controls.
- **AC-2 Create.** Given SA submits a valid name (1–80), an optional Tamil name, a slug (suggested from the name, `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 80), an optional parent and a sort order, then one inactive category is created, with `updated_by` = SA. A duplicate slug returns `SLUG_TAKEN` (field `slug`). A parent that is itself a sub-category, or a parent change on a category that has children, returns `CATEGORY_DEPTH`. In both error cases no row is written.
- **AC-3 Edit.** Given SA edits name, Tamil name, slug, parent, sort order or image, then the row updates. If the row changed since the form loaded, the action returns `CONFLICT` and changes nothing (AC-34). The image uses the US-4 upload pipeline (same type, size and dimension rules, no alt text), stored at `categories/<categoryId>/<imageId>.<ext>`, one image per category; replacing or removing it is AC-40. The database refuses a `categories/` path whose second segment is not the row's id (`IMAGE_PATH_MISMATCH`).
- **AC-4 Activate / deactivate.** Given SA toggles a category, then `is_active` flips and exactly one `audit_log` entry is written (`category.activated` / `category.deactivated`). Before a deactivation, the confirm step shows how many live products it will hide (AC-37); deactivation is never blocked (D8). Hidden products follow 02 FR-2: they leave the storefront HTML on the next request, and `/api/v1/catalogue/*` within 60 s.

### US-2 Products (SA edits; IO reads)
- **AC-5 List, search, filters.** Given SA or IO opens `/admin/catalogue`, then products are listed 25 per page, by name (`lower(name), id`; C6). Each shows name, Tamil name, category, Active/Inactive, variant count (active/total), active price range (lowest–highest), stock status, the number of out-of-stock active variants, whether it is live (active, ≥ 1 active variant, category and parent active) and first active image. `q` (2–100 chars after trim; blank = no search; 1 or > 100 chars is refused by the function with `22023 INVALID_QUERY` → `VALIDATION_FAILED`, C18; `%`, `_` and `\` match literally) matches the English or Tamil name or slug as a case-insensitive substring, or any SKU as a prefix. Filters: category (a top-level category includes its sub-categories), active/inactive, and stock status. A product's stock status is the best status among its active variants, or among all its variants when none is active. A product with no variants shows "No variants" and is left out when a stock filter is set. Filter state is in the URL.
- **AC-6 Create.** Given SA submits a valid category, name (1–120), optional Tamil name, slug (≤ 80), description (≤ 5 000, plain text), specifications (≤ 20 ordered `{label 1–40, value 1–120}` pairs) and sort order, then one inactive product is created. A duplicate slug returns `SLUG_TAKEN` (field `slug`). An inactive category is allowed, and the form warns that the product stays hidden until the category is active.
- **AC-7 Edit.** As AC-6 for every field, with `CONFLICT` on a stale form (AC-34). If the product has ever been visible, changing its slug shows a warning that old links will return 404. There are no redirects in 03a.
- **AC-8 Activation rule.** Given a product with no active variant, when SA activates it, then the action returns `PRODUCT_NEEDS_ACTIVE_VARIANT`. The database enforces the same rule for every caller, and nothing changes. Given ≥ 1 active variant, then it activates and writes exactly one `product.activated` entry. It appears on the storefront when its category is visible (02 FR-2). No other condition blocks activation (D6): a missing image, an inactive category or parent, or zero stock are warnings only (AC-36).
- **AC-9 Deactivate.** Deactivating is always allowed and writes one `product.deactivated` entry. `/products/<slug>` then returns 404 (HTML on the next request, API within 60 s).

### US-3 Variants and prices (SA edits; IO reads)
- **AC-10 Add variant.** Given SA submits SKU (trimmed and upper-cased, then `^[A-Z0-9][A-Z0-9-]{1,39}$`, unique), label (1–60), optional Tamil label, price and MRP in rupees (commas are removed on the server first, so "1,799.50" is accepted with or without JavaScript; then `^\d{1,7}(\.\d{1,2})?$`), optional weight (1–1 000 000 g), low-stock threshold (0–100 000, default 5) and sort order. Then one **inactive** variant is stored. Money is stored as integer paise, parsed from the string with no floating point (`"49.5"` → `4950`). Postgres creates its inventory row (`on_hand 0, reserved 0`, 02 AC-17), and exactly one `product_variant.created` audit entry records the starting `price_paise`, `mrp_paise` and `is_active`. A duplicate SKU returns `SKU_TAKEN` (field `sku`).
- **AC-11 Single price / MRP edit.** Given SA changes price and/or MRP, then exactly one `product_variant.updated` entry lists only the fields that changed, each as `{old, new}` in paise. Price ≤ 0, price > ₹10,00,000, or price > MRP is rejected inline (field `price` or `mrp`) and nothing changes. The rule is checked by Zod in the action and again by the existing database CHECKs: a request that skips Zod gets `23514` → `VALIDATION_FAILED` with the same field.
- **AC-12 Non-audited edits.** Changing only label, Tamil label, SKU (while not locked, AC-35), weight, threshold or sort order writes **no** audit entry. It does update `updated_at` and `updated_by`.
- **AC-13 Variant activate / deactivate.** Each toggle writes one `product_variant.updated` entry with `is_active {old, new}`. Deactivating the last active variant of an active product is allowed. The confirm step warns that the product will be hidden from the shop (02 FR-2 hides it; AC-37). The product's `is_active` is left unchanged. A toggle carries `expectedUpdatedAt` (AC-34).
- **AC-14 History (C13).** Given SA opens `/admin/catalogue/products/<id>/history`, then the product's entries (`entity_type = 'products'`, `entity_id` = product) and its variants' entries (`entity_type = 'product_variants'`, `details->>'product_id'` = product) show newest first (`created_at desc, id`), 20 per page. Each shows time, actor and old → new values in rupees, prefixed with the variant SKU for variant entries. Actor: the profile's email (SA reads all profiles, 01 RLS); "System" when `actor_id` is null and `source` ≠ `app`; "Former staff member" when `source = 'app'` but no profile matches. The category edit page shows that category's last 10 entries the same way. IO never sees either, and its `audit_log` read returns 0 rows (01 RLS, unchanged).

### US-4 Product images (SA only)
- **AC-15 Upload.** Given SA picks a jpeg, png, webp or avif file of ≤ 5 MB and enters alt text (3–200), then:
  1. The server action `createImageUpload` checks role, type and size, and confirms the product has < 8 active images.
  2. It creates a signed upload URL for `products/<productId>/<imageId>.<ext>` with SA's JWT.
  3. The browser uploads straight to Storage.
  4. `attachImage` downloads the object on the server and checks its magic bytes against the type, its size (≤ 5 MB) and its dimensions (longest side 800–10 000 px, read on the server, never trusted from the browser).
  5. It inserts one active `product_images` row at the end of the sort order, with the measured `width` and `height`.
- **AC-16 Rejections.** A disallowed type (including SVG, and a file whose extension does not match its content), an oversize file, an image too small or too large, or a 9th active image (`IMAGE_LIMIT`) is refused with a field error. If the object was already uploaded, `attachImage` removes it. No `product_images` row is written.
- **AC-17 Manage.** SA can reorder images (AC-38), edit alt text (3–200), and hide (deactivate) or show (reactivate) an image; alt, hide and show carry `expectedUpdatedAt` (AC-34). Reactivating counts toward the limit of 8 and puts the image last (`sort_order` = current max + 10). The storefront gallery shows active images only, in `sort_order` (02 AC-10, unchanged). No screen deletes an image row or object.
- **AC-18 Path ownership.** The database refuses (`IMAGE_PATH_MISMATCH`) any `product_images` row whose path starts with `products/` but whose second segment is not the row's `product_id`. `fixtures/*.svg` paths keep working.

### US-5 Activation and deletion rules (database-enforced)
- **AC-19 New rows inactive.** An `authenticated` caller (`auth.uid()` not null) that inserts a category, product or variant with `is_active = true` gets `NEW_ROW_INACTIVE`, and nothing is written. `postgres` and `service_role` (seeds, fixtures, scripts) are not affected.
- **AC-20 No deletes.** No API role can delete a category, product or variant (02 grants unchanged). The 03a app has no delete path for images. The 02 SA delete grant and policy on `product_images` stay as they are, unused, so that 02 AC-28 and the 19 matrix stay unchanged.

### US-6 Receive stock (SA and IO)
- **AC-21 Find and receive.** Given SA or IO opens `/admin/inventory`, then they can search variants (AC-39) and see SKU, product, label, active state, on hand, reserved, available and stock status. Inactive variants are included, so stock can be received before launch. Receiving happens at `/admin/inventory/variants/<variantId>/receive` (C7). When they receive a quantity (1–100 000) with a note (3–200, helper text: "No customer details") and an optional supplier reference (`[A-Za-z0-9._:-]{1,100}`, stored as `receipt:<ref>`), then the action calls the existing `receive_stock` with the caller's JWT and `p_idempotency_key = 'admin-receive:<key>'`. `on_hand` goes up by the quantity, exactly one `receive` movement records `actor_id` = the caller, and the screen shows the new levels.
- **AC-22 Idempotent.** Re-submitting the same form, through a double click, retry or Back + resubmit, with the same key and the same quantity writes nothing new. The same success shows again with a "Already recorded" hint (`replayed = true`). The same key with a different quantity returns `IDEMPOTENCY_CONFLICT`. After any sequence of receipts, `stock_ledger_drift()` returns 0 rows.
- **AC-23 Errors.** `INVALID_QUANTITY` → field `quantity`. `INVALID_REASON` → `note`. `INVALID_REFERENCE` → `reference`. `VARIANT_UNAVAILABLE` → 404-style message. Nothing is written in any of these cases.

### US-7 Access control
- **AC-24 Pages.** `/admin/catalogue/**` and `/admin/inventory/**`: SA ✓, IO ✓ (read-only on catalogue), FO, PC, PR and customer 403, anon redirected to sign-in. This matches the existing `e2e/helpers/role-matrix.ts` rows. Every page checks access on the server (`requireRole`). Hiding a link is never the control.
- **AC-25 Writes refused on the server.** Every catalogue write action (create, edit, activate, price, image) refuses IO, FO, PC, PR and customer with `FORBIDDEN` and changes nothing. Receive refuses FO, PC, PR and customer. The database refuses independently: the 02 RLS, Storage policies and `receive_stock` role check are unchanged and are the real control. IO cannot create a signed upload URL (the Storage insert policy is SA only).
- **AC-26 `admin_products` and `admin_stock_variants`.** For each: catalogue staff (SA, IO) get rows. Every other signed-in user gets 0 rows. anon and service_role have no EXECUTE (42501). It never returns rows to a caller who cannot read the raw tables.

### US-8 Catalogue audit
- **AC-27 Exactly one entry per audited change.** One row update changes `price_paise`, `mrp_paise` or `is_active` of a variant, or `is_active` of a product or category: it writes exactly one `audit_log` row with `actor_id = auth.uid()` (null for service_role/database), the action from §4, `entity_type` (`product_variants` / `products` / `categories`), `entity_id`, and `details = {changes: {<field>: {old, new}}, source: 'app'|'service_role'|'database', …}`. A variant entry also carries `sku` and `product_id`. A product or category entry carries `slug`. An update that sets a field to the value it already has writes nothing. No other column change writes an entry. `audit_log` stays append-only and SA-read-only (01 AC-23/24 unchanged).

### US-9 Must not change (regression)
- **AC-28 Storefront and API unchanged.** Every 02 test passes unchanged: routes, DTOs, FR-2 visibility, 60 s cache headers, no stock numbers or `low_stock_threshold` in public HTML/JSON (02 AC-13), and raw catalogue tables staff-only (02 **AC-35**). The four read functions keep their signatures, bodies and grants.
- **AC-29 No-oversell unchanged.** The `reserved ≤ on_hand` CHECK, the write guard on `inventory_levels`, the append-only ledger, and the `reserve_stock` / `release_stock` / `stock_ledger_drift` grants (service_role only) are untouched. 03a adds no stock function.
- **AC-30 Explicit grants.** `supabase/tests/19_api_grants.test.sql` gains exactly three function rows, each → `{authenticated}`: `admin_products(text, uuid, boolean, stock_status, integer, integer)`, `admin_stock_variants(text, stock_status, integer, integer)` and `reorder_product_images(uuid, uuid[], uuid[])` (plan 49 → 52, C11). Every other row is unchanged. The new `private.*` functions grant nothing to any API role (19 check (e)).
- **AC-31 Zero growth.** Hosted runs only open the admin screens read-only, as the fixture SA and IO. They never create, edit, upload or receive. The nightly growth guard's counts, including `audit_log`, stay unchanged.

### US-10 Quality
- **AC-32 Speed.** On the volume seed (perf job, throwaway stack), `admin_products` and `admin_stock_variants` p95 are each ≤ 150 ms in the database and the `/admin/catalogue` and `/admin/inventory` pages p95 are each ≤ 500 ms server time (TTFB, `next start`, SA session, 5 warm-ups then 50 timed requests), for no filter, `q` as a name substring, `q` as a SKU prefix, and a stock filter (C20).
- **AC-33 360 px and accessibility.** Every 03a screen has no horizontal scroll at 360 px, and axe reports 0 violations at 360 and 1280 px (C10). Form errors are tied to their fields (`aria-describedby`). Confirm dialogs trap focus. The designer owns the screen detail.

### US-11 UX decisions D6–D9 and conflict resolutions (added 2026-12-22; numbering appended)
- **AC-34 Edit conflicts (D7).** Every update action (category, product, variant edit; every activate/deactivate toggle; image alt text, hide and show) carries `expectedUpdatedAt`, the row's `updated_at` exactly as read (ISO string with microseconds, never rounded). The service updates only `where id = … and updated_at = expectedUpdatedAt`. If 0 rows change, it re-reads the row: if the row already holds every submitted value, it returns success with `replayed: true` and writes nothing; otherwise it returns `CONFLICT` (409) with `details.current` = the row's current values in the form's field names (money as rupee strings), `details.updatedAt` and `details.updatedBy` = `{ email }` from `profiles`, or `null` when unknown. Nothing is written, so no audit entry. "Save my version" re-submits with `details.updatedAt` as the new `expectedUpdatedAt` and is audited like any edit. A missing or malformed `expectedUpdatedAt` is `VALIDATION_FAILED`.
- **AC-35 SKU lock (D9).** Once a variant has any `stock_movements` row (its first receipt comes first), any UPDATE that changes its `sku` is refused by the database for **every** caller (`SKU_LOCKED`, field `sku`), and nothing changes. Other fields stay editable. Before the first movement the SKU is editable (AC-12). The variant read returns `hasStockHistory` so the form shows the SKU as locked text (Part B §5).
- **AC-36 Activation readiness (D6).** The product detail read returns, computed on the server in the same round-trip: `activeVariantCount`, `activeImageCount`, `categoryActive`, `parentActive` (true when top level), `availableUnits` (sum of `on_hand − reserved` over active variants) and `visibility` ∈ `live` | `product_inactive` | `category_inactive` | `no_active_variant` (first that applies, in the order product, variant, category/parent). Only `activeVariantCount = 0` blocks activation (AC-8, `PRODUCT_NEEDS_ACTIVE_VARIANT`). No image, inactive category/parent and 0 available units are warnings in the checklist and confirm dialog, and the server accepts the activation.
- **AC-37 Hiding live items (D8).** Deactivation of a category, product, variant or image is always allowed after a confirm step; the server never refuses it for impact. The server supplies the impact figures shown in the dialog: (a) category: number of **live** products it would hide (active, ≥ 1 active variant, in this category or, for a top-level category, in its sub-categories, with every category on the path active); (b) variant: `isLastActiveVariant` when it is the only active variant of an active product; (c) image: `isLastActiveImage` when it is the only active image of an active product. Figures are read when the dialog opens and are advisory: the toggle itself uses AC-34 only.
- **AC-38 Image reorder (C8).** "Move up", "Move down" and "Make main image" each send the full active order the page showed and the new order to `reorder_product_images`. The function locks the product row, refuses with `CONFLICT` (DB `STALE_WRITE`) when the current active order differs, refuses `INVALID_IMAGE_ORDER` (→ `VALIDATION_FAILED`) unless the new order is a permutation of exactly the active images, then sets `sort_order` = position × 10 in one transaction. Hidden images keep their `sort_order`. Only SA may call it (`42501` → `FORBIDDEN` otherwise); RLS also applies (security invoker). No audit entry.
- **AC-39 Inventory list (C9).** `/admin/inventory` lists variants 25 per page through `admin_stock_variants(q, stock, limit, offset)`. `q` follows AC-5, including the 2–100 length rule (product English/Tamil name substring, or SKU prefix). Order: exact SKU match first (when `q` is set), then out of stock, low stock, in stock, then `lower(product name)`, variant `sort_order`, id. Stock filter as AC-5. Variant stock status: available ≤ 0 → out of stock; ≤ `low_stock_threshold` → low stock; else in stock (same rule as `admin_products`). Inactive variants and products are included.
- **AC-40 Category image replace and remove (Part C gap 3).** SA replaces the image by uploading a new one (AC-3 pipeline; `categories.image_path` is set to the new path), or removes it ("Remove image": `image_path` set to null). Both carry `expectedUpdatedAt` (AC-34). The old object stays in Storage (D2; cleanup later). No audit entry.
- **AC-41 Titles (C4).** `/admin/catalogue` and `/admin/inventory` keep `{Section} · Sannidhi` (01). Every other 03a page title is `{Page} · Admin · Sannidhi`; product sub-pages are `{Product name} · {Details|Variants|Images|History} · Admin · Sannidhi`. Titles are unique per page.

## 2. Functional requirements
- **FR-1 Layering.** Pages and server actions → domain services in `src/server/services/` → Supabase with the **caller's user-scoped client** (cookie JWT), so RLS, Storage policies and the `receive_stock` role check all apply. 03a uses no service-role key anywhere.
- **FR-2 Admin reads.** The product list goes through `admin_products` and the inventory list through `admin_stock_variants` (one call per page each). Category tree (with product counts), product detail (variants, inventory levels, images, a `stock_movements` existence check per variant for AC-35, and the AC-36 readiness figures), the AC-37 impact figures and stock levels are read from the raw tables through RLS (SA and IO read all rows, 02 AC-35) in one embedded PostgREST select per page. History is read from `audit_log` joined to `profiles` emails (SA only, AC-14).
- **FR-3 Write surface = server actions** (see §5.1 for why). One action module per area: `src/app/admin/catalogue/actions.ts` and `src/app/admin/inventory/actions.ts`. Every action:
  1. Calls `requireActionRole(action)` first (`'write.catalogue'` for catalogue and image actions, `'write.stock'` for receive; C16), which throws `UNAUTHENTICATED` or `FORBIDDEN` as `AppError`.
  2. Validates with Zod.
  3. Calls one service function.
  4. Returns `ActionResult<T>` (§5.2) and never throws to the client.
  5. Calls `revalidatePath` on the affected `/admin` paths only.
- **FR-4 Idempotency.** Each create form and receive form carries a hidden `idempotencyKey` (UUID v4, made on the server when the form renders, validated by the existing `IdempotencyKey` schema). Creates derive the row id as `uuidV5(namespace, userId + ':' + key)`. A retry then hits the primary key (`23505` on `<table>_pkey`). The service re-reads that row: if it matches the submitted values it returns it with `replayed: true`; otherwise it returns `IDEMPOTENCY_CONFLICT`. Receives pass the key to `receive_stock`. Updates are idempotent by nature, with optimistic concurrency (FR-5).
- **FR-5 Optimistic concurrency (D7, AC-34).** Every update and toggle carries `expectedUpdatedAt`. The service runs `update … where id = $1 and updated_at = $2` (PostgREST `.eq('updated_at', expected)`; `set_row_meta` sets `updated_at = now()` on every update, so any committed change moves it). If 0 rows change, it re-reads: if the row already holds the requested values it returns success (`replayed: true`); otherwise it returns `CONFLICT` (409) with the current values, `updatedAt` and `updatedBy` email, and changes nothing. Image order uses the same idea with the whole active order as the token (AC-38). Receipts need no token (they add under a row lock).
- **FR-6 Money.** UI shows rupees and the action accepts rupee strings. `src/lib/catalogue/rupees.ts` converts by string parsing to integer paise, and services and the database only ever see paise. Display reuses 02 `formatPaise`.
- **FR-7 Activation and integrity rules** (database, §4): new rows are inactive for app callers; a product needs an active variant to be activated; at most 8 active images per product; an image path must belong to its product (and a category image path to its category); a SKU is locked once its variant has stock movements (D9). Nothing is ever deleted.
- **FR-8 Image pipeline** as in AC-15, AC-16 and §5.4. Uploads never pass through a Next.js request body, because Vercel functions cap request bodies at 4.5 MB, below the 5 MB image limit. Uploaded files are not resized or re-encoded in 03a (08 owns optimisation). The storefront keeps using `next/image` with the existing `remotePatterns`.
- **FR-9 IO read-only.** The page reads the caller's roles once (`getMyRoles`) and renders edit controls only for SA. That is presentation only: FR-3 and the database decide.
- **FR-11 Error mapping for actions.** `toActionError` in `src/app/admin/_shared/action-result.ts` maps known constraint names and P0001 messages first (§3 table), then falls back to the shared `src/server/http/errors.ts` mapping. The 02 `/api/v1` mapping is unchanged.
- **FR-10 Copy.** All admin copy is under `messages.adminCatalogue.*` and `messages.adminInventory.*` (C17) in `src/lib/i18n/messages/en.ts`. Raw database or Storage text is never shown.

## 3. Non-functional requirements
**Security**
- NFR-S1: every 03a page calls `requireRole('catalogue' | 'inventory')` on the server. Every action calls `requireActionRole` before reading its input. Roles are read from Postgres on every call (01 AC-13).
- NFR-S2: Next.js checks Origin against Host on server actions, which replaces the `/api/v1` `assertSameOrigin`. Pages stay dynamic with the 01 nonce CSP. The CSP `connect-src` and `img-src` already allow the Supabase URL that signed uploads use, so no CSP change is needed.
- NFR-S3: all input goes through Zod first. Search terms are escaped for LIKE and never concatenated into SQL (bound parameters in `admin_products`). Descriptions and specifications are rendered as text, never as HTML.
- NFR-S4: Storage writes are SA-only by policy (02 migration 4). Bucket limits (5 MB; jpeg/png/webp/avif) are enforced by storage-api. The server re-checks magic bytes and dimensions. SVG is never accepted for upload.
- NFR-S5: new definer functions use `set search_path = ''`, schema-qualified names, and an explicit revoke from `public, anon, authenticated, service_role` before any grant. Trigger functions live in `private` and are granted to no API role.
- NFR-S6: admin responses are never cached publicly (dynamic pages, no `s-maxage`). Stock numbers and thresholds appear only on SA/IO pages.

**Errors** (01 shape, mapped in `src/server/http/errors.ts`)
| Source | Code | HTTP-equivalent | Field |
|---|---|---|---|
| `23505` `categories_slug_key` / `products_slug_key` | SLUG_TAKEN | 409 | `slug` |
| `23505` `product_variants_sku_key` | SKU_TAKEN | 409 | `sku` |
| `23505` `<table>_pkey` (idempotent create) | handled in the service (FR-4) | — | — |
| `23514` `product_variants_price_le_mrp` / `…_price_paise_check` | VALIDATION_FAILED | 400 | `mrp` / `price` |
| P0001 `NEW_ROW_INACTIVE` | VALIDATION_FAILED | 400 | — |
| P0001 `PRODUCT_NEEDS_ACTIVE_VARIANT` | PRODUCT_NEEDS_ACTIVE_VARIANT | 409 | — |
| P0001 `SKU_LOCKED` | SKU_LOCKED | 409 | `sku` |
| P0001 `IMAGE_LIMIT` | IMAGE_LIMIT | 409 | `file` |
| P0001 `IMAGE_PATH_MISMATCH` | VALIDATION_FAILED | 400 | — |
| P0001 `INVALID_IMAGE_ORDER` | VALIDATION_FAILED | 400 | — |
| P0001 `STALE_WRITE` (image order) and FR-5 0-row update | CONFLICT (with `details.current`, AC-34) | 409 | — |
| `42501` from `reorder_product_images` / RLS / Storage | FORBIDDEN | 403 | — |
| server image checks | IMAGE_INVALID | 400 | `file` |
| P0001 `CATEGORY_DEPTH`, stock errors | as 02 | as 02 | `parentId` / receive fields |
Constraint-name matching extends the existing `CATALOGUE_CONSTRAINT` path. Unknown errors stay `INTERNAL` with a request id, and only the SQLSTATE is logged.

**Performance:** AC-32. Each admin page makes ≤ 3 database round-trips, with no N+1 (variants, levels, images, movement-existence and readiness figures are embedded in one PostgREST select for the product detail page). History filters `audit_log` by `entity_type`/`entity_id` and `details->>'product_id'`; at 03a volumes a scan is fine [Likely]; an expression index is deferred to 08 if needed.

**Accessibility:** WCAG 2.2 AA at 360 px (AC-33). The designer owns layout and states.

**Data and privacy:** no personal data is added. `stock_movements.reason` and the reference are staff text, with helper text warning against customer details (NFR-D2 from 02). `audit_log.details` holds catalogue values only. Fixtures use invented products, `.test` users and generated images.

## 4. Data model changes
Schema lock: 03a. One migration and one rollback. No new tables, columns, indexes, enum values or stock functions; three new public functions (two definer reads, one invoker write), six private trigger functions and one private helper (`private.admin_search_like`). After applying locally, run `npm run db:types` and commit `src/types/database.ts`. Pushing to dev is a manual step that needs Raja's OK. Until then, the nightly drift check reports it.

### Migration — `supabase/migrations/20261223000100_admin_catalogue.sql`
```sql
-- 03a-admin-catalogue · activation rules, image guards, SKU lock, catalogue audit triggers,
-- admin product and stock lists, atomic image reorder.
-- No new tables, columns, enum values or stock functions. Explicit grants (decision 2026-12-22): every new
-- function is revoked from public, anon, authenticated, service_role before any grant.
-- Rollback (manual only): supabase/rollbacks/20261223000100_admin_catalogue.down.sql

-- ===== 1. new catalogue rows start inactive for app callers (AC-19) =====
create function private.catalogue_insert_inactive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active and (select auth.uid()) is not null then
    raise exception 'NEW_ROW_INACTIVE' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_insert_inactive before insert on public.categories
  for each row execute function private.catalogue_insert_inactive();
create trigger products_insert_inactive before insert on public.products
  for each row execute function private.catalogue_insert_inactive();
create trigger product_variants_insert_inactive before insert on public.product_variants
  for each row execute function private.catalogue_insert_inactive();

-- ===== 2. a product needs an active variant to be activated (AC-8); applies to every caller =====
create function private.products_activation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.product_variants v where v.product_id = new.id and v.is_active) then
    raise exception 'PRODUCT_NEEDS_ACTIVE_VARIANT' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger products_activation_guard before update of is_active on public.products
  for each row when (new.is_active and not old.is_active)
  execute function private.products_activation_guard();

-- ===== 3. image guard: path belongs to the product; ≤ 8 active images per product (AC-16, AC-18) =====
create function private.product_images_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.storage_path like 'products/%' and split_part(new.storage_path, '/', 2) <> new.product_id::text then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  if new.is_active and (tg_op = 'INSERT' or not old.is_active or old.product_id <> new.product_id) then
    -- serialise concurrent attaches/reactivations for one product (FK only takes KEY SHARE, which does not conflict)
    perform 1 from public.products p where p.id = new.product_id for no key update;
    if (select count(*) from public.product_images i
        where i.product_id = new.product_id and i.is_active and i.id <> new.id) >= 8 then
      raise exception 'IMAGE_LIMIT' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger product_images_guard before insert or update of storage_path, product_id, is_active
  on public.product_images for each row execute function private.product_images_guard();

-- ===== 3b. category image path belongs to the category (AC-3, AC-40) =====
create function private.categories_image_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.image_path like 'categories/%' and split_part(new.image_path, '/', 2) <> new.id::text then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_image_guard before insert or update of image_path on public.categories
  for each row when (new.image_path is not null)
  execute function private.categories_image_guard();

-- ===== 3c. SKU locked once the variant has any stock movement (D9, AC-35); applies to every caller =====
create function private.product_variants_sku_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- no extra lock: a SKU change (unique column) locks the variant row FOR UPDATE before this trigger runs,
  -- and inserting a stock_movements row takes FOR KEY SHARE on the same row (FK), so they serialise
  if exists (select 1 from public.stock_movements m where m.variant_id = old.id) then
    raise exception 'SKU_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger product_variants_sku_lock before update of sku on public.product_variants
  for each row when (old.sku is distinct from new.sku)
  execute function private.product_variants_sku_lock();

-- ===== 4. catalogue audit (AC-10, AC-11, AC-13, AC-27); same source rule as 01 audit_staff_role_change =====
create function private.audit_catalogue_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_action  text;
  v_details jsonb;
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
create trigger product_variants_audit_insert after insert on public.product_variants
  for each row execute function private.audit_catalogue_change();
create trigger product_variants_audit_update after update of price_paise, mrp_paise, is_active on public.product_variants
  for each row when (old.price_paise is distinct from new.price_paise
                     or old.mrp_paise is distinct from new.mrp_paise
                     or old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();
create trigger products_audit_active after update of is_active on public.products
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();
create trigger categories_audit_active after update of is_active on public.categories
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();

-- ===== 5a. admin search term (AC-5, AC-39; C18): same length rule as 02 private.catalogue_matches =====
-- blank → null (no search); 1 or > 100 chars after trim → 22023; else LIKE-escaped. Not definer: touches no table.
create function private.admin_search_like(p_q text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_q text := nullif(btrim(p_q), '');
begin
  if v_q is null then
    return null;
  end if;
  if char_length(v_q) not between 2 and 100 then
    raise exception 'INVALID_QUERY' using errcode = '22023';
  end if;
  return replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
end $$;

-- ===== 5. admin product list (AC-5, AC-26, AC-32, AC-36 list form; C6): definer, catalogue staff only, 0 rows otherwise =====
create function public.admin_products(p_q text default null, p_category_id uuid default null,
                                      p_active boolean default null, p_stock public.stock_status default null,
                                      p_limit integer default 25, p_offset integer default 0)
returns table (product_id uuid, product_slug text, product_name text, product_name_ta text,
               category_id uuid, category_name text, category_visible boolean, is_active boolean,
               variant_count integer, active_variant_count integer, out_of_stock_variant_count integer,
               min_price_paise bigint, max_price_paise bigint,
               stock_status public.stock_status, image_path text, updated_at timestamptz, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), v as (
    select pv.product_id, pv.is_active, pv.price_paise,
           case when il.on_hand - il.reserved <= 0 then 2
                when il.on_hand - il.reserved <= pv.low_stock_threshold then 1 else 0 end as rnk
    from public.product_variants pv
    join public.inventory_levels il on il.variant_id = pv.id
  ), agg as (
    select v.product_id, count(*)::int as vc, (count(*) filter (where v.is_active))::int as avc,
           (count(*) filter (where v.is_active and v.rnk = 2))::int as oosc,
           min(v.price_paise) filter (where v.is_active) as minp,
           max(v.price_paise) filter (where v.is_active) as maxp,
           coalesce(min(v.rnk) filter (where v.is_active), min(v.rnk)) as rnk
    from v group by v.product_id
  ), r as (
    select p.id, p.slug, p.name, p.name_ta, p.category_id, c.name as cname,
           (c.is_active and coalesce(pc.is_active, true)) as cvis, p.is_active,
           coalesce(a.vc, 0) as vc, coalesce(a.avc, 0) as avc, coalesce(a.oosc, 0) as oosc, a.minp, a.maxp,
           (case a.rnk when 0 then 'in_stock' when 1 then 'low_stock' when 2 then 'out_of_stock' end)::public.stock_status as st,
           (select i.storage_path::text from public.product_images i
             where i.product_id = p.id and i.is_active order by i.sort_order, i.id limit 1) as img,
           p.updated_at
    from public.products p
    join public.categories c on c.id = p.category_id
    left join public.categories pc on pc.id = c.parent_id
    left join agg a on a.product_id = p.id
    cross join params x
    where (select public.is_catalogue_staff())
      and (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
      and (p_active is null or p.is_active = p_active)
      and (x.q is null
           or p.name ilike '%' || x.q || '%' escape '\'
           or p.name_ta ilike '%' || x.q || '%' escape '\'
           or p.slug ilike '%' || x.q || '%' escape '\'
           or exists (select 1 from public.product_variants s
                      where s.product_id = p.id and s.sku like upper(x.q) || '%' escape '\'))
  )
  select r.id, r.slug, r.name, r.name_ta, r.category_id, r.cname, r.cvis, r.is_active, r.vc, r.avc, r.oosc,
         r.minp, r.maxp, r.st, r.img, r.updated_at, count(*) over ()
  from r
  where p_stock is null or r.st = p_stock
  order by lower(r.name), r.id
  limit (select lim from params) offset (select off from params)
$$;

-- ===== 6. admin stock list (AC-21, AC-26, AC-39; C9): definer, catalogue staff only, 0 rows otherwise =====
create function public.admin_stock_variants(p_q text default null, p_stock public.stock_status default null,
                                            p_limit integer default 25, p_offset integer default 0)
returns table (variant_id uuid, sku text, label text, label_ta text, variant_is_active boolean,
               product_id uuid, product_name text, product_name_ta text, product_is_active boolean,
               on_hand integer, reserved integer, available integer, low_stock_threshold integer,
               stock_status public.stock_status, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           upper(btrim(coalesce(p_q, ''))) as exact_sku,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), r as (
    select pv.id, pv.sku, pv.label, pv.label_ta, pv.is_active as v_active,
           p.id as pid, p.name, p.name_ta, p.is_active as p_active,
           il.on_hand, il.reserved, il.on_hand - il.reserved as avail, pv.low_stock_threshold as thr,
           case when il.on_hand - il.reserved <= 0 then 2
                when il.on_hand - il.reserved <= pv.low_stock_threshold then 1 else 0 end as rnk,
           (x.q is not null and pv.sku = x.exact_sku) as exact, pv.sort_order
    from public.product_variants pv
    join public.inventory_levels il on il.variant_id = pv.id
    join public.products p on p.id = pv.product_id
    cross join params x
    where (select public.is_catalogue_staff())
      and (x.q is null
           or pv.sku like upper(x.q) || '%' escape '\'
           or p.name ilike '%' || x.q || '%' escape '\'
           or p.name_ta ilike '%' || x.q || '%' escape '\')
  )
  select r.id, r.sku, r.label, r.label_ta, r.v_active, r.pid, r.name, r.name_ta, r.p_active,
         r.on_hand, r.reserved, r.avail, r.thr,
         (case r.rnk when 0 then 'in_stock' when 1 then 'low_stock' else 'out_of_stock' end)::public.stock_status,
         count(*) over ()
  from r
  where p_stock is null
     or r.rnk = case p_stock when 'in_stock' then 0 when 'low_stock' then 1 else 2 end
  order by r.exact desc, r.rnk desc, lower(r.name), r.sort_order, r.id
  limit (select lim from params) offset (select off from params)
$$;

-- ===== 7. atomic image reorder (AC-38; C8): security INVOKER, so RLS and the SA update policy still apply =====
create function public.reorder_product_images(p_product_id uuid, p_expected_ids uuid[], p_new_ids uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_current uuid[];
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  -- same lock the image guard takes, so a concurrent attach or show and a reorder serialise
  perform 1 from public.products p where p.id = p_product_id for no key update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(i.id order by i.sort_order, i.id), '{}'::uuid[]) into v_current
  from public.product_images i where i.product_id = p_product_id and i.is_active;
  if v_current is distinct from coalesce(p_expected_ids, '{}'::uuid[]) then
    raise exception 'STALE_WRITE' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_new_ids), 0) <> cardinality(v_current)
     or (select count(distinct x) from unnest(p_new_ids) x) <> cardinality(v_current)
     or exists (select unnest(p_new_ids) except select unnest(v_current)) then
    raise exception 'INVALID_IMAGE_ORDER' using errcode = 'P0001';
  end if;
  update public.product_images i
     set sort_order = (o.ord * 10)::integer
    from unnest(p_new_ids) with ordinality as o(id, ord)
   where i.id = o.id and i.sort_order is distinct from (o.ord * 10)::integer;
end $$;

-- ===== privileges =====
revoke all on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer),
  public.admin_stock_variants(text, public.stock_status, integer, integer),
  public.reorder_product_images(uuid, uuid[], uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer),
  public.admin_stock_variants(text, public.stock_status, integer, integer),
  public.reorder_product_images(uuid, uuid[], uuid[])
  to authenticated;
revoke all on function private.catalogue_insert_inactive(), private.products_activation_guard(),
  private.product_images_guard(), private.categories_image_guard(), private.product_variants_sku_lock(),
  private.audit_catalogue_change(), private.admin_search_like(text)
  from public, anon, authenticated, service_role;
-- trigger functions: no grant (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires);
-- admin_search_like: no grant (called only inside the two definer functions, which run as its owner)
-- tables: no privilege change (02 + 20261222000100 matrix stands; 19_api_grants rows unchanged)
```

Notes for the builder:
- `audit_log.action` must match `^[a-z_]+\.[a-z_]+$`. All six actions do: `product_variant.created`, `product_variant.updated`, `product.activated`, `product.deactivated`, `category.activated`, `category.deactivated`.
- The seed (`supabase/seed.sql`, `on conflict (id) do nothing`) now writes one `product_variant.created` entry per fixture variant on a fresh stack. Re-runs write nothing, because skipped rows fire no AFTER INSERT trigger. The volume seed writes ~5 000 entries on throwaway stacks only (≈ +1 s, inside 02 AC-30's 60 s). Dev was seeded earlier, so its fixture variants have no `created` entry. That is expected.
- The 02 fixture product `fx-no-active-variant` and test rows like `tst-p13-novar` are inserted active by `postgres`. That stays legal: guard 2 fires only on an inactive → active UPDATE, and guard 1 skips non-app callers. [Likely] No existing test updates a product from inactive to active without an active variant (grep of `supabase/tests`, `tests/`, `e2e/` found none).
- `language sql` with `security definer` and a `where (select public.is_catalogue_staff())` gate gives non-staff 0 rows instead of an error, the same result RLS gives. `public.stock_status` already exists (02 migration 2).
- `reorder_product_images` is security **invoker**: it runs with SA's privileges, so the 02 `product_images_update_admin` policy and table grants apply, and the `has_role` check only gives a clean `42501` first. `select … for no key update` on `products` needs UPDATE privilege and passes the SA update policy [Certain: table-level UPDATE grant to authenticated, 20261222000100]. Moved rows get a new `updated_at` from `set_row_meta`.
- SKU lock (3c) fires for every caller, including `postgres` and `service_role`. [Likely] No existing test or seed changes a SKU after a receipt (grep of `supabase/tests`, `tests/`, `e2e/` for SKU updates found none; seeds use `on conflict do nothing`). Race with a first receipt: changing `sku` (a unique, so key, column) locks the variant row `FOR UPDATE` before BEFORE-row triggers fire, and the receipt's `stock_movements` insert needs `FOR KEY SHARE` on that row for its FK, so the two serialise; the trigger's query sees a movement committed while it waited (READ COMMITTED, fresh snapshot per statement in a volatile trigger) [Likely]. No extra lock is taken, which avoids a lock-order cycle with `receive_stock` (level row, then variant key-share). The DBM race file is `tests/db/sku-lock-race.test.ts` (first `receive_stock` vs SKU change on a fresh variant, two connections, ×5; pass = never "SKU changed and a movement exists", never `40P01`).
- **Building the file across plan steps (plan steps 2–4).** The migration is written in section order: sections 1–3c (step 2), 4 (step 3), 5a–7 + privileges (step 4). Each intermediate version must apply cleanly on a fresh stack and its text must be exactly the matching sections of this block; its rollback drops only what exists, with `if exists`. Allowed only because the file is unmerged and never applied to dev before plan step 24; at step 4 the file equals this block verbatim, and is never edited after merge.
- `admin_search_like` runs before the staff gate, so a non-staff caller with an invalid `q` gets `22023` instead of 0 rows; this reveals nothing about the data (AC-26 holds for every valid `q`).
- Category image guard (3b) skips `fixtures/*.svg` paths, like 3.
- Grants on the 02 tables are unchanged. Removing a category image is an ordinary `update categories set image_path = null` under the SA policy.

### Rollback — `supabase/rollbacks/20261223000100_admin_catalogue.down.sql` (by hand only; dev only with Raja's OK)
```sql
begin;
drop function if exists public.reorder_product_images(uuid, uuid[], uuid[]);
drop function if exists public.admin_stock_variants(text, public.stock_status, integer, integer);
drop function if exists public.admin_products(text, uuid, boolean, public.stock_status, integer, integer);
drop function if exists private.admin_search_like(text);
drop trigger if exists categories_audit_active on public.categories;
drop trigger if exists products_audit_active on public.products;
drop trigger if exists product_variants_audit_update on public.product_variants;
drop trigger if exists product_variants_audit_insert on public.product_variants;
drop trigger if exists product_variants_sku_lock on public.product_variants;
drop trigger if exists categories_image_guard on public.categories;
drop trigger if exists product_images_guard on public.product_images;
drop trigger if exists products_activation_guard on public.products;
drop trigger if exists product_variants_insert_inactive on public.product_variants;
drop trigger if exists products_insert_inactive on public.products;
drop trigger if exists categories_insert_inactive on public.categories;
drop function if exists private.audit_catalogue_change(), private.product_variants_sku_lock(),
  private.categories_image_guard(), private.product_images_guard(),
  private.products_activation_guard(), private.catalogue_insert_inactive();
commit;
-- audit_log rows written by 03a stay (append-only by design). Storage objects uploaded through 03a stay.
```

## 5. API & interfaces

### 5.1 Write surface: server actions, no new `/api/v1` routes (decision for §8)
Architecture says storefront, admin and `/api/v1` share one services layer, and that the API is built so a native app can reuse it later. That app is the customer app. Admin is web-only, and no second admin client is planned. 03a therefore writes through **server actions** that call the same domain services, and adds no `/api/v1/admin/catalogue/*` routes. Reasons:
- Next.js checks the Origin of server actions itself.
- Forms keep working without JavaScript.
- 03a avoids a second public write surface that would need its own role-matrix tests.
- The services are HTTP-free, so a later route is a thin wrapper, like 01's `/api/v1/admin/staff-roles`.

Idempotency-Key becomes a hidden form field with the same format and meaning (FR-4). The error shape is the 01 shape, inside `ActionResult`.

### 5.2 Types and validation
```ts
// src/app/admin/_shared/action-result.ts
export type ActionError = { code: string; message: string; fieldErrors?: Record<string, string[]>; details?: unknown };
export type ConflictDetails<T> = { current: T; updatedAt: string; updatedBy: { email: string } | null };   // code 'CONFLICT' (AC-34)
export function toActionError(e: unknown): ActionError;   // FR-11
export type ActionResult<T> = { ok: true; data: T; replayed?: boolean; message?: string } | { ok?: never; error: ActionError };

// src/lib/validation/admin-catalogue.ts (zod v4; reuses Slug, IdempotencyKey)
export const Rupees = z.string().trim().transform(s => s.replaceAll(',', ''))
  .pipe(z.string().regex(/^\d{1,7}(\.\d{1,2})?$/));                              // "1,799.50" ok; → paise via rupeesToPaise
export const Sku = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/);
export const SpecList = z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(120) })).max(20);
export const CategoryInput = z.object({ name: z.string().trim().min(1).max(80), nameTa: z.string().trim().min(1).max(80).nullable(),
  slug: Slug, parentId: z.uuid().nullable(), sortOrder: z.coerce.number().int().min(-100000).max(100000) }).strict();
export const ProductInput = z.object({ categoryId: z.uuid(), name: z.string().trim().min(1).max(120), nameTa: z.string().trim().min(1).max(120).nullable(),
  slug: Slug, description: z.string().max(5000).nullable(), specifications: SpecList, sortOrder: z.coerce.number().int().min(-100000).max(100000) }).strict();
export const VariantInput = z.object({ sku: Sku, label: z.string().trim().min(1).max(60), labelTa: z.string().trim().min(1).max(60).nullable(),
  price: Rupees, mrp: Rupees, weightGrams: z.coerce.number().int().min(1).max(1_000_000).nullable(),
  lowStockThreshold: z.coerce.number().int().min(0).max(100_000), sortOrder: z.coerce.number().int().min(-100000).max(100000) }).strict()
  .refine(v => rupeesToPaise(v.price) > 0 && rupeesToPaise(v.price) <= 100_000_000, { path: ['price'] })
  .refine(v => rupeesToPaise(v.mrp) >= rupeesToPaise(v.price), { path: ['mrp'] });
export const ImageUploadRequest = z.object({ productId: z.uuid(), contentType: z.enum(['image/jpeg','image/png','image/webp','image/avif']),
  size: z.number().int().min(1).max(5_242_880), idempotencyKey: IdempotencyKey }).strict();
export const AltText = z.string().trim().min(3).max(200);
export const ReceiveInput = z.object({ variantId: z.uuid(), quantity: z.coerce.number().int().min(1).max(100_000),
  note: z.string().trim().min(3).max(200), reference: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,100}$/).nullable(),
  idempotencyKey: IdempotencyKey }).strict();
export const ExpectedUpdatedAt = z.iso.datetime({ offset: true });   // every edit, toggle, alt/hide/show, category image change (AC-34)
// Token rule (C22): `updated_at` is selected through PostgREST as the JSON string Postgres emits
// (e.g. "2026-12-22T10:00:00.123456+00:00"; trailing fractional zeros dropped, no fraction when 0 µs).
// It is passed verbatim page → hidden field → action → `.eq('updated_at', expected)`; never through `new Date()`,
// `Date.parse` or `toISOString()` (ms rounding). PostgREST casts the string to timestamptz, so equality is
// exact to the microsecond and independent of "Z" vs "+00:00" or trailing zeros; never compare as text.
// `details.updatedAt` on CONFLICT is the re-read string, verbatim.
export const ImageExt = z.enum(['jpg','png','webp','avif']);         // from contentType: jpeg→jpg, png, webp, avif
export const AttachImageInput = z.object({ productId: z.uuid(), imageId: z.uuid(), ext: ImageExt,
  altText: AltText }).strict();                                       // AC-15 step 4–5
export const CategoryImageUploadRequest = z.object({ categoryId: z.uuid(),
  contentType: z.enum(['image/jpeg','image/png','image/webp','image/avif']),
  size: z.number().int().min(1).max(5_242_880), idempotencyKey: IdempotencyKey }).strict();   // AC-3, AC-40
export const AttachCategoryImageInput = z.object({ categoryId: z.uuid(), imageId: z.uuid(), ext: ImageExt,
  expectedUpdatedAt: ExpectedUpdatedAt }).strict();                   // AC-40 replace
export const ProductListQuery = z.object({ q: z.string().trim().min(2).max(100).optional(),
  category: z.uuid().optional(), status: z.enum(['active','inactive']).optional(),
  stock: z.enum(['in_stock','low_stock','out_of_stock']).optional(),
  page: z.coerce.number().int().min(1).max(401).optional() });      // AC-5; status → p_active; offset = (page−1)×25
// List URLs are parsed leniently (admin-search-params.ts / inventory-search-params.ts): each key is checked
// with its field schema on its own; an invalid key is dropped (never an error page), so SQL never sees an invalid q.
export const ImageReorder = z.object({ productId: z.uuid(), expectedIds: z.array(z.uuid()).max(8),
  newIds: z.array(z.uuid()).max(8) }).strict();                       // AC-38
export const StockListQuery = z.object({ q: z.string().trim().min(2).max(100).optional(),
  stock: z.enum(['in_stock','low_stock','out_of_stock']).optional(), page: z.coerce.number().int().min(1).max(401).optional() });
```

### 5.3 Services (all `import 'server-only'`, take `Db` so unit tests pass a fake)
```ts
// src/server/services/admin-catalogue.ts
listCategoryTreeAdmin(db): Promise<AdminCategoryNode[]>
createCategory(db, userId, input, key) / updateCategory(db, id, input, expectedUpdatedAt) / setCategoryActive(db, id, active, expectedUpdatedAt)
setCategoryImage(db, id, path | null, expectedUpdatedAt)                             // AC-40 (null = remove)
categoryImpact(db, id): Promise<{ liveProducts: number }>                            // AC-37 (a)
listProductsAdmin(db, query): Promise<{ items: AdminProductRow[]; total: number }>   // rpc admin_products, 25/page
getProductAdmin(db, id): Promise<AdminProductDetail | null>                          // one select embedding variants, inventory_levels,
                                                                                     // images, stock_movements(count) per variant;
                                                                                     // adds readiness + visibility (AC-36), hasStockHistory (AC-35),
                                                                                     // isLastActiveVariant / isLastActiveImage (AC-37)
createProduct / updateProduct / setProductActive                                     // same pattern; updates → CONFLICT per FR-5
createVariant / updateVariant / setVariantActive
productHistory(db, productId, page): Promise<{ items: HistoryEntry[]; total: number }>   // AC-14, 20/page; SA only by RLS
categoryHistory(db, categoryId, limit = 10): Promise<HistoryEntry[]>                 // canonical name (C15); UI label "Recent changes"
listProductsAdmin query = ProductListQuery (§5.2) → rpc admin_products(q, category, status === 'active' ? true : status ? false : null, stock, 25, (page−1)×25)
// src/server/services/admin-images.ts
createImageUpload(db, userId, req: ImageUploadRequest): Promise<
    | { state: 'attached'; image: AdminImage }                         // row with imageId exists → replay, no URL
    | { state: 'uploaded'; imageId; path }                             // object exists, no row → browser skips PUT, calls attachImage
    | { state: 'upload'; imageId; path; token }>                       // < 8 check, createSignedUploadUrl(path, { upsert: false })
  // imageId = idFromKey(userId, req.idempotencyKey); path = products/<productId>/<imageId>.<ext>.
  // Order: (1) select product_images by id → 'attached' if same product, else IDEMPOTENCY_CONFLICT;
  // (2) storage.list('products/<productId>', { search: '<imageId>.<ext>', limit: 1 }) → 'uploaded' on exact name match;
  // (3) active count < 8 else IMAGE_LIMIT; (4) signed URL → 'upload'.
  // Browser: on 'upload' PUTs via uploadToSignedUrl; a Storage duplicate/409 response counts as uploaded (C21)
  // and it goes on to attachImage, which re-verifies the bytes anyway. upsert stays false: an existing object
  // is never overwritten.
attachImage(db, input: AttachImageInput): Promise<{ image: AdminImage; replayed: boolean }>
  // (1) select by imageId: same product + path → replayed, no download; other → IDEMPOTENCY_CONFLICT;
  // (2) download, sniff (type must equal ext), size ≤ 5 MB, longest side 800–10 000; any reject →
  //     storage.remove([path]) then IMAGE_INVALID (field file), no row; (3) insert active at max(sort_order)+10
  //     (0 rows → 10) with measured width/height; 23505 on product_images_pkey → step (1) again.
createCategoryImageUpload(db, userId, req: CategoryImageUploadRequest): Promise<
    | { state: 'attached'; categoryUpdatedAt: string }                 // categories.image_path already = path
    | { state: 'uploaded'; imageId; path } | { state: 'upload'; imageId; path; token }>
  // path = categories/<categoryId>/<imageId>.<ext>; same steps without the count check.
attachCategoryImage(db, input: AttachCategoryImageInput): Promise<{ updatedAt: string; replayed: boolean }>
  // download + same checks (no alt text) → setCategoryImage(db, categoryId, path, expectedUpdatedAt).
  // Key lifecycle (both uploaders): the page renders one idempotencyKey per uploader; after success the action's
  // revalidatePath re-renders the page with a fresh key, and the uploader resets when its key prop changes.
  // A retry of the same file (network failure) therefore reuses the key and lands on the same path.
updateImage(db, id, { altText?, isActive? }, expectedUpdatedAt)   // show = isActive true + sort_order max+10
moveImage(db, productId, imageId, 'up' | 'down' | 'main', expectedIds): Promise<AdminImage[]>   // rpc reorder_product_images (AC-38)
// src/server/services/stock.ts
searchVariantsForStock(db, { q, stock, page }): Promise<{ items: StockRow[]; total: number }>   // rpc admin_stock_variants (AC-39)
receiveStock(db, input): Promise<{ onHand; reserved; available; replayed }>   // rpc receive_stock(…, 'receipt:'+ref, 'admin-receive:'+key)
// src/server/http/idempotency.ts
idFromKey(userId: string, key: string): string   // RFC 9562 UUIDv5 (SHA-1, node:crypto), fixed namespace constant
// src/lib/catalogue/rupees.ts (pure)
rupeesToPaise(s: string): number; paiseToRupeesInput(p: number): string
// src/lib/auth/permissions.ts: NEW separate map (C12; SECTION_ROLES and PAGE_SECTIONS unchanged):
//   export const ACTION_ROLES = { 'write.catalogue': ['store_admin'], 'write.stock': ['store_admin','inventory_operator'] } as const;
// src/server/auth/session.ts: requireActionRole(action: keyof typeof ACTION_ROLES) throws AppError 401/403
```
Image sniffing and measurement use the `image-size` package (2.4.0 per `npm view` on 2026-12-22, exact pin; reads jpeg/png/webp/avif headers from the buffer). Magic bytes are checked in `src/server/images/sniff.ts`: JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF….WEBP`, and AVIF `ftyp` with brand `avif`/`avis`.

### 5.4 Screens and routes (Part B §1 is the route map)
Routes are exactly Part B §1, including `/admin/catalogue/products/<id>/{variants,images,history}`, `/admin/catalogue/categories/<id>` and `/admin/inventory/variants/<variantId>/receive` (C7). The h1 of `/admin/catalogue` and `/admin/inventory` stays `messages.admin.sections.*` and titles follow AC-41 (C4), so the 01 shell, title and role-revoked tests keep passing.

## 6. Backward compatibility
- **Storefront and public API:** no change to routes, DTOs, read functions, grants or cache headers (AC-28). Admin edits reach the storefront through the same tables. HTML updates on the next request, and the API within 60 s (02 decision).
- **Frozen prices (principle 4):** 03a edits change only the current variant price. No order data exists yet, and 05 must copy price and MRP into its order lines at checkout. The audit trail records every change for support.
- **02 decisions kept:** deactivate, never delete. Catalogue writes are SA only and IO only touches stock. Raw tables are staff-only. Stock changes only through locked functions.
- **Partly reversed:** "no Storage in CI" (02 §8 item 6), and only if Raja picks D4(a). Fixtures stay committed SVGs either way.
- **Tests:** every 01, 02 and hotfix test stays unchanged except: D5 (`admin-shell.spec.ts` "Coming soon" list), AC-30 (three new rows in `19_api_grants`, a contract the file itself requires, C11) and the two additive CI assertion files in Part C §6 items 4–5. `permissions.test.ts` stays unchanged (C12). `13_catalogue_rls_matrix` and `16_catalogue_storage` are unchanged.

## 7. Environments, CI and Storage
- **No new env vars, no service-role key** in app code.
- **Local:** Storage is already enabled in `supabase/config.toml`.
- **CI under D4(a):** the e2e jobs in `.github/workflows/ci.yml` (l.236) and `regression.yml` (l.122, throwaway stack) drop `storage-api` from `supabase start -x …`, and `imgproxy` stays excluded. The db (pgTAP) job is unchanged. Upload e2e tests are `@writes`, use generated images committed under `tests/fixtures/images/` (made by a script, owned, ≤ 200 KB), and run only on throwaway stacks.
- **Perf path filter (C20):** `ci.yml` `perf-filter` keeps its four 02 paths and adds `src/app/admin/catalogue/**`, `src/app/admin/inventory/**`, `src/server/services/admin-*` and `src/server/services/stock*`, so later admin-only PRs run the AC-32 gate. The existing 02 assertion checks each listed path with `toContain`, so it stays green unchanged; the new paths are asserted by an additive block in `tests/unit/ci/workflows.test.ts` (Part C §6 item 4, gated with Raja's approval).
- **Hosted nightly (dev):** adds read-only visits to `/admin/catalogue` and `/admin/inventory` as the fixture SA and IO. No writes. The growth guard is unchanged.
- **Dev rollout (Raja's OK each):** (1) `supabase db push` of `20261223000100`; (2) first real uploads on hosted Storage happen only through Raja's manual checklist (intent metric 5). Claude never uploads to dev.

## 8. Proposed architecture changes (for Raja's approval; architecture.md is edited only after approval)
1. **Admin writes use server actions** that call the shared domain services with the user's JWT. Admin-only flows get no `/api/v1` routes until a non-web client needs them. Idempotency keys travel as hidden form fields, and edits use optimistic concurrency (`expectedUpdatedAt`).
2. **Image uploads go from the browser straight to Storage, through signed upload URLs** created under SA's JWT. The server then verifies type (magic bytes), size and dimensions before it records the image. Uploads never go through a Next.js request body (Vercel's 4.5 MB limit).
3. **Catalogue audit:** `private` SECURITY DEFINER triggers write `audit_log` for variant price, MRP and active changes, variant creation, and product and category activation. Price history = `audit_log` (D1).
4. **Activation rules in Postgres:** app inserts start inactive, a product needs an active variant to be activated, at most 8 active images per product, and an image path must match its product.
5. **Storage on throwaway e2e stacks (D4 a).** Reverses part of the 2026-12-21 decision "test fixtures are committed SVGs; no Storage in CI". Trade-offs: (a) tests the riskiest new path for real (signed upload, bucket MIME and size limits that 02 could only check on hosted, Storage RLS through the API, CSP). It costs about 30–60 s more e2e startup and one more container that can fail to start. (b) is faster and simpler, but upload would first run for real on dev in Raja's checklist, and the bucket limits would stay untested before dev. Option (b) would still unit-test the validation branches with a fake Storage client; under (a) those unit tests exist as well.
6. **`admin_products` and `admin_stock_variants` definer read functions**, gated on `is_catalogue_staff()`, so admin lists get one consistent stock-status rule, server-side sort and filter by stock status, and one round-trip.
7. **New dependency** `image-size` 2.4.0 (server only).
8. **Optimistic concurrency is the rule for every admin edit** (D7): `expectedUpdatedAt` token; `CONFLICT` returns the current values. Ordered collections use the whole order as the token through an invoker function (`reorder_product_images`).
9. **SKU locked after the first stock movement** (D9), enforced by a trigger for every caller.
10. **Admin action roles** live in a separate `ACTION_ROLES` map, apart from page sections.

## 9. Risks & areas of concern
| Risk | Impact | Mitigation |
|---|---|---|
| Orphan Storage objects (upload done, attach never called or rejected) | Unused files in the bucket | Path keyed by image id; `attachImage` removes rejected objects; [Likely] a later cleanup job lists `products/*` objects with no row (08) |
| Deactivated image still at its public URL | An old image stays reachable by direct link | D2 states it; hard delete and cleanup later |
| `createSignedUploadUrl` and Storage RLS | [Likely] storage-api checks the insert policy when it creates the URL; if not, the upload itself is still checked against bucket limits, and the token is tied to SA's path | e2e under D4(a) proves IO is refused; with (b) this is unproven until dev |
| Slug edits after launch | Shared links 404 | Warning on the edit form; redirects in 08 |
| SKU typo found after the first receipt | Cannot fix in place (D9) | Deactivate and create a new variant; the stock stays on the old one until 03b adjust moves it |
| Deadlock or missed race between first receipt and SKU change | SKU changed after a receipt, or a 40P01 error | Variant row lock (key column) vs FK key-share serialises them [Likely]; Part C DBM race test |
| CONFLICT on a replayed save (network retry after success) | False conflict alert | FR-5 returns `replayed` when the row already holds the submitted values |
| Audit trigger volume on seeds | Larger `audit_log` on throwaway stacks | Throwaway only; dev unaffected; append-only by design |
| Image-cap lock (`for no key update` on products) | Brief wait if an admin edits a product while an image attaches | Short transactions; same lock class as an ordinary update |
| `image-size` misreading an exotic AVIF | Valid image refused | Error message suggests JPEG/WebP; unit fixtures for each type |
| Lost update between two admins | One edit silently overwrites another | FR-5 / AC-34 `CONFLICT` |
| Deactivating the last variant hides a product | Product disappears from the shop unexpectedly | Confirm step warns (AC-13); admin list shows "0 active variants" |
| D5 not approved | `admin-shell.spec.ts` blocks 03a | Pages could keep a "Coming soon" badge, which would be misleading; needs Raja's answer before build |
| 02 carry-over: AC-35 missing from 02 traceability | Audit gap | 03a Part C must trace AC-28 (incl. 02 AC-35) to `13_catalogue_rls_matrix.test.sql` |

## 10. Out of scope
**03b:** stock adjust up/down with reason (`adjust` type, `adjust_stock`), per-variant movement history, low-stock list, bulk price update.
**Other:** `/api/v1/admin/catalogue/*` routes; CSV import/export; suppliers and purchase orders; multi-location stock; image crop, resize or re-encode (08); hard delete of any catalogue row, image row or Storage object; Storage cleanup job; slug redirects; `featured` flag and admin price-filter presets; Tamil admin UI; scheduled prices or sales; kits (04); cart and checkout (05); real uploads to hosted Storage by Claude or by tests; any hosted Supabase, Vercel or GitHub change without Raja's OK.

---

# Part B — UX flows & screens (designer)
Author: Claude (designer) · Date: 2026-12-22 · Status: draft for the spec gate. The orchestrator merges this into spec.md as Part B.
Inputs: intent.md (03a, 2026-12-22), ui-reference.md, 01 admin shell (`src/app/admin/**`, `src/components/admin/**`), 02 spec Part A §4 (columns) and Part B (format), `src/components/**`.
Brand rules (tokens, type, focus, motion, voice) are in ui-reference.md and are not repeated here. The 01 admin shell (maroon-800 top bar, AdminNav sidebar from 1024 px, AdminDrawer below, AccountMenu, SkipLink, Toast, 403 AccessDenied, admin 404) wraps every screen below, unchanged. All 01 and 02 A11Y criteria continue to apply.

## 0. Ground rules for every 03a screen
- **Server is the control.** Every page calls `requireRole('catalogue' | 'inventory')`. Edit routes and every write also require store_admin on the server. Hiding a button is never the control.
- **Two modes per screen.** store_admin (SA) sees forms. inventory_operator (IO) sees the same data as read-only text (definition lists and tables, **not** disabled inputs), with no edit, activate, upload or reorder controls, plus "Receive stock" links. A banner sits at the top of each IO catalogue page (`role="note"`, info colour on ivory-100): "View only. You can receive stock. Ask a store admin to change product details."
- **No delete anywhere.** Rows are deactivated, never deleted (images too). No "Delete" button is ever rendered.
- **New rows start inactive** (categories, products, variants). After creating one, the page says so and offers the activation step.
- **Money:** staff type rupees ("1799" or "1799.50"). The server converts to paise. Display uses `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`, with no paise shown when the amount is whole. Admin screens may show stock numbers (staff only). Public pages still never show them (02 AC-13).
- **Tamil-ready:** `name_ta` (category, product) and `label_ta` (variant) are optional inputs with `lang="ta"`, labelled "Tamil name (optional)" and "Tamil label (optional)", helper: "Shown when the Tamil site launches. Customers can already find the product by it in search." Wherever a Tamil value is shown, its element gets `lang="ta"`. The 02 schema has no Tamil description or Tamil specifications, so the UI has none.
- **Unsaved changes:** a dirty form warns before leaving (`beforeunload`, and a ConfirmDialog for in-app links): "Leave without saving? Your changes to this page will be lost." Buttons: "Stay" (default focus) / "Leave".
- **Optimistic concurrency (D7, AC-34):** every edit form carries the row's `updated_at` as a hidden `expected_updated_at`. The server updates only if it still matches. Otherwise it returns `409 CONFLICT` and the form shows the conflict state (§9).
- **Copy** lives in `src/lib/i18n/messages/en.ts` under the new namespaces `adminCatalogue.*` and `adminInventory.*`. Plurals use the catalogue's plural helper, never concatenation.
- **Dates/times** show in Asia/Kolkata as "22 Dec 2026, 4:05 pm" inside `<time datetime>`.
- **Error codes** below are designer proposals. The architect names the real codes. Copy is keyed by code.

## 1. Route map
| Route | Screen | SA | IO | FO / PC / PR / customer / anon |
|---|---|---|---|---|
| `/admin/catalogue` | Products list (§3); sub-nav "Products · Categories" | edit | read-only | 403 (anon → sign-in) |
| `/admin/catalogue/products/new` | Create product (§4) | ✓ | 403 | 403 |
| `/admin/catalogue/products/<id>` | Product: Details (§4) + ActivationPanel (§7) | edit | read-only | 403 |
| `/admin/catalogue/products/<id>/variants` | Product: Variants list (§5) | edit | read-only + Receive stock | 403 |
| `/admin/catalogue/products/<id>/variants/new` | Create variant (§5) | ✓ | 403 | 403 |
| `/admin/catalogue/products/<id>/variants/<variantId>` | Edit variant (§5) | edit | read-only | 403 |
| `/admin/catalogue/products/<id>/images` | Image manager (§6) | edit | read-only | 403 |
| `/admin/catalogue/products/<id>/history` | Product history (§8) | ✓ | **not shown** (audit_log is SA-only, 01 AC-24): tab hidden, route → 403 | 403 |
| `/admin/catalogue/categories` | Category tree (§2) | edit | read-only | 403 |
| `/admin/catalogue/categories/new` | Create category (§2) | ✓ | 403 | 403 |
| `/admin/catalogue/categories/<id>` | Edit category + recent changes (§2) | edit | read-only (no history) | 403 |
| `/admin/inventory` | Find a variant to stock (§10) | ✓ | ✓ | 403 |
| `/admin/inventory/variants/<variantId>/receive` | Receive stock (§11) | ✓ | ✓ | 403 |
Unknown or malformed `<id>` → admin 404 (`src/app/admin/not-found.tsx`). A 403 uses the 01 AccessDenied content, which names nothing about the refused section. The AdminNav "Catalogue" and "Inventory" items stop showing "Coming soon". The `ComingSoon` component stays in place for the other sections.

**List URL state** (products, inventory): `q`, `category` (id), `status` ∈ `active|inactive` (omitted = all), `stock` ∈ `in_stock|low_stock|out_of_stock`, `page` (1-based, omitted when 1). These are GET forms, so the list works without JS and back/forward restores it. Invalid values are ignored. A page beyond the last page renders the last page.

**Product sub-nav** (all `/admin/catalogue/products/<id>*`): `<nav aria-label="Product sections">` with links "Details", "Variants (3)", "Images (2)", "History" (SA only). The current link has `aria-current="page"`, a maroon-50 background and a 2 px maroon underline. Below 640 px it is a 2 × 2 grid of 48 px links (no horizontal scroll). These are links, not ARIA tabs, so each section is its own page with its own h2 and URL.

**Catalogue sub-nav** (`/admin/catalogue*`): `<nav aria-label="Catalogue sections">` with "Products" and "Categories", same style.

## 2. Components
Reused as is: Button (primary / secondary / destructive / ghost, loading state), Input, Select, Textarea, Field, Card, Badge, EmptyState, ConfirmDialog, Toast, FormAlert, AccessDenied, Pagination (02, with `nav aria-label="Pagination"`), PriceTag (02, `sm`, admin list "from" price), StockBadge (02, admin lists add the number beside it), icons. Table → stacked cards below 1024 px, following the 01 StaffList pattern (`<caption class="sr-only">`, `thead` sr-only on mobile).

New (proposed; builder places them under `src/components/admin/catalogue/` unless noted):
| Component | Contract |
|---|---|
| **AdminPageHeader** (`admin/`) | Back link "‹ Products" (44 px), h1 (Noto Serif, maroon-700, wraps), optional status Badge and primary action on the right (≥ 640) or full width under the h1 (< 640). h1 has `tabIndex={-1}` so focus can move to it after navigation. |
| **StatusBadge** | "Active" (success text on #E8F3EC with check icon) / "Inactive" (ink-600 on ivory-100 with pause icon). Icon `aria-hidden`; the text carries the meaning. |
| **VisibilityLine** | One line under the h1, computed on the server: "Live on the shop" · "Hidden: product is inactive" · "Hidden: category is inactive" · "Hidden: no active variant". Icon plus text, never colour alone. |
| **ErrorSummary** (`ui/`) | Shown at the top of a form when the server returns 2 or more field errors. It is a `role="alert"` box (error border, #FCEBEA background) with heading "Fix {n} problems to save" and a list of links, one per error, each moving focus to its field. With a single error, only the inline field error is shown. |
| **MoneyInput** (`ui/`) | Input with a visible "₹" prefix (`aria-hidden`; the label says "(₹)"), `inputmode="decimal"`, 16 px, accepts up to 2 decimals and strips commas. The server re-validates. |
| **SlugInput** | Prefilled from the English name while the user hasn't edited it. Lowercase, hyphens only. Helper: "Used in the web address: /products/{slug}". On an active product, the helper adds a warning: "Changing this breaks links people have shared." |
| **SpecListEditor** | An ordered list of rows (max 20). Each row is a `<fieldset>` with legend "Specification {n}", fields "Label" (≤ 40) and "Value" (≤ 120), and icon buttons "Move specification {n} up", "Move specification {n} down" and "Remove specification {n}" (44 px). "Add specification" is a secondary button, hidden at 20 rows, where the note "You can add up to 20." appears instead. After an add, focus moves to the new row's Label. After a remove, focus moves to the next row's Label, or to "Add specification". |
| **SortOrderInput** | Number input "Display order" with helper "Lower numbers show first." (no drag). |
| **ActivationPanel** | Card under the product header: readiness checklist plus the Activate/Deactivate button (§7). |
| **ImageUploader** | File input, preview, alt text and Upload button (§6). |
| **ImageList** | Ordered `<ol>` of image cards with move/set-main/alt/hide controls (§6). |
| **ConflictAlert** (`ui/`) | `role="alert"` box shown on 409 (§9). |
| **AuditList** | Newest-first list of history entries (§8). |
| **VariantStockFigures** | `<dl>` "On hand", "Reserved", "Available" (on hand − reserved), with StockBadge. |

## 3. Products list `/admin/catalogue`
**Purpose:** find any product quickly (active or not) and see whether it is live and in stock.
**Entry:** AdminNav "Catalogue", the "‹ Products" back link, after deactivation.
**Mobile (360), top to bottom:** h1 "Catalogue" → catalogue sub-nav (Products · Categories) → SA only: primary "Add product" (full width, 48 px) → IO only: view-only banner → search form: Input "Search products" (type=search, helper "Name, Tamil name or SKU"), then a "Filters" disclosure button (`aria-expanded`) that reveals Select "Category" (top-level and indented sub-categories, "All categories"), Select "Status" (All / Active / Inactive) and Select "Stock" (All / In stock / Low stock / Out of stock), and a "Search" submit button (48 px, full width) → result summary "Showing 1–25 of 132 products" (`role="status"` after changes) → product cards → Pagination (page size 25).
**Product card / table row:** thumbnail (first active image, 48 px, `alt=""`, lotus fallback) · name as the link to `/admin/catalogue/products/<id>` (Tamil name below in ink-600, `lang="ta"`) · category · "3 variants (2 active)" · price "₹49 – ₹1,799" · stock StockBadge for the product's best active variant, plus "Out of stock: 1 variant" when relevant · StatusBadge · VisibilityLine (short form). There is one link per card, with no nested controls, so the card stays a single tab stop.
**Desktop (≥ 1024):** h1 and "Add product" on one line. Filters show inline on one row (no disclosure). A table with columns: Image, Product, Category, Variants, Price, Stock, Status. Sorted by name (A–Z), inactive products included.
**States:**
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered. A filter or page change keeps the old rows dimmed with `aria-busy="true"` and the 2 px gold progress bar (02 pattern). Reduced motion: static "Loading…". |
| Empty: no products at all | EmptyState: h2 "No products yet". SA text: "Add your first product. It stays hidden from the shop until you activate it." with Button "Add product". If no category exists yet: text "Add a category first. Every product belongs to one." with Button "Add category". IO text: "A store admin hasn't added products yet." No button. |
| No results | EmptyState: h2 "No products match", text "Check the spelling, or clear the filters.", Button "Clear search and filters". |
| Error | Inline EmptyState: h2 "We couldn't load products", text "Please try again.", Button "Try again". Reference id shown in ink-600 (01 pattern). |
| No permission | FO/PC/PR/customer → 403 AccessDenied. anon → sign-in with `next`. |
| Success (arriving after create/deactivate) | Toast from the action (see the sections below). |

## 4. Create / edit product `/admin/catalogue/products/new` and `/<id>`
**Purpose:** enter what a customer reads: name, category, description, specifications.
**Entry:** "Add product" or a product link in the list.
**Layout (360):** AdminPageHeader (back "‹ Products", h1 "Add product" or the product name, StatusBadge, VisibilityLine) → edit only: product sub-nav → edit only: ActivationPanel (§7) → form, one column, max 640 px:
1. Input "Product name" (required, ≤ 120, character count)
2. Input "Tamil name (optional)" (`lang="ta"`, ≤ 120)
3. SlugInput "Web address name"
4. Select "Category" (required; parents and their indented children. Inactive ones are labelled "(inactive)" and stay selectable, with a helper warning when one is chosen: "This category is inactive, so the product won't show on the shop until it is activated.")
5. Textarea "Description (optional)" (≤ 5,000, live count "1,200 of 5,000 characters" with polite updates only every 10 seconds or on blur, helper "Plain text. Leave a blank line between paragraphs.")
6. SpecListEditor "Specifications (optional)" (fieldset legend, helper "For example: Material — Brass")
7. SortOrderInput "Display order"
8. Buttons: primary "Create product" / "Save changes", ghost "Cancel" (back to list or details). On mobile they are full width, the primary first.
**Create flow:** on success, redirect to `/admin/catalogue/products/<id>/variants`. Toast: "Product created. It's inactive. Add a variant to make it ready to go live." Focus goes to the h1.
**Desktop (≥ 1024):** name and Tamil name side by side, slug and category side by side. ActivationPanel sits in a right column (320 px) beside the form, sticky.
**IO view:** the same header and sub-nav, then a `<dl>` of the same fields. Specifications show as a `<dl>`. No ActivationPanel button; its checklist still shows as information.
**States:**
| State | Behaviour / copy |
|---|---|
| Loading (edit) | Server-rendered. Save button loading: keeps its width, `aria-busy`, text "Saving…". Only the button is disabled, so the fields stay readable. |
| Validation (inline) | "Enter a product name." · "Keep the name to 120 characters or fewer." · "Choose a category." · "Use lowercase letters, numbers and hyphens, like brass-kuthu-vilakku." · "Each specification needs a label and a value." · "Description can be up to 5,000 characters." Each field gets `aria-invalid` and an error linked with `aria-describedby`. ErrorSummary shows when there are 2 or more. |
| Slug taken (`SLUG_TAKEN`) | On the slug field: "Another product already uses this web address. Try adding a size or material, like brass-diya-small." |
| Success (edit) | Toast "Changes saved." Focus stays on "Save changes". The form is marked clean and `expected_updated_at` is refreshed. |
| Conflict (`CONFLICT`) | §9. |
| Error (server/network) | FormAlert (`role="alert"`) at the top: "We couldn't save your changes. Please try again." Values are kept and focus moves to the alert. |
| Session ended | FormAlert: "Your session has ended. Sign in again in a new tab, then save." with a link to `/sign-in` (opens a new tab, labelled "(opens in a new tab)"). Values are kept. |
| No permission | IO on `/new` → 403. An IO write (crafted request) → `FORBIDDEN` FormAlert: "You don't have permission to change the catalogue." Others → 403. |
| Not found | Admin 404. |

## 5. Variants `/admin/catalogue/products/<id>/variants` (+ `/new`, `/<variantId>`)
**Purpose:** manage each size, weight or pack with its own SKU, price, MRP and stock.
**Entry:** product sub-nav "Variants", the redirect after product create.
**List layout (360):** product header and sub-nav → intro (ink-600): "Each size, weight or pack is a variant with its own SKU, price and stock." → SA: secondary "Add variant" (full width) → variant cards in display order:
- Label (h3, wraps) with Tamil label below (`lang="ta"`), SKU in monospace-styled ink-600 "SKU: BRS-KV-12"
- PriceTag `sm` (price, MRP, % off)
- VariantStockFigures (On hand 34 · Reserved 0 · Available 34) with StockBadge and "Low-stock alert at 5"
- StatusBadge
- Actions, each 48 px and stacked on mobile: link "Edit" (accessible name "Edit variant BRS-KV-12"), link "Receive stock" (name "Receive stock for BRS-KV-12"), button "Activate"/"Deactivate" (name "Activate variant BRS-KV-12"). IO sees only "Receive stock".
**Desktop:** a table with caption "Variants of {product}" and columns SKU, Label, Price, MRP, On hand, Available, Stock status, Low-stock at, Status, Actions.
**Variant form (create/edit, one column):**
1. Input "SKU" (required, auto-uppercased as typed, pattern `A–Z, 0–9, -`, 2–40, helper "Letters, numbers and hyphens, like BRS-KV-12."). After the first stock receipt it is locked and shown as text with the note "SKU can't change after stock has been received." (D9, AC-35: `hasStockHistory`; a server `SKU_LOCKED` shows the same note on the field)
2. Input "Size or weight label" (required, ≤ 60, helper "What the customer chooses, like 12 inch or 100 g.")
3. Input "Tamil label (optional)" (`lang="ta"`)
4. MoneyInput "Price (₹)" (required, > 0, ≤ ₹10,00,000, helper "Inclusive of all taxes.")
5. MoneyInput "MRP (₹)" (required, ≥ price, helper "Same as the price if there's no discount.") A live preview line under it (polite, updated on blur): "Customers see ₹1,799, MRP ₹2,199 (18% off)."
6. Input "Shipping weight in grams (optional)" (`inputmode="numeric"`, 1–1,000,000)
7. Input "Low-stock alert at" (default 5, 0–100,000, helper "We show 'Only a few left' to customers at or below this number.")
8. SortOrderInput "Display order"
9. "Create variant" / "Save changes" and "Cancel".
On create, the variant starts inactive: redirect to the list, toast "Variant BRS-KV-12 created. It's inactive.", and focus goes to that variant's "Activate variant BRS-KV-12" button. On edit, the page redirects to the list with toast "Variant BRS-KV-12 saved." and focus on that variant's "Edit" link. Price, MRP and is_active changes are audited, so the form adds the small note: "Price and MRP changes are recorded in the product history."
**Activate/Deactivate variant:** ConfirmDialog.
- Activate: "Activate BRS-KV-12?", body "Customers can choose it once the product is live."
- Deactivate: "Deactivate BRS-KV-12?", body "Customers can't choose it any more. Its stock is kept." If it is the **last active variant of an active product**, the body adds a bold warning: "This is the product's last active variant. The product will disappear from the shop." (decision D3)
- After confirming, a toast is shown and focus returns to the same row's toggle, whose label has changed.
**States:**
| State | Behaviour / copy |
|---|---|
| Empty | EmptyState: h2 "No variants yet". SA text: "Add at least one variant with a price. A product can't go live without one." Button "Add variant". IO text: "No variants yet." |
| Loading | As §4. |
| Validation | "Enter a SKU." · "Use capital letters, numbers and hyphens, like BRS-KV-12." · "Enter a label, like 12 inch." · "Enter a price in rupees, like 1799 or 1799.50." · "Price must be more than ₹0." · "Enter the MRP. Use the price if there's no discount." · "Price can't be more than the MRP." (shown on **Price**, with MRP also `aria-invalid`) · "Enter a whole number of grams." · "Enter a number from 0 to 100,000." |
| SKU taken (`SKU_TAKEN`) | On SKU: "Another variant already uses SKU BRS-KV-12." |
| Conflict | §9. |
| Error / session / no permission / 404 | As §4. |

## 6. Image manager `/admin/catalogue/products/<id>/images`
**Purpose:** add up to 8 photos with alt text, set the main image and their order, and hide images.
**Entry:** product sub-nav "Images", ActivationPanel "Add an image" link.
**Layout (360):** product header and sub-nav → counter "3 of 8 images" → SA: ImageUploader card → h2 "Images on the shop" with ImageList → h2 "Hidden images" (collapsed disclosure, shown only if any exist).
**ImageUploader** (one image at a time; the form is not submitted until it has alt text):
1. A visible `<label>` "Choose an image" styled as a secondary button (48 px). The native `<input type="file" accept="image/jpeg,image/png,image/webp,image/avif">` stays focusable (visually hidden but not `display:none`), so keyboard and screen reader users reach a real file input. Helper (linked): "JPEG, PNG, WebP or AVIF, up to 5 MB, at least 800 px on the longest side."
2. After choosing: a preview (`alt=""`; the text next to it says "Preview of {filename}, {w} × {h} px"), the file name, and "Choose a different image".
3. Textarea "Alt text" (required, 3–200, helper "Describe what the photo shows for people who can't see it, like 'Brass kuthu vilakku with five wicks, front view'.", count).
4. Primary "Upload image". While uploading: `aria-busy`, label "Uploading…", indeterminate gold bar (static under reduced motion).
5. On success: the image is appended to the end of ImageList and is **active immediately** (02 schema default `is_active = true`; see note N3). Toast "Image added." The uploader resets and focus moves to the new image's card heading "Image 4".
At 8 active images the uploader is replaced by the note: "You have 8 images, the most allowed. Hide one to add another."
**ImageList** (`<ol aria-label="Image order">`). Each `<li>` card contains:
- Thumbnail (1:1, white tile) with its real alt text as `alt`.
- Heading h3 "Image {n}", and Badge "Main image" on position 1 (the main image is simply the first, with no separate flag).
- Alt text shown, with "Edit alt text" (secondary). This opens an inline form with Textarea "Alt text", "Save" and "Cancel". On save, focus returns to "Edit alt text" and the toast "Alt text saved." shows.
- Reorder buttons (44 px, icon plus visible text on ≥ 640, icon-only with names below 640): "Move image {n} up", "Move image {n} down" and "Make image {n} the main image" (not rendered on position 1). Move up is not rendered for the first image and move down not for the last. **No drag and drop in 03a.** After a move, focus stays on the same image's same button at its new position, or on the opposite button if that one has disappeared. A polite live region says "Image 3 moved to position 2." Each move saves straight away (no separate save) as one atomic call (AC-38) that sends the full active order the page showed plus the new order; "Make main image" is a single move too.
- "Hide image" (secondary). ConfirmDialog "Hide image {n}?", body "It won't show on the shop. You can show it again later." On confirm, it moves to Hidden images and focus moves to the next image's heading (or the list heading). If it was the last active image of an active product, the body adds: "The product will show 'Image coming soon' on the shop."
- Hidden images list: thumbnail, alt, and "Show image again" (blocked at 8 active, which shows the 8-image note).
**Desktop:** uploader on the left (360 px), ImageList as a 2-column grid of cards on the right. Order reads left to right, top to bottom.
**IO view:** ImageList without any buttons. Alt text is shown. Hidden images are not listed.
**States:**
| State | Behaviour / copy |
|---|---|
| Empty | EmptyState inside the list area: h2 "No images yet", text "Add at least one photo so customers can see the product. Until then the shop shows 'Image coming soon'." |
| Wrong type | On the file input: "Choose a JPEG, PNG, WebP or AVIF image." |
| Too large | "This image is {size} MB. Choose one up to 5 MB." |
| Too small | "This image is {w} × {h} px. Choose one at least 800 px on its longest side." |
| Alt missing / short | "Describe the image in at least 3 characters." · "Keep alt text to 200 characters or fewer." |
| Upload failed (network/storage) | FormAlert in the uploader: "The image didn't upload. Check your connection and try again." The chosen file and alt text are kept. Retrying is safe: the upload carries an Idempotency-Key fixed for this file choice. |
| Limit reached (`IMAGE_LIMIT`, e.g. another admin uploaded at the same time) | FormAlert: "This product already has 8 images. Hide one to add another." |
| Conflict on reorder | ConflictAlert: "The image order was changed by someone else. We've loaded the latest order. Try your move again." The list reloads and focus moves to the alert. `INVALID_IMAGE_ORDER` (an image was hidden or added meanwhile) shows the same alert and reload. |
| Image fails to load (thumbnail) | Lotus fallback tile plus "Image can't be shown" text. The controls stay usable. |
| No permission | IO: no controls rendered. A crafted write → `FORBIDDEN` alert. Others → 403. |

## 7. Activation flow (ActivationPanel, on the product Details page)
**Purpose:** make it obvious what is needed before a product goes live, and make going live or hidden a deliberate act.
**Panel content:** h2 "Shop status". StatusBadge plus VisibilityLine, then the checklist `<ul aria-label="Ready to go live">`. Each item has an icon and text (never colour alone):
| Check | Met | Not met | Kind (proposed; decision D1) |
|---|---|---|---|
| Active variant | "1 or more active variants" ✓ | "Needs an active variant with a price" ✗ plus link "Go to variants" | **Required** (DB rule, intent) |
| Image | "1 or more images" ✓ | "No images: the shop will show 'Image coming soon'" ⚠ plus link "Add an image" | Recommended (warning) |
| Category | "Category '{name}' is active" ✓ | "Category '{name}' is inactive: the product stays hidden until it's activated" ⚠ plus link to the category. If the parent is inactive: "Parent category '{parent}' is inactive: the product stays hidden until it's activated" ⚠ | Warning |
| Stock | "In stock" ✓ | "No stock yet: the shop will show 'Out of stock'" ⚠ plus link "Receive stock" | Warning |
**Activate (SA):** primary "Activate product" is always enabled (never a disabled button that can't explain itself).
- If the required check fails: no dialog. An inline error under the button (`role="alert"`) says "Add and activate a variant first, then activate the product." and focus moves to the "Go to variants" link. The server also refuses with `PRODUCT_NEEDS_ACTIVE_VARIANT` (AC-8) and the same copy. All checklist figures come from the server in the product read (AC-36: active variant and image counts, category/parent active, available units, visibility); only the variant check blocks (D6).
- Otherwise a ConfirmDialog: "Activate {name}?", body "It will appear on the shop within a minute." Any warnings are listed in the body ("No images yet." / "Its category is inactive, so it stays hidden." / "No stock yet."). Buttons "Activate" / "Cancel".
- On success: StatusBadge "Active", VisibilityLine updated, toast "{name} is active. It will show on the shop within a minute." Focus moves to the panel heading "Shop status".
**Deactivate (SA):** secondary "Deactivate product". ConfirmDialog (destructive style): "Deactivate {name}?", body "It disappears from the shop within a minute. Nothing is deleted, and you can activate it again." On success, toast "{name} is inactive." Focus moves to the panel heading.
**IO:** the panel shows the status and checklist only, with no buttons.
**Conflict:** if the row changed since the page loaded, the server returns `CONFLICT` and the dialog closes. ConflictAlert at the top of the panel: "This product was changed by someone else. We've loaded the latest version. Check the status, then try again."
**Categories** use the same pattern (no checklist). Activate a sub-category whose parent is inactive: the dialog warns "Its parent '{parent}' is inactive, so it stays hidden." Deactivate a category with live products: "{n} live products in this category will disappear from the shop." (pluralised; for a top-level category {n} includes its sub-categories' live products). With 0 the body is the standard text.
**Impact figures (D8, AC-37):** the category count, "last active variant" (§5) and "last active image" (§6) warnings are read from the server when the dialog opens. They are advisory: deactivation is never blocked, and the toggle itself only checks for a conflict (§9). If the figure can't be loaded, the dialog still opens with the line "We couldn't check what this will hide." and stays confirmable.

## 8. History `/admin/catalogue/products/<id>/history` (SA only)
**Purpose:** see who changed a price, MRP or live status, and when.
**Content:** h2 "History", intro "Price, MRP and active changes for this product and its variants. Newest first." AuditList: `<ol>` of entries, each with:
- `<time>` "22 Dec 2026, 4:05 pm"
- Actor: staff email (or display name), "System" when the actor is null, "Former staff member" when the profile is gone
- The change, in words with an arrow that carries its own visually-hidden text:
  - "BRS-KV-12 price: ₹1,799 → ₹1,899" (`→` is `aria-hidden`, followed by sr-only "changed to")
  - "BRS-KV-12 MRP: ₹2,199 → ₹2,299"
  - "BRS-KV-12 variant activated" / "deactivated"
  - "Product activated" / "Product deactivated"
Pagination: 20 per page. Category edit page: a "Recent changes" section (last 10 activations/deactivations) uses the same AuditList.
**States:** Empty: "No changes recorded yet. Price, MRP and active changes will appear here." · Loading: server-rendered · Error: "We couldn't load the history. Please try again." plus "Try again" · IO and others: tab not rendered, route → 403.

## 9. Conflict state (optimistic concurrency, all edit forms; decision D2)
When the save's `expected_updated_at` no longer matches:
- The form is **not** saved. The user's typed values stay in the fields.
- ConflictAlert (`role="alert"`, focus moves to its heading) shows h2 "Someone else changed this {product / variant / category}", text "{actor} saved changes at 4:05 pm, after you opened this page. Your changes are not saved yet.", and a short list of the fields that differ: "Price — theirs: ₹1,899 · yours: ₹1,849".
- Two buttons:
  - "Load their version" (secondary): discards the user's edits and reloads. Focus moves to the h1.
  - "Save my version" (primary): re-submits with the new `expected_updated_at`, so it overwrites their change deliberately. This writes audit entries as normal.
- If a third change lands in between, the alert repeats.
Image reorder and activation conflicts reload directly (§6, §7). There is nothing to merge there.
**Scope (D7, AC-34):** every edit form, every activate/deactivate toggle, image alt text, hide and show, and the category image change carry `expected_updated_at`. Toggles, hide/show and alt text show a ConflictAlert with "We've loaded the latest version. Check it, then try again." and reload (no "Save my version"). If the server finds the row already holds the submitted values, it reports success (`replayed`) and the normal success toast shows. A missing or malformed `expected_updated_at` is `VALIDATION_FAILED`: FormAlert "This page is out of date. Reload it and try again."

## 10. Inventory: find a variant `/admin/inventory`
**Purpose:** for SA and IO, find any variant by SKU or name and go to Receive stock.
**Layout (360):** h1 "Inventory" → intro "Find a variant to receive stock." → search form: Input "Find a variant" (type=search, helper "SKU, product name or Tamil name", `enterkeyhint="search"`), Select "Stock" (All / In stock / Low stock / Out of stock), Button "Search" → summary "Showing 1–25 of 412 variants" → variant cards: product name (Tamil below, `lang="ta"`), variant label, SKU, StatusBadges for product and variant ("Variant inactive" text when it is), VariantStockFigures, and link "Receive stock" (name "Receive stock for {SKU}", 48 px, full width) → Pagination (25).
An exact SKU match is listed first. If the search exactly matches one SKU, the result still shows as a list (no auto-redirect, so nothing surprising happens).
**Desktop:** table with columns Product, Variant, SKU, On hand, Reserved, Available, Stock, Status, Action.
Receiving stock is allowed for inactive variants and products (stock up before going live).
**Order (AC-39):** exact SKU match first (when searching), then out of stock, low stock, in stock, then product name (A–Z) and variant display order. Inactive variants and products are listed, labelled as above.
**States:** Initial (no query) lists all variants in that order, 25 per page · No results: "No variants match '{q}'. Check the SKU or try part of the product name." · Empty catalogue: "No variants yet. A store admin adds them in Catalogue." · Loading/error: as §3 · No permission: FO/PC/PR → 403.

## 11. Receive stock `/admin/inventory/variants/<variantId>/receive`
**Purpose:** record stock that arrived, counted once, with a note.
**Entry:** "Receive stock" from Inventory, the Variants list or the ActivationPanel stock link. The back link is `‹ Inventory` or `‹ {product}`, depending on `from`.
**Layout (360):** h1 "Receive stock" → summary Card: product name, variant label, SKU, VariantStockFigures → form (max 480 px):
1. Input "Quantity received" (required, whole number 1–100,000, `inputmode="numeric"`)
2. Textarea "Note" (required, 3–200, count, helper "For example: supplier invoice number. Don't enter customer details.")
3. Input "Supplier reference (optional)" (≤ 100, helper "Invoice or delivery note number. Letters, numbers and . _ : - only.") (C7)
4. Primary "Review" (48 px, full width)
**Confirmation:** ConfirmDialog "Add {qty} to {SKU}?", body "{product}, {label}. On hand goes from {before} to {after}." If qty is over 1,000, the body adds in warning colour with an icon: "That's a large quantity. Check it before confirming." Buttons "Add to stock" (loading "Adding…") / "Go back" (focus returns to Quantity).
**Idempotent submit:** the server renders the form with a fresh Idempotency-Key in a hidden field. Double clicks, retries and network resends reuse the key, so the server replays the first result and nothing is counted twice. The "Add to stock" button is disabled while pending. A new key is issued only after a success is shown.
**Success:** the dialog closes. A `role="status"` success box replaces the form: h2 "Stock received" (focus moves to it), text "{qty} added to {SKU}. On hand is now {after}." The figures come from the server's returned row, not the earlier estimate. Links: "Receive more for this variant" (fresh form and key, focus to Quantity), "Find another variant", "Back to {product}". VariantStockFigures update. A replayed result shows the same box with the added line "This receipt was already recorded. It was not counted twice."
**States:**
| State | Behaviour / copy |
|---|---|
| Validation | "Enter how many arrived." · "Enter a whole number from 1 to 100,000." · "Add a note of at least 3 characters, like the invoice number." · "Keep the note to 200 characters or fewer." · Supplier reference: "Use letters, numbers and . _ : - only, up to 100 characters." Server codes `INVALID_QUANTITY` / `INVALID_REASON` map to the same copy. |
| Network error / unknown outcome | FormAlert: "We couldn't confirm the receipt. Try again. It won't be counted twice." Button "Try again" re-sends the **same key**. |
| Server error | FormAlert: "Something went wrong and the stock was not changed. Please try again." |
| Variant not found | Admin 404. |
| Session ended | As §4. The key is kept, so it is safe to retry after signing in. |
| No permission | FO/PC/PR/customer → 403. A function call refused with `42501` → FORBIDDEN alert "You don't have permission to receive stock." |
| Conflict | None: receipts add to whatever is there, under a row lock. The success box always shows the server's figures. |

## 12. Categories `/admin/catalogue/categories` (+ `/new`, `/<id>`)
**Purpose:** keep the 2-level category tree that the shop's rail and filters use.
**Tree layout (360):** h1 "Catalogue" → sub-nav (Categories current) → SA "Add category" → `<ul aria-label="Categories">` of top-level categories in display order, each with a nested `<ul>` of sub-categories indented 16 px with a left rule (line-strong). Each row: name as a link to edit (Tamil below, `lang="ta"`), "{n} products", StatusBadge, and for a child under an inactive parent the text "Hidden: parent inactive". No expand/collapse in 03a (two levels stay short).
**Desktop:** the same tree in a Card, with name, Tamil name, products, display order and status in aligned columns (a list with CSS grid, not a table).
**Category form:**
1. "Category name" (required, ≤ 80)
2. "Tamil name (optional)" (`lang="ta"`)
3. SlugInput (helper "/shop/{slug}")
4. Select "Parent category" ("None: top level" plus top-level categories except itself). Disabled with a visible explanation when the category has sub-categories: "This category has sub-categories, so it must stay at the top level."
5. Category image (optional, one): the same file input rules as §6, with "Replace image" and "Remove image". No alt field: the shop shows the name beside it and uses `alt=""` (02 CategoryTile). (AC-40) "Replace image" uploads the new file and saves it at once; toast "Category image replaced." "Remove image" opens ConfirmDialog "Remove the image from {name}?", body "The shop will show the category without a picture. You can add one again later."; toast "Category image removed.", focus moves to "Choose an image". Both carry the row's `expected_updated_at`; a conflict shows §9. Upload errors as §6.
6. SortOrderInput
7. Save / Cancel
Activation: a "Shop status" panel with Activate/Deactivate and ConfirmDialogs (§7). The edit page adds "Recent changes" (SA only, §8).
**States:** Empty: "No categories yet. Add one to start building the catalogue." plus "Add category" · Validation: "Enter a category name." · slug as §4 ("Another category already uses this web address.") · `CATEGORY_DEPTH`: on Parent, "Sub-categories can't have their own sub-categories. Choose a top-level category." · Conflict §9 · Error/session/no permission/404 as §4.

## 13. Copy catalogue additions (English; Tamil added later by key)
Section and heading text: "Catalogue", "Products", "Categories", "Inventory", "Add product", "Add variant", "Add category", "Details", "Variants ({n})", "Images ({n})", "History", "Shop status", "Ready to go live", "Images on the shop", "Hidden images", "Recent changes", "Receive stock", "Stock received".
Field labels: as quoted in §4–§12.
Status text: "Active", "Inactive", "Live on the shop", "Hidden: product is inactive", "Hidden: category is inactive", "Hidden: parent inactive", "Hidden: no active variant", "Main image", "Variant inactive".
Toasts and state copy: as quoted in §3–§12. The view-only banner text is in §0.

## 14. Accessibility acceptance criteria
Playwright (Chromium, 360×740 and 1280×800) with `@axe-core/playwright` (wcag2a, wcag2aa, wcag21aa, wcag22aa), as the SA and IO fixture users. All tests that save, upload or receive are `@writes` (ephemeral stacks only). Hosted runs only open screens read-only.
Fixtures needed: a 2-level tree with an inactive parent; an inactive product with no variant; a product with 3 variants (one inactive, one low stock, one out of stock); a product with 2 images and one hidden image; a product with 8 active images; a Tamil name and label; 26 or more products (2 pages); audit entries for a price change and an activation; committed test images (valid 1200 × 900 PNG, 600 × 400 PNG, 6 MB file, .gif).

- **A11Y-1 (axe clean):** Given every route in §1 in each state named in its table (empty, validation errors shown, conflict alert, upload errors, confirm dialogs open, success box) as SA, and the read-only routes as IO, When axe runs at 360 and 1280 px, Then there are 0 violations.
- **A11Y-2 (no horizontal scroll):** Given each A11Y-1 screen at 360×740, Then `document.documentElement.scrollWidth <= 360`. Tables become cards below 1024 px, and the product sub-nav wraps to 2 × 2.
- **A11Y-3 (keyboard journey, metric 5):** Given SA at 360 px with keyboard only, When they create a category and activate it, create a product in it, add 2 variants (price and MRP), upload 1 image with alt text, receive 10 units for one variant and activate the product, Then every step completes without a pointer, and the product page shows "Active" and "Live on the shop".
- **A11Y-4 (labels):** Given each form, Then `getByLabel` resolves every field named in §4–§12 ("Product name", "Tamil name (optional)", "Category", "SKU", "Price (₹)", "MRP (₹)", "Low-stock alert at", "Alt text", "Choose an image", "Quantity received", "Note", "Supplier reference (optional)"). Required fields carry `aria-required="true"` or `required`, and the visible label says "(optional)" on optional ones. Specification rows are fieldsets with legends "Specification {n}". Every icon-only button has a name that includes its target ("Move image 2 up", "Remove specification 3", "Activate variant BRS-KV-12").
- **A11Y-5 (errors and summary):** Given the product form submitted with an empty name and no category, Then an ErrorSummary with `role="alert"` reads "Fix 2 problems to save" and links to both fields. Each field has `aria-invalid="true"` and an `aria-describedby` error with an icon and text, and focus is on the first invalid field. Activating a summary link focuses its field. Given a single error, Then no summary shows and focus is on that field. Given price ₹500 and MRP ₹400, Then "Price can't be more than the MRP." shows on Price, and both fields are `aria-invalid`.
- **A11Y-6 (focus after actions):** Given SA, When a product is created, Then the variants page loads with focus on the h1 and the toast text in the polite region. When an edit is saved, Then focus stays on "Save changes". When a variant is created, Then focus is on "Activate variant {SKU}". When a product is activated or deactivated, Then focus is on "Shop status". When an image is hidden, Then focus is on the next image heading. When stock is received, Then focus is on "Stock received". No action leaves focus on `body`.
- **A11Y-7 (file input):** Given the image manager, Then the file input is a native `input[type=file]` reachable by Tab, with accessible name "Choose an image" and the type/size/dimension helper in its description. A visible focus ring shows on its styled label. Choosing the 6 MB file, the .gif or the 600 × 400 image shows the matching §6 error linked to the input with `aria-invalid`. Upload is refused until alt text is 3 or more characters. During upload, the button has `aria-busy="true"`.
- **A11Y-8 (reorder without drag):** Given 3 images, When the user activates "Move image 3 up" with the keyboard, Then the order saves, the live region says "Image 3 moved to position 2.", and focus is on that image's move button at its new position. "Make image 2 the main image" moves it to position 1 with Badge "Main image". The first image has no "Move up" and the last has no "Move down". No interaction needs dragging (WCAG 2.5.7).
- **A11Y-9 (targets):** Given 360 px, Then every button, link, checkbox, select, file-input label and sub-nav item measures at least 44 × 44 px (primary buttons 48 px tall), with no two targets overlapping.
- **A11Y-10 (contrast and non-colour cues):** Given all screens, Then text meets 4.5:1 and borders and focus rings meet 3:1 (ui-reference tokens only, no gold-400/500 text on ivory). Active/Inactive, stock status, checklist items and visibility each show text plus an icon, never colour alone. Focus is visible (2 px maroon-700, 2 px offset).
- **A11Y-11 (dialogs):** Given any ConfirmDialog (activate, deactivate, hide image, receive, leave unsaved), When it opens, Then focus is inside it, the background is inert, the title names the item ("Deactivate BRS-KV-12?"), Escape cancels with no change, and focus returns to the trigger. On confirm, focus moves as in A11Y-6.
- **A11Y-12 (conflict):** Given two SA sessions editing the same variant, When session B saves after A, Then B sees a `role="alert"` ConflictAlert with focus on its heading, the differing field listed with "theirs" and "yours", and B's typed values still in the fields. "Load their version" shows A's values. "Save my version" saves B's values and adds one more audit entry.
- **A11Y-13 (IO read-only):** Given IO on any catalogue page, Then there are 0 `input`, `textarea`, `select` or file inputs and 0 buttons named Save, Create, Activate, Deactivate, Upload, Hide, Move or Edit. Values are in `dl`/table text, the "View only" note is present, the History link is absent, and `/history` and `/new` return the 403 page. "Receive stock" links are present and work.
- **A11Y-14 (Tamil-ready):** Given a product with a Tamil name and a variant with a Tamil label, Then each Tamil input and each displayed Tamil value has `lang="ta"`, and long Tamil values wrap without horizontal scroll at 360 px.
- **A11Y-15 (headings and titles):** Given each screen, Then there is exactly one h1, sections are h2 in visual order, and `document.title` follows AC-41: `/admin/catalogue` and `/admin/inventory` keep "{Section} · Sannidhi" (01, C4); every other page is "{Page} · Admin · Sannidhi" (for example "Add category · Admin · Sannidhi"), and product sub-pages are "{Product name} · {Details|Variants|Images|History} · Admin · Sannidhi" (for example "Brass kuthu vilakku · Variants · Admin · Sannidhi"). Titles are unique per page. The sub-navs are `nav` landmarks with unique labels, and the current link has `aria-current="page"`.
- **A11Y-16 (live regions and reduced motion):** Given a list filter change, image move, upload or receipt, Then the result is announced through the single polite region (or `role="alert"` for errors). Under `reducedMotion: 'reduce'`, transitions compute to ≤ 0.01 s and progress shows the text "Loading…" / "Uploading…".
- **A11Y-17 (idempotent receive):** Given the receive dialog, When "Add to stock" is activated twice quickly or the request is retried with the same key, Then exactly one ledger row is added, the success box shows the server's on-hand figure, and a replay shows "This receipt was already recorded. It was not counted twice."
- **A11Y-18 (money inputs):** Given "Price (₹)", Then it has `inputmode="decimal"` and 16 px text. "1,799.50" saves as ₹1,799.50 (179950 paise). "17.999" and "abc" show "Enter a price in rupees, like 1799 or 1799.50."
- **A11Y-19 (unsaved changes):** Given a dirty product form, When the user follows the "Variants" sub-nav link, Then a ConfirmDialog "Leave without saving?" opens with focus on "Stay". "Stay" keeps the values, and "Leave" navigates.

## 15. UX decisions for Raja (recommendation first)
- **D6 Activation prerequisites.** Recommend: block activation only without an active variant (already a rule). A missing image, an inactive category or zero stock show as warnings in the checklist and confirm dialog, and do not block. Alternative: also require at least 1 image with alt text (server-enforced).
- **D7 Edit conflicts.** Recommend optimistic concurrency via `updated_at`: if someone else saved first, nothing is overwritten silently. The second person sees what changed and chooses "Load their version" or "Save my version". Alternative: last save wins (simpler, risks lost price edits).
- **D8 Hiding things that are live.** Recommend: allow deactivating a product's last active variant, or a category with live products, after a confirm dialog that states the effect ("{n} live products will disappear from the shop"). Alternative: block until the products are moved or deactivated first.
- **D9 SKU changes.** Recommend: SKU editable until the variant's first stock receipt, then locked (to fix a typo afterwards, deactivate the variant and create a new one). Alternative: always editable (ledger and links keep the variant id, but printed labels and shared `?variant=` links break).

## 16. Notes for other roles
- **Architect:**
  - N1: Conflict check needs `expected_updated_at` on every update service and a `CONFLICT` 409 code. The image reorder needs a batch update with the same check.
  - N2: History needs the actor's email/display name. SA must be able to read it (profiles RLS), or the audit entry stores it.
  - N3: `product_images.is_active` defaults to **true** in 02, unlike the intent's "new rows start inactive". The designer assumes an uploaded image is live at once (alt text is required first). Confirm or change.
  - N4: The 8-image limit counts active images. Hidden ones don't count. Confirm the server enforces it (`IMAGE_LIMIT`).
  - N5: Error codes proposed: `SLUG_TAKEN`, `SKU_TAKEN`, `CATEGORY_DEPTH`, `PRODUCT_NO_ACTIVE_VARIANT`, `IMAGE_LIMIT`, `CONFLICT`, `FORBIDDEN`.
  - N6: The receive page shows on-hand "before/after" as an estimate, then the server's figure.
  - N7: The D4 lock needs "has receipts" in the variant read.
  - N8: The stock filter on lists needs the staff stock status per variant/product.
  - N9: Category image upload follows the same bucket rules as product images.
- **Tester:** use the accessible names in §4–§14 as locators. Every save, upload and receive test is `@writes`. Assert that no stock number appears in public pages after admin edits (02 AC-13 unchanged).
- **Builder:**
  - Replace `ComingSoon` on `/admin/catalogue` and `/admin/inventory` only.
  - Keep the 01 table→card pattern.
  - Never render a disabled primary button as the only explanation of a rule.
  - No drag-and-drop library in 03a.


---

# Part C — Test strategy (tester)
Author: Claude (tester) · Date: 2026-12-22 · Status: draft for the spec gate (rev 2: aligned with AC-34…41, changed AC-2/3/5/6/7/10/14/17/21/26/30/32/33, conflicts C1–C14 and Part B §8/§11/A11Y-15; rev 3, 2026-12-22: aligned with the architect plan review C15–C22 — `categoryHistory`, `q` 1/101 → `22023` via `private.admin_search_like`, five §5.2 input schemas, `/admin/inventory` TTFB + perf path filter, three upload states, `updated_at` pass-through, `tests/db/sku-lock-race.test.ts`).
Inputs: Part A (AC-1…41, FR-1…11, §3 errors table, §4 migration), Part B (A11Y-1…19, §1 routes, §8 history, §9 conflict, §11 receive with supplier reference, §12 category image, §14 fixtures), 02 Part C (format), 01/02/hotfix tests (`supabase/tests/00…19`, `tests/**`, `e2e/**`).
Assumption: every recommendation in D1–D9 is approved. Rows that depend on a pending decision are marked **[D#]**; if Raja picks the alternative, those tests are rewritten before build (with his OK), never after. No code or tests are written in this stage. Expected error codes follow C5: `SLUG_TAKEN`, `SKU_TAKEN`, `CONFLICT` (stale edit; DB `STALE_WRITE` only inside `reorder_product_images`), `PRODUCT_NEEDS_ACTIVE_VARIANT`, `SKU_LOCKED`.

## 1. Levels and tags
U = Vitest unit (`tests/unit/**`, fakes, no DB) · DB = pgTAP (`supabase/tests/2x_*.test.sql`, one rolled-back transaction per file, ephemeral only) · DBM = multi-connection Vitest (`tests/db/**`, `vitest.db.config.ts`, host-guarded to 127.0.0.1/localhost) · E = Playwright (projects mobile-360 and desktop 1280) · P = perf (`tests/perf/**`, throwaway volume stack) · CI = workflow assertion in `tests/unit/ci/workflows.test.ts`.
Tags (01 rules, enforced by `tests/unit/ci/smoke-tags.test.ts`):
- **`@writes`**: every E test that submits any 03a form (create, edit, toggle, upload, alt text, move, category image replace/remove, receive), including submissions expected to fail validation or to hit a conflict (a validation bug would otherwise write on dev), every test that seeds rows through the local owner connection, and every Storage upload or upload attempt. Ephemeral stacks only.
- **`@writes @local-only`**: tests that make a row visible on the storefront (activate product/category). They change `/shop` counts that 02 storefront tests assert, so they run alone in the `exclusive` project after the parallel projects, and deactivate their own category in `finally`.
- **hosted-safe (no tag)**: GET-only admin visits as the fixed fixture SA and IO users against the 02 fixture catalogue (AC-31). These run in `e2e-hosted` on dev/staging; the growth guard (`HOSTED_GUARDED_TABLES`, which already includes `audit_log`) must stay flat. Opening a confirm dialog that only reads impact figures (AC-37) and then cancelling is hosted-safe only if the test asserts no network action call was made; otherwise `@writes`.
- **`@smoke`**: only the anon gate check (no role fixture, GET only). Admin screens need a role fixture, so they are never smoke.
- DB, DBM, P and U never run hosted (n/a by construction).

## 2. Traceability (every id; regression = stays in the suite forever)
New pgTAP files: 20 `catalogue_new_rows_inactive`, 21 `product_activation_guard`, 22 `image_guards` (product and category images), 23 `catalogue_audit`, 24 `admin_products`, 25 `admin_receive`, 26 `sku_lock`, 27 `admin_stock_variants`, 28 `reorder_product_images`.

| Id | Level | Planned test file(s) | Where it runs / tag |
|---|---|---|---|
| AC-1 category list | U, E | `tests/unit/server/admin-catalogue-service.test.ts` (tree order sort_order, name; product counts incl. inactive); `e2e/admin/catalogue-readonly.spec.ts` (SA + IO, fixture tree, IO has no controls) [D3]; `e2e/admin/catalogue-categories.spec.ts` (inactive parent "Hidden: parent inactive", image) | readonly: hosted-safe; categories: `@writes` |
| AC-2 category create | U, DB, E | `tests/unit/validation/admin-catalogue.test.ts` (name 0/1/80/81, slug pattern/80/81); 20 (`NEW_ROW_INACTIVE`, `updated_by`); 18 (depth, unchanged); `tests/unit/server/errors-admin-catalogue.test.ts` (`categories_slug_key` → `SLUG_TAKEN` field `slug`); `catalogue-categories.spec.ts` (created inactive, duplicate slug → `SLUG_TAKEN` on field `slug` with B §12 copy, `CATEGORY_DEPTH` → field `parentId`, row counts unchanged on error) | `@writes` |
| AC-3 category edit | U, DB, E | service test (stale `expectedUpdatedAt` → `CONFLICT`, same values → `replayed`); 22 (`categories/<other id>/x.png` → `IMAGE_PATH_MISMATCH` on insert and update; `categories/<own id>/…` OK; null OK); admin-images-service test (category pair, C19/C21: `createCategoryImageUpload` → path `categories/<categoryId>/<imageId>.<ext>`, `attached` when `image_path` already equals it (returns `categoryUpdatedAt`), `uploaded` / `upload` as AC-15 without the count check; `attachCategoryImage` same sniff/size/dimension checks, no alt, then `setCategoryImage` with `expectedUpdatedAt` → `CONFLICT` when stale); `catalogue-categories.spec.ts` (edit fields; image at `categories/<id>/<imageId>.<ext>`, no alt field, storefront tile `alt=""`) [D4]; `e2e/admin/catalogue-conflict.spec.ts` [D7] | DB ephemeral; E `@writes` |
| AC-4 category toggle | DB, E | 23 (one `category.activated`/`deactivated` entry, `slug`); `catalogue-categories.spec.ts` (confirm shows live-product count from AC-37, never blocked) [D8]; `e2e/admin/catalogue-visibility.spec.ts` (products leave `/shop` HTML on next request; API `s-maxage` ≤ 60 still asserted by 02 `e2e/api/catalogue.spec.ts`) | `@writes`; visibility `@writes @local-only` |
| AC-5 product list | DB, U, E | `24_admin_products.test.sql` (substring on name/name_ta/slug, SKU prefix, literal `%` `_` `\`, trim; length rule (C18): `null`, `''` and `'   '` → no search (all rows), 2 and 100 chars after trim accepted, 1 char, `' a '` and 101 chars → `throws_ok` SQLSTATE `22023` message `INVALID_QUERY` (as SA; also as a non-staff caller, accepted per Part A §4 note); `private.admin_search_like` has no API-role EXECUTE; top-level category includes children, active filter, stock filter, best-of-active else all-variants status, "No variants" excluded under a stock filter, order `lower(name), id` incl. two names differing only by case, default `p_limit` 25, limit clamp 1…100, offset clamp, `total_count`); `tests/unit/catalogue/admin-search-params.test.ts` (URL state per `ProductListQuery`, each key checked alone: invalid key dropped, never thrown, incl. `q` of 1 and 101 chars after trim, `page` 0/402/`abc`, non-uuid `category`; canonical key order; filter change resets page; page beyond last); `tests/unit/server/admin-catalogue-service.test.ts` (`listProductsAdmin` → rpc `admin_products(q, category, true\|false\|null, stock, 25, (page−1)×25)`; `22023` → `VALIDATION_FAILED`); `catalogue-readonly.spec.ts` (columns on fixture data, A–Z order); `e2e/admin/catalogue-products.spec.ts` (search by unique run prefix, 26+ seeded rows → 2 pages of 25) | readonly hosted-safe; products `@writes` |
| AC-6 product create | U, DB, E | validation test (120/121, 5 000/5 001, 20/21 specs, label 40/41, value 120/121, `.strict()`); 20; errors test (`products_slug_key` → `SLUG_TAKEN`); `catalogue-products.spec.ts` (inactive; dup slug → `SLUG_TAKEN` field `slug`; inactive-category warning) | `@writes` |
| AC-7 product edit | U, E | service test (`CONFLICT` with `details.current`, `replayed`); `catalogue-products.spec.ts` (slug warning only once visible; no redirect: old slug → 404); `catalogue-conflict.spec.ts` [D7] | `@writes` |
| AC-8 activation rule | DB, U, E | 21 (as SA, service_role and postgres: `PRODUCT_NEEDS_ACTIVE_VARIANT`, row unchanged, no audit; inactive variant only → refused; ≥1 active → one `product.activated`; guard fires only inactive→active; no image / inactive category / inactive parent / 0 stock → accepted); errors test (code mapping); `catalogue-products.spec.ts` (inline alert, focus to "Go to variants") [D6]; `catalogue-visibility.spec.ts` (appears on `/shop/<cat>` when category visible) | `@writes`; visibility `@local-only` |
| AC-9 deactivate | DB, E | 21 (always allowed, also with no variants); 23 (one `product.deactivated`); `catalogue-visibility.spec.ts` (`/products/<slug>` 404 on next request) | `@writes @local-only` |
| AC-10 add variant | U, DB, E | `tests/unit/catalogue/rupees.test.ts` (`"49.5"`→4950, `"0.01"`→1, `"9999999.99"`, no float path: `"0.29"`→29, `"1.10"`→110; commas stripped first: `"1,799.50"`→179950, `"1,00,000"`→10000000; `"17.999"`, `"abc"`, `","`, `"1,,"`-only-commas → invalid); validation test (SKU trim + upper-case, 1/2/40/41 chars, leading `-`; label 60/61; weight 0/1/1 000 000/1 000 001; threshold 0/100 000/100 001); 20 (inactive; inventory row `0/0`); 23 (one `product_variant.created` with price, mrp, is_active) [D1]; errors test (`product_variants_sku_key` → `SKU_TAKEN`); `e2e/admin/catalogue-variants.spec.ts` (dup SKU → `SKU_TAKEN` field `sku`) | `@writes` |
| AC-11 price / MRP edit | U, DB, E | validation (price 0 / 0.01 / 1 000 000 / 1 000 000.01; price > MRP → path `mrp`); 23 (one `product_variant.updated` with only changed fields `{old,new}` paise; CHECK `23514` when Zod is skipped); errors test (`23514` constraint → `VALIDATION_FAILED` field `price`/`mrp`); `catalogue-variants.spec.ts` [D1] | `@writes` |
| AC-12 non-audited edits | DB, E | 23 (label, label_ta, sku (no movements), weight, threshold, sort_order each → 0 entries, `updated_at`/`updated_by` change); `catalogue-variants.spec.ts` | `@writes` |
| AC-13 variant toggle | DB, U, E | 23 (`is_active {old,new}`); 21 (deactivating last active variant of an active product allowed, product `is_active` unchanged); service test (toggle without `expectedUpdatedAt` → `VALIDATION_FAILED`; stale → `CONFLICT`); `catalogue-variants.spec.ts` (last-variant warning) [D8]; `catalogue-visibility.spec.ts` (product leaves storefront) | `@writes`; visibility `@local-only` |
| AC-14 history (C13) | DB, U, E | 23 (IO / FO / customer read 0 `audit_log` rows; variant entries carry `details->>'product_id'`); `tests/unit/server/admin-catalogue-service.test.ts` (`productHistory`: filter = product entries + its variants' entries only (another product's variant excluded), `created_at desc, id`, 20 per page, page 2; `categoryHistory(db, categoryId, limit = 10)` (C15; UI label "Recent changes"): last 10, default limit 10; actor = email / "System" (null actor, source ≠ `app`) / "Former staff member" (source `app`, no profile); rupee formatting; SKU prefix on variant lines); `tests/unit/components/admin-catalogue/AuditList.test.tsx` (B §8 lines, `→` `aria-hidden` + sr-only "changed to", empty and error states); `e2e/admin/catalogue-history.spec.ts` (SA: 21 seeded entries → 20 + page 2, newest first; category "Recent changes" 10; IO: History tab absent, `/history` 403) [D1][D3] | `@writes` |
| AC-15 upload | U, E | `tests/unit/server/image-sniff.test.ts` (magic bytes and dimensions on committed fixtures); `tests/unit/server/admin-images-service.test.ts` (role, type, size, `< 8` check; imageId = `idFromKey(userId, key)`, path `products/<productId>/<imageId>.<ext>`, ext from contentType (jpeg→jpg); `upsert: false`; measured width/height; appended sort order = max + 10, first image 10; **upload states (C21), checked in §5.3 order**: row with that id on the same product → `attached` with no `list`/sign call, on another product → `IDEMPOTENCY_CONFLICT`; no row + `storage.list` exact name match → `uploaded`, no sign call, no count check; a `list` hit on a different name (prefix only) is not a match → `upload`; no row + no object → `< 8` check then `upload` with token; **attach**: row by imageId first → `replayed: true`, no download; insert `23505` on `product_images_pkey` → re-read → `replayed`; reject → `IMAGE_INVALID` field `file`); `e2e/admin/catalogue-images.spec.ts` (real signed upload of png, jpg, webp, avif to local Storage; row active; storefront gallery unaffected for inactive product; **retry**: same file re-sent with the same key after the PUT succeeded (attach blocked once by `page.route`) → Storage duplicate is treated as uploaded, attach runs, exactly one row and one object; after success the uploader's key changes) [D2][D4] | `@writes` (ephemeral Storage only) |
| AC-16 rejections | DB, U, E | 22 (9th active insert → `IMAGE_LIMIT`; hidden ones don't count); admin-images-service test (each reject branch calls `storage.remove([path])` and inserts nothing); `catalogue-images.spec.ts` (gif, svg, png-named-.jpg, text-named-.jpg, 600×400, 10 001 px, 6 MB, 9th image) [D2][D4]; `tests/db/image-limit-concurrency.test.ts` (2 connections attach #8 and #9 at once → exactly one succeeds, ×5) | `@writes` |
| AC-17 manage images | DB, U, E | 22 (reactivation counts toward 8; reactivated → `sort_order` = max + 10); service test (alt/hide/show without or with stale `expectedUpdatedAt` → `VALIDATION_FAILED` / `CONFLICT`); `catalogue-images.spec.ts` (alt 2/3/200/201, hide, show again (last position), blocked at 8; storefront order = `sort_order`, active only); no delete control rendered | `@writes` |
| AC-18 path ownership | DB | 22 (`products/<other id>/x.png` → `IMAGE_PATH_MISMATCH` on insert and on update of path or product_id; `fixtures/x.svg` OK; `products/<own id>/…` OK) | ephemeral |
| AC-19 new rows inactive | DB | 20 (authenticated SA inserting `is_active = true` into categories, products, variants → `NEW_ROW_INACTIVE`, 0 rows; same insert as postgres and service_role succeeds; insert inactive as SA succeeds) | ephemeral |
| AC-20 no deletes | DB, U | 20 (SA delete on categories/products/variants → 42501); 13 and 19 unchanged (images delete grant stays); `tests/unit/security/admin-no-delete.test.ts` (no `.delete(` and no `storage.remove` outside the attach reject path in 03a sources) | ephemeral |
| AC-21 find and receive | DB, U, E | 25 (SA and IO call `receive_stock` with `admin-receive:<key>` and `receipt:<ref>`; null reference when omitted; actor = caller; inactive variant allowed); `tests/unit/server/stock-service.test.ts` (prefixes, empty reference → null, returned levels); validation (reference `[A-Za-z0-9._:-]`, 1/100/101, space and `/` rejected, empty = omitted); `e2e/admin/inventory-receive.spec.ts` (route `/admin/inventory/variants/<id>/receive`; "Supplier reference (optional)" field and helper (B §11); receipt with reference → movement `reference = receipt:<ref>`; levels update from the server row) | `@writes` |
| AC-22 idempotent receive | DB, E | 25 (same key + qty → `replayed`, one movement; same key other qty → `IDEMPOTENCY_CONFLICT`; drift = 0 rows); `inventory-receive.spec.ts` (double click, Back + resubmit → one movement, "already recorded" line); 02 `tests/db/stock-concurrency.test.ts` race unchanged | `@writes` |
| AC-23 receive errors | U, E | stock-service test (`INVALID_QUANTITY`→`quantity`, `INVALID_REASON`→`note`, `INVALID_REFERENCE`→`reference`, `VARIANT_UNAVAILABLE`→404 copy); validation (qty 0/1/100 000/100 001, note 2/3/200/201); `inventory-receive.spec.ts` (B §11 copy per field incl. reference; 0 movements after each) | `@writes` |
| AC-24 pages | U, E, smoke | `tests/unit/admin/catalogue-pages-require-role.test.ts` (every Part B §1 route × 7 principals; `requireRole` before any read; IO → 403 on `/new`, `/variants/new`, `/categories/new`, `/history`) [D3]; `e2e/admin/catalogue-access.spec.ts` (same matrix over HTTP); 01 `e2e/admin/role-matrix.spec.ts` unchanged; `e2e/smoke/admin-catalogue-gate.spec.ts` (anon → sign-in) | unit/U; access: hosted-safe (GET); gate: `@smoke` |
| AC-25 writes refused | U, DB, E | `tests/unit/admin/catalogue-actions.test.ts`, `tests/unit/admin/inventory-actions.test.ts` (each action, incl. reorder and category image remove, × IO/FO/PC/PR/customer/anon → `FORBIDDEN`/`UNAUTHENTICATED` before input is parsed; service not called); `tests/unit/admin/action-roles.test.ts` (`ACTION_ROLES` map: catalogue writes SA only, receive SA + IO; C12); 13 and 16 unchanged (RLS + Storage policy); `e2e/admin/catalogue-forbidden-writes.spec.ts` (an SA action request is captured, then replayed with IO / FO / customer cookies → `FORBIDDEN`, rows unchanged); `e2e/admin/catalogue-storage-policy.spec.ts` (IO JWT: `createSignedUploadUrl` and direct upload refused) [D3][D4] | `@writes` |
| AC-26 admin read functions | DB | 24 and 27, each: SA, IO rows; FO, PC, PR, customer 0 rows; anon and service_role 42501; `prosecdef`, `proconfig` has `search_path=""`; a signed-in user with no raw-table read gets 0 rows (any valid `q`; an invalid `q` gives `22023` before the gate, Part A §4 note, revealing no data); `private.admin_search_like(text)`: `prosecdef` false, `search_path=""`, no EXECUTE for anon/authenticated/service_role | ephemeral |
| AC-27 one entry per change | DB | 23 (price+mrp+active in one UPDATE → 1 row; same-value UPDATE → 0; actor_id = uid; source `app` / `service_role` / `database`; entity_type and entity_id; `sku`+`product_id` / `slug` keys; action matches `^[a-z_]+\.[a-z_]+$`; append-only and SA-only read unchanged via 04) [D1] | ephemeral |
| AC-28 storefront/API unchanged (incl. **02 AC-35**) | DB, U, E | every 01/02 test unchanged; **02 AC-35 → `supabase/tests/13_catalogue_rls_matrix.test.sql`** (anon 42501 on the four raw tables, customer 0 rows, no anon select policy); `tests/unit/supabase/migration-03a-scope.test.ts` (the 03a migration names none of the four read functions, stock functions, or table grants); `catalogue-visibility.spec.ts` (after admin edits, public HTML and `/api/v1/catalogue/*` JSON contain no stock numbers or `low_stock_threshold`, 02 AC-13) | DB ephemeral; visibility `@local-only` |
| AC-29 no-oversell unchanged | DB, U | 11, 12 unchanged; migration-03a-scope test (no `create table`, `add column`, `add value`, no stock function, no `inventory_levels`/`stock_movements` DDL); 19 function rows for reserve/release/drift unchanged | ephemeral |
| AC-30 explicit grants (C11) | DB, U | **19 change** (§6 item 2): three rows `admin_products(text, uuid, boolean, stock_status, integer, integer)`, `admin_stock_variants(text, stock_status, integer, integer)`, `reorder_product_images(uuid, uuid[], uuid[])` → `{authenticated}`, plan 49 → 52; 19 (e) and 13 cover the six new `private.*` trigger functions (no API-role grant); migration-03a-scope test (each new public function has `revoke all … from public, anon, authenticated, service_role` before its grant); 01 `tests/unit/supabase/migration-grants.test.ts` R2 covers the revokes | ephemeral |
| AC-31 zero growth | E, U | `catalogue-readonly.spec.ts`, `catalogue-access.spec.ts` and `inventory-readonly.spec.ts` (GET only, fixture SA/IO); existing `e2e/global-teardown.ts` guard (audit_log included); smoke-tags extension (§6) proves every 03a write helper forces `@writes` | hosted-safe |
| AC-32 speed | P | `tests/perf/admin-speed.test.ts` (volume stack: `admin_products` and `admin_stock_variants` p95 each ≤ 150 ms via `explain analyze` timing over 50 calls for no filter, `q` (name substring and SKU prefix), stock filter; `/admin/catalogue` and `/admin/inventory` TTFB p95 ≤ 500 ms each (C20) on `next start` with an SA session minted on the local stack, 5 warm-ups then 50 timed requests, same four cases (no filter, name substring, SKU prefix, stock filter) on each page; output `test-results/perf/admin-perf.json` with one entry per function/page × case); `tests/unit/ci/workflows.test.ts` (§6 item 3, gated: ci.yml `perf-filter` lists `src/app/admin/catalogue/**`, `src/app/admin/inventory/**`, `src/server/services/admin-*`, `src/server/services/stock*`; the 02 `PERF_PATHS` assertion unchanged) | P only (`@writes`, host-guarded); CI assertion U |
| AC-33 360 px + a11y (C10) | E | see A11Y-1 (0 violations), A11Y-2, A11Y-5, A11Y-11 | as below |
| AC-34 edit conflicts (D7) | U, E | service test per update kind (category, product, variant edit; product/category/variant toggles; image alt/hide/show; category image replace/remove): token rule (C22): the fake records the exact string passed to `.eq('updated_at', …)` and it is byte-identical to the submitted `expectedUpdatedAt` for `…12:00:00.123456+00:00`, `…12:00:00.1+00:00`, `…12:00:00+00:00` and `…12:00:00.123456Z` (never `Date`-rounded, never re-formatted); `details.updatedAt` is the re-read string verbatim; negative control: a reference that sends `new Date(expected).toISOString()` goes red on the µs and `+00:00` cases; 0 rows + row already holds values → `replayed: true`, no write; 0 rows + different → `CONFLICT` with `details.current` in form field names (money as rupee strings), `details.updatedAt`, `details.updatedBy = {email}` or `null`; missing / malformed → `VALIDATION_FAILED`; validation test (`ExpectedUpdatedAt`: 0–6 fractional digits, `Z` and `+00:00`/`+05:30` accepted; no offset, 7 digits, date only, `abc` rejected); `catalogue-conflict.spec.ts` also posts the page's token back after a no-op save to prove the PostgREST round-trip matches (timestamptz compare, not text) → `replayed`, no `CONFLICT`; `catalogue-conflict.spec.ts` (two SA contexts; B §9 copy; "Load their version"; "Save my version" → exactly one more audit entry; toggle conflict → reload alert, no "Save my version"); DB 23 (a conflicting write writes no audit entry) [D7][D1] | U; E `@writes` |
| AC-35 SKU lock (D9) | DB, U, E | `26_sku_lock.test.sql` (before any movement: SA changes SKU OK; after one `receive_stock`: SKU change → `SKU_LOCKED` as SA, service_role and postgres, row unchanged; same-SKU UPDATE and other-field UPDATEs still allowed; lock per variant (sibling unaffected)); errors test (`SKU_LOCKED` → code `SKU_LOCKED` field `sku`); service test (variant read returns `hasStockHistory`); `tests/db/sku-lock-race.test.ts` (DBM, Part A §4 note: fresh variant, connection A first `receive_stock`, connection B SKU change, started together, ×5 → never "SKU changed and a movement exists", never `40P01`; either order allowed); `catalogue-variants.spec.ts` (after a receipt the SKU shows as text with "SKU can't change after stock has been received."; replayed stale form posting a new SKU → field error, SKU unchanged) | DB ephemeral; E `@writes` |
| AC-36 activation readiness (D6) | U, E | service test (one round-trip; `activeVariantCount`, `activeImageCount`, `categoryActive`, `parentActive` (true at top level), `availableUnits` = Σ(on_hand − reserved) over active variants only; `visibility` precedence `product_inactive` > `no_active_variant` > `category_inactive` with table cases incl. inactive parent); `tests/unit/components/admin-catalogue/ActivationPanel.test.tsx` (checklist warnings vs the one blocker); `catalogue-products.spec.ts` (no image + inactive category + 0 stock → confirm lists warnings, activation accepted) [D6] | U; E `@writes` |
| AC-37 hiding live items (D8) | U, E | service test (category live count: active product with ≥ 1 active variant, top-level includes sub-categories, any inactive category on the path excluded, inactive products excluded; `isLastActiveVariant`, `isLastActiveImage` true only for an active product); `catalogue-categories.spec.ts`, `catalogue-variants.spec.ts`, `catalogue-images.spec.ts` (dialog shows the figure; confirm always succeeds) [D8] | U; E `@writes` |
| AC-38 image reorder (C8) | DB, U, E | `28_reorder_product_images.test.sql` (SA: permutation → `sort_order` = 10, 20, 30; hidden images keep `sort_order`; expected order ≠ current active order → `STALE_WRITE`, nothing changes; new order missing / duplicating / adding a hidden or foreign image → `INVALID_IMAGE_ORDER`; IO, FO, customer → 42501; `prosecdef` false (invoker); no audit row; no partial update on error); errors test (`STALE_WRITE` → `CONFLICT`, `INVALID_IMAGE_ORDER` → `VALIDATION_FAILED`, 42501 → `FORBIDDEN`); `tests/db/image-reorder-concurrency.test.ts` (two sessions reorder from the same expected order → exactly one succeeds, ×5); `catalogue-images.spec.ts` (move up/down, "Make main image" in one call; conflict → list reloads) | DB ephemeral; E `@writes` |
| AC-39 inventory list (C9) | DB, U, E | `27_admin_stock_variants.test.sql` (default 25, clamp 1…100, offset, `total_count`; `q` product name / Tamil name substring and SKU prefix, literal `%` `_` `\`; length rule as AC-5 (C18): blank → all, 2/100 accepted, 1 and 101 → `22023` `INVALID_QUERY`; order: exact SKU first (q in any case), then out, low, in, then `lower(product name)`, variant `sort_order`, id; status boundaries available 0 / = threshold / threshold + 1, reserved counted; stock filter; inactive variants and products included); `tests/unit/catalogue/inventory-search-params.test.ts` (per `StockListQuery`, each key alone; 1/101-char `q`, bad `stock`, `page` 0/402 dropped, never thrown); `tests/unit/server/stock-service.test.ts` (`searchVariantsForStock` → rpc `admin_stock_variants(q, stock, 25, (page−1)×25)`); `e2e/admin/inventory-readonly.spec.ts` (SA + IO on fixture data: columns, "Receive stock for {SKU}" links, no-results copy) ; `inventory-receive.spec.ts` (seeded exact-SKU-first case) | DB ephemeral; readonly hosted-safe; receive `@writes` |
| AC-40 category image (C14) | U, E | service test (replace sets `image_path` to new path, remove sets null, both with `expectedUpdatedAt` → `CONFLICT` when stale, no `storage.remove`, no audit row); `catalogue-categories.spec.ts` ("Replace image" toast; "Remove image" dialog copy, toast, focus to "Choose an image"; storefront tile without image) [D2][D4] | `@writes` |
| AC-41 titles (C4) | E | `e2e/a11y/admin-catalogue-landmarks.spec.ts` (roots `Catalogue · Sannidhi`, `Inventory · Sannidhi`; every other §1 route `{Page} · Admin · Sannidhi`; product sub-pages `{Product name} · {Details\|Variants\|Images\|History} · Admin · Sannidhi`; titles unique across routes); 01 `admin-shell.spec.ts` keeps the root check (§6 item 1) | hosted-safe for read-only routes; form routes in a `@writes` describe |
| A11Y-1 axe | E | `e2e/a11y/admin-catalogue-axe.spec.ts`: read-only states (list, categories, product details/variants/images/history, inventory, receive form untouched, IO views) hosted-safe; write states (validation shown, conflict, upload errors, dialogs open, success box) in a `@writes` describe. Threshold: 0 violations | split |
| A11Y-2 no h-scroll | E | `e2e/a11y/admin-catalogue-layout.spec.ts` (scrollWidth ≤ 360, table→cards, 2×2 sub-nav) | hosted-safe |
| A11Y-3 keyboard journey | E | `e2e/a11y/admin-catalogue-keyboard.spec.ts` (create → activate end to end, keyboard only, 360) [D4][D6] | `@writes @local-only` |
| A11Y-4 labels | U, E | component tests; `e2e/a11y/admin-catalogue-forms.spec.ts` (`getByLabel` per B §14 list incl. "Supplier reference (optional)", `(optional)`, fieldset legends, target names) | `@writes` (form pages opened only on ephemeral; labels on read-only pages also checked hosted in layout spec) |
| A11Y-5 errors + summary | U, E | `ErrorSummary.test.tsx`; `admin-catalogue-forms.spec.ts` | `@writes` |
| A11Y-6 focus after actions | E | `e2e/a11y/admin-catalogue-focus.spec.ts` | `@writes` |
| A11Y-7 file input | E | `admin-catalogue-forms.spec.ts` (native input, name, description, 6 MB / gif / 600×400 errors, alt < 3 blocks, `aria-busy`) [D2][D4] | `@writes` |
| A11Y-8 reorder without drag | U, E | `ImageList.test.tsx` (buttons per position); `admin-catalogue-keyboard.spec.ts` (3 seeded images, live region text, focus) | `@writes` |
| A11Y-9 targets | E | `admin-catalogue-layout.spec.ts` (boundingBox ≥ 44, primary 48, no overlap) | hosted-safe |
| A11Y-10 contrast + cues | U, E | `StatusBadge.test.tsx`, `VisibilityLine.test.tsx` (text + icon); axe colour-contrast in A11Y-1 | as A11Y-1 |
| A11Y-11 dialogs | E | `admin-catalogue-focus.spec.ts` (focus in, inert, Escape = no change verified by row count / `updated_at`, focus returns) | `@writes` |
| A11Y-12 conflict | E | `catalogue-conflict.spec.ts` (see AC-34) [D7][D1] | `@writes` |
| A11Y-13 IO read-only | E | `catalogue-readonly.spec.ts` (0 inputs/forbidden buttons, banner, no History link, `/history` and `/new` 403, Receive links present) [D3] | hosted-safe |
| A11Y-14 Tamil | E | `admin-catalogue-layout.spec.ts` (fixture Tamil names, read-only) + `admin-catalogue-forms.spec.ts` (inputs `lang="ta"`) | split |
| A11Y-15 headings/titles | E | `admin-catalogue-landmarks.spec.ts` (one h1, h2 order, unique nav labels, `aria-current`, titles per AC-41) | as AC-41 |
| A11Y-16 live regions + motion | E | `admin-catalogue-focus.spec.ts` (filter change, move, upload, receipt announcements); `e2e/a11y/admin-catalogue-motion.spec.ts` (`reducedMotion: 'reduce'`, ≤ 0.01 s, "Loading…") | focus `@writes`; motion hosted-safe |
| A11Y-17 idempotent receive | E | `inventory-receive.spec.ts` | `@writes` |
| A11Y-18 money inputs | U, E | `MoneyInput.test.tsx`; rupees test; `admin-catalogue-forms.spec.ts` ("1,799.50" → 179950 with JavaScript and again with `javaScriptEnabled: false` (server strips commas, C14); "17.999", "abc" error) | `@writes` |
| A11Y-19 unsaved changes | E | `admin-catalogue-forms.spec.ts` (dirty form, sub-nav link, Stay/Leave) | `@writes` |
| D5 shell | E | `e2e/admin/admin-shell.spec.ts` (changed, §6 item 1) [D5] | hosted-safe |
| FR-1 no service role | U | `tests/unit/security/admin-no-service-role.test.ts` (no 03a source imports the admin client or reads `SUPABASE_SERVICE_ROLE_KEY`) | U |
| FR-3 action guard (C16) | U | `tests/unit/admin/action-roles.test.ts` (`ACTION_ROLES` exact; `requireActionRole('write.catalogue')` SA only, `'write.stock'` SA + IO; anon → `UNAUTHENTICATED`, others → `FORBIDDEN`; roles read per call); actions tests (AC-25) | U |
| FR-10 copy (C17) | U | `tests/unit/i18n/messages.test.ts` (appended: `adminCatalogue` and `adminInventory` exist, no `messages.inventory` key, no empty strings, B §13 literals from `tests/fixtures/admin-catalogue.ts`) | U |
| FR-4 / FR-5 | U | `tests/unit/server/idempotency-id.test.ts` (RFC 9562 v5 vectors, per-user distinct); service test (pkey replay → `replayed`, different values → `IDEMPOTENCY_CONFLICT`; FR-5 as AC-34) | U |
| §5.2 input schemas (C19) | U | `tests/unit/validation/admin-catalogue.test.ts`: `ImageExt` (jpg/png/webp/avif only; `jpeg`, `gif`, `svg` rejected); `AttachImageInput` (uuid ids, ext, alt 2/3/200/201, `.strict()` extra key rejected); `CategoryImageUploadRequest` (uuid, four content types, `image/gif` rejected, size 0/1/5 242 880/5 242 881, key shape, `.strict()`); `AttachCategoryImageInput` (uuid ids, ext, `expectedUpdatedAt` required and per `ExpectedUpdatedAt`, `.strict()`); `ProductListQuery` (all optional; `q` trimmed 1/2/100/101; `category` uuid; `status` active/inactive only; `stock` three values; `page` coerced 0/1/401/402, `"2"` → 2); `StockListQuery` same `q`/`stock`/`page` cases | U |
| FR-11 / NFR errors table | U | `tests/unit/server/errors-admin-catalogue.test.ts` (every row of Part A §3 errors incl. `22023` `INVALID_QUERY` → `VALIDATION_FAILED` field `q` (C18), `SLUG_TAKEN`, `SKU_TAKEN`, `SKU_LOCKED`, `STALE_WRITE`→`CONFLICT`, `INVALID_IMAGE_ORDER`; constraint names checked before the shared fallback; 02 `/api/v1` mapping still maps any catalogue `23505` → `CONFLICT`; unknown → `INTERNAL` with request id, SQLSTATE only logged) | U |
Expectations are copied literally from Part A/B into `tests/fixtures/admin-catalogue.ts` and never imported from `src/` (01 rule), except copy keys from `en.ts` (01 practice).

## 3. Fixtures and data isolation
- **Users:** reuse the 01 fixed fixture users (`e2e-store-admin@`, `e2e-inventory-operator@`, `e2e-fulfilment-operator@`, `e2e-priest-coordinator@`, `e2e-prohithar@`, `e2e-customer@sannidhi.test`) and their storage states. No new users. AC-34 / A11Y-12 use two browser contexts with the same SA state.
- **Hosted-safe tests** read only the 02 fixture catalogue (`tests/fixtures/catalogue.ts`: `fx-` slugs, Tamil names, inactive `seasonal`). They assert structure and fixture facts that hold on dev, never counts that need new data. Dev has no `product_variant.created` entries (Part A §4 note), so no hosted test asserts history content (the History page is opened hosted only for axe/title, accepting the empty state).
- **Write tests** build their own rows. `tests/fixtures/admin-catalogue.ts` adds `seedAdminScenario(runId)` through the local owner connection (`tests/fixtures/pg-local.ts`; refuses any host but 127.0.0.1/localhost, unit-tested in `tests/unit/fixtures/admin-catalogue-fixtures.test.ts`). It makes, per test, inside one new **inactive** category `e2e3a-<worker>-<rand>`: the Part B §14 shapes (2-level tree with inactive parent; product without variants; product with 3 variants: one inactive, one low, one out of stock; product with 2 active + 1 hidden image; product with 8 active images; Tamil name and label; 26 products for paging; 21 audit entries for one product via real updates plus 11 category toggles; one entry with a null actor and source `database`, one with source `app` and a random actor id with no profile; one variant with a receipt for the SKU lock; two SKUs where one is a prefix of the other for the exact-match-first case). Seeded image rows use `fixtures/*.svg` paths (AC-18 allows them), so thumbnails load without Storage. SKUs `E2E3A-…`. Inactive categories keep these rows off the storefront, so the parallel 02 storefront tests are unaffected. `supabase/seed.sql` and the 02 fixture contract (17) are not changed.
- **Images** (committed, each ≤ 200 KB, made by `tests/fixtures/images/make-images.ts` with `sharp`, already in `node_modules` via Next [Likely]; it must become an explicit exact-pinned devDependency, builder's step): `ok-1200x900.png`, `ok-1200x900.jpg`, `ok-1000x1000.webp`, `ok-1000x1000.avif`, `edge-800x600.png` (boundary pass), `small-600x400.png`, `long-10001x40.png`, `anim.gif`, `vector.svg`, `png-named.jpg` (PNG bytes, .jpg name), `text-named.jpg`. The 6 MB file and an exactly-5 242 880-byte PNG are generated at run time into `os.tmpdir()` (never committed). No photos of people; generated patterns only.
- **Supplier references** in fixtures are invented (`INV-TEST-0001`); never a real supplier or invoice number.

## 4. Storage in CI under D4(a) [D4]
- `.github/workflows/ci.yml` e2e job and `regression.yml` throwaway e2e job stop excluding `storage-api`; the db job is unchanged. New CI assertions (§6 item 3).
- Bucket `product-images` and its policies come from 02 migration 4, so the local stack is configured exactly like dev; tests prove the bucket limits (6 MB → refused by storage-api; gif/svg → refused) and the SA-only insert policy (IO refused) through the real API — the checks 02 could only probe read-only on hosted.
- All upload helpers live in `e2e/helpers/admin-images.ts` and throw unless `NEXT_PUBLIC_SUPABASE_URL` is local; every test that uses them is `@writes`. Hosted runs never upload; Raja's manual checklist does the first real dev upload (Part A §7).
- Unit tests cover the same branches with a fake Storage client, so a Storage container failure in CI shows up as an e2e-only failure. The fake implements `list(dir, { search, limit })` (prefix search like storage-api, so the exact-name check is the service's job), `createSignedUploadUrl(path, { upsert })`, `download`, `remove`, and records every call.
- Retried uploads (C21): the e2e retry case runs on the real local storage-api so the duplicate response under `upsert: false` (409 / "already exists") is the real one, not a guess; the unit test drives `uploaded` through the fake `list`.

## 5. Approach notes
- **RLS/role tests:** new pgTAP files reuse `tests.create_user` / `tests.as` from 00 and create `tst-p2x-` rows, so they pass with or without seed. 24 and 27 assert per principal, like 13.
- **Server actions over HTTP (AC-25):** e2e captures the SA's real action request (`Next-Action` header and body) with `page.route`, then replays it from IO/FO/customer contexts and asserts the `ActionResult` error and unchanged rows. This tests the server control without depending on build-time action ids. The same capture-and-replay posts a stale `expectedUpdatedAt` (AC-34) and a changed SKU on a locked variant (AC-35) without the UI.
- **Conflicts (AC-34):** the second context's change is made through the UI of the first context (not a direct DB update), so `updatedBy` resolves to the fixture SA email; the "unknown actor" `null` case is unit-only.
- **No-JS money (A11Y-18, C14):** one Playwright context with `javaScriptEnabled: false` submits the variant form; the page must work as a plain form post.
- **Visibility:** HTML checked on the next request; API checked only for the 60 s cache header (no 60 s sleeps).
- **Negative controls (red for the right reason):** 20–28 fail first on missing triggers/functions; 22's limit test must also fail against a reference guard without the `for no key update` lock in the DBM race; 26 must fail against a reference that only checks `inventory_levels.on_hand > 0` (a received-then-zero variant stays locked); 28 must fail against a reference that skips the product row lock (DBM race); actions tests fail on missing modules, then against a reference that parses input before `requireActionRole`; AC-34 service tests fail against a reference that compares `expectedUpdatedAt` after `new Date()` (millisecond rounding); 24/27 length cases fail against the earlier reference that truncated `q` at 100 and accepted 1 char (C18); `sku-lock-race` must fail against a reference trigger that reads `inventory_levels.on_hand` instead of `stock_movements` existence (received-then-zero race), and must never see `40P01`; the upload-state tests fail against a reference that always signs a new URL (a retry then hits the existing object) (C21); `admin-search-params` / `inventory-search-params` fail against a reference that parses the whole object with one schema (one bad key drops all filters).
- **`q` length on pages (C18):** pages never send an invalid `q` to SQL because the URL parsers drop it; `catalogue-readonly.spec.ts` and `inventory-readonly.spec.ts` open `?q=a` and assert the unfiltered list with the search box showing nothing (hosted-safe, GET only), never an error page.

## 6. Existing tests that must change (each needs Raja's OK, logged in the session log before the edit)
1. **`e2e/admin/admin-shell.spec.ts`** [D5]: remove `/admin/catalogue` and `/admin/inventory` from `COMING_SOON`; add the same two paths to a new loop asserting 200, h1 = `messages.admin.sections.*`, title `{label} · Sannidhi` (unchanged by AC-41 / C4), and **no** "Coming soon" in main. Other assertions unchanged.
2. **`supabase/tests/19_api_grants.test.sql`** (AC-30, C11; the file's own contract): add exactly three rows, each `array['authenticated']`: `admin_products(text, uuid, boolean, stock_status, integer, integer)`, `admin_stock_variants(text, stock_status, integer, integer)`, `reorder_product_images(uuid, uuid[], uuid[])`; `plan(49)` → `plan(52)`. No other row changes.
3. **`tests/unit/ci/workflows.test.ts`** (additive) [D4][C20]: e2e in ci.yml and regression throwaway e2e do not exclude `storage-api`; the db job still does; `imgproxy` stays excluded; e2e-hosted unchanged; **and (C20, added in rev 3)** ci.yml `perf-filter` contains `src/app/admin/catalogue/**`, `src/app/admin/inventory/**`, `src/server/services/admin-*` and `src/server/services/stock*` in a new `it` block. The existing 02 `PERF_PATHS` constant and its assertion are not touched. (Part A §7 calls this "Part C §6 item 4"; it is item 3 here.)
4. **`tests/unit/ci/smoke-tags.test.ts`** (additive): the write helpers in `e2e/helpers/admin-catalogue.ts` and `admin-images.ts` (and `seedAdminScenario`) join the list that requires `@writes`; any test that submits an `/admin/catalogue` or `/admin/inventory` form requires `@writes`.
Dropped from the earlier list: **`tests/unit/lib/permissions.test.ts`** no longer changes (C12: action roles live in a separate `ACTION_ROLES` map; `SECTION_ROLES` and `PAGE_SECTIONS` untouched). It now guards that contract: if the builder adds `write.*` to `SECTION_ROLES`, this approved test fails and must not be edited.
Expected to stay unchanged (builder contracts, flagged as risks): `tests/unit/admin/pages-require-role.test.ts` renders `/admin/catalogue` and `/admin/inventory` as SA/IO with a mock whose `rpc` returns `undefined` — the pages must catch a failed `admin_products` / `admin_stock_variants` load and render the Part B error state, not throw [Likely]; `e2e/a11y/axe.spec.ts` case id `admin-coming-soon` (IO on `/admin/catalogue`) still passes, only its id is stale; `tests/unit/supabase/migration-grants.test.ts` R2 must match `public.stock_status` and `uuid[]` in the revoke signatures [Likely]; 13, 16, 17, 18 and all storefront specs unchanged.

## 7. Gaps and ambiguities
Earlier gaps 1–4 are closed by C13 (history scope) and C14 (AC-35 SKU lock, server comma stripping, AC-40 category image).
1. **AC-32 page timing** needs an SA session on the perf stack: minted via the local admin API (`generateLink` + `/auth/confirm`), host-guarded [Likely]. The `/admin/inventory` page budget is now set (C20: ≤ 500 ms, same four cases); closed.
5. **Upload retry (C21):** the exact Storage duplicate response under `upsert: false` (status and body) is asserted only as "PUT not ok and object exists"; the browser treating it as `uploaded` is proven in CI e2e only [Likely]. `storage.list` under SA's JWT finding the object relies on the 02 SA select policy [Likely].
6. **Token round-trip (C22):** the e2e no-op save proves PostgREST compares as `timestamptz`; the sandbox cannot run it (no Docker), so local proof is unit-only [Certain].
2. **AC-39 exact SKU match case:** SKUs are stored upper-case; tests assume the match is case-insensitive (`q = "brs-kv-12"` ranks `BRS-KV-12` first) [Likely].
3. **AC-35 on stock history from 02 seeds:** fixture variants that already have movements (02 seed/fixtures) are SKU-locked on dev; hosted tests only read, so no impact [Likely].
4. **AC-14 "Former staff member":** needs an audit row whose `actor_id` has no profile; seeded as postgres in `seedAdminScenario` (ephemeral only) [Certain].

## 8. Conflicts (Part A vs Part B vs Part C) and what tests assert
| # | Topic | Resolution (top of spec) | Tests assert |
|---|---|---|---|
| C1 | Image active on upload | active at once; product inactive start protects shop | AC-15 row active |
| C2 | History visibility | SA only | IO tab absent, `/history` 403, `audit_log` 0 rows |
| C3 | Main image | sort order, no column | first by `sort_order` shows "Main image" |
| C4 | Titles | AC-41 | roots `{Section} · Sannidhi`; others `{Page} · Admin · Sannidhi`; product sub-pages `{Product} · {Tab} · Admin · Sannidhi` |
| C5 | Error codes | `SLUG_TAKEN`, `SKU_TAKEN`, `CONFLICT` (stale), `PRODUCT_NEEDS_ACTIVE_VARIANT`, `SKU_LOCKED` | these codes; B copy; DB `STALE_WRITE` appears only in 28 |
| C6 | List page size and order | 25, `lower(name), id`, clamp 1–100 | 24 and AC-5 E rows |
| C7 | Receive route and fields | B route; optional supplier reference (B §11 field) | route + reference field, copy and `receipt:<ref>` |
| C8 | Image reorder | `reorder_product_images` (AC-38) | 28, DBM race, E conflict reload |
| C9 | Inventory sort | AC-39 via `admin_stock_variants` | 27 order cases |
| C10 | Axe threshold | 0 violations | A11Y-1 |
| C11 | `19_api_grants` size | three rows, plan 49 → 52 | §6 item 2 |
| C12 | `permissions.test.ts` | separate `ACTION_ROLES`; no test change | approved test unchanged; new `action-roles.test.ts` |
| C13 | History scope | B §8: product page 20/page incl. variants; category last 10; no per-variant panel | AC-14 row; no test for a variant panel |
| C14 | Gaps 1–3 | AC-35 trigger, server comma strip, AC-40 | 26, rupees + no-JS form, AC-40 row |
| C15 | Category history name | `categoryHistory(db, categoryId, limit = 10)` | service test names `categoryHistory`; "Recent changes" is copy only |
| C16 | Action guard signature | `requireActionRole('write.catalogue' \| 'write.stock')` | `action-roles.test.ts` and actions tests call by action key |
| C17 | Inventory copy namespace | `messages.adminInventory.*` | tests import `adminInventory.*` keys; `messages.inventory` absent (i18n test) |
| C18 | Admin search length | `private.admin_search_like`: blank → none, 1 or > 100 → `22023` | 24 and 27 `throws_ok` 22023; errors test → `VALIDATION_FAILED`; URL parsers drop invalid `q` |
| C19 | Input schemas | five §5.2 schemas | §5.2 input schemas row |
| C20 | Inventory page speed | `/admin/inventory` TTFB ≤ 500 ms; perf filter paths | AC-32 row; §6 item 3 |
| C21 | Retried image upload | `attached` / `uploaded` / `upload`; duplicate PUT = uploaded | AC-15 and AC-3 rows; e2e retry case |
| C22 | `updated_at` token | verbatim string, timestamptz compare | AC-34 row (µs, `Z`, trailing-zero cases; no-op round-trip) |
