# Benchmarks: p4c-v5

- **Run:** 2026-12-07 21:12 UTC, commit 9a08beb; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.27 2.03 4.51 → 1.02 1.13 2.32.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3796 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc | ours | ctkc-base | ctkc-il | ctkc-v4 | ours-base |
|---|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 700 | 869 | 772~ | 856 | 868 | 857 | 853~ |
| kernel/sieve | 270 | 264 | 390 | 345 | 343 | 266~ | 393 |
| kernel/matmul | 470 | 488 | 492 | 707 | 489 | 594 | 644 |
| kernel/nbody | 825 | 995 | 1065 | 995 | 995 | 995 | 1066 |
| kernel/mandelbrot | 649 | 688 | 644 | 689 | 689 | 689 | 645 |
| kernel/fannkuch | 485 | 510 | 462 | 504 | 504 | 499 | 462 |
| kernel/sha256 | 489 | 551 | 573 | 551 | 552 | 552 | 572 |
| kernel/chacha20 | 562 | 734 | 711 | 736 | 734 | 734 | 715 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 576 | 537 | 576 | 576 | 576 | 542 |
| kernel/xorshift64 | 370 | 370 | 356 | 370 | 370 | 370 | 356 |
| kernel/jacobi2d | 504 | 574 | 594 | 695 | 578 | 600 | 657 |
| kernel/binary_trees | 743 | 593~ | 596 | 593~ | 593 | 594 | 595 |

## host: time relative to clang (lower is faster)

| workload | ctkc | ours | ctkc-base | ctkc-il | ctkc-v4 | ours-base |
|---|---:|---:|---:|---:|---:|---:|
| kernel/fib | 1.24 | 1.10 | 1.22 | 1.24 | 1.22 | 1.22 |
| kernel/sieve | 0.98 | 1.44 | 1.28 | 1.27 | 0.99 | 1.46 |
| kernel/matmul | 1.04 | 1.05 | 1.50 | 1.04 | 1.26 | 1.37 |
| kernel/nbody | 1.21 | 1.29 | 1.21 | 1.21 | 1.21 | 1.29 |
| kernel/mandelbrot | 1.06 | 0.99 | 1.06 | 1.06 | 1.06 | 0.99 |
| kernel/fannkuch | 1.05 | 0.95 | 1.04 | 1.04 | 1.03 | 0.95 |
| kernel/sha256 | 1.13 | 1.17 | 1.13 | 1.13 | 1.13 | 1.17 |
| kernel/chacha20 | 1.30 | 1.26 | 1.31 | 1.31 | 1.30 | 1.27 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 1.03 | 0.96 | 1.03 | 1.03 | 1.03 | 0.97 |
| kernel/xorshift64 | 1.00 | 0.96 | 1.00 | 1.00 | 1.00 | 0.96 |
| kernel/jacobi2d | 1.14 | 1.18 | 1.38 | 1.15 | 1.19 | 1.30 |
| kernel/binary_trees | 0.80 | 0.80 | 0.80 | 0.80 | 0.80 | 0.80 |
| **geometric mean** | **1.068** | **1.078** | **1.136** | **1.089** | **1.086** | **1.119** |
