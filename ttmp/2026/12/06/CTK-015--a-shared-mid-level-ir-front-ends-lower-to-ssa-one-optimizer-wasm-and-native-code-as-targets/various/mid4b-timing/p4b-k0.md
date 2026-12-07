# Benchmarks: p4b-k0

- **Run:** 2026-12-07 10:48 UTC, commit 0e7a9fa; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 7.19 7.03 4.59 → 7.73 7.21 5.96.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3794 MHz over the rounds; other reserved CPUs at most 0.3 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 680 | 816 | 849 |
| kernel/sieve | 268 | 380 | 405 |
| kernel/matmul | 475 | 648 | 708 |
| kernel/nbody | 825 | 1070 | 993 |
| kernel/mandelbrot | 649 | 645 | 689 |
| kernel/fannkuch | 484 | 475 | 505 |
| kernel/sha256 | 489 | 572 | 551 |
| kernel/chacha20 | 563 | 716 | 735 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 556 | 539 | 594 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 504 | 649 | 734 |
| kernel/binary_trees | 743 | 744 | 607 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.20 | 1.25 |
| kernel/sieve | 1.42 | 1.51 |
| kernel/matmul | 1.37 | 1.49 |
| kernel/nbody | 1.30 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 |
| kernel/fannkuch | 0.98 | 1.04 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.07 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.29 | 1.46 |
| kernel/binary_trees | 1.00 | 0.82 |
| **geometric mean** | **1.136** | **1.162** |
