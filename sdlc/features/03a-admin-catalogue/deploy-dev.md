# Deploy 03a to dev — steps for Raja
Feature: 03a-admin-catalogue · Plan step 24 · Date: 2026-12-22

Claude makes **no** hosted change in these steps. You run each one from your own terminal or console, and only
after you have said OK to changing dev. Step 2 changes the dev Supabase project; the other steps only read or
run the regression workflow.

**Dev Supabase project:** ref `znduoausezaqavgyamzf` · URL `https://znduoausezaqavgyamzf.supabase.co`
(the same project as in `sdlc/features/02-catalogue-inventory/deploy-dev.md`).

Before you start: the 03a PR is merged to `main`, CI on `main` is green (`ci-result`, including the `db`, `e2e`
and `perf` jobs) and the Vercel Preview of `main` (the dev site) has finished deploying. The explicit-grants hotfix
(PR 4, `20261222000100_explicit_api_grants.sql`) is already applied to dev. Never paste the database password or
any key into chat, an issue or a file in the repo.

Until step 2 is done, the nightly regression against dev is **expected to fail**: `migration-drift` reports the
missing 03a migration, and the hosted admin visits need the 03a read functions.

---

## 1. Tools on your Mac (once)
Same as 02: `psql` and the Supabase CLI through `npx`. The repo checked out on `main` and up to date
(`git pull`), then `npm ci`.

## 2. Apply the one 03a migration to dev (changes the dev project)
From the repo folder on `main`:
1. `npx supabase login` (only if you are not signed in already).
2. `npx supabase link --project-ref znduoausezaqavgyamzf` (asks for the dev database password).
3. `npx supabase db push`. It must list exactly **one** file. Answer `Y`.
   - `20261223000100_admin_catalogue.sql`: new catalogue rows start inactive; a product goes live only with an
     active variant; image limit (8 active) and image path checks; SKU locked once stock was received; one audit
     entry per catalogue change; staff-only read functions `admin_products` and `admin_stock_variants`; image
     reorder function `reorder_product_images`. No new tables, columns or stock functions; no data is changed.

   If it lists anything else, or any earlier file again, answer `n` and tell Claude.
4. Check: `npx supabase migration list --linked` shows all nine versions (01, six 02, the PR 4 hotfix and 03a)
   under both Local and Remote.

If a push fails part-way, do not retry by hand. Copy the error text (it holds no secrets) to Claude.

## 3. What does not change
- **Seed:** no change. Do not run `seed:catalogue` again; the fixture catalogue from 02 stays as it is.
- **Storage:** bucket `product-images` is unchanged (public, 5 MB, jpeg/png/webp/avif). 03a adds no bucket and
  no policy. Nothing is uploaded by these steps.
- **GitHub:** no new secret or variable.

## 4. Regression run against dev
1. GitHub → **Actions → regression → Run workflow**: branch `main`, target `dev`, base_url empty, then Run.
2. Expected green jobs: `quality`, `db`, `perf`, `e2e-hosted`, `migration-drift`, `hosted-checks` (`smoke`
   is skipped, it runs for prod only).
   - `migration-drift`: dev has every migration file, including `20261223000100_admin_catalogue`.
   - `e2e-hosted`: includes the read-only admin visits as the fixed fixture store_admin and inventory_operator
     users (products list, categories, product pages, inventory list, receive form opened but never submitted).
     No 03a test that saves, uploads or seeds runs on dev (they carry `@writes` and run only on throwaway
     databases).
   - The growth guard stays flat for every guarded table, **including `audit_log`**: hosted admin visits only
     read, so no catalogue audit entry is written.
3. Send Claude the run link. It goes into the plan as the 03a dev evidence.

## 5. Manual R1 checklist item (you, not Claude or tests)
Intent metric 5, done by you on the dev site as a store_admin, with a real product photo you own:
1. Start a timer. In **Admin → Catalogue**, add a product in an active category, add one variant with a price,
   upload one image with alt text, receive some stock in **Inventory**, then activate the product.
2. Stop the timer: the whole flow should take **5 minutes or less**.
3. Within **60 seconds** the product shows on `<dev URL>/shop` (the public catalogue is cached for up to 60 s).
4. Afterwards deactivate the product (rows are never deleted). Note the time taken and the result in the R1
   manual checklist.

This is the only step that writes catalogue data and an image to dev, and it is done by you. Claude and the
automated tests never do it.

## Rollback (only on your decision)
The rollback file is `supabase/rollbacks/20261223000100_admin_catalogue.down.sql`. It drops the 03a triggers and
functions (their grants go with them) and leaves every row in place (audit entries already written stay). Run it only if you
decide to, and tell Claude first so the migration history on dev is put right afterwards.
