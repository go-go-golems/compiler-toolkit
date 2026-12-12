#!/usr/bin/env bash
# 07-callgrind-qjs.sh — CTK-JS-020 build diary steps 4 and 5: instruction counts (callgrind) of QuickJS on ctk-c,
# interpreted and with the program's functions specialized (apps/qjs's `build FILE --engine spec`), an empty script's
# for the start-up, the shared objects' sizes and the builds' reports (functions specialized, compile times).
# Programs: fixtures/loop.js (sum(1000000)), fixtures/fib25.js, and any FILE.js given (09's bench kernels).
#   usage: 07-callgrind-qjs.sh OUT [FILE.js…]
set -euo pipefail
OUT=${1:?usage: $0 OUT [FILE.js…]}
shift
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
A=$REPO/apps/qjs
mkdir -p "$OUT"; cp "$HERE"/fixtures/{loop,empty,fib25}.js "$OUT/"
for f in "$@"; do cp "$f" "$OUT/"; done
progs=(loop fib25); for f in "$@"; do b=$(basename "$f" .js); progs+=("$b"); done
H=$REPO/apps/wasm/out/wasi/ctkc-wasi
cd "$A"
q() { node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12000 src/cli.ts "$@"; }
for p in "${progs[@]}"; do q build "$OUT/$p.js" --engine spec > "$OUT/$p.build.txt" 2>&1; done
BASE=$(ls -td "$A"/out/build/quickjs-*/qjs.so | head -1)
cd "$OUT"
cg() { echo "$1: $(valgrind --tool=callgrind --callgrind-out-file="$OUT/cg.$1.out" "${@:2}" 2>&1 >/dev/null | grep -o 'refs: *[0-9,]*')"; }
cg interp-empty "$H" --dir . "$BASE" qjs empty.js
echo "interp shared object: $(stat -c %s "$BASE") bytes"
for p in "${progs[@]}"; do
  SPEC=$(ls -td "$A"/out/cli/"${p//[^A-Za-z0-9_]/_}"-spec-*/qjs.so | head -1)
  cg "interp-$p" "$H" --dir . "$BASE" qjs "$p.js"
  cg "spec-$p" "$H" --dir . "$SPEC" qjs
  echo "spec-$p shared object: $(stat -c %s "$SPEC") bytes; report $(dirname "$SPEC")/report.json"
done
