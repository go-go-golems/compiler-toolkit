#!/usr/bin/env bash
# 06-quick-checksums.sh — one call per benchmark at n_interp under native and each given engine directory, to compare
# checksums (and get a rough time) without a full timing run. Run from the repository root after
# `node apps/wasm/bench/build.ts` and `npm run bench:build -w apps/wasm`.
#   ttmp/.../scripts/06-quick-checksums.sh [ENGINE_DIR…]   (default: apps/wasm/bench/out/ours apps/wasm/bench/out/ours-checked)
set -euo pipefail
B=apps/wasm/bench/out
dirs=("$@"); [ ${#dirs[@]} -eq 0 ] && dirs=("$B/ours" "$B/ours-checked")
for b in fib:10 sieve:1 matmul:1 nbody:100000 mandelbrot:2 fannkuch:1 sha256:60 chacha20:150 crc32:400 quicksort:1 xorshift64:4000000 jacobi2d:8 binary_trees:1; do
  n=${b#*:}; b=${b%:*}; r=i32; [ "$b" = xorshift64 ] && r=i64
  ref=$($B/bench-native $B/$b.so "$n" --runs 1 --warmup 0 --result $r | sed 's/.*"checksum":"\([0-9]*\)".*/\1/')
  line="$(printf '%-13s native %s' "$b" "$ref")"
  for d in "${dirs[@]}"; do
    out=$($B/bench-native "$d/$b.so" "$n" --runs 1 --warmup 0 --result $r 2>&1 || true)
    c=$(echo "$out" | sed -n 's/.*"checksum":"\([0-9]*\)".*/\1/p')
    ms=$(echo "$out" | sed -n 's/.*"median_ns":\([0-9]*\).*/\1/p')
    [ "$c" = "$ref" ] && s=ok || s="MISMATCH($c ${out:0:120})"
    line="$line | $(basename "$d") $s ${ms:+$((ms / 1000000))ms}"
  done
  echo "$line"
done
