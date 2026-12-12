#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/pinned
export TMPDIR=$w
node22=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
for k in "$@"; do
  "$node22" --prof --no-logfile-per-isolate --logfile="$w/$k.v8" "$w/$k.js" >"$s/../sources/$k.stdout"
  "$node22" --prof-process "$w/$k.v8" >"$w/$k.prof"
  sed '/Bottom up/,$d' "$w/$k.prof" >"$s/../sources/$k.prof.txt"
  "$node22" --trace-opt --trace-deopt --trace-gc "$w/$k.js" >"$w/$k.trace"
  awk -f "$s/13-excerpt.awk" "$w/$k.trace" >"$s/../sources/$k.trace.txt"
done
