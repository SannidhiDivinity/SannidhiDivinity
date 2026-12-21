# Intent: Walking skeleton
Author: Claude (planner) for Raja · Status: approved · Date: 2026-12-20
Roadmap item: 01-walking-skeleton · Release: R1 · Moves product metric: none directly (enables all)

## Problem
Nothing exists yet. Every later feature (catalogue, kits, checkout, priests) needs the same base: a deployable app, a way for staff to sign in with the right permissions, and a test pipeline that proves each change didn't break earlier work. Building those inside feature 02 would mix plumbing risk with business risk and make the first real feature slow to review.

## Proposed outcome
A branded Sannidhi app that:
- shows a mobile-first storefront home (maroon/gold/ivory, serif headings) with a placeholder "catalogue coming soon" section;
- lets customers and staff create an account and sign in and out with email (one-time code or magic link);
- protects /admin so only users with a staff role can enter, and shows a role-aware admin shell (empty sections for later features);
- lets a store_admin grant and revoke staff roles, with every change in an audit log;
- runs lint, typecheck, unit, DB/RLS, e2e and build on every PR with stored evidence, plus a nightly/manual regression workflow and a prod-safe smoke suite;
- deploys to the dev environment (Vercel + Raja's dev Supabase).

## Users & systems affected
Customers (sign-up/sign-in), store staff (admin shell), Raja (role management, reviews), GitHub Actions, Vercel, the dev Supabase project.

## Success metrics
1. A PR runs the full suite in CI in ≤ 10 minutes and uploads evidence artifacts.
2. Tests prove each staff role is refused outside its permissions (100% of role × protected-route pairs covered).
3. Sign-in to signed-in home on a 360 px phone works end to end in the e2e suite.
4. One manual regression run against dev passes and produces an evidence artifact.

## Constraints
- Supabase + Vercel; Raja's dev Supabase project is changed only after his explicit OK for each migration push.
- No real customer data in fixtures; fixture emails use the .test domain and receive no real email.
- English UI; text fields that customers see are Tamil-ready later (no hard-coded copy in components beyond the shell).

## Out of scope
Products, categories, inventory (02); admin catalogue (03); kits, cart, checkout, payments, priests; addresses (needed only at checkout); wishlist, ratings.

## Decisions (open questions resolved)
1. Phone OTP: deferred. Email sign-in in 01; phone OTP when the SMS provider is chosen (Raja, 2026-12-20).
2. Staff sign-in: same email sign-in as customers; access decided by staff role on the server (Raja, 2026-12-20).
3. First store_admin: a one-off seed script Raja runs to grant store_admin to his email; afterwards admins grant roles in the app (Raja, 2026-12-20).
4. Vercel: Raja has an account; he connects the repo (Claude gives steps).
