#!/usr/bin/env bash
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
export TMPDIR="$w"
gdb -nx -batch -x "$s/04-heap.gdb" --args "$w/ctkc-wasi" "$w/typescript.so" typescript > "$w/gdb.log"
grep -E '^(heap|contexts) ' "$w/gdb.log" > "$s/../sources/heap.txt"
grep -q '^contexts ' "$s/../sources/heap.txt"
cat "$s/../sources/heap.txt"
