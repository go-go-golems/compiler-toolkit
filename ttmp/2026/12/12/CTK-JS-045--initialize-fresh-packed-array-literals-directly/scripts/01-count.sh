#!/usr/bin/env bash
# From repo root: batch bash .../01-count.sh REVISION TICKET
# A committed snapshot separates consecutive changes in the same worktree.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
rev=$(git rev-parse "$1^{commit}")
out=$(realpath "$2/sources")
pin=$(realpath ttmp/2026/12/12/CTK-JS-044--*/scripts/work)
bash "$pin/../01-input.sh"
mkdir -p "$s/work"
work=$(mktemp -d "$s/work/run-XXXXXX")
git archive "$rev" apps/js/package.json apps/js/src apps/js/runtime | tar -x -C "$work"
cp "$s/02-count.ts" "$work/"
export TMPDIR=$work CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$work/02-count.ts" "$pin" "$rev" > "$work/count.json"
cp "$work/count.json" "$out/count.json"
