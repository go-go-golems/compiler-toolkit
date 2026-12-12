#!/bin/bash
# v8c-01-capture.sh OUT_DIR — the captures of the V8-against-ours comparison (CTK-JS-017, analysis/01): sched, props
# and nbody, each once under node 22.23.5 with trace-repl's V8 tracing (variant K) and once through apps/js's `stages`
# command with the kernel's training profile (variant K.ours, the profiled native build's compile: `stages` does not set
# tierUpOnEntry). The training profile is the one tools/bench-js's ours-pgo build uses: the kernel at its training size
# (js.ts: 20000 for sched and props, 2000 for nbody) on the ign interpreter.
#
# Needs trace-repl on PATH (~/go/bin) and node 22.23.5 at ~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node (trace-repl
# finds it there). Captures are made once: an existing cap-K is kept.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js; bench=$js/bench
out=${1:?OUT_DIR}; mkdir -p "$out"; out=$(cd "$out" && pwd); cd "$out"
export PATH=$HOME/go/bin:$PATH
# kernel:capture N:training N
for knt in sched:200000:20000 props:200000:20000 nbody:2000:2000; do
  IFS=: read -r k n t <<< "$knt"
  (echo "const N = $n;"; cat "$bench/$k.js") > "$k-$n.js"
  (echo "const N = $t;"; cat "$bench/$k.js") > "$k-train-$t.js"
  [ -f "$k.prof.json" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$out/$k-train-$t.js" -o "$out/$k.prof.json" > /dev/null)
  if [ ! -d "cap-$k" ]; then
    trace-repl capture "$k-$n.js" --variant "$k" --keep program -o "cap-$k" > "cap-$k.v8.log" 2>&1
    CTK_JS_PROFILE="$out/$k.prof.json" trace-repl capture "$k-$n.js" --domain ctk --ctk-js "$js" --variant "$k.ours" --into "cap-$k" > "cap-$k.ctk.log" 2>&1
  fi
  echo "$k: N $n, training N $t: $(du -sh "cap-$k" | cut -f1)"
done
