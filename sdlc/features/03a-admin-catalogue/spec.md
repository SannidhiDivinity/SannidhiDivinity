# Spec: Admin catalogue (03a)
Intent: ./intent.md · Status: draft (Part A only; Parts B and C to follow) · Date: 2026-12-22
Holds: architecture lock and schema lock (roadmap commit 18ae24a, pending merge as PR 5).
Part A technical (architect). Part B UX (designer) and Part C test strategy (tester) are placeholders below.

## Role conflicts (filled when Parts B and C land)
| # | Topic | Positions | Proposed resolution |
|---|---|---|---|
| — | none yet | — | — |

## Decisions needed from Raja
- **D1 Price history = `audit_log` entries.** Every price, MRP or active change on a variant writes one audit entry (who, when, old → new). Creating a variant also writes one entry with its starting price, so the history is complete. No separate `price_history` table. 03b adds a batch id for bulk edits. **Recommend: yes.** Orders freeze their own prices in 05, so a history table would add no safety.
- **D2 Image rules.** Up to 8 *active* images per product. jpeg/png/webp/avif only, ≤ 5 MB, longest side 800–10 000 px, alt text 3–200 characters required. Images are deactivated, never deleted. A deactivated image's file stays in Storage, and anyone who already has its URL can still open it. Cleanup comes in a later feature. **Recommend: yes.**
- **D3 inventory_operator access.** Inventory operators get read-only catalogue screens (no edit, activate or upload controls, and the server refuses those writes) plus receive stock. They cannot see price history. **Recommend: yes.** RLS already works this way, so no database change is needed.
- **D4 Storage in CI.** Two options: (a) run Storage on the throwaway e2e stacks only, so upload tests use real signed uploads, real bucket limits and real Storage policies; or (b) keep Storage out of CI and test uploads against a stub. **Recommend (a).** This partly reverses the 02 decision "no Storage in CI". Hosted runs still never upload anything. See §8 item 5.
- **D5 One approved 01 test must change.** `e2e/admin/admin-shell.spec.ts` checks that `/admin/catalogue` and `/admin/inventory` show "Coming soon". 03a replaces those pages, so these two paths must leave that test's `COMING_SOON` list. The heading, title and 360 px checks stay as they are. The tester makes the change only after you approve it. **Recommend: approve.**

---

# Part A — Technical (architect)

Principals as in 02: **anon**, **customer** (signed in, no role), **SA** store_admin, **IO** inventory_operator, **FO** fulfilment_operator, **PC** priest_coordinator, **PR** prohithar, **service_role**.

## 1. User stories & acceptance criteria
All write ACs are `@writes` and run on throwaway stacks only (zero growth). Admin screens are server-rendered, `/admin/**` only.

