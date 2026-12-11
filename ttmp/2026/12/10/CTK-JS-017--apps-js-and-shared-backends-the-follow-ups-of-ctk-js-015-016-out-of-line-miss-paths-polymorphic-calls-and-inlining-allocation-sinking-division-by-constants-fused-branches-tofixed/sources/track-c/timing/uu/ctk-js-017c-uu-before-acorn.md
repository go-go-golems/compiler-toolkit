# Benchmarks: ctk-js-017c-uu-before-acorn

- **Run:** 2026-12-11 15:10 UTC, commit 3b0b671; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.76 0.91 0.33 → 8.06 3.35 1.27.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3794 MHz over the rounds; other reserved CPUs at most 1.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/startup | 30.3~ | 36.3~ | 3.38~ | 39.2~ |
| js/acorn-parse | 461~ | 1043 | 7885 | 11872~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 418 | 993 | 7882 | 11816 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 0.42 | 7.94 | 11.90 |
| **geometric mean (programs)** | **0.421** | **7.940** | **11.904** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 2.38 | 18.87 | 28.29 |
| **geometric mean (programs)** | **2.377** | **18.871** | **28.291** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1612 | 1290 | 80 | 28 | 91 | 67 | 13 | 731 | 701 | 187 | 171 | 4972 | 542592 |
| js/startup | ours-wasm | 1612 | 1290 |  |  |  |  |  |  |  | 1115 |  | 4017 | 428270 |
| js/acorn-parse | ours | 6005 | 7037 | 905 | 220 | 494 | 449 | 33 | 6356 | 14206 | 1343 | 1608 | 38654 | 4436872 |
| js/acorn-parse | ours-wasm | 6005 | 7037 |  |  |  |  |  |  |  | 10734 |  | 23775 | 3562827 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 11816 |
