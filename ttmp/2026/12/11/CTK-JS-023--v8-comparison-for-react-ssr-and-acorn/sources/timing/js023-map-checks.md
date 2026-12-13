# Benchmarks: js023-map-checks

- **Run:** 2026-12-12 13:07 UTC, commit 113a75d; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.89 1.3 0.82 → 2.06 1.34 0.84.
- **Timing:** tools/uu/timed.sh, CPUs 15, 11 (each workload on one; its cells' `cpu` in the JSON); clock 3794–3797 MHz over the rounds; other reserved CPUs at most 1.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 29.0 | 3.02~ |
| js/acorn-parse | 420 | 807 |
| js/react-ssr | 344 | 2012 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/acorn-parse | 382 | 804 |
| js/react-ssr | 310 | 2009 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/acorn-parse | 2.10 |
| js/react-ssr | 6.48 |
| **geometric mean (programs)** | **3.693** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1625 | 984 | 55 | 37 | 87 | 66 | 12 | 610 | 627 | 172 | 151 | 4451 | 501712 |
| js/acorn-parse | ours-pgo | 15125 | 15612 | 1294 | 424 | 979 | 2513 | 65 | 11056 | 31090 | 4978 | 2763 | 86352 | 6632880 |
| js/react-ssr | ours-pgo | 6387 | 5055 | 634 | 167 | 395 | 382 | 36 | 3847 | 13597 | 1117 | 1159 | 32930 | 2839560 |
