# Sannidhi — working rules for Claude
@sdlc/product/product.md
@sdlc/product/architecture.md
@sdlc/product/roadmap.md

## Active feature
Determined by branch: a branch containing <NN-slug> → sdlc/features/<NN-slug>/. At session start read its plan.md (checkboxes + latest session log). On main: product-level work only.

## Verification commands (must all pass before a step is done)
- npm run lint → 0 errors
- npm run typecheck → 0 errors
- npm run test → all pass
- npm run test:db → all pass
- npm run test:e2e → all pass
- npm run build → exits 0
(All added in 01-walking-skeleton.)

## Role orchestration
All roles run on Opus 5.5 (`.claude/agents/`). Planner: intent, plan. Architect: spec technical sections, architecture.md, locks. Designer: UX flows and states. Tester: tests first, fixtures. Builder: code and migrations for approved steps only. Verifier and reviewer: read-only. Builder never edits test paths (**/*.test.ts(x), tests/**, e2e/**, supabase/tests/**); tester never edits source. Max 3 builder fix attempts per step, then log `Blocked - needs <role>`. Handoff = plan.md session log.

## Rules
- Follow the AI-native SDLC session start/end routines.
- Never edit, weaken or delete a test to make it pass; fix the code.
- Never work directly on main except roadmap/product docs (with user OK).
- On a feature branch, do not edit roadmap.md, and edit architecture.md only if this feature holds the architecture lock.
- Only the feature holding the schema lock may add database migrations.
- Never create or change a hosted Supabase project without Raja's explicit OK.
- Every PR runs the full suite. Every release follows the Release & regression policy. Never run data-writing tests against prod.
