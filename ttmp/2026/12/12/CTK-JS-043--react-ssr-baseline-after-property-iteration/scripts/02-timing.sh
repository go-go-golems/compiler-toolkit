#!/usr/bin/env bash
# Invoke from the repository root with batch. Only the React SSR timing item is requested.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
label=${1:?supply a new label}
export OUT=$(dirname "$s")/sources
mkdir -p "$OUT"
test ! -e "$OUT/$label.json"
git diff --quiet HEAD -- tools/bench-js/js.ts tools/bench-js/bench.ts
git apply "$s/01-baseline.patch"
trap 'git apply -R "$s/01-baseline.patch"' EXIT
tools/bench-js/uu.sh "$label" --workloads react-ssr --builds node,ours-pgo,ssr-iteration --rounds 3
