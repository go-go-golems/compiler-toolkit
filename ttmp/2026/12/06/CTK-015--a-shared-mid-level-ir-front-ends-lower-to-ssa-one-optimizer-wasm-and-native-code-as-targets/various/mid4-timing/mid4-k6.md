# Benchmarks: mid4-k6

- **Run:** 2026-12-07 07:07 UTC, commit e3ab251; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 17.12 13.83 12.43 → 19.61 22.23 20.81.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3793 MHz over the rounds; other reserved CPUs at most 1.5 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 703 | 805 | 872 | 826 |
| kernel/sieve | 269 | 403~ | 421~ | 424~ |
| kernel/matmul | 483~ | 648 | 704 | 702 |
| kernel/nbody | 825 | 1071 | 993 | 991 |
| kernel/mandelbrot | 649 | 645 | 690 | 690 |
| kernel/fannkuch | 485 | 475 | 505 | 526 |
| kernel/sha256 | 489 | 573 | 551 | 553 |
| kernel/chacha20 | 563 | 717 | 735 | 749 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 540 | 596 | 549 |
| kernel/xorshift64 | 370 | 357 | 371 | 371 |
| kernel/jacobi2d | 501~ | 671~ | 741 | 788 |
| kernel/binary_trees | 746 | 683~ | 740~ | 749 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.14 | 1.24 | 1.17 |
| kernel/sieve | 1.50 | 1.57 | 1.58 |
| kernel/matmul | 1.34 | 1.46 | 1.45 |
| kernel/nbody | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.98 | 1.04 | 1.09 |
| kernel/sha256 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.07 | 0.98 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.34 | 1.48 | 1.57 |
| kernel/binary_trees | 0.92 | 0.99 | 1.00 |
| **geometric mean** | **1.131** | **1.181** | **1.181** |
