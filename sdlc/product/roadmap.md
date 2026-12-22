# Roadmap: Sannidhi
Updated: 2026-12-21 · Architecture lock: 02-catalogue-inventory · Schema lock: 02-catalogue-inventory

| # | Feature slug | One-line intent | Product metric | Depends on | Touches (entities / screens / shared code) | Arch change? | Batch | Release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 01 | walking-skeleton | Next.js + Supabase scaffold, brand, sign-in (email; phone OTP deferred), staff roles + RLS, admin shell, CI + regression workflow + evidence, deployed to dev | — | — | auth, profiles, staff_roles, audit_log, layout, CI | yes | — | R1 | shipped (PR 1, 2026-12-21) |
| 02 | catalogue-inventory | Categories, products, variants, images, inventory with no-oversell reserve function, stock ledger; storefront home, listing, search, filters, product page | Orders/week | 01 | categories, products, product_variants, inventory_levels, stock_movements, storefront pages | yes (schema) | — | R1 | in-progress |
| 03 | admin-catalogue | Admin CRUD for categories, products, variants, images and prices; stock receive/adjust with reason; low-stock list; bulk price update | Fulfilment accuracy | 02 | admin screens, same tables as 02 | no | — | R1 | planned |
| 04 | poojas-kits | Poojas, kits, tiers, both pricing modes (fixed / calculated ± discount), components, margin check, kit availability, admin kit CRUD | Kit share of orders | 02, 03 | poojas, kits, kit_tiers, kit_tier_components, admin | yes (schema) | — | R2 | planned |
| 05 | cart-checkout-payments | Cart, reservations with expiry, Razorpay test mode, webhook idempotency, order confirmation | Orders/week | 02, 04 | carts, orders, payments | yes (schema) | — | R2 | blocked on decisions (COD, pincodes) |
| 06 | priest-booking | Priests, expertise, areas, availability, request + hold, confirm/decline, refund or offer another priest | Bookings confirmed | 01, 05 | priests, bookings, booking_offers | yes (schema) | — | R3 | blocked on decisions (advance, hold expiry) |
| 07 | accounts-fulfilment | My orders, tracking, reorder, my bookings, cancel/reschedule; admin pack, dispatch, returns; SMS | Fulfilment accuracy | 05, 06 | orders, shipments, account screens | no | — | R3 | planned |
| 08 | launch-hardening | SEO, sitemaps, image optimisation, accessibility pass, backup drill, security review, live keys | — | all | cross-cutting | no | — | R3 | planned |

Later: wishlist, ratings, WhatsApp, Tamil UI.

## Releases
Every release passes the Release & regression policy (architecture.md). Records and evidence live in sdlc/releases/.
- R1 — Catalogue live (browse only, no checkout): 01, 02, 03 · Status: planned
- R2 — Shop and kits: 04, 05 · Status: planned
- R3 — Priests and full launch: 06, 07, 08 · Status: planned

## Batches
Checkpoint 2026-12-21 (after 01 shipped): 02 → 03 → 04 form a dependency chain (03 edits 02's tables, 04 needs both); 05 and 06 are blocked on decisions. No safe parallel batch, so features run in sequence: 02, then 03.
