#!/usr/bin/env bash
# One timed item of this ticket on uu, under tools/uu/timed.sh (../gate/58-datalog-005.ts sends it):
#   06-on-uu.sh items [ITEM…]              the items, one per line; those of part A unless some are named
#   06-on-uu.sh measure LABEL COMMIT ITEM  time ITEM; what it prints goes to ~/ctk-uu/results/LABEL.md
# `before` in the scripts is the app before this ticket. The folder is not committed:
#   git archive 047842b apps/datalog/src | tar -x --strip-components=3 --one-top-level=HERE/before
set -euo pipefail
here=ttmp/2026/12/24/CTK-DATALOG-005--datalog-removals-in-linear-memory-count-and-sum/scripts
run=(node --expose-gc --conditions=ctk-source --stack-size=4000)
case ${1:?items|measure} in
  items) shift; if [ $# -gt 0 ]; then printf '%s\n' "$@"; else printf '%s\n' modules edges table weights; fi ;;
  measure)
    label=${2:?LABEL} commit=${3:?COMMIT} item=${4:?ITEM} res=$HOME/ctk-uu/results
    case $item in
      modules) cmd=("${run[@]}" $here/03-modules.ts $here/before) ;;
      edges|table) cmd=("${run[@]}" $here/05-removals.ts "$item") ;;
      weights) cmd=("${run[@]}" $here/02-weights.ts) ;;
      *) echo "no item $item" >&2; exit 2 ;;
    esac
    mkdir -p "$res/$label"
    bash tools/uu/timed.sh "$res/$label/$item" "${cmd[@]}" > "$res/$label/$item.out"
    exec 9> "$res/$label.lock"; flock 9
    { echo "commit $commit"; for f in "$res/$label"/*.out; do echo "== $(basename "$f" .out)"; cat "$f"; done; } > "$res/$label.md"
    for f in "$res/$label"/*.state.txt; do echo "== $(basename "$f" .state.txt)"; cat "$f"; done > "$res/$label.state.txt" ;;
esac
