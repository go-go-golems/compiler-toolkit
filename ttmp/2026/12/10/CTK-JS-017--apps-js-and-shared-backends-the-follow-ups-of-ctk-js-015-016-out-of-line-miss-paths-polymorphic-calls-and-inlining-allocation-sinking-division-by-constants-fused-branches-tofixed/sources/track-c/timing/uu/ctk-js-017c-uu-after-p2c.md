# Benchmarks: ctk-js-017c-uu-after-p2c

- **Run:** 2026-12-11 16:11 UTC, commit 94263fe+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.89 11.16 10.4 → 9.95 10.22 10.25.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3794 MHz over the rounds; other reserved CPUs at most 5.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 32.2 | 37.4~ | 3.21~ | 2.53~ | 38.2~ | 38.8~ |
| js/picomatch-many | 496 | 1611 | 26060 | 11288 | 35015 | 13423~ |
| js/cookie-many | 431 | 1043 | 2480 | 2292 | 3030 | 2883 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/picomatch-many | 455 | 1565 | 26057 | 11286 | 34964 | 13367 |
| js/cookie-many | 396 | 1004 | 2477 | 2290 | 2987 | 2836 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/picomatch-many | 0.29 | 16.65 | 7.21 | 22.34 | 8.54 |
| js/cookie-many | 0.39 | 2.47 | 2.28 | 2.97 | 2.82 |
| **geometric mean (programs)** | **0.339** | **6.408** | **4.055** | **8.152** | **4.912** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/picomatch-many | 3.44 | 57.23 | 24.79 | 76.79 | 29.36 |
| js/cookie-many | 2.54 | 6.25 | 5.78 | 7.54 | 7.16 |
| **geometric mean (programs)** | **2.952** | **18.917** | **11.971** | **24.064** | **14.499** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2157 | 1946 | 115 | 44 | 139 | 98 | 17 | 998 | 892 | 231 | 188 | 6826 | 542592 |
| js/startup | ours-pgo | 1684 | 2309 | 103 | 52 | 95 | 100 | 19 | 872 | 805 | 214 | 191 | 6444 | 542592 |
| js/startup | ours-wasm | 2157 | 1946 |  |  |  |  |  |  |  | 1753 |  | 5856 | 428270 |
| js/startup | ours-pgo-wasm | 1684 | 2309 |  |  |  |  |  |  |  | 1526 |  | 5519 | 428270 |
| js/picomatch-many | ours | 5144 | 6995 | 637 | 133 | 359 | 375 | 52 | 4174 | 12119 | 1279 | 1080 | 32345 | 2422488 |
| js/picomatch-many | ours-pgo | 8004 | 8644 | 913 | 172 | 392 | 516 | 42 | 6069 | 14808 | 1748 | 1560 | 42867 | 2717616 |
| js/picomatch-many | ours-wasm | 5144 | 6995 |  |  |  |  |  |  |  | 8128 |  | 20267 | 1520941 |
| js/picomatch-many | ours-pgo-wasm | 8004 | 8644 |  |  |  |  |  |  |  | 10975 |  | 27623 | 1714141 |
| js/cookie-many | ours | 3514 | 3616 | 206 | 98 | 228 | 234 | 27 | 2185 | 1829 | 449 | 379 | 12765 | 972616 |
| js/cookie-many | ours-pgo | 2151 | 4491 | 281 | 151 | 263 | 240 | 42 | 2573 | 2545 | 549 | 437 | 13722 | 1038224 |
| js/cookie-many | ours-wasm | 3514 | 3616 |  |  |  |  |  |  |  | 3581 |  | 10711 | 735535 |
| js/cookie-many | ours-pgo-wasm | 2151 | 4491 |  |  |  |  |  |  |  | 3984 |  | 10626 | 789314 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/picomatch-many | ours-wasm | 3574 | 34964 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 13367 |
| js/cookie-many | ours-wasm | 989 | 2987 |
| js/cookie-many | ours-pgo-wasm | 989 | 2836 |
