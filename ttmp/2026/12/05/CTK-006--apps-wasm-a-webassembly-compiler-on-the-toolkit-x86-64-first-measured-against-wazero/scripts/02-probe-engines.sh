#!/usr/bin/env bash
# 02-probe-engines.sh: one call of bench_run(n) per engine (native, wazero compiler, wazero interpreter) for each
# benchmark at a small n, to compare checksums and to estimate the interpreter's cost per unit of n.
# Usage: 02-probe-engines.sh OUT_DIR   (OUT_DIR = apps/wasm/bench/out, after build.ts)
set -euo pipefail
dir=${1:?out dir}
field() { sed -E "s/.*\"$1\":\"?([0-9]+)\"?.*/\1/" <<<"$2"; }
probe() { # name n [result]
  local name=$1 n=$2 result=${3:-i32} nat wc wi
  nat=$("$dir/bench-native" "$dir/$name.so" "$n" --runs 1 --warmup 1 --result "$result" --name "$name")
  wc=$("$dir/bench-wazero" -wasm "$dir/$name.wasm" -n "$n" -runs 1 -warmup 1 -engine compiler -name "$name")
  wi=$("$dir/bench-wazero" -wasm "$dir/$name.wasm" -n "$n" -runs 1 -warmup 0 -engine interpreter -name "$name")
  local cn cc ci tn tc ti
  cn=$(field checksum "$nat"); cc=$(field checksum "$wc"); ci=$(field checksum "$wi")
  tn=$(field median_ns "$nat"); tc=$(field median_ns "$wc"); ti=$(field median_ns "$wi")
  local agree=yes; [[ $cn == "$cc" && $cn == "$ci" ]] || agree=NO
  awk -v name="$name" -v n="$n" -v tn="$tn" -v tc="$tc" -v ti="$ti" -v agree="$agree" -v cs="$cn" \
    'BEGIN { printf "%-13s n=%-9d native=%9.2f ms  wazero-c=%9.2f ms (x%.2f)  wazero-i=%9.2f ms (x%.1f)  checksums agree: %s (%s)\n",
             name, n, tn/1e6, tc/1e6, tc/tn, ti/1e6, ti/tn, agree, cs }'
}
probe fib 40
probe sieve 2
probe matmul 6
probe nbody 400000
probe mandelbrot 4
probe fannkuch 1
probe sha256 300
probe chacha20 800
probe crc32 600
probe quicksort 2
probe xorshift64 8000000 i64
probe jacobi2d 80
probe binary_trees 1
