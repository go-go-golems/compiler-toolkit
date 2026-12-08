# Benchmarks: p4b-k2

- **Run:** 2026-12-07 11:53 UTC, commit f7f1635+; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.16 1.17 1.77 → 7.72 11.37 7.31.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3796 MHz over the rounds; other reserved CPUs at most 16.0 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ours-base | ctkc-base | ctkc-v5 |
|---|---:|---:|---:|---:|---:|---:|
| kernel/fib | 679 | 764~ | 855 | 815 | 877 | 864 |
| kernel/sieve | 268 | 397 | 351 | 395 | 419 | 420 |
| kernel/matmul | 471 | 657 | 714 | 649 | 717 | 714 |
| kernel/nbody | 826 | 1065 | 995 | 1069 | 992 | 994 |
| kernel/mandelbrot | 649 | 645 | 689 | 645 | 689 | 689 |
| kernel/fannkuch | 488 | 462 | 502 | 475 | 508 | 500 |
| kernel/sha256 | 488 | 572 | 551 | 572 | 550 | 552 |
| kernel/chacha20 | 563 | 715 | 735 | 716 | 735 | 736 |
| kernel/crc32 | 587 | 587 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 577 | 535 | 593 | 575 |
| kernel/xorshift64 | 370 | 357 | 371 | 357 | 370 | 370 |
| kernel/jacobi2d | 519 | 671 | 803 | 641 | 730 | 691 |
| kernel/binary_trees | 744 | 596 | 597~ | 740~ | 741~ | 595 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ours-base | ctkc-base | ctkc-v5 |
|---|---:|---:|---:|---:|---:|
| kernel/fib | 1.13 | 1.26 | 1.20 | 1.29 | 1.27 |
| kernel/sieve | 1.48 | 1.31 | 1.47 | 1.56 | 1.57 |
| kernel/matmul | 1.39 | 1.52 | 1.38 | 1.52 | 1.52 |
| kernel/nbody | 1.29 | 1.21 | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.95 | 1.03 | 0.97 | 1.04 | 1.02 |
| kernel/sha256 | 1.17 | 1.13 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 | 1.27 | 1.31 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 | 0.96 | 1.06 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.29 | 1.55 | 1.24 | 1.41 | 1.33 |
| kernel/binary_trees | 0.80 | 0.80 | 0.99 | 1.00 | 0.80 |
| **geometric mean** | **1.114** | **1.151** | **1.135** | **1.184** | **1.154** |
