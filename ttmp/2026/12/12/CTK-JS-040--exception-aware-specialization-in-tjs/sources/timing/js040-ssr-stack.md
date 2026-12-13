# Benchmarks: js040-ssr-stack

- **Run:** 2026-12-12 21:17 UTC, commit bd5f61c+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.78 1.23 0.95 → 1.74 1.24 0.96.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3796 MHz over the rounds; other reserved CPUs at most 0.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo | ssr-guarded |
|---|---:|---:|---:|
| js/startup | 27.8 | 2.98~ | 2.92~ |
| js/react-ssr | 345 | 1437 | 1129 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo | ssr-guarded |
|---|---:|---:|---:|
| js/react-ssr | 311 | 1434 | 1127 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo | ssr-guarded |
|---|---:|---:|
| js/react-ssr | 4.62 | 3.63 |
| **geometric mean (programs)** | **4.615** | **3.625** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1245 | 848 | 55 | 26 | 160 | 136 | 27 | 594 | 537 | 163 | 150 | 3965 | 501712 |
| js/startup | ssr-guarded | 1626 | 997 | 69 | 33 | 83 | 64 | 13 | 611 | 634 | 171 | 151 | 4474 | 501712 |
| js/react-ssr | ours-pgo | 6108 | 5348 | 601 | 169 | 375 | 382 | 28 | 4885 | 12871 | 1034 | 1182 | 33145 | 2896904 |
| js/react-ssr | ssr-guarded | 6616 | 5235 | 674 | 176 | 420 | 400 | 35 | 4029 | 15165 | 1117 | 1193 | 35227 | 2901296 |
