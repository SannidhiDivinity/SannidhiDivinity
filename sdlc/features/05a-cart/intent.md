# Intent: Cart, checkout and payments (05)
Author: Claude (planner) for Raja · Status: approved (Raja, 2026-12-24, Q1–Q4 option (a)) · Date: 2026-12-24
Roadmap item: 05 cart-checkout-payments, split into 05a (cart) and 05b (checkout and payments); this intent covers both · Release: R2 · Moves product metrics: orders per week; share of orders that include a kit.
Needs: schema lock and architecture lock, both free on the roadmap [Certain]. Depends on 02 and 04a, both shipped [Certain].

## Problem
Customers can browse products and kits but cannot buy anything [Certain: 04a shipped without "Add to cart"]. Families still have to visit shops, and none of the three product metrics can be measured until orders exist.

## Things to know before approving
1. **R2 as planned cannot trade.** After 05 the shop could take an order, but packing, dispatch, cancellation and order emails are in 07, and live Razorpay keys are in 08. Both are in R3 [Certain: roadmap]. Opening R2 to the public would mean either no real payments, or real payments with no tools to deliver or cancel the orders (Q4).
2. **A payment can succeed after the 15-minute hold has ended.** Razorpay says fewer than 0.5% of payments are authorised late, and refunds late ones that were not captured within 5 days [Certain: source 1]. Its checkout time limit is not exact either, because some browsers pause timers when the customer switches to another app [Certain: source 2]. So 05 must decide what happens to that money (Q3).
3. **05 is more than two weeks of work** [Likely]. It covers the cart, delivery areas, addresses, the stock hold, orders, payments and refunds. Customised kits (04b) must also fit in the cart before checkout is final (Q1).
4. **GST can wait for test mode, but not for real sales.** No product has a GST rate or HSN code today [Certain: migrations]. One source puts camphor at 18%, agarbatti at 5% and kumkum at nil, and says a single-price kit is taxed at its highest-rated item [Uncertain: single secondary source, 3]. 05 stores each item's share of a kit's price, so either treatment stays possible. Raja's accountant must answer before the first real order.
5. **This is the first feature to store customers' names, phone numbers and addresses.** The main duties of India's data protection law (notice, consent, security, erasure) start in May 2027 [Likely: law-firm summary, 4]. 05 collects only what delivery needs, and a privacy notice is needed before launch.

## Proposed outcome
**05a: cart**
- "Add to cart" on product and kit pages, with quantity and a kit's optional extras. A cart count shows in the header.
- Works without signing in. The cart is kept between visits and joins the account's cart at sign-in.
- The cart always shows current prices and stock status. It says plainly when a price changed or an item became unavailable, and never drops an item silently.
- Admin (store_admin) sets the delivery pincodes, the delivery fee and the free-delivery amount. Customers can check a pincode before checkout.

**05b: checkout and payments**
- Contact details, delivery address, and a final summary with the item total, delivery fee and amount to pay, "Inclusive of all taxes". Guest checkout is allowed, as the PRD asks; signed-in customers can save addresses.
- Pressing "Pay" rechecks price, stock and pincode on the server, freezes the prices, holds the stock for 15 minutes (admin can change this) and opens Razorpay in **test mode**.
- The order becomes paid only after the server verifies the payment with Razorpay, never on the browser's word.
- A failed payment can be retried while the hold lasts. When the hold ends unpaid, the stock is released automatically.
- An order confirmation page, reachable only by the buyer.
- A read-only admin order list and order page: items, address, payment status and history. Payments needing attention are flagged.

## Rules
- Adding to the cart holds no stock. Only pressing "Pay" does.
- One transaction reserves the whole cart, all or nothing. A kit is reserved as its items. Today's stock function accepts at most 50 different items per call [Certain: `private.parse_stock_lines`], while one kit tier can have 40 lines, so 05b must handle larger carts.
- Order status and payment status are separate, and every change is recorded.
- The same payment message arriving twice or out of order changes nothing the second time. A paid order never goes back to unpaid.
- A periodic check finds payments whose message never arrived.
- Paid stock stays reserved until dispatch, which is built in 07.
- The number of unpaid holds per customer is limited, so one person cannot block the shop's stock by repeatedly starting checkout.
- Later price or kit edits never change an existing order.

## Users & systems affected
Customers and guests (cart, checkout); store_admin (delivery settings, orders); fulfilment_operator (view orders). New tables for carts, addresses, delivery areas, orders, order lines, payments and payment messages. Product, kit and header screens change. New outside service: Razorpay, test keys only. 04b and 06 build on this.

