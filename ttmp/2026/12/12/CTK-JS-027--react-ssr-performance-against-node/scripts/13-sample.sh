#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work/sample
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$old/pinned CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 ttmp/2026/12/10/CTK-JS-017*/scripts/v8c-07-build-native.ts "$w" "$old/pinned/react-ssr200.js" "$old/pinned/react-ssr.json"
gprofng collect app -p hi -o "$w/react.er" "$w/native/ctkc-wasi" "$w/react-ssr200.so" program >"$w/raw"
sed '/^Creating experiment directory /d' "$w/raw" >"$w/output"
diff "$old/../sources/react-ssr200.stdout" "$w/output"
gprofng display text -functions "$w/react.er" >"$w/functions.txt"
