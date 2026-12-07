# Benchmarks: ctk023-ladder-1

- **Run:** 2026-12-07 15:30 UTC, commit a66c922; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 5.89 8.79 8.21 → 2.87 7.4 7.77.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| chibicc/chibicc | 473 | 478 | 463 | 433 |
| xz/xzbench | 824 | 860 | 1037 | 1879 |
| zstd/zbench | 554 | 578 | 782 | 3691 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| chibicc/chibicc | 1.01 | 0.98 | 0.92 |
| xz/xzbench | 1.04 | 1.26 | 2.28 |
| zstd/zbench | 1.04 | 1.41 | 6.66 |
| **geometric mean** | **1.032** | **1.203** | **2.406** |
