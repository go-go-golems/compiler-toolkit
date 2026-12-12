#!/usr/bin/env bash
# 13-rerun-failed.sh fast|gc — CTK-JS-022: the files that failed in r4450, one at a time under `batch`: the corpus
# inventories in both checks modes (fast), with the focused test and, for js.ts's merge, bench-js's; or the GC stress
# file (gc, native, 5 to 10 minutes). From anywhere in the worktree.
set -uo pipefail
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); cd "$root/apps/js"; bad=0
t() { echo "== checks=$1 ${*:2}"; TK_CHECKS=$1 batch node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 "${@:2}" 2>&1 | grep -E "^✖|^✔|Error|ℹ (pass|fail)"; [ "${PIPESTATUS[0]}" = 0 ] || bad=1; }
case ${1:?fast|gc} in
  fast) for f in tjs generic-tjs generic-coverage-1 generic-coverage-2 generic-coverage-3; do t 0 "test/$f.test.ts"; t 1 "test/$f.test.ts"; done
        t 0 test/respeculate.test.ts; cd "$root/tools/bench-js"; t 0 test/bench-js.test.ts ;;
  gc) t 0 test/stress/gc-native-3.test.ts ;;
esac
echo "exit $bad"; exit $bad
