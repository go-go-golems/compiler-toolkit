#!/usr/bin/env bash
# CTK-007 R4: the correctness gates, one after the other, each after the machine-sharing wait (no timing session of
# another agent running). Run from the repository root. Prints one summary line per gate; the full logs go to
# $OUT (default /tmp/ctk-r4-gates) as <gate>.log.
#   scripts/80-gates.sh [gate…]
# gates: test (root npm test), spec (interpreter), native, native-checked, rv32 (legalized IR on the interpreter),
#        rv32-emu (the RV32 backend on packages/rv32's emulator); default: all of them.
# Each spec gate must end with "v1: 18830 passed, 0 failed" and "v2: 27343 passed, 0 failed".
set -uo pipefail
OUT=${OUT:-/tmp/ctk-r4-gates}
mkdir -p "$OUT"
gates=("$@")
[ ${#gates[@]} -eq 0 ] && gates=(test spec native native-checked rv32 rv32-emu)
wait_quiet() {
  until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do
    sleep 15
  done
}
run_gate() {
  local g=$1 log=$OUT/$1.log t0 rc
  wait_quiet
  t0=$(date +%s)
  case "$g" in
    test) npm test >"$log" 2>&1 ;;
    spec) (cd apps/wasm && npm run spec) >"$log" 2>&1 ;;
    native) (cd apps/wasm && npm run spec:native) >"$log" 2>&1 ;;
    native-checked) (cd apps/wasm && npm run spec:native -- --checked) >"$log" 2>&1 ;;
    rv32) (cd apps/wasm && npm run spec:rv32) >"$log" 2>&1 ;;
    rv32-emu) (cd apps/wasm && npm run spec:rv32-emu) >"$log" 2>&1 ;;
    *) echo "unknown gate $g" >&2; return 2 ;;
  esac
  rc=$?
  local summary
  if [ "$g" = test ]; then
    summary=$(grep -E "^ℹ (pass|fail) " "$log" | paste -sd" ")
  else
    summary=$(grep -E '^v[12]: [0-9]+ passed' "$log" | sed -E 's/ \(.*//' | paste -sd';')
  fi
  echo "$(date +%H:%M:%S) $g rc=$rc $(( $(date +%s) - t0 ))s: $summary"
}
for g in "${gates[@]}"; do run_gate "$g"; done
