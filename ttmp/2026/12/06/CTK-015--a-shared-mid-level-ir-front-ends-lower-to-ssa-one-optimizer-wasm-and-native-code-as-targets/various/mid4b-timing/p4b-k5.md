# Benchmarks: p4b-k5

- **Run:** 2026-12-07 12:56 UTC, commit 28efdc4; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 4.14 8.52 6.09 → 1.04 1.2 2.43.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|---:|
| kernel/fib | 710 | 824 | 859 | 802 | 854 |
| kernel/sieve | 275 | 393 | 347 | 393 | 415 |
| kernel/matmul | 469 | 648 | 721 | 644 | 717 |
| kernel/nbody | 824 | 1065 | 994 | 1069 | 992 |
| kernel/mandelbrot | 649 | 644 | 689 | 645 | 689 |
| kernel/fannkuch | 487 | 464 | 504 | 475 | 508 |
| kernel/sha256 | 488 | 572 | 551 | 572 | 550 |
| kernel/chacha20 | 563 | 715 | 736 | 716 | 734 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 557 | 538 | 574 | 535 | 594 |
| kernel/xorshift64 | 370 | 356 | 370 | 356 | 370 |
| kernel/jacobi2d | 503 | 657 | 691 | 642 | 732 |
| kernel/binary_trees | 744 | 597~ | 500~ | 745~ | 606 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ours-base | ctkc-base |
|---|---:|---:|---:|---:|
| kernel/fib | 1.16 | 1.21 | 1.13 | 1.20 |
| kernel/sieve | 1.43 | 1.26 | 1.43 | 1.51 |
| kernel/matmul | 1.38 | 1.54 | 1.37 | 1.53 |
| kernel/nbody | 1.29 | 1.21 | 1.30 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 0.99 | 1.06 |
| kernel/fannkuch | 0.95 | 1.03 | 0.98 | 1.04 |
| kernel/sha256 | 1.17 | 1.13 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 | 1.27 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.96 | 1.03 | 0.96 | 1.07 |
| kernel/xorshift64 | 0.96 | 1.00 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.31 | 1.37 | 1.28 | 1.45 |
| kernel/binary_trees | 0.80 | 0.67 | 1.00 | 0.81 |
| **geometric mean** | **1.114** | **1.120** | **1.130** | **1.160** |
