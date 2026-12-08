#!/usr/bin/env bash
# 04-spec-engines.sh — CTK-009 S3: the spec suite on every engine of apps/wasm, one log per engine, as script 01 does,
# plus the RV32 emulator engine (CTK-007 R5's backend on packages/rv32's emulator), which 01 predates.
#   ttmp/.../scripts/04-spec-engines.sh OUT_DIR [ENGINE…]   (engines: interp rv32 emu native checked; default all)
# Run from the repository root. Waits for the machine-sharing rule first. The host-only engines (interp, rv32, emu) run
# in parallel (at most three jobs); native and checked run after them, one at a time (each links 4 objects at a time).
# Prints the summary lines of each log at the end.
set -euo pipefail
out=${1:?usage: $0 OUT_DIR [interp rv32 emu native checked]}
shift
engines=("$@"); [ ${#engines[@]} -eq 0 ] && engines=(interp rv32 emu native checked)
mkdir -p "$out"
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done
run() {
  local e=$1 args
  case $e in
    interp) args=(run spec -w apps/wasm) ;;
    rv32) args=(run spec:rv32 -w apps/wasm) ;;
    emu) args=(run spec:rv32-emu -w apps/wasm) ;;
    native) args=(run spec:native -w apps/wasm) ;;
    checked) args=(run spec:native -w apps/wasm -- --checked) ;;
    *) echo "unknown engine $e" >&2; return 2 ;;
  esac
  npm "${args[@]}" > "$out/$e.log" 2>&1 || echo "$e: npm exited with $?" >> "$out/$e.log"
}
pids=()
for e in "${engines[@]}"; do
  case $e in interp | rv32 | emu) run "$e" & pids+=($!) ;; esac
done
for p in "${pids[@]}"; do wait "$p"; done
for e in "${engines[@]}"; do
  case $e in native | checked) run "$e" ;; esac
done
for e in "${engines[@]}"; do
  echo "== $e"
  grep -E '^(v1|v2):|exited with' "$out/$e.log" || true
done
