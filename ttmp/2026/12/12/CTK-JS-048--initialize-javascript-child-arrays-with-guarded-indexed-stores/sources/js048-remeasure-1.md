# Benchmarks: js048-remeasure-1

- **Run:** 2026-12-13 02:22 UTC, commit 88e05ac+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 18.73 18.69 17.35 → 18.38 18.62 17.34.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3794 MHz over the rounds; other reserved CPUs at most 29.7 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo | ssr-iteration |
|---|---:|---:|---:|
| js/startup | 34.3~ | 3.78~ | 3.15~ |
| js/react-ssr | 396~ | 1317 | 753~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo | ssr-iteration |
|---|---:|---:|---:|
| js/react-ssr | 350 | 1313 | 750 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo | ssr-iteration |
|---|---:|---:|
| js/react-ssr | 3.76 | 2.15 |
| **geometric mean (programs)** | **3.757** | **2.145** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 3695 | 2486 | 219 | 100 | 304 | 190 | 43 | 1861 | 1751 | 489 | 207 | 11427 | 509904 |
| js/startup | ssr-iteration | 3958 | 3039 | 100 | 103 | 470 | 147 | 20 | 1477 | 1154 | 341 | 193 | 11054 | 509904 |
| js/react-ssr | ours-pgo | 16651 | 14029 | 1435 | 420 | 1024 | 1067 | 87 | 10865 | 29111 | 2533 | 1852 | 79435 | 2897056 |
| js/react-ssr | ssr-iteration | 15203 | 14126 | 1548 | 446 | 991 | 1110 | 138 | 9739 | 28872 | 2653 | 1684 | 76900 | 2918304 |
