#!/usr/bin/env bash
# 09-apps-js-pgo-callgrind.sh — CTK-JS-020 build diary step 5: apps/js's ours-pgo native builds of six bench kernels
# (09-apps-js-pgo-build.ts) and their instruction counts; then QuickJS on the same texts (07-callgrind-qjs.sh).
#   usage: 09-apps-js-pgo-callgrind.sh OUT
set -euo pipefail
OUT=$(realpath -m "${1:?usage: $0 OUT}")
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
mkdir -p "$OUT"; cd "$REPO/apps/js"
batch node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12000 "$HERE/09-apps-js-pgo-build.ts" "$OUT" > "$OUT/pgo-builds.tsv"
while IFS=$'\t' read -r name cmd; do
  echo "ours-pgo-$name: $(valgrind --tool=callgrind --callgrind-out-file="$OUT/cg.pgo-$name.out" $cmd 2>&1 >/dev/null | grep -o 'refs: *[0-9,]*')"
  echo "ours-pgo-$name shared object: $(stat -c %s "$(echo $cmd | awk '{print $2}')") bytes"
done < "$OUT/pgo-builds.tsv"
"$HERE/07-callgrind-qjs.sh" "$OUT/qjs" $(cut -f1 "$OUT/pgo-builds.tsv" | sed "s|.*|$OUT/&.js|")
