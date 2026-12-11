# Benchmarks: ctk-js-017c-uu-after-p3

- **Run:** 2026-12-11 15:34 UTC, commit 94263fe; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.74 10.15 8.03 → 9.87 10.15 8.39.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3792 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 30.4~ | 36.0 | 3.26~ | 2.51~ | 38.3~ | 37.6 |
| js/react-ssr | 380 | 1430 | 8595 | 3139 | 14600~ | 5254 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/react-ssr | 341 | 1387 | 8591 | 3137 | 14543 | 5196 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 0.25 | 6.19 | 2.26 | 10.49 | 3.75 |
| **geometric mean (programs)** | **0.246** | **6.194** | **2.262** | **10.486** | **3.746** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 4.07 | 25.20 | 9.20 | 42.66 | 15.24 |
| **geometric mean (programs)** | **4.069** | **25.201** | **9.201** | **42.661** | **15.242** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1869 | 1528 | 99 | 33 | 132 | 94 | 16 | 887 | 872 | 218 | 171 | 5919 | 542592 |
| js/startup | ours-pgo | 1527 | 1592 | 80 | 28 | 139 | 88 | 16 | 871 | 622 | 188 | 187 | 5338 | 542592 |
| js/startup | ours-wasm | 1869 | 1528 |  |  |  |  |  |  |  | 1284 |  | 4681 | 428270 |
| js/startup | ours-pgo-wasm | 1527 | 1592 |  |  |  |  |  |  |  | 1526 |  | 4645 | 428270 |
| js/react-ssr | ours | 6403 | 6918 | 1007 | 146 | 354 | 399 | 46 | 5314 | 18953 | 1482 | 1982 | 43003 | 3981624 |
| js/react-ssr | ours-pgo | 8202 | 8197 | 1404 | 211 | 513 | 463 | 30 | 5768 | 17565 | 1384 | 1534 | 45272 | 3510800 |
| js/react-ssr | ours-wasm | 6403 | 6918 |  |  |  |  |  |  |  | 12436 |  | 25757 | 2516519 |
| js/react-ssr | ours-pgo-wasm | 8202 | 8197 |  |  |  |  |  |  |  | 12509 |  | 28909 | 2519674 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/react-ssr | ours-wasm | 482 | 14543 |
| js/react-ssr | ours-pgo-wasm | 482 | 5196 |
