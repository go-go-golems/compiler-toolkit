#!/bin/bash
# From the worktree root, batch bash .../01-loads.sh
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
mkdir -p "$s/work"
export TMPDIR=$s/work CTK_THIRD_PARTY=$p CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/01-loads.ts" "$p" > "$s/work/loads.json"
cp "$s/work/loads.json" "$s/../sources/loads.json"
