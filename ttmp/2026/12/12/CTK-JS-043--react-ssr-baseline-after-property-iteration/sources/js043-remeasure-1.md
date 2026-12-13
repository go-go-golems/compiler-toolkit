# Benchmarks: js043-remeasure-1

- **Run:** 2026-12-13 00:47 UTC, commit 4de5ac8+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 18.93 19.59 16 → 18.49 19.47 16.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3794 MHz over the rounds; other reserved CPUs at most 1.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo | ssr-iteration |
|---|---:|---:|---:|
| js/startup | 35.5~ | 3.57~ | 3.01~ |
| js/react-ssr | 432 | 1387 | 812 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo | ssr-iteration |
|---|---:|---:|---:|
| js/react-ssr | 385 | 1383 | 809 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo | ssr-iteration |
|---|---:|---:|
| js/react-ssr | 3.59 | 2.10 |
| **geometric mean (programs)** | **3.591** | **2.099** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 3989 | 2915 | 242 | 80 | 230 | 202 | 40 | 1857 | 1772 | 482 | 225 | 12114 | 505808 |
| js/startup | ssr-iteration | 3579 | 3048 | 171 | 140 | 623 | 217 | 33 | 2060 | 1863 | 510 | 198 | 12528 | 505808 |
| js/react-ssr | ours-pgo | 19749 | 17268 | 3085 | 605 | 1438 | 1439 | 135 | 13326 | 39181 | 3519 | 2237 | 102521 | 2897056 |
| js/react-ssr | ssr-iteration | 22235 | 20657 | 2131 | 550 | 1420 | 1397 | 174 | 14754 | 39575 | 3524 | 2178 | 109206 | 2910032 |
