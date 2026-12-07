# Benchmarks: p4c-mpy-main-bench

- **Run:** 2026-12-07 23:03 UTC, commit ba6f512; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.36 4.92 9.69 → 1.18 4.43 9.32.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| micropython/micropython | 1985 | 3948 |
| micropython/micropython-nothrow | 702 | 1016 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| micropython/micropython | 1.99 |
| micropython/micropython-nothrow | 1.45 |
| **geometric mean** | **1.696** |
