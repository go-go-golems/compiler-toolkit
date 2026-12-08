# Benchmarks: ctk016-kernels-1

- **Run:** 2026-12-06 22:38 UTC, commit 3426051+; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.11 2.45 6.66 → 1.11 2.45 6.66.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3792 MHz over the rounds; other reserved CPUs at most 1.3 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: kernel/sieve gcc host (Command failed: /home/manuel/ctk-uu/cleanup-bench/tools/bench/out/base/bench-native /home/manuel/ctk-uu/cleanup-bench/tools/bench/out/gcc/sieve.so 32 --runs 9 --warmup 1 --result i32 --name sieve).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | clang-novec | gcc | ours | ours-checked | ours+simd | ours-checked+simd | ctkc |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 684 | 816 | 505 | 820 | 818 | 834 | 802 | 826 |
| kernel/sieve | 274~ | 354 | failed | 380 | 502 | 397 | 399 | 400 |
| kernel/matmul | 469 | 899 | 931 | 649 | 660 | 482 | 493 | 700 |
| kernel/nbody | 825 | 1026 | 1058 | 1070 | 1099 | 854 | 861 | 990 |
| kernel/mandelbrot | 649 | 648 | 732 | 645 | 645 | 645 | 645 | 690 |
| kernel/fannkuch | 487 | 482 | 541 | 475 | 489 | 486 | 490 | 528 |
| kernel/sha256 | 488 | 488 | 495 | 572 | 597 | 630 | 714 | 552 |
| kernel/chacha20 | 563 | 563 | 640 | 716 | 720 | 1080 | 1080 | 750 |
| kernel/crc32 | 587 | 587 | 593 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 558 | 547 | 539 | 547 | 533 | 539 | 549 |
| kernel/xorshift64 | 370 | 370 | 370 | 357 | 356 | 356 | 356 | 370 |
| kernel/jacobi2d | 503 | 877 | 930 | 642 | 652 | 661 | 651 | 785 |
| kernel/binary_trees | 742 | 729 | 256 | 745 | 573~ | 741~ | 773~ | 748 |

## host: time relative to clang (lower is faster)

| workload | clang-novec | gcc | ours | ours-checked | ours+simd | ours-checked+simd | ctkc |
|---|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 1.19 | 0.74 | 1.20 | 1.20 | 1.22 | 1.17 | 1.21 |
| kernel/sieve | 1.29 |  | 1.39 | 1.83 | 1.45 | 1.46 | 1.46 |
| kernel/matmul | 1.91 | 1.98 | 1.38 | 1.41 | 1.03 | 1.05 | 1.49 |
| kernel/nbody | 1.24 | 1.28 | 1.30 | 1.33 | 1.04 | 1.04 | 1.20 |
| kernel/mandelbrot | 1.00 | 1.13 | 0.99 | 0.99 | 0.99 | 0.99 | 1.06 |
| kernel/fannkuch | 0.99 | 1.11 | 0.98 | 1.00 | 1.00 | 1.01 | 1.08 |
| kernel/sha256 | 1.00 | 1.01 | 1.17 | 1.22 | 1.29 | 1.46 | 1.13 |
| kernel/chacha20 | 1.00 | 1.14 | 1.27 | 1.28 | 1.92 | 1.92 | 1.33 |
| kernel/crc32 | 1.00 | 1.01 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 1.00 | 0.98 | 0.97 | 0.98 | 0.96 | 0.97 | 0.98 |
| kernel/xorshift64 | 1.00 | 1.00 | 0.96 | 0.96 | 0.96 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.75 | 1.85 | 1.28 | 1.30 | 1.32 | 1.30 | 1.56 |
| kernel/binary_trees | 0.98 | 0.35 | 1.00 | 0.77 | 1.00 | 1.04 | 1.01 |
| **geometric mean** | **1.151** | **1.046** | **1.134** | **1.149** | **1.141** | **1.156** | **1.179** |
