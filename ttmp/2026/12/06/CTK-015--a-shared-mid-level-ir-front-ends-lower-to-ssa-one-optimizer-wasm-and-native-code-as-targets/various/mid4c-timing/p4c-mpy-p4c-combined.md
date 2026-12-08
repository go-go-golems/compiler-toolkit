# Benchmarks: p4c-mpy-p4c-combined

- **Run:** 2026-12-07 23:09 UTC, commit 92b3a67; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.28 2.32 6.94 → 1.14 2.15 6.69.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| micropython/micropython | 1978 | 4059 |
| micropython/micropython-nothrow | 706 | 1043 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| micropython/micropython | 2.05 |
| micropython/micropython-nothrow | 1.48 |
| **geometric mean** | **1.741** |
