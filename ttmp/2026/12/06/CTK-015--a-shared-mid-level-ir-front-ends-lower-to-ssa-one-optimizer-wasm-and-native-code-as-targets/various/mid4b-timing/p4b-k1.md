# Benchmarks: p4b-k1

- **Run:** 2026-12-07 11:06 UTC, commit 9727981; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.36 7.47 6.29 → 2.16 2.13 2.81.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3797 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours-base | ours-v2 | ctkc-base | ctkc-v1 | ctkc-v2 | ctkc-v3 | ctkc-v4 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 702 | 821 | 793 | 848 | 820 | 841 | 820 | 829 |
| kernel/sieve | 267 | 388 | 400 | 419 | 413 | 412 | 410 | 411 |
| kernel/matmul | 471 | 644 | 647 | 710 | 700 | 716 | 703 | 709 |
| kernel/nbody | 824 | 1069 | 1065 | 992 | 995 | 995 | 995 | 994 |
| kernel/mandelbrot | 649 | 645 | 644 | 689 | 689 | 689 | 688 | 688 |
| kernel/fannkuch | 484 | 475 | 462 | 508 | 501 | 501 | 501 | 501 |
| kernel/sha256 | 488 | 572 | 572 | 550 | 551 | 551 | 551 | 551 |
| kernel/chacha20 | 563 | 716 | 715 | 734 | 734 | 734 | 734 | 736 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 557 | 535 | 542 | 593 | 582 | 579 | 575 | 577 |
| kernel/xorshift64 | 370 | 356 | 356 | 370 | 370 | 370 | 370 | 370 |
| kernel/jacobi2d | 504 | 643 | 657 | 730 | 690 | 692 | 691 | 690 |
| kernel/binary_trees | 740 | 745~ | 497~ | 620 | 601 | 599 | 601 | 604 |

## host: time relative to clang (lower is faster)

| workload | ours-base | ours-v2 | ctkc-base | ctkc-v1 | ctkc-v2 | ctkc-v3 | ctkc-v4 |
|---|---:|---:|---:|---:|---:|---:|---:|
| kernel/fib | 1.17 | 1.13 | 1.21 | 1.17 | 1.20 | 1.17 | 1.18 |
| kernel/sieve | 1.45 | 1.50 | 1.57 | 1.55 | 1.54 | 1.53 | 1.54 |
| kernel/matmul | 1.37 | 1.37 | 1.51 | 1.49 | 1.52 | 1.49 | 1.51 |
| kernel/nbody | 1.30 | 1.29 | 1.20 | 1.21 | 1.21 | 1.21 | 1.21 |
| kernel/mandelbrot | 0.99 | 0.99 | 1.06 | 1.06 | 1.06 | 1.06 | 1.06 |
| kernel/fannkuch | 0.98 | 0.95 | 1.05 | 1.03 | 1.03 | 1.03 | 1.03 |
| kernel/sha256 | 1.17 | 1.17 | 1.13 | 1.13 | 1.13 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.27 | 1.30 | 1.30 | 1.30 | 1.30 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.96 | 0.97 | 1.06 | 1.05 | 1.04 | 1.03 | 1.03 |
| kernel/xorshift64 | 0.96 | 0.96 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.28 | 1.30 | 1.45 | 1.37 | 1.37 | 1.37 | 1.37 |
| kernel/binary_trees | 1.01 | 0.67 | 0.84 | 0.81 | 0.81 | 0.81 | 0.82 |
| **geometric mean** | **1.135** | **1.100** | **1.165** | **1.149** | **1.152** | **1.147** | **1.151** |
