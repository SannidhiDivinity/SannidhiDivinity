# Deploy 01 to dev — steps for Raja
Feature: 01-walking-skeleton · Plan step 19 · Date: 2026-12-20

Claude makes **no** hosted change in these steps. Each step is done by you in the web console or your own
terminal. Steps 4 and 5 change the dev Supabase project; doing them is your OK.

**Dev Supabase project:** `Dev-SannidhiDivinity` · ref `znduoausezaqavgyamzf` · region ap-south-1 (Mumbai) ·
URL `https://znduoausezaqavgyamzf.supabase.co`.

Before you start: the feature PR is green in CI (`ci-result`), and you are signed in to Vercel, GitHub and
Supabase. Keys are copied straight from one console to the other; never paste them into chat, an issue or a file
in the repo.

---

## 1. Connect the repo in Vercel
1. Vercel → **Add New… → Project** → import `sannidhidivinity/sannidhidivinity` from GitHub.
2. Framework preset: **Next.js**. Root directory: the repo root. Leave the build and install commands as default.
3. Settings → **General → Node.js Version**: **24.x** (matches `.nvmrc`).
4. Settings → **Git → Production Branch**: type `release` and save. Nothing is merged to `release` yet, so
   every merge to `main` gives a **Preview** deployment. That Preview of `main` is our **dev** site.
5. After the first deployment of `main`, open Deployments, pick the `main` one and note its stable branch URL,
   which looks like `https://<project>-git-main-<team>.vercel.app`. Below this is called **the dev URL**.

## 2. Vercel environment variables (Preview scope only)
Settings → **Environment Variables**. For each one tick **Preview** only (not Production, not Development):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://znduoausezaqavgyamzf.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → **API Keys** → the **publishable** key (the legacy `anon` key also works) |
| `NEXT_PUBLIC_SITE_URL` | the dev URL from step 1.5 |

Do **not** add the secret / service-role key to Vercel. The app never needs it.
Then Deployments → the latest `main` deployment → **Redeploy**, so it picks up the variables.

## 3. Vercel deployment protection (for the nightly)
1. Settings → **Deployment Protection**: keep **Vercel Authentication** on for Preview deployments.
2. In the same page, **Protection Bypass for Automation** → create a secret. Copy it; you will paste it into
   GitHub in step 6 as `VERCEL_AUTOMATION_BYPASS_SECRET`.

## 4. Dev Supabase auth settings (changes the dev project: your OK)
Supabase dashboard → `Dev-SannidhiDivinity`:
1. **Authentication → URL Configuration**
   - Site URL: the dev URL.
   - Redirect URLs: add `https://<project>-git-main-<team>.vercel.app/**` (your dev URL followed by `/**`) and
     `http://localhost:3000/**`.
2. **Authentication → Sign In / Providers**
   - **Email**: on. Allow new users to sign up: on. Email OTP length **6**, expiry **600** seconds (10 minutes).
   - **Phone**: off (phone OTP waits for an SMS provider).
3. **Authentication → Emails → Templates**: open `supabase/templates/magic-link.html` in the repo and paste its
   content into both **Magic Link** and **Confirm signup**. Save each.
4. Built-in Supabase email is fine for now (its rate limits are accepted until launch).

## 5. Apply the identity migration to dev (changes the dev project: your OK)
Only after the PR is green. From a checkout of `main` on your Mac:
1. `npx supabase login` (opens the browser once).
2. `npx supabase link --project-ref znduoausezaqavgyamzf` (asks for the dev database password).
3. `npx supabase db push` — it lists `20261220000100_identity.sql`; answer `Y`.
4. Check: `npx supabase migration list --linked` shows the same version under Local and Remote.

Claude does not run this. If you ever ask Claude to do it, the production-gate hook will stop and ask you first.
Every later migration is applied the same way, by you; the nightly only **compares** and fails on drift.

## 6. GitHub environments, secrets and branch protection
GitHub → repo **Settings → Environments**:
1. **New environment** `dev`.
   - **Variables**:
     - `BASE_URL` = the dev URL
     - `SUPABASE_PROJECT_REF` = `znduoausezaqavgyamzf`
   - **Secrets**:
     - `SUPABASE_URL` = `https://znduoausezaqavgyamzf.supabase.co`
     - `SUPABASE_ANON_KEY` = the publishable (or legacy anon) key
     - `SUPABASE_SERVICE_ROLE_KEY` = Project Settings → API Keys → the **secret** key (or legacy `service_role`)
     - `SUPABASE_ACCESS_TOKEN` = a personal access token from supabase.com → Account → Access Tokens
       (name it `github-nightly-drift`)
     - `SUPABASE_DB_PASSWORD` = the dev database password
     - `VERCEL_AUTOMATION_BYPASS_SECRET` = the secret from step 3.2
2. **New environment** `prod`: leave it empty for now. Under **Deployment protection rules** tick
   **Required reviewers** and add yourself. (Later it gets only `BASE_URL` and the bypass secret, never a
   service-role key.)
3. **Settings → Branches → Add branch ruleset** (or classic rule) for `main`: require a pull request, and
   require the status check **`ci-result`** to pass.
4. **Settings → Actions → General → Workflow permissions**: leave "Read repository contents" (the workflows ask
   for anything more themselves).

## 7. Check the dev site and run the first regression (AC-35)
1. Merge the PR to `main`; wait for the Vercel Preview of `main` to finish.
2. Open the dev URL: the home page loads.
3. Open `<dev URL>/api/v1/health`: it shows `"status":"ok"`, `"db":"ok"` and the merged commit sha as `version`.
4. GitHub → **Actions → regression → Run workflow** → branch `main`, target `dev`, base_url empty → Run.
5. When it is green, open the run and check the `evidence-regression-dev-…` artifacts are listed. Tell Claude
   the run link; it goes into the plan as AC-35 evidence.

## 8. Make yourself the first store admin
1. On the dev URL, sign in once with your own email (enter the 6-digit code from the mail). This creates your
   profile.
2. On your Mac, from the repo folder:
   `SUPABASE_URL=https://znduoausezaqavgyamzf.supabase.co SUPABASE_SERVICE_ROLE_KEY=<paste the secret key> npm run grant:admin -- --email <your email>`
   It prints the project URL (never the key) and asks you to type `yes`. Type `yes`.
   Tip: put the two values in a gitignored `.env.dev` file instead and run
   `npx tsx --env-file=.env.dev scripts/grant-store-admin.ts --email <your email>`.
3. Refresh the dev site: the **Admin** link appears, and `/admin/staff` lists you as Store admin.

## Zero-growth: what the nightly does to the dev database
- The nightly signs in a **fixed set of fixture users** (`e2e-<role>@sannidhi.test`, one per role). The very first
  run creates them and gives them their roles; that first run writes those users and a handful of audit rows,
  **once**. Every later run only checks they exist: no new users, no role changes, so **no new audit rows on dev**.
- Tests that write data (`@writes`, such as granting and revoking roles) never run against dev; they run only on
  throw-away databases in CI.
- After each run the fixture users are signed out everywhere, so sessions do not pile up.
- A guard counts rows in `profiles`, `staff_roles` and `audit_log` before and after each run and **fails the
  nightly** if any grew. A failed nightly opens (or comments on) a GitHub issue labelled `regression-failure`
  assigned to you.
- If you ever want the fixture users gone, `tests/fixtures/purge-dev.ts` lists them first and deletes only
  `e2e-*@sannidhi.test` addresses, only when run by hand with `--yes`. The next nightly recreates them.
