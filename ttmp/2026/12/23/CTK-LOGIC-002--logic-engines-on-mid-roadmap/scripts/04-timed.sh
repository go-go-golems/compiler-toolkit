#!/usr/bin/env bash
# One timed item of the logic engines on uu, under tools/uu/timed.sh (../gate/55-logic-timing.ts sends it):
#   04-timed.sh items [ITEM…]              the items, one per line; all of them unless some are named
#   04-timed.sh measure LABEL COMMIT ITEM  time ITEM; what it prints goes to ~/ctk-uu/results/LABEL.md
set -euo pipefail
phase=${1:?items|measure}; shift
scripts=$(echo ttmp/2026/12/23/CTK-DATALOG-002*/scripts)
case $phase in
  items) if [ $# -gt 0 ]; then printf '%s\n' "$@"; else printf '%s\n' datalog-thirty datalog-first; fi ;;
  measure)
    label=${1:?LABEL} commit=${2:?COMMIT} item=${3:?ITEM} res=$HOME/ctk-uu/results
    case $item in
      datalog-thirty) cmd=("$scripts/17-thirty.ts" 45) ;;
      datalog-first) cmd=("$scripts/18-first-evaluation.ts" 9) ;;
      *) echo "no item $item" >&2; exit 2 ;;
    esac
    mkdir -p "$res/$label"
    bash tools/uu/timed.sh "$res/$label/$item" node --conditions=ctk-source --stack-size=4000 "${cmd[@]}" > "$res/$label/$item.out"
    exec 9> "$res/$label.lock"; flock 9
    { echo "commit $commit"; for f in "$res/$label"/*.out; do echo "== $(basename "$f" .out)"; cat "$f"; done; } > "$res/$label.md"
    for f in "$res/$label"/*.state.txt; do echo "== $(basename "$f" .state.txt)"; cat "$f"; done > "$res/$label.state.txt" ;;
esac
