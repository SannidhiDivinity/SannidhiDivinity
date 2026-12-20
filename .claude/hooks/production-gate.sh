#!/usr/bin/env bash
# Production gate: PreToolUse hook on Bash (spec §6.8, CLAUDE.md, architecture release policy).
# Reads the Claude Code hook JSON on stdin and decides:
#   deny  (exit 2, reason on stderr): production deploys/promotes, prod regression dispatch, any supabase/psql
#         command naming the prod project ref (env SANNIDHI_PROD_REF; unset = rule off), git push to main.
#   ask   (JSON permissionDecision "ask"): anything else that changes hosted state (supabase db push without
#         --local, link, config push, migration repair, secrets set, projects; vercel env add|rm; gh secret set;
#         psql to *.supabase.co / *.pooler.supabase.com).
#   allow (exit 0, no output): everything else. Deny wins over ask. Compound commands are checked as a whole.
set -o pipefail
# Portable (macOS bash 3.2, BSD grep/awk): no \b in patterns, no sed newline escapes.
B='(^|[^[:alnum:]_])'   # start-of-word
E='([^[:alnum:]_-]|$)'  # end-of-word

input=$(cat)
tool=$(printf '%s' "$input" | jq -r '.tool_name // empty' 2>/dev/null || true)
[ "$tool" = "Bash" ] || exit 0
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty' 2>/dev/null || true)
[ -n "$cmd" ] || exit 0

deny() {
  echo "production-gate: blocked. $1 Production changes go only through the release gate with Raja's approval." >&2
  exit 2
}

ask() {
  jq -cn --arg reason "production-gate: $1 This changes hosted state; it needs Raja's explicit OK." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $reason}}'
  exit 0
}

# One shell command per line (split on && || ; | and newlines), so per-command rules don't leak across.
segments=$(printf '%s\n' "$cmd" | awk '{ gsub(/&&|[|][|]|;|[|]/, "\n"); print }')

has() { printf '%s\n' "$1" | grep -Eq -- "$2"; }

# git push whose destination is main (explicit refspec, or no refspec while the current branch is main).
pushes_to_main() {
  local seg="$1" tok after_push=0 skip_next=0 remote="" refspecs=() dst
  # shellcheck disable=SC2086
  set -f; set -- $seg; set +f
  local prev=""
  for tok in "$@"; do
    if [ $after_push -eq 0 ]; then
      [ "$prev" = "git" ] && [ "$tok" = "push" ] && after_push=1
      prev="$tok"; continue
    fi
    if [ $skip_next -eq 1 ]; then skip_next=0; continue; fi
    case "$tok" in
      -o|--push-option|--repo|--receive-pack|--exec) skip_next=1; continue ;;
      -*) continue ;;
    esac
    if [ -z "$remote" ]; then remote="$tok"; else refspecs+=("$tok"); fi
  done
  [ $after_push -eq 1 ] || return 1
  if [ ${#refspecs[@]} -eq 0 ]; then
    [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "main" ] && return 0
    return 1
  fi
  for tok in "${refspecs[@]}"; do
    tok="${tok#+}"
    dst="${tok##*:}"
    case "$dst" in main|refs/heads/main) return 0 ;; esac
  done
  return 1
}

prod_ref="${SANNIDHI_PROD_REF:-}"
ask_reason=""

while IFS= read -r seg; do
  [ -n "${seg//[[:space:]]/}" ] || continue
  # ---- deny ----
  if has "$seg" '(^|[[:space:]/])vercel([[:space:]].*)?[[:space:]]--prod([[:space:]=]|$)'; then deny "vercel --prod deploys to production."; fi
  if has "$seg" "(^|[[:space:]/])vercel[[:space:]]+promote${E}"; then deny "vercel promote changes production."; fi
  if has "$seg" "${B}gh[[:space:]]+workflow[[:space:]]+run[[:space:]]+regression" && has "$seg" "target=prod${E}"; then
    deny "A prod regression run is started by Raja at release time."
  fi
  if [ -n "$prod_ref" ] && has "$seg" '(^|[[:space:]/])(supabase|psql)([[:space:]]|$)' && printf '%s' "$seg" | grep -Fq -- "$prod_ref"; then
    deny "This supabase/psql command names the production project."
  fi
  if has "$seg" "${B}git[[:space:]]+push${E}" && pushes_to_main "$seg"; then deny "Pushing to main bypasses the PR and CI."; fi
  # ---- ask (remember the first reason; keep scanning in case a later command is denied) ----
  [ -n "$ask_reason" ] && continue
  if has "$seg" "${B}supabase[[:space:]]+db[[:space:]]+push${E}" && ! has "$seg" "[[:space:]]--local${E}"; then
    ask_reason="supabase db push applies migrations to a hosted database."
  elif has "$seg" "${B}supabase[[:space:]]+link${E}"; then ask_reason="supabase link connects this checkout to a hosted project."
  elif has "$seg" "${B}supabase[[:space:]]+config[[:space:]]+push${E}"; then ask_reason="supabase config push changes hosted project settings."
  elif has "$seg" "${B}supabase[[:space:]]+migration[[:space:]]+repair${E}"; then ask_reason="supabase migration repair rewrites hosted migration history."
  elif has "$seg" "${B}supabase[[:space:]]+secrets[[:space:]]+set${E}"; then ask_reason="supabase secrets set changes hosted secrets."
  elif has "$seg" "${B}supabase[[:space:]]+projects${E}"; then ask_reason="supabase projects manages hosted projects."
  elif has "$seg" "${B}vercel[[:space:]]+env[[:space:]]+(add|rm)${E}"; then ask_reason="vercel env add/rm changes deployment environment variables."
  elif has "$seg" "${B}gh[[:space:]]+secret[[:space:]]+set${E}"; then ask_reason="gh secret set changes repository secrets."
  elif has "$seg" "${B}psql${E}" && has "$seg" '\.(pooler\.)?supabase\.(co|com)([^[:alnum:]_-]|$)'; then ask_reason="psql connects to a hosted Supabase database."
  fi
done <<< "$segments"

[ -n "$ask_reason" ] && ask "$ask_reason"
exit 0
