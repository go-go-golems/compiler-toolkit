# Benchmarks: p4b-k4

- **Run:** 2026-12-07 12:42 UTC, commit 72b826c; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.55 1.05 2.52 → 1.13 1.09 2.11.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3796 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc | ctkc-nolea | ctkc-v5 | ctkc-v4 | ctkc-base |
|---|---:|---:|---:|---:|---:|---:|
| kernel/jacobi2d | 500 | 803 | 690 | 687 | 693 | 732 |
| kernel/matmul | 471 | 703 | 715 | 713 | 712 | 718 |
| kernel/sieve | 267 | 343 | 342 | 408 | 409 | 409 |

## host: time relative to clang (lower is faster)

| workload | ctkc | ctkc-nolea | ctkc-v5 | ctkc-v4 | ctkc-base |
|---|---:|---:|---:|---:|---:|
| kernel/jacobi2d | 1.61 | 1.38 | 1.37 | 1.38 | 1.46 |
| kernel/matmul | 1.49 | 1.52 | 1.51 | 1.51 | 1.53 |
| kernel/sieve | 1.28 | 1.28 | 1.53 | 1.53 | 1.53 |
| **geometric mean** | **1.454** | **1.388** | **1.470** | **1.474** | **1.506** |
