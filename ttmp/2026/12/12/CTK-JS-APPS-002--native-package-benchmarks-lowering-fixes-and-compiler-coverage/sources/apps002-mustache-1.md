# Benchmarks: apps002-mustache-1

- **Run:** 2026-12-13 04:04 UTC, commit 027b2b3+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.19 0.76 0.75 → 1.26 0.78 0.76.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3795 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-front | ours-pgo |
|---|---:|---:|---:|
| js/mustache | 123 | 361 | 328 |
| js/startup | 28.9~ | 2.92 | 2.52~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-front | ours-pgo |
|---|---:|---:|---:|
| js/mustache | 93.0 | 358 | 326 |

## JS: run time relative to node (lower is faster)

| workload | ours-front | ours-pgo |
|---|---:|---:|
| js/mustache | 3.85 | 3.50 |
| **geometric mean (kernels)** | **3.845** | **3.504** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/mustache | ours-front | 1617 | 1970 | 156 | 65 | 155 | 151 | 19 | 1407 | 1563 | 331 | 349 | 7837 | 1020960 |
| js/mustache | ours-pgo | 2831 | 2660 | 246 | 105 | 248 | 221 | 30 | 2420 | 3883 | 518 | 521 | 13769 | 1328568 |
| js/startup | ours-front | 1257 | 874 | 58 | 31 | 89 | 70 | 11 | 719 | 547 | 154 | 150 | 3985 | 509904 |
| js/startup | ours-pgo | 1611 | 1006 | 68 | 26 | 88 | 66 | 13 | 639 | 616 | 166 | 151 | 4475 | 509904 |
