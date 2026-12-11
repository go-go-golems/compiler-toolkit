# Benchmarks: js017i-before-p2

- **Run:** 2026-12-11 20:52 UTC, commit 80a7cd2; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.36 11.75 12.81 → 12.47 12.13 12.51.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3792 MHz over the rounds; other reserved CPUs at most 3.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 32.8~ | 3.59 | 2.66~ | 37.8~ | 38.5~ |
| js/acorn-parse | 474 | 7867 | 2142 | 12949 | 4611~ |
| js/react-ssr | 398~ | 8610 | 2975 | 13484~ | 5093~ |
| js/picomatch-many | 495 | 25987 | 10948 | 34691 | 12622 |
| js/cookie-many | 435 | 2516 | 2348 | 3041 | 2913 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/acorn-parse | 428 | 7863 | 2140 | 12888 | 4551 |
| js/react-ssr | 355 | 8607 | 2973 | 13412 | 5022 |
| js/picomatch-many | 458 | 25984 | 10946 | 34637 | 12560 |
| js/cookie-many | 399 | 2512 | 2345 | 2997 | 2863 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 18.35 | 4.99 | 30.08 | 10.62 |
| js/react-ssr | 24.22 | 8.37 | 37.75 | 14.14 |
| js/picomatch-many | 56.77 | 23.91 | 75.67 | 27.44 |
| js/cookie-many | 6.30 | 5.89 | 7.52 | 7.18 |
| **geometric mean (programs)** | **19.972** | **8.757** | **28.352** | **13.117** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2286 | 1854 | 114 | 43 | 129 | 104 | 17 | 1139 | 915 | 251 | 188 | 7040 | 542592 |
| js/startup | ours-pgo | 1738 | 2051 | 132 | 83 | 181 | 133 | 27 | 1471 | 759 | 217 | 189 | 6980 | 542592 |
| js/startup | ours-wasm | 2286 | 1854 |  |  |  |  |  |  |  | 1422 |  | 5563 | 428270 |
| js/startup | ours-pgo-wasm | 1738 | 2051 |  |  |  |  |  |  |  | 1452 |  | 5240 | 428270 |
| js/acorn-parse | ours | 9213 | 10513 | 1123 | 232 | 545 | 817 | 52 | 9222 | 18179 | 2441 | 2120 | 54457 | 4436872 |
| js/acorn-parse | ours-pgo | 12892 | 18228 | 1972 | 451 | 1272 | 1070 | 71 | 11104 | 23631 | 2558 | 2697 | 75946 | 5137504 |
| js/acorn-parse | ours-wasm | 9213 | 10513 |  |  |  |  |  |  |  | 17953 |  | 37678 | 3562827 |
| js/acorn-parse | ours-pgo-wasm | 12892 | 18228 |  |  |  |  |  |  |  | 24806 |  | 55927 | 4045945 |
| js/react-ssr | ours | 7145 | 8967 | 1136 | 178 | 417 | 443 | 29 | 5439 | 21493 | 1851 | 1931 | 49029 | 3981624 |
| js/react-ssr | ours-pgo | 6942 | 8456 | 1171 | 190 | 432 | 398 | 42 | 6881 | 14716 | 1345 | 1507 | 42080 | 3301904 |
| js/react-ssr | ours-wasm | 7145 | 8967 |  |  |  |  |  |  |  | 13518 |  | 29630 | 2516519 |
| js/react-ssr | ours-pgo-wasm | 6942 | 8456 |  |  |  |  |  |  |  | 11208 |  | 26607 | 2312176 |
| js/picomatch-many | ours | 4167 | 5615 | 524 | 134 | 290 | 275 | 35 | 3064 | 10329 | 982 | 1064 | 26478 | 2422488 |
| js/picomatch-many | ours-pgo | 4448 | 6444 | 634 | 149 | 361 | 390 | 44 | 3981 | 10949 | 1128 | 1257 | 29784 | 2725808 |
| js/picomatch-many | ours-wasm | 4167 | 5615 |  |  |  |  |  |  |  | 7239 |  | 17020 | 1520941 |
| js/picomatch-many | ours-pgo-wasm | 4448 | 6444 |  |  |  |  |  |  |  | 10072 |  | 20964 | 1654778 |
| js/cookie-many | ours | 1877 | 2648 | 203 | 83 | 182 | 170 | 29 | 1691 | 1445 | 389 | 375 | 9093 | 972616 |
| js/cookie-many | ours-pgo | 1749 | 3113 | 207 | 89 | 192 | 241 | 36 | 1944 | 1954 | 430 | 389 | 10342 | 1017744 |
| js/cookie-many | ours-wasm | 1877 | 2648 |  |  |  |  |  |  |  | 2979 |  | 7504 | 735535 |
| js/cookie-many | ours-pgo-wasm | 1749 | 3113 |  |  |  |  |  |  |  | 3289 |  | 8150 | 767764 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 12888 |
| js/acorn-parse | ours-pgo-wasm | 68 | 4551 |
| js/react-ssr | ours-wasm | 482 | 13412 |
| js/react-ssr | ours-pgo-wasm | 482 | 5022 |
| js/picomatch-many | ours-wasm | 3574 | 34637 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 12560 |
| js/cookie-many | ours-wasm | 989 | 2997 |
| js/cookie-many | ours-pgo-wasm | 989 | 2863 |
