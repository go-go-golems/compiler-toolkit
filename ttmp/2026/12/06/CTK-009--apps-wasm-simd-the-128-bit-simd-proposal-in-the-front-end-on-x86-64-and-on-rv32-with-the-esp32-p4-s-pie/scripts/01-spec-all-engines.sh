#!/usr/bin/env bash
# 01-spec-all-engines.sh — the spec suite on every engine of apps/wasm, one log per engine, for comparing counts
# before and after a change. Waits until no timing run or benchmark is active on the machine (the sharing rule), then
# runs the engines one after the other: the interpreter, x86-64 (default and checked builds), RV32 legalization.
#   ttmp/.../scripts/01-spec-all-engines.sh OUT_DIR [ENGINE…]     (engines: interp native checked rv32; default all)
# Run from the repository root. Prints the summary lines of each log at the end.
set -euo pipefail
out=${1:?usage: $0 OUT_DIR [interp native checked rv32]}
shift
engines=("$@"); [ ${#engines[@]} -eq 0 ] && engines=(interp native checked rv32)
mkdir -p "$out"
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done
for e in "${engines[@]}"; do
  case $e in
    interp) args=(run spec -w apps/wasm) ;;
    native) args=(run spec:native -w apps/wasm) ;;
    checked) args=(run spec:native -w apps/wasm -- --checked) ;;
    rv32) args=(run spec:rv32 -w apps/wasm) ;;
    *) echo "unknown engine $e" >&2; exit 2 ;;
  esac
  npm "${args[@]}" > "$out/$e.log" 2>&1 || echo "$e: npm exited with $?" >> "$out/$e.log"
done
for e in "${engines[@]}"; do
  echo "== $e"
  grep -E '^(v1|v2):|exited with' "$out/$e.log" || true
done
