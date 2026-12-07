# Benchmarks: mid4-k4

- **Run:** 2026-12-07 06:43 UTC, commit 7fae091; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.84 19.58 14.28 → 10.49 11.11 11.65.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3797 MHz over the rounds; other reserved CPUs at most 2.0 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 702 | 819 | 873 | 823 |
| kernel/sieve | 277 | 394 | 594 | 400 |
| kernel/matmul | 471 | 648 | 776 | 695 |
| kernel/nbody | 825 | 1070 | 993 | 990 |
| kernel/mandelbrot | 649 | 645 | 689 | 690 |
| kernel/fannkuch | 487 | 475 | 502 | 529 |
| kernel/sha256 | 488 | 572 | 550 | 552 |
| kernel/chacha20 | 563 | 716 | 734 | 749 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 540 | 576 | 549 |
| kernel/xorshift64 | 370 | 357 | 371 | 370 |
| kernel/jacobi2d | 504 | 642 | 694 | 786 |
| kernel/binary_trees | 745 | 743~ | 604 | 747~ |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.17 | 1.24 | 1.17 |
| kernel/sieve | 1.42 | 2.15 | 1.45 |
| kernel/matmul | 1.38 | 1.65 | 1.48 |
| kernel/nbody | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.98 | 1.03 | 1.08 |
| kernel/sha256 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 | 0.98 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.27 | 1.38 | 1.56 |
| kernel/binary_trees | 1.00 | 0.81 | 1.00 |
| **geometric mean** | **1.133** | **1.192** | **1.174** |
