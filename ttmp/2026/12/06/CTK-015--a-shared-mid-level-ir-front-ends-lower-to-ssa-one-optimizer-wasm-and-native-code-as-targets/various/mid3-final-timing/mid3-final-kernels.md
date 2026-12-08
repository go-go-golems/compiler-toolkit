# Benchmarks: mid3-final-kernels

- **Run:** 2026-12-07 04:04 UTC, commit 843edd1; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 24.03 16.53 14.12 → 1.58 8.67 14.08.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3787–3795 MHz over the rounds; other reserved CPUs at most 3.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 706 | 804 | 1293 | 836 |
| kernel/sieve | 267~ | 457~ | 533~ | 403~ |
| kernel/matmul | 502~ | 649 | 905 | 702 |
| kernel/nbody | 825 | 1071 | 1065 | 991 |
| kernel/mandelbrot | 649 | 645 | 689 | 690 |
| kernel/fannkuch | 489 | 476 | 552 | 528 |
| kernel/sha256 | 488 | 573 | 1474 | 553 |
| kernel/chacha20 | 563 | 717 | 2557 | 748 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 538 | 635 | 549 |
| kernel/xorshift64 | 370 | 357 | 376 | 370 |
| kernel/jacobi2d | 504 | 644~ | 1374 | 789 |
| kernel/binary_trees | 741 | 618~ | 839 | 748~ |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.14 | 1.83 | 1.18 |
| kernel/sieve | 1.71 | 1.99 | 1.51 |
| kernel/matmul | 1.29 | 1.80 | 1.40 |
| kernel/nbody | 1.30 | 1.29 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.97 | 1.13 | 1.08 |
| kernel/sha256 | 1.17 | 3.02 | 1.13 |
| kernel/chacha20 | 1.27 | 4.54 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.14 | 0.99 |
| kernel/xorshift64 | 0.96 | 1.02 | 1.00 |
| kernel/jacobi2d | 1.28 | 2.73 | 1.56 |
| kernel/binary_trees | 0.83 | 1.13 | 1.01 |
| **geometric mean** | **1.126** | **1.613** | **1.174** |
