#!/usr/bin/env bash
# 05-build-both.sh BEFORE_TREE AFTER_TREE OUT — diary step 1: the profiled builds of navier-stokes and nbody in two
# worktrees (BEFORE: c028429, e.g. compiler-toolkit-wt/js-018i-base; AFTER: this branch or 08bafb2), into OUT/before and
# OUT/after (bench.ts's work dirs: listings, profiles, .pgo.so, .pgo.wasm).
set -euo pipefail
before=$1 after=$2 out=$3
for side in before after; do
  tree=${!side}
  (cd "$tree" && node --conditions=ctk-source tools/bench-js/bench.ts build --workloads navier-stokes,nbody --builds ours-pgo,ours-pgo-wasm --work "$out/$side") &
done
wait
