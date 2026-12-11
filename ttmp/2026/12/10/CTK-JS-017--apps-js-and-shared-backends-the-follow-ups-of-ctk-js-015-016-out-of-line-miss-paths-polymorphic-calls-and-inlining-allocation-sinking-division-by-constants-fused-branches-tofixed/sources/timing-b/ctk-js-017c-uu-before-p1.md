# Benchmarks: ctk-js-017c-uu-before-p1

- **Run:** 2026-12-11 01:07 UTC, commit 3b0b671; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 3.15 5.08 7.31 → 3.19 4.03 6.37.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3794–3795 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 26.6 | 32.9 | 2.92 | 2.48~ | 34.5 | 33.9 |
| js/richards | 178 | 2269 | 1768 | 1403 | 1761 | 1219 |
| js/deltablue | 209 | 3928 | 3730 | 2998 | 4173~ | 2947 |
| js/navier-stokes | 198 | 2214 | 1475 | 381 | 1768 | 710 |
| js/splay | 467 | 607 | 862 | 805 | 1046 | 1061 |
| js/crypto | 217 | 3457 | 1564 | 603 | 1869 | 1284 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/richards | 149 | 2234 | 1765 | 1401 | 1726 | 1180 |
| js/deltablue | 180 | 3892 | 3727 | 2995 | 4135 | 2904 |
| js/navier-stokes | 169 | 2174 | 1472 | 378 | 1730 | 668 |
| js/splay | 397 | 550 | 859 | 803 | 948 | 960 |
| js/crypto | 185 | 3420 | 1561 | 600 | 1830 | 1240 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 0.07 | 0.79 | 0.63 | 0.77 | 0.53 |
| js/deltablue | 0.05 | 0.96 | 0.77 | 1.06 | 0.75 |
| js/navier-stokes | 0.08 | 0.68 | 0.17 | 0.80 | 0.31 |
| js/splay | 0.72 | 1.56 | 1.46 | 1.72 | 1.75 |
| js/crypto | 0.05 | 0.46 | 0.18 | 0.53 | 0.36 |
| **geometric mean (programs)** | **0.099** | **0.818** | **0.464** | **0.904** | **0.598** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 14.95 | 11.81 | 9.37 | 11.55 | 7.90 |
| js/deltablue | 21.67 | 20.76 | 16.68 | 23.03 | 16.17 |
| js/navier-stokes | 12.87 | 8.71 | 2.24 | 10.24 | 3.95 |
| js/splay | 1.39 | 2.17 | 2.02 | 2.39 | 2.42 |
| js/crypto | 18.47 | 8.43 | 3.24 | 9.88 | 6.70 |
| **geometric mean (programs)** | **10.130** | **8.283** | **4.700** | **9.153** | **6.061** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1904 | 1438 | 83 | 31 | 104 | 85 | 13 | 795 | 771 | 196 | 175 | 5594 | 542592 |
| js/startup | ours-pgo | 1400 | 1663 | 93 | 45 | 82 | 71 | 12 | 767 | 682 | 170 | 179 | 5163 | 542592 |
| js/startup | ours-wasm | 1904 | 1438 |  |  |  |  |  |  |  | 1375 |  | 4717 | 428270 |
| js/startup | ours-pgo-wasm | 1400 | 1663 |  |  |  |  |  |  |  | 1200 |  | 4263 | 428270 |
| js/richards | ours | 1647 | 2783 | 184 | 113 | 218 | 213 | 24 | 2062 | 1737 | 452 | 371 | 9804 | 1073000 |
| js/richards | ours-pgo | 1712 | 3191 | 243 | 109 | 243 | 215 | 28 | 1935 | 1641 | 411 | 398 | 10127 | 1110080 |
| js/richards | ours-wasm | 1647 | 2783 |  |  |  |  |  |  |  | 2763 |  | 7192 | 814477 |
| js/richards | ours-pgo-wasm | 1712 | 3191 |  |  |  |  |  |  |  | 3820 |  | 8723 | 834022 |
| js/deltablue | ours | 1954 | 2706 | 203 | 74 | 177 | 166 | 19 | 1700 | 1759 | 386 | 443 | 9587 | 1245144 |
| js/deltablue | ours-pgo | 2344 | 3131 | 269 | 95 | 191 | 250 | 27 | 1957 | 2134 | 444 | 547 | 11390 | 1388720 |
| js/deltablue | ours-wasm | 1954 | 2706 |  |  |  |  |  |  |  | 2634 |  | 7294 | 944917 |
| js/deltablue | ours-pgo-wasm | 2344 | 3131 |  |  |  |  |  |  |  | 3483 |  | 8957 | 1070960 |
| js/navier-stokes | ours | 1940 | 2404 | 178 | 73 | 150 | 152 | 17 | 1382 | 1487 | 340 | 398 | 8520 | 1051712 |
| js/navier-stokes | ours-pgo | 1703 | 2687 | 181 | 82 | 175 | 169 | 20 | 1540 | 2036 | 376 | 469 | 9439 | 1174808 |
| js/navier-stokes | ours-wasm | 1940 | 2404 |  |  |  |  |  |  |  | 2275 |  | 6619 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 1703 | 2687 |  |  |  |  |  |  |  | 4296 |  | 8685 | 1026192 |
| js/splay | ours | 1266 | 1685 | 102 | 32 | 92 | 85 | 13 | 837 | 872 | 208 | 228 | 5419 | 711632 |
| js/splay | ours-pgo | 1538 | 1747 | 126 | 62 | 114 | 112 | 11 | 1378 | 1359 | 280 | 294 | 7021 | 875680 |
| js/splay | ours-wasm | 1266 | 1685 |  |  |  |  |  |  |  | 1382 |  | 4332 | 552638 |
| js/splay | ours-pgo-wasm | 1538 | 1747 |  |  |  |  |  |  |  | 1995 |  | 5281 | 667749 |
| js/crypto | ours | 4327 | 4219 | 1151 | 105 | 224 | 253 | 20 | 2564 | 12806 | 798 | 1268 | 27733 | 3521928 |
| js/crypto | ours-pgo | 4720 | 4923 | 1132 | 120 | 260 | 264 | 18 | 3665 | 9392 | 1793 | 1311 | 27597 | 3399264 |
| js/crypto | ours-wasm | 4327 | 4219 |  |  |  |  |  |  |  | 8104 |  | 16650 | 1891820 |
| js/crypto | ours-pgo-wasm | 4720 | 4923 |  |  |  |  |  |  |  | 9911 |  | 19553 | 2197060 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1726 |
| js/richards | ours-pgo-wasm | 0 | 1180 |
| js/deltablue | ours-wasm | 72 | 4135 |
| js/deltablue | ours-pgo-wasm | 72 | 2904 |
| js/navier-stokes | ours-wasm | 1142 | 1730 |
| js/navier-stokes | ours-pgo-wasm | 1 | 668 |
| js/splay | ours-wasm | 12 | 948 |
| js/splay | ours-pgo-wasm | 12 | 960 |
| js/crypto | ours-wasm | 0 | 1830 |
| js/crypto | ours-pgo-wasm | 0 | 1240 |
