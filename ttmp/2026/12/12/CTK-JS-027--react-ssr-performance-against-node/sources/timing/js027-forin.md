# Benchmarks: js027-forin

- **Run:** 2026-12-12 16:51 UTC, commit d7af2a9; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.19 0.77 0.64 → 1.18 0.78 0.64.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3796 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 29.7 | 2.93~ |
| js/react-ssr | 344 | 1640 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/react-ssr | 310 | 1637 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/react-ssr | 5.28 |
| **geometric mean (programs)** | **5.276** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1618 | 994 | 58 | 39 | 89 | 66 | 12 | 608 | 598 | 166 | 149 | 4421 | 501712 |
| js/react-ssr | ours-pgo | 6293 | 5099 | 609 | 163 | 393 | 378 | 38 | 3919 | 13820 | 1049 | 1161 | 33073 | 2839560 |