### US-1 Categories (SA edits; IO reads)
- **AC-1 List.** Given SA or IO opens the categories screen, then all categories appear, active and inactive, as a 2-level tree ordered by `sort_order`, then `name`. Each shows its status (Active/Inactive), its product count (all products, active and inactive) and its image if it has one. IO sees no create, edit, activate or upload controls.
- **AC-2 Create.** Given SA submits a valid name (1–80), an optional Tamil name, a slug (suggested from the name, `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 80), an optional parent and a sort order, then one inactive category is created, with `updated_by` = SA. A duplicate slug returns field error `slug` (`CONFLICT`). A parent that is itself a sub-category, or a parent change on a category that has children, returns `CATEGORY_DEPTH`. In both error cases no row is written.
- **AC-3 Edit.** Given SA edits name, Tamil name, slug, parent, sort order or image, then the row updates. If the row changed since the form loaded (`expectedUpdatedAt` mismatch), the action returns `STALE_WRITE` and changes nothing. The image uses the US-4 upload pipeline, stored at `categories/<categoryId>/<imageId>.<ext>`, one image per category.
- **AC-4 Activate / deactivate.** Given SA toggles a category, then `is_active` flips and exactly one `audit_log` entry is written (`category.activated` / `category.deactivated`). Before a deactivation, the confirm step shows how many active products it will hide. Hidden products follow 02 FR-2: they leave the storefront HTML on the next request, and `/api/v1/catalogue/*` within 60 s.

### US-2 Products (SA edits; IO reads)
- **AC-5 List, search, filters.** Given SA or IO opens `/admin/catalogue`, then products are listed 50 per page, newest edit first (`updated_at desc, id`). Each shows name, category, Active/Inactive, variant count (active/total), lowest active price, stock status and first active image. `q` (2–100 chars after trim; `%`, `_` and `\` match literally) matches the English or Tamil name or slug as a case-insensitive substring, or any SKU as a prefix. Filters: category (a top-level category includes its sub-categories), active/inactive, and stock status. A product's stock status is the best status among its active variants, or among all its variants when none is active. A product with no variants shows "No variants" and is left out when a stock filter is set. Filter state is in the URL.
- **AC-6 Create.** Given SA submits a valid category, name (1–120), optional Tamil name, slug (≤ 80), description (≤ 5 000, plain text), specifications (≤ 20 ordered `{label 1–40, value 1–120}` pairs) and sort order, then one inactive product is created. A duplicate slug returns field error `slug`. An inactive category is allowed, and the form warns that the product stays hidden until the category is active.
- **AC-7 Edit.** As AC-6 for every field, with `STALE_WRITE` on a stale form. If the product has ever been visible, changing its slug shows a warning that old links will return 404. There are no redirects in 03a.
- **AC-8 Activation rule.** Given a product with no active variant, when SA activates it, then the action returns `PRODUCT_NEEDS_ACTIVE_VARIANT`. The database enforces the same rule for every caller, and nothing changes. Given ≥ 1 active variant, then it activates and writes exactly one `product.activated` entry. It appears on the storefront when its category is visible (02 FR-2).
- **AC-9 Deactivate.** Deactivating is always allowed and writes one `product.deactivated` entry. `/products/<slug>` then returns 404 (HTML on the next request, API within 60 s).

### US-3 Variants and prices (SA edits; IO reads)
- **AC-10 Add variant.** Given SA submits SKU (trimmed and upper-cased, then `^[A-Z0-9][A-Z0-9-]{1,39}$`, unique), label (1–60), optional Tamil label, price and MRP in rupees (`^\d{1,7}(\.\d{1,2})?$`), optional weight (1–1 000 000 g), low-stock threshold (0–100 000, default 5) and sort order. Then one **inactive** variant is stored. Money is stored as integer paise, parsed from the string with no floating point (`"49.5"` → `4950`). Postgres creates its inventory row (`on_hand 0, reserved 0`, 02 AC-17), and exactly one `product_variant.created` audit entry records the starting `price_paise`, `mrp_paise` and `is_active`. A duplicate SKU returns field error `sku`.
- **AC-11 Single price / MRP edit.** Given SA changes price and/or MRP, then exactly one `product_variant.updated` entry lists only the fields that changed, each as `{old, new}` in paise. Price ≤ 0, price > ₹10,00,000, or price > MRP is rejected inline (field `price` or `mrp`) and nothing changes. The rule is checked by Zod in the action and again by the existing database CHECKs: a request that skips Zod gets `23514` → `VALIDATION_FAILED` with the same field.
- **AC-12 Non-audited edits.** Changing only label, Tamil label, SKU, weight, threshold or sort order writes **no** audit entry. It does update `updated_at` and `updated_by`.
- **AC-13 Variant activate / deactivate.** Each toggle writes one `product_variant.updated` entry with `is_active {old, new}`. Deactivating the last active variant of an active product is allowed. The confirm step warns that the product will be hidden from the shop (02 FR-2 hides it). The product's `is_active` is left unchanged.
- **AC-14 Recent changes.** Given SA opens a variant, then its latest 10 audit entries show: time, actor email (resolved from `profiles`) or "System", and old → new values formatted in rupees. IO does not see this panel, and its `audit_log` read returns 0 rows (01 RLS, unchanged).

### US-4 Product images (SA only)
- **AC-15 Upload.** Given SA picks a jpeg, png, webp or avif file of ≤ 5 MB and enters alt text (3–200), then:
  1. The server action `createImageUpload` checks role, type and size, and confirms the product has < 8 active images.
  2. It creates a signed upload URL for `products/<productId>/<imageId>.<ext>` with SA's JWT.
  3. The browser uploads straight to Storage.
  4. `attachImage` downloads the object on the server and checks its magic bytes against the type, its size (≤ 5 MB) and its dimensions (longest side 800–10 000 px, read on the server, never trusted from the browser).
  5. It inserts one active `product_images` row at the end of the sort order, with the measured `width` and `height`.
- **AC-16 Rejections.** A disallowed type (including SVG, and a file whose extension does not match its content), an oversize file, an image too small or too large, or a 9th active image (`IMAGE_LIMIT`) is refused with a field error. If the object was already uploaded, `attachImage` removes it. No `product_images` row is written.
- **AC-17 Manage.** SA can move an image up or down, edit its alt text (3–200), and deactivate or reactivate it. Reactivating counts toward the limit of 8. The storefront gallery shows active images only, in `sort_order` (02 AC-10, unchanged). No screen deletes an image row or object.
- **AC-18 Path ownership.** The database refuses (`IMAGE_PATH_MISMATCH`) any `product_images` row whose path starts with `products/` but whose second segment is not the row's `product_id`. `fixtures/*.svg` paths keep working.

### US-5 Activation and deletion rules (database-enforced)
- **AC-19 New rows inactive.** An `authenticated` caller (`auth.uid()` not null) that inserts a category, product or variant with `is_active = true` gets `NEW_ROW_INACTIVE`, and nothing is written. `postgres` and `service_role` (seeds, fixtures, scripts) are not affected.
- **AC-20 No deletes.** No API role can delete a category, product or variant (02 grants unchanged). The 03a app has no delete path for images. The 02 SA delete grant and policy on `product_images` stay as they are, unused, so that 02 AC-28 and the 19 matrix stay unchanged.

### US-6 Receive stock (SA and IO)
- **AC-21 Find and receive.** Given SA or IO opens `/admin/inventory`, then they can search variants (same `q` rules as AC-5) and see SKU, product, label, active state, on hand, reserved, available and stock status. Inactive variants are included, so stock can be received before launch. When they receive a quantity (1–100 000) with a note (3–200, helper text: "No customer details") and an optional supplier reference (`[A-Za-z0-9._:-]{1,100}`, stored as `receipt:<ref>`), then the action calls the existing `receive_stock` with the caller's JWT and `p_idempotency_key = 'admin-receive:<key>'`. `on_hand` goes up by the quantity, exactly one `receive` movement records `actor_id` = the caller, and the screen shows the new levels.
- **AC-22 Idempotent.** Re-submitting the same form, through a double click, retry or Back + resubmit, with the same key and the same quantity writes nothing new. The same success shows again with a "Already recorded" hint (`replayed = true`). The same key with a different quantity returns `IDEMPOTENCY_CONFLICT`. After any sequence of receipts, `stock_ledger_drift()` returns 0 rows.
- **AC-23 Errors.** `INVALID_QUANTITY` → field `quantity`. `INVALID_REASON` → `note`. `INVALID_REFERENCE` → `reference`. `VARIANT_UNAVAILABLE` → 404-style message. Nothing is written in any of these cases.

### US-7 Access control
- **AC-24 Pages.** `/admin/catalogue/**` and `/admin/inventory/**`: SA ✓, IO ✓ (read-only on catalogue), FO, PC, PR and customer 403, anon redirected to sign-in. This matches the existing `e2e/helpers/role-matrix.ts` rows. Every page checks access on the server (`requireRole`). Hiding a link is never the control.
- **AC-25 Writes refused on the server.** Every catalogue write action (create, edit, activate, price, image) refuses IO, FO, PC, PR and customer with `FORBIDDEN` and changes nothing. Receive refuses FO, PC, PR and customer. The database refuses independently: the 02 RLS, Storage policies and `receive_stock` role check are unchanged and are the real control. IO cannot create a signed upload URL (the Storage insert policy is SA only).
- **AC-26 `admin_products`.** Catalogue staff (SA, IO) get rows. Every other signed-in user gets 0 rows. anon and service_role have no EXECUTE (42501). It never returns rows to a caller who cannot read the raw tables.

### US-8 Catalogue audit
- **AC-27 Exactly one entry per audited change.** One row update changes `price_paise`, `mrp_paise` or `is_active` of a variant, or `is_active` of a product or category: it writes exactly one `audit_log` row with `actor_id = auth.uid()` (null for service_role/database), the action from §4, `entity_type` (`product_variants` / `products` / `categories`), `entity_id`, and `details = {changes: {<field>: {old, new}}, source: 'app'|'service_role'|'database', …}`. A variant entry also carries `sku` and `product_id`. A product or category entry carries `slug`. An update that sets a field to the value it already has writes nothing. No other column change writes an entry. `audit_log` stays append-only and SA-read-only (01 AC-23/24 unchanged).

### US-9 Must not change (regression)
- **AC-28 Storefront and API unchanged.** Every 02 test passes unchanged: routes, DTOs, FR-2 visibility, 60 s cache headers, no stock numbers or `low_stock_threshold` in public HTML/JSON (02 AC-13), and raw catalogue tables staff-only (02 **AC-35**). The four read functions keep their signatures, bodies and grants.
- **AC-29 No-oversell unchanged.** The `reserved ≤ on_hand` CHECK, the write guard on `inventory_levels`, the append-only ledger, and the `reserve_stock` / `release_stock` / `stock_ledger_drift` grants (service_role only) are untouched. 03a adds no stock function.
- **AC-30 Explicit grants.** `supabase/tests/19_api_grants.test.sql` gains exactly one function row, `admin_products(text, uuid, boolean, stock_status, integer, integer)` → `{authenticated}`. Every other row is unchanged. The new `private.*` functions grant nothing to any API role (19 check (e)).
- **AC-31 Zero growth.** Hosted runs only open the admin screens read-only, as the fixture SA and IO. They never create, edit, upload or receive. The nightly growth guard's counts, including `audit_log`, stay unchanged.

### US-10 Quality
- **AC-32 Speed.** On the volume seed (perf job, throwaway stack), `admin_products` p95 is ≤ 150 ms in the database and the `/admin/catalogue` page p95 is ≤ 500 ms server time (TTFB, `next start`, SA session), including with `q` and with a stock filter.
- **AC-33 360 px and accessibility.** Every 03a screen has no horizontal scroll at 360 px, and axe reports no serious or critical violations at 360 and 1280 px. Form errors are tied to their fields (`aria-describedby`). Confirm dialogs trap focus. The designer owns the screen detail.

## 2. Functional requirements
- **FR-1 Layering.** Pages and server actions → domain services in `src/server/services/` → Supabase with the **caller's user-scoped client** (cookie JWT), so RLS, Storage policies and the `receive_stock` role check all apply. 03a uses no service-role key anywhere.
- **FR-2 Admin reads.** Product list and inventory search go through `admin_products` (one call per page). Category tree, product detail, variants, images and stock levels are read from the raw tables through RLS (SA and IO read all rows, 02 AC-35). Price history is read from `audit_log` (SA only).
- **FR-3 Write surface = server actions** (see §5.1 for why). One action module per area: `src/app/admin/catalogue/actions.ts` and `src/app/admin/inventory/actions.ts`. Every action:
  1. Calls `requireActionRole(section)` first, which throws `UNAUTHENTICATED` or `FORBIDDEN` as `AppError`.
  2. Validates with Zod.
  3. Calls one service function.
  4. Returns `ActionResult<T>` (§5.2) and never throws to the client.
  5. Calls `revalidatePath` on the affected `/admin` paths only.
- **FR-4 Idempotency.** Each create form and receive form carries a hidden `idempotencyKey` (UUID v4, made on the server when the form renders, validated by the existing `IdempotencyKey` schema). Creates derive the row id as `uuidV5(namespace, userId + ':' + key)`. A retry then hits the primary key (`23505` on `<table>_pkey`). The service re-reads that row: if it matches the submitted values it returns it with `replayed: true`; otherwise it returns `IDEMPOTENCY_CONFLICT`. Receives pass the key to `receive_stock`. Updates are idempotent by nature, with optimistic concurrency (FR-5).
- **FR-5 Optimistic concurrency.** Edit and toggle forms carry `expectedUpdatedAt`. The service runs `update … where id = $1 and updated_at = $2`. If 0 rows change, it re-reads: if the row already holds the requested values it returns success (`replayed: true`); otherwise it returns `STALE_WRITE` (409) and changes nothing.
- **FR-6 Money.** UI shows rupees and the action accepts rupee strings. `src/lib/catalogue/rupees.ts` converts by string parsing to integer paise, and services and the database only ever see paise. Display reuses 02 `formatPaise`.
- **FR-7 Activation rules** (database, §4): new rows are inactive for app callers; a product needs an active variant to be activated; at most 8 active images per product; an image path must belong to its product. Nothing is ever deleted.
- **FR-8 Image pipeline** as in AC-15, AC-16 and §5.4. Uploads never pass through a Next.js request body, because Vercel functions cap request bodies at 4.5 MB, below the 5 MB image limit. Uploaded files are not resized or re-encoded in 03a (08 owns optimisation). The storefront keeps using `next/image` with the existing `remotePatterns`.
- **FR-9 IO read-only.** The page reads the caller's roles once (`getMyRoles`) and renders edit controls only for SA. That is presentation only: FR-3 and the database decide.
- **FR-10 Copy.** All admin copy is under `messages.adminCatalogue.*` and `messages.inventory.*` in `src/lib/i18n/messages/en.ts`. Raw database or Storage text is never shown.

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
| `23505` `categories_slug_key` / `products_slug_key` | CONFLICT | 409 | `slug` |
| `23505` `product_variants_sku_key` | CONFLICT | 409 | `sku` |
| `23505` `<table>_pkey` (idempotent create) | handled in the service (FR-4) | — | — |
| `23514` `product_variants_price_le_mrp` / `…_price_paise_check` | VALIDATION_FAILED | 400 | `mrp` / `price` |
| P0001 `NEW_ROW_INACTIVE` | VALIDATION_FAILED | 400 | — |
| P0001 `PRODUCT_NEEDS_ACTIVE_VARIANT` | PRODUCT_NEEDS_ACTIVE_VARIANT | 409 | — |
| P0001 `IMAGE_LIMIT` | IMAGE_LIMIT | 409 | `file` |
| P0001 `IMAGE_PATH_MISMATCH` | VALIDATION_FAILED | 400 | — |
| server image checks | IMAGE_INVALID | 400 | `file` |
| FR-5 | STALE_WRITE | 409 | — |
| P0001 `CATEGORY_DEPTH`, stock errors | as 02 | as 02 | `parentId` / receive fields |
Constraint-name matching extends the existing `CATALOGUE_CONSTRAINT` path. Unknown errors stay `INTERNAL` with a request id, and only the SQLSTATE is logged.

**Performance:** AC-32. Each admin page makes ≤ 3 database round-trips, with no N+1 (variants, images and levels are embedded in one PostgREST select for the product detail page).

**Accessibility:** WCAG 2.2 AA at 360 px (AC-33). The designer owns layout and states.

**Data and privacy:** no personal data is added. `stock_movements.reason` and the reference are staff text, with helper text warning against customer details (NFR-D2 from 02). `audit_log.details` holds catalogue values only. Fixtures use invented products, `.test` users and generated images.

## 4. Data model changes
Schema lock: 03a. One migration and one rollback. No new tables, columns, enum values or stock functions. After applying locally, run `npm run db:types` and commit `src/types/database.ts`. Pushing to dev is a manual step that needs Raja's OK. Until then, the nightly drift check reports it.

### Migration — `supabase/migrations/20261223000100_admin_catalogue.sql`
```sql
-- 03a-admin-catalogue · activation rules, image guard, catalogue audit triggers, admin product list.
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

-- ===== 5. admin product list (AC-5, AC-26, AC-32): definer, gated on catalogue staff, 0 rows otherwise =====
create function public.admin_products(p_q text default null, p_category_id uuid default null,
                                      p_active boolean default null, p_stock public.stock_status default null,
                                      p_limit integer default 50, p_offset integer default 0)
returns table (product_id uuid, product_slug text, product_name text, product_name_ta text,
               category_id uuid, category_name text, is_active boolean,
               variant_count integer, active_variant_count integer, min_price_paise bigint,
               stock_status public.stock_status, image_path text, updated_at timestamptz, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select case when nullif(btrim(coalesce(p_q, '')), '') is null then null
                else replace(replace(replace(left(btrim(p_q), 100), '\', '\\'), '%', '\%'), '_', '\_') end as q,
           least(greatest(coalesce(p_limit, 50), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), v as (
    select pv.product_id, pv.is_active, pv.price_paise,
           case when il.on_hand - il.reserved <= 0 then 2
                when il.on_hand - il.reserved <= pv.low_stock_threshold then 1 else 0 end as rnk
    from public.product_variants pv
    join public.inventory_levels il on il.variant_id = pv.id
  ), agg as (
    select v.product_id, count(*)::int as vc, (count(*) filter (where v.is_active))::int as avc,
           min(v.price_paise) filter (where v.is_active) as minp,
           coalesce(min(v.rnk) filter (where v.is_active), min(v.rnk)) as rnk
    from v group by v.product_id
  ), r as (
    select p.id, p.slug, p.name, p.name_ta, p.category_id, c.name as cname, p.is_active,
           coalesce(a.vc, 0) as vc, coalesce(a.avc, 0) as avc, a.minp,
           (case a.rnk when 0 then 'in_stock' when 1 then 'low_stock' when 2 then 'out_of_stock' end)::public.stock_status as st,
           (select i.storage_path::text from public.product_images i
             where i.product_id = p.id and i.is_active order by i.sort_order, i.id limit 1) as img,
           p.updated_at
    from public.products p
    join public.categories c on c.id = p.category_id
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
  select r.id, r.slug, r.name, r.name_ta, r.category_id, r.cname, r.is_active, r.vc, r.avc, r.minp,
         r.st, r.img, r.updated_at, count(*) over ()
  from r
  where p_stock is null or r.st = p_stock
  order by r.updated_at desc, r.id
  limit (select lim from params) offset (select off from params)
$$;

-- ===== privileges =====
revoke all on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer)
  to authenticated;
revoke all on function private.catalogue_insert_inactive(), private.products_activation_guard(),
  private.product_images_guard(), private.audit_catalogue_change()
  from public, anon, authenticated, service_role;
-- trigger functions: no grant (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires)
-- tables: no privilege change (02 + 20261222000100 matrix stands; 19_api_grants rows unchanged)
```

Notes for the builder:
- `audit_log.action` must match `^[a-z_]+\.[a-z_]+$`. All six actions do: `product_variant.created`, `product_variant.updated`, `product.activated`, `product.deactivated`, `category.activated`, `category.deactivated`.
- The seed (`supabase/seed.sql`, `on conflict (id) do nothing`) now writes one `product_variant.created` entry per fixture variant on a fresh stack. Re-runs write nothing, because skipped rows fire no AFTER INSERT trigger. The volume seed writes ~5 000 entries on throwaway stacks only (≈ +1 s, inside 02 AC-30's 60 s). Dev was seeded earlier, so its fixture variants have no `created` entry. That is expected.
- The 02 fixture product `fx-no-active-variant` and test rows like `tst-p13-novar` are inserted active by `postgres`. That stays legal: guard 2 fires only on an inactive → active UPDATE, and guard 1 skips non-app callers. [Likely] No existing test updates a product from inactive to active without an active variant (grep of `supabase/tests`, `tests/`, `e2e/` found none).
- `language sql` with `security definer` and a `where (select public.is_catalogue_staff())` gate gives non-staff 0 rows instead of an error, the same result RLS gives. `public.stock_status` already exists (02 migration 2).

### Rollback — `supabase/rollbacks/20261223000100_admin_catalogue.down.sql` (by hand only; dev only with Raja's OK)
```sql
begin;
drop function if exists public.admin_products(text, uuid, boolean, public.stock_status, integer, integer);
drop trigger if exists categories_audit_active on public.categories;
drop trigger if exists products_audit_active on public.products;
drop trigger if exists product_variants_audit_update on public.product_variants;
drop trigger if exists product_variants_audit_insert on public.product_variants;
drop trigger if exists product_images_guard on public.product_images;
drop trigger if exists products_activation_guard on public.products;
drop trigger if exists product_variants_insert_inactive on public.product_variants;
drop trigger if exists products_insert_inactive on public.products;
drop trigger if exists categories_insert_inactive on public.categories;
drop function if exists private.audit_catalogue_change(), private.product_images_guard(),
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
export type ActionError = { code: string; message: string; fieldErrors?: Record<string, string[]> };
export type ActionResult<T> = { ok: true; data: T; replayed?: boolean; message?: string } | { ok?: never; error: ActionError };

// src/lib/validation/admin-catalogue.ts (zod v4; reuses Slug, IdempotencyKey)
export const Rupees = z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/);          // → paise via rupeesToPaise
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
// every edit/toggle input also carries expectedUpdatedAt: z.iso.datetime({ offset: true })
```

### 5.3 Services (all `import 'server-only'`, take `Db` so unit tests pass a fake)
```ts
// src/server/services/admin-catalogue.ts
listCategoryTreeAdmin(db): Promise<AdminCategoryNode[]>
createCategory(db, userId, input, key) / updateCategory(db, id, input, expectedUpdatedAt) / setCategoryActive(db, id, active, expectedUpdatedAt)
listProductsAdmin(db, query): Promise<{ items: AdminProductRow[]; total: number }>   // rpc admin_products
getProductAdmin(db, id): Promise<AdminProductDetail | null>                          // one select embedding variants, inventory_levels, images
createProduct / updateProduct / setProductActive                                     // same pattern
createVariant / updateVariant / setVariantActive
variantHistory(db, variantId, limit = 10): Promise<PriceHistoryEntry[]>              // audit_log + profiles(email); SA only by RLS
// src/server/services/admin-images.ts
createImageUpload(db, userId, req): Promise<{ imageId; path; token }>   // count check, storage.createSignedUploadUrl(path) (upsert false)
attachImage(db, { productId, imageId, ext, altText }): Promise<AdminImage>   // download, sniff, measure, insert; on reject storage.remove([path])
updateImage(db, id, { altText?, isActive? }, expectedUpdatedAt) / moveImage(db, id, 'up' | 'down')   // swap sort_order with neighbour (2 updates)
// category image: same create/attach pair with kind 'category' → categories.image_path
// src/server/services/stock.ts
searchVariantsForStock(db, q, page): Promise<StockRow[]>      // product_variants + inventory_levels + products(name)
receiveStock(db, input): Promise<{ onHand; reserved; available; replayed }>   // rpc receive_stock(…, 'receipt:'+ref, 'admin-receive:'+key)
// src/server/http/idempotency.ts
idFromKey(userId: string, key: string): string   // RFC 9562 UUIDv5 (SHA-1, node:crypto), fixed namespace constant
// src/lib/catalogue/rupees.ts (pure)
rupeesToPaise(s: string): number; paiseToRupeesInput(p: number): string
// src/lib/auth/permissions.ts: add sections 'write.catalogue' → ['store_admin'], 'write.stock' → ['store_admin','inventory_operator'];
// src/server/auth/session.ts: requireActionRole(section) throws AppError 401/403 (same path as 'api.*' sections)
```
Image sniffing and measurement use the `image-size` package (2.4.0 per `npm view` on 2026-12-22, exact pin; reads jpeg/png/webp/avif headers from the buffer). Magic bytes are checked in `src/server/images/sniff.ts`: JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF….WEBP`, and AVIF `ftyp` with brand `avif`/`avis`.

### 5.4 Screens and routes (proposal; designer owns detail in Part B)
`/admin/catalogue` (product list) · `/admin/catalogue/categories` · `/admin/catalogue/products/new` · `/admin/catalogue/products/[id]` (details, variants, images; variant edit in a panel or at `/variants/[variantId]`) · `/admin/inventory` (variant search and stock levels) · `/admin/inventory/[variantId]/receive`. The h1 and `<title>` of `/admin/catalogue` and `/admin/inventory` stay `messages.admin.sections.*`, so the 01 shell, title and role-revoked tests keep passing.

## 6. Backward compatibility
- **Storefront and public API:** no change to routes, DTOs, read functions, grants or cache headers (AC-28). Admin edits reach the storefront through the same tables. HTML updates on the next request, and the API within 60 s (02 decision).
- **Frozen prices (principle 4):** 03a edits change only the current variant price. No order data exists yet, and 05 must copy price and MRP into its order lines at checkout. The audit trail records every change for support.
- **02 decisions kept:** deactivate, never delete. Catalogue writes are SA only and IO only touches stock. Raw tables are staff-only. Stock changes only through locked functions.
- **Partly reversed:** "no Storage in CI" (02 §8 item 6), and only if Raja picks D4(a). Fixtures stay committed SVGs either way.
- **Tests:** every 01, 02 and hotfix test stays unchanged except the two approved updates: D5 (`admin-shell.spec.ts` "Coming soon" list) and AC-30 (one new row in `19_api_grants`, a contract the file itself requires). `13_catalogue_rls_matrix` and `16_catalogue_storage` are unchanged.

## 7. Environments, CI and Storage
- **No new env vars, no service-role key** in app code.
- **Local:** Storage is already enabled in `supabase/config.toml`.
- **CI under D4(a):** the e2e jobs in `.github/workflows/ci.yml` (l.236) and `regression.yml` (l.122, throwaway stack) drop `storage-api` from `supabase start -x …`, and `imgproxy` stays excluded. The db (pgTAP) job is unchanged. Upload e2e tests are `@writes`, use generated images committed under `tests/fixtures/images/` (made by a script, owned, ≤ 200 KB), and run only on throwaway stacks.
- **Hosted nightly (dev):** adds read-only visits to `/admin/catalogue` and `/admin/inventory` as the fixture SA and IO. No writes. The growth guard is unchanged.
- **Dev rollout (Raja's OK each):** (1) `supabase db push` of `20261223000100`; (2) first real uploads on hosted Storage happen only through Raja's manual checklist (intent metric 5). Claude never uploads to dev.

## 8. Proposed architecture changes (for Raja's approval; architecture.md is edited only after approval)
1. **Admin writes use server actions** that call the shared domain services with the user's JWT. Admin-only flows get no `/api/v1` routes until a non-web client needs them. Idempotency keys travel as hidden form fields, and edits use optimistic concurrency (`expectedUpdatedAt`).
2. **Image uploads go from the browser straight to Storage, through signed upload URLs** created under SA's JWT. The server then verifies type (magic bytes), size and dimensions before it records the image. Uploads never go through a Next.js request body (Vercel's 4.5 MB limit).
3. **Catalogue audit:** `private` SECURITY DEFINER triggers write `audit_log` for variant price, MRP and active changes, variant creation, and product and category activation. Price history = `audit_log` (D1).
4. **Activation rules in Postgres:** app inserts start inactive, a product needs an active variant to be activated, at most 8 active images per product, and an image path must match its product.
5. **Storage on throwaway e2e stacks (D4 a).** Reverses part of the 2026-12-21 decision "test fixtures are committed SVGs; no Storage in CI". Trade-offs: (a) tests the riskiest new path for real (signed upload, bucket MIME and size limits that 02 could only check on hosted, Storage RLS through the API, CSP). It costs about 30–60 s more e2e startup and one more container that can fail to start. (b) is faster and simpler, but upload would first run for real on dev in Raja's checklist, and the bucket limits would stay untested before dev. Option (b) would still unit-test the validation branches with a fake Storage client; under (a) those unit tests exist as well.
6. **`admin_products` definer read function**, gated on `is_catalogue_staff()`, so the admin list gets one consistent stock-status rule and one round-trip.
7. **New dependency** `image-size` 2.4.0 (server only).

## 9. Risks & areas of concern
| Risk | Impact | Mitigation |
|---|---|---|
| Orphan Storage objects (upload done, attach never called or rejected) | Unused files in the bucket | Path keyed by image id; `attachImage` removes rejected objects; [Likely] a later cleanup job lists `products/*` objects with no row (08) |
| Deactivated image still at its public URL | An old image stays reachable by direct link | D2 states it; hard delete and cleanup later |
| `createSignedUploadUrl` and Storage RLS | [Likely] storage-api checks the insert policy when it creates the URL; if not, the upload itself is still checked against bucket limits, and the token is tied to SA's path | e2e under D4(a) proves IO is refused; with (b) this is unproven until dev |
| Slug or SKU edits after launch | Shared links 404; SKU search changes | Warning on the edit form; redirects and SKU freeze considered in 05/08 |
| Audit trigger volume on seeds | Larger `audit_log` on throwaway stacks | Throwaway only; dev unaffected; append-only by design |
| Image-cap lock (`for no key update` on products) | Brief wait if an admin edits a product while an image attaches | Short transactions; same lock class as an ordinary update |
| `image-size` misreading an exotic AVIF | Valid image refused | Error message suggests JPEG/WebP; unit fixtures for each type |
| Lost update between two admins | One edit silently overwrites another | FR-5 `STALE_WRITE` |
| Deactivating the last variant hides a product | Product disappears from the shop unexpectedly | Confirm step warns (AC-13); admin list shows "0 active variants" |
| D5 not approved | `admin-shell.spec.ts` blocks 03a | Pages could keep a "Coming soon" badge, which would be misleading; needs Raja's answer before build |
| 02 carry-over: AC-35 missing from 02 traceability | Audit gap | 03a Part C must trace AC-28 (incl. 02 AC-35) to `13_catalogue_rls_matrix.test.sql` |

## 10. Out of scope
**03b:** stock adjust up/down with reason (`adjust` type, `adjust_stock`), per-variant movement history, low-stock list, bulk price update.
**Other:** `/api/v1/admin/catalogue/*` routes; CSV import/export; suppliers and purchase orders; multi-location stock; image crop, resize or re-encode (08); hard delete of any catalogue row, image row or Storage object; Storage cleanup job; slug redirects; `featured` flag and admin price-filter presets; Tamil admin UI; scheduled prices or sales; kits (04); cart and checkout (05); real uploads to hosted Storage by Claude or by tests; any hosted Supabase, Vercel or GitHub change without Raja's OK.

---

# Part B — UX flows & screens (designer)
_Placeholder: to be written by the designer._

---

# Part C — Test strategy (tester)
_Placeholder: to be written by the tester (include traceability for AC-1…AC-33 and 02 AC-35 under AC-28)._
