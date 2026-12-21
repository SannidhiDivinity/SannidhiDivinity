# Review checklist (Sannidhi)

Used by the reviewer role (`.claude/agents/reviewer.md`) on every PR. Read-only. Do three passes over the diff,
in this order, and rate every finding:

- **Important**: must be fixed before merge (bug, security hole, broken rule below, missing evidence).
- **Nit**: optional (naming, wording, small style points). Never blocks a merge.

Report each finding as `[Important|Nit] path:line — what is wrong — what to do`.

## Pass 1 — Bugs
- [ ] Behaviour matches the spec's acceptance criteria; edge cases (empty, error, no permission, race) handled.
- [ ] The PR body has the AC → test → result table, and every AC in scope has a passing test.
- [ ] Money is integer paise; prices are frozen at checkout; stock decisions happen in Postgres, never in the browser.
- [ ] API errors use `{ error: { code, message, details? } }`; writes accept `Idempotency-Key` where the spec says so.
- [ ] Every screen works at 360 px: a 360 px screenshot (or the e2e mobile-360 run) is attached or linked.

## Pass 2 — Security
- [ ] RLS is enabled on every new table, and grants are explicit (no reliance on default privileges).
- [ ] SECURITY DEFINER functions set `search_path = ''` and schema-qualify every name; staff checks go through `has_role()`.
- [ ] No service-role key import outside `scripts/`, the test harness (`tests/fixtures/**`, `e2e/**`) or `src/server/supabase/admin.ts`; `npm run check:bundle` is green.
- [ ] Admin pages and APIs are checked on the server; hiding a link is never the control.
- [ ] No PII in logs and fixtures (real customer names, phone numbers, addresses, payment data); no secret-shaped literals.
- [ ] New env vars are documented in `.env.example` with placeholder values only.

## Pass 3 — Compliance (process)
- [ ] No test edited, weakened or deleted to make it pass. The diff on test paths (`**/*.test.ts(x)`, `tests/**`, `e2e/**`, `supabase/tests/**`) is reviewed separately and every change is explained in the plan.md session log.
- [ ] Builder commits touch no test path; tester commits touch no source.
- [ ] Migrations only from the feature holding the schema lock; architecture.md edits only with the architecture lock.
- [ ] No `@writes` test runs hosted: new data-writing tests are tagged `@writes`, and hosted/prod runs keep `--grep-invert "@writes|@local-mail|@local-only"` / `--grep @smoke`.
- [ ] CI is green on the last commit, and the PR links the evidence artifact (90-day retention) for each suite job.
- [ ] plan.md checkboxes and the session log match what the PR actually delivers.
