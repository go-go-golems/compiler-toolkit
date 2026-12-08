# Benchmarks: ctk024-micropython-1

- **Run:** 2026-12-07 16:35 UTC, commit 08e6c30; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.71 9.92 11.31 → 10 9.97 11.24.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3795 MHz over the rounds; other reserved CPUs at most 0.5 % busy.
- **Tools:** .
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| micropython/micropython | 1980 | 1835 | failed | 3927 |
| micropython/micropython-nothrow | 727 | 693 | 935 | 1031 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| micropython/micropython | 0.93 |  | 1.98 |
| micropython/micropython-nothrow | 0.95 | 1.29 | 1.42 |
| **geometric mean** | **0.940** | **1.286** | **1.677** |
