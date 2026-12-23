# Plan: Poojas and ready-made kits (04a)
Spec: ./spec.md · Status: not written (starts after the spec gate)

## Session log
### 2026-12-23 (orchestrator)
- Done: intent approved by Raja (decision card, 19:21 UTC: Q1–Q4 option (a), split into 04a and 04b). Spec drafted by architect, designer and tester, merged; conflicts in spec "Problems found and fixed".
- Validation: migration, seed, 75 SQL assertions, merge-edit checks and rollback on a throwaway PostgreSQL 16. No pgTAP, unit, e2e or CI run for 04a yet.
- Spec gate: approved by Raja 2026-12-23 20:22 UTC (decision card, "Approve S1 to S9"): all recommendations, the six approved-test edits (Part C §6) and the architecture rows (Part A §8).
- Next step: the planner writes this plan.
- Flag for roadmap.md (main, needs Raja's OK): split row 04 into 04a / 04b; 04a holds the architecture and schema locks. Flag for architecture.md: spec Part A §8.
