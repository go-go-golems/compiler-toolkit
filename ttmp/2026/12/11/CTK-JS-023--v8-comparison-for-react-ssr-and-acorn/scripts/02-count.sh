#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/pinned
mkdir -p "$w"
export CTK_THIRD_PARTY=$w TMPDIR=$w CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
run() { node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$@"; }
for k in "$@"; do
  if ! test -f "$w/$k.json"; then run "$s/01-input.ts" "$w" "$k"; fi
  n=6
  if [[ $k == acorn-parse ]]; then n=2; fi
  for i in "$n" 1; do
    b=$w/$k$i
    run ttmp/2026/12/10/CTK-JS-017*/scripts/v8c-07-build-native.ts "$w" "$b.js" "$w/$k.json"
    valgrind --tool=callgrind --callgrind-out-file="$b.cg" "$w/native/ctkc-wasi" "$b.so" program >"$b.actual"
    "$CTK_JS_NODE" "$b.js" >"$b.expected"
    diff "$b.expected" "$b.actual"
  done
done
