#!/usr/bin/env bash
# scripts/lock.sh: append-only locks. The agent may lock; only a human unlocks.
#
#   bash scripts/lock.sh test <file>...   lock test files (stores their git blob hash)
#   bash scripts/lock.sh ac <ID>...       mark AC/NF IDs done; their acceptance tests must keep passing
#
# To unlock or fix a locked test: a human edits .claude/locks by hand, then
# re-runs `lock.sh test`. That change is visible in review (CODEOWNERS).

set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

LOCKS=.claude/locks
ACS=.claude/acs-done.txt
mkdir -p .claude
touch "$LOCKS" "$ACS"

usage() { sed -n '2,8p' "$0" >&2; exit 2; }

kind=${1:-}
[ $# -ge 2 ] || usage
shift

case "$kind" in
  test)
    for f in "$@"; do
      f=${f//\\//}; f=${f#./}
      [ -f "$f" ] || { echo "no such file: $f" >&2; exit 1; }
      if tr -d '\r' < "$LOCKS" | awk -v p="$f" 'substr($0, index($0, " ") + 1) == p { found = 1 } END { exit !found }'; then
        echo "already locked: $f (unlocking is human-only)" >&2; exit 1
      fi
      printf '%s %s\n' "$(git hash-object "$f")" "$f" >> "$LOCKS"
      echo "locked $f"
    done
    ;;
  ac)
    for id in "$@"; do
      if tr -d '\r' < "$ACS" | grep -qxF "$id"; then echo "already done: $id"
      else printf '%s\n' "$id" >> "$ACS"; echo "marked done $id"; fi
    done
    ;;
  *) usage ;;
esac
