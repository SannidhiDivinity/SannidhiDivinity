# Spec: Catalogue and inventory
Intent: ./intent.md · Status: approved (Raja, 2026-12-21: all recommendations R1–R5 and conflict fixes C1–C14 accepted) · Date: 2026-12-21
Merged by the orchestrator from three role drafts: Part A technical (architect), Part B UX (designer), Part C test strategy (tester).
Holds: architecture lock and schema lock (roadmap 2026-12-21).

## Role conflicts (proposed resolutions; approving the spec approves this column unless Raja says otherwise)
| # | Topic | Positions | Proposed resolution |
|---|---|---|---|
| C1 | Product page route | `/p/<slug>` (intent, architect) vs `/products/<slug>` (designer) | `/products/<slug>`: readable in shared links and search results |
| C2 | Search route | `/search` vs `/shop?q=` | `/shop?q=`: one listing page where search, filters and sort combine |
| C3 | In-stock URL param | `in_stock` vs `stock` | `in_stock=1` |
| C4 | Category filter | one vs several | One category at a time (the URL path); multi-select later if needed |
| C5 | Page past the last | clamp vs empty state | Empty state with a link to page 1 (no silent redirect) |
| C6 | Search length limit | 80 vs 100 | 100 characters |
| C7 | Card price / default variant | differing rules | Card shows the lowest active variant price, "From ₹…" when variants differ. Default variant on the product page = first in-stock by sort order, else the first |
| C8 | Home products section | "Featured" vs "New arrivals" | "New arrivals" (newest active products; no extra admin flag in 02) |
| C9 | Breadcrumb label | "Shop" vs "Shop Products" | Breadcrumb "Shop"; the nav item keeps "Shop Products" as in the mockup |
| C10 | Filter drawer breakpoint | 640 vs 1024 px | Drawer below 1024 px, side panel from 1024 px |
| C11 | Kuthu Vilakku fixture images | 3 vs 4 | 3 |
| C12 | Speed gate location | builder script vs tester file | Tester-owned `tests/perf/`; `npm run test` excludes `tests/db/**` and `tests/perf/**` |
| C13 | Fixture catalogue gaps | — | Add an empty category, a product with no images, and variants at the low-stock boundary |
| C14 | "Server time" for HTML pages | undefined | Time to first byte measured against `next start` |

## Decisions needed from Raja
- R1 Are prices tax-inclusive? Recommendation: yes. Retail prices in India normally include GST, so the product page says "Inclusive of all taxes".
- R2 Price filter presets (Under ₹100 … Over ₹2,000): fixed defaults in 02, made admin-configurable in 03. OK?
- R3 In 03, may inventory operators edit products and prices, or only stock? Recommendation: stock only; products and prices stay with store admins.
- R4 Default low-stock threshold 5 per variant (admin can change per variant in 03). OK?
- R5 Approve the 10 architecture changes in Part A §8 (summary: internal `private` schema; public reads only through safe read functions that never expose stock counts; stock changes only through locked functions with a ledger; deactivate instead of delete; catalogue edits store-admin only in 02; product images in a public Storage bucket, fixtures as committed SVGs; speed measured on a throwaway database; 60 s CDN caching of public catalogue GETs; Postgres-only search; `pg` test dependency).

---

# Part A — Technical (architect)

Principals: **anon**, **customer** (signed in, no role), **SA** store_admin, **IO** inventory_operator, **FO** fulfilment_operator, **PC** priest_coordinator, **PR** prohithar, **service_role** (scripts, CI harness, later 05 checkout server).

---

# Part A — Technical (architect)

## 1. User stories & acceptance criteria

### US-1 Shop by category and new arrivals (home `/`)
- **AC-1 Category rail.** Given the fixture catalogue, when anon opens `/`, then the rail shows every *visible* top-level category (active, ordered by `sort_order`, then `name`), each with image and name, each linking to `/shop/<slug>`. Inactive categories, and sub-categories of an inactive parent, never appear.
- **AC-2 Featured products.** Given the fixture catalogue, when anon opens `/`, then up to 8 visible products show as "New arrivals" (C8): newest first, out-of-stock last. Each card shows name, the "from" price (lowest active variant price), the MRP struck through and "% off" only when MRP > price, and a stock badge.

### US-2 Listing `/shop` and `/shop/<category>`
- **AC-3 Scope and count.** Given `/shop`, then all visible products are listed, 24 per page, with the title showing the total match count. Given `/shop/<slug>` for a top-level category, then products of that category **and its sub-categories** are listed, with breadcrumb Home › Shop › <Category> (› <Sub-category>).
- **AC-4 Filters.** Given a listing, when the user sets any mix of category, price range (min/max in rupees, applied to the "from" price) and "In stock only", then only products matching all of them show; the category facet shows counts per category that respect the other filters but not the category choice; "In stock only" hides `out_of_stock` products. All filter state is in the URL (`q, min, max, stock=1, sort, page`), so reload, share and Back restore the same result.
- **AC-5 Sort.** Sorts are `popular` (admin `sort_order`, then name, the default), `price_asc`, `price_desc` (on the "from" price), `newest` (`created_at` desc) and, when searching, `relevance` (the default with `q`). For every sort, `out_of_stock` products come after all `in_stock`/`low_stock` products, and ties break on `id`, so walking pages 1..n returns every match exactly once.
- **AC-6 Pagination and bad params.** Given a page number beyond the last page, then the page renders 200 with the empty state and a link to page 1. Pages ignore invalid or unknown URL params (treated as absent); the API rejects them (AC-15).
- **AC-7 404.** Given `/shop/<slug>` where the slug is unknown, inactive, or a sub-category of an inactive parent, then the 404 page renders with HTTP 404.

