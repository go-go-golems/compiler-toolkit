#!/usr/bin/env bash
# Test a current JS test file against a specified commit plus any explicit source overlays.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
work=$(mktemp -d "$s/work/test-XXXXXX")
git archive "$1" apps/js/package.json apps/js/src apps/js/runtime | tar -x -C "$work"
testFile=$2
shift 2
mkdir -p "$work/apps/js/test"
for f in "$testFile" "$@"; do cp "$f" "$work/$f"; done
export TMPDIR=$work CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --test "$work/$testFile"
