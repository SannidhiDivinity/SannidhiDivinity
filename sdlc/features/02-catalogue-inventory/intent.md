# Intent: Catalogue and inventory
Author: Claude (planner) for Raja · Status: approved (Raja, 2026-12-21; all four recommendations accepted) · Date: 2026-12-21
Roadmap item: 02-catalogue-inventory · Release: R1 · Moves product metric: Orders per week (a customer can only order what they can find)

## Problem
Sannidhi has a branded shell and sign-in (01), but nothing to buy or browse. PRD SHOP-01..03 (browse catalogue and categories, search/filter/sort, product detail with variants) are P0, and every later feature needs a trusted product and stock model first: kits are recipes of variants (04), checkout reserves stock (05), fulfilment consumes it (07). Today a family still has to visit several shops to see what exists and what it costs. If stock rules are not enforced in Postgres from the first table, every later feature inherits oversell risk (principle 2).

## Proposed outcome
**Data (Postgres, RLS on every table, money in paise):**
- `categories`: tree (parent_id), slug, English name, optional Tamil name, image, sort order, is_active.
- `products`: category, slug, name (+ optional Tamil name), description, specifications (e.g. material, height, weight), is_active.
- `product_variants`: SKU (unique), label (e.g. "100 g", "12 inch"), price_paise, mrp_paise (CHECK price ≤ MRP; discount % derived, never stored), weight_grams, low-stock threshold, is_active.
- `product_images`: files in a public Supabase Storage bucket, ordered, alt text required; writes staff-only.
- `inventory_levels`: one row per variant, on_hand and reserved with CHECK (reserved ≤ on_hand AND reserved ≥ 0).
- `stock_movements`: append-only ledger; every change to on_hand or reserved writes one row (type, quantity, reason, actor, reference).
- Database functions: `reserve_stock` / `release_stock` (row lock, all-or-nothing across lines, refuses rather than oversells) and a staff-only `receive_stock` used by the seed. Not callable by customers; 05 (checkout) is the first caller.
- Public read access only to active categories/products/variants and to a derived stock status (in stock / low stock / out of stock), not to raw stock numbers.

**Storefront (read-only, 360 px first, per ui-reference.md):**
- Home: "Shop by Category" rail (round tiles, scrolls inside its own container) and a featured/new products section replacing the "coming soon" placeholder. Header search goes live.
- Listing `/shop` and `/shop/<category>`: breadcrumb, title with product count, filters (category incl. sub-categories with counts, price range, in stock only), sort (popularity placeholder = admin sort order, price low→high / high→low, newest), pagination; filters and page live in the URL so results are shareable and back-button safe. Below 640 px filters open in a drawer.
- Search: by product name and SKU (English, plus Tamil name when present), tolerant of small typos; empty and no-result states suggest categories.
- Product page `/p/<slug>`: gallery with thumbnails (keyboard and swipe), name, variant selector, price with MRP strike-through and % off, description, specifications, stock status. No quantity, Add to cart, wishlist, ratings or delivery estimate yet.
- Loading, empty and error states for each screen; unknown or inactive slugs return 404.
- Public read endpoints under `/api/v1/catalogue/*` from the same domain services (reusable by a future native app).

**Data to show:** a fixture catalogue (≈ 8 categories from the mockup, ~40 products, ~80 variants, placeholder images, no real customer data) loaded by the seed for local/CI, and a volume seed (~5,000 variants) for the query-speed check.

## Users & systems affected
Customers and guests (browse, search, product page); store staff indirectly (data model they will edit in 03); Raja (approves the dev migration push and any catalogue import); Supabase Postgres + Storage; GitHub Actions (new DB, concurrency and e2e tests); the nightly drift/speed checks from 01.

## Success metrics (measurable)
1. Concurrency test: N parallel `reserve_stock` calls against a variant with stock S never leave reserved > on_hand; exactly min(N, S) succeed, and every success and release has a matching stock_movements row (DB suite, 100% pass, on ephemeral DB only, tagged @writes).
2. RLS tests: anonymous and customer users can read only active catalogue rows and cannot read raw stock, write any catalogue/inventory table or call the stock functions; each staff role is checked against each table (100% of role × table × operation pairs).
3. Listing, search and product page each return in ≤ 300 ms server time (p95) on the ~5,000-variant volume seed; nightly records the number.
4. e2e on a 360 px viewport: home → category → filter (price + in stock) → sort → page 2 → product → switch variant shows the right price and stock, with no horizontal scroll and no axe-core serious/critical violations.
5. Zero-growth: the hosted nightly run leaves every 02 table row count unchanged.

## Constraints
- Principles 1, 2, 4, 5: no hard-coded products, prices or thresholds; stock decided only in Postgres; prices stored per variant so checkout (05) can freeze them; Tamil names are optional data columns, English UI.
- This feature holds the architecture and schema locks; migrations only from this branch. Pushing them to the dev project needs Raja's explicit OK.
- Fixtures: invented products and .test users only; placeholder images we own or generate (no images copied from other stores).
- Data-writing tests (reserve/release, seed) run only on ephemeral databases; hosted runs read the fixed fixture catalogue.
- Size: estimated ~2 weeks. Cut line if it runs over: ship schema + stock functions + home rail + listing + product page as 02, and move typo-tolerant search and the volume/speed check into 03's first step. Not split up front because the screens are thin once the schema exists.

## Out of scope
Admin CRUD for categories, products, variants, images, prices; stock receive/adjust UI; low-stock list; bulk price update (all 03). Cart, Add to cart, quantity selector, reservation expiry, checkout (05). Kits, poojas, "Popular Pooja Kits", "Upcoming Festivals" (04+). Wishlist, ratings/reviews, related products, delivery estimate, offers page, pincode rules. Tamil UI and the language toggle. SEO sitemaps and image optimisation pass (08; basic page titles and `next/image` are in).

## Open questions (each with a recommendation)
1. **How do real products get in before 03?** Recommend: none. 02 ships with the fixture catalogue only (local, CI and, after Raja's OK, dev). Real products go in through 03's admin screens, which R1 needs anyway. If Raja wants an earlier start, a one-off CSV → SQL import script he runs, with no CSV committed.
2. **Build `reserve_stock`/`release_stock` now or in 05?** Recommend: build now, with the concurrency test, as the roadmap says. The CHECK constraint, ledger and lock pattern belong to the schema this feature locks, and 03's stock adjust and 04's kit availability rely on them. Reservation expiry and the checkout call stay in 05. Defer only if 02 runs over the 2-week estimate.
3. **Show out-of-stock products?** Recommend: yes, listed with an "Out of stock" badge and sorted after in-stock items; "In stock only" filter hides them. Customers see "In stock" / "Only a few left" (at or below the variant's low-stock threshold) / "Out of stock", never exact counts.
4. **Search approach?** Recommend: Postgres only (pg_trgm on name, Tamil name and SKU, plus prefix match), no external search service. Revisit if the catalogue passes ~20,000 variants or Tamil transliteration search is wanted.
