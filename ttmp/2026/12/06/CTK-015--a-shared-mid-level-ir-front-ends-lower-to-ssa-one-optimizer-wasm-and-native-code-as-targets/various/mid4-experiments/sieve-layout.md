# Benchmarks: exp-sieve

- **Run:** 2026-12-07 06:17 UTC, commit exp; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.18 6.81 6.22 → 1.51 5.92 5.94.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3797 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | main | mine | reord |
|---|---:|---:|---:|---:|
| kernel/sieve | 268 | 411 | 590 | 412 |

## host: time relative to clang (lower is faster)

| workload | main | mine | reord |
|---|---:|---:|---:|
| kernel/sieve | 1.53 | 2.20 | 1.54 |
| **geometric mean** | **1.529** | **2.197** | **1.536** |
