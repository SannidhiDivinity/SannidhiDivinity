# Roadmap: Sannidhi
Updated: 2026-12-24 · Architecture lock: none · Schema lock: none

| # | Feature slug | One-line intent | Product metric | Depends on | Touches (entities / screens / shared code) | Arch change? | Batch | Release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 01 | walking-skeleton | Next.js + Supabase scaffold, brand, sign-in (email; phone OTP deferred), staff roles + RLS, admin shell, CI + regression workflow + evidence, deployed to dev | — | — | auth, profiles, staff_roles, audit_log, layout, CI | yes | — | R1 | shipped (PR 1, 2026-12-21) |
| 02 | catalogue-inventory | Categories, products, variants, images, inventory with no-oversell reserve function, stock ledger; storefront home, listing, search, filters, product page | Orders/week | 01 | categories, products, product_variants, inventory_levels, stock_movements, storefront pages | yes (schema) | — | R1 | shipped (PR 2, 2026-12-22) |
| 03a | admin-catalogue | Admin CRUD for categories, products, variants and images; single price edits; activation rules; catalogue audit entries; receive stock | Fulfilment accuracy | 02 | admin screens, same tables as 02, audit_log | yes (schema: audit triggers) | — | R1 | shipped (PR 6, 2026-12-22; on dev) |
| 03b | stock-ops-pricing | Stock adjust with fixed reasons, stock history view, low-stock list, bulk price update (all-or-nothing) | Fulfilment accuracy | 03a | stock_movements, inventory functions, admin screens | yes (schema) | — | R1 | shipped (PR 9, 2026-12-23; on dev) |
| 04a | poojas-kits | Poojas, ready-made kits, tiers, both pricing modes (fixed / calculated ± discount), recipes, price check, kit availability, admin kit CRUD, storefront kit and pooja pages | Kit share of orders | 02, 03a | pooja_types, poojas, kits, kit_tiers, kit_tier_components, store_settings, admin, home, menu | yes (schema) | — | R2 | shipped (PR 21, 2026-12-24; on dev, kit seed pending) |
| 04b | custom-kits | Customers customise a kit (add, remove, quantities within limits) and build their own | Kit share of orders | 04a, designed with 05 | kit_tier_components, carts, kit page | yes (schema) | — | R2 | planned (required before R2 ships) |
| 05 | cart-checkout-payments | Cart, reservations with expiry, Razorpay test mode, webhook idempotency, order confirmation | Orders/week | 02, 04a | carts, orders, payments | yes (schema) | — | R2 | planned (decisions made 2026-12-22: no COD, Chennai only, 15 min stock hold; pincode list open) |
| 06 | priest-booking | Priests, expertise, areas, availability, request + hold, confirm/decline, refund or offer another priest | Bookings confirmed | 01, 05 | priests, bookings, booking_offers | yes (schema) | — | R3 | planned (decisions made 2026-12-22: 25% advance, 24 h hold, full refund if alternative declined) |
| 07 | accounts-fulfilment | My orders, tracking, reorder, my bookings, cancel/reschedule; admin pack, dispatch, returns; email notifications (SMS later) | Fulfilment accuracy | 05, 06 | orders, shipments, account screens | no | — | R3 | planned |
| 08 | launch-hardening | SEO, sitemaps, image optimisation, accessibility pass, backup drill, security review, live keys | — | all | cross-cutting | no | — | R3 | planned |

Later: wishlist, ratings, SMS, WhatsApp, more delivery areas, Tamil UI.

## Releases
Every release passes the Release & regression policy (architecture.md). Records and evidence live in sdlc/releases/.
- R1 — Catalogue live (browse only, no checkout): 01, 02, 03a, 03b · Status: planned
- R2 — Shop and kits: 04a, 04b, 05 · Status: planned
- R3 — Priests and full launch: 06, 07, 08 · Status: planned

## Batches
Checkpoint 2026-12-21 (after 01 shipped): 02 → 03 → 04 form a dependency chain (03 edits 02's tables, 04 needs both); 05 and 06 are blocked on decisions. No safe parallel batch, so features run in sequence: 02, then 03.
Checkpoint 2026-12-22 (after 02 shipped): Raja approved splitting 03 into 03a then 03b (same tables and screens, so sequential). Explicit-grants hotfix shipped as PR 4.
Checkpoint 2026-12-22 (after 03a shipped): 03b edits the same stock tables and admin screens as 03a and 04 depends on 03a, so 03b runs alone. Raja approved the 03b intent; 03b holds both locks.
Checkpoint 2026-12-23 (after 03b shipped): R1 features 01, 02, 03a and 03b are all on main. Locks released. Before the R1 release: the 03a and 03b migrations go to dev with Raja's OK, then a dev regression run, then staging. Next feature: 04 poojas-kits (depends on 02 and 03a, both shipped).
Checkpoint 2026-12-23 (04 split): Raja approved splitting 04 into 04a (ready-made kits) and 04b (customise and build your own, alongside or just after 05's cart). 04a runs alone and holds both locks.
Checkpoint 2026-12-24 (after 04a shipped): PR 21 merged and its migration applied to dev with Raja's OK (apply run 51505133195). Locks released. Next feature: 05 cart-checkout-payments, with 04b designed alongside it; 05 still needs the Chennai pincode list.
