# Benchmarks: p4c-v0

- **Run:** 2026-12-07 18:07 UTC, commit cd43b1d; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.58 0.3 2.92 → 10.46 10.16 7.73.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3785–3795 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | clang-novec | ctkc | ours | ours-novec |
|---|---:|---:|---:|---:|---:|
| kernel/fib | 708 | 817 | 864 | 824 | 759~ |
| kernel/sieve | 268 | 345 | 336 | 380 | 380 |
| kernel/matmul | 471 | 892 | 711 | 646 | 922 |
| kernel/nbody | 825 | 1026 | 994 | 1066 | 1066 |
| kernel/mandelbrot | 649 | 647 | 689 | 645 | 645 |
| kernel/fannkuch | 488 | 482 | 507 | 463 | 464 |
| kernel/sha256 | 489 | 488 | 552 | 572 | 594 |
| kernel/chacha20 | 563 | 563 | 736 | 716 | 738 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 557 | 575 | 542 | 538 |
| kernel/xorshift64 | 370 | 370 | 370 | 357 | 357 |
| kernel/jacobi2d | 504 | 880 | 709 | 662 | 852 |
| kernel/binary_trees | 745 | 729~ | 593~ | 595~ | 596 |

## host: time relative to clang (lower is faster)

| workload | clang-novec | ctkc | ours | ours-novec |
|---|---:|---:|---:|---:|
| kernel/fib | 1.15 | 1.22 | 1.16 | 1.07 |
| kernel/sieve | 1.29 | 1.26 | 1.42 | 1.42 |
| kernel/matmul | 1.89 | 1.51 | 1.37 | 1.96 |
| kernel/nbody | 1.24 | 1.20 | 1.29 | 1.29 |
| kernel/mandelbrot | 1.00 | 1.06 | 0.99 | 0.99 |
| kernel/fannkuch | 0.99 | 1.04 | 0.95 | 0.95 |
| kernel/sha256 | 1.00 | 1.13 | 1.17 | 1.22 |
| kernel/chacha20 | 1.00 | 1.31 | 1.27 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 1.00 | 1.03 | 0.97 | 0.96 |
| kernel/xorshift64 | 1.00 | 1.00 | 0.96 | 0.96 |
| kernel/jacobi2d | 1.74 | 1.41 | 1.31 | 1.69 |
| kernel/binary_trees | 0.98 | 0.80 | 0.80 | 0.80 |
| **geometric mean** | **1.146** | **1.135** | **1.113** | **1.164** |
