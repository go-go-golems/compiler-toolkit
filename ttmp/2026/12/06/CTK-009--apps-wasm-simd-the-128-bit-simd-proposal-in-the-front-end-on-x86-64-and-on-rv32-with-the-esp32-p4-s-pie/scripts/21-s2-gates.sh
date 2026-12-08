#!/usr/bin/env bash
# 21-s2-gates.sh — the gates of CTK-009 S2 (SIMD on x86-64) before a commit, one log each in OUT_DIR:
#   - the spec suite on every engine (script 01: interpreter, native, native --checked, rv32);
#   - the benchmark gate (script 02: build the modules and our two builds, checksums against native, the alloc
#     fingerprint), with the fingerprint's scalar lines compared to BASELINE (lines of *.simd.wasm builds left out);
#   - the SIMD benchmarks' checksums (script 22);
#   - CTK-006 script 26 (x64 and x64-checked) over the C compiler's corpus directories given after --corpus.
# Every step waits for the machine to be free of timing runs first (scripts 01 and 02 do). Run from the repository root:
#   ttmp/.../scripts/21-s2-gates.sh OUT_DIR BASELINE_FINGERPRINT [--corpus DIR…] [--skip spec,bench,corpus]
set -euo pipefail
out=${1:?usage: $0 OUT_DIR BASELINE_FINGERPRINT [--corpus DIR…] [--skip spec,bench,corpus]}
base=${2:?baseline fingerprint}
shift 2
corpus=()
skip=""
while [ $# -gt 0 ]; do
  case $1 in
    --corpus) shift; while [ $# -gt 0 ] && [ "${1#--}" = "$1" ]; do corpus+=("$1"); shift; done ;;
    --skip) skip=$2; shift 2 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
mkdir -p "$out"
here=$(dirname "$0")
ctk6=$(echo ttmp/2026/12/05/CTK-006*/scripts)
wait_free() {
  until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done
}
case ",$skip," in *,spec,*) ;; *)
  bash "$here/01-spec-all-engines.sh" "$out/spec" > "$out/spec.txt" 2>&1 || echo "spec: exit $?" >> "$out/spec.txt" ;;
esac
case ",$skip," in *,bench,*) ;; *)
  bash "$here/02-bench-checksums-fingerprint.sh" "$out/bench" > "$out/bench.txt" 2>&1 || echo "bench: exit $?" >> "$out/bench.txt"
  # the scalar builds' fingerprint against the baseline: a build's lines run from its "asm" line to the next one
  scalar() { awk '/: asm |: THROWS /{keep = ($1 !~ /\.simd\.wasm$/)} keep' "$1"; }
  if diff <(scalar "$base") <(scalar "$out/bench/fingerprint.txt") > "$out/fingerprint.diff"; then
    echo "fingerprint: scalar builds identical to the baseline" >> "$out/bench.txt"
  else
    echo "fingerprint: scalar builds DIFFER from the baseline (fingerprint.diff)" >> "$out/bench.txt"
  fi
  wait_free
  bash "$here/22-simd-checksums.sh" > "$out/simd-checksums.txt" 2>&1 || echo "simd checksums: exit $?" >> "$out/simd-checksums.txt"
  ;;
esac
case ",$skip," in *,corpus,*) ;; *)
  if [ ${#corpus[@]} -gt 0 ]; then
    wait_free
    node --conditions=ctk-source --stack-size=4000 "$ctk6/26-compile-wasm-batch.ts" --jobs 4 --backends x64,x64-checked "${corpus[@]}" > "$out/corpus.txt" 2>&1 ||
      echo "corpus: exit $?" >> "$out/corpus.txt"
  fi
  ;;
esac
for f in spec.txt bench.txt simd-checksums.txt; do [ -e "$out/$f" ] && { echo "== $f"; cat "$out/$f"; }; done
[ -e "$out/corpus.txt" ] && { echo "== corpus.txt"; tail -8 "$out/corpus.txt"; }
true
