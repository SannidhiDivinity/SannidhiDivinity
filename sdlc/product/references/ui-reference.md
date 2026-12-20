# UI reference: Sannidhi
Owner: Raja · Author: Claude (designer) · Status: draft for approval · Updated: 2026-12-20 (colours, logo and layout from mockup-v1)

Short brand and UI rules every feature follows. Feature specs reference this file instead of repeating it.

## Voice
Warm, traditional, trustworthy. Plain English at launch (Tamil UI later). Speak like a helpful family shopkeeper: short sentences, no jargon, no exclamation marks in errors. Say what happened and what to do next ("That code has expired. Send a new code.").

## Typography
| Use | Font (Google Fonts) | Tamil sibling (same design family) | Fallback stack |
|---|---|---|---|
| Headings, wordmark | **Noto Serif** (variable, 600–700) | Noto Serif Tamil | Georgia, "Times New Roman", serif |
| Body, UI, numbers | **Noto Sans** (variable, 400/500/600) | Noto Sans Tamil | system-ui, -apple-system, "Segoe UI", Roboto, sans-serif |

- Load with `next/font/google`, `display: swap`, Latin subset only at launch; add the Tamil families when the Tamil UI ships (same metrics, no layout shift). Tamil text in data already renders via the fallback.
- Scale (mobile → ≥1024 px): h1 28 → 40 px, h2 22 → 28, h3 18 → 20, body 16 (never smaller for inputs, which stops iOS zoom), small 14, line-height 1.5 body / 1.2 headings. Allow text to wrap; Tamil words are long.

## Colour tokens (from Raja's mockup, `mockup-v1.png`)
Sampled from the mockup's pixels. Token names are unchanged from the first draft so specs and code keep working; new aliases in brackets.
| Token | Hex | Use |
|---|---|---|
| maroon-800 | #5C000E | pressed primary, footer background, admin top app bar |
| maroon-700 [maroon] | #800014 | announcement bar, primary (pill) buttons, headings, section titles, links, focus ring on light |
| maroon-600 | #8C001C | primary hover (top of the mockup's sampled range) |
| maroon-50 | #FBEFEF | selected nav item, subtle highlight |
| gold-400 [gold-light] | #F4C480 | secondary-button outline, active nav marker, focus ring on maroon, text/icons on maroon, AccountMenu initial circle |
| gold-500 [saffron] | #E89404 | logo lotus, trust-strip icons, section-title rules, kolam motifs. **Decorative only** — never text on ivory/cream |
| gold-700 | #7A4E00 | gold-toned text on ivory/cream (badges, "Coming soon") |
| ivory-50 | #FCF8F0 | page background |
| ivory-100 [cream-100] | #FCECDC | cards, trust-strip icon circles, admin sidebar, footer on light pages |
| white | #FFFFFF | inputs (search, form fields), product image tiles |
| ink-900 | #1C1714 | body text (mockup: near-black) |
| ink-600 | #5A4C44 | secondary text, helper text, taglines |
| line-strong | #8C7B6B | input borders, dividers that carry meaning |
| line-soft | #EAD9C0 | decorative hairlines only |
| success | #1E6B3A (bg #E8F3EC) | success text/icon ("In stock") |
| error | #B3261E (bg #FCEBEA) | errors, destructive buttons |
| warning | #8A5A00 | warnings |
| info | #1D4F91 | info notices |

### Contrast (WCAG 2.2 AA: text 4.5:1, large text and UI parts 3:1) — computed with the WCAG relative-luminance formula
| Foreground on background | Ratio | Result |
|---|---|---|
| ink-900 on ivory-50 / ivory-100 | 16.77 / 15.37 | AA/AAA text |
| ink-600 on ivory-50 / ivory-100 / white | 7.77 / 7.12 / 8.23 | AA text |
| maroon-700 on ivory-50 / ivory-100 / maroon-50 / white | 10.28 / 9.42 / 9.70 / 10.89 | AA text |
| maroon-600 on ivory-50 / ivory-100 | 9.30 / 8.52 | AA text |
| white on maroon-700 / maroon-600 / maroon-800 (buttons, bars) | 10.89 / 9.85 / 14.37 | AA text |
| ivory-50 on maroon-700 (announcement bar text) | 10.28 | AA text |
| gold-400 on maroon-700 / maroon-800 | 6.77 / 8.93 | AA text |
| maroon-700 on gold-400 · ink-900 on gold-400 (initial circle, gold button) | 6.77 · 11.04 | AA text |
| ink-900 on gold-500 (gold-filled button, if used) | 7.33 | AA text |
| gold-500 on maroon-700 | 4.50 | Borderline — icons and ≥ 24 px text only, never small text |
| gold-700 on ivory-50 / ivory-100 | 6.80 / 6.23 | AA text |
| success / error / warning / info on ivory-50 | 6.16 / 6.17 / 5.60 / 7.69 | AA text |
| success / error on ivory-100 | 5.64 / 5.66 | AA text |
| success on #E8F3EC · error on #FCEBEA | 5.73 · 5.67 | AA text |
| white on error (destructive button) | 6.54 | AA text |
| line-strong on ivory-50 / ivory-100 / white (input border) | 3.84 / 3.52 / 4.07 | AA non-text (3:1) |
| gold-500 on ivory-50 / ivory-100 | 2.29 / 2.10 | **Fails** — decorative only |
| gold-400 on ivory-50 / ivory-100 | 1.52 / 1.39 | **Fails** — decorative only; a gold-outlined button is identified by its maroon label (≥ 9:1), not the outline |
| line-soft on ivory-50 | 1.31 | decorative only, never the only cue |

