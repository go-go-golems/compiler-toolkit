#!/usr/bin/env bash
# 19-quickjs-gvn-bisect.sh — which function's GVN breaks QuickJS's native ladder (CTK-015 phase 4a), with ctk-c's
# optimizer bisection variables (apps/c compileProgram → optimizeMid's OptOptions): CTK_OPT_SKIP=licm (passes left out),
# CTK_OPT_FUNCS=LO-HI (gvn, licm and the last simplify only on the module's functions LO..HI-1, in ir.fns order). Each
# try builds qjs with ctk-c and runs QuickJS's 8 runs natively (about 25 s on the laptop, 4 jobs); work in
# apps/c/out/qjs-bisect. (The first run, on 5022921, used the same variables as a local patch named CTK_GVN_RANGE.)
#
#   19-quickjs-gvn-bisect.sh one LO HI        the report's cell for GVN on LO..HI-1
#   19-quickjs-gvn-bisect.sh search [HI=4000] the smallest prefix 0..HI-1 that fails, then that function alone
set -uo pipefail
repo=$(cd "$(dirname "$0")/../../../../../.." && pwd)
one() {
  local w=$repo/apps/c/out/qjs-bisect
  rm -rf "$w"
  (cd "$repo/apps/c" && CTK_OPT_SKIP=licm CTK_OPT_FUNCS=$1-$2 timeout 1200 node --conditions=ctk-source --stack-size=4000 \
    realworld/realworld.ts all quickjs --engines native --offline --no-reference --jobs 4 --work "$w" > /dev/null 2>&1)
  grep '^| QuickJS | 2026' "$w/report.md"
}
case ${1:?one|search} in
one) one "$2" "$3" ;;
search)
  lo=0; hi=${2:-4000}
  while (( hi - lo > 1 )); do
    mid=$(( (lo + hi) / 2 ))
    r=$(one 0 $mid); echo "0-$mid: $r"
    if [[ $r == *"8/8"* ]]; then lo=$mid; else hi=$mid; fi
  done
  echo "first failing prefix: 0-$hi (function index $((hi - 1)))"
  echo "only $((hi - 1)): $(one $((hi - 1)) $hi)"
  ;;
esac
