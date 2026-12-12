#!/bin/bash
# Run on the six-render binary from experiment A.
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/work
export TMPDIR=$w
valgrind --tool=callgrind --dump-instr=yes --compress-pos=no --callgrind-out-file="$w/pc.cg" "$w/native/ctkc-wasi" "$w/react-ssr6.so" program >"$w/pc.out"
diff "$w/actual" "$w/pc.out"
