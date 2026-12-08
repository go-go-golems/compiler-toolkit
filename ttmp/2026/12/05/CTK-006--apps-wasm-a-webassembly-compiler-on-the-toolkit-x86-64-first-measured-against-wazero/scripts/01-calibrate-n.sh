#!/usr/bin/env bash
# 01-calibrate-n.sh: estimates, for each benchmark, the n that makes one native call take about TARGET seconds.
# Times bench_run(n0) natively (median of 3 after a warm-up) at a probe n0, assumes time is linear in n, and prints
# the scaled n. Usage: 01-calibrate-n.sh BUILD_DIR [TARGET_SECONDS]
#   BUILD_DIR holds bench-native and <bench>.so (as built by apps/wasm/bench/build.ts into apps/wasm/bench/out).
set -euo pipefail
dir=${1:?build dir}
target=${2:-0.5}
probe() { # name n0 [result]
  local name=$1 n0=$2 result=${3:-i32}
  local json med
  json=$("$dir/bench-native" "$dir/$name.so" "$n0" --runs 3 --warmup 1 --result "$result" --name "$name")
  med=$(sed -E 's/.*"median_ns":([0-9]+).*/\1/' <<<"$json")
  awk -v name="$name" -v n0="$n0" -v med="$med" -v t="$target" \
    'BEGIN { printf "%-13s n0=%-10d median=%8.2f ms  per-unit=%10.1f ns  n(%.2fs)=%d\n", name, n0, med/1e6, med/n0, t, t*1e9*n0/med }'
}
probe fib 20
probe sieve 2
probe matmul 5
probe nbody 200000
probe mandelbrot 10
probe fannkuch 1
probe sha256 500
probe chacha20 2000
probe crc32 1000
probe quicksort 2
probe xorshift64 50000000 i64
probe jacobi2d 50
probe binary_trees 1