### US-3 Search
- **AC-8 Matching.** Given `q` (2–100 chars after trim, C6), then a product matches when its English or Tamil name contains `q` (case-insensitive), or any active variant SKU starts with `q` (case-insensitive), or `q` is word-similar to the name (pg_trgm `word_similarity` ≥ 0.4). Fixture checks: `kumkum` finds "Kumkum (100 g)"; `camphr` finds "Camphor (Pachai Karpooram)"; `kutu vilakku` finds "Brass Kuthu Vilakku"; `SAM-TUR` finds the turmeric variant's product; the Tamil fixture name substring finds its product.
- **AC-9 Safe input.** `%`, `_` and `\` in `q` match literally (a query `%` returns 0 products, not all). `q` of 1 char or > 100 chars (C6): the page shows a "type at least 2 characters" hint, the API returns 400. Zero results show the no-results state with category links.

### US-4 Product page `/p/<slug>`
- **AC-10 Content.** Given a visible product, then the page shows breadcrumb, gallery (active images in `sort_order`), name, variant selector (active variants in `sort_order`), price, MRP struck through and "% off" (`floor((mrp − price) × 100 / mrp)`, hidden when 0), description, specifications in stored order, and the stock status label. The default variant is the first in-stock (else low-stock, else first) variant; `?variant=<SKU>` preselects that variant when it is active.
- **AC-11 Variant switch.** When the user picks another variant, then price, MRP, % off and stock status update without a full reload, and the URL `variant` param updates (replace, not push).
- **AC-12 404.** Given a slug that is unknown, inactive, has no active variant, or whose category (or its parent) is inactive, then HTTP 404.
- **AC-13 Stock status rule.** For each variant, `available = on_hand − reserved`: `out_of_stock` when `available ≤ 0`, `low_stock` when `available ≤ low_stock_threshold`, else `in_stock`. A product's status is the best of its active variants. No storefront HTML or API JSON ever contains `on_hand`, `reserved`, `available` or `low_stock_threshold` values, and no API role except catalogue staff (SA, IO) and service_role can read `low_stock_threshold` (or `updated_by`) from the raw tables (AC-35).

### US-5 Public read API `/api/v1/catalogue/*`
- **AC-14** `GET /api/v1/catalogue/categories`, `GET /api/v1/catalogue/products`, `GET /api/v1/catalogue/products/{slug}` return the shapes in §5 with `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, for anon and signed-in callers alike (same data: the service uses an anon client).
- **AC-15** Invalid query (unknown param, bad slug, `q` length, `minPricePaise > maxPricePaise`, `page × pageSize > 10 000`, `sort=relevance` without `q`) → 400 `VALIDATION_FAILED` with `details.fieldErrors`. Unknown or invisible product or category slug → 404 `NOT_FOUND`. Non-GET methods → 405.

### US-6 Data integrity
- **AC-16 Constraints.** Inserts/updates violating any of these fail with 23514/23505: `price_paise > 0`, `mrp_paise ≥ price_paise`, `reserved ≥ 0 AND reserved ≤ on_hand`, SKU format and uniqueness, slug format and uniqueness, `alt_text` 3–200 chars, image path format, specifications shape (array of ≤ 20 `{label, value}` strings). A category cannot be its own parent or deeper than 2 levels (`CATEGORY_DEPTH`).
- **AC-17 Inventory row.** Inserting a variant creates exactly one `inventory_levels` row with `on_hand = 0, reserved = 0`.
- **AC-18 Stock changes only via functions.** Direct `insert/update/delete` on `inventory_levels` is refused for anon, authenticated (every role) and service_role (no grant); a direct `update` even as `postgres` raises `STOCK_WRITE_VIA_FUNCTION`.
- **AC-19 Ledger append-only.** `update`, `delete` and `truncate` on `stock_movements` raise `STOCK_LEDGER_APPEND_ONLY` for every principal including `postgres`; no API role can insert directly.
- **AC-20 Ledger reconciles.** After any sequence of receive/reserve/release, for every variant `Σ on_hand_delta = on_hand` and `Σ reserved_delta = reserved`; `stock_ledger_drift()` returns 0 rows.

### US-7 Stock functions
- **AC-21 receive_stock.** SA, IO and service_role can call it: `on_hand += quantity`, one `receive` movement with `actor_id = auth.uid()` (null for service_role) and the trimmed reason. Customer, FO, PC, PR → `42501`; anon → permission denied. Quantity outside 1–100 000 → `INVALID_QUANTITY`; reason not 3–200 chars → `INVALID_REASON`.
- **AC-22 reserve_stock is all-or-nothing.** A multi-line call where any line is short raises `INSUFFICIENT_STOCK` (detail lists the short variant ids) and changes nothing; an inactive/unknown variant or inactive product raises `VARIANT_UNAVAILABLE`. On success each line gets `reserved += quantity` and one `reserve` movement.
- **AC-23 Concurrency (@writes, ephemeral only).** 20 parallel sessions each reserving 1 unit of a variant with `on_hand = 7, reserved = 0` → exactly 7 succeed, 13 raise `INSUFFICIENT_STOCK`, final `reserved = 7`, exactly 7 `reserve` movements. Two sessions running 50 two-line reserves each with lines in opposite order finish with no deadlock (`40P01`).
- **AC-24 release_stock.** `reserved −= quantity` with one `release` movement; releasing more than reserved raises `RELEASE_EXCEEDS_RESERVED` and changes nothing; works on inactive variants.
- **AC-25 Idempotency.** Repeating reserve/release/receive with the same `idempotency_key` and the same lines returns the current levels with `replayed = true` and writes nothing; the same key with different lines raises `IDEMPOTENCY_CONFLICT`.
- **AC-26 Grants.** `reserve_stock`, `release_stock` and `stock_ledger_drift` are executable only by service_role (anon and authenticated incl. SA get permission denied). Functions in schema `private` are executable by no API role.

### US-8 Row Level Security
- **AC-27** Every pair in the matrix in §2.1 behaves as stated (100% of role × table × operation pairs, success metric 2), including that SECURITY DEFINER read functions return only visible rows.
- **AC-35 Raw catalogue tables are staff-only** (review fix, approved by Raja 2026-12-21). anon holds no privilege on `categories`, `products`, `product_variants`, `product_images` (`has_table_privilege('anon', t, p)` is false for SELECT, INSERT, UPDATE, DELETE on all four; reading any of them as anon raises 42501, so `GET /rest/v1/<table>` with the anon key is refused). Signed-in customer, FO, PC and PR read **0 rows** from each of the four tables, including active, visible rows. SA, IO and service_role read all rows (active and inactive). No select policy on the four tables targets anon. Public and customer catalogue reads keep working only through the four read functions (FR-1), whose results are unchanged for every principal.

### US-9 Product image storage
- **AC-28** Bucket `product-images` exists and is public-read. SA can upload, replace and delete objects in it; IO, FO, PC, PR, customer and anon cannot (insert/update/delete refused, list returns nothing). Objects over 5 MB or with a MIME type outside jpeg/png/webp/avif are refused [Likely, see §7].

### US-10 Seeds
- **AC-29 Fixture catalogue.** `supabase db reset` (local) and the CI e2e stack load the fixture catalogue meeting the contract in §6.1, with `stock_ledger_drift()` = 0 rows. Running the seed file a second time inserts 0 rows and writes 0 movements.
- **AC-30 Volume seed.** `npm run seed:volume` loads ≥ 5 000 active variants (≥ 2 500 products) into a local/ephemeral DB in < 60 s and refuses (exit 1, nothing written) when the DB host is not `127.0.0.1`/`localhost`.

### US-11 Performance, zero growth, regression
- **AC-31 Speed.** On the volume seed (ephemeral stack, `next start`), p95 over 50 requests after 5 warm-ups is ≤ 300 ms for each of: `/shop` listing, `/shop/<cat>?min&max&stock=1&sort=price_asc&page=2`, `/shop?q=<typo>`, `/p/<slug>` (HTML) and the three API endpoints. Results go into evidence (`test-results/perf/perf.json`).
- **AC-32 Zero growth.** The hosted nightly run leaves row counts of `categories, products, product_variants, product_images, inventory_levels, stock_movements` unchanged (growth guard extended).
- **AC-33 Hosted checks.** Nightly on dev records `/api/v1/catalogue/products` p95 over 20 calls on the fixture catalogue (fails > 800 ms, same rule as health), confirms bucket `product-images` exists, and runs `stock_ledger_drift()` (read-only, must be 0 rows).
- **AC-34 Storefront e2e (360 px).** Home → category → filter (price + in stock) → sort → page 2 → product → switch variant shows the right price and stock; no horizontal scroll; no axe serious/critical violations on `/`, `/shop`, `/shop/<cat>`, search results, no-results and `/p/<slug>` at 360 and 1280 px. (Designer owns the screen detail.)

---

## 2. Functional requirements
- **FR-1** Catalogue reads for storefront and API go only through `src/server/services/catalogue.ts`, which calls the SECURITY DEFINER read functions (`catalogue_products`, `catalogue_category_counts`, `catalogue_price_range`, `catalogue_product`) with an **anon, cookie-less** Supabase client. Staff browsing the shop see exactly what the public sees.
- **FR-2** Visibility: a category is visible when it and its parent (if any) are active. A product is visible when it is active, its category is visible, and it has ≥ 1 active variant. A variant or image is visible when it is active and its product is visible.
- **FR-3** Listing price = lowest active variant price; MRP shown = that variant's MRP. Price filter applies to the listing price.
- **FR-4** Search per AC-8, inside Postgres (pg_trgm GIN + ILIKE substring + SKU prefix). Default sort with `q` is `relevance` (prefix match on name scores 1, else best `word_similarity`).
- **FR-5** Out-of-stock always sorts last (decision 3); "In stock only" includes `low_stock`.
- **FR-6** Stock is changed only by `receive_stock`, `reserve_stock`, `release_stock` (and the private seed core). Each writes one `stock_movements` row per line in the same transaction. No app code in 02 calls reserve/release; 05 is the first caller (via a server-only service_role path designed there).
- **FR-7** Catalogue rows (categories, products, variants) are never deleted, only deactivated (principle 4: later orders reference them). Images may be deleted.
- **FR-8** Catalogue writes in 02 are store_admin only (RLS ready for 03's screens). No admin UI ships in 02.
- **FR-9** Image URLs are built by one helper: a `fixtures/<name>.svg` path → `/catalogue-placeholders/<name>.svg` (committed static file); any other path → `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/product-images/<path>`.
- **FR-10** Customer-visible copy (stock labels, empty states, sort names) lives in `src/lib/i18n/messages/en.ts`. Money is formatted from paise in one helper (`en-IN`, `₹1,799`, no decimals when whole rupees).

### 2.1 RLS and privilege matrix (role × table × operation)
"vis" = visible rows only (FR-2). "all" = including inactive. "—" = refused (no grant, permission denied, or 0 rows). Stock functions are the only write path to inventory.

| Table / object | Op | anon | customer | SA | IO | FO | PC | PR | service_role |
|---|---|---|---|---|---|---|---|---|---|
| categories, products, product_variants, product_images | select | — (no grant, 42501) | — (0 rows) | all | all | — (0 rows) | — (0 rows) | — (0 rows) | all |
| same | insert, update | — | — | ✓ | — | — | — | — | ✓ (bypasses RLS) |
| categories, products, product_variants | delete | — | — | — | — | — | — | — | — (no grant) |
| product_images | delete | — | — | ✓ | — | — | — | — | ✓ |
| inventory_levels | select | — | — | ✓ | ✓ | ✓ | — | — | ✓ |
| inventory_levels | insert, update, delete | — | — | — | — | — | — | — | — (no grant; trigger guard) |
| stock_movements | select | — | — | ✓ | ✓ | ✓ | — | — | ✓ |
| stock_movements | insert, update, delete, truncate | — | — | — | — | — | — | — | — |
| `catalogue_products`, `catalogue_category_counts`, `catalogue_price_range`, `catalogue_product` | execute | ✓ (vis) | ✓ (vis) | ✓ (vis) | ✓ (vis) | ✓ (vis) | ✓ (vis) | ✓ (vis) | ✓ (vis) |
| `receive_stock` | execute | — | 42501 | ✓ | ✓ | 42501 | 42501 | 42501 | ✓ |
| `reserve_stock`, `release_stock`, `stock_ledger_drift` | execute | — | — | — | — | — | — | — | ✓ |
| `private.*` | execute | — | — | — | — | — | — | — | — |
| storage.objects in `product-images` | public GET by URL | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| same | list (select) | — | — | ✓ | — | — | — | — | ✓ |
| same | insert, update, delete | — | — | ✓ | — | — | — | — | ✓ |

Raw catalogue tables are read only by catalogue staff (SA, IO via `is_catalogue_staff()`) and service_role (AC-35, migration 6). Everyone else, including the storefront's own anon client, reads the catalogue only through the four definer read functions, which return visible rows and no stock numbers.

[Likely] IO is read-only on catalogue rows in 02; whether IO may edit products/prices in 03 is a question for Raja (§9). FO reads stock because fulfilment needs it in 07.

## 3. Non-functional requirements
**Performance**
- NFR-P1: AC-31 (≤ 300 ms p95 server time on ~5 000 variants). Target inside Postgres: each read function ≤ 50 ms p95 at that volume (`explain analyze` in the perf job output, informational).
- NFR-P2: listing = 2 parallel DB calls (`catalogue_products` + `catalogue_category_counts`, plus `catalogue_price_range` in the same `Promise.all`); product page = 1 call; home = 2 calls. No N+1.
- NFR-P3: indexes in §4 migration 3: trigram GIN on `products.name`, `products.name_ta`; `sku text_pattern_ops`; partial listing indexes on active rows.
- NFR-P4: every image row carries `width`/`height` so `next/image` reserves space (CLS < 0.1). API GETs carry `s-maxage=60`; HTML stays dynamic (01's nonce CSP), which the 300 ms budget accepts.

**Security**
- NFR-S1: RLS on all six tables; grants explicit (`revoke all` from anon, authenticated, then grant only what policies need). anon holds **no** privilege on any of the six tables; `authenticated` keeps SELECT on the four catalogue tables only because staff need it, and RLS gives non-staff 0 rows (select policies are staff-only: `(select public.is_catalogue_staff())`). Public reads exist only as the definer read functions (AC-35). Supabase default privileges also grant to service_role, so inventory/ledger revoke writes from service_role too.
- NFR-S2: every SECURITY DEFINER function: `set search_path = ''`, schema-qualified names, `execute` revoked from `public, anon, authenticated` before the explicit grants. Definer read functions filter `is_active` themselves, because they bypass RLS; the RLS test suite calls them as anon and asserts no inactive row leaks.
- NFR-S3: search input is never concatenated into SQL; LIKE wildcards are escaped; lengths capped (Zod and SQL).
- NFR-S4: raw stock numbers never leave the server for public callers (AC-13). `receive_stock` checks roles inside; `reserve/release` rely on grants (service_role only).
- NFR-S5: internal helpers live in schema `private`, which PostgREST does not expose and on which no API role has usage.
- NFR-S6: Storage writes SA only; MIME/size limits on the bucket; upload validation in 03 as well.

**Accessibility:** WCAG 2.2 AA at 360 px (designer fragment owns detail): gallery operable by keyboard and swipe, filter drawer is a modal dialog with focus trap below 640 px, stock status is text (not colour only), price strike-through has an accessible "MRP" label.

**Data and privacy**
- NFR-D1: money is `bigint` paise everywhere; JSON carries integers (`pricePaise`), formatting only in UI.
- NFR-D2: no personal data in any 02 table. `stock_movements.reason` is free text typed by staff and must not hold customer details (helper text in 03).
- NFR-D3: Tamil columns (`name_ta`, `label_ta`) are optional data; UI stays English. [Uncertain] pg_trgm word splitting of Tamil combining marks depends on the DB locale; substring (ILIKE) matching of Tamil names is the guaranteed path, similarity on Tamil is best-effort.

## 4. Data model changes
This feature holds the **schema lock**. Four migrations, plus review-fix migrations 5 (`20261221000500_category_depth_lock.sql`, see plan.md review fixes) and 6 (below); rollbacks in `supabase/rollbacks/` (run by hand only; on dev only with Raja's OK). After applying locally run `npm run db:types` and commit `src/types/database.ts`.

### Migration 1 — `supabase/migrations/20261221000100_catalogue.sql`
```sql
-- 02-catalogue-inventory · catalogue: categories, products, product_variants, product_images
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- image path: committed placeholder SVG, or an object in Storage bucket product-images
create domain public.catalogue_image_path as text
  check (value ~ '^(fixtures/[a-z0-9-]{1,60}\.svg|(products|categories)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$');

-- row metadata for admin-editable tables: updated_at/updated_by always server-set;
-- created_at forced for API callers (seeds as postgres may set it, for deterministic "newest")
create function public.set_row_meta() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then new.created_at := now(); end if;
  else
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

-- specifications: ordered list of {label, value} strings
create function public.is_spec_list(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 20 then false
    else not exists (
      select 1 from jsonb_array_elements(p) e
      where case when jsonb_typeof(e) <> 'object' then true
                 else not (e ?& array['label','value'])
                   or (select count(*) from jsonb_object_keys(e)) <> 2
                   or jsonb_typeof(e -> 'label') <> 'string'
                   or jsonb_typeof(e -> 'value') <> 'string'
                   or char_length(btrim(e ->> 'label')) not between 1 and 40
                   or char_length(btrim(e ->> 'value')) not between 1 and 120 end)
  end
$$;

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.categories(id) on delete restrict,
  slug        text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  name_ta     text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 80),
  image_path  public.catalogue_image_path,
  sort_order  integer not null default 0,
  is_active   boolean not null default false,
  updated_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_not_own_parent check (parent_id is null or parent_id <> id)
);
create index categories_parent_idx on public.categories (parent_id);
create trigger categories_row_meta before insert or update on public.categories
  for each row execute function public.set_row_meta();

-- at most 2 levels: a child's parent must be top-level, and a category with children cannot get a parent
create function private.categories_check_depth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and (
       exists (select 1 from public.categories c where c.id = new.parent_id and c.parent_id is not null)
       or exists (select 1 from public.categories c where c.parent_id = new.id)) then
    raise exception 'CATEGORY_DEPTH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_depth before insert or update of parent_id on public.categories
  for each row execute function private.categories_check_depth();

create table public.products (
  id             uuid primary key default gen_random_uuid(),
  category_id    uuid not null references public.categories(id) on delete restrict,
  slug           text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta        text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description    text check (description is null or char_length(description) <= 5000),
  specifications jsonb not null default '[]'::jsonb check (public.is_spec_list(specifications)),
  sort_order     integer not null default 0,
  is_active      boolean not null default false,
  updated_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger products_row_meta before insert or update on public.products
  for each row execute function public.set_row_meta();

create table public.product_variants (
  id                  uuid primary key default gen_random_uuid(),
  product_id          uuid not null references public.products(id) on delete restrict,
  sku                 text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,39}$'),
  label               text not null check (char_length(btrim(label)) between 1 and 60),
  label_ta            text check (label_ta is null or char_length(btrim(label_ta)) between 1 and 60),
  price_paise         bigint not null check (price_paise > 0 and price_paise <= 100000000),
  mrp_paise           bigint not null,
  weight_grams        integer check (weight_grams is null or weight_grams between 1 and 1000000),
  low_stock_threshold integer not null default 5 check (low_stock_threshold between 0 and 100000),
  sort_order          integer not null default 0,
  is_active           boolean not null default false,
  updated_by          uuid references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint product_variants_price_le_mrp check (mrp_paise >= price_paise)
);
create index product_variants_product_idx on public.product_variants (product_id, sort_order);
create index product_variants_sku_prefix_idx on public.product_variants (sku text_pattern_ops);
create trigger product_variants_row_meta before insert or update on public.product_variants
  for each row execute function public.set_row_meta();

create table public.product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products(id) on delete cascade,
  storage_path public.catalogue_image_path not null,
  alt_text     text not null check (char_length(btrim(alt_text)) between 3 and 200),
  width        integer not null check (width between 1 and 10000),
  height       integer not null check (height between 1 and 10000),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  updated_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index product_images_product_idx on public.product_images (product_id, sort_order);
create trigger product_images_row_meta before insert or update on public.product_images
  for each row execute function public.set_row_meta();

-- visibility helpers (used by RLS and read functions)
create function public.category_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.categories c
                 left join public.categories pc on pc.id = c.parent_id
                 where c.id = p_id and c.is_active and (c.parent_id is null or pc.is_active))
$$;
create function public.product_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.products p
                 where p.id = p_id and p.is_active and public.category_visible(p.category_id)
                   and exists (select 1 from public.product_variants v
                               where v.product_id = p.id and v.is_active))
$$;
create function public.is_catalogue_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role('store_admin') or public.has_role('inventory_operator')
$$;

-- ===== privileges =====
revoke all on public.categories, public.products, public.product_variants, public.product_images
  from anon, authenticated;
grant select on public.categories, public.products, public.product_variants, public.product_images
  to anon, authenticated;
grant insert, update on public.categories, public.products, public.product_variants, public.product_images
  to authenticated;
grant delete on public.product_images to authenticated;
revoke delete, truncate on public.categories, public.products, public.product_variants from service_role;

revoke execute on function public.category_visible(uuid), public.product_visible(uuid),
  public.is_catalogue_staff(), public.set_row_meta() from public, anon, authenticated;
grant execute on function public.category_visible(uuid), public.product_visible(uuid) to anon, authenticated;
grant execute on function public.is_catalogue_staff() to authenticated;
revoke execute on function private.categories_check_depth() from public, anon, authenticated, service_role;

-- ===== RLS (has_role is not executable by anon, so anon policies never call it) =====
alter table public.categories       enable row level security;
alter table public.products         enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images   enable row level security;

create policy categories_select_anon on public.categories for select to anon
  using (public.category_visible(id));
create policy categories_select_auth on public.categories for select to authenticated
  using (public.category_visible(id) or (select public.is_catalogue_staff()));
create policy categories_insert_admin on public.categories for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy categories_update_admin on public.categories for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy products_select_anon on public.products for select to anon
  using (public.product_visible(id));
create policy products_select_auth on public.products for select to authenticated
  using (public.product_visible(id) or (select public.is_catalogue_staff()));
create policy products_insert_admin on public.products for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy products_update_admin on public.products for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy product_variants_select_anon on public.product_variants for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_variants_select_auth on public.product_variants for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_variants_insert_admin on public.product_variants for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy product_variants_update_admin on public.product_variants for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy product_images_select_anon on public.product_images for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_images_select_auth on public.product_images for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_images_insert_admin on public.product_images for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy product_images_update_admin on public.product_images for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy product_images_delete_admin on public.product_images for delete to authenticated
  using ((select public.has_role('store_admin')));
```
Superseded in part by migration 6 (2026-12-21 review fix): the anon SELECT grant and the four `*_select_anon` policies are removed and the four `*_select_auth` policies are replaced by staff-only `*_select_staff`. Migration 1 itself is not edited (already applied in CI history; migrations are append-only).

### Migration 2 — `supabase/migrations/20261221000200_inventory.sql`
```sql
-- 02-catalogue-inventory · inventory_levels, stock_movements ledger, stock functions
create type public.stock_status as enum ('in_stock','low_stock','out_of_stock');
create type public.stock_movement_type as enum ('receive','reserve','release');  -- 03 adds 'adjust', 07 'commit'

create table public.inventory_levels (
  id         uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants(id) on delete restrict,
  on_hand    integer not null default 0 check (on_hand >= 0),
  reserved   integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_levels_reserved_bounds check (reserved >= 0 and reserved <= on_hand)
);
create trigger inventory_levels_set_updated_at before update on public.inventory_levels
  for each row execute function public.set_updated_at();

-- every change must come from a stock function (they set sannidhi.stock_write = on for their own statements)
create function private.inventory_levels_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'STOCK_WRITE_VIA_FUNCTION' using errcode = 'P0001';
  end if;
  if coalesce(current_setting('sannidhi.stock_write', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' and new.on_hand = 0 and new.reserved = 0 then return new; end if;
  raise exception 'STOCK_WRITE_VIA_FUNCTION' using errcode = 'P0001';
end $$;
create trigger inventory_levels_guard before insert or update or delete on public.inventory_levels
  for each row execute function private.inventory_levels_guard();

-- one inventory row per variant, created with the variant
create function private.create_inventory_level() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inventory_levels (variant_id) values (new.id);
  return new;
end $$;
create trigger product_variants_create_inventory after insert on public.product_variants
  for each row execute function private.create_inventory_level();

create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  variant_id      uuid not null references public.product_variants(id) on delete restrict,
  movement_type   public.stock_movement_type not null,
  quantity        integer not null check (quantity > 0),
  on_hand_delta   integer not null,
  reserved_delta  integer not null,
  on_hand_after   integer not null check (on_hand_after >= 0),
  reserved_after  integer not null check (reserved_after >= 0 and reserved_after <= on_hand_after),
  reason          text check (reason is null or char_length(reason) between 3 and 200),
  reference       text check (reference is null or reference ~ '^[a-z_]{1,30}:[A-Za-z0-9._:-]{1,100}$'),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 1 and 255),
  actor_id        uuid,  -- auth.uid(); null = service_role / database. No FK (audit pattern from 01)
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),  -- never changes (append-only)
  constraint stock_movements_delta_shape check (
       (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
    or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
    or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity))
);
create index stock_movements_variant_idx on public.stock_movements (variant_id, created_at desc);
create index stock_movements_reference_idx on public.stock_movements (reference) where reference is not null;
create unique index stock_movements_idempotency_key
  on public.stock_movements (movement_type, idempotency_key, variant_id) where idempotency_key is not null;

create function private.stock_movements_block_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'STOCK_LEDGER_APPEND_ONLY' using errcode = 'P0001'; end $$;
create trigger stock_movements_no_update_delete before update or delete on public.stock_movements
  for each row execute function private.stock_movements_block_mutation();
create trigger stock_movements_no_truncate before truncate on public.stock_movements
  for each statement execute function private.stock_movements_block_mutation();

-- ===== helpers (private) =====
create function private.stock_rank(p_on_hand integer, p_reserved integer, p_threshold integer)
returns integer language sql immutable set search_path = '' as $$
  select case when p_on_hand - p_reserved <= 0 then 2
              when p_on_hand - p_reserved <= p_threshold then 1
              else 0 end
$$;

-- lines: [{ "variant_id": uuid, "quantity": 1..1000 }], 1..50 lines, no duplicate variants
create function private.parse_stock_lines(p_lines jsonb)
returns table (variant_id uuid, quantity integer)
language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where case when jsonb_typeof(e) <> 'object' then true
                        else jsonb_typeof(e -> 'variant_id') is distinct from 'string'
                          or (e ->> 'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                          or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                          or (e ->> 'quantity') !~ '^[1-9][0-9]{0,3}$' end) then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where (e ->> 'quantity')::integer > 1000)
     or (select count(*) <> count(distinct lower(e ->> 'variant_id')) from jsonb_array_elements(p_lines) e) then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  return query
    select (e ->> 'variant_id')::uuid, (e ->> 'quantity')::integer
    from jsonb_array_elements(p_lines) e order by 1;
end $$;

-- validates reference/key; serialises calls that share an idempotency key
create function private.check_stock_call(p_kind public.stock_movement_type, p_reference text,
                                         p_reference_required boolean, p_idempotency_key text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  if (p_reference is null and p_reference_required)
     or (p_reference is not null and p_reference !~ '^[a-z_]{1,30}:[A-Za-z0-9._:-]{1,100}$') then
    raise exception 'INVALID_REFERENCE' using errcode = 'P0001';
  end if;
  if p_idempotency_key is not null then
    if char_length(p_idempotency_key) not between 1 and 255 then
      raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('stock:' || p_kind::text || ':' || p_idempotency_key, 0));
  end if;
end $$;

-- same key + same lines → current levels, replayed = true; same key + other lines → conflict
create function private.replay_stock_call(p_kind public.stock_movement_type, p_key text,
                                          p_ids uuid[], p_qty integer[])
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
begin
  if exists (
       (select l.id, l.qty from unnest(p_ids, p_qty) as l(id, qty)
        except
        select m.variant_id, m.quantity from public.stock_movements m
        where m.movement_type = p_kind and m.idempotency_key = p_key)
       union all
       (select m.variant_id, m.quantity from public.stock_movements m
        where m.movement_type = p_kind and m.idempotency_key = p_key
        except
        select l.id, l.qty from unnest(p_ids, p_qty) as l(id, qty))) then
    raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
  end if;
  return query
    select m.variant_id, m.quantity, il.on_hand, il.reserved, il.on_hand - il.reserved, true
    from public.stock_movements m
    join public.inventory_levels il on il.variant_id = m.variant_id
    where m.movement_type = p_kind and m.idempotency_key = p_key
    order by m.variant_id;
end $$;

-- receive core: also used by supabase/seed.sql and the volume seed (run as postgres)
create function private.receive_stock_core(p_variant_id uuid, p_quantity integer, p_reason text,
                                           p_reference text, p_idempotency_key text)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile set search_path = '' as $$
#variable_conflict use_column
begin
  if p_quantity is null or p_quantity not between 1 and 100000 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 200 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;
  perform private.check_stock_call('receive', p_reference, false, p_idempotency_key);
  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'receive' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('receive', p_idempotency_key,
                                                         array[p_variant_id], array[p_quantity]);
    return;
  end if;

  perform 1 from public.inventory_levels il where il.variant_id = p_variant_id for update;
  if not found then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set on_hand = il.on_hand + p_quantity
    where il.variant_id = p_variant_id
    returning il.variant_id as vid, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reason, reference, idempotency_key, actor_id)
    select u.vid, 'receive', p_quantity, p_quantity, 0, u.oh, u.rs, btrim(p_reason), p_reference,
           p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, p_quantity, u.oh, u.rs, u.oh - u.rs, false from upd u;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- ===== public stock functions =====
-- staff/service receive (03's "receive stock" screen calls this with the user's JWT)
create function public.receive_stock(p_variant_id uuid, p_quantity integer, p_reason text,
                                     p_reference text default null, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (coalesce((select auth.jwt()) ->> 'role', '') = 'service_role'
          or (select public.has_role('store_admin'))
          or (select public.has_role('inventory_operator'))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return query select * from private.receive_stock_core(p_variant_id, p_quantity, p_reason,
                                                        p_reference, p_idempotency_key);
end $$;

-- all-or-nothing reservation; rows locked in variant_id order (deadlock-free); refuses rather than oversells
create function public.reserve_stock(p_lines jsonb, p_reference text, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_ids uuid[];
  v_qty integer[];
  v_bad uuid[];
begin
  perform private.check_stock_call('reserve', p_reference, true, p_idempotency_key);
  select array_agg(l.variant_id order by l.variant_id), array_agg(l.quantity order by l.variant_id)
    into v_ids, v_qty
  from private.parse_stock_lines(p_lines) l;

  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'reserve' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('reserve', p_idempotency_key, v_ids, v_qty);
    return;
  end if;

  perform 1 from public.inventory_levels il
  where il.variant_id = any (v_ids) order by il.variant_id for update;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids) as l(id)
  left join public.product_variants v on v.id = l.id
  left join public.products p on p.id = v.product_id
  left join public.inventory_levels il on il.variant_id = l.id
  where v.id is null or il.id is null or not v.is_active or not p.is_active;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids, v_qty) as l(id, qty)
  join public.inventory_levels il on il.variant_id = l.id
  where il.on_hand - il.reserved < l.qty;
  if v_bad is not null then
    raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set reserved = il.reserved + l.qty
    from unnest(v_ids, v_qty) as l(id, qty)
    where il.variant_id = l.id
    returning il.variant_id as vid, l.qty as q, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reference, idempotency_key, actor_id)
    select u.vid, 'reserve', u.q, 0, u.q, u.oh, u.rs, p_reference, p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, u.q, u.oh, u.rs, u.oh - u.rs, false from upd u order by u.vid;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- all-or-nothing release; allowed on inactive variants
create function public.release_stock(p_lines jsonb, p_reference text, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_ids uuid[];
  v_qty integer[];
  v_bad uuid[];
begin
  perform private.check_stock_call('release', p_reference, true, p_idempotency_key);
  select array_agg(l.variant_id order by l.variant_id), array_agg(l.quantity order by l.variant_id)
    into v_ids, v_qty
  from private.parse_stock_lines(p_lines) l;

  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'release' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('release', p_idempotency_key, v_ids, v_qty);
    return;
  end if;

  perform 1 from public.inventory_levels il
  where il.variant_id = any (v_ids) order by il.variant_id for update;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids) as l(id)
  left join public.inventory_levels il on il.variant_id = l.id
  where il.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids, v_qty) as l(id, qty)
  join public.inventory_levels il on il.variant_id = l.id
  where il.reserved < l.qty;
  if v_bad is not null then
    raise exception 'RELEASE_EXCEEDS_RESERVED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set reserved = il.reserved - l.qty
    from unnest(v_ids, v_qty) as l(id, qty)
    where il.variant_id = l.id
    returning il.variant_id as vid, l.qty as q, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reference, idempotency_key, actor_id)
    select u.vid, 'release', u.q, 0, -u.q, u.oh, u.rs, p_reference, p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, u.q, u.oh, u.rs, u.oh - u.rs, false from upd u order by u.vid;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- ledger reconciliation (tests + nightly read-only check)
create function public.stock_ledger_drift()
returns table (variant_id uuid, on_hand integer, reserved integer, ledger_on_hand bigint, ledger_reserved bigint)
language sql stable security definer set search_path = '' as $$
  select il.variant_id, il.on_hand, il.reserved, coalesce(s.oh, 0), coalesce(s.rs, 0)
  from public.inventory_levels il
  left join (select m.variant_id, sum(m.on_hand_delta) as oh, sum(m.reserved_delta) as rs
             from public.stock_movements m group by m.variant_id) s on s.variant_id = il.variant_id
  where il.on_hand <> coalesce(s.oh, 0) or il.reserved <> coalesce(s.rs, 0)
$$;

-- ===== privileges =====
revoke all on public.inventory_levels, public.stock_movements from anon, authenticated, service_role;
grant select on public.inventory_levels, public.stock_movements to authenticated, service_role;

revoke execute on function
  public.receive_stock(uuid, integer, text, text, text),
  public.reserve_stock(jsonb, text, text),
  public.release_stock(jsonb, text, text),
  public.stock_ledger_drift()
  from public, anon, authenticated, service_role;
grant execute on function public.receive_stock(uuid, integer, text, text, text) to authenticated, service_role;
grant execute on function public.reserve_stock(jsonb, text, text), public.release_stock(jsonb, text, text),
  public.stock_ledger_drift() to service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;

-- ===== RLS =====
alter table public.inventory_levels enable row level security;
alter table public.stock_movements  enable row level security;

create policy inventory_levels_select_staff on public.inventory_levels for select to authenticated
  using ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))
         or (select public.has_role('fulfilment_operator')));
create policy stock_movements_select_staff on public.stock_movements for select to authenticated
  using ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))
         or (select public.has_role('fulfilment_operator')));
-- no insert/update/delete policies: only the SECURITY DEFINER stock functions write
```

### Migration 3 — `supabase/migrations/20261221000300_catalogue_read.sql`
```sql
-- 02-catalogue-inventory · search indexes and public read functions
create extension if not exists pg_trgm with schema extensions;

create index products_name_trgm_idx    on public.products using gin (name extensions.gin_trgm_ops);
create index products_name_ta_trgm_idx on public.products using gin (name_ta extensions.gin_trgm_ops);
create index products_listing_idx      on public.products (category_id, sort_order, name) where is_active;
create index products_created_idx      on public.products (created_at desc) where is_active;
create index product_variants_active_price_idx on public.product_variants (product_id, price_paise) where is_active;

-- matching products with listing price, MRP, best stock rank and relevance (ignores category filter)
create function private.catalogue_matches(p_q text, p_min bigint, p_max bigint, p_in_stock_only boolean)
returns table (product_id uuid, category_id uuid, price_paise bigint, mrp_paise bigint,
               variant_count integer, status_rank integer, relevance real)
language plpgsql stable set search_path = ''
set pg_trgm.word_similarity_threshold = 0.4
as $$
#variable_conflict use_column
declare
  v_q    text := nullif(btrim(p_q), '');
  v_like text;
begin
  if v_q is not null then
    if char_length(v_q) not between 2 and 100 then  -- C6
      raise exception 'INVALID_QUERY' using errcode = '22023';
    end if;
    v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  end if;
  return query
  with vis_cat as (
    select c.id from public.categories c
    left join public.categories pc on pc.id = c.parent_id
    where c.is_active and (c.parent_id is null or pc.is_active)
  ), hits as (
    select p.id from public.products p
    where p.is_active
      and p.category_id in (select vc.id from vis_cat vc)
      and (v_q is null
           or p.name ilike '%' || v_like || '%'
           or p.name_ta ilike '%' || v_like || '%'
           or v_q operator(extensions.<%) p.name
           or v_q operator(extensions.<%) p.name_ta
           or exists (select 1 from public.product_variants sv
                      where sv.product_id = p.id and sv.is_active and sv.sku like upper(v_like) || '%'))
  ), agg as (
    select v.product_id as pid,
           min(v.price_paise) as price,
           (array_agg(v.mrp_paise order by v.price_paise, v.sort_order, v.id))[1] as mrp,
           count(*)::integer as n,
           min(private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold)) as srank
    from public.product_variants v
    join public.inventory_levels il on il.variant_id = v.id
    where v.is_active and v.product_id in (select h.id from hits h)
    group by v.product_id
  )
  select a.pid, p.category_id, a.price, a.mrp, a.n, a.srank,
         case when v_q is null then 0::real
              else greatest(case when p.name ilike v_like || '%' then 1::real else 0::real end,
                            extensions.word_similarity(v_q, p.name),
                            coalesce(extensions.word_similarity(v_q, p.name_ta), 0::real)) end
  from agg a
  join public.products p on p.id = a.pid
  where (p_min is null or a.price >= p_min)
    and (p_max is null or a.price <= p_max)
    and (not coalesce(p_in_stock_only, false) or a.srank < 2);
end $$;

-- listing / search / new arrivals: one page plus the total count
create function public.catalogue_products(
  p_category_slug   text    default null,
  p_q               text    default null,
  p_min_price_paise bigint  default null,
  p_max_price_paise bigint  default null,
  p_in_stock_only   boolean default false,
  p_sort            text    default 'popular',
  p_limit           integer default 24,
  p_offset          integer default 0)
returns table (product_id uuid, slug text, name text, name_ta text, category_slug text, category_name text,
               price_paise bigint, mrp_paise bigint, variant_count integer, stock_status public.stock_status,
               image_path text, image_alt text, image_width integer, image_height integer, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_cat uuid;
begin
  if p_sort is null or p_sort not in ('popular','price_asc','price_desc','newest','relevance') then
    raise exception 'INVALID_SORT' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  if p_category_slug is not null then
    select c.id into v_cat from public.categories c
    where c.slug = p_category_slug and public.category_visible(c.id);
    if v_cat is null then
      raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return query
  with page as (
    select m.product_id as pid, p.slug as pslug, p.name as pname, p.name_ta as pname_ta,
           c.slug as cslug, c.name as cname, m.price_paise as price, m.mrp_paise as mrp,
           m.variant_count as n, m.status_rank as srank,
           count(*) over () as total,
           row_number() over (order by
             (m.status_rank = 2),
             case when p_sort = 'price_asc'  then m.price_paise end asc,
             case when p_sort = 'price_desc' then m.price_paise end desc,
             case when p_sort = 'newest'     then p.created_at end desc,
             case when p_sort = 'relevance'  then m.relevance end desc,
             p.sort_order, p.name, p.id) as rn
    from private.catalogue_matches(p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only) m
    join public.products p on p.id = m.product_id
    join public.categories c on c.id = m.category_id
    where v_cat is null or c.id = v_cat or c.parent_id = v_cat
    order by rn
    limit p_limit offset p_offset
  )
  select pg.pid, pg.pslug, pg.pname, pg.pname_ta, pg.cslug, pg.cname, pg.price, pg.mrp, pg.n,
         (array['in_stock','low_stock','out_of_stock']::public.stock_status[])[pg.srank + 1],
         img.storage_path::text, img.alt_text, img.width, img.height, pg.total
  from page pg
  left join lateral (select i.storage_path, i.alt_text, i.width, i.height
                     from public.product_images i
                     where i.product_id = pg.pid and i.is_active
                     order by i.sort_order, i.id limit 1) img on true
  order by pg.rn;
end $$;

-- category facet + home rail: every visible category with a rolled-up count (children included)
create function public.catalogue_category_counts(
  p_q text default null, p_min_price_paise bigint default null,
  p_max_price_paise bigint default null, p_in_stock_only boolean default false)
returns table (category_id uuid, parent_id uuid, slug text, name text, name_ta text,
               image_path text, sort_order integer, product_count bigint)
language sql stable security definer set search_path = '' as $$
  with vis as (
    select c.* from public.categories c
    left join public.categories pc on pc.id = c.parent_id
    where c.is_active and (c.parent_id is null or pc.is_active)
  ), m as (
    select * from private.catalogue_matches(p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only)
  )
  select v.id, v.parent_id, v.slug, v.name, v.name_ta, v.image_path::text, v.sort_order,
         (select count(*) from m join vis vc on vc.id = m.category_id
          where vc.id = v.id or vc.parent_id = v.id)
  from vis v
  order by v.parent_id nulls first, v.sort_order, v.name
$$;

-- price slider bounds for the current category / query
create function public.catalogue_price_range(p_category_slug text default null, p_q text default null)
returns table (min_price_paise bigint, max_price_paise bigint)
language sql stable security definer set search_path = '' as $$
  select min(m.price_paise), max(m.price_paise)
  from private.catalogue_matches(p_q, null, null, false) m
  join public.categories c on c.id = m.category_id
  where p_category_slug is null
     or c.slug = p_category_slug
     or c.parent_id = (select c2.id from public.categories c2 where c2.slug = p_category_slug)
$$;

-- product page: one JSON document, or null when not visible
create function public.catalogue_product(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'slug', p.slug, 'name', p.name, 'name_ta', p.name_ta,
    'description', p.description, 'specifications', p.specifications,
    'category', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name),
    'parent_category', (select jsonb_build_object('id', pc.id, 'slug', pc.slug, 'name', pc.name)
                        from public.categories pc where pc.id = c.parent_id),
    'images', coalesce((select jsonb_agg(jsonb_build_object('path', i.storage_path, 'alt', i.alt_text,
                                                            'width', i.width, 'height', i.height)
                                         order by i.sort_order, i.id)
                        from public.product_images i
                        where i.product_id = p.id and i.is_active), '[]'::jsonb),
    'variants', (select jsonb_agg(jsonb_build_object(
                          'id', v.id, 'sku', v.sku, 'label', v.label, 'label_ta', v.label_ta,
                          'price_paise', v.price_paise, 'mrp_paise', v.mrp_paise, 'weight_grams', v.weight_grams,
                          'stock_status', (array['in_stock','low_stock','out_of_stock'])
                                          [private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold) + 1])
                        order by v.sort_order, v.price_paise, v.id)
                 from public.product_variants v
                 join public.inventory_levels il on il.variant_id = v.id
                 where v.product_id = p.id and v.is_active))
  from public.products p
  join public.categories c on c.id = p.category_id
  where p.slug = p_slug and public.product_visible(p.id)
$$;

-- ===== privileges =====
revoke execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text),
  public.catalogue_product(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text),
  public.catalogue_product(text)
  to anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;
```

### Migration 4 — `supabase/migrations/20261221000400_catalogue_storage.sql`
```sql
-- 02-catalogue-inventory · Storage bucket product-images (public read, store_admin writes)
-- Guarded: the e2e CI stack excludes storage-api; the storage schema comes from the Postgres image.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema absent; product-images bucket skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
  on conflict (id) do update set public = true;

  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets
               set file_size_limit = 5242880,
                   allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif']
               where id = 'product-images'$q$;
  end if;

  execute $q$create policy product_images_objects_select_admin on storage.objects for select to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_insert_admin on storage.objects for insert to authenticated
             with check (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_update_admin on storage.objects for update to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))
             with check (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_delete_admin on storage.objects for delete to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
end $$;
```

### Migration 6 — `supabase/migrations/20261221000600_catalogue_tables_staff_only.sql` (review fix, Raja approved 2026-12-21)
Finding: migration 1 granted SELECT on the four catalogue tables to anon and authenticated with policies that let anon and customers read visible rows, so `GET /rest/v1/product_variants?select=sku,low_stock_threshold,updated_by` with the public anon key returned the low-stock threshold and staff UUIDs (breaks AC-13 and the decision "public catalogue reads only via SECURITY DEFINER read functions"). The app never reads these tables directly (`src/server/services/catalogue.ts` uses only the four read functions), so removing the access changes no storefront or API behaviour.

Dependency check (architect, 2026-12-21): nothing needs anon/customer table SELECT. Read functions `catalogue_products`, `catalogue_category_counts`, `catalogue_price_range`, `catalogue_product` and helpers `category_visible`, `product_visible`, `private.catalogue_matches` (invoker, but only called from definer functions) run as the owner. `receive_stock`/`reserve_stock`/`release_stock`/`stock_ledger_drift` and `private.categories_check_depth` are definer. FK checks run as the owner. Storage policies on `product-images` reference only `bucket_id` and `has_role`, not the tables. No views. No `.from()` on these tables in `src/`, `e2e/` or `scripts/`; `tests/fixtures/growth-guard.ts` counts with the service-role client; seed, volume seed and perf scripts connect as the owner over `pg`/`psql`; `regression.yml` hosted checks use the app API, `rpc/stock_ledger_drift` and the Storage bucket endpoint with the service key. `src/types/database.ts` is unchanged (grants and policies are not in the generated types).

```sql
-- 02-catalogue-inventory · review fix 4 (AC-35, NFR-S1): raw catalogue tables are catalogue-staff only.
-- Before: anon and every signed-in user could read visible rows of the four tables through PostgREST, including
-- product_variants.low_stock_threshold and updated_by (staff UUIDs). Public and customer catalogue reads now go only
-- through the SECURITY DEFINER read functions (20261221000300), which run as the owner and are unaffected.
-- authenticated keeps its SELECT grant because staff (SA, IO) read the tables and UPDATE ... WHERE needs it;
-- RLS gives every other signed-in user 0 rows. anon keeps no privilege at all (42501).

revoke all on public.categories, public.products, public.product_variants, public.product_images from anon;

drop policy categories_select_anon       on public.categories;
drop policy products_select_anon         on public.products;
drop policy product_variants_select_anon on public.product_variants;
drop policy product_images_select_anon   on public.product_images;

drop policy categories_select_auth       on public.categories;
drop policy products_select_auth         on public.products;
drop policy product_variants_select_auth on public.product_variants;
drop policy product_images_select_auth   on public.product_images;

create policy categories_select_staff on public.categories for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy products_select_staff on public.products for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy product_variants_select_staff on public.product_variants for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy product_images_select_staff on public.product_images for select to authenticated
  using ((select public.is_catalogue_staff()));
```

Rollback `supabase/rollbacks/20261221000600_catalogue_tables_staff_only.down.sql` (by hand only; on dev only with Raja's OK; **re-opens the leak**, so use only to unblock a failed deploy):
```sql
-- Rollback for 20261221000600_catalogue_tables_staff_only.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Restores the 20261221000100_catalogue.sql read access (anon SELECT grant, *_select_anon and *_select_auth policies).
-- Warning: this re-exposes low_stock_threshold and updated_by to the anon key. Runs in one transaction.
begin;
drop policy if exists categories_select_staff       on public.categories;
drop policy if exists products_select_staff         on public.products;
drop policy if exists product_variants_select_staff on public.product_variants;
drop policy if exists product_images_select_staff   on public.product_images;

grant select on public.categories, public.products, public.product_variants, public.product_images to anon;

create policy categories_select_anon on public.categories for select to anon
  using (public.category_visible(id));
create policy categories_select_auth on public.categories for select to authenticated
  using (public.category_visible(id) or (select public.is_catalogue_staff()));
create policy products_select_anon on public.products for select to anon
  using (public.product_visible(id));
create policy products_select_auth on public.products for select to authenticated
  using (public.product_visible(id) or (select public.is_catalogue_staff()));
create policy product_variants_select_anon on public.product_variants for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_variants_select_auth on public.product_variants for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_images_select_anon on public.product_images for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_images_select_auth on public.product_images for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
commit;
```
Notes for the builder: copy both blocks exactly; no other file changes (no `database.ts` regeneration needed, no app code). Do not edit migration 1. Dev gets this migration only by Raja's manual `supabase db push` after merge; until then the nightly `migration-drift` job reports it, which is expected.

### Rollbacks (`supabase/rollbacks/<migration>.down.sql`, reverse order, by hand only)
```sql
-- 20261221000400_catalogue_storage.down.sql  (objects must be emptied through the Storage API first)
drop policy if exists product_images_objects_select_admin on storage.objects;
drop policy if exists product_images_objects_insert_admin on storage.objects;
drop policy if exists product_images_objects_update_admin on storage.objects;
drop policy if exists product_images_objects_delete_admin on storage.objects;
delete from storage.buckets where id = 'product-images';

-- 20261221000300_catalogue_read.down.sql
drop function if exists public.catalogue_product(text), public.catalogue_price_range(text, text),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  private.catalogue_matches(text, bigint, bigint, boolean);
drop index if exists public.products_name_trgm_idx, public.products_name_ta_trgm_idx,
  public.products_listing_idx, public.products_created_idx, public.product_variants_active_price_idx;
-- pg_trgm stays installed (harmless; other features may use it)

-- 20261221000200_inventory.down.sql  (destroys the stock ledger: pg_dump stock_movements first on dev)
drop trigger if exists product_variants_create_inventory on public.product_variants;
drop table if exists public.stock_movements, public.inventory_levels cascade;
drop function if exists public.stock_ledger_drift(), public.release_stock(jsonb, text, text),
  public.reserve_stock(jsonb, text, text), public.receive_stock(uuid, integer, text, text, text),
  private.receive_stock_core(uuid, integer, text, text, text),
  private.replay_stock_call(public.stock_movement_type, text, uuid[], integer[]),
  private.check_stock_call(public.stock_movement_type, text, boolean, text),
  private.parse_stock_lines(jsonb), private.stock_rank(integer, integer, integer),
  private.stock_movements_block_mutation(), private.create_inventory_level(), private.inventory_levels_guard();
drop type if exists public.stock_movement_type, public.stock_status;

-- 20261221000100_catalogue.down.sql
drop table if exists public.product_images, public.product_variants, public.products, public.categories cascade;
drop function if exists public.is_catalogue_staff(), public.product_visible(uuid), public.category_visible(uuid),
  private.categories_check_depth(), public.is_spec_list(jsonb), public.set_row_meta();
drop domain if exists public.catalogue_image_path;
drop schema if exists private;
```
Because the ledger trigger blocks `truncate`, `drop table … cascade` is the only removal path; that is intended.

Notes for the builder:
- Do not `FORCE ROW LEVEL SECURITY` (definer functions owned by `postgres` rely on bypassing it).
- `#variable_conflict use_column` is required where OUT column names (`variant_id`, `name`, `slug`, …) match table columns.
- [Likely] A function-level `set pg_trgm.word_similarity_threshold = 0.4` is accepted before the extension is loaded in the session (custom placeholder GUC). If the migration errors, move the threshold into the query as `extensions.word_similarity(v_q, p.name) >= 0.4` next to the `<%` operator and keep the operator for the index.
- [Likely] `supabase db start` (CI db job) may not run `seed.sql`, so the db job loads it with `psql -f supabase/seed.sql` (idempotent, so harmless if already loaded) before `npm run test:db`; only `17_fixture_contract` and `seed-idempotency` read the fixture catalogue. All other pgTAP/DBM tests build their own rows and scope every count/order assertion to them (own category or ids), so they pass with or without the fixture rows. e2e relies on the seed (`supabase start` runs it).
- Error mapping additions in `src/server/http/errors.ts` (unit-tested now, used by 03/05): P0001 `INSUFFICIENT_STOCK`, `VARIANT_UNAVAILABLE`, `RELEASE_EXCEEDS_RESERVED`, `IDEMPOTENCY_CONFLICT` → 409 with `details.variantIds` parsed from the JSON detail; `INVALID_LINES`, `INVALID_QUANTITY`, `INVALID_REASON`, `INVALID_REFERENCE`, `INVALID_IDEMPOTENCY_KEY` and SQLSTATE `22023` → 400 `VALIDATION_FAILED`; `CATEGORY_NOT_FOUND` → 404 `NOT_FOUND`; `CATEGORY_DEPTH` → 400; `23514`/`23505` → 400/409 with no raw message.

## 5. API & interfaces

### 5.1 Conventions (unchanged from 01)
`{ data, meta? }` / `{ error: { code, message, details? } }`; camelCase JSON, snake_case DB, mapping in the service. Money in paise integers. Public GETs: no Origin check (read-only), `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`; errors `Cache-Control: no-store`.

### 5.2 Route handlers
| Method & path | Auth | Request (Zod) | Responses |
|---|---|---|---|
| `GET /api/v1/catalogue/categories` | public | — | 200 `{ data: CategoryDto[] }` (top level, `children` nested, counts rolled up) |
| `GET /api/v1/catalogue/products` | public | query `ListProductsQuery` | 200 `{ data: ProductCardDto[], meta: ListMeta }` · 400 · 404 (category) |
| `GET /api/v1/catalogue/products/{slug}` | public | path `Slug` | 200 `{ data: ProductDetailDto }` · 400 · 404 `NOT_FOUND` |

```ts
// src/lib/validation/catalogue.ts  (zod v4)
export const Slug = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const CATALOGUE_SORTS = ['popular', 'price_asc', 'price_desc', 'newest', 'relevance'] as const;
const emptyToUndef = (v: unknown) => (v === '' ? undefined : v);
const Paise = z.coerce.number().int().min(0).max(100_000_000);
export const ListProductsQuery = z.object({
  category: z.preprocess(emptyToUndef, Slug.optional()),
  q: z.preprocess(emptyToUndef, z.string().trim().min(2).max(100).optional()),
  minPricePaise: z.preprocess(emptyToUndef, Paise.optional()),
  maxPricePaise: z.preprocess(emptyToUndef, Paise.optional()),
  inStock: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: z.enum(CATALOGUE_SORTS).optional(),          // default: relevance with q, else popular
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
}).strict()
  .refine((v) => v.minPricePaise === undefined || v.maxPricePaise === undefined || v.minPricePaise <= v.maxPricePaise,
          { path: ['maxPricePaise'], message: 'max below min' })
  .refine((v) => (v.page - 1) * v.pageSize <= 10_000, { path: ['page'], message: 'page too far' })
  .refine((v) => v.sort !== 'relevance' || v.q !== undefined, { path: ['sort'], message: 'relevance needs q' });
export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type ImageDto = { url: string; alt: string; width: number; height: number };
export type CategoryDto = { id: string; slug: string; name: string; nameTa: string | null;
  imageUrl: string | null; productCount: number; children: CategoryDto[] };
export type ProductCardDto = { id: string; slug: string; name: string; nameTa: string | null;
  category: { slug: string; name: string }; pricePaise: number; mrpPaise: number;
  discountPercent: number | null; variantCount: number; stockStatus: StockStatus; image: ImageDto | null };
export type ListMeta = { page: number; pageSize: number; total: number; totalPages: number;
  facets: { categories: { slug: string; name: string; parentSlug: string | null; count: number }[];
            price: { minPaise: number | null; maxPaise: number | null } } };
export type VariantDto = { id: string; sku: string; label: string; labelTa: string | null;
  pricePaise: number; mrpPaise: number; discountPercent: number | null; weightGrams: number | null;
  stockStatus: StockStatus };
export type ProductDetailDto = { id: string; slug: string; name: string; nameTa: string | null;
  description: string | null; specifications: { label: string; value: string }[];
  breadcrumb: { slug: string; name: string }[];   // [parent?, category]
  images: ImageDto[]; variants: VariantDto[]; defaultVariantId: string };
```
Storefront URL params differ on purpose (human-friendly): `/shop?q=&min=<rupees>&max=<rupees>&stock=1&sort=&page=`; the page converts rupees → paise and parses each param leniently (`safeParse` per field, invalid → absent). The category facet is a link to `/shop/<slug>` carrying the other params.

### 5.3 Domain service and helpers
```ts
// src/server/supabase/public.ts  (import 'server-only')
createPublicClient(): Db   // createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } }); no cookies

// src/server/services/catalogue.ts  (import 'server-only'; takes Db so tests can pass a fake)
listCategoryTree(db): Promise<CategoryDto[]>                                  // catalogue_category_counts()
listProducts(db, q: ListProductsQuery): Promise<{ items: ProductCardDto[]; meta: ListMeta }>
  // Promise.all: catalogue_products(offset = (page-1)*pageSize), catalogue_category_counts(q,min,max,inStock),
  // catalogue_price_range(category,q). CATEGORY_NOT_FOUND → AppError NOT_FOUND.
listNewArrivals(db, limit = 8): Promise<ProductCardDto[]>                     // sort 'newest' (C8)
getProductBySlug(db, slug): Promise<ProductDetailDto | null>                  // catalogue_product(); null → 404
  // defaultVariantId (C7): valid active ?variant=<SKU>, else first not out_of_stock (low_stock counts, FR-5), else first (variants already ordered)

// src/lib/catalogue/money.ts  (pure)
formatPaise(paise: number): string                  // Intl en-IN INR, 0 fraction digits when whole
discountPercent(price: number, mrp: number): number | null   // mrp > price ? Math.floor((mrp - price) * 100 / mrp) : null; 0 → null

// src/lib/catalogue/image-url.ts  (pure; FR-9)
catalogueImageUrl(path: string, supabaseUrl: string): string

// src/lib/catalogue/search-params.ts  (pure) parseShopParams(searchParams) → ListProductsQuery (lenient), toShopHref(state)
```
Route handlers: `withErrors` → parse with Zod → service with `createPublicClient()` → `json(…, { headers: cacheHeaders })`. Pages call the same service directly (no internal HTTP). Header search is a GET `<form action="/shop">` with `name="q"`.

`next.config.ts`: `images.remotePatterns` gains `{ protocol, hostname, port, pathname: '/storage/v1/object/public/product-images/**' }` derived from `NEXT_PUBLIC_SUPABASE_URL` at build time; placeholders are local SVGs rendered with `unoptimized`. CSP `img-src` already allows `'self'` and the Supabase URL (no change).

## 6. Seed and fixture data

### 6.1 Fixture catalogue (`supabase/seed.sql`, local + CI; dev only with Raja's OK)
- Idempotent: fixed UUIDs, every insert `on conflict (id) do nothing`; stock is received through `private.receive_stock_core(…, 'fixture seed', 'seed:fixture-v1', 'seed-fixture-v1-<sku>')`, so the idempotency key makes re-runs write nothing and the ledger reconciles. `created_at` set explicitly (one day apart) so "newest" is deterministic.
- Placeholder images: ~12 hand-made SVGs (lotus, lamp, bowl, idol, bell, incense, book, flower, gift, kumkum, camphor, wick) committed under `public/catalogue-placeholders/`, referenced as `fixtures/<name>.svg`, width/height 800 × 800. No images copied from other stores.
- Contract (tests may rely on these exact values; tester writes the expectations, builder writes the rows):

| Item | Fixture |
|---|---|
| Top-level categories (8, mockup order) | `lamps-diyas`, `idols-murtis`, `pooja-utensils`, `pooja-samagri`, `incense-fragrances`, `books-slokas`, `flowers-garlands`, `pooja-gifts` |
| Sub-categories | `brass-lamps` and `clay-diyas` under `lamps-diyas` |
| Hidden category | `seasonal` (inactive) with 1 active product (`fx-hidden-seasonal`), never visible |
| Products | ~40 active + 1 inactive (`fx-inactive-product`) + 1 active with only inactive variants (`fx-no-active-variant`) |
| Pagination | `pooja-samagri` has 26 visible products (page 2 at 24/page has 2) |
| Variants | ~80; SKUs `<CAT3>-<WORD>-<SIZE>` e.g. `SAM-TUR-100G`; prices ₹20 – ₹5,000; at least one variant with MRP = price (no "% off") |
| Stock states | ≥ 3 products each in_stock, low_stock (available ≤ threshold, > 0), out_of_stock; one variant with reserved > 0 (seed reserves via `reserve_stock` as postgres with key `seed-fixture-v1-reserve`) |
| Search anchors | "Kumkum (100 g)", "Camphor (Pachai Karpooram)", "Brass Kuthu Vilakku" (3 variants: 6/9/12 inch, 12 inch ₹1,799 / MRP ₹2,199 = 18% off, 3 images), "Turmeric Powder" (`SAM-TUR-100G`, ₹49 / ₹60) |
| Tamil | ≥ 3 products with `name_ta` (e.g. குங்குமம்), invented text |
| New arrivals | `created_at` one day apart so `newest` order is deterministic; ≥ 1 of the 8 newest is out of stock (C8; no featured flag) |
| Specs | Kuthu Vilakku: Material Brass, Height 12 inch, Weight Approx. 1.2 kg (in that order) |

### 6.2 Volume seed (ephemeral only)
- `supabase/perf/volume-seed.sql` (not in `sql_paths`) + `scripts/seed-volume.ts` (`npm run seed:volume`): refuses unless the DB URL host is `127.0.0.1`/`localhost` (exit 1 before connecting). Deterministic (`setseed(0.42)`), generates 8 top-level + 16 sub-categories, 2 500 products × 2 variants = 5 000 variants (`VOL-` SKUs, slugs `vol-…`), word-list names so trigram search is realistic, 1 image row each (fixture SVGs), stock via a set-based statement that sets `sannidhi.stock_write` and writes matching `receive` ledger rows (10% out of stock, 10% low). Ends with `analyze`.
- Used by the perf job only (§7). Never run against dev, staging or prod.

### 6.3 Dev
After the PR is green and Raja approves: (1) `supabase db push` of the 02 migrations (`20261221000100` … `20261221000600`); (2) `npm run seed:catalogue -- --target dev` runs `supabase/seed.sql` over `psql` after printing the host and asking for a typed `yes`. Re-runs are no-ops. From then on hosted runs only read it (AC-32).

## 7. Environments, CI and Storage notes
- **No new env vars.** Image URLs use `NEXT_PUBLIC_SUPABASE_URL`; the app still never holds the service-role key.
- **Local:** `supabase/config.toml` `[storage] enabled = true` (needed to try real uploads in 03; fixtures do not need it). `seed.sql` loads on `supabase db reset`.
- **CI (PR):** db job adds `psql -f supabase/seed.sql` after `db start` (AC-29); other pgTAP builds and scopes its own rows (§4 notes). Concurrency test (AC-23) cannot run inside pgTAP's single transaction: proposed `tests/db/stock-concurrency.test.ts` (tester-owned) using `pg` 8.23.1 (+ `@types/pg` 8.23.1, devDependencies) with 20 pooled connections against the job's local DB, run by `npm run test:db` after `supabase test db` (separate `vitest.db.config.ts`, node env), tagged `@writes`. e2e job unchanged (seeded stack; storage-api stays excluded because fixtures are static files).
- **Perf job** (`perf`, ephemeral stack + volume seed + `next start` + `scripts/perf-catalogue.ts`): runs nightly and on PRs whose diff touches `supabase/**`, `src/server/services/catalogue*`, `src/app/(store)/**` or `src/app/api/v1/catalogue/**`; gates AC-31; uploads `test-results/perf/` (90 days).
- **Nightly hosted-checks (dev):** replaces "n/a until 02" with AC-33; `stock_ledger_drift()` is called as `GET /rest/v1/rpc/stock_ledger_drift` (stable function, read-only) with `SUPABASE_SERVICE_ROLE_KEY` from the GitHub environment secret, set on that step only, never echoed; the step refuses to run when the target is prod (`SANNIDHI_PROD_REF`); growth guard (`tests/fixtures/growth-guard.ts`) adds the six tables.
- **Hosted Storage:** the bucket and policies arrive with the migration push (Raja's OK). Nothing is uploaded to hosted Storage in 02. [Likely] On hosted Supabase the `allowed_mime_types`/`file_size_limit` columns exist, so limits apply; locally in a db-only stack they may not, so AC-28's limit part is checked by the hosted check, not pgTAP.

## 8. Proposed architecture changes (this feature holds the architecture lock; for Raja's approval)
1. **`private` schema** for internal functions and trigger helpers; never exposed by the API, no API-role grants.
2. **Public catalogue reads go through SECURITY DEFINER read functions** that filter `is_active` themselves; raw stock numbers are never readable by anon/customers. The raw catalogue tables are readable only by catalogue staff (SA, IO) and service_role; anon has no table grant and other signed-in users get 0 rows (migration 6, review fix approved by Raja 2026-12-21).
3. **Stock writes only through functions**: `inventory_levels` write-guard trigger, append-only `stock_movements` with per-row deltas, ledger reconciliation function used by tests and the nightly.
4. **Catalogue rows are deactivated, never deleted** (images excepted); new rows default to inactive.
5. **Catalogue writes are store_admin-only in 02**; 03 may widen to inventory_operator after Raja's answer.
6. **Images:** real images in public bucket `product-images` (SA writes); fixtures are committed placeholder SVGs addressed by a `fixtures/` path prefix, so CI and hosted test runs never touch Storage.
7. **Release policy 2(b) refinement:** catalogue query speed is measured on an **ephemeral** stack with the volume seed (nightly + path-filtered PRs); the hosted nightly only records latency on the fixed fixture catalogue (zero growth).
8. **Public API GETs are CDN-cacheable** for 60 s; checkout (05) always re-checks stock in Postgres.
9. **Search = Postgres pg_trgm (extensions schema)**, revisit above ~20 000 variants or for transliterated Tamil search (intent decision 4).
10. **Test tooling:** `pg` devDependency and a second vitest config for multi-connection DB tests.

## 9. Risks & areas of concern
| Risk | Impact | Mitigation |
|---|---|---|
| Definer read functions bypass RLS | Inactive rows or stock numbers leak | Explicit visibility filters; pgTAP calls each function as anon with inactive fixtures and asserts no leak; DTO tests assert no stock-number fields |
| Storage schema absent in db-only/e2e stacks | Migration 4 fails in CI | Guarded DO block; builder confirms in step 1; hosted check verifies bucket |
| pg_trgm threshold GUC set at function level | Migration error | Fallback in §4 notes |
| Tamil text and trigram word boundaries | Weak fuzzy match on Tamil | ILIKE substring guaranteed; revisit with transliteration later |
| Perf runner variance (GitHub runners) | Flaky 300 ms gate | 5 warm-ups, p95 of 50; gate on API + HTML; record DB-side `explain analyze` to separate DB from runner noise |
| Nonce CSP keeps pages dynamic | Higher TTFB | 300 ms budget measured with it; API cached; revisit hash-based CSP in 08 |
| Idempotency key race (same key, parallel) | Duplicate movement | Advisory xact lock per key + unique index |
| Seed reserves stock as postgres (`reserved > 0` fixture) | Dev shows a permanently reserved unit | Intended fixture state; documented; 05 adds expiry |
| Hosted `seed:catalogue` writes ledger rows once on dev | One-time growth | Raja's OK; idempotency keys make re-runs no-ops; growth guard measures from after the seed |
| Offset pagination past 10 000 rows | Slow deep pages | Capped at offset 10 000 (≈ 417 pages) |

## 10. Out of scope
Admin CRUD/UI for categories, products, variants, images and prices; stock receive/adjust UI and the `adjust` movement type; low-stock list; bulk price update; catalogue audit_log entries (all 03). Cart, quantity, Add to cart, reservation expiry, checkout and the first reserve/release caller (05). Stock `commit` on dispatch (07). Kits, poojas, festivals (04+). Wishlist, ratings, related products, delivery estimate, offers, pincode rules. Tamil UI. Sitemaps/SEO pass and image optimisation pass (08). External search service. CSV import (only if Raja asks; intent decision 1). Any change to hosted Supabase/Vercel/GitHub settings without Raja's OK.

---

# Part B — UX flows & screens (designer)
Inputs: intent.md (approved 2026-12-21), ui-reference.md, mockup-v1.png, 01 spec Part B, existing `src/components/**`.
Brand rules (tokens, type, focus, motion, voice) live in ui-reference.md and are not repeated here. The 01 shell (AnnouncementBar, Header, MainNav, MainNavDrawer, Footer, SkipLink, AccountMenu, Toast) wraps every screen below unchanged, except where §3 says so.

## 0. Out of scope in the mockup: must not render
The mockup shows these; in 02 they are **not rendered at all** (no disabled button, no "Coming soon" stand-in, no empty slot):
| Mockup element | Where | Why |
|---|---|---|
| "Add to Cart" buttons | product cards (listing), product page, kit page | cart lands in 05 |
| Quantity stepper (− 1 +) | product page | 05 |
| Wishlist heart on cards, "Add to Wishlist", header "Wishlist" | listing, product page, header | non-goal |
| Header "Cart" with count badge | header | 05 |
| Star rating and "(128 reviews)" | product page, kit page | non-goal |
| "Ships in 1–2 days" after the stock line | product page | delivery estimate out of scope; show stock status only |
| "Popular Pooja Kits", "Upcoming Festivals", kit page, Book a Prohithar flow | home, right column | 04 / 06 |
| Tamil toggle active | announcement bar | stays disabled "Coming soon" as in 01 |
Tester: assert each is absent (`getByRole('button', { name: /add to cart/i })` count 0, etc.; see A11Y and §9 notes).

## 1. Route map
| Route | Screen | Who | Notes |
|---|---|---|---|
| `/` | Home (adds Shop by Category rail + New arrivals) | everyone | replaces 01 "Catalogue coming soon" card |
| `/shop` | Listing, all active products | everyone | |
| `/shop/<category-slug>` | Listing filtered to a category and all its sub-categories | everyone | sub-categories use their own flat slug (`/shop/brass-diyas`); breadcrumb shows the parent. Unknown/inactive slug → 404 |
| `/search?q=<text>` | Search results (listing layout) | everyone | empty `q` → search landing state (§6) |
| `/products/<product-slug>` | Product page | everyone | unknown/inactive slug → 404. **Intent says `/p/<slug>`; caller brief says `/products/<slug>`. Designer uses `/products/<slug>` (readable, matches `/api/v1/catalogue/products`); architect/Raja to confirm one. No alias.** |
| any unknown | 404 page from 01 | everyone | |

**URL state (listing and search):** `category` (repeatable, slug), `min`, `max` (whole rupees in the URL; converted to paise on the server), `in_stock=1`, `sort` ∈ `popular` (default, omitted) · `price_asc` · `price_desc` · `newest`, `page` (1-based, omitted when 1), `q` (search only). Changing any filter or sort resets `page`. Invalid values are ignored (fallback to default), never an error page; `page` beyond the last page → render last page. Back/forward restores the exact result set. Canonical order of params so shared links are stable.

**Main nav change:** "Shop Products" becomes a live link to `/shop` (current-item underline on `/shop*`, `/search`, `/products/*`). The ▾ dropdown of categories is **not** built in 02 (plain link); categories are reached from the home rail and the filter panel. Other items keep their 01 "Coming soon" badge.

## 2. Components
Existing, reused as is: Button, Card, Badge, EmptyState, Input, Select, SkipLink, Toast, Header, MainNav, MainNavDrawer, Footer, icons, decor.

**Header change:** the search field from ui-reference pattern 2 goes live, using the new SearchBox (desktop: centred between logo and Account; mobile: full-width second row under logo/Account/Menu). Wishlist and Cart stay unrendered.

New shared components (proposed; builder places them under `src/components/catalogue/` unless noted):
| Component | Purpose and contract |
|---|---|
| **SearchBox** (`layout/`) | `<form role="search" action="/search">` with visually-hidden label "Search products", `type="search"`, `name="q"`, `enterkeyhint="search"`, 16 px text, placeholder "Search for pooja items" (placeholder never the only label), maroon-700 square submit button, icon-only with accessible name "Search". Prefilled with current `q` on `/search`. Empty submit goes to `/search` (landing state). No live suggestions in 02. |
| **CategoryTile** | Round image tile (white circle, 1px line-soft ring decorative) with label below (ink-900, 14 px, wraps to 2 lines, centred). Whole tile is one link, accessible name = category name. Image `alt=""` (label names it). Missing image → ivory-100 circle with gold-500 lotus mark (decorative). Size 88 px mobile, 104 px desktop; target ≥ 44 px. |
| **CategoryRail** | Horizontal `<ul>` of CategoryTiles in its own scroll container (`overflow-x: auto`, scroll-snap, no page scroll). Desktop shows circular "Next categories" / "Previous categories" buttons (44 px, maroon-700 icon on white, line-strong ring) that scroll by one view; hidden when at the end/start or when all tiles fit; hidden on touch-only mobile (swipe). Container is keyboard reachable via the tile links (Tab scrolls the focused tile into view). `aria-label="Shop by category"` on the `<section>` via its h2. |
| **ProductCard** | `<article>` card: white image tile (1:1, `object-contain`, ivory padding), product name (Noto Sans 600, ink-900, max 2 lines, clamps visually but full name in accessible name), variant label line (ink-600 small) when the shown variant has one, PriceTag, StockBadge. Entire card is one link to `/products/<slug>` (name is the link text; image is inside the link with `alt=""` to avoid double announcement). No buttons inside. Card shows the **lowest-priced active in-stock variant** ("from" price if variants differ in price; see PriceTag); if all out of stock, lowest-priced variant. Out-of-stock card: image at 60 % opacity plus Badge "Out of stock" over the image corner (text, not colour alone). |
| **PriceTag** | Price in ink-900 600 ("₹1,799"), MRP struck through in ink-600 with visually-hidden "MRP" prefix ("MRP ₹2,199"), discount in success colour "(18% off)". MRP and % shown only when MRP > price. `from` variant prefixes "From " when the product's active variants have different prices. Discount % = floor((MRP − price) / MRP × 100), computed server-side for display, never stored; shown only if ≥ 1. Indian digit grouping (`en-IN`, ₹, no paise when whole; "₹49.50" otherwise). Sizes: `sm` (card), `lg` (product page, h-scale 28 px price). |
| **StockBadge** | One of three texts with icon: "In stock" (success, check icon), "Only a few left" (warning, clock icon), "Out of stock" (error-free neutral: ink-600 on ivory-100 with a strike icon). Never a number. Icon `aria-hidden`; text carries meaning. Server supplies the status enum (`in_stock`, `low_stock`, `out_of_stock`); component never computes it. |
| **FilterPanel** | Desktop (≥1024): left column 264 px, Card, h2 "Filters". Below 1024: hidden; a "Filters" button (secondary pill, shows count "Filters (2)") opens a **FilterDrawer** (left sheet, full height, max 360 px, focus-trapped, `<dialog>`, heading "Filters", "Close filters" icon button, footer with "Clear all" ghost button and primary "Show N products"). Groups, each a `<fieldset>` with `<legend>` and a disclosure button (`aria-expanded`): **Category** (checkboxes with count "Lamps & Diyas (18)", sub-categories indented under parent; on `/shop/<category>` the list shows that category's sub-categories), **Price** (two number inputs "Min price (₹)" and "Max price (₹)", `inputmode="numeric"`, plus preset chips "Under ₹100", "₹100–₹500", "₹500–₹2,000", "Over ₹2,000"; no dual-thumb slider in 02, which is hard to make accessible at 360 px; bounds and presets come from server data, not hard-coded ranges if the architect prefers; designer default above), **Availability** (checkbox "In stock only (58)"). Desktop applies on change (checkbox) or on "Apply" for price; drawer applies on "Show N products". Counts reflect the other active filters. |
| **ActiveFilterChips** | Row above results listing each active filter as a removable chip: visible text "Lamps & Diyas", button accessible name "Remove filter: Lamps & Diyas"; plus "Clear all" link. Wraps; no horizontal scroll. |
| **SortSelect** | Native `<select>` with visible label "Sort by": "Popularity" (admin sort order), "Price: low to high", "Price: high to low", "Newest". Changes navigate (no submit button needed with JS; a "Sort" submit button is rendered inside `<noscript>`). Out-of-stock products are always after in-stock ones within every sort. |
| **Pagination** | `<nav aria-label="Pagination">`: "Previous" / "Next" links (text, 44 px) and page numbers with ellipsis (1 … 4 5 6 … 12); current page `aria-current="page"`, not a link. Mobile shows Previous · "Page 2 of 12" · Next only. Disabled ends are not rendered as links (`aria-disabled` span). Page size 24. Result summary above grid: "Showing 25–48 of 132 products". |
| **Breadcrumbs** | `<nav aria-label="Breadcrumb">` `<ol>`; last item `aria-current="page"`, not a link. Mobile: shows only "‹ <parent>" back link to save width. |
| **Gallery** | Product page images. Main image 1:1 white tile; thumbnails strip (vertical left ≥1024, horizontal row below main <1024), each thumbnail a button "Show image 2 of 4" with `aria-pressed` on the current one. Main image supports swipe (touch) and Left/Right arrow keys when the main image region has focus (region `role="group"` `aria-roledescription="carousel"` `aria-label="Product images"`, with visible "Previous image" / "Next image" buttons on hover/focus and always on mobile as 44 px overlays). Live text "Image 2 of 4" in a polite visually-hidden region. Alt text from data (required by schema). No zoom/fullscreen in 02 (the mockup's expand icon is not rendered). Single image → no thumbnails, no arrows. |
| **VariantSelector** | Radio group (`<fieldset>` legend "Size" / "Weight" / generic "Option" from data; designer default "Choose an option" if the label type is unknown) rendered as pill-shaped radio cards: label ("12 inch"), price underneath in ink-600 when variants differ. Out-of-stock variant stays selectable (shows its own "Out of stock" line, strike style plus text) so the customer can see its price. Selection updates PriceTag, StockBadge, SKU line and specifications in place and writes `?variant=<sku>` to the URL (replace, not push). Arrow keys move selection (native radios). |
| **ProductGrid** | `<ul>` of ProductCards: 2 columns at 360 px (gap 12), 3 at ≥640, 4 at ≥1024 in the content column. |
| **SkeletonCard / SkeletonTile** | Loading placeholders (ivory-100 blocks), static under reduced motion. |

All copy comes from the message catalogue (`src/lib/i18n/messages/en.ts`) under a new `catalogue` namespace. Product and category names render the English column; Tamil names are carried in data, rendered nowhere in 02 except as search matches (§6), and `lang="ta"` must be set on any element that ever shows a Tamil value.

## 3. Home `/` (changes only)
**Purpose:** let a visitor start browsing in one tap.
**Entry:** direct, logo link, post sign-in/out.
**Mobile (360):** AnnouncementBar → Header (with SearchBox row) → Hero (01, now with primary pill CTA "Shop products →" to `/shop`) → Trust strip (01) → **Shop by Category** (centred section title with gold rules; CategoryRail showing ~3.5 tiles so the cut-off tile signals scroll; link below "View all products" → `/shop`) → **New arrivals** (left-aligned title + "View all →" link to `/shop?sort=newest`; ProductGrid of 4 at mobile, 8 at desktop, newest active products, in-stock first) → Footer. "Our Offerings" cards from the mockup: "Shop Products" card links to `/shop` ("Shop now →"); "Pooja Kits" and "Book a Prohithar" cards show a "Coming soon" Badge and **no** button (no dead links).
**Desktop (≥1024):** rail shows up to 8 tiles in one row with Previous/Next buttons; grid 4 columns.
**States:**
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered. Streaming fallback for each section: 6 SkeletonTiles / 4 SkeletonCards with `aria-busy="true"` on the section. |
| Empty: no active categories | Category section not rendered. |
| Empty: no active products | New arrivals section replaced by EmptyState (deepam icon): h3 "New products are on their way", text "Check back soon." No CTA. |
| Error (catalogue query fails) | Home still renders shell, hero, trust strip; catalogue sections replaced by inline notice (`role="status"`): "We couldn't load the catalogue just now. Please refresh the page." Never the full error page for home. |
| Missing category image | CategoryTile fallback (lotus on ivory-100). |
| No permission | n/a (public). |

## 4. Listing `/shop` and `/shop/<category>`
**Purpose:** browse, narrow and compare products.
**Entry:** home rail tile, "Shop products" hero CTA, Offerings card, main nav "Shop Products", breadcrumb from product page, "View all".
**Mobile (360), top to bottom:** Breadcrumbs ("‹ Shop" or "‹ <parent>"; on `/shop`: "‹ Home") → h1 category name (or "All products" on `/shop`) with count in ink-600 small: "32 products" → optional one-line category description (ink-600, 2-line clamp with "More" disclosure) → sub-category chips row (wrapping, links to `/shop/<sub>`; only when the category has children) → toolbar row: "Filters" button (left) and SortSelect (right), both 48 px, side by side, each ~50 % width → ActiveFilterChips → result summary → ProductGrid (2 columns) → Pagination.
**Desktop (≥1024):** Breadcrumbs full trail "Home › Shop Products › Pooja Samagri"; two columns: FilterPanel left (264 px, sticky top under header), results right: h1 + "(32 products)" left and SortSelect right on one line (as mockup), chips, grid 4 columns, Pagination centred.
**Behaviour:** filters/sort are links or GET forms (work without JS; enhanced with client navigation that keeps scroll position on filter change and scrolls to the h1 on page change). After a filter change, focus stays on the control that changed; the result count is announced in a polite live region: "32 products".
**States:**
| State | Behaviour / copy |
|---|---|
| Loading | Initial: server-rendered. Filter/sort/page change: grid keeps old results dimmed (opacity 60 %) with `aria-busy="true"` and a 2 px gold progress bar (01 pattern); no layout shift. Reduced motion: static bar plus visually-hidden "Loading…". |
| Empty: category has no active products | EmptyState: h2 "Nothing in <Category> yet", text "We're adding products here soon. Browse other categories.", Button "Browse all products" → `/shop`; below, the CategoryRail (other categories). Filters/sort toolbar hidden. |
| No results for filters | EmptyState: h2 "No products match these filters", text "Try removing a filter or widening the price range.", Button "Clear all filters"; ActiveFilterChips remain visible above so single filters can be removed. |
| Invalid price (min > max, negative, non-number) | Inline error under the price group: "Enter a minimum price lower than the maximum." / "Enter a price in whole rupees, like 500." Field `aria-invalid`; nothing applied until fixed. Bad URL values are ignored silently (not shown as errors). |
| Out of stock products | Shown with "Out of stock" badge, sorted after in-stock products in every sort; hidden when "In stock only" is checked. |
| Missing product image | White tile with centred gold-500 lotus mark (decorative) and visually-hidden nothing extra (name already in link). |
| Error (query fails) | Segment error boundary: EmptyState h2 "We couldn't load these products", text "Please try again.", Buttons "Try again" (re-runs) and "Go to store home"; filters stay usable. Reference id in ink-600 (01 pattern). |
| 404 | Unknown or inactive category slug → 01 404 page. |
| No permission | n/a (public read). |
| Mobile | No horizontal scroll; filter drawer focus-trapped, Escape/close returns focus to "Filters"; drawer "Show N products" updates N live. |

## 5. Product page `/products/<slug>`
**Purpose:** decide on the right product and variant: what it is, price, whether it is available.
**Entry:** ProductCard, search result, shared link.
**Mobile (360), top to bottom:** Breadcrumbs ("‹ <Category>") → Gallery (full-width main image, thumbnail row below, horizontal scroll inside its own container if > 4) → h1 product name (Noto Serif 700, maroon-700, wraps) → selected variant label in maroon-700 600 under the title when the product has variants ("12 inch", as mockup) → PriceTag `lg` ("₹1,799  MRP ₹2,199 (18% off)") → small ink-600 "Inclusive of all taxes" **only if the architect confirms prices are tax-inclusive** (otherwise omit) → StockBadge → VariantSelector (only if > 1 active variant) → description (body, preserves paragraphs; "Read more" disclosure after ~6 lines) → h2 "Specifications": key facts as an icon row (material, height, weight from data, max 3, as mockup) plus full `<dl>` table (label / value; stacked on mobile) → SKU line ink-600 small "SKU: BRS-KV-12" → Footer.
**Desktop (≥1024):** two columns 55/45: Gallery left (thumbnails vertical left of main image), details right in the mobile order; description and specifications span full width below if long (> 600 characters).
**Variant handling:**
- **Single variant:** no VariantSelector; variant label shown under the title if not empty; price/stock of that variant.
- **Many variants:** default selection = `?variant=<sku>` if valid and active, else lowest-priced in-stock variant, else first by admin sort order. Changing variant updates price, MRP/% off, stock, SKU, variant-specific specs (weight) and the title-line label; the variant's own images (if data links images to variants) move to the front of the gallery, else gallery unchanged. Announce in polite region: "12 inch selected. ₹1,799. In stock."
- **Inactive variant in URL:** ignored, default applied, no error.
**States:**
| State | Behaviour / copy |
|---|---|
| Loading | Server-rendered (no skeleton on first load). Client nav from a card: route-level skeleton (image block + 3 text lines), `aria-busy`. |
| Out of stock (selected variant) | StockBadge "Out of stock"; line under it in ink-600: "This option is out of stock. Try another option or check back soon." (second clause only when other variants are in stock: "Another option is available above."). Price still shown. |
| Out of stock (whole product) | Same badge; line "Out of stock right now. Check back soon." Link "See more in <Category>" → `/shop/<category>`. |
| Low stock | "Only a few left" badge, no number. |
| No MRP / MRP equals price | Price only; no strike-through, no % off. |
| No images | Gallery shows one white tile with lotus mark and visible small text "Image coming soon" (ink-600); no thumbnails, no arrows. |
| One image failing to load | That slot shows the same fallback; others unaffected. |
| No description / no specifications | Section and its heading not rendered (never an empty heading). |
| Error (query fails) | Error boundary as §4 with h2 "We couldn't load this product". |
| 404 | Unknown slug, inactive product, inactive category, or product with no active variants → 404 page (HTTP 404). |
| No permission | n/a. |
| Mobile | No horizontal scroll; gallery swipe; thumbnails ≥ 44 px; variant pills wrap. |

`document.title`: "<Product name> · Sannidhi". One h1 (product name).

## 6. Search `/search?q=`
**Purpose:** find a product by name, Tamil name or SKU, tolerating small typos.
**Entry:** header SearchBox from any page (Enter or "Search" button).
**Layout:** identical to the listing (§4) with h1 `Results for "kuthu vilakku"` and count "12 products"; FilterPanel (category with counts across results, price, in stock) and SortSelect; extra sort option first: "Best match" (default for search; `sort=relevance`, omitted). Breadcrumb: "‹ Home".
**Matching display:** when the match came from the Tamil name, the card shows the Tamil name as a second line (`lang="ta"`, ink-600) so the customer sees why it matched. Typo-tolerant matches are simply returned, ranked by closeness. There is no "Did you mean" or spelling-correction line in 02.
**States:**
| State | Behaviour / copy |
|---|---|
| Landing (empty `q`) | h1 "Search products"; SearchBox focused; text "Search by product name or code."; h2 "Or browse by category" + CategoryRail. `document.title` "Search · Sannidhi". |
| Too short (`q` 1 character) | Same as landing with inline note "Type at least 2 letters." |
| No results | h1 `No results for "xyz"`; text "Check the spelling, or try a simpler word like "diya" or "camphor"."; h2 "Browse by category" + CategoryRail; Button "Browse all products". (Example words come from the catalogue: architect may replace with top category names.) |
| No results for filters | As §4 "No products match these filters". |
| Loading | As §4. Header SearchBox submit button shows `aria-busy` while navigating. |
| Error | As §4, h2 "Search isn't working just now", text "Please try again, or browse by category." + CategoryRail. |
| Long query | `q` trimmed and capped at 100 characters (server); h1 shows the capped text, wraps. |
| No permission | n/a. |
`document.title`: `"<q>" search · Sannidhi`.

## 7. Copy catalogue additions (English; keys under `catalogue.*`, Tamil added later by key)
Section titles: "Shop by Category", "New arrivals", "Filters", "Specifications", "Browse by category".
Controls: "Search products" (label), "Search for pooja items" (placeholder), "Search", "Shop products", "View all", "View all products", "Filters", "Filters ({n})", "Close filters", "Clear all", "Clear all filters", "Show {n} products", "Apply", "Category", "Price", "Min price (₹)", "Max price (₹)", "Availability", "In stock only", "Sort by", "Popularity", "Best match", "Price: low to high", "Price: high to low", "Newest", "Previous", "Next", "Page {n} of {total}", "Showing {from}–{to} of {total} products", "{n} products" / "1 product", "Remove filter: {name}", "Previous image", "Next image", "Show image {n} of {total}", "Image {n} of {total}", "Previous categories", "Next categories", "From ", "MRP", "({n}% off)", "SKU: {sku}", "Image coming soon", "Read more", "Read less", "{option} selected. {price}. {stock}.".
Stock: "In stock", "Only a few left", "Out of stock".
State copy: as quoted in §3–§6. Plurals via the catalogue's plural helper (Tamil plural rules differ; never concatenate).
Numbers and currency formatted with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` from paise.

## 8. Accessibility acceptance criteria
Playwright (Chromium, 360×740 and 1280×800) + `@axe-core/playwright` (wcag2a, wcag2aa, wcag21aa, wcag22aa). Fixture catalogue must include: a category with sub-categories, an empty category, a product with 1 variant, a product with ≥ 3 variants of different prices incl. one out of stock, a low-stock variant, a fully out-of-stock product, a product with no images, a product with no MRP discount, a product with a Tamil name, enough products in one category for ≥ 2 pages. All A11Y-1…17 from 01 continue to apply to these screens.

- **A11Y-1 (axe clean):** Given home, `/shop`, `/shop/<category>` (with filters applied, empty category, no-results), `/search` (landing, results, no results), and `/products/<slug>` (single variant, multi variant, out of stock, no images), and the filter drawer open at 360 px, When axe runs at 360 px and 1280 px, Then there are 0 violations.
- **A11Y-2 (no horizontal scroll):** Given each screen in A11Y-1 at 360×740, When rendered, Then `document.documentElement.scrollWidth <= 360`; the CategoryRail and gallery thumbnails scroll only inside their own containers.
- **A11Y-3 (keyboard browse journey):** Given home at 360 px with keyboard only, When the user Tabs to a category tile and presses Enter, opens "Filters", checks "In stock only", enters "Min price (₹)" 100 and "Max price (₹)" 2000, activates "Show N products", chooses "Price: low to high" in "Sort by", activates "Next" in Pagination, and opens a product card, Then the product page loads with every step reflected in the URL, without a pointer.
- **A11Y-4 (filter drawer focus):** Given the filter drawer at 360 px, When it opens, Then focus moves to its heading "Filters", Tab cycles within it, the page behind is inert; When Escape or "Close filters" is used, Then it closes, focus returns to the "Filters" button with `aria-expanded="false"`, and no filter changed; When "Show N products" is used, Then focus returns to the "Filters" button and the results reflect the choices.
- **A11Y-5 (labels and groups):** Given the listing, Then each filter group is a `fieldset` with a `legend` (Category, Price, Availability); `getByLabel('Sort by')`, `getByLabel('Min price (₹)')`, `getByLabel('Max price (₹)')`, `getByLabel('In stock only')`, `getByLabel('Search products')` resolve; category checkboxes have names like "Lamps & Diyas (18)"; the variant radios are in a fieldset with a legend; every icon-only button has a name (Search, Close filters, Previous image, Next image, Previous categories, Next categories).
- **A11Y-6 (result announcements):** Given a filter, sort or variant change, When it completes, Then a `role="status"` region contains the new count ("32 products") or the variant summary ("12 inch selected. ₹1,799. In stock."), and focus stays on the control the user changed.
- **A11Y-7 (variant switch):** Given a product with ≥ 3 variants, When the user moves through the radio group with arrow keys, Then exactly one radio is checked, the displayed price, MRP, % off, StockBadge and SKU change to that variant's fixture values, and the URL `variant` param updates without adding history entries.
- **A11Y-8 (stock never by colour alone):** Given in-stock, low-stock and out-of-stock items on cards and the product page, Then each shows the visible text "In stock", "Only a few left" or "Out of stock", and no element in the page text or accessible tree contains an exact stock quantity.
- **A11Y-9 (price semantics):** Given a discounted product, Then the struck MRP is read with the hidden "MRP" prefix (accessible text contains "MRP ₹2,199"), the % off is text, and products without a discount show neither; prices use ₹ with en-IN grouping.
- **A11Y-10 (gallery):** Given a product with 4 images, When focus is on the "Product images" group and Right Arrow is pressed, or "Next image" is activated, or a thumbnail "Show image 3 of 4" is activated, Then the main image changes, the current thumbnail has `aria-pressed="true"`, and "Image 3 of 4" is announced politely; every image has non-empty alt from data; a product with no images shows "Image coming soon" and no gallery controls.
- **A11Y-11 (cards are single links):** Given a ProductCard, Then it contains exactly one link whose accessible name includes the product name, no nested interactive elements, and the image inside it has `alt=""`.
- **A11Y-12 (pagination and breadcrumbs):** Given page 2 of a listing, Then `nav[aria-label="Pagination"]` and `nav[aria-label="Breadcrumb"]` exist, the current page and last crumb have `aria-current="page"` and are not links, and on page 1 "Previous" is not a link.
- **A11Y-13 (search):** Given any page, When the user focuses `getByRole('searchbox', { name: 'Search products' })`, types "kuthu vilaku" (typo) and presses Enter, Then `/search?q=kuthu+vilaku` shows the fixture lamp; the field has `type="search"` inside a `role="search"` landmark; a Tamil-name match shows that name in an element with `lang="ta"`.
- **A11Y-14 (touch targets):** Given 360 px, Then category tiles, filter checkboxes with their labels, chips' remove buttons, variant pills, thumbnails, gallery arrows, pagination links and the Filters/Sort controls each measure ≥ 44 × 44 px.
- **A11Y-15 (headings and titles):** Given each screen, Then there is exactly one h1 (category name / "All products" / search heading / product name), section headings are h2 in visual order, and `document.title` is "<Category> · Sannidhi", "All products · Sannidhi", `"<q>" search · Sannidhi` or "<Product> · Sannidhi".
- **A11Y-16 (reduced motion):** Given `reducedMotion: 'reduce'`, When the drawer opens, the rail scrolls by button, the gallery changes image, or results load, Then transitions/animations compute to ≤ 0.01s, rail scrolling uses `behavior: 'auto'`, and loading shows the text "Loading…".
- **A11Y-17 (out-of-scope absent):** Given home, listing, search and product pages, Then there are 0 elements with role button or link named /add to cart/i, /wishlist/i, /cart/i, 0 quantity spinbuttons, and 0 rating or "reviews" text.
- **A11Y-18 (no-JS baseline):** Given JavaScript disabled, When the user submits search, changes a filter checkbox and "Apply", picks a sort and presses the noscript "Sort" button, or follows Pagination, Then the correct results render (GET forms and links).

## 9. Notes for other roles
- Architect: confirm product route `/products/<slug>` vs intent's `/p/<slug>`; status enum from the server (`in_stock`/`low_stock`/`out_of_stock`) on both variant and product (product = best of its active variants); "From" price rule (lowest active in-stock variant, else lowest); price presets/bounds (hard-coded designer defaults vs derived from data, principle 1); whether prices are tax-inclusive (drives "Inclusive of all taxes"); variant ↔ image link (optional column); `?variant=` uses SKU (or variant id if SKUs may contain unsafe characters); page size 24; search min 2 characters, max 100.
- Tester: fixture coverage list in §8 header; use the accessible names in §2 and §8 as locators; A11Y-17 covers the mockup elements in §0.
- Builder: "Shop Products" nav item becomes a live link; Offerings cards for Kits/Prohithar keep a Badge and no button.

---

# Part C — Test strategy (tester)
Inputs: intent.md, spec-architect.md (AC-1…34), spec-designer.md (A11Y-1…18), 01 helpers (`supabase/tests/00_helpers.test.sql`, `tests/fixtures/{users,growth-guard,admin-client}.ts`, `e2e/helpers/*`, `tests/unit/ci/{smoke-tags,workflows}.test.ts`).
Assumption: product route is **`/products/<slug>`** (orchestrator resolution); every `/p/` in Part A reads as `/products/`. No code or tests are written in this stage.

## 1. Levels and tags
U = Vitest unit (`tests/unit/**`, node/jsdom) · DB = pgTAP (`supabase/tests/1x_*.test.sql`, one rolled-back txn per file, ephemeral only) · DBM = multi-connection Vitest (`tests/db/**`, new `vitest.db.config.ts`, ephemeral only) · E = Playwright (360 + 1280 projects) · P = perf (`tests/perf/**`, ephemeral volume stack only) · CI = workflow assertion in `tests/unit/ci/workflows.test.ts`.
Tags (01 rules, enforced by `smoke-tags.test.ts`): `@smoke` read-only, prod-safe · `@writes` writes rows, ephemeral only · `@local-only` needs exclusive stack. pgTAP, DBM and P never run hosted (no hosted target exists for them), so "hosted-safe" for them is n/a by construction. All storefront E tests are read-only against the fixture catalogue, so they are hosted-safe and run in `e2e-hosted` (dev/staging); the subset tagged `@smoke` also runs on prod.

## 2. Traceability (every id; regression = stays in the suite forever, all "y")
| Id | Level | Planned test file(s) | Hosted-safe / tag |
|---|---|---|---|
| AC-1 rail | DB, E | `14_catalogue_read.test.sql`; `e2e/catalogue/home.spec.ts` | E y `@smoke` |
| AC-2 featured | U, DB, E | `tests/unit/catalogue/money.test.ts`; 14; `home.spec.ts` | E y `@smoke` |
| AC-3 scope/count | DB, E | 14; `e2e/catalogue/listing.spec.ts` | y `@smoke` |
| AC-4 filters/URL | U, DB, E | `tests/unit/catalogue/search-params.test.ts`; 14; `listing.spec.ts` | y |
| AC-5 sort + stable paging | DB, E | 14 (walk all pages, each id once, OOS last per sort); `listing.spec.ts` | y |
| AC-6 page beyond / bad params | U, E | `search-params.test.ts`; `listing.spec.ts` | y |
| AC-7 category 404 | E | `listing.spec.ts` (unknown, inactive `seasonal`) | y `@smoke` |
| AC-8 search matching | DB, E | `15_catalogue_search.test.sql` (5 anchors); `e2e/catalogue/search.spec.ts` | y `@smoke` (1 anchor) |
| AC-9 safe input | U, DB, E | `tests/unit/validation/catalogue.test.ts`; 15; `search.spec.ts` | y |
| AC-10 product content | U, E | `tests/unit/server/catalogue-service.test.ts` (fake Db, default variant); `e2e/catalogue/product.spec.ts` | y `@smoke` |
| AC-11 variant switch | E | `product.spec.ts` (history length unchanged) | y |
| AC-12 product 404 | DB, E | 14; `product.spec.ts` (`fx-inactive-product`, `fx-no-active-variant`, `fx-hidden-seasonal`) | y `@smoke` |
| AC-13 stock rule, no numbers | DB, U, E | 14 (boundaries 0 / =threshold / threshold+1); service test (DTO keys); `e2e/catalogue/no-stock-leak.spec.ts` (HTML + API JSON scan) | y `@smoke` |
| AC-14 API shapes/cache | U, E | `tests/unit/api/catalogue-routes.test.ts`; `e2e/api/catalogue.spec.ts` | y `@smoke` |
| AC-15 API 400/404/405 | U, E | `tests/unit/validation/catalogue.test.ts`; routes test; `e2e/api/catalogue.spec.ts` | y (405 probes send no body; GET-only route writes nothing) |
| AC-16 constraints | DB | `10_catalogue_schema.test.sql` | n/a |
| AC-17 inventory row | DB | `10_catalogue_schema.test.sql` | n/a |
| AC-18 stock via functions | DB | `11_inventory_guards.test.sql` | n/a |
| AC-19 ledger append-only | DB | `11_inventory_guards.test.sql` (incl. postgres, truncate) | n/a |
| AC-20 ledger reconciles | DB, DBM | 11 (scripted sequence); `tests/db/stock-concurrency.test.ts` (after runs) | n/a `@writes` |
| AC-21 receive_stock | DB | `12_stock_functions.test.sql` (7 principals + service_role, bounds 0/1/100000/100001, reason 2/3/200/201) | n/a |
| AC-22 reserve all-or-nothing | DB | 12 (detail lists short ids; levels and ledger unchanged) | n/a |
| AC-23 concurrency | DBM | `tests/db/stock-concurrency.test.ts` (§3) | n/a `@writes` |
| AC-24 release_stock | DB | 12 | n/a |
| AC-25 idempotency | DB, DBM | 12 (replay, conflict); DBM same key from 2 connections in parallel → 1 movement | n/a `@writes` |
| AC-26 grants | DB | `13_catalogue_rls_matrix.test.sql` | n/a |
| AC-27 RLS matrix | DB | `13_catalogue_rls_matrix.test.sql` (§4) | n/a |
| AC-28 storage bucket | DB, CI | `16_catalogue_storage.test.sql` (skips with diag if `storage` schema absent); hosted-checks bucket probe | DB n/a; hosted read-only |
| AC-29 fixture seed | DB, DBM | `17_fixture_contract.test.sql` (§5 contract, drift = 0); `tests/db/seed-idempotency.test.ts` (re-run → 0 rows, 0 movements) | n/a `@writes` |
| AC-30 volume seed | U, P | `tests/unit/scripts/seed-volume.test.ts` (host refusal, exit 1, no connect); `tests/perf/volume-seed.test.ts` (≥5 000 variants, < 60 s) | n/a |
| AC-31 speed | P, CI | `tests/perf/catalogue-speed.test.ts` (§6); workflows test asserts perf job + path filter | n/a |
| AC-32 zero growth | U, E | `tests/unit/fixtures/growth-guard.test.ts` (six tables in `GUARDED_TABLES`); existing teardown guard | y (is the guard) |
| AC-33 hosted checks | CI | `workflows.test.ts` asserts hosted-checks steps: API p95 > 800 ms fails, bucket exists, drift read-only | y (read-only) |
| AC-34 360 journey | E | `e2e/catalogue/journey.spec.ts` | y |
| A11Y-1 axe 0 violations | E | `e2e/a11y/catalogue-axe.spec.ts` (all listed states, both widths, drawer open) | y `@smoke` (home, /shop, product) |
| A11Y-2 no h-scroll | E | `e2e/a11y/catalogue-layout.spec.ts` (+ rail/thumbs overflow inside own box) | y `@smoke` |
| A11Y-3 keyboard journey | E | `e2e/a11y/catalogue-keyboard.spec.ts` | y |
| A11Y-4 drawer focus | E | `e2e/a11y/catalogue-drawer.spec.ts` (360 only) | y |
| A11Y-5 labels/groups | U, E | `tests/unit/components/catalogue/*.test.tsx`; `e2e/a11y/catalogue-labels.spec.ts` | y |
| A11Y-6 announcements | E | `catalogue-labels.spec.ts` (status region text, focus kept) | y |
| A11Y-7 variant radios | U, E | `VariantSelector.test.tsx`; `product.spec.ts` | y |
| A11Y-8 stock as text | U, E | `StockBadge.test.tsx`; `no-stock-leak.spec.ts` | y `@smoke` |
| A11Y-9 price semantics | U | `PriceTag.test.tsx`, `money.test.ts` (en-IN grouping, ₹49.50) | n/a |
| A11Y-10 gallery | U, E | `Gallery.test.tsx`; `e2e/a11y/catalogue-gallery.spec.ts` | y |
| A11Y-11 card single link | U, E | `ProductCard.test.tsx`; axe/labels spec | y |
| A11Y-12 pagination/breadcrumb | U, E | `Pagination.test.tsx`, `Breadcrumbs.test.tsx`; `listing.spec.ts` | y |
| A11Y-13 search a11y | E | `search.spec.ts` (`kuthu vilaku`, `lang="ta"`) | y |
| A11Y-14 targets ≥ 44 px | E | `catalogue-layout.spec.ts` (boundingBox per control, 360) | y |
| A11Y-15 headings/titles | E | `e2e/a11y/catalogue-landmarks.spec.ts` | y `@smoke` |
| A11Y-16 reduced motion | E | `e2e/a11y/catalogue-motion.spec.ts` | y |
| A11Y-17 out-of-scope absent | E | `e2e/catalogue/out-of-scope.spec.ts` (home, listing, search, product; header too) | y `@smoke` |
| A11Y-18 no-JS baseline | E | `e2e/catalogue/no-js.spec.ts` (`javaScriptEnabled: false`) | y |
Expectations come from the fixture contract (Part A §6.1) and are copied literally into `tests/fixtures/catalogue.ts`, never imported from `src/` (same rule as 01's role matrix).

## 3. Concurrency design (AC-23, AC-25, AC-20) — `tests/db/stock-concurrency.test.ts`, `@writes`
- Runs only via `npm run test:db` after pgTAP; refuses to start unless `DB_URL` host is `127.0.0.1`/`localhost` (same guard as the volume seed), so it can never touch a hosted DB.
- Setup as postgres on its own connection: create a throwaway category/product/variant with unique `tst-cc-<runid>` slug/SKU (never fixture rows), `private.receive_stock_core` to on_hand 7.
- Fan-out: a `pg.Pool` of 20 **distinct** connections (`max: 20`), each `set role service_role`; all 20 await a shared barrier (each opens `begin`, then a `Promise` gate released together) before calling `reserve_stock` 1 unit, so the calls overlap on the row lock rather than run in order. Assert: 7 fulfilled, 13 rejected with `INSUFFICIENT_STOCK` (by message/hint code, not just "any error"), final reserved = 7, on_hand = 7, 7 `reserve` movements for the variant, `stock_ledger_drift()` = 0 rows.
- Deadlock: two connections × 50 iterations of two-line reserve+release on variants A,B in opposite order; assert no `40P01`, all succeed, drift = 0.
- Idempotency race: 2 connections, same key, same lines, released together → one movement, one `replayed = true`.
- Repeat the 20-way case 5× per run to catch luck; record timings in `test-results/db/concurrency.json`. Teardown is unnecessary (stack is ephemeral) but rows are uniquely named so reruns on a local stack never collide.
- Negative control (written first, red for the right reason): before migration 2 exists the test fails on "function reserve_stock does not exist"; the reference implementation without `for update` must make it fail with reserved > 7 or a CHECK violation.

## 4. RLS matrix approach (AC-26, AC-27)
- Matrix copied literally from Part A §2.1 into a pgTAP data table (`tests.catalogue_matrix(object, op, principal, expect)`) in `13_…`; principals: anon, customer, SA, IO, FO, PC, PR, service_role via `tests.as()` and `tests.create_user()` from 00_helpers.
- One generated assertion per cell: select → expected visible count (vis vs all, using one inactive row per table created in the file) ; insert/update/delete → `throws_ok 42501` or `tests.row_count() = 0`; truncate on ledger; execute on each function (`has_function_privilege` plus a real call). Plan count = cells, so a missing cell fails the plan.
- Definer read functions (`catalogue_*`) called as every principal with inactive category, inactive product, inactive variant, inactive image and product-with-no-active-variant present → none returned; result rows contain no `on_hand/reserved/available/low_stock_threshold` keys.
- `private` schema: `has_schema_privilege(role,'private','usage')` false for anon/authenticated/service_role.

## 5. Fixtures: fixed catalogue vs volume seed, and zero growth
- **Fixture catalogue** (`supabase/seed.sql`, builder-owned rows; contract in Part A §6.1): read-only target of every E test, locally, in CI and (after Raja's OK and the one-time seed) on dev/staging. Placeholder SVGs committed under `public/catalogue-placeholders/`, so no test touches Storage. `tests/fixtures/catalogue.ts` holds the expected slugs, SKUs, prices, statuses and counts.
- Tester requests these contract additions (designer §8 needs them; Part A §6.1 lacks them): one **empty** visible category; one product with **no images**; Kuthu Vilakku with **4** images (A11Y-10 says 4, §6.1 says 3) or A11Y-10 changed to 3; a fixture whose name `kuthu vilaku` (designer typo) and `kutu vilakku` (architect typo) both match; a low-stock variant at exactly `available = threshold` and one at `threshold + 1`.
- pgTAP files build their own rows with `tst-` slugs/SKUs and assert relative counts, so they pass with or without seed.sql loaded.
- **Volume seed** (`supabase/perf/volume-seed.sql`): perf job only, ephemeral stack, host-guarded; never in e2e or hosted runs.
- **Zero growth:** hosted runs execute only E tests without `@writes|@local-mail|@local-only`; none of them call write APIs (catalogue API is GET-only in 02). `GUARDED_TABLES` gains the six tables; teardown fails on any growth. DBM, pgTAP and P are absent from `regression.yml` hosted jobs; `workflows.test.ts` asserts that.

## 6. Performance measurement and evidence (AC-31, AC-33)
- `tests/perf/catalogue-speed.test.ts` (tester-owned, so the 300 ms gate cannot be loosened by the builder): against `next start` on the volume stack, for each of the 7 targets: 5 warm-ups, 50 sequential timed requests, server time = `Server-Timing` total if present else TTFB from `undici` timings; p95 = nearest-rank. Fails if any p95 > 300 ms.
- Targets use volume slugs/SKUs chosen deterministically (`setseed(0.42)`), plus a typo query from the word list.
- Output `test-results/perf/perf.json` {target, n, p50, p95, max, commit, runner} + `explain-analyze.txt` (informational, from `scripts/perf-catalogue.ts`), uploaded 90 days; `regression:summary` adds a perf row.
- Hosted (AC-33): 20 GETs of `/api/v1/catalogue/products` on dev fixture catalogue, p95 recorded, fail > 800 ms; no writes.

## 7. Gaps and ambiguities
1. `vitest.config.ts` node project includes `tests/**/*.test.ts`, so `tests/db/**` and `tests/perf/**` would run under `npm run test` without a DB: builder must exclude them there and include them only in `vitest.db.config.ts` / a perf config.
2. Perf gate ownership: Part A puts measurement in `scripts/perf-catalogue.ts` (builder). Tester proposes the gate lives in `tests/perf/` (above); the script only seeds/prints explain.
3. AC-28 MIME/size limits: unverifiable in the db-only stack; covered only by the hosted bucket probe (read-only config check, not an upload).
4. "Server time" for HTML pages is not defined; propose `Server-Timing` header from the page (builder) or TTFB with that caveat.
5. Error states (catalogue query fails) need a fault-injection seam: propose a test-only env flag is NOT acceptable in prod builds; use unit tests with the fake Db for error-boundary copy and skip E for these states.
6. AC-29 says the CI e2e stack loads seed; confirm the CI **db** job also runs it (needed for `17_fixture_contract`), else that file runs in the e2e job via psql.
7. Variant ↔ image link (designer §5) has no column in Part A: tests assume gallery unchanged on variant switch.
8. Tax-inclusive line: no decision; tests assert neither presence nor absence until decided.

## 8. Conflicts between Part A (architect) and Part B (designer)
| Topic | Architect | Designer | Tester needs one answer |
|---|---|---|---|
| Product route | `/p/<slug>` | `/products/<slug>` | assumed `/products/` |
| Search route | header form `action="/shop"`, `/shop?q=` (AC-31) | `/search?q=` with own landing state | route + landing state |
| In-stock URL param | `stock=1` | `in_stock=1` | name |
| Category filter | single `category` (Zod), facet = link to `/shop/<slug>` | repeatable `category` checkboxes | single vs multi |
| Page beyond last | 200 + empty state + link to page 1 (AC-6) | render last page | behaviour |
| `q` max | 80 (API 400) | 100, capped | limit; hint copy "2 characters" vs "2 letters" |
| Card price | lowest active variant (any stock) | lowest in-stock variant, else lowest | rule |
| Default variant | first in-stock by sort_order, else low, else first | lowest-priced in-stock | rule |
| Home section | "featured": is_featured first, then newest | "New arrivals": newest, in-stock first, link `?sort=newest` | rule + title |
| Breadcrumb label | Home › Shop › Category | Home › Shop Products › Category | text |
| Axe threshold | no serious/critical (AC-34) | 0 violations (A11Y-1) | tester applies the stricter (0) |
| Price filter UI | min/max only | presets "Under ₹100"… hard-coded | presets from data (principle 1)? |
| Drawer breakpoint | modal below 640 px (NFR) | drawer below 1024 px | breakpoint |
| Kuthu Vilakku images | 3 | 4 (A11Y-10) | count |
