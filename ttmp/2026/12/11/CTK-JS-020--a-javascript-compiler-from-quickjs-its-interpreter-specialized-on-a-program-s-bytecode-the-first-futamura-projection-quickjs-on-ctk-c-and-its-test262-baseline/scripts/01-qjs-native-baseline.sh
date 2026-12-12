#!/usr/bin/env bash
# 01-qjs-native-baseline.sh — QuickJS built by ctk-c (apps/c/realworld's quickjs manifest), run natively on a small
# script: wall time per run (process start included) and instruction counts with callgrind, beside the gcc-built qjs.
# Indicative numbers on the machine it runs on; timed numbers belong on uu (tools/bench/uu.sh).
# usage: scripts/01-qjs-native-baseline.sh WORK   (run from the worktree root)
set -euo pipefail
WORK=${1:?work directory}
ROOT=$(pwd)
TP=${CTK_THIRD_PARTY:-$(dirname "$ROOT")/_third_party}
mkdir -p "$WORK/run"
node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts run --no-reference --offline \
  --engines native --work "$WORK/rw" quickjs
HOST=$ROOT/apps/wasm/out/wasi/ctkc-wasi
SO=$WORK/rw/quickjs/qjs/ctkc.so
cd "$WORK/run"
: > empty.js
echo 'function sum(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }
console.log(sum(1000));' > small.js
echo 'function sum(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }
console.log(sum(1000000));' > loop.js
for f in empty.js small.js; do
  s=$(date +%s%N); for i in $(seq 100); do "$HOST" --dir . "$SO" qjs $f >/dev/null; done; e=$(date +%s%N)
  echo "ctk-c qjs $f: $(( (e-s)/100000 )) us per run (mean of 100)"
done
for f in empty.js loop.js; do
  valgrind --tool=callgrind --callgrind-out-file=cg.ctkc.$f.out "$HOST" --dir . "$SO" qjs $f 2>&1 | grep Collected | sed "s/^/ctk-c qjs $f: /"
  if [ -x "$TP/quickjs-native-gcc/qjs" ]; then
    valgrind --tool=callgrind --callgrind-out-file=cg.gcc.$f.out "$TP/quickjs-native-gcc/qjs" $f 2>&1 | grep Collected | sed "s/^/gcc qjs $f: /"
  fi
done
