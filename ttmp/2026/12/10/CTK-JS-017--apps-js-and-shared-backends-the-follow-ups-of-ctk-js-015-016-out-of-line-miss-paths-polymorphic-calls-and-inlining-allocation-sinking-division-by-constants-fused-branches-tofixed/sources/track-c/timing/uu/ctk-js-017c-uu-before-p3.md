# Benchmarks: ctk-js-017c-uu-before-p3

- **Run:** 2026-12-11 00:56 UTC, commit 3b0b671; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 6.36 8.72 9.43 → 6.25 7.45 8.81.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3794 MHz over the rounds; other reserved CPUs at most 5.6 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 30.0 | 33.7 | 2.99~ | 2.52~ | 36.0 | 34.9~ |
| js/react-ssr | 354 | 1356 | 8607 | 2967 | 14896~ | 4607 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/react-ssr | 319 | 1314 | 8604 | 2964 | 14837 | 4548 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 0.24 | 6.55 | 2.26 | 11.29 | 3.46 |
| **geometric mean (programs)** | **0.243** | **6.545** | **2.255** | **11.288** | **3.460** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 4.12 | 26.94 | 9.28 | 46.47 | 14.24 |
| **geometric mean (programs)** | **4.117** | **26.944** | **9.284** | **46.467** | **14.242** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1635 | 1407 | 80 | 32 | 105 | 73 | 13 | 706 | 755 | 192 | 181 | 5178 | 542592 |
| js/startup | ours-pgo | 1299 | 1425 | 78 | 25 | 73 | 67 | 10 | 778 | 634 | 168 | 185 | 4742 | 542592 |
| js/startup | ours-wasm | 1635 | 1407 |  |  |  |  |  |  |  | 1228 |  | 4270 | 428270 |
| js/startup | ours-pgo-wasm | 1299 | 1425 |  |  |  |  |  |  |  | 1324 |  | 4048 | 428270 |
| js/react-ssr | ours | 5651 | 5896 | 891 | 154 | 343 | 312 | 29 | 4562 | 16956 | 1214 | 1600 | 37607 | 3981624 |
| js/react-ssr | ours-pgo | 5507 | 5710 | 1566 | 153 | 340 | 326 | 224 | 3646 | 11689 | 937 | 1330 | 31427 | 3301904 |
| js/react-ssr | ours-wasm | 5651 | 5896 |  |  |  |  |  |  |  | 9566 |  | 21113 | 2516519 |
| js/react-ssr | ours-pgo-wasm | 5507 | 5710 |  |  |  |  |  |  |  | 8606 |  | 19823 | 2312176 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/react-ssr | ours-wasm | 482 | 14837 |
| js/react-ssr | ours-pgo-wasm | 482 | 4548 |
