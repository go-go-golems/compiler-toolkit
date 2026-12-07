# Benchmarks: mid4-k1

- **Run:** 2026-12-07 05:16 UTC, commit ccfc3e7; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 18.88 17.28 13.14 → 2.19 11.26 14.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3793 MHz over the rounds; other reserved CPUs at most 2.0 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 689 | 813 | 971 | 837 |
| kernel/sieve | 258 | 380 | 590~ | 401 |
| kernel/matmul | 471 | 651 | 709 | 700 |
| kernel/nbody | 825 | 1070 | 993 | 990 |
| kernel/mandelbrot | 649 | 645 | 690 | 690 |
| kernel/fannkuch | 485 | 477 | 519 | 525 |
| kernel/sha256 | 488 | 573 | 597 | 552 |
| kernel/chacha20 | 563 | 717 | 735 | 748 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 539 | 615 | 548 |
| kernel/xorshift64 | 370 | 357 | 371 | 370 |
| kernel/jacobi2d | 526 | 656 | 798 | 797 |
| kernel/binary_trees | 548~ | 745 | 763 | 747~ |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.18 | 1.41 | 1.21 |
| kernel/sieve | 1.47 | 2.28 | 1.55 |
| kernel/matmul | 1.38 | 1.50 | 1.49 |
| kernel/nbody | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.98 | 1.07 | 1.08 |
| kernel/sha256 | 1.17 | 1.22 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.10 | 0.98 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.25 | 1.52 | 1.51 |
| kernel/binary_trees | 1.36 | 1.39 | 1.36 |
| **geometric mean** | **1.163** | **1.279** | **1.209** |
