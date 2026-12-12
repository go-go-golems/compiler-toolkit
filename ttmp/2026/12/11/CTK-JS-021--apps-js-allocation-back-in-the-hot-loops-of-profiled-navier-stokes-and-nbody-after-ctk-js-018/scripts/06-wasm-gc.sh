#!/usr/bin/env bash
# 06-wasm-gc.sh OUT [WASM…] — diary steps 1–3: run profiled Wasm builds on node 22.23.5's engine; wasm-run.mjs prints
# run_ns and the module's collections (gc N). Without WASM arguments: OUT/{before,after}/js/<workload>.pgo.wasm.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../../.." && pwd)
node22=${NODE22:-$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node}
out=$1; shift
files=("$@")
[ ${#files[@]} -gt 0 ] || files=("$out"/before/js/navier-stokes-N30-SEED49734321.pgo.wasm "$out"/before/js/nbody-3000000.pgo.wasm "$out"/after/js/navier-stokes-N30-SEED49734321.pgo.wasm "$out"/after/js/nbody-3000000.pgo.wasm)
for w in "${files[@]}"; do echo "$w"; "$node22" "$repo/tools/bench-js/js/wasm-run.mjs" "$w" 2>&1 >/dev/null | tr '\n' ' '; echo; done
