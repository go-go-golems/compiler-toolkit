#!/bin/bash
# v8c-12-inlining-trace.sh OUT_DIR — TurboFan's inlining decisions in order (--trace-turbo-inlining) and its
# optimization and deoptimization log (--trace-opt --trace-deopt) for the three kernels at the capture sizes of
# v8c-01-capture.sh, run by node 22.23.5 directly (no trace-repl flags), into OUT_DIR/inlining-K.txt.
set -euo pipefail
out=${1:?OUT_DIR}; out=$(cd "$out" && pwd); cd "$out"
NODE=$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
for kn in sched:200000 props:200000 nbody:2000; do
  k=${kn%%:*}; n=${kn#*:}
  "$NODE" --trace-turbo-inlining --trace-opt --trace-deopt "$k-$n.js" > "inlining-$k.txt" 2>&1
  echo "$k: $(grep -c 'Inlining' "inlining-$k.txt") lines naming inlining, $(grep -c 'completed optimizing\|completed compiling' "inlining-$k.txt") compiles completed"
done
