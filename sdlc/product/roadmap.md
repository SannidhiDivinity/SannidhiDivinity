# Roadmap: Sannidhi
Updated: 2026-12-24 · Architecture lock: 05a · Schema lock: 05a

| # | Feature slug | One-line intent | Product metric | Depends on | Touches (entities / screens / shared code) | Arch change? | Batch | Release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 01 | walking-skeleton | Next.js + Supabase scaffold, brand, sign-in (email; phone OTP deferred), staff roles + RLS, admin shell, CI + regression workflow + evidence, deployed to dev | — | — | auth, profiles, staff_roles, audit_log, layout, CI | yes | — | R1 | shipped (PR 1, 2026-12-21) |
| 02 | catalogue-inventory | Categories, products, variants, images, inventory with no-oversell reserve function, stock ledger; storefront home, listing, search, filters, product page | Orders/week | 01 | categories, products, product_variants, inventory_levels, stock_movements, storefront pages | yes (schema) | — | R1 | shipped (PR 2, 2026-12-22) |
| 03a | admin-catalogue | Admin CRUD for categories, products, variants and images; single price edits; activation rules; catalogue audit entries; receive stock | Fulfilment accuracy | 02 | admin screens, same tables as 02, audit_log | yes (schema: audit triggers) | — | R1 | shipped (PR 6, 2026-12-22; on dev) |
| 03b | stock-ops-pricing | Stock adjust with fixed reasons, stock history view, low-stock list, bulk price update (all-or-nothing) | Fulfilment accuracy | 03a | stock_movements, inventory functions, admin screens | yes (schema) | — | R1 | shipped (PR 9, 2026-12-23; on dev) |
| 04a | poojas-kits | Poojas, ready-made kits, tiers, both pricing modes (fixed / calculated ± discount), recipes, price check, kit availability, admin kit CRUD, storefront kit and pooja pages | Kit share of orders | 02, 03a | pooja_types, poojas, kits, kit_tiers, kit_tier_components, store_settings, admin, home, menu | yes (schema) | — | R2 | shipped (PR 21, 2026-12-24; on dev, kit seed pending) |
| 05a | cart | Cart for products and kits (guest and signed in), current prices and stock shown, delivery pincodes, delivery fee and free-delivery amount set by admin | Orders/week; kit share of orders | 02, 04a | carts, delivery areas, store_settings, header, product and kit pages, admin | yes (schema) | — | R2 | in-progress (intent approved 2026-12-24) |
| 04b | custom-kits | Customers customise a kit (add, remove, quantities within limits) and build their own | Kit share of orders | 04a, 05a | kit_tier_components, carts, kit page | yes (schema) | — | R2 | planned (after 05a, before 05b; required before R2 ships) |
| 05b | checkout-payments | Addresses, checkout, 15 min stock hold with expiry, orders, Razorpay test mode, verified and idempotent webhooks, late-payment handling, order confirmation, read-only admin orders | Orders/week | 05a, 04b | addresses, orders, payments, stock reservations, admin orders | yes (schema) | — | R2 | planned (intent approved with 05a; pincode list and Razorpay test account open) |
| 06 | priest-booking | Priests, expertise, areas, availability, request + hold, confirm/decline, refund or offer another priest | Bookings confirmed | 01, 05b | priests, bookings, booking_offers | yes (schema) | — | R3 | planned (decisions made 2026-12-22: 25% advance, 24 h hold, full refund if alternative declined) |
| 07a | order-handling | Admin pack, dispatch, cancel and refund; order emails; customer order page | Fulfilment accuracy | 05b | orders, shipments, admin orders, email | yes (schema) | — | R2 | planned |
| 07b | accounts-returns | My orders, reorder, returns; my bookings, cancel/reschedule; booking emails (SMS later) | Fulfilment accuracy | 06, 07a | account screens, returns, bookings | no | — | R3 | planned |
| 08a | go-live | Live Razorpay keys, security review, backup drill, policy pages (refund, delivery, privacy, complaints), own email sender, GST on invoices once the accountant answers | — | 05b, 07a | cross-cutting | no | — | R2 | planned (GST answer open) |
| 08b | launch-hardening | SEO, sitemaps, image optimisation, accessibility pass | — | all | cross-cutting | no | — | R3 | planned |

Later: wishlist, ratings, SMS, WhatsApp, more delivery areas, Tamil UI.

## Releases
Every release passes the Release & regression policy (architecture.md). Records and evidence live in sdlc/releases/.
- R1 — Catalogue live (browse only, no checkout): 01, 02, 03a, 03b · Status: planned
- R2 — Shop and kits, open for real orders: 04a, 05a, 04b, 05b, 07a, 08a · Status: planned
- R3 — Priests and full launch: 06, 07b, 08b · Status: planned

## Batches
Checkpoint 2026-12-21 (after 01 shipped): 02 → 03 → 04 form a dependency chain (03 edits 02's tables, 04 needs both); 05 and 06 are blocked on decisions. No safe parallel batch, so features run in sequence: 02, then 03.
Checkpoint 2026-12-22 (after 02 shipped): Raja approved splitting 03 into 03a then 03b (same tables and screens, so sequential). Explicit-grants hotfix shipped as PR 4.
Checkpoint 2026-12-22 (after 03a shipped): 03b edits the same stock tables and admin screens as 03a and 04 depends on 03a, so 03b runs alone. Raja approved the 03b intent; 03b holds both locks.
Checkpoint 2026-12-23 (after 03b shipped): R1 features 01, 02, 03a and 03b are all on main. Locks released. Before the R1 release: the 03a and 03b migrations go to dev with Raja's OK, then a dev regression run, then staging. Next feature: 04 poojas-kits (depends on 02 and 03a, both shipped).
Checkpoint 2026-12-23 (04 split): Raja approved splitting 04 into 04a (ready-made kits) and 04b (customise and build your own, alongside or just after 05's cart). 04a runs alone and holds both locks.
Checkpoint 2026-12-24 (after 04a shipped): PR 21 merged and its migration applied to dev with Raja's OK (apply run 51505133195). Locks released. Next feature: 05 cart-checkout-payments, with 04b designed alongside it; 05 still needs the Chennai pincode list.
Checkpoint 2026-12-24 (05 split): Raja approved the 05 intent and split it: 05a cart, then 04b custom kits, then 05b checkout and payments, so checkout is built once for every kind of kit. Order handling (07a) and go-live work (08a) move into R2, so R2 can take real orders before priest booking. 05a holds both locks. All of these share tables or screens, so they run in sequence.
