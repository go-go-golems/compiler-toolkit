#!/usr/bin/env bash
# Only for the lifetime of the build from r4842 on uu. For a fresh build use 01-timing.sh.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
git diff --quiet HEAD -- tools/bench/timing.sh
git apply "$s/03-reuse.patch"
trap 'git apply -R "$s/03-reuse.patch"' EXIT
bash "$s/01-timing.sh" "js048-remeasure-${1:?new suffix}"
