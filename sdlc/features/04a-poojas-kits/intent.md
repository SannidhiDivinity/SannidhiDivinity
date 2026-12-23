# Intent: Poojas and ready-made kits (04a)
Author: Claude (planner) for Raja · Status: approved (Raja, 2026-12-23, Q1–Q4 option (a)) · Date: 2026-12-23
Roadmap item: 04 poojas-kits, proposed split into 04a (this) and 04b (customise and build your own) · Release: R2 · Moves product metric: share of orders that include a kit.
Needs: schema lock and architecture lock, both free on the roadmap [Certain]. Depends on 02 and 03a, both shipped [Certain].

## Problem
A family preparing for a pooja has to know the full item list, visit several shops and guess quantities. The shop sells single products only: "Pooja Kits" and "Poojas" are "Coming soon" labels in the menu, and `/admin/kits` is a placeholder [Certain: `nav-items.ts`, `admin/kits/page.tsx`]. Raja also has no way to define a kit, price it, or see that a product price change has made a kit's price wrong.

## Things to know before approving
1. **The "margin check" in the build plan cannot show profit.** The build plan compares a kit's fixed price with the total selling price of its items. The database holds selling price and MRP but no purchase cost [Certain]. So the check can show how much discount a kit gives, not whether it loses money. This intent calls it a **price check** (Q2).
2. **A kit sold at one price may carry more GST.** Items sold together for a single price, when not naturally bundled, are a "mixed supply" taxed at the highest rate of any item in it (CGST Act s. 2(74) and 8(b)) [Likely; secondary sources 1, 2]. One of these sources lists kumkum and fresh flowers as nil and camphor at 18%, so one camphor pack could put 18% on the whole kit [Uncertain; single secondary source 2]. This affects the invoice (05), not 04a. 04a keeps each item's share of the kit price so 05 can go either way. **Raja should ask an accountant before real kit prices are set.**
3. **The whole of 04 is more than two weeks of work** [Likely]. It covers two sets of admin screens, the storefront, two pricing modes, customising and a kit builder. Until the cart (05) exists, a customised kit can be neither saved nor bought. Hence the split (Q1).
4. **Real kit recipes must come from Raja or a priest.** Claude builds with invented fixtures and will not decide what a Varalakshmi kit must contain.

## Proposed outcome
**Admin (store_admin only, as `permissions.ts` already sets for kits), working at 360 px:**
- **Poojas:** create, edit, activate and deactivate. Name (English, Tamil), type (for example Homam, Vratam, House pooja; the list is admin-managed), description, image, sort order.
- **Kits:** name, description and image, linked to a pooja or to none. Each kit has one or more **tiers** (for example Basic, Standard, Complete) with a default tier and an optional "Popular" label.
- **Recipe per tier:** product variants with quantities. Each is either **included** (part of the price) or an **optional extra** (shown with its own price, not part of the tier price).
- **Price per tier**, chosen by admin (Raja 2026-12-20):
  - *Fixed:* admin types the price.
  - *Calculated:* current item prices × quantities, less an optional % or ₹ discount. It follows product price changes automatically.
- **Price check:** kit price beside the items total, on every tier and as a list of tiers needing attention.
- New kits start inactive. Changes to recipes and prices are recorded in the audit log.

**Storefront:**
- Pooja list with type filter, pooja page with its kits, kit list, and kit page with tiers, contents, price, saving against buying the items separately, and In stock / Low stock / Out of stock. No stock numbers are shown.
- "Popular Pooja Kits" on the home page. Kit and pooja menu links appear only once an active kit or pooja exists, so merging 04a cannot put empty pages into R1.
- No "Add to cart": that arrives with 05, as for products today.

## Rules
- A kit never holds stock. Availability = the lowest, across included items, of available stock ÷ quantity needed, rounded down. It is calculated in Postgres.
- If an included item is out of stock or switched off, the tier shows as out of stock. Nothing is substituted silently. Deactivating a product that is in an active kit is allowed, with a warning that names the kits.
- All kit price maths happens once, in Postgres, in integer paise. Calculated prices round to whole rupees, half up (the 03b rule).
- A kit's fixed price cannot be saved above the total MRP of its included items. If later product edits cause that, the tier is flagged; the product edit is not blocked.
- At most 40 lines per tier, because the stock reservation function accepts at most 50 lines per call [Certain: `private.parse_stock_lines`]. A cart with several kits can still exceed 50, which 05 must solve.

