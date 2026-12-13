#!/usr/bin/env bash
# Only for the lifetime of the build from r4774 on uu. For a fresh build use 02-timing.sh.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
git diff --quiet HEAD -- tools/bench/timing.sh
git apply "$s/04-reuse.patch"
trap 'git apply -R "$s/04-reuse.patch"' EXIT
bash "$s/02-timing.sh" "js043-remeasure-${1:?new suffix}"
