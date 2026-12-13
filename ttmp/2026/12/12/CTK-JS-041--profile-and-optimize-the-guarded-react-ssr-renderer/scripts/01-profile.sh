#!/bin/bash
# From the worktree root, batch bash .../01-profile.sh before|after
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work/$1
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$old/pinned CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/01-build.ts" "$w" "$old/pinned" "$1"
host=$w/native/ctkc-wasi
so=$w/react-ssr200.so
perf record -e cycles:u -F 997 --all-user -N -o "$w/perf.data" -- "$host" "$so" program >"$w/perf.out"
diff "$w/node.out" "$w/perf.out"
perf script -i "$w/perf.data" -F period,ip,sym,dso >"$w/samples.txt"
valgrind --tool=callgrind --callgrind-out-file="$w/react-ssr200.cg" "$host" "$so" program >"$w/cg.out"
diff "$w/node.out" "$w/cg.out"
python3 "$s/02-costs.py" "$1" "$old"
