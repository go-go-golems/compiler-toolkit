#!/usr/bin/env bash
# tools/bench/timing.sh — the phases of a timed run in gated (CTK-043): the commands of the repository's timing family
# (.gate.d/50-campaigns.ts), which `tools/bench/uu.sh LABEL …` and `tools/bench-js/uu.sh LABEL …` submit as a `timing`
# request. A request is its build, once, on the gate's cores, then one measure job per item, each on a timing slot of
# uu (tools/uu/README.md, "Timed runs"):
#
#   timing.sh items ARGS…                           the items of the selection, one per line (run by the client)
#   timing.sh build DIR ARGS…                       build the selection into ~/ctk-uu/timing/DIR/work
#   timing.sh measure LABEL COMMIT DIR ITEM ARGS…   time ITEM under tools/uu/timed.sh on the slot gated gave it, from
#                                                   that build; then merge every item measured so far into
#                                                   ~/ctk-uu/results/LABEL.{json,md,csv,state.txt}
#
# ARGS are tools/bench's selection and options, or `bench-js` and tools/bench-js's. The items: tools/bench's kernels one
# by one and its programs by project; tools/bench-js's workloads one by one (js/startup comes with each); `bench-js
# compile-time …` is one item, `compile-time`, with no build (it times the compile itself). Each item's results are
# ~/ctk-uu/results/LABEL/ITEM.json (ITEM with / as -), .md, .csv and timed.sh's .state.txt; the merge puts the items'
# cells together (results.ts combine with parts: each cell with the CPU it ran on).
set -euo pipefail
phase=${1:?usage: $0 items|build|measure …}; shift
n=(node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12288)
runner=tools/bench/bench.ts
compile_time=
# the runner and its arguments: ARGS after the phase's own
pick() {
  if [ "${1:-}" = bench-js ]; then
    runner=tools/bench-js/bench.ts
    shift
    if [ "${1:-}" = compile-time ]; then compile_time=1; shift; fi
  fi
  args=("$@")
}
case $phase in
  items)
    pick "$@"
    if [ -n "$compile_time" ]; then echo compile-time; else exec "${n[@]}" "$runner" items "${args[@]}"; fi
    ;;
  build)
    dir=$HOME/ctk-uu/timing/${1:?DIR}; shift
    pick "$@"
    # a request's directory outlives its jobs; those of two days ago are gone
    find "$HOME/ctk-uu/timing" -mindepth 1 -maxdepth 1 -mtime +2 -exec rm -rf {} + 2> /dev/null || true
    mkdir -p "$dir"
    [ -n "$compile_time" ] && exit 0
    exec "${n[@]}" "$runner" build --work "$dir/work" "${args[@]}"
    ;;
  measure)
    label=${1:?LABEL} commit=${2:?COMMIT} dir=$HOME/ctk-uu/timing/${3:?DIR} item=${4:?ITEM}; shift 4
    pick "$@"
    res=$HOME/ctk-uu/results/$label
    stem=$res/${item//\//-}
    mkdir -p "$res"
    set +e
    if [ -n "$compile_time" ]; then
      CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$stem" "${n[@]}" "$runner" compile-time --work "$dir/work" --label "$label" --out "$stem.json" "${args[@]}"
    else
      # the item last: it narrows the selection to itself (a later --workloads wins)
      CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$stem" "${n[@]}" "$runner" run --no-build --work "$dir/work" --label "$label" --out "$stem.json" "${args[@]}" --workloads "$item"
    fi
    rc=$?
    set -e
    # the merge of every item measured so far, one at a time: the last item's holds them all
    exec 9> "$res.lock"
    flock 9
    if [ -n "$compile_time" ]; then
      for x in json md csv; do [ ! -f "$stem.$x" ] || cp "$stem.$x" "$res.$x"; done
    else
      js=()
      [ "$runner" = tools/bench-js/bench.ts ] && js=(--js-csv "$res.js.csv")
      "${n[@]}" "$runner" report --parts "$res"/*.json --out "$res.json" --md "$res.md" --csv "$res.csv" "${js[@]}" > /dev/null
    fi
    for f in "$res"/*.state.txt; do [ -f "$f" ] && { echo "== $(basename "$f" .state.txt)"; cat "$f"; }; done > "$res.state.txt"
    exit $rc
    ;;
  *)
    echo "$0: no phase $phase (items, build, measure)" >&2
    exit 2
    ;;
esac
