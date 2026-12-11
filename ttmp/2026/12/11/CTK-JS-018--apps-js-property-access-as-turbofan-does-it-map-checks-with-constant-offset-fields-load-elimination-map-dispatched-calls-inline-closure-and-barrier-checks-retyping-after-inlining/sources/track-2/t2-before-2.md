# Benchmarks: t2-before-2

- **Run:** 2026-12-11 20:43 UTC, commit 874cfa6+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.85 11.84 13.6 → 9.92 11.38 13.31.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3792 MHz over the rounds; other reserved CPUs at most 1.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 72.9 | 128 |
| js/props | 315 | 4995 |
| js/sched | 296 | 4140 |
| js/nbody | 330~ | 3124 |
| js/startup | 31.4~ | 3.12~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 42.1 | 125 |
| js/props | 283 | 4992 |
| js/sched | 262 | 4137 |
| js/nbody | 299 | 3121 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/closures | 2.98 |
| js/props | 17.63 |
| js/sched | 15.78 |
| js/nbody | 10.45 |
| **geometric mean (kernels)** | **9.642** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/closures | ours-pgo | 2119 | 1762 | 83 | 33 | 105 | 96 | 20 | 870 | 822 | 223 | 162 | 6333 | 518632 |
| js/props | ours-pgo | 2144 | 1688 | 111 | 44 | 132 | 96 | 21 | 1050 | 1180 | 269 | 185 | 6960 | 560240 |
| js/sched | ours-pgo | 2333 | 2798 | 206 | 88 | 241 | 206 | 31 | 1744 | 1976 | 486 | 355 | 10546 | 991800 |
| js/nbody | ours-pgo | 2508 | 1985 | 175 | 71 | 162 | 132 | 17 | 1280 | 1628 | 366 | 268 | 8647 | 700024 |
| js/startup | ours-pgo | 1905 | 1311 | 86 | 31 | 110 | 101 | 17 | 764 | 873 | 224 | 164 | 5634 | 501632 |