## Users & systems affected
store_admin (all of the above); customers and guests (browse). Other staff roles get no access to kit administration. New tables for poojas, pooja types, kits, tiers and tier items; new public read functions; the home page and menu; a warning on the 03a product and variant screens. 06 (priest booking) will reuse poojas.

## Success metrics (measurable)
1. **Price correctness:** in both modes, 100% of test cases match hand-calculated values, including rounding and discounts. After a product price change, a calculated tier shows the new price within the existing 60 s cache.
2. **Availability correctness:** equals a direct query of the rule on seeded data, including reserved stock, zero stock, inactive items and quantities above 1.
3. **Price check:** every tier above the MRP total, above the items total, or discounted beyond the set limit appears in the list, and no other tier does.
4. **Access:** every role × screen × action is tested. Anonymous users cannot read raw kit tables, stock counts or staff IDs.
5. **Task time (manual, on dev):** a store admin creates a three-tier, 15-item kit in 10 minutes or less. On a 360 px phone, a customer gets from home to a kit's contents and price in 3 taps or fewer.
6. **Speed and no regression:** kit list and kit page queries ≤ 300 ms p95 on the throwaway performance database. All existing tests pass; any change to an approved test goes to Raja first.

The business metric (share of orders with a kit) cannot be measured until orders exist in 05 [Certain].

## Constraints
Principles 1–5; explicit database grants; rows deactivated, never deleted; Tamil fields from day one; WCAG 2.2 AA at 360 px; invented fixtures only; write tests on ephemeral databases only. Any dev migration needs Raja's OK. Size: about 2 weeks. If it runs over, the home page rail and pooja type filter go first.

## Behaviour that must not change
Product pages, search and prices; stock functions and their signatures; the 03a and 03b admin flows, apart from the new kit warning; raw catalogue tables stay staff-only.

## Out of scope
- **04b:** customer adds or removes items and changes quantities; min/max limits; credit for removed items; build your own kit.
- **05:** cart, checkout, reservation, GST and invoices, price freezing on order lines.
- **Later:** saved kits and reorder (PRD KIT-09, P1); festival collections (KIT-10, P1); pre-packed kits with their own stock (sell these as a normal product today); purchase costs, unless chosen in Q2; pooja duration (06); kits in search results; ratings and wishlist.

## Open questions for Raja (answered 2026-12-23: option (a), the recommendation, for Q1–Q4)
1. **Split feature 04?**
   (a) 04a now (ready-made kits), then 04b (customise, build your own) alongside or just after the cart in 05; (b) everything in 04.
   **Recommend (a).** Ready-made kits are usable sooner, and customising is designed together with the cart that must store it. *Downside:* the PRD ranks customising as P0, so R2 must not ship without 04b.
2. **What should the price check compare against?**
   (a) Items' selling total and MRP, with a warning when the discount passes a limit admin sets (starting at 15%); (b) also a private purchase cost per variant, giving real profit.
   **Recommend (a) now.** (b) is the only true protection against loss, but it needs Raja to enter and maintain costs for every product. *Downside of (a):* a kit can pass the check and still lose money.
3. **When an included item is out of stock?**
   (a) The tier shows out of stock; (b) sell it without that item; (c) admin names a substitute.
   **Recommend (a).** It protects the "no missing item" target of ≥ 98%. *Downside:* one missing low-cost item stops the sale of the whole kit, so those items need higher low-stock alerts.
4. **How is an optional item treated?**
   (a) An extra with its own price, outside the tier price; (b) already in the tier price, removable by the customer.
   **Recommend (a).** The advertised price always matches what is in the box, and an out-of-stock extra does not block the kit. Letting customers remove included items is decided in 04b.

## Sources
1. [TaxGuru: mixed supply and the DOMS Industries ruling](https://taxguru.in/goods-and-service-tax/mixed-supply-gst-highest-tax-rate-rule-examples-doms-industries-ruling.html)
2. [TaxGarden: GST for pooja samagri shops](https://taxgarden.in/blog/income-tax-gst-for-pooja-samagri-shops-india-ay-2026-27)
3. PRD v1.0 sections 6 and 8, mockup v1, architecture and build plan (Pricing configuration, M4)