## Logo
- Mark: flat lotus in gold-500 #E89404, no gradients — 5 pointed petals (one upright centre petal, two pairs fanning out) over a shallow base of 2–3 curved sepals; petal separation by negative space (ivory gaps), not strokes. Square viewBox, legible at 24 px.
- Wordmark: "Sannidhi" in Noto Serif 700, maroon-700, set right of the mark (stacked below the mark when space is < 160 px). Note: the mockup spells it "Sanidhi"; the brand is **Sannidhi** (Raja, 2026-12-20).
- Builder draws `public/brand/logo.svg` (mark + wordmark, wordmark converted to paths or with the font named) and `public/brand/mark.svg` (mark only, for favicon/app icon). Raja may replace these with the original artwork later; components reference the files, never inline copies.
- Accessible name "Sannidhi" (`alt="Sannidhi"` or `aria-label`); on maroon surfaces use the mark in gold-500 and the wordmark in ivory-50.

## Mockup layout patterns
Applies from 01 (shell) onwards; later features fill in the pieces marked "later".
1. **Announcement bar** (maroon-700, ~36 px, ivory-50 text with gold-400 line icons): three trust items — "Free shipping on orders above ₹999", "Authentic & traditional products", "Verified prohithars" — separated by thin gold-400 dividers; language toggle "தமிழ் | English" at the right. Below 640 px show one item (rotate is not allowed under reduced motion; show the first statically) and keep the toggle. Shipping threshold text is admin-configured (principle 1), not hard-coded. Tamil toggle is shown disabled/"Coming soon" until the Tamil UI ships.
2. **Header** (ivory-50): lotus logo + wordmark, tagline beneath in ink-600 small text "Traditional Products · Pooja Kits · Prohithar Services"; centred search field (white, line-strong border, maroon-700 square search button with white icon, accessible label "Search products") — later (02); right: icon+label buttons Account / Wishlist / Cart (maroon-700 line icons, label under icon, cart count badge maroon-700 with white text). **Wishlist and Cart are out of scope until decided** (wishlist is a non-goal; cart lands in 05) — do not render them in 01. Mobile: logo left, Account + Menu right, search full width on a second row.
3. **Main nav** (ivory-50, ink-900 Noto Sans 600): Home · Shop Products ▾ · Pooja Kits ▾ · Book a Prohithar · Poojas ▾ · Festivals ▾ · Offers; current item maroon-700 with a 2 px maroon underline. Items whose feature hasn't shipped show a "Coming soon" badge or are hidden — never dead links. Below 1024 px the nav moves into the Menu drawer.
4. **Hero**: full-bleed photo (later; 01 uses ivory with decorative kolam) with left-aligned Noto Serif headline in maroon-700 (h1 scale), ink-900 body line, maroon-700 **pill** CTA (fully rounded, white text + arrow icon). Carousel dots are decorative unless real slides exist; no autoplay under reduced motion.
5. **Trust strip**: 4 items in a row (2 × 2 below 640 px): saffron line icon inside a 56 px ivory-100 circle, two-line label in ink-900 — "Wide range of traditional products", "Curated pooja kits", "Book verified prohithars", "Safe packaging & timely delivery". Icons `aria-hidden`.
6. **Section titles**: Noto Serif 700 maroon-700, centred, with a short gold-500 rule (≈ 48–64 px × 2 px) on each side, `aria-hidden`. Left-aligned variant with a "View all →" maroon link on the right for rails ("Popular Pooja Kits").
7. **Cards**: ivory-100 background, 12 px radius, image on top, Noto Serif maroon-700 title, ink-600 two-line description, **secondary button** = transparent/ivory fill, 1.5 px gold-400 outline, maroon-700 label + arrow, pill-shaped. Product cards (later) use a maroon-700 filled "Add to cart" button and white image tiles.
8. **Category rail** (later, 02): round image tiles with label below, horizontally scrollable with a circular "next" button; at 360 px it scrolls inside its own container (no page horizontal scroll).

## Layout & spacing
- Mobile first. Design at 360 px; breakpoints `sm` 640, `lg` 1024, content max-width 1200 px.
- 4 px spacing scale (4, 8, 12, 16, 24, 32, 48). Page gutter 16 px mobile, 24 px ≥640.
- Touch targets ≥ 44 × 44 px (buttons 48 px tall on mobile). Radius 8 px (cards 12 px).
- No horizontal scroll at 360 px on any screen; tables become stacked cards below 640 px.

## Interaction
- Focus: 2 px solid outline + 2 px offset, maroon-700 on light surfaces, gold-400 on maroon surfaces; `:focus-visible` only, never removed.
- Motion: ≤ 200 ms ease-out fades/slides. Under `prefers-reduced-motion: reduce` all transitions/animations become instant (spinners become a static "Loading…" label + `aria-busy`).
- Errors: inline under the field (icon + text, never colour alone), linked with `aria-describedby`, field gets `aria-invalid="true"`; focus moves to the first invalid field on submit.
- Announcements: one polite live region (Toast) for success; form-level errors use `role="alert"`.
- Copy lives in a message catalogue keyed by id (`src/messages/en.ts` or similar) so Tamil can be added without touching components.

## Shared components (introduced in 01)
Button (primary maroon pill / secondary gold-outline pill / gold / destructive / ghost; loading state keeps width, sets `aria-busy`, disables only itself) · Input (label above, helper, error; also Select and Textarea variants) · Card · Header (storefront) · AccountMenu · AdminNav (sidebar ≥1024, drawer below) · Toast · ConfirmDialog (native `<dialog>`/focus-trapped, Escape cancels, focus returns to trigger) · EmptyState (icon, title, text, optional action) · Badge (role chips, "Coming soon").

## Motifs
A thin gold kolam-style border or lamp (deepam) line icon may decorate the hero and empty states; always `aria-hidden`, never essential. Product photography (from 02) on ivory, not pure white.
