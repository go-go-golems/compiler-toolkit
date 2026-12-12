#!/usr/bin/env bash
# 03-after-measures.sh — CTK-JS-022 on the final compiler (laptop, counts and sizes, not timings): the bailout census
# with OSR versions, then React's profiled native build with and without them (the .so's bytes are in its compile
# record). Usage: scripts/03-after-measures.sh WORK   (run from the ticket directory)
set -euo pipefail
work=${1:?usage: $0 WORK}
here=$(cd "$(dirname "$0")/.." && pwd)
repo=$(cd "$here/../../../../.." && pwd)
mkdir -p "$work/tmp"
export TMPDIR=$work/tmp
node --conditions=ctk-source --max-old-space-size=8192 "$here/scripts/01-bailout-census.ts" "$work/census" > "$here/sources/03-bailout-census-osr.txt" 2>&1
cd "$repo"
node --conditions=ctk-source tools/bench-js/bench.ts build --workloads react-ssr --builds ours-pgo,ours-pgo-no-osr --work "$work/bench" > "$here/sources/03-react-build.txt" 2>&1
for f in "$work"/bench/js/react-ssr-*.pgo*.native.compile.json; do echo "$(basename "$f") $(cat "$f")"; done >> "$here/sources/03-react-build.txt"
