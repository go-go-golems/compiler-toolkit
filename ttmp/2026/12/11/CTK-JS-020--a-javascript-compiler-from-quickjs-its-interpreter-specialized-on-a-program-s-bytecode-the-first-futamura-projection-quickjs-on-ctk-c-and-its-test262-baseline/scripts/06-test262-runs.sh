#!/usr/bin/env bash
# 06-test262-runs.sh — CTK-JS-020 build diary step 3: the test262 baseline (CTK-JS-019's pin and selection) on QuickJS
# interpreted (ctk-c, native) and the node reference column, and the bytecode walk check; the corpus's walk check.
# Records and summaries into OUT (sources/ keeps the summaries).
#   usage: 06-test262-runs.sh OUT
set -euo pipefail
OUT=${1:?usage: $0 OUT}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
mkdir -p "$OUT"; cd "$REPO/apps/qjs"
N=(node --conditions=ctk-source --stack-size=4000)
"${N[@]}" tools/test262.ts --engines interp --jobs 8 --summary "$OUT/t262-interp.json" --records "$OUT/t262-interp.records" 2>&1 | tail -45
"${N[@]}" tools/test262.ts --engines node --jobs 8 --summary "$OUT/t262-node.json" --records "$OUT/t262-node.records" > "$OUT/t262-node.log" 2>&1
"${N[@]}" tools/test262.ts --walk-check --jobs 6 --records "$OUT/t262-walk.records" 2>&1 | tail -12
"${N[@]}" src/cli.ts walk-check ../js/corpus/*.js > "$OUT/walk-corpus.txt" 2>&1 || true
