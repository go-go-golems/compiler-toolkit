#!/usr/bin/env bash
# 06-v8-props.sh WORK — CTK-JS-022 §2: V8 on props at the bench size (N = 40,000,000), as tools/bench-js's node build
# runs it (js/node-run.cjs), node v22.23.5: --trace-opt --trace-deopt, run's bytecode, and run's optimized code per
# optimization id with its double adds, overflow branches and truncations counted. Outputs in WORK.
set -euo pipefail
work=${1:?WORK}; mkdir -p "$work"
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel)
NODE=${NODE:-$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node}
run=$root/tools/bench-js/js/node-run.cjs
(echo "const N = 40000000;"; cat "$root/apps/js/bench/props.js") > "$work/props-40m.js"
cd "$work"
$NODE --trace-deopt --trace-opt "$run" props-40m.js > props-40m.trace.txt 2>&1
$NODE --print-bytecode --print-bytecode-filter=run "$run" props-40m.js > props-40m-run-bytecode.txt 2>&1
$NODE --print-opt-code --print-opt-code-filter=run --trace-deopt "$run" props-40m.js > props-40m-run-opt-code.txt 2>&1
grep -E "JSFunction run" props-40m.trace.txt | grep -E "compiling|bailout|completed optimizing"
grep -E "@ +(67|79|90|101|109) :" props-40m-run-bytecode.txt
awk '/^optimization_id = /{id=$3} /addsd/{a[id]++} / jo /{o[id]++} /cvttsd2si/{t[id]++}
     END{for(k in o) print "opt id", k, "addsd", a[k]+0, "jo", o[k]+0, "cvttsd2si", t[k]+0}' props-40m-run-opt-code.txt | sort
