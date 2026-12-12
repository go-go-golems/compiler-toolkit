#!/usr/bin/env bash
# 07-gate-checkpoint.sh — the narrowed checkpoints of the PR (diary steps 6–8), x86-64 and native only: the JS suites the
# change reaches and tools/gate's own (the shared .gate.d/10-suites-packages.ts changed only for the ladder's keys).
#   scripts/07-gate-checkpoint.sh all     the full narrowed set (r4306, r4321)
#   scripts/07-gate-checkpoint.sh rerun   only tools/gate and test262/js (r4494: test262/js is not in checkpoint's
#                                         plan, so --also adds it by name; --suites alone dropped it, r4492)
# The verdicts are in sources/gate-r4306.txt, gate-r4321.txt, gate-r4494.txt.
set -euo pipefail
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$ROOT"
case "${1:-all}" in
  all) npm run gate -- checkpoint --base origin/main --arch x64 --detach \
         --suites test/apps/js,typecheck/apps/js,test/tools/bench-js,typecheck/tools/bench-js,test/tools/gate,typecheck/tools/gate,ladder/js,bench-js,stress/js-gc,bench-js-programs,front/js,test262/js ;;
  rerun) npm run gate -- checkpoint --base origin/main --arch x64 --detach --suites test/tools/gate --also test262/js ;;
  *) echo "usage: $0 all|rerun" >&2; exit 2 ;;
esac
