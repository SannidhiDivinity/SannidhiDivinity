# Releases

Every release follows the Release & regression policy in `sdlc/product/architecture.md`. This folder holds one
record per release and the evidence that backs it.

## Layout
```
sdlc/releases/
  README.md          this file
  <Rn>.md            release record (R1, R2, …), committed when the release ships
  <Rn>/evidence/     copies of the run summaries (summary.json, job summary tables, links to artifacts)
```
Full JUnit/TAP/Playwright artifacts stay in GitHub Actions for 90 days (evidence retention: 90 days). The
summaries copied into `<Rn>/evidence/` are kept in the repo.

## Procedure
1. **main is green**: the last commit on main has a full green `ci` run. Note the main sha.
2. **Regression on staging**: run `regression.yml` with `target=staging` (and `base_url` = the staging deployment
   URL). Every job must pass. Save the staging run link and the regression summary.
3. **Manual checklist**: walk the release's manual checklist on staging (360 px phone and desktop) and tick it in
   the record.
4. **Owner approval**: Raja reads the record and writes the sign-off date. Nothing goes to prod without it.
5. **Promote to prod**, then run `regression.yml` with `target=prod`: smoke only (`@smoke`). No data-writing tests
   ever run against prod, and the prod environment holds no service-role key.
6. Copy the summaries into `<Rn>/evidence/`, commit `<Rn>.md`, and mark the release shipped in the roadmap.

## Record template
Copy into `sdlc/releases/<Rn>.md`:

```markdown
# Release <Rn> — <name>
Status: draft | approved | shipped · Date: <YYYY-MM-DD>

## Features
| # | Feature | PR | Notes |
|---|---|---|---|
| 01 | walking-skeleton | #<n> | |

## Build
- main sha: <40-char sha>
- ci run (main, green): <link>

## Regression on staging
- staging run link: <link to regression.yml run, target=staging>
- Regression summary:

| Job | Passed | Failed | Skipped |
|---|---|---|---|
| quality (unit) | | | |
| db (pgTAP) | | | |
| e2e-hosted | | | |
| migration-drift | | | |
| hosted-checks | | | |

## Manual checklist (staging)
- [ ] Home, sign-in and sign-out on a 360 px phone and on desktop
- [ ] Admin pages: allowed roles get in, others get the no-permission page
- [ ] <feature-specific items>

## Prod
- Deployed: <date> · smoke run link: <link to regression.yml run, target=prod> (smoke only)

## Sign-off
- Raja sign-off date: <YYYY-MM-DD>
- Evidence: `sdlc/releases/<Rn>/evidence/` (artifacts kept 90 days)
```
