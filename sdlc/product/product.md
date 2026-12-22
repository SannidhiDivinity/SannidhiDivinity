# Product: Sannidhi
Owner: Raja · Mode: new · Status: approved · Updated: 2026-12-22

## Vision
One trusted, mobile-first place for Tamil Nadu families to buy authentic pooja products, get the right pooja kit for an occasion, and book a priest, without visiting several shops or relying on word of mouth.

## Target users
- Households in Tamil Nadu (Chennai first) preparing a home pooja or festival.
- Tamil families elsewhere who want correct, traditional items shipped to them.
- Store staff: admin, inventory, fulfilment, priest coordinator. Priests (prohithar) later.

## Core problem
Assembling the right items for a pooja means knowing the full list, visiting several shops and guessing quantities; finding an available priest who knows the pooja and speaks the family's language is done by phone and referral. Cost today: time, missing or wrong items on the day, and no price transparency.

## Product metrics (agreed by Raja 2026-12-20; no baseline yet, new product)
1. Orders per week, and share of orders that include a kit.
2. Priest booking requests confirmed within the hold window (target: ≥ 90%).
3. Fulfilment accuracy: orders delivered with no missing or wrong item (target: ≥ 98%).

## Principles
1. Admin configures everything commercial: products, kits, prices, limits. Nothing is hard-coded.
2. Never oversell: stock and payments are decided on the server and in Postgres, never in the browser.
3. Mobile first; every screen works on a 360 px wide phone.
4. Prices are frozen at checkout; later admin edits never change past orders.
5. Tamil-ready data from day one, English UI at launch.

## Non-goals (for now)
- Native mobile app (the API is built so one can reuse it later).
- Marketplace of third-party sellers.
- Live video poojas.
- Cash on delivery (not at launch; Raja 2026-12-22).
- Delivery outside Chennai at launch (Chennai only; admin adds more areas later).
- SMS and WhatsApp notifications at launch (email only).
- Wishlist and star ratings (not in the first release).
