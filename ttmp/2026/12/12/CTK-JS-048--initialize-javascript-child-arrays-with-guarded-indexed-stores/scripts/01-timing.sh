#!/usr/bin/env bash
# From the repository root under batch. The benchmark adapter is the same as CTK-JS-043.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
patch=$(realpath ttmp/2026/12/12/CTK-JS-043--*/scripts/01-baseline.patch)
label=${1:?supply a fresh results label}
export OUT="$s/../sources"
test ! -e "$OUT/$label.json"
git diff --quiet HEAD -- tools/bench-js/js.ts tools/bench-js/bench.ts
git apply "$patch"
trap 'git apply -R "$patch"' EXIT
tools/bench-js/uu.sh "$label" --workloads react-ssr --builds node,ours-pgo,ssr-iteration --rounds 3
