# Deploy 02 to dev — steps for Raja
Feature: 02-catalogue-inventory · Plan step 19 · Date: 2026-12-21

Claude makes **no** hosted change in these steps. You run each one from your own terminal or console.
Steps 2 and 3 change the dev Supabase project. You approved them for after the merge (plan approval, 2026-12-21).

**Dev Supabase project:** ref `znduoausezaqavgyamzf` · URL `https://znduoausezaqavgyamzf.supabase.co`
(the same project as in `sdlc/features/01-walking-skeleton/deploy-dev.md`).

Before you start: the 02 PR is merged to `main`, CI on `main` is green (`ci-result`, including the `perf` job)
and the Vercel Preview of `main` (the dev site) has finished deploying. Never paste the database password or any
key into chat, an issue or a file in the repo.

Until steps 2 and 3 are done, the nightly regression against dev is **expected to fail**. Migration drift,
the storefront e2e and the hosted catalogue checks all need the 02 tables and the fixture catalogue.

---

## 1. Tools on your Mac (once)
- `psql` (PostgreSQL client): `brew install libpq && brew link --force libpq`. Check with `psql --version`.
- The repo checked out on `main` and up to date (`git pull`), then `npm ci`.

## 2. Apply the six 02 migrations to dev (changes the dev project)
From the repo folder on `main`:
1. `npx supabase login` (only if you are not signed in already).
2. `npx supabase link --project-ref znduoausezaqavgyamzf` (asks for the dev database password).
3. `npx supabase db push`. It must list exactly these six files, in this order. Answer `Y`.
   - `20261221000100_catalogue.sql`: categories, products, variants, images
   - `20261221000200_inventory.sql`: stock levels, the stock ledger, stock functions
   - `20261221000300_catalogue_read.sql`: search indexes and the public read functions
   - `20261221000400_catalogue_storage.sql`: Storage bucket `product-images` and its policies
   - `20261221000500_category_depth_lock.sql`: category depth check holds under concurrent edits (review fix)
   - `20261221000600_catalogue_tables_staff_only.sql`: raw catalogue tables readable by catalogue staff only;
     the public anon key no longer reads them directly (security review fix)

   If it lists anything else, or `20261220000100_identity.sql` again, answer `n` and tell Claude.
4. Check: `npx supabase migration list --linked` shows all seven versions (01 + six 02) under both Local and
   Remote.

If a push fails part-way, do not retry by hand. Copy the error text (it holds no secrets) to Claude. The
rollback files in `supabase/rollbacks/` are run only after you decide to.

## 3. Load the fixture catalogue on dev (changes the dev project, once)
This loads the same invented catalogue that CI uses (`supabase/seed.sql`: 11 categories, 43 products,
77 variants, stock through the ledger). It holds no real customer data. Running it again changes nothing.

1. Supabase → **Project Settings → Database → Connection string**. Copy the **Session pooler** URI (port 5432)
   and put your database password in place of `[YOUR-PASSWORD]`.
2. In the repo folder, run this with the URI pasted between the quotes. The leading space keeps it out of your
   shell history in most setups.
   ```
    DB_URL='<pasted URI>' SANNIDHI_PROD_REF=no-prod-yet npm run seed:catalogue -- --target dev
   ```
   - `SANNIDHI_PROD_REF` is the prod project's ref. The script refuses to run against that project. There is no
     prod project yet, so any placeholder such as `no-prod-yet` works. Once prod exists, use its real ref.
   - The script prints the target (`dev`) and the database **host**, never the password. Check the host
     contains `znduoausezaqavgyamzf` (direct host) or that the user is `postgres.znduoausezaqavgyamzf` (pooler),
     then type `yes`.
   - It runs `psql` once with `ON_ERROR_STOP=1`. Success ends with
     `seed:catalogue: fixture catalogue loaded on dev`.
3. Check on the dev site:
   - `<dev URL>/shop` lists products ("All products", 40 products).
   - `<dev URL>/products/brass-kuthu-vilakku` shows the lamp with 3 images and "Inclusive of all taxes".
   - `<dev URL>/api/v1/catalogue/products` returns JSON with `data` and `meta`.

## 4. Check the Storage bucket
Supabase → **Storage**: bucket **`product-images`** exists and is marked **Public**. Open its settings and
check the upload limit is **5 MB** and the allowed types are **image/jpeg, image/png, image/webp, image/avif**.
Nothing is uploaded in 02 (the fixture images are files in the app), so the bucket stays empty.

The nightly checks the same things on its own (step 5). If the limit or the types are missing, tell Claude.
Do not change them by hand.

## 5. GitHub: one optional variable, then a regression run
1. Optional, and needed once prod exists: GitHub → **Settings → Environments → dev → Variables** → add
   `SANNIDHI_PROD_REF` = the prod project ref. Until then the nightly logs a warning and skips that one check.
   The `prod` environment never gets a service key, so the nightly still cannot reach prod.
2. GitHub → **Actions → regression → Run workflow**: branch `main`, target `dev`, base_url empty, then Run.
3. Expected green jobs: `quality`, `db`, `perf`, `e2e-hosted`, `migration-drift`, `hosted-checks` (`smoke`
   is skipped, it runs for prod only). In `hosted-checks` the step summary shows:
   - `catalogue products p95 over 20 calls: <n> ms (limit 800 ms)`
   - `stock ledger drift: 0 rows`
   - `bucket product-images: public, file_size_limit=5242880, allowed_mime_types=image/jpeg,…`
4. Send Claude the run link. It goes into the plan as the AC-33 evidence for 02.

## What the nightly does to the catalogue on dev (zero growth)
- Hosted runs only **read** the catalogue. The catalogue API accepts GET only, and the storefront tests never write.
- `hosted-checks` uses the service key in **one** step, for two read-only GETs: the ledger check
  (`stock_ledger_drift`, a read-only function) and the bucket settings. The key is never printed.
- The growth guard now counts `categories`, `products`, `product_variants`, `product_images`,
  `inventory_levels` and `stock_movements` as well as the 01 tables. Any growth fails the nightly and opens the
  `regression-failure` issue.
- The volume seed (5 000 variants) and the speed gate run only on a throw-away database inside the `perf` job.
  `seed:volume` refuses any host but `127.0.0.1`/`localhost`, so it can never reach dev.
