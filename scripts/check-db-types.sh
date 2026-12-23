#!/usr/bin/env bash
# PLAN-5: src/types/database.ts must match the schema built from supabase/migrations.
# Run after `supabase db start` (CI db job). Fix a failure with `npm run db:types` and commit the result.
set -euo pipefail

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

supabase gen types typescript --local > "$tmp"

# 04a P3: keep the generated file as CI evidence (the db job uploads test-results/ always), so a mismatch can be
# fixed by committing that file unchanged.
mkdir -p test-results/db
cat "$tmp" > test-results/db/database.generated.ts

if ! diff -u src/types/database.ts "$tmp"; then
  echo "::error file=src/types/database.ts::src/types/database.ts differs from the migrations. Run 'npm run db:types' against a local stack and commit the result." >&2
  exit 1
fi
echo "check-db-types: src/types/database.ts matches the migrations"
