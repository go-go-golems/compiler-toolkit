#!/bin/bash
# From the worktree root, batch bash .../04-timing.sh LABEL
set -eu
s=$(realpath "$(dirname "$0")")
export OUT=$(realpath "$s/../sources")/timing
mkdir -p "$OUT"
patch=$s/04-timing.patch
git diff --quiet HEAD -- tools/bench-js/js.ts
git apply "$patch"
trap 'git apply -R "$patch"' EXIT
tools/bench-js/uu.sh "${1:?timing label}" --workloads react-ssr --builds "node,${2:-ssr-combined},ssr-guarded" --rounds 3
