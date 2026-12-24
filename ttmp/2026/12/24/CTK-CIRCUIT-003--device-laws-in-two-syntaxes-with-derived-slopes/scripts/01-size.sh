#!/usr/bin/env bash
# Operations per level, bytes of Wasm and tries per sample of the
# examples with a device: at a commit (default: the hand-written laws
# of PR #140) and in the working tree. And the size of the bundles.
#   scripts/01-size.sh [COMMIT]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
ref=${1:-1b0de6c95070f2c29ff657c6f82edb0191a90ffd}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/before/apps" "$work/after/apps"
git -C "$root" archive "$ref" apps/circuit LICENSE | tar -x -C "$work/before"
cp -r "$root/apps/circuit" "$work/after/apps/"; cp "$root/LICENSE" "$work/after/"
for side in before after; do
  ln -s "$root/node_modules" "$work/$side/node_modules"
  cp "$here/size.ts" "$work/$side/apps/circuit/size.ts"
  ( cd "$work/$side/apps/circuit"
    node --conditions=ctk-source size.ts > "$work/$side.txt" ) &
  ( cd "$work/$side/apps/circuit"
    node build.mjs > /dev/null
    wc -c dist/circuit.cjs dist/engine.cjs | sed '$d' > "$work/$side.size" ) &
done
wait
echo "circuit | operations knob/point/try/after | bytes | tries: before, after"
paste -d'\t' "$work/before.txt" "$work/after.txt" |
  awk -F'\t' '{ split($2, a, "/"); split($6, b, "/")
    printf "%-46s %-15s %-15s %+5.1f %%  %d %d  %s %s\n", $1, $2, $6, (b[3] / a[3] - 1) * 100, $3, $7, $4, $8 }'
echo; paste "$work/before.size" "$work/after.size"
