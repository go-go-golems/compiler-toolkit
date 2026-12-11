# Benchmarks: js017a-bling-c-before2

- **Run:** 2026-12-11 01:17 UTC, commit 3b0b671+; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.82 1.57 3.69 → 1.06 1.14 2.64.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** clang Ubuntu clang version 18.1.3 (1ubuntu1); rust-lld LLD 23.1.5; node 26.8.1.
- **Checks:** **24 cell(s) failed**: coremark/coremark-2k-performance ours host (not built); embench/aha-mont64 ours host (not built); embench/crc32 ours host (not built); embench/cubic ours host (not built); embench/edn ours host (not built); embench/huffbench ours host (not built); embench/matmult-int ours host (not built); embench/minver ours host (not built); embench/nbody ours host (not built); embench/nettle-aes ours host (not built); embench/nettle-sha256 ours host (not built); embench/nsichneu ours host (not built); embench/picojpeg ours host (not built); embench/qrduino ours host (not built); embench/sglib-combined ours host (not built); embench/slre ours host (not built); embench/st ours host (not built); embench/statemate ours host (not built); embench/ud ours host (not built); embench/wikisort ours host (not built); zlib/zbench ours host (not built); chibicc/chibicc ours host (not built); xz/xzbench ours host (not built); zstd/zbench ours host (not built).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 350 | 323 | 369 |
| kernel/sieve | 327 | 421 | 328 |
| kernel/matmul | 219 | 243 | 256 |
| kernel/nbody | 322 | 414 | 418 |
| kernel/mandelbrot | 327 | 323 | 327 |
| kernel/fannkuch | 289 | 298 | 309 |
| kernel/sha256 | 349 | 412 | 366 |
| kernel/chacha20 | 383 | 384 | 369 |
| kernel/crc32 | 501 | 501 | 503 |
| kernel/quicksort | 304 | 322 | 332 |
| kernel/xorshift64 | 154 | 154 | 154 |
| kernel/jacobi2d | 251 | 261 | 275 |
| kernel/binary_trees | 409 | 345 | 391 |
| coremark/coremark-2k-performance | 2622~ | failed | 3719 |
| embench/aha-mont64 | 635 | failed | 278 |
| embench/crc32 | 849 | failed | 621 |
| embench/cubic | 114 | failed | 25.4~ |
| embench/edn | 240 | failed | 364 |
| embench/huffbench | 200 | failed | 252 |
| embench/matmult-int | 116 | failed | 570 |
| embench/minver | 45.9 | failed | 53.9 |
| embench/nbody | 5.38~ | failed | 7.74~ |
| embench/nettle-aes | 239 | failed | 315 |
| embench/nettle-sha256 | 224 | failed | 370 |
| embench/nsichneu | 162 | failed | 233 |
| embench/picojpeg | 162 | failed | 362 |
| embench/qrduino | 192 | failed | 259 |
| embench/sglib-combined | 375 | failed | 436 |
| embench/slre | 202 | failed | 255 |
| embench/st | 20.2~ | failed | 25.7~ |
| embench/statemate | 245 | failed | 220 |
| embench/ud | 197 | failed | 228 |
| embench/wikisort | 33.6 | failed | 92.3 |
| zlib/zbench | 1064 | failed | 1233 |
| chibicc/chibicc | 235 | failed | 207 |
| xz/xzbench | 579 | failed | 1143 |
| zstd/zbench | 367 | failed | 1944 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 0.92 | 1.05 |
| kernel/sieve | 1.29 | 1.00 |
| kernel/matmul | 1.11 | 1.17 |
| kernel/nbody | 1.28 | 1.30 |
| kernel/mandelbrot | 0.99 | 1.00 |
| kernel/fannkuch | 1.03 | 1.07 |
| kernel/sha256 | 1.18 | 1.05 |
| kernel/chacha20 | 1.00 | 0.96 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 1.06 | 1.09 |
| kernel/xorshift64 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.04 | 1.09 |
| kernel/binary_trees | 0.84 | 0.96 |
| coremark/coremark-2k-performance |  | 1.42 |
| embench/aha-mont64 |  | 0.44 |
| embench/crc32 |  | 0.73 |
| embench/cubic |  | 0.22 |
| embench/edn |  | 1.52 |
| embench/huffbench |  | 1.26 |
| embench/matmult-int |  | 4.91 |
| embench/minver |  | 1.18 |
| embench/nbody |  | 1.44 |
| embench/nettle-aes |  | 1.32 |
| embench/nettle-sha256 |  | 1.66 |
| embench/nsichneu |  | 1.44 |
| embench/picojpeg |  | 2.24 |
| embench/qrduino |  | 1.35 |
| embench/sglib-combined |  | 1.16 |
| embench/slre |  | 1.26 |
| embench/st |  | 1.27 |
| embench/statemate |  | 0.90 |
| embench/ud |  | 1.16 |
| embench/wikisort |  | 2.75 |
| zlib/zbench |  | 1.16 |
| chibicc/chibicc |  | 0.88 |
| xz/xzbench |  | 1.97 |
| zstd/zbench |  | 5.30 |
| **geometric mean** | **1.050** | **1.224** |
