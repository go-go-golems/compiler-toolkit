# Benchmarks: js017i-bling-before-p2b

- **Run:** 2026-12-11 22:51 UTC, commit 80a7cd2; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.21 1.26 2.18 → 1.08 1.19 1.92.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 16.8 | 2.48 | 1.75~ | 20.9 | 22.1 |
| js/acorn-parse | 236 | 4468 | 903 | 7307 | 2408 |
| js/react-ssr | 184 | 5146 | 1346 | 8588 | 2996 |
| js/picomatch-many | 237 | 15012 | 4763 | 21612 | 6806 |
| js/cookie-many | 162 | 1150 | 1059 | 1589 | 1490 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/acorn-parse | 208 | 4465 | 901 | 7274 | 2369 |
| js/react-ssr | 160 | 5143 | 1344 | 8543 | 2955 |
| js/picomatch-many | 215 | 15009 | 4761 | 21575 | 6764 |
| js/cookie-many | 142 | 1148 | 1057 | 1564 | 1466 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 21.49 | 4.33 | 35.00 | 11.40 |
| js/react-ssr | 32.20 | 8.41 | 53.48 | 18.50 |
| js/picomatch-many | 69.74 | 22.12 | 100.25 | 31.43 |
| js/cookie-many | 8.09 | 7.45 | 11.02 | 10.33 |
| **geometric mean (programs)** | **24.993** | **8.805** | **37.925** | **16.176** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1564 | 1323 | 81 | 30 | 86 | 72 | 748 | 588 | 200 | 142 | 4834 | 617400 |
| js/startup | ours-pgo | 1361 | 1263 | 62 | 32 | 77 | 76 | 745 | 542 | 195 | 144 | 4495 | 617400 |
| js/startup | ours-wasm | 1564 | 1323 |  |  |  |  |  |  | 1109 |  | 3995 | 428270 |
| js/startup | ours-pgo-wasm | 1361 | 1263 |  |  |  |  |  |  | 1059 |  | 3683 | 428270 |
| js/acorn-parse | ours | 5374 | 7440 | 766 | 177 | 457 | 465 | 5574 | 7281 | 1524 | 1057 | 30113 | 4143144 |
| js/acorn-parse | ours-pgo | 7378 | 10086 | 1094 | 251 | 622 | 639 | 7503 | 11288 | 1966 | 1350 | 42178 | 4602192 |
| js/acorn-parse | ours-wasm | 5374 | 7440 |  |  |  |  |  |  | 9193 |  | 22006 | 3562801 |
| js/acorn-parse | ours-pgo-wasm | 7378 | 10086 |  |  |  |  |  |  | 13937 |  | 31401 | 4045919 |
| js/react-ssr | ours | 4926 | 5987 | 1701 | 140 | 330 | 339 | 4382 | 6903 | 1118 | 883 | 26708 | 2815344 |
| js/react-ssr | ours-pgo | 4443 | 5647 | 783 | 134 | 331 | 333 | 5207 | 5367 | 1034 | 842 | 24119 | 2487880 |
| js/react-ssr | ours-wasm | 4926 | 5987 |  |  |  |  |  |  | 8277 |  | 19189 | 2516379 |
| js/react-ssr | ours-pgo-wasm | 4443 | 5647 |  |  |  |  |  |  | 7724 |  | 17814 | 2312036 |
| js/picomatch-many | ours | 3108 | 3975 | 370 | 98 | 238 | 239 | 2774 | 3752 | 726 | 565 | 15844 | 1829656 |
| js/picomatch-many | ours-pgo | 3562 | 4944 | 442 | 106 | 264 | 271 | 3129 | 7183 | 876 | 629 | 21406 | 1960944 |
| js/picomatch-many | ours-wasm | 3108 | 3975 |  |  |  |  |  |  | 4979 |  | 12061 | 1520761 |
| js/picomatch-many | ours-pgo-wasm | 3562 | 4944 |  |  |  |  |  |  | 5636 |  | 14142 | 1654598 |
| js/cookie-many | ours | 1357 | 2387 | 138 | 62 | 144 | 146 | 1478 | 1033 | 364 | 295 | 7404 | 1039264 |
| js/cookie-many | ours-pgo | 1461 | 2527 | 155 | 63 | 151 | 156 | 1545 | 1125 | 413 | 315 | 7912 | 1039336 |
| js/cookie-many | ours-wasm | 1357 | 2387 |  |  |  |  |  |  | 2353 |  | 6098 | 735509 |
| js/cookie-many | ours-pgo-wasm | 1461 | 2527 |  |  |  |  |  |  | 2580 |  | 6568 | 767738 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 7274 |
| js/acorn-parse | ours-pgo-wasm | 68 | 2369 |
| js/react-ssr | ours-wasm | 482 | 8543 |
| js/react-ssr | ours-pgo-wasm | 482 | 2955 |
| js/picomatch-many | ours-wasm | 3574 | 21575 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 6764 |
| js/cookie-many | ours-wasm | 989 | 1564 |
| js/cookie-many | ours-pgo-wasm | 989 | 1466 |
