#!/usr/bin/env bash
# 22-simd-checksums.sh — the SIMD benchmark modules' checksums (apps/wasm/bench/out/<name>.simd.wasm, built with
# -msimd128): one call per benchmark at n_interp of native (clang -O2, the reference), of our two builds of the SIMD
# module (bench/out/ours/<name>.simd.so, bench/out/ours-checked/<name>.simd.so) and of wazero's compiler on the SIMD
# module. Prints checksums only: nothing is timed. Run from the repository root after `node apps/wasm/bench/build.ts`
# and `npm run bench:build -w apps/wasm`.
#   ttmp/.../scripts/22-simd-checksums.sh
set -euo pipefail
B=apps/wasm/bench/out
sum() { sed -n 's/.*"checksum":"\([0-9]*\)".*/\1/p'; }
bad=0
for b in fib:10 sieve:1 matmul:1 nbody:100000 mandelbrot:2 fannkuch:1 sha256:60 chacha20:150 crc32:400 quicksort:1 xorshift64:4000000 jacobi2d:8 binary_trees:1; do
  n=${b#*:}; b=${b%:*}; r=i32; [ "$b" = xorshift64 ] && r=i64
  ref=$($B/bench-native $B/$b.so "$n" --runs 1 --warmup 0 --result $r | sum)
  line="$(printf '%-13s native %s' "$b" "$ref")"
  for d in ours ours-checked; do
    c=$($B/bench-native "$B/$d/$b.simd.so" "$n" --runs 1 --warmup 0 --result $r 2>&1 | sum || true)
    [ "$c" = "$ref" ] && s=ok || { s="MISMATCH($c)"; bad=1; }
    line="$line | $d+simd $s"
  done
  c=$($B/bench-wazero -wasm "$B/$b.simd.wasm" -n "$n" -runs 1 -warmup 0 -engine compiler -name "$b" 2>&1 | sum || true)
  [ "$c" = "$ref" ] && s=ok || { s="MISMATCH($c)"; bad=1; }
  echo "$line | wazero-compiler+simd $s"
done
[ $bad = 0 ] && echo "all SIMD checksums agree with native" || { echo "SOME SIMD CHECKSUMS DISAGREE"; exit 1; }
