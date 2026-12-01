#!/usr/bin/env bash
# scripts/gate.sh: the single definition of "done".
#
#   bash scripts/gate.sh            every check; acceptance tests for completed IDs only
#   bash scripts/gate.sh --all-acs  every check; the whole acceptance suite (release readiness)
#
# Configure the commands below for your stack. An EMPTY command FAILS the gate:
# unconfigured is not passing. Set a command to "none" to skip it on purpose;
# it then shows as SKIP in every report, so the skip stays visible.
# Verify each command against your installed tool version before relying on it.

FORMAT_CMD="cd extension && npx prettier --check 'src/**/*.{ts,tsx,js}'"
LINT_CMD="cd extension && npx eslint .. -c .eslintrc --ext js,ts --ignore-pattern='!.*' --ignore-pattern='.workflow/'"
TYPES_CMD="cd extension && npx tsc --noEmit"
TEST_CMD="cd extension && npx jest"   # jest roots = src, so extension/tests/acceptance is not included
AC_CMD="cd extension && npx jest --roots '<rootDir>/tests/acceptance' -t '{id}:'"
AC_ALL_CMD="cd extension && npx jest --roots '<rootDir>/tests/acceptance'"
SECRET_CMD="gitleaks detect --no-git --source . --no-banner"
AUDIT_CMD="cd extension && npm audit --audit-level=high"

# ---------------------------------------------------------------------------

set -uo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "gate: not a git repository" >&2; exit 1; }
cd "$ROOT" || exit 1

ALL_ACS=0
[ "${1:-}" = "--all-acs" ] && ALL_ACS=1

LOCKS=.claude/locks
ACS=.claude/acs-done.txt
mkdir -p .gate
LOG=.gate/last.log
: > "$LOG"

BASE="${GATE_BASE:-}"
if [ -z "$BASE" ]; then
  for ref in origin/main origin/master main master; do
    if b=$(git merge-base HEAD "$ref" 2>/dev/null); then BASE=$b; break; fi
  done
fi

FAILED=()
COUNT=0

log() { printf '%s\n' "$*" | tee -a "$LOG"; }
pass() { log "PASS  $1"; }
fail() { log "FAIL  $1${2:+  ($2)}"; FAILED+=("$1"); }

run_check() { # name, command string
  local name=$1 cmd=$2
  COUNT=$((COUNT + 1))
  if [ -z "$cmd" ]; then fail "$name" "not configured: set it in scripts/gate.sh, or \"none\" to skip on purpose"; return; fi
  if [ "$cmd" = "none" ]; then log "SKIP  $name  (set to none)"; return; fi
  printf '\n===== %s: %s\n' "$name" "$cmd" >> "$LOG"
  if bash -c "$cmd" < /dev/null >> "$LOG" 2>&1; then pass "$name"; else fail "$name" "exit $?, details in $LOG"; fi
}

# Locked tests unchanged, and lock/AC lists only ever appended to.
check_integrity() {
  COUNT=$((COUNT + 1))
  local bad=0 line hash path f missing
  printf '\n===== integrity\n' >> "$LOG"
  if [ -f "$LOCKS" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      line=${line%$'\r'}
      [ -z "$line" ] && continue
      hash=${line%% *}; path=${line#* }
      if [ ! -f "$path" ]; then echo "locked test deleted: $path" >> "$LOG"; bad=1; continue; fi
      [ "$(git hash-object "$path")" = "$hash" ] || { echo "locked test modified: $path" >> "$LOG"; bad=1; }
    done < "$LOCKS"
  fi
  if [ -n "$BASE" ]; then
    for f in "$LOCKS" "$ACS"; do
      git cat-file -e "$BASE:$f" 2>/dev/null || continue
      missing=$(git show "$BASE:$f" | tr -d '\r' | grep -v '^$' \
        | grep -vxF -f <(tr -d '\r' < "$f" 2>/dev/null) || true)
      if [ -n "$missing" ]; then printf 'entries removed or changed in %s:\n%s\n' "$f" "$missing" >> "$LOG"; bad=1; fi
    done
  fi
  if [ $bad -eq 0 ]; then pass "integrity (locked tests, append-only lists)"; else fail "integrity" "a locked test or lock list changed, details in $LOG"; fi
}

# Focus/skip markers added on this branch (committed, uncommitted or untracked).
check_markers() {
  COUNT=$((COUNT + 1))
  local pattern='(^|[^.A-Za-z0-9_])(fit|xit|fdescribe|xdescribe)\(|(describe|it|test)\.(only|skip)\(|@pytest\.mark\.(skip|xfail)|\bt\.Skip\(|#\[ignore\]|@Disabled'
  local hits untracked
  hits=$(git diff "${BASE:-HEAD}" -U0 -- . ':(exclude)*.md' ':(exclude)scripts/gate.sh' 2>/dev/null \
    | grep -E '^\+[^+]' | grep -E "$pattern" || true)
  untracked=$(git ls-files --others --exclude-standard -- . ':(exclude)*.md' ':(exclude).gate' ':(exclude)scripts/gate.sh' 2>/dev/null \
    | while IFS= read -r f; do grep -nHE "$pattern" -- "$f" 2>/dev/null; done || true)
  printf '\n===== test markers\n%s\n%s\n' "$hits" "$untracked" >> "$LOG"
  if [ -z "$hits$untracked" ]; then pass "no focus/skip markers added"; else fail "focus/skip markers added" "details in $LOG"; fi
}

log "gate run $(date -u +%Y-%m-%dT%H:%M:%SZ) head=$(git rev-parse --short HEAD 2>/dev/null || echo none) base=${BASE:-none}"

check_integrity
check_markers
run_check "format" "$FORMAT_CMD"
run_check "lint" "$LINT_CMD"
run_check "types" "$TYPES_CMD"
run_check "tests" "$TEST_CMD"

if [ $ALL_ACS -eq 1 ]; then
  run_check "acceptance (all)" "$AC_ALL_CMD"
elif [ -s "$ACS" ]; then
  while IFS= read -r id || [ -n "$id" ]; do
    id=${id%$'\r'}
    [ -z "$id" ] && continue
    if [ -z "$AC_CMD" ] || [ "$AC_CMD" = "none" ]; then run_check "acceptance $id" "$AC_CMD"
    else run_check "acceptance $id" "${AC_CMD//\{id\}/$id}"; fi
  done < "$ACS"
else
  log "SKIP  acceptance  (no IDs marked done yet)"
fi

run_check "secret scan" "$SECRET_CMD"
run_check "dependency audit" "$AUDIT_CMD"

if [ ${#FAILED[@]} -eq 0 ]; then
  log "GATE: PASS ($COUNT checks)"
  exit 0
fi
log "GATE: FAIL (${#FAILED[@]}/$COUNT): ${FAILED[*]}"
exit 1
