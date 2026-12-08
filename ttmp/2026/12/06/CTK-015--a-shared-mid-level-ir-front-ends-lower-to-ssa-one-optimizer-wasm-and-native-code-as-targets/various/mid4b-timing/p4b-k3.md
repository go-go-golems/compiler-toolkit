# Benchmarks: p4b-k3

- **Run:** 2026-12-07 12:21 UTC, commit 72b826c; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.32 7.03 6.45 → 1.04 1.2 2.64.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3796 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|---:|
| kernel/fib | 677 | 815 | 862 | 805 | 871 |
| kernel/sieve | 268 | 388 | 343 | 389 | 409 |
| kernel/matmul | 472 | 648 | 725 | 643 | 706 |
| kernel/nbody | 824 | 1066 | 994 | 1078 | 992 |
| kernel/mandelbrot | 649 | 644 | 689 | 645 | 689 |
| kernel/fannkuch | 484 | 463 | 508 | 475 | 504 |
| kernel/sha256 | 488 | 572 | 550 | 572 | 550 |
| kernel/chacha20 | 563 | 715 | 734 | 716 | 734 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 557 | 542 | 576 | 534 | 595 |
| kernel/xorshift64 | 370 | 356 | 370 | 356 | 370 |
| kernel/jacobi2d | 498 | 653 | 805 | 640 | 729 |
| kernel/binary_trees | 744 | 596 | 496~ | 744~ | 607 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|
| kernel/fib | 1.20 | 1.27 | 1.19 | 1.29 |
| kernel/sieve | 1.45 | 1.28 | 1.45 | 1.53 |
| kernel/matmul | 1.37 | 1.54 | 1.36 | 1.50 |
| kernel/nbody | 1.29 | 1.21 | 1.31 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 0.99 | 1.06 |
| kernel/fannkuch | 0.96 | 1.05 | 0.98 | 1.04 |
| kernel/sha256 | 1.17 | 1.13 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.27 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 | 0.96 | 1.07 |
| kernel/xorshift64 | 0.96 | 1.00 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.31 | 1.61 | 1.28 | 1.46 |
| kernel/binary_trees | 0.80 | 0.67 | 1.00 | 0.82 |
| **geometric mean** | **1.119** | **1.140** | **1.137** | **1.165** |
