#!/usr/bin/env bash
# 15-counts.sh WORK SIDE TREE PROGRAM… — steps 12 on: instructions executed by a program's profiled native build (the
# timed size), compiled by TREE's apps/js from WORK's listings and training profiles (the same ones for every SIDE), under
# callgrind. Every build and count goes through `batch`, one at a time. WORK/js comes from, once:
#   batch node --conditions=ctk-source tools/bench-js/bench.ts build --workloads crypto,navier-stokes,nbody,acorn-parse --builds ours-pgo --work WORK
# Appends "SIDE PROGRAM INSTRUCTIONS SO_BYTES" to WORK/counts.txt; the top functions go to WORK/SIDE/PROGRAM.top.txt.
# (the .ts script is copied into the tree's apps/js for the run: it imports the compiler from where it lies)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$1 side=$2 tree=$(cd "$3" && pwd); shift 3
mkdir -p "$work/$side"
cp "$here/02-native-named.ts" "$tree/apps/js/native-named.tmp.ts"
trap 'rm -f "$tree/apps/js/native-named.tmp.ts"' EXIT
for p in "$@"; do
  # the training size has the .profile.json, the timed size the .pgo.so
  prof=$(ls "$work"/js/"$p"-*.profile.json) timed=$(ls "$work"/js/"$p"-*.pgo.so); timed=${timed%.pgo.so}
  so=$work/$side/$p.so
  (cd "$tree/apps/js" && batch node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8000 native-named.tmp.ts "$timed.listing" "$timed.js" "$prof" "$so")
  (cd "$work/$side" && batch valgrind --tool=callgrind --callgrind-out-file="$p.cg" ./native/ctkc-wasi "$so" program > "$p.stdout" 2> "$p.stderr")
  cmp "$work/$side/$p.stdout" "$timed.stdout"   # node's output
  python3 -I "$here/03-cg-names.py" "$work/$side/$p.cg" "$so.names.json" 25 > "$work/$side/$p.top.txt"
  echo "$side $p $(sed -n 's/.*Collected : //p' "$work/$side/$p.stderr") $(stat -c %s "$so")" | tee -a "$work/counts.txt"
done
