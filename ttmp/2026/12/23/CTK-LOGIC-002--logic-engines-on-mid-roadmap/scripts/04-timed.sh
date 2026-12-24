#!/usr/bin/env bash
# One timed item of the logic engines on uu, under tools/uu/timed.sh (../gate/55-logic-timing.ts sends it):
#   04-timed.sh items [ITEM…]              the items, one per line; all of them unless some are named
#   04-timed.sh measure LABEL COMMIT ITEM  time ITEM; what it prints goes to ~/ctk-uu/results/LABEL.md
set -euo pipefail
phase=${1:?items|measure}; shift
scripts=$(echo ttmp/2026/12/23/CTK-DATALOG-002*/scripts)
finished=$(echo ttmp/2026/12/24/CTK-DATALOG-003*/scripts/15-with-the-finished-code.py)
case $phase in
  items) if [ $# -gt 0 ]; then printf '%s\n' "$@"; else printf '%s\n' datalog-thirty datalog-first datalog-again datalog-best datalog-dead datalog-endless datalog-variants; fi ;;
  measure)
    label=${1:?LABEL} commit=${2:?COMMIT} item=${3:?ITEM} res=$HOME/ctk-uu/results
    case $item in
      datalog-thirty) cmd=(node --conditions=ctk-source --stack-size=4000 "$scripts/17-thirty.ts" 45) ;;
      datalog-first) cmd=(node --conditions=ctk-source --stack-size=4000 "$scripts/18-first-evaluation.ts" 9) ;;
      datalog-again) cmd=(python3 "$finished" 03-start-again.ts) ;;
      datalog-best) cmd=(python3 "$finished" 04-best-values.ts) ;;
      datalog-dead) cmd=(python3 "$finished" 05-dead-rows.ts) ;;
      datalog-endless) cmd=(python3 "$finished" 06-endless.ts) ;;
      datalog-variants) cmd=(python3 "$finished" 13-variants.ts) ;;
      *) echo "no item $item" >&2; exit 2 ;;
    esac
    mkdir -p "$res/$label"
    bash tools/uu/timed.sh "$res/$label/$item" "${cmd[@]}" > "$res/$label/$item.out"
    exec 9> "$res/$label.lock"; flock 9
    { echo "commit $commit"; for f in "$res/$label"/*.out; do echo "== $(basename "$f" .out)"; cat "$f"; done; } > "$res/$label.md"
    for f in "$res/$label"/*.state.txt; do echo "== $(basename "$f" .state.txt)"; cat "$f"; done > "$res/$label.state.txt" ;;
esac
