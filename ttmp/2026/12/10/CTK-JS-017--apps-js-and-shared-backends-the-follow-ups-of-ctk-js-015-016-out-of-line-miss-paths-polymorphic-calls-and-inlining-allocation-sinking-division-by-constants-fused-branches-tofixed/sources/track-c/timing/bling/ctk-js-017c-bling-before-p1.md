# Benchmarks: ctk-js-017c-bling-before-p1

- **Run:** 2026-12-11 01:14 UTC, commit 3b0b671; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1 1.46 4.13 → 1.47 1.48 3.81.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 17.3 | 21.2 | 2.09~ | 1.36~ | 19.7~ | 22.1~ |
| js/richards | 94.8 | 864 | 800 | 592 | 1007 | 672 |
| js/deltablue | 124 | 1619 | 1722 | 1257 | 2353 | 1647 |
| js/navier-stokes | 131 | 846 | 662 | 191 | 953 | 460 |
| js/splay | 280 | 355 | 458 | 426 | 586 | 642 |
| js/crypto | 126 | 1127 | 661 | 310 | 1602 | 1300 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/richards | 76.7 | 844 | 798 | 590 | 984 | 647 |
| js/deltablue | 105 | 1597 | 1720 | 1256 | 2327 | 1621 |
| js/navier-stokes | 112 | 822 | 660 | 190 | 929 | 432 |
| js/splay | 236 | 323 | 455 | 425 | 522 | 577 |
| js/crypto | 108 | 1106 | 659 | 309 | 1557 | 1258 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 0.09 | 0.95 | 0.70 | 1.17 | 0.77 |
| js/deltablue | 0.07 | 1.08 | 0.79 | 1.46 | 1.02 |
| js/navier-stokes | 0.14 | 0.80 | 0.23 | 1.13 | 0.53 |
| js/splay | 0.73 | 1.41 | 1.32 | 1.62 | 1.79 |
| js/crypto | 0.10 | 0.60 | 0.28 | 1.41 | 1.14 |
| **geometric mean (programs)** | **0.142** | **0.928** | **0.542** | **1.344** | **0.964** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 11.00 | 10.40 | 7.70 | 12.83 | 8.44 |
| js/deltablue | 15.21 | 16.39 | 11.96 | 22.17 | 15.44 |
| js/navier-stokes | 7.33 | 5.89 | 1.69 | 8.29 | 3.85 |
| js/splay | 1.37 | 1.93 | 1.80 | 2.22 | 2.45 |
| js/crypto | 10.27 | 6.12 | 2.87 | 14.46 | 11.67 |
| **geometric mean (programs)** | **7.036** | **6.529** | **3.813** | **9.454** | **6.783** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 6298 | 5680 | 314 | 120 | 358 | 327 | 3002 | 2487 | 901 | 569 | 20055 | 617400 |
| js/startup | ours-pgo | 4277 | 5161 | 245 | 103 | 208 | 301 | 2262 | 1387 | 602 | 413 | 14959 | 617400 |
| js/startup | ours-wasm | 6298 | 5680 |  |  |  |  |  |  | 5763 |  | 17741 | 428270 |
| js/startup | ours-pgo-wasm | 4277 | 5161 |  |  |  |  |  |  | 3108 |  | 12546 | 428270 |
| js/richards | ours | 5593 | 8956 | 567 | 143 | 505 | 347 | 2990 | 2274 | 1425 | 523 | 23324 | 1106872 |
| js/richards | ours-pgo | 6983 | 9589 | 456 | 179 | 368 | 375 | 3387 | 2240 | 832 | 694 | 25104 | 1172624 |
| js/richards | ours-wasm | 5593 | 8956 |  |  |  |  |  |  | 6462 |  | 21011 | 814477 |
| js/richards | ours-pgo-wasm | 6983 | 9589 |  |  |  |  |  |  | 7334 |  | 23907 | 834022 |
| js/deltablue | ours | 5455 | 9397 | 403 | 132 | 256 | 182 | 3270 | 2624 | 943 | 444 | 23106 | 1242232 |
| js/deltablue | ours-pgo | 4964 | 11004 | 491 | 209 | 344 | 334 | 5487 | 3845 | 1534 | 1011 | 29224 | 1373424 |
| js/deltablue | ours-wasm | 5455 | 9397 |  |  |  |  |  |  | 7404 |  | 22256 | 944917 |
| js/deltablue | ours-pgo-wasm | 4964 | 11004 |  |  |  |  |  |  | 5873 |  | 21842 | 1070960 |
| js/navier-stokes | ours | 3932 | 4434 | 202 | 103 | 228 | 200 | 2681 | 1852 | 645 | 414 | 14691 | 1106072 |
| js/navier-stokes | ours-pgo | 2992 | 6310 | 271 | 99 | 264 | 296 | 2941 | 2389 | 736 | 388 | 16685 | 1171800 |
| js/navier-stokes | ours-wasm | 3932 | 4434 |  |  |  |  |  |  | 4361 |  | 12726 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 2992 | 6310 |  |  |  |  |  |  | 6841 |  | 16143 | 1026192 |
| js/splay | ours | 2328 | 2761 | 128 | 57 | 120 | 136 | 1326 | 847 | 333 | 197 | 8232 | 753672 |
| js/splay | ours-pgo | 2002 | 2907 | 154 | 54 | 125 | 126 | 1645 | 1339 | 362 | 246 | 8959 | 884960 |
| js/splay | ours-wasm | 2328 | 2761 |  |  |  |  |  |  | 2056 |  | 7145 | 552638 |
| js/splay | ours-pgo-wasm | 2002 | 2907 |  |  |  |  |  |  | 3787 |  | 8696 | 667749 |
| js/crypto | ours | 5842 | 5914 | 1180 | 119 | 252 | 255 | 6625 | 13109 | 1209 | 737 | 35242 | 2224680 |
| js/crypto | ours-pgo | 6232 | 7218 | 1153 | 137 | 307 | 310 | 7196 | 9859 | 1301 | 782 | 34495 | 2421408 |
| js/crypto | ours-wasm | 5842 | 5914 |  |  |  |  |  |  | 10433 |  | 22188 | 1891820 |
| js/crypto | ours-pgo-wasm | 6232 | 7218 |  |  |  |  |  |  | 13499 |  | 26949 | 2197060 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 984 |
| js/richards | ours-pgo-wasm | 0 | 647 |
| js/deltablue | ours-wasm | 72 | 2327 |
| js/deltablue | ours-pgo-wasm | 72 | 1621 |
| js/navier-stokes | ours-wasm | 1142 | 929 |
| js/navier-stokes | ours-pgo-wasm | 1 | 432 |
| js/splay | ours-wasm | 12 | 522 |
| js/splay | ours-pgo-wasm | 12 | 577 |
| js/crypto | ours-wasm | 0 | 1557 |
| js/crypto | ours-pgo-wasm | 0 | 1258 |
