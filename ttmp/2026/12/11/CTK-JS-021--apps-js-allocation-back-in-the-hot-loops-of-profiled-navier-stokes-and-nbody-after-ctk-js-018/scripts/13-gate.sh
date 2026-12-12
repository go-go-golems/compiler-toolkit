#!/usr/bin/env bash
# 13-gate.sh plan|checkpoint|timing|wait ID — diary steps 6 and 8: the gate requests, exactly as sent from the worktree.
set -euo pipefail
cd "$(dirname "$0")/../../../../../.."
SUITES=test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs
case $1 in
  plan) npm run -s gate -- plan checkpoint --base 08bafb2 ;;
  checkpoint) npm run -s gate -- checkpoint --base 08bafb2 --no-supersede --detach --suites $SUITES ;;   # r4370 (cancelled), r4505
  timing) OUT=${OUT:?results dir} tools/bench-js/uu.sh js021-after --workloads kernels,programs --rounds 3 --builds node,ours,ours-pgo,ours-wasm,ours-pgo-wasm ;;   # r4384
  wait) npm run -s gate -- wait "$2" ;;
esac
