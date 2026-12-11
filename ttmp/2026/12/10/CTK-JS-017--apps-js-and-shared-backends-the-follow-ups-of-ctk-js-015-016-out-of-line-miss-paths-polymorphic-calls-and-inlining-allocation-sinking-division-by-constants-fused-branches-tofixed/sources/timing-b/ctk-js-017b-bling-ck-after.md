# Benchmarks: ctk-js-017b-bling-ck-after

- **Run:** 2026-12-11 15:27 UTC, commit 8bfb12c; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.06 6.76 6.74 → 1.08 2.62 4.79.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** clang Ubuntu clang version 18.1.3 (1ubuntu1); rust-lld LLD 23.1.5; node 26.8.1.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 350 | 322 | 369 |
| kernel/sieve | 327 | 421 | 330 |
| kernel/matmul | 218 | 242 | 256 |
| kernel/nbody | 322 | 414 | 418 |
| kernel/mandelbrot | 327 | 323 | 327 |
| kernel/fannkuch | 289 | 298 | 309 |
| kernel/sha256 | 349 | 412 | 366 |
| kernel/chacha20 | 383 | 384 | 369 |
| kernel/crc32 | 501 | 501 | 503 |
| kernel/quicksort | 304 | 321 | 332 |
| kernel/xorshift64 | 154 | 154 | 154 |
| kernel/jacobi2d | 251 | 260 | 275 |
| kernel/binary_trees | 417 | 345 | 390 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 0.92 | 1.05 |
| kernel/sieve | 1.29 | 1.01 |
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
| kernel/binary_trees | 0.83 | 0.93 |
| **geometric mean** | **1.048** | **1.053** |
