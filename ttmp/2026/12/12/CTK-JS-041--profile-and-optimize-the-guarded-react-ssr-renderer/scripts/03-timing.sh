#!/bin/bash
# Run on the baseline and changed revision with distinct labels, from the worktree root.
set -eu
s=$(realpath "$(dirname "$0")")
export OUT=$(realpath "$s/../sources")/timing
mkdir -p "$OUT"
patch=$(realpath "$s"/../../CTK-JS-040--*/scripts/04-timing.patch)
git diff --quiet HEAD -- tools/bench-js/js.ts
git apply "$patch"
trap 'git apply -R "$patch"' EXIT
tools/bench-js/uu.sh "${1:?timing label}" --workloads react-ssr --builds node,ssr-guarded --rounds 3
