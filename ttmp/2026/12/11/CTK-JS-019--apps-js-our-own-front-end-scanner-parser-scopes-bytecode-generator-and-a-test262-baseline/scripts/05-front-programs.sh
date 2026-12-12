#!/usr/bin/env bash
# 05-front-programs.sh — the real programs compiled whole from source by our front end (diary step 5, phase 6):
# tools/bench-js's check of the build ours-front on every program, against node 22.23.5's output. 2:29 on the laptop,
# 11 of 11. The log goes to OUT_DIR/bench-front.log.
#   scripts/05-front-programs.sh [OUT_DIR]
set -euo pipefail
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
OUT=${1:-$(mktemp -d /tmp/ctk-js-019-programs.XXXXXX)}
mkdir -p "$OUT"
cd "$ROOT"
( time node --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check --workloads programs --builds ours-front \
    --jobs "${JOBS:-3}" --work "$OUT/work" ) > "$OUT/bench-front.log" 2>&1
tail -15 "$OUT/bench-front.log"
