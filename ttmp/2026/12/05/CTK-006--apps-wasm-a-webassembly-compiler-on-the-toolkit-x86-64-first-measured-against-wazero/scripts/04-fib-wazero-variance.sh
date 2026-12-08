#!/usr/bin/env bash
# 04-fib-wazero-variance.sh: is the call-to-call variance of fib under wazero's compiler caused by Go's signal-based
# asynchronous preemption? Runs 15 timed calls with the default runtime and with GODEBUG=asyncpreemptoff=1, and
# prints each call's time in ms. Usage: 04-fib-wazero-variance.sh [OUT_DIR]   (default apps/wasm/bench/out)
set -euo pipefail
out=${1:-$(git rev-parse --show-toplevel)/apps/wasm/bench/out}
for mode in default asyncpreemptoff; do
  env=()
  [[ $mode == asyncpreemptoff ]] && env=(GODEBUG=asyncpreemptoff=1)
  json=$(env "${env[@]}" "$out/bench-wazero" -wasm "$out/fib.wasm" -n 1000 -runs 15 -warmup 1 -engine compiler -name fib)
  times=$(sed -E 's/.*"times_ns":\[([0-9,]+)\].*/\1/' <<<"$json" | tr ',' '\n' | awk '{printf "%d ", $1/1e6}')
  med=$(sed -E 's/.*"median_ns":([0-9]+).*/\1/' <<<"$json")
  echo "$mode: median $((med / 1000000)) ms; calls: $times"
done
