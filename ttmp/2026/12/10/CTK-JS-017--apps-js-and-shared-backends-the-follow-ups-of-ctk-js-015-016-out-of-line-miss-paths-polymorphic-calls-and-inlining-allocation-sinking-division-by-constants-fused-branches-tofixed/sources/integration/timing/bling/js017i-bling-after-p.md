# Benchmarks: js017i-bling-after-p

- **Run:** 2026-12-11 20:44 UTC, commit d302197; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.17 1.48 1.28 → 11.4 5.52 2.83.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 17.0 | 2.29 | 1.55~ | 20.1 | 20.7 |
| js/richards | 95.9 | 740 | 523 | 991 | 679 |
| js/deltablue | 126 | 1629 | 1137 | 2297 | 1851 |
| js/navier-stokes | 130 | 631 | 190 | 933 | 434 |
| js/splay | 280 | 440 | 420 | 578 | 923 |
| js/crypto | 125 | 583 | 287 | 911 | 1066 |
| js/acorn-parse | 232 | 4453 | 2094 | 7190 | 5931 |
| js/react-ssr | 187 | 5084 | 1369 | 8214 | 2617 |
| js/semver-many | 291~ | 10194 | 7577 | 13768 | 10013 |
| js/picomatch-many | 239 | 15012 | 5281 | 21196 | 7456 |
| js/cookie-many | 157 | 1130~ | 1046~ | 1539~ | 1457~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 78.1 | 738 | 521 | 969 | 655 |
| js/deltablue | 106 | 1627 | 1135 | 2274 | 1820 |
| js/navier-stokes | 112 | 629 | 188 | 910 | 406 |
| js/splay | 236 | 437 | 418 | 518 | 853 |
| js/crypto | 105 | 581 | 285 | 888 | 1032 |
| js/acorn-parse | 206 | 4451 | 2092 | 7157 | 5888 |
| js/react-ssr | 164 | 5081 | 1367 | 8179 | 2584 |
| js/semver-many | 271 | 10192 | 7575 | 13742 | 9984 |
| js/picomatch-many | 217 | 15010 | 5279 | 21165 | 7420 |
| js/cookie-many | 138 | 1128 | 1045 | 1514 | 1433 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 9.45 | 6.68 | 12.41 | 8.39 |
| js/deltablue | 15.38 | 10.73 | 21.50 | 17.20 |
| js/navier-stokes | 5.63 | 1.68 | 8.15 | 3.63 |
| js/splay | 1.85 | 1.77 | 2.19 | 3.61 |
| js/crypto | 5.55 | 2.73 | 8.48 | 9.86 |
| js/acorn-parse | 21.56 | 10.14 | 34.67 | 28.53 |
| js/react-ssr | 31.05 | 8.35 | 49.97 | 15.79 |
| js/semver-many | 37.55 | 27.91 | 50.63 | 36.79 |
| js/picomatch-many | 69.25 | 24.36 | 97.66 | 34.24 |
| js/cookie-many | 8.17 | 7.57 | 10.97 | 10.38 |
| **geometric mean (programs)** | **12.816** | **6.925** | **18.111** | **12.708** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1613 | 1069 | 68 | 29 | 88 | 75 | 722 | 563 | 193 | 135 | 4583 | 551864 |
| js/startup | ours-pgo | 1292 | 1179 | 54 | 36 | 92 | 79 | 703 | 503 | 179 | 138 | 4283 | 551864 |
| js/startup | ours-wasm | 1613 | 1069 |  |  |  |  |  |  | 1066 |  | 3749 | 405553 |
| js/startup | ours-pgo-wasm | 1158 | 1021 |  |  |  |  |  |  | 1009 |  | 3188 | 405553 |
| js/richards | ours | 1814 | 2192 | 137 | 66 | 185 | 165 | 1578 | 1191 | 433 | 287 | 8108 | 1041336 |
| js/richards | ours-pgo | 2393 | 2788 | 176 | 83 | 204 | 207 | 2072 | 1852 | 608 | 382 | 10838 | 1303776 |
| js/richards | ours-wasm | 1814 | 2192 |  |  |  |  |  |  | 2305 |  | 6312 | 747760 |
| js/richards | ours-pgo-wasm | 2054 | 2545 |  |  |  |  |  |  | 3245 |  | 7844 | 911629 |
| js/deltablue | ours | 2115 | 2276 | 170 | 75 | 206 | 183 | 1776 | 1384 | 490 | 323 | 9068 | 1176624 |
| js/deltablue | ours-pgo | 4154 | 4840 | 419 | 146 | 351 | 362 | 4682 | 5024 | 1125 | 669 | 22373 | 2159856 |
| js/deltablue | ours-wasm | 2115 | 2276 |  |  |  |  |  |  | 2671 |  | 7061 | 857323 |
| js/deltablue | ours-pgo-wasm | 4189 | 4627 |  |  |  |  |  |  | 6614 |  | 15431 | 1669910 |
| js/navier-stokes | ours | 2009 | 2116 | 148 | 77 | 188 | 168 | 1917 | 1279 | 436 | 289 | 8687 | 1040536 |
| js/navier-stokes | ours-pgo | 2077 | 2496 | 174 | 77 | 183 | 185 | 1835 | 1612 | 472 | 328 | 9506 | 1106264 |
| js/navier-stokes | ours-wasm | 2009 | 2116 |  |  |  |  |  |  | 2362 |  | 6488 | 730369 |
| js/navier-stokes | ours-pgo-wasm | 1903 | 2361 |  |  |  |  |  |  | 4245 |  | 8508 | 941647 |
| js/splay | ours | 1723 | 1332 | 105 | 86 | 190 | 98 | 951 | 782 | 265 | 176 | 5742 | 688136 |
| js/splay | ours-pgo | 3849 | 3435 | 314 | 111 | 269 | 270 | 3393 | 6026 | 893 | 538 | 19220 | 1671392 |
| js/splay | ours-wasm | 1723 | 1332 |  |  |  |  |  |  | 1446 |  | 4500 | 516403 |
| js/splay | ours-pgo-wasm | 3382 | 3131 |  |  |  |  |  |  | 4176 |  | 10689 | 1129727 |
| js/crypto | ours | 5039 | 3242 | 425 | 105 | 270 | 249 | 3343 | 8098 | 804 | 573 | 22236 | 1765928 |
| js/crypto | ours-pgo | 6338 | 5875 | 526 | 153 | 397 | 405 | 4347 | 8579 | 1225 | 742 | 28748 | 2224896 |
| js/crypto | ours-wasm | 5039 | 3242 |  |  |  |  |  |  | 5374 |  | 13654 | 1423137 |
| js/crypto | ours-pgo-wasm | 5420 | 5284 |  |  |  |  |  |  | 10084 |  | 20788 | 1927178 |
| js/acorn-parse | ours | 5889 | 5629 | 587 | 200 | 495 | 476 | 5024 | 5758 | 1499 | 951 | 26698 | 3815368 |
| js/acorn-parse | ours-pgo | 17885 | 17749 | 1827 | 466 | 1185 | 1211 | 19046 | 37120 | 4877 | 2333 | 104193 | 7354528 |
| js/acorn-parse | ours-wasm | 5889 | 5629 |  |  |  |  |  |  | 8851 |  | 20368 | 3209338 |
| js/acorn-parse | ours-pgo-wasm | 19385 | 17036 |  |  |  |  |  |  | 29078 |  | 65499 | 6684527 |
| js/react-ssr | ours | 5292 | 4178 | 500 | 140 | 360 | 342 | 3953 | 7682 | 1176 | 728 | 24479 | 2487768 |
| js/react-ssr | ours-pgo | 5202 | 4488 | 515 | 141 | 342 | 350 | 4765 | 5236 | 1019 | 698 | 22891 | 2225840 |
| js/react-ssr | ours-wasm | 5292 | 4178 |  |  |  |  |  |  | 6520 |  | 15989 | 2042217 |
| js/react-ssr | ours-pgo-wasm | 5270 | 4346 |  |  |  |  |  |  | 6792 |  | 16407 | 1861165 |
| js/semver-many | ours | 3641 | 2787 | 315 | 88 | 235 | 212 | 2836 | 5611 | 696 | 465 | 16967 | 1502480 |
| js/semver-many | ours-pgo | 6776 | 6230 | 796 | 149 | 387 | 395 | 6363 | 19530 | 1912 | 1110 | 43866 | 3337800 |
| js/semver-many | ours-wasm | 3641 | 2787 |  |  |  |  |  |  | 4037 |  | 10465 | 1153632 |
| js/semver-many | ours-pgo-wasm | 6609 | 6389 |  |  |  |  |  |  | 9377 |  | 22375 | 2253352 |
| js/picomatch-many | ours | 3533 | 3239 | 315 | 115 | 281 | 262 | 2745 | 3589 | 774 | 488 | 15433 | 1698760 |
| js/picomatch-many | ours-pgo | 4261 | 3618 | 345 | 106 | 259 | 267 | 2961 | 5457 | 895 | 559 | 18834 | 1764336 |
| js/picomatch-many | ours-wasm | 3533 | 3239 |  |  |  |  |  |  | 4298 |  | 11070 | 1314959 |
| js/picomatch-many | ours-pgo-wasm | 3940 | 3706 |  |  |  |  |  |  | 5048 |  | 12694 | 1410136 |
| js/cookie-many | ours | 1738 | 2024 | 136 | 65 | 170 | 152 | 1440 | 1095 | 396 | 261 | 7532 | 973704 |
| js/cookie-many | ours-pgo | 1627 | 2334 | 132 | 64 | 154 | 154 | 1495 | 1155 | 406 | 281 | 7857 | 1039336 |
| js/cookie-many | ours-wasm | 1738 | 2024 |  |  |  |  |  |  | 2093 |  | 5855 | 672756 |
| js/cookie-many | ours-pgo-wasm | 1453 | 1963 |  |  |  |  |  |  | 2249 |  | 5664 | 719577 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 969 |
| js/richards | ours-pgo-wasm | 0 | 655 |
| js/deltablue | ours-wasm | 72 | 2274 |
| js/deltablue | ours-pgo-wasm | 72 | 1820 |
| js/navier-stokes | ours-wasm | 1142 | 910 |
| js/navier-stokes | ours-pgo-wasm | 1 | 406 |
| js/splay | ours-wasm | 12 | 518 |
| js/splay | ours-pgo-wasm | 12 | 853 |
| js/crypto | ours-wasm | 0 | 888 |
| js/crypto | ours-pgo-wasm | 0 | 1032 |
| js/acorn-parse | ours-wasm | 68 | 7157 |
| js/acorn-parse | ours-pgo-wasm | 68 | 5888 |
| js/react-ssr | ours-wasm | 482 | 8179 |
| js/react-ssr | ours-pgo-wasm | 482 | 2584 |
| js/semver-many | ours-wasm | 6068 | 13742 |
| js/semver-many | ours-pgo-wasm | 6068 | 9984 |
| js/picomatch-many | ours-wasm | 3574 | 21165 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 7420 |
| js/cookie-many | ours-wasm | 989 | 1514 |
| js/cookie-many | ours-pgo-wasm | 989 | 1433 |
