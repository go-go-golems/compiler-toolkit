# Benchmarks: mid4-k2

- **Run:** 2026-12-07 05:57 UTC, commit 4fc1303; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 4.94 1.28 3.46 → 12.11 8.8 6.41.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3797 MHz over the rounds; other reserved CPUs at most 0.9 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 687 | 824 | 855 | 833 |
| kernel/sieve | 271 | 389 | 604 | 412 |
| kernel/matmul | 471 | 647 | 709 | 696 |
| kernel/nbody | 825 | 1069 | 993 | 990 |
| kernel/mandelbrot | 649 | 645 | 689 | 690 |
| kernel/fannkuch | 488 | 475 | 499 | 524 |
| kernel/sha256 | 488 | 572 | 550 | 552 |
| kernel/chacha20 | 563 | 716 | 734 | 748 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 536 | 613 | 550 |
| kernel/xorshift64 | 370 | 357 | 370 | 370 |
| kernel/jacobi2d | 503 | 666 | 724 | 790 |
| kernel/binary_trees | 739~ | 742 | 612~ | 748~ |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.20 | 1.25 | 1.21 |
| kernel/sieve | 1.43 | 2.23 | 1.52 |
| kernel/matmul | 1.37 | 1.50 | 1.48 |
| kernel/nbody | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.97 | 1.02 | 1.07 |
| kernel/sha256 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.96 | 1.10 | 0.99 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.32 | 1.44 | 1.57 |
| kernel/binary_trees | 1.00 | 0.83 | 1.01 |
| **geometric mean** | **1.139** | **1.198** | **1.182** |
