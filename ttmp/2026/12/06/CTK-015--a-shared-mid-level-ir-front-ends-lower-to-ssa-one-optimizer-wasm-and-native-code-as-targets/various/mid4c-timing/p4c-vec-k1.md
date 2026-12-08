# Benchmarks: p4c-vec-k1

- **Run:** 2026-12-07 21:20 UTC, commit 9a08beb; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 0.24 0.16 0.11 → 1 0.81 0.44.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** clang Ubuntu clang version 18.1.3 (1ubuntu1); rust-lld LLD 23.1.5; node 26.8.1.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 350 | 321 | 368 |
| kernel/sieve | 327 | 422 | 326 |
| kernel/matmul | 219 | 242 | 256 |
| kernel/nbody | 322 | 414 | 418 |
| kernel/mandelbrot | 327 | 323 | 340 |
| kernel/fannkuch | 289 | 296 | 306 |
| kernel/sha256 | 349 | 412 | 366 |
| kernel/chacha20 | 383 | 384 | 369 |
| kernel/crc32 | 501 | 501 | 503 |
| kernel/quicksort | 304 | 321 | 337 |
| kernel/xorshift64 | 154 | 154 | 154 |
| kernel/jacobi2d | 250 | 260 | 276 |
| kernel/binary_trees | 408 | 345 | 390 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 0.92 | 1.05 |
| kernel/sieve | 1.29 | 1.00 |
| kernel/matmul | 1.11 | 1.17 |
| kernel/nbody | 1.28 | 1.30 |
| kernel/mandelbrot | 0.99 | 1.04 |
| kernel/fannkuch | 1.02 | 1.06 |
| kernel/sha256 | 1.18 | 1.05 |
| kernel/chacha20 | 1.00 | 0.96 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 1.06 | 1.11 |
| kernel/xorshift64 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.04 | 1.10 |
| kernel/binary_trees | 0.85 | 0.96 |
| **geometric mean** | **1.049** | **1.058** |
