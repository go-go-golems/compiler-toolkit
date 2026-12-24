#!/bin/sh
# User instructions and cycles for one evaluation of each version (12-one-version.ts), without building the module.
# From the repository root: sh <this file>. FLAGS="--no-liftoff --no-wasm-lazy-compilation" leaves out the baseline compiler of V8.
count() { perf stat -x, -e instructions:u,cycles:u node $FLAGS --conditions=ctk-source "$(dirname "$0")/12-one-version.ts" "$@" 2>&1 >/dev/null | cut -d, -f1 | tr '\n' ' '; }
for w in "path, linear:1000" "same generation:1000" "path, two recursive goals:200"; do
  name=${w%:*} nodes=${w#*:}; set -- $(count "$name" "$nodes" none)
  for v in today insert before advance; do
    echo "$name $nodes $v $(count "$name" "$nodes" $v) $1 $2" | awk '{ k = NF; printf "%-34s million instructions %7.1f  million cycles %7.1f\n", substr($0, 1, index($0, $(k-3)) - 1), ($(k-3) - $(k-1)) / 20e6, ($(k-2) - $k) / 20e6 }'
  done
done
