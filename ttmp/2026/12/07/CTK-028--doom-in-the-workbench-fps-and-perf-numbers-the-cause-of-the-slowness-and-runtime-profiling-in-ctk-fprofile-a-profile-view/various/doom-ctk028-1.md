# Benchmarks: doom-ctk028-1

- **Run:** 2026-12-07 19:00 UTC, commit 7aa156b+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 34.62 33.66 28.11 → 32.69 33.29 28.14.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3794 MHz over the rounds; other reserved CPUs at most 6.5 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| doom/doom | 922 | 871 | 1093 | 1039 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| doom/doom | 0.94 | 1.19 | 1.13 |
| **geometric mean** | **0.945** | **1.185** | **1.126** |
