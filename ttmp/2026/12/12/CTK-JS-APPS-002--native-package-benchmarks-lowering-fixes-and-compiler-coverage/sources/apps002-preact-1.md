# Benchmarks: apps002-preact-1

- **Run:** 2026-12-13 04:08 UTC, commit 11a071b+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.27 0.85 0.78 → 1.33 0.87 0.79.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3794 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-front | ours-pgo |
|---|---:|---:|---:|
| js/preact-ssr | 101 | 334 | 314 |
| js/startup | 30.1 | 3.04 | 2.55~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-front | ours-pgo |
|---|---:|---:|---:|
| js/preact-ssr | 71.1 | 331 | 311 |

## JS: run time relative to node (lower is faster)

| workload | ours-front | ours-pgo |
|---|---:|---:|
| js/preact-ssr | 4.66 | 4.38 |
| **geometric mean (kernels)** | **4.657** | **4.375** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/preact-ssr | ours-front | 2420 | 2533 | 249 | 90 | 200 | 208 | 26 | 1863 | 4073 | 519 | 556 | 12805 | 1514056 |
| js/preact-ssr | ours-pgo | 2618 | 2429 | 224 | 135 | 461 | 207 | 26 | 1709 | 2654 | 453 | 475 | 11460 | 1256576 |
| js/startup | ours-front | 1231 | 913 | 71 | 36 | 97 | 80 | 13 | 614 | 581 | 162 | 150 | 3976 | 509976 |
| js/startup | ours-pgo | 1542 | 1135 | 55 | 39 | 90 | 74 | 12 | 621 | 638 | 211 | 151 | 4592 | 509976 |
