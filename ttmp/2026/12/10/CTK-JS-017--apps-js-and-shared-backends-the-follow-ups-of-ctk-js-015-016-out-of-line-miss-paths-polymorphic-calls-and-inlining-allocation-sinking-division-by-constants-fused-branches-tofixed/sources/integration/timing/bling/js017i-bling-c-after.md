# Benchmarks: js017i-bling-c-after

- **Run:** 2026-12-11 22:38 UTC, commit 1d5f069; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 0.93 1.07 3.48 → 1.07 1.13 2.56.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** clang Ubuntu clang version 18.1.3 (1ubuntu1); rust-lld LLD 23.1.5; node 26.8.1.
- **Checks:** **24 cell(s) failed**: coremark/coremark-2k-performance ours host (not built); embench/aha-mont64 ours host (not built); embench/crc32 ours host (not built); embench/cubic ours host (not built); embench/edn ours host (not built); embench/huffbench ours host (not built); embench/matmult-int ours host (not built); embench/minver ours host (not built); embench/nbody ours host (not built); embench/nettle-aes ours host (not built); embench/nettle-sha256 ours host (not built); embench/nsichneu ours host (not built); embench/picojpeg ours host (not built); embench/qrduino ours host (not built); embench/sglib-combined ours host (not built); embench/slre ours host (not built); embench/st ours host (not built); embench/statemate ours host (not built); embench/ud ours host (not built); embench/wikisort ours host (not built); zlib/zbench ours host (not built); chibicc/chibicc ours host (not built); xz/xzbench ours host (not built); zstd/zbench ours host (not built).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 350 | 323 | 369 |
| kernel/sieve | 326 | 419 | 327 |
| kernel/matmul | 219 | 242 | 256 |
| kernel/nbody | 322 | 414 | 418 |
| kernel/mandelbrot | 327 | 323 | 327 |
| kernel/fannkuch | 289 | 298 | 309 |
| kernel/sha256 | 349 | 412 | 366 |
| kernel/chacha20 | 383 | 384 | 369 |
| kernel/crc32 | 501 | 501 | 503 |
| kernel/quicksort | 304 | 321 | 333 |
| kernel/xorshift64 | 154 | 154 | 154 |
| kernel/jacobi2d | 252 | 261 | 276 |
| kernel/binary_trees | 416 | 345 | 390 |
| coremark/coremark-2k-performance | 2547 | failed | 3707 |
| embench/aha-mont64 | 633 | failed | 275 |
| embench/crc32 | 846 | failed | 618 |
| embench/cubic | 111 | failed | 23.2 |
| embench/edn | 238 | failed | 362 |
| embench/huffbench | 197 | failed | 249 |
| embench/matmult-int | 114 | failed | 568 |
| embench/minver | 43.5 | failed | 51.6 |
| embench/nbody | 3.39 | failed | 5.68 |
| embench/nettle-aes | 237 | failed | 313 |
| embench/nettle-sha256 | 221 | failed | 369 |
| embench/nsichneu | 160 | failed | 231 |
| embench/picojpeg | 159 | failed | 360 |
| embench/qrduino | 189 | failed | 257 |
| embench/sglib-combined | 372 | failed | 425 |
| embench/slre | 200 | failed | 246 |
| embench/st | 18.2 | failed | 22.0 |
| embench/statemate | 237 | failed | 225 |
| embench/ud | 195 | failed | 226 |
| embench/wikisort | 31.2 | failed | 90.2 |
| zlib/zbench | 1061 | failed | 1222 |
| chibicc/chibicc | 231 | failed | 202 |
| xz/xzbench | 576 | failed | 1138 |
| zstd/zbench | 362 | failed | 1932 |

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
| kernel/jacobi2d | 1.04 | 1.10 |
| kernel/binary_trees | 0.83 | 0.94 |
| coremark/coremark-2k-performance |  | 1.46 |
| embench/aha-mont64 |  | 0.43 |
| embench/crc32 |  | 0.73 |
| embench/cubic |  | 0.21 |
| embench/edn |  | 1.52 |
| embench/huffbench |  | 1.27 |
| embench/matmult-int |  | 4.99 |
| embench/minver |  | 1.18 |
| embench/nbody |  | 1.68 |
| embench/nettle-aes |  | 1.32 |
| embench/nettle-sha256 |  | 1.67 |
| embench/nsichneu |  | 1.45 |
| embench/picojpeg |  | 2.26 |
| embench/qrduino |  | 1.36 |
| embench/sglib-combined |  | 1.14 |
| embench/slre |  | 1.23 |
| embench/st |  | 1.21 |
| embench/statemate |  | 0.95 |
| embench/ud |  | 1.16 |
| embench/wikisort |  | 2.89 |
| zlib/zbench |  | 1.15 |
| chibicc/chibicc |  | 0.87 |
| xz/xzbench |  | 1.98 |
| zstd/zbench |  | 5.33 |
| **geometric mean** | **1.048** | **1.228** |
