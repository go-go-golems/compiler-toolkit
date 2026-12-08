# Benchmarks: p4cr-k1

- **Run:** 2026-12-07 19:33 UTC, commit d028039; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 16.28 24.32 26.2 → 3.47 8.57 14.2.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3782–3795 MHz over the rounds; other reserved CPUs at most 1.1 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|---:|
| kernel/fib | 701 | 762~ | 854 | 757 | 860 |
| kernel/sieve | 272 | 391 | 342 | 387 | 343 |
| kernel/matmul | 472 | 645 | 711 | 649 | 713 |
| kernel/nbody | 825 | 1067 | 995 | 1066 | 995 |
| kernel/mandelbrot | 649 | 645 | 689 | 645 | 689 |
| kernel/fannkuch | 485 | 464 | 511 | 462 | 509 |
| kernel/sha256 | 489 | 572 | 552 | 572 | 552 |
| kernel/chacha20 | 563 | 714 | 736 | 716 | 736 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 576 | 538 | 575 |
| kernel/xorshift64 | 370 | 356 | 370 | 357 | 370 |
| kernel/jacobi2d | 525 | 656 | 691 | 677 | 693 |
| kernel/binary_trees | 753 | 594~ | 576~ | 597 | 594~ |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|
| kernel/fib | 1.09 | 1.22 | 1.08 | 1.23 |
| kernel/sieve | 1.44 | 1.26 | 1.43 | 1.26 |
| kernel/matmul | 1.36 | 1.51 | 1.37 | 1.51 |
| kernel/nbody | 1.29 | 1.21 | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 | 0.99 | 1.06 |
| kernel/fannkuch | 0.96 | 1.05 | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 | 1.27 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 | 0.96 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.25 | 1.31 | 1.29 | 1.32 |
| kernel/binary_trees | 0.79 | 0.76 | 0.79 | 0.79 |
| **geometric mean** | **1.103** | **1.128** | **1.105** | **1.132** |
