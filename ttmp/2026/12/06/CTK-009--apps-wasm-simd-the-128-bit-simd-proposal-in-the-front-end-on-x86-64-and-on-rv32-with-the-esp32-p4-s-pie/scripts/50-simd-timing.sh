#!/usr/bin/env bash
# 50-simd-timing.sh — CTK-009: three timed runs of the 13 benchmarks with the SIMD modules beside the scalar ones, and
# ctk-c's modules of the same sources as one more engine. Engines: native clang -O2 (vectorized), native without
# vectorization, wazero's compiler on the scalar and on the -msimd128 modules, wazero's interpreter, ours and
# ours-checked on both kinds of module, and ctkc (ctk-c's modules compiled by our x86-64 backend; CTK-008
# scripts/05-bench-native.ts --keep DIR, with DIR/ctkc/<name>.so linked to DIR/<name>.ctk.so).
# Follows apps/wasm/bench/README.md: waits for a quiet machine, holds ~/.cache/ctk-timing.active while it runs.
# Writes apps/wasm/bench/results/<date>-simd.json/.md, -simd-2, -simd-3; combine with CTK-006 scripts/12-combine-runs.ts.
#   ttmp/.../scripts/50-simd-timing.sh CTKC_DIR        (from the repository root)
set -euo pipefail
CTKC=${1:?usage: 50-simd-timing.sh CTKC_DIR}
FLAG=~/.cache/ctk-timing.active
until [ ! -e "$FLAG" ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done
mkdir -p ~/.cache && touch "$FLAG"
trap 'rm -f "$FLAG"' EXIT
node apps/wasm/bench/build.ts
npm run -s bench:build -w apps/wasm
for i in 1 2 3; do
  echo "== run $i, $(date +%T), load $(cut -d' ' -f1-3 /proc/loadavg)"
  node apps/wasm/bench/run.ts --simd --no-build \
    --extra ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked --extra "ctkc=$CTKC" \
    --out "apps/wasm/bench/results/$(date +%F)-simd.json"
done
echo "== done $(date +%T)"
