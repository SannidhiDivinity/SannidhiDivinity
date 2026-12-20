# UI reference: Sannidhi
Owner: Raja · Author: Claude (designer) · Status: draft for approval · Updated: 2026-12-20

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

## Colour tokens
| Token | Hex | Use |
|---|---|---|
| maroon-800 | #5E1420 | header/footer background, pressed primary |
| maroon-700 | #7A1F2B | primary buttons, links, headings, focus ring on light |
| maroon-50 | #FBF0EF | selected nav item, subtle highlight |
| gold-400 | #E2B857 | accents on maroon, focus ring on maroon, active nav marker |
| gold-500 | #C9962B | **decorative only** (borders, motifs, icons beside text) — never text on ivory |
| gold-700 | #7A5A12 | gold-toned text on ivory (badges, "Coming soon") |
| ivory-50 | #FFFBF2 | page background |
| ivory-100 | #F6EEDC | cards, admin sidebar, footer on light pages |
| ink-900 | #2A1F1A | body text |
| ink-600 | #5E5048 | secondary text, helper text |
| line-strong | #8C7B6B | input borders, dividers that carry meaning |
| line-soft | #E3D8C3 | decorative hairlines only |
| success | #1E6B3A (bg #E8F3EC) | success text/icon |
| error | #B3261E (bg #FCEBEA) | errors, destructive buttons |
| warning | #8A5A00 | warnings |
| info | #1D4F91 | info notices |

### Contrast (WCAG 2.2 AA: text 4.5:1, large text and UI parts 3:1) — computed
| Foreground on background | Ratio | Passes |
|---|---|---|
| ink-900 on ivory-50 | 15.53 | AA/AAA text |
| ink-600 on ivory-50 / ivory-100 | 7.48 / 6.69 | AA text |
| maroon-700 on ivory-50 / ivory-100 / maroon-50 | 9.88 / 8.83 / 9.14 | AA text |
| ivory-50 on maroon-700 / maroon-800 | 9.88 / 12.73 | AA text |
| white on maroon-700 (primary button) | 10.20 | AA text |
| gold-400 on maroon-700 / maroon-800 | 5.45 / 7.03 | AA text |
| ink-900 on gold-400 / gold-500 (gold button) | 8.57 / 6.02 | AA text |
| gold-700 on ivory-50 | 6.16 | AA text |
| success / error / warning / info on ivory-50 | 6.32 / 6.33 / 5.74 / 7.88 | AA text |
| success on #E8F3EC · error on #FCEBEA | 5.73 · 5.67 | AA text |
| white on error (destructive button) | 6.54 | AA text |
| line-strong on ivory-50 (input border) | 3.94 | AA non-text (3:1) |
| gold-500 on ivory-50 | 2.58 | **Fails** — decorative only |
| line-soft on ivory-50 | 1.37 | decorative only, never the only cue |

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
Button (primary maroon / secondary outline / gold / destructive / ghost; loading state keeps width, sets `aria-busy`, disables only itself) · Input (label above, helper, error; also Select and Textarea variants) · Card · Header (storefront) · AccountMenu · AdminNav (sidebar ≥1024, drawer below) · Toast · ConfirmDialog (native `<dialog>`/focus-trapped, Escape cancels, focus returns to trigger) · EmptyState (icon, title, text, optional action) · Badge (role chips, "Coming soon").

## Motifs
A thin gold kolam-style border or lamp (deepam) line icon may decorate the hero and empty states; always `aria-hidden`, never essential. Product photography (from 02) on ivory, not pure white.
