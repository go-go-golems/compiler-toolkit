#!/usr/bin/env bash
# 04-calib-across-slots.sh — CTK-043 calibration C2: does a split request's cell depend on the slot it ran on, or on
# how many slots measure at once (options 1 and 3)?
#
# The timing family's three commands for a gated `timing` request (the ticket's gate/56-calib-across-slots.ts links
# them; `npm run gate -- timing --label L -- N`): its items are N repetitions of one probe set, rep-1 … rep-N, which
# gated spreads over the open timing slots, each measured under tools/uu/timed.sh on its slot from one build:
#
#   04-calib-across-slots.sh items N
#   04-calib-across-slots.sh build DIR
#   04-calib-across-slots.sh measure LABEL COMMIT DIR ITEM
#
# The probe set is C1's (scripts/01-calib-in-group.sh): 8 C kernels of tools/bench (clang -O2) and 6 JS workloads of
# tools/bench-js (node and ours), 5 rounds. Each item's results: ~/ctk-uu/results/LABEL/ITEM-{c,js}.json, with the CPU
# it ran on; scripts/05-calib-across-slots-report.js compares them per CPU.
set -euo pipefail
phase=${1:?usage: items|build|measure …}; shift
n=(node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12288)
K=fib,sieve,matmul,nbody,sha256,quicksort,jacobi2d,binary_trees
J=fib,strbuild,arrays,closures,splay,richards
case $phase in
  items) for i in $(seq 1 "${1:-6}"); do echo "rep-$i"; done ;;
  build)
    dir=$HOME/ctk-uu/timing/${1:?DIR}
    mkdir -p "$dir"
    "${n[@]}" tools/bench/bench.ts build --workloads $K --builds clang --work "$dir/c"
    "${n[@]}" tools/bench-js/bench.ts build --workloads $J --builds node,ours --work "$dir/js"
    ;;
  measure)
    label=${1:?LABEL} commit=${2:?COMMIT} dir=$HOME/ctk-uu/timing/${3:?DIR} item=${4:?ITEM}
    res=$HOME/ctk-uu/results/$label
    mkdir -p "$res"
    CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$res/$item" bash -c '
      "$@" tools/bench/bench.ts run --no-build --workloads '"$K"' --builds clang --rounds 5 --calls 5 --warmup 1 --work "'"$dir"'/c" --label "'"$item"'-c" --out "'"$res/$item"'-c.json" &&
      "$@" tools/bench-js/bench.ts run --no-build --workloads '"$J"' --builds node,ours --rounds 5 --work "'"$dir"'/js" --label "'"$item"'-js" --out "'"$res/$item"'-js.json"' probe "${n[@]}"
    ;;
  *) echo "no phase $phase" >&2; exit 2 ;;
esac
