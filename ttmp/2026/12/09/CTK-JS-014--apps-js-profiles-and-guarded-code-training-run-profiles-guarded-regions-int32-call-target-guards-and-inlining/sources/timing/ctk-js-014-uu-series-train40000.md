# Benchmarks: ctk-js-014-uu-series-train40000

- **Run:** 2026-12-10 02:08 UTC, commit 0eeebae+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.4 2.43 8.72 → 1.37 2.41 8.68.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3795 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | ours | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|
| js/series | 22.4 | 22.4 | 56.3 |
| js/startup | 2.89~ | 2.50~ | 34.4 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | ours | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|
| js/series | 19.5 | 19.9 | 21.3 |
