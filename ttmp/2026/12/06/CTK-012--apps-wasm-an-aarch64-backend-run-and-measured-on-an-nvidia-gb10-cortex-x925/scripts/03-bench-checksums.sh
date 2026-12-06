#!/usr/bin/env bash
# 03-bench-checksums.sh — on bling, in apps/wasm (run through 01-bling.sh): build gcc's native shared objects of the 13
# benchmarks (bench/out/gcc/<name>.so: gcc -O2 with the flags of bench/build.ts's native build, -ffp-contract=off
# included, and -fno-tree-loop-distribute-patterns: without it gcc turns bench.h's own memset loop into a call to
# memset, itself, and recurses until the stack ends), then call every benchmark once at a small n under native (clang), gcc and each engine directory given
# (default: our two builds), and compare the checksums with native's; for each directory that has <name>.simd.so, the
# SIMD module's build too (as DIR+simd). A rough time per call is printed too.
#   scripts/01-bling.sh bash ~/ctk-arm64/scripts/03-bench-checksums.sh [DIR…]
set -euo pipefail
B=bench/out
mkdir -p $B/gcc
for s in bench/src/*.c; do
  b=$(basename "$s" .c)
  gcc -O2 -fPIC -shared -nostdlib -fno-math-errno -ffp-contract=off -fno-tree-loop-distribute-patterns -Wl,-z,defs -Wall -Wextra -Werror -o "$B/gcc/$b.so" "$s"
done
dirs=("$@"); [ ${#dirs[@]} -eq 0 ] && dirs=("$B/gcc" "$B/ours" "$B/ours-checked")
fail=0
for b in fib:10 sieve:1 matmul:1 nbody:100000 mandelbrot:2 fannkuch:1 sha256:60 chacha20:150 crc32:400 quicksort:1 xorshift64:4000000 jacobi2d:8 binary_trees:1; do
  n=${b#*:}; b=${b%:*}; r=i32; [ "$b" = xorshift64 ] && r=i64
  ref=$($B/bench-native $B/$b.so "$n" --runs 1 --warmup 0 --result $r | sed 's/.*"checksum":"\([0-9]*\)".*/\1/')
  line="$(printf '%-13s native %s' "$b" "$ref")"
  for d in "${dirs[@]}" $(for d in "${dirs[@]}"; do [ -e "$d/$b.simd.so" ] && echo "$d+simd"; done); do
    so="$d/$b.so"; [ "${d%+simd}" != "$d" ] && so="${d%+simd}/$b.simd.so"
    out=$($B/bench-native "$so" "$n" --runs 1 --warmup 0 --result $r 2>&1 || true)
    c=$(echo "$out" | sed -n 's/.*"checksum":"\([0-9]*\)".*/\1/p')
    ms=$(echo "$out" | sed -n 's/.*"median_ns":\([0-9]*\).*/\1/p')
    if [ "$c" = "$ref" ]; then s=ok; else s="MISMATCH($c ${out:0:120})"; fail=1; fi
    line="$line | $(basename "$d") $s ${ms:+$((ms / 1000000))ms}"
  done
  echo "$line"
done
exit $fail
