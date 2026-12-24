#!/usr/bin/env bash
# One timed item of this ticket on uu, under tools/uu/timed.sh (../gate/57-datalog-removals.ts sends it):
#   08-on-uu.sh items [ITEM…]              the items, one per line; all of them unless some are named
#   08-on-uu.sh measure LABEL COMMIT ITEM  time ITEM; what it prints goes to ~/ctk-uu/results/LABEL.md
#   08-on-uu.sh without-removals           what the item of that name runs: each case, three times, the variants in turns
# `before` in the scripts is the app before this ticket. The folder is not committed:
#   git archive 8b3389e apps/datalog/src | tar -x --strip-components=3 --one-top-level=HERE/before
set -euo pipefail
here=ttmp/2026/12/24/CTK-DATALOG-004--datalog-removing-facts-by-height/scripts
run=(node --expose-gc --conditions=ctk-source --stack-size=4000)
case ${1:?items|measure} in
  items) shift; if [ $# -gt 0 ]; then printf '%s\n' "$@"; else printf '%s\n' without-removals one-edge-less one-edge-less-large long-life fallback share three-ways datalog-first; fi ;;
  without-removals)
    for what in ${CASES:-linear pairs generation both distances insertions compile}; do for k in 1 2 3; do for v in ${VARIANTS:-before now}; do
      "${run[@]}" $here/05-without-removals.ts "$v" "$what"
    done; done; done ;;
  measure)
    label=${2:?LABEL} commit=${3:?COMMIT} item=${4:?ITEM} res=$HOME/ctk-uu/results
    case $item in
      without-removals) cmd=(bash $here/08-on-uu.sh without-removals) ;;
      one-edge-less) cmd=("${run[@]}" $here/03-one-edge-less.ts) ;;
      one-edge-less-large) cmd=("${run[@]}" $here/03-one-edge-less.ts large) ;;
      long-life) cmd=("${run[@]}" $here/04-long-life.ts 300) ;;
      fallback) cmd=("${run[@]}" $here/06-fallback.ts) ;;
      share) cmd=("${run[@]}" $here/10-share.ts) ;;
      three-ways) cmd=("${run[@]}" $here/07-three-ways.ts) ;;
      datalog-first) cmd=("${run[@]}" ttmp/2026/12/23/CTK-DATALOG-002*/scripts/18-first-evaluation.ts 9) ;;
      *) echo "no item $item" >&2; exit 2 ;;
    esac
    mkdir -p "$res/$label"
    bash tools/uu/timed.sh "$res/$label/$item" "${cmd[@]}" > "$res/$label/$item.out"
    exec 9> "$res/$label.lock"; flock 9
    { echo "commit $commit"; for f in "$res/$label"/*.out; do echo "== $(basename "$f" .out)"; cat "$f"; done; } > "$res/$label.md"
    for f in "$res/$label"/*.state.txt; do echo "== $(basename "$f" .state.txt)"; cat "$f"; done > "$res/$label.state.txt" ;;
esac
