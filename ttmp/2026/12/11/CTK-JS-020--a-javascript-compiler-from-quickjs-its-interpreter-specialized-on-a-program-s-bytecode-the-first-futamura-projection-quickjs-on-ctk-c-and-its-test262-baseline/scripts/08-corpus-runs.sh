#!/usr/bin/env bash
# 08-corpus-runs.sh — CTK-JS-020 build diary steps 3 and 5: apps/js's corpus through QuickJS on ctk-c, interpreted
# (interp, against node's stdout) and specialized (spec, against interp's; each item a build of QuickJS with the
# program, about a minute, --jobs of them at once in child processes of 12 GB heaps).
#   usage: 08-corpus-runs.sh OUT [JOBS]
set -euo pipefail
OUT=${1:?usage: $0 OUT [JOBS]}
JOBS=${2:-6}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
mkdir -p "$OUT"; cd "$REPO/apps/qjs"
N=(node --conditions=ctk-source --stack-size=4000)
"${N[@]}" tools/corpus.ts $("${N[@]}" tools/corpus.ts --list-items | grep '^interp/') --jobs 8 --records "$OUT/corpus-interp.records" > "$OUT/corpus-interp.log" 2>&1 || true
"${N[@]}" --max-old-space-size=16000 tools/corpus.ts $("${N[@]}" tools/corpus.ts --list-items | grep '^spec/') --jobs "$JOBS" --records "$OUT/corpus-spec.records" > "$OUT/corpus-spec.log" 2>&1 || true
grep '^qjs/corpus' "$OUT"/corpus-*.log
# functions specialized, stubbed and bound over the spec items that pass
grep '^pass spec' "$OUT/corpus-spec.log" | sed 's/.*: \([0-9]*\) of \([0-9]*\) functions specialized (\([0-9]*\) with a stub), \([0-9]*\) bound/\1 \2 \3 \4/' \
  | awk '{s+=$1;t+=$2;st+=$3;b+=$4} END {print s" specialized of "t" functions, "st" stubs, "b" bound"}'
