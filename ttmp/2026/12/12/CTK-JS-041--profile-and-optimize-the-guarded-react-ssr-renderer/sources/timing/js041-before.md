# Benchmarks: js041-before

- **Run:** 2026-12-12 21:49 UTC, commit 799cca3+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.66 0.19 0.2 → 0.71 0.22 0.21.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ssr-guarded |
|---|---:|---:|
| js/startup | 31.3~ | 2.92~ |
| js/react-ssr | 342 | 1109 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ssr-guarded |
|---|---:|---:|
| js/react-ssr | 308 | 1106 |

## JS: run time relative to node (lower is faster)

| workload | ssr-guarded |
|---|---:|
| js/react-ssr | 3.59 |
| **geometric mean (programs)** | **3.593** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ssr-guarded | 1620 | 990 | 67 | 24 | 85 | 64 | 12 | 608 | 607 | 189 | 149 | 4440 | 501712 |
| js/react-ssr | ssr-guarded | 6600 | 5281 | 636 | 172 | 406 | 382 | 29 | 4064 | 14131 | 1300 | 1189 | 34356 | 2901296 |
