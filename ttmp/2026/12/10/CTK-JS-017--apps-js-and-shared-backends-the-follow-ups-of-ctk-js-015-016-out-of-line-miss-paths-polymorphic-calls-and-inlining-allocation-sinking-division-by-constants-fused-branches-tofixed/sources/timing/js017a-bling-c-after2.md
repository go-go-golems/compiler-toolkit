# Benchmarks: js017a-bling-c-after2

- **Run:** 2026-12-11 17:00 UTC, commit 4b15a13; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.72 3.11 2.79 → 1.03 1.47 2.09.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** clang Ubuntu clang version 18.1.3 (1ubuntu1); rust-lld LLD 23.1.5; node 26.8.1.
- **Checks:** **24 cell(s) failed**: coremark/coremark-2k-performance ours host (not built); embench/aha-mont64 ours host (not built); embench/crc32 ours host (not built); embench/cubic ours host (not built); embench/edn ours host (not built); embench/huffbench ours host (not built); embench/matmult-int ours host (not built); embench/minver ours host (not built); embench/nbody ours host (not built); embench/nettle-aes ours host (not built); embench/nettle-sha256 ours host (not built); embench/nsichneu ours host (not built); embench/picojpeg ours host (not built); embench/qrduino ours host (not built); embench/sglib-combined ours host (not built); embench/slre ours host (not built); embench/st ours host (not built); embench/statemate ours host (not built); embench/ud ours host (not built); embench/wikisort ours host (not built); zlib/zbench ours host (not built); chibicc/chibicc ours host (not built); xz/xzbench ours host (not built); zstd/zbench ours host (not built).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 350 | 323 | 368 |
| kernel/sieve | 329 | 423 | 331 |
| kernel/matmul | 218 | 243 | 256 |
| kernel/nbody | 322 | 414 | 418 |
| kernel/mandelbrot | 327 | 323 | 327 |
| kernel/fannkuch | 289 | 298 | 309 |
| kernel/sha256 | 349 | 412 | 366 |
| kernel/chacha20 | 383 | 384 | 369 |
| kernel/crc32 | 501 | 501 | 503 |
| kernel/quicksort | 304 | 321 | 332 |
| kernel/xorshift64 | 154 | 154 | 154 |
| kernel/jacobi2d | 253 | 262 | 275 |
| kernel/binary_trees | 418 | 346 | 391 |
| coremark/coremark-2k-performance | 2598 | failed | 3703 |
| embench/aha-mont64 | 636 | failed | 280 |
| embench/crc32 | 848 | failed | 620 |
| embench/cubic | 113 | failed | 24.9~ |
| embench/edn | 243 | failed | 364 |
| embench/huffbench | 199 | failed | 252 |
| embench/matmult-int | 115 | failed | 570 |
| embench/minver | 45.5 | failed | 53.8 |
| embench/nbody | 4.93~ | failed | 7.17~ |
| embench/nettle-aes | 239 | failed | 314 |
| embench/nettle-sha256 | 223 | failed | 370 |
| embench/nsichneu | 161~ | failed | 232 |
| embench/picojpeg | 162 | failed | 362 |
| embench/qrduino | 191 | failed | 259 |
| embench/sglib-combined | 374 | failed | 426 |
| embench/slre | 203 | failed | 255 |
| embench/st | 19.9~ | failed | 23.5~ |
| embench/statemate | 243 | failed | 227 |
| embench/ud | 196 | failed | 228 |
| embench/wikisort | 32.6~ | failed | 92.5 |
| zlib/zbench | 1063 | failed | 1248 |
| chibicc/chibicc | 234 | failed | 204 |
| xz/xzbench | 579 | failed | 1140 |
| zstd/zbench | 366 | failed | 1943 |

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
| kernel/jacobi2d | 1.03 | 1.09 |
| kernel/binary_trees | 0.83 | 0.93 |
| coremark/coremark-2k-performance |  | 1.43 |
| embench/aha-mont64 |  | 0.44 |
| embench/crc32 |  | 0.73 |
| embench/cubic |  | 0.22 |
| embench/edn |  | 1.50 |
| embench/huffbench |  | 1.27 |
| embench/matmult-int |  | 4.94 |
| embench/minver |  | 1.18 |
| embench/nbody |  | 1.45 |
| embench/nettle-aes |  | 1.31 |
| embench/nettle-sha256 |  | 1.66 |
| embench/nsichneu |  | 1.44 |
| embench/picojpeg |  | 2.24 |
| embench/qrduino |  | 1.36 |
| embench/sglib-combined |  | 1.14 |
| embench/slre |  | 1.26 |
| embench/st |  | 1.18 |
| embench/statemate |  | 0.93 |
| embench/ud |  | 1.16 |
| embench/wikisort |  | 2.84 |
| zlib/zbench |  | 1.17 |
| chibicc/chibicc |  | 0.87 |
| xz/xzbench |  | 1.97 |
| zstd/zbench |  | 5.30 |
| **geometric mean** | **1.048** | **1.222** |