## Success metrics (measurable)
1. **No overselling:** when 20 customers try at once to buy the last unit, exactly 1 order holds it. Stock always equals its history.
2. **Correct money:** in 100% of test cases, the order total equals the hand-calculated value and the amount sent to Razorpay, including kits, extras and the delivery fee.
3. **Payment safety:** forged, repeated, late and out-of-order payment messages never produce a wrongly paid order, a duplicate order or a lost payment. Every successful payment ends as a paid order or a full refund.
4. **Hold expiry:** unpaid stock is available again within 2 minutes of the hold ending.
5. **Access:** no customer or guest can open another person's cart, address or order. Every role × screen is tested.
6. **Ease (manual, on dev):** on a 360 px phone, a guest gets from a kit page to the confirmation page in 3 minutes or less.
7. **No regression:** all existing tests pass; any change to an approved test goes to Raja first.

## Constraints
Principles 1–5; online payment only; Chennai only; explicit database grants; WCAG 2.2 AA at 360 px. Invented customers and pincodes in tests; tests that write data run only on throwaway databases. Razorpay secret keys never reach the browser or the repository. Any dev migration and any Razorpay key setup needs Raja's OK. Size: about 2 weeks for each half [Likely].

## Behaviour that must not change
Browsing, search, prices and availability rules for products and kits; existing stock functions and the append-only stock history; admin catalogue, stock and kit screens; raw tables stay closed to the public.

## Out of scope
- **04b:** customising a kit or building your own. The cart is designed so 04b can add this.
- **07:** pack, dispatch, tracking, customer or admin cancellation, returns, order history and order emails (but see Q4).
- **Before real sales:** live keys, GST rates and invoices, and published refund, delivery, privacy and complaints pages.
- **Later:** coupons, gift notes, delivery slots, several delivery addresses per order, cash on delivery.

## Needed from Raja, not blocking the start
- **Chennai pincode list.** Built and tested with invented data. Until real pincodes are entered, checkout accepts no address.
- **Razorpay test account,** before 05b is tried on dev.
- **Accountant's answer on GST,** before real sales.

## Open questions for Raja (answered 2026-12-24: option (a), the recommendation, for Q1–Q4)
1. **How should 05 be split?**
   (a) 05a cart, then 04b custom kits, then 05b checkout and payments; (b) all of 05, then 04b.
   **Recommend (a).** Checkout is built once, after every kind of kit is in the cart, and each part stays reviewable. *Downside:* the first test payment comes about two weeks later [Likely].
2. **How is delivery charged?**
   (a) One flat fee, free above an order amount; (b) a different fee per pincode group; (c) always free.
   **Recommend (a).** It matches the mockup ("Free shipping on orders above ₹999"), and admin sets both amounts. *Downside:* far pincodes cost more to serve than the fee collects.
3. **What if payment arrives after the hold ended?**
   (a) Accept the order if everything is still in stock, otherwise refund in full automatically; (b) always refund.
   **Recommend (a).** The customer gets what they paid for whenever possible. *Downside:* one more path to test, and a normal refund takes 5–7 working days [Certain: source 5].
4. **When does the shop open for real orders?**
   (a) Move pack, dispatch, cancel, refund and order emails from 07, plus live keys, into R2, and open at R2; (b) keep the roadmap, and treat R2 as a private test release until R3.
   **Recommend (a).** Selling need not wait for priest booking. *Downside:* R2 gets longer, and launch items such as the security review and policy pages must also come forward. This does not change the scope of 05.

## Sources
1. [Razorpay: late authorisation](https://razorpay.com/docs/payments/payments/late-authorisation/handle.md)
2. [Razorpay: standard checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps)
3. [TaxGarden: GST for pooja samagri shops](https://taxgarden.in/blog/income-tax-gst-for-pooja-samagri-shops-india-ay-2026-27)
4. [AZB & Partners: data protection law, phased start](https://www.azbpartners.com/bank/indias-digital-personal-data-protection-act-phased-rollout-and-key-compliance-milestones/)
5. [Razorpay: refunds](https://razorpay.com/docs/payments/refunds)
6. [Consumer Protection (E-Commerce) Rules 2020](https://www.legitquest.com/act/consumer-protection-e-commerce-rules-2020/91C8): price breakup, refund information and complaints contact
7. PRD v1.0 sections 4, 6, 9 and 13; mockup v1; decision log 2026-12-22
