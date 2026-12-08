#!/usr/bin/env bash
# 05-gates.sh — CTK-013: the gates before a commit that changes compiler code, one after another (at most a few cores
# at a time), each with its summary lines in OUT/gates.txt and its full output in OUT/<gate>.log.
#   ttmp/.../scripts/05-gates.sh OUT [tests] [check] [spec] [native] [checked] [legalize] [legalize-unroll]
#     [legalize-vec] [rv32]   (default: tests spec native checked legalize rv32)
set -uo pipefail
OUT=${1:?usage: $0 OUT [gate…]}; shift
mkdir -p "$OUT"
cd "$(git rev-parse --show-toplevel)/apps/wasm"
gates=("$@"); [ ${#gates[@]} -eq 0 ] && gates=(tests spec native checked legalize rv32)
run() { # name, command…
  local name=$1; shift
  local t0=$SECONDS
  "$@" > "$OUT/$name.log" 2>&1; local rc=$?
  { echo "== $name (exit $rc, $((SECONDS - t0)) s): $*"; grep -E '^(ℹ (pass|fail)|v[12]: |total|.*passed.*failed)' "$OUT/$name.log" | tail -8; } >> "$OUT/gates.txt"
}
for g in "${gates[@]}"; do
  case $g in
    tests) run tests npm test ;;
    check) run check npm run check ;;
    spec) run spec npm run spec ;;
    native) run native npm run spec -- --native ;;
    checked) run checked npm run spec -- --native --checked ;;
    legalize) run legalize npm run spec -- --legalize bounds,checks ;;
    legalize-unroll) run legalize-unroll npm run spec -- --legalize unroll,bounds,checks ;;
    legalize-vec) run legalize-vec npm run spec -- --legalize vectorize,unroll,bounds,checks ;;
    rv32) run rv32 npm run spec:rv32-emu ;;
    *) echo "unknown gate $g" >&2; exit 2 ;;
  esac
done
echo "done" >> "$OUT/gates.txt"
