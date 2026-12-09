#!/usr/bin/env bash
# tools/bench/uu.sh — a timed benchmark run on uu, from the laptop (README.md): a `timing` request to gated
# (`npm run gate -- timing`, CTK-029 phase 5). gated uploads this worktree to uu, builds the benchmarks on a throughput
# core, runs them under tools/uu/timed.sh on the reserved CPU while the rest of uu keeps to quietCores (no memory-heavy
# job beside it), records the load and the other jobs at the run's start and end, and the results (LABEL.json, .md,
# .csv and timed.sh's .state.txt, from ~/ctk-uu/results/) come back to OUT. gated's `timing` resource is the queue:
# `npm run gate -- explain ID` says what a timed run waits for.
#   tools/bench/uu.sh LABEL [bench options…]     e.g. tools/bench/uu.sh kernels-1 --rounds 3
#   tools/bench/uu.sh LABEL bench-js [options…]  the JS benchmarks instead (tools/bench-js/uu.sh does it)
#   OUT=DIR   where the results come back (default tools/bench/out/results)
# Program workloads build inside the timed command (their run commands come from the build); kernels build before it.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
label=${1:?usage: $0 LABEL [bench options…]}; shift
case $label in */* | .* | '' | *[!A-Za-z0-9._-]*) echo "$0: LABEL '$label' is not a name for results" >&2; exit 2 ;; esac
out=${OUT:-$repo/tools/bench/out/results}
cd "$repo"
exec node tools/gate/bin/gate.ts timing --label "$label" --out "$out" -- "$@"
