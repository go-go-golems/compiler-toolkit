# Benchmarks: p4c-v3

- **Run:** 2026-12-07 19:05 UTC, commit 8bf155a; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 15.88 23.57 25.35 → 16.21 24.45 26.25.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3793 MHz over the rounds; other reserved CPUs at most 2.8 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc | ours | ctkc-base | ours-base | ctkc-il | ctkc-red |
|---|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 694 | 871 | 771~ | 869 | 759 | 864 | 860 |
| kernel/sieve | 336~ | 282~ | 382~ | 380~ | 487~ | 343~ | 293~ |
| kernel/matmul | 652~ | 613 | 500 | 714 | 659 | 498~ | 626 |
| kernel/nbody | 825 | 995 | 1067 | 994 | 1067 | 995 | 995 |
| kernel/mandelbrot | 649 | 689 | 645 | 689 | 645 | 689 | 689 |
| kernel/fannkuch | 487 | 546 | 464 | 510 | 464 | 506 | 546 |
| kernel/sha256 | 488 | 552 | 573 | 552 | 573 | 552 | 552 |
| kernel/chacha20 | 563 | 735 | 712 | 737 | 717 | 736 | 735 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 559 | 575 | 538 | 577 | 542 | 576 | 577 |
| kernel/xorshift64 | 370 | 371 | 357 | 370 | 357 | 370 | 370 |
| kernel/jacobi2d | 527~ | 614 | 607 | 701 | 664~ | 582~ | 617~ |
| kernel/binary_trees | 746 | 595 | 594~ | 595 | 594 | 593 | 596~ |

## host: time relative to clang (lower is faster)

| workload | ctkc | ours | ctkc-base | ours-base | ctkc-il | ctkc-red |
|---|---:|---:|---:|---:|---:|---:|
| kernel/fib | 1.25 | 1.11 | 1.25 | 1.09 | 1.24 | 1.24 |
| kernel/sieve | 0.84 | 1.13 | 1.13 | 1.45 | 1.02 | 0.87 |
| kernel/matmul | 0.94 | 0.77 | 1.10 | 1.01 | 0.76 | 0.96 |
| kernel/nbody | 1.21 | 1.29 | 1.21 | 1.29 | 1.21 | 1.21 |
| kernel/mandelbrot | 1.06 | 0.99 | 1.06 | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 1.12 | 0.95 | 1.05 | 0.95 | 1.04 | 1.12 |
| kernel/sha256 | 1.13 | 1.17 | 1.13 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.30 | 1.26 | 1.31 | 1.27 | 1.31 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 1.03 | 0.96 | 1.03 | 0.97 | 1.03 | 1.03 |
| kernel/xorshift64 | 1.00 | 0.96 | 1.00 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.17 | 1.15 | 1.33 | 1.26 | 1.10 | 1.17 |
| kernel/binary_trees | 0.80 | 0.80 | 0.80 | 0.80 | 0.80 | 0.80 |
| **geometric mean** | **1.055** | **1.031** | **1.098** | **1.081** | **1.043** | **1.059** |
