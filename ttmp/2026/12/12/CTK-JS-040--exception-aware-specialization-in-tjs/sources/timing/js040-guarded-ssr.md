# Benchmarks: js040-guarded-ssr

- **Run:** 2026-12-12 21:14 UTC, commit bd5f61c+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.6 0.95 0.83 → 1.59 0.97 0.84.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ssr-combined | ssr-guarded |
|---|---:|---:|---:|
| js/startup | 29.8 | 2.92~ | 2.90~ |
| js/react-ssr | 345 | 1160 | 1100 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ssr-combined | ssr-guarded |
|---|---:|---:|---:|
| js/react-ssr | 310 | 1157 | 1097 |

## JS: run time relative to node (lower is faster)

| workload | ssr-combined | ssr-guarded |
|---|---:|---:|
| js/react-ssr | 3.73 | 3.53 |
| **geometric mean (programs)** | **3.728** | **3.534** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ssr-combined | 1614 | 994 | 54 | 38 | 88 | 79 | 12 | 609 | 611 | 163 | 149 | 4435 | 501712 |
| js/startup | ssr-guarded | 1299 | 870 | 58 | 36 | 80 | 72 | 12 | 598 | 528 | 151 | 148 | 3875 | 501712 |
| js/react-ssr | ssr-combined | 6596 | 5232 | 651 | 185 | 441 | 408 | 44 | 4419 | 14690 | 1285 | 1190 | 35312 | 2897200 |
| js/react-ssr | ssr-guarded | 6187 | 5364 | 662 | 168 | 404 | 399 | 32 | 4782 | 12823 | 1067 | 1200 | 33240 | 2901296 |
