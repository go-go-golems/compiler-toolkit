# Benchmarks: doom-timedemo-1

- **Run:** 2026-12-07 06:16 UTC, commit 939b312+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 7.4 8.77 6.74 → 5.28 8.16 6.59.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3797 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| doom/doom | 889 | 837 | 1077 | 1686 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| doom/doom | 0.94 | 1.21 | 1.90 |
| **geometric mean** | **0.941** | **1.211** | **1.897** |
