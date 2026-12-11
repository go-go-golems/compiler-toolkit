# Benchmarks: ctk-js-017c-uu-before-p2c

- **Run:** 2026-12-11 16:00 UTC, commit 3b0b671; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.89 9.88 9.65 → 10.99 10.59 10.09.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3792 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 31.1 | 39.2~ | 3.42~ | 2.76~ | 39.7 | 39.8 |
| js/picomatch-many | 497 | 1628 | 25993 | 10455 | 34764 | 12897 |
| js/cookie-many | 432 | 1044 | 2500 | 2327 | 3063 | 2871 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/picomatch-many | 459 | 1578 | 25990 | 10453 | 34711 | 12828 |
| js/cookie-many | 396 | 1005 | 2496 | 2324 | 3014 | 2825 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/picomatch-many | 0.29 | 16.48 | 6.63 | 22.00 | 8.13 |
| js/cookie-many | 0.39 | 2.48 | 2.31 | 3.00 | 2.81 |
| **geometric mean (programs)** | **0.338** | **6.398** | **3.915** | **8.124** | **4.782** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/picomatch-many | 3.44 | 56.62 | 22.77 | 75.61 | 27.95 |
| js/cookie-many | 2.54 | 6.31 | 5.87 | 7.62 | 7.14 |
| **geometric mean (programs)** | **2.954** | **18.902** | **11.566** | **24.001** | **14.128** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2398 | 2234 | 109 | 37 | 130 | 105 | 20 | 1179 | 1131 | 302 | 188 | 7833 | 542592 |
| js/startup | ours-pgo | 2048 | 2676 | 145 | 63 | 147 | 123 | 24 | 1226 | 943 | 265 | 198 | 7857 | 542592 |
| js/startup | ours-wasm | 2398 | 2234 |  |  |  |  |  |  |  | 1788 |  | 6420 | 428270 |
| js/startup | ours-pgo-wasm | 2048 | 2676 |  |  |  |  |  |  |  | 1737 |  | 6461 | 428270 |
| js/picomatch-many | ours | 5237 | 6944 | 740 | 150 | 346 | 318 | 30 | 3581 | 11010 | 1261 | 994 | 30612 | 2422488 |
| js/picomatch-many | ours-pgo | 5375 | 6048 | 635 | 149 | 317 | 315 | 31 | 3365 | 10804 | 1210 | 1255 | 29504 | 2725808 |
| js/picomatch-many | ours-wasm | 5237 | 6944 |  |  |  |  |  |  |  | 9059 |  | 21240 | 1520941 |
| js/picomatch-many | ours-pgo-wasm | 5375 | 6048 |  |  |  |  |  |  |  | 8480 |  | 19902 | 1654778 |
| js/cookie-many | ours | 1657 | 2584 | 149 | 84 | 154 | 153 | 20 | 1569 | 1516 | 386 | 365 | 8637 | 972616 |
| js/cookie-many | ours-pgo | 1649 | 2640 | 186 | 92 | 177 | 174 | 26 | 1566 | 1731 | 411 | 390 | 9040 | 1017744 |
| js/cookie-many | ours-wasm | 1657 | 2584 |  |  |  |  |  |  |  | 3272 |  | 7512 | 735535 |
| js/cookie-many | ours-pgo-wasm | 1649 | 2640 |  |  |  |  |  |  |  | 4007 |  | 8296 | 767764 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/picomatch-many | ours-wasm | 3574 | 34711 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 12828 |
| js/cookie-many | ours-wasm | 989 | 3014 |
| js/cookie-many | ours-pgo-wasm | 989 | 2825 |
