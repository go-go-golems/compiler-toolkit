#!/usr/bin/env bash
# 10-gate-requests.sh plan|checkpoint|timing — CTK-JS-022's gate requests, as sent (design §6, §7), from the worktree root.
#   plan        the checkpoint's plan for the files the change touches (before any code; pasted in design §6)
#   checkpoint  the one narrowed checkpoint (sent as r4450)
#   timing      the one timing request, the A/B (sent as r4464); results come back to the ticket's sources/timing/
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); root=$(git -C "$here" rev-parse --show-toplevel); cd "$root"
suites=test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs
case ${1:?plan|checkpoint|timing} in
  plan) npm run -s gate -- plan checkpoint --base origin/main --changed apps/js/src/whole.ts,apps/js/src/narrow.ts,apps/js/src/profile.ts,apps/js/test/respeculate.test.ts,apps/js/test/guarded.ts,apps/js/corpus/respeculate.js ;;
  checkpoint) npm run -s gate -- checkpoint --base origin/main --suites "$suites" --no-supersede --detach ;;
  timing) OUT=$here/sources/timing tools/bench-js/uu.sh js022-osr-ab --workloads kernels,programs --builds node,ours-pgo,ours-pgo-no-osr --rounds 3 ;;
esac
