# Benchmarks: mid4-k3

- **Run:** 2026-12-07 06:27 UTC, commit b78acc7; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.14 0.93 3.24 → 12.18 19.78 14.31.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3794 MHz over the rounds; other reserved CPUs at most 1.4 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-main |
|---|---:|---:|---:|---:|
| kernel/fib | 679 | 803 | 871 | 821 |
| kernel/sieve | 261 | 422 | 600 | 419~ |
| kernel/matmul | 473 | 645 | 776 | 699 |
| kernel/nbody | 825 | 1070 | 993 | 990 |
| kernel/mandelbrot | 649 | 645 | 689 | 690 |
| kernel/fannkuch | 485 | 477 | 502 | 528 |
| kernel/sha256 | 488 | 572 | 550 | 552 |
| kernel/chacha20 | 563 | 717 | 735 | 750 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 540 | 578 | 550 |
| kernel/xorshift64 | 370 | 357 | 370 | 370 |
| kernel/jacobi2d | 506 | 644 | 692 | 795 |
| kernel/binary_trees | 741 | 748 | 504~ | 748 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-main |
|---|---:|---:|---:|
| kernel/fib | 1.18 | 1.28 | 1.21 |
| kernel/sieve | 1.62 | 2.30 | 1.61 |
| kernel/matmul | 1.36 | 1.64 | 1.48 |
| kernel/nbody | 1.30 | 1.20 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.98 | 1.04 | 1.09 |
| kernel/sha256 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 | 1.33 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.04 | 0.99 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.27 | 1.37 | 1.57 |
| kernel/binary_trees | 1.01 | 0.68 | 1.01 |
| **geometric mean** | **1.147** | **1.185** | **1.188** |
