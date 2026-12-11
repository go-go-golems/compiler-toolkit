# Benchmarks: js017i-bling-before-p1

- **Run:** 2026-12-11 20:21 UTC, commit 80a7cd2; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.21 1.05 0.86 → 1.21 1.08 0.89.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 16.5~ | 2.03~ | 1.41~ | 20.7 | 20.6~ |
| js/richards | 96.8 | 801 | 591 | 1008 | 671 |
| js/deltablue | 126~ | 1723 | 1252 | 2352 | 1646 |
| js/navier-stokes | 130 | 648 | 191 | 952 | 462 |
| js/splay | 276 | 448 | 421 | 581 | 637 |
| js/crypto | 125 | 662 | 313 | 1599 | 1299 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 77.5 | 799 | 590 | 985 | 648 |
| js/deltablue | 107 | 1721 | 1251 | 2329 | 1621 |
| js/navier-stokes | 111 | 646 | 189 | 928 | 434 |
| js/splay | 232 | 446 | 420 | 520 | 572 |
| js/crypto | 106 | 660 | 311 | 1556 | 1256 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 10.31 | 7.61 | 12.71 | 8.36 |
| js/deltablue | 16.02 | 11.64 | 21.68 | 15.09 |
| js/navier-stokes | 5.81 | 1.70 | 8.35 | 3.90 |
| js/splay | 1.93 | 1.81 | 2.25 | 2.47 |
| js/crypto | 6.22 | 2.94 | 14.68 | 11.85 |
| **geometric mean (programs)** | **6.489** | **3.811** | **9.462** | **6.787** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1568 | 1320 | 78 | 31 | 86 | 72 | 754 | 592 | 205 | 145 | 4852 | 617400 |
| js/startup | ours-pgo | 1440 | 1261 | 75 | 29 | 80 | 75 | 752 | 544 | 190 | 144 | 4589 | 617400 |
| js/startup | ours-wasm | 1568 | 1320 |  |  |  |  |  |  | 1120 |  | 4008 | 428270 |
| js/startup | ours-pgo-wasm | 1440 | 1261 |  |  |  |  |  |  | 1065 |  | 3765 | 428270 |
| js/richards | ours | 1485 | 2488 | 152 | 66 | 161 | 153 | 1901 | 1123 | 431 | 310 | 8271 | 1106848 |
| js/richards | ours-pgo | 1548 | 2624 | 155 | 72 | 162 | 164 | 1708 | 1180 | 432 | 326 | 8371 | 1172624 |
| js/richards | ours-wasm | 1485 | 2488 |  |  |  |  |  |  | 2471 |  | 6445 | 814477 |
| js/richards | ours-pgo-wasm | 1548 | 2624 |  |  |  |  |  |  | 2638 |  | 6809 | 834022 |
| js/deltablue | ours | 1729 | 2982 | 177 | 71 | 174 | 167 | 1710 | 1302 | 441 | 357 | 9110 | 1242232 |
| js/deltablue | ours-pgo | 2243 | 3024 | 209 | 80 | 199 | 202 | 2180 | 1572 | 550 | 401 | 10659 | 1373424 |
| js/deltablue | ours-wasm | 1729 | 2982 |  |  |  |  |  |  | 2680 |  | 7391 | 944917 |
| js/deltablue | ours-pgo-wasm | 2243 | 3024 |  |  |  |  |  |  | 3588 |  | 8855 | 1070960 |
| js/navier-stokes | ours | 2087 | 2535 | 149 | 68 | 160 | 161 | 1585 | 1221 | 415 | 316 | 8695 | 1106048 |
| js/navier-stokes | ours-pgo | 1766 | 2919 | 183 | 80 | 178 | 184 | 1813 | 1601 | 466 | 349 | 9540 | 1171800 |
| js/navier-stokes | ours-wasm | 2087 | 2535 |  |  |  |  |  |  | 2417 |  | 7038 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 1766 | 2919 |  |  |  |  |  |  | 4529 |  | 9214 | 1026192 |
| js/splay | ours | 1394 | 1466 | 85 | 37 | 94 | 95 | 966 | 742 | 239 | 193 | 5311 | 753696 |
| js/splay | ours-pgo | 1647 | 1936 | 116 | 53 | 123 | 124 | 1307 | 1230 | 297 | 245 | 7078 | 884960 |
| js/splay | ours-wasm | 1394 | 1466 |  |  |  |  |  |  | 1495 |  | 4355 | 552638 |
| js/splay | ours-pgo-wasm | 1647 | 1936 |  |  |  |  |  |  | 2395 |  | 5977 | 667749 |
| js/crypto | ours | 4621 | 4461 | 1029 | 97 | 239 | 242 | 4676 | 8884 | 891 | 716 | 25857 | 2224680 |
| js/crypto | ours-pgo | 4055 | 5818 | 1030 | 112 | 282 | 288 | 4086 | 6114 | 952 | 772 | 23507 | 2421504 |
| js/crypto | ours-wasm | 4621 | 4461 |  |  |  |  |  |  | 7413 |  | 16495 | 1891820 |
| js/crypto | ours-pgo-wasm | 4055 | 5818 |  |  |  |  |  |  | 8919 |  | 18791 | 2197060 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 985 |
| js/richards | ours-pgo-wasm | 0 | 648 |
| js/deltablue | ours-wasm | 72 | 2329 |
| js/deltablue | ours-pgo-wasm | 72 | 1621 |
| js/navier-stokes | ours-wasm | 1142 | 928 |
| js/navier-stokes | ours-pgo-wasm | 1 | 434 |
| js/splay | ours-wasm | 12 | 520 |
| js/splay | ours-pgo-wasm | 12 | 572 |
| js/crypto | ours-wasm | 0 | 1556 |
| js/crypto | ours-pgo-wasm | 0 | 1256 |
