# Benchmarks: p4c-v4

- **Run:** 2026-12-07 20:29 UTC, commit 5f8aebb; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.27 1.5 2.67 → 15.32 13.81 8.65.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3796 MHz over the rounds; other reserved CPUs at most 1.3 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | clang-novec | ctkc | ours | ours-novec | ctkc-base | ours-base |
|---|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 705 | 838 | 859 | 852 | 848~ | 864 | 787 |
| kernel/sieve | 276 | 355 | 269~ | 396~ | 394 | 351~ | 395 |
| kernel/matmul | 472 | 896 | 604 | 494 | 924 | 704 | 644 |
| kernel/nbody | 825 | 1025 | 995 | 1065 | 1065 | 994 | 1065 |
| kernel/mandelbrot | 649 | 647 | 689 | 645 | 645 | 689 | 644 |
| kernel/fannkuch | 485 | 478 | 500 | 462 | 464 | 509 | 463 |
| kernel/sha256 | 488 | 488 | 552 | 573 | 594 | 551 | 572 |
| kernel/chacha20 | 563 | 563 | 734 | 712 | 739 | 736 | 716 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 556 | 575 | 542 | 542 | 576 | 538 |
| kernel/xorshift64 | 370 | 370 | 370 | 357 | 357 | 370 | 357 |
| kernel/jacobi2d | 504 | 880 | 611 | 606 | 857 | 721 | 685 |
| kernel/binary_trees | 746 | 728~ | 497 | 595~ | 595 | 582 | 479~ |

## host: time relative to clang (lower is faster)

| workload | clang-novec | ctkc | ours | ours-novec | ctkc-base | ours-base |
|---|---:|---:|---:|---:|---:|---:|
| kernel/fib | 1.19 | 1.22 | 1.21 | 1.20 | 1.23 | 1.12 |
| kernel/sieve | 1.29 | 0.98 | 1.44 | 1.43 | 1.28 | 1.43 |
| kernel/matmul | 1.90 | 1.28 | 1.05 | 1.96 | 1.49 | 1.37 |
| kernel/nbody | 1.24 | 1.21 | 1.29 | 1.29 | 1.21 | 1.29 |
| kernel/mandelbrot | 1.00 | 1.06 | 0.99 | 0.99 | 1.06 | 0.99 |
| kernel/fannkuch | 0.99 | 1.03 | 0.95 | 0.96 | 1.05 | 0.96 |
| kernel/sha256 | 1.00 | 1.13 | 1.17 | 1.22 | 1.13 | 1.17 |
| kernel/chacha20 | 1.00 | 1.30 | 1.26 | 1.31 | 1.31 | 1.27 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 1.00 | 1.03 | 0.97 | 0.97 | 1.03 | 0.96 |
| kernel/xorshift64 | 1.00 | 1.00 | 0.96 | 0.96 | 1.00 | 0.96 |
| kernel/jacobi2d | 1.75 | 1.21 | 1.20 | 1.70 | 1.43 | 1.36 |
| kernel/binary_trees | 0.98 | 0.67 | 0.80 | 0.80 | 0.78 | 0.64 |
| **geometric mean** | **1.149** | **1.072** | **1.087** | **1.178** | **1.138** | **1.095** |
