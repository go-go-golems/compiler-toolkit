# Benchmarks: js041-after

- **Run:** 2026-12-12 21:59 UTC, commit 25c3b40+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.05 0.36 0.22 → 1.05 0.37 0.23.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3796 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ssr-guarded |
|---|---:|---:|
| js/startup | 30.0 | 3.24~ |
| js/react-ssr | 347 | 982 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ssr-guarded |
|---|---:|---:|
| js/react-ssr | 311 | 979 |

## JS: run time relative to node (lower is faster)

| workload | ssr-guarded |
|---|---:|
| js/react-ssr | 3.15 |
| **geometric mean (programs)** | **3.147** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ssr-guarded | 1590 | 1006 | 75 | 33 | 83 | 71 | 12 | 605 | 612 | 163 | 147 | 4429 | 501712 |
| js/react-ssr | ssr-guarded | 6536 | 5250 | 629 | 167 | 401 | 394 | 39 | 5009 | 13319 | 1046 | 1223 | 34192 | 2901544 |
