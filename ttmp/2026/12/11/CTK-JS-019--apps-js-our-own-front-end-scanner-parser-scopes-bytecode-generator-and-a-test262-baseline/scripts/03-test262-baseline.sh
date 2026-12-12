#!/usr/bin/env bash
# 03-test262-baseline.sh — test262's language/ through our front end (diary steps 3–5): fetch the pinned commit if it is
# not there, then run ign (every test) and native (every 8th test) with records and the JSON summary.
#   scripts/03-test262-baseline.sh [OUT_DIR] [-- runner args…]
# OUT_DIR (default: a new directory under /tmp) gets records.jsonl, summary.json, run.log. Runner args narrow it:
#   scripts/03-test262-baseline.sh /tmp/t -- language/expressions/assignment --engines ign
# The baseline in sources/ was made by `--jobs 7` on the laptop: ign 9,688 of 18,229, native 1,163 of 2,279, 10:07.
set -euo pipefail
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
OUT=${1:-$(mktemp -d /tmp/ctk-js-019-test262.XXXXXX)}
shift || true
[ "${1:-}" = "--" ] && shift
mkdir -p "$OUT"
cd "$ROOT/apps/js"
node --conditions=ctk-source tools/test262.ts fetch >/dev/null
rm -f "$OUT/records.jsonl"
( time node --conditions=ctk-source --stack-size=4000 tools/test262.ts --jobs "${JOBS:-7}" \
    --records "$OUT/records.jsonl" --summary "$OUT/summary.json" "$@" ) > "$OUT/run.log" 2>&1
grep -E "tests in|pass$|total$" "$OUT/run.log"
echo "records, summary and log in $OUT"
