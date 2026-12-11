# Benchmarks: ctk-js-017c-uu-after-acorn

- **Run:** 2026-12-11 15:16 UTC, commit 94263fe; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.89 7.68 3.59 → 8.97 7.99 4.16.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3792 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/startup | 29.3~ | 36.0 | 3.27 | 36.0~ |
| js/acorn-parse | 447 | 1038 | 7777 | 11906~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 403 | 987 | 7773 | 11853 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 0.41 | 7.88 | 12.01 |
| **geometric mean (programs)** | **0.408** | **7.875** | **12.008** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 2.45 | 19.29 | 29.41 |
| **geometric mean (programs)** | **2.449** | **19.288** | **29.413** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1998 | 1831 | 104 | 50 | 127 | 107 | 18 | 895 | 838 | 212 | 181 | 6360 | 542592 |
| js/startup | ours-wasm | 1998 | 1831 |  |  |  |  |  |  |  | 1650 |  | 5479 | 428270 |
| js/acorn-parse | ours | 7878 | 9458 | 1193 | 261 | 731 | 679 | 67 | 6928 | 16552 | 4021 | 1826 | 49594 | 4436872 |
| js/acorn-parse | ours-wasm | 7878 | 9458 |  |  |  |  |  |  |  | 13043 |  | 30379 | 3562827 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 11853 |
