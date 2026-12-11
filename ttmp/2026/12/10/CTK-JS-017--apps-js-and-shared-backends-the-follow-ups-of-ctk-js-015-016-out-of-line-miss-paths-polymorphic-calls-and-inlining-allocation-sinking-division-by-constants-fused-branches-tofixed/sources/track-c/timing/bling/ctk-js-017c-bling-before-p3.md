# Benchmarks: ctk-js-017c-bling-before-p3

- **Run:** 2026-12-11 01:06 UTC, commit 3b0b671; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.1 2.96 6.14 → 1.39 2.57 5.69.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 16.6~ | 19.8 | 2.22~ | 1.51~ | 19.9~ | 21.9 |
| js/react-ssr | 182 | 512 | 5156 | 1340 | 8733 | 3004 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/react-ssr | 157 | 487 | 5154 | 1338 | 8686 | 2962 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 0.32 | 10.58 | 2.75 | 17.83 | 6.08 |
| **geometric mean (programs)** | **0.323** | **10.582** | **2.748** | **17.832** | **6.082** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/react-ssr | 3.09 | 32.75 | 8.50 | 55.19 | 18.82 |
| **geometric mean (programs)** | **3.095** | **32.748** | **8.504** | **55.186** | **18.822** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 6393 | 5487 | 307 | 85 | 320 | 159 | 2787 | 2362 | 835 | 378 | 19113 | 617400 |
| js/startup | ours-pgo | 5323 | 4100 | 127 | 44 | 91 | 281 | 2081 | 1658 | 605 | 390 | 14699 | 617400 |
| js/startup | ours-wasm | 6393 | 5487 |  |  |  |  |  |  | 4845 |  | 16726 | 428270 |
| js/startup | ours-pgo-wasm | 5323 | 4100 |  |  |  |  |  |  | 2883 |  | 12306 | 428270 |
| js/react-ssr | ours | 7913 | 10072 | 1169 | 181 | 470 | 450 | 11166 | 14432 | 2205 | 989 | 49047 | 2815344 |
| js/react-ssr | ours-pgo | 10322 | 9032 | 1276 | 163 | 424 | 393 | 7176 | 11655 | 1637 | 1019 | 43095 | 2487984 |
| js/react-ssr | ours-wasm | 7913 | 10072 |  |  |  |  |  |  | 14203 |  | 32188 | 2516379 |
| js/react-ssr | ours-pgo-wasm | 10322 | 9032 |  |  |  |  |  |  | 15038 |  | 34392 | 2312036 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/react-ssr | ours-wasm | 482 | 8686 |
| js/react-ssr | ours-pgo-wasm | 482 | 2962 |
