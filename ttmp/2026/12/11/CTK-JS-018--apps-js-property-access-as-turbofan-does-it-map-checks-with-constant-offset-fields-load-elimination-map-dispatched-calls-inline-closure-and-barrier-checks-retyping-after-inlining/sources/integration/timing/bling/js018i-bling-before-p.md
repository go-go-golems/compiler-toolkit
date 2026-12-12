# Benchmarks: js018i-bling-before-p

- **Run:** 2026-12-12 01:32 UTC, commit c028429; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.49 1.63 3.5 → 1.09 1.27 2.59.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 16.7 | 2.12~ | 1.48~ | 20.0 | 19.9 |
| js/richards | 94.8 | 740 | 525 | 990 | 679 |
| js/deltablue | 124 | 1629 | 1133 | 2297 | 1854 |
| js/navier-stokes | 133 | 632 | 190 | 932 | 434 |
| js/splay | 285 | 450 | 424 | 582 | 925 |
| js/crypto | 127 | 583 | 287 | 913 | 1068 |
| js/acorn-parse | 229 | 4449 | 2091 | 7184 | 5915 |
| js/react-ssr | 184 | 5082 | 1368 | 8204 | 2610 |
| js/semver-many | 282 | 10185 | 7606 | 13701 | 9980 |
| js/picomatch-many | 237 | 14767 | 5276 | 22079 | 7199 |
| js/cookie-many | 157 | 1130 | 1050 | 1541 | 1450 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 75.1 | 738 | 523 | 968 | 654 |
| js/deltablue | 105 | 1627 | 1131 | 2273 | 1823 |
| js/navier-stokes | 113 | 630 | 188 | 909 | 407 |
| js/splay | 241 | 448 | 422 | 519 | 858 |
| js/crypto | 106 | 581 | 286 | 888 | 1035 |
| js/acorn-parse | 204 | 4447 | 2090 | 7152 | 5870 |
| js/react-ssr | 160 | 5080 | 1367 | 8168 | 2577 |
| js/semver-many | 262 | 10183 | 7604 | 13675 | 9950 |
| js/picomatch-many | 216 | 14765 | 5275 | 22040 | 7165 |
| js/cookie-many | 139 | 1128 | 1049 | 1517 | 1425 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 9.83 | 6.97 | 12.89 | 8.71 |
| js/deltablue | 15.54 | 10.81 | 21.72 | 17.42 |
| js/navier-stokes | 5.58 | 1.67 | 8.04 | 3.60 |
| js/splay | 1.86 | 1.75 | 2.15 | 3.56 |
| js/crypto | 5.47 | 2.69 | 8.35 | 9.74 |
| js/acorn-parse | 21.77 | 10.23 | 35.01 | 28.74 |
| js/react-ssr | 31.71 | 8.53 | 50.99 | 16.09 |
| js/semver-many | 38.79 | 28.97 | 52.10 | 37.91 |
| js/picomatch-many | 68.33 | 24.41 | 102.00 | 33.16 |
| js/cookie-many | 8.14 | 7.57 | 10.95 | 10.28 |
| **geometric mean (programs)** | **12.914** | **6.984** | **18.299** | **12.746** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1579 | 1086 | 72 | 32 | 93 | 77 | 715 | 567 | 194 | 137 | 4582 | 551864 |
| js/startup | ours-pgo | 1276 | 1026 | 65 | 27 | 75 | 74 | 690 | 491 | 183 | 137 | 4070 | 551864 |
| js/startup | ours-wasm | 1579 | 1086 |  |  |  |  |  |  | 1026 |  | 3690 | 405553 |
| js/startup | ours-pgo-wasm | 1281 | 1069 |  |  |  |  |  |  | 1005 |  | 3354 | 405553 |
| js/richards | ours | 1894 | 2079 | 137 | 63 | 172 | 159 | 1908 | 1194 | 434 | 286 | 8387 | 1041336 |
| js/richards | ours-pgo | 2291 | 2916 | 191 | 89 | 214 | 215 | 2168 | 1867 | 588 | 382 | 11006 | 1303776 |
| js/richards | ours-wasm | 1894 | 2079 |  |  |  |  |  |  | 2318 |  | 6290 | 747760 |
| js/richards | ours-pgo-wasm | 2027 | 2648 |  |  |  |  |  |  | 3114 |  | 7789 | 911629 |
| js/deltablue | ours | 2167 | 2310 | 156 | 71 | 199 | 180 | 1757 | 1372 | 487 | 323 | 9088 | 1176624 |
| js/deltablue | ours-pgo | 4129 | 5106 | 422 | 141 | 345 | 359 | 4652 | 5041 | 1134 | 664 | 22138 | 2159856 |
| js/deltablue | ours-wasm | 2167 | 2310 |  |  |  |  |  |  | 2827 |  | 7303 | 857323 |
| js/deltablue | ours-pgo-wasm | 4193 | 4815 |  |  |  |  |  |  | 6589 |  | 15597 | 1669910 |
| js/navier-stokes | ours | 1969 | 2127 | 145 | 69 | 180 | 161 | 1776 | 1278 | 433 | 287 | 8484 | 1040536 |
| js/navier-stokes | ours-pgo | 2089 | 2541 | 161 | 82 | 198 | 191 | 1838 | 1604 | 492 | 326 | 9595 | 1106264 |
| js/navier-stokes | ours-wasm | 1969 | 2127 |  |  |  |  |  |  | 2399 |  | 6495 | 730369 |
| js/navier-stokes | ours-pgo-wasm | 1931 | 2392 |  |  |  |  |  |  | 4291 |  | 8614 | 941647 |
| js/splay | ours | 1773 | 1314 | 89 | 38 | 114 | 96 | 952 | 779 | 260 | 181 | 5630 | 688136 |
| js/splay | ours-pgo | 3873 | 3650 | 316 | 95 | 260 | 257 | 3113 | 6690 | 940 | 538 | 19850 | 1671392 |
| js/splay | ours-wasm | 1773 | 1314 |  |  |  |  |  |  | 1450 |  | 4536 | 516403 |
| js/splay | ours-pgo-wasm | 3227 | 3065 |  |  |  |  |  |  | 4122 |  | 10414 | 1129727 |
| js/crypto | ours | 5001 | 3500 | 400 | 103 | 267 | 250 | 2917 | 8633 | 812 | 574 | 22550 | 1765928 |
| js/crypto | ours-pgo | 6158 | 6157 | 520 | 157 | 400 | 409 | 4148 | 8812 | 1185 | 745 | 28851 | 2224896 |
| js/crypto | ours-wasm | 5001 | 3500 |  |  |  |  |  |  | 5398 |  | 13899 | 1423137 |
| js/crypto | ours-pgo-wasm | 5719 | 5029 |  |  |  |  |  |  | 9615 |  | 20363 | 1927178 |
| js/acorn-parse | ours | 5946 | 5330 | 587 | 203 | 508 | 488 | 5071 | 5767 | 1479 | 953 | 26528 | 3815368 |
| js/acorn-parse | ours-pgo | 19210 | 17196 | 1804 | 448 | 1156 | 1198 | 18798 | 38285 | 4419 | 2325 | 105336 | 7354528 |
| js/acorn-parse | ours-wasm | 5946 | 5330 |  |  |  |  |  |  | 8283 |  | 19560 | 3209338 |
| js/acorn-parse | ours-pgo-wasm | 18854 | 17818 |  |  |  |  |  |  | 29708 |  | 66380 | 6684527 |
| js/react-ssr | ours | 5256 | 4196 | 961 | 145 | 366 | 346 | 4022 | 7040 | 1138 | 734 | 24336 | 2487768 |
| js/react-ssr | ours-pgo | 5594 | 4237 | 471 | 127 | 321 | 387 | 3935 | 6213 | 1058 | 715 | 23202 | 2225840 |
| js/react-ssr | ours-wasm | 5256 | 4196 |  |  |  |  |  |  | 6730 |  | 16182 | 2042217 |
| js/react-ssr | ours-pgo-wasm | 5045 | 4342 |  |  |  |  |  |  | 6686 |  | 16074 | 1861165 |
| js/semver-many | ours | 3666 | 2761 | 311 | 84 | 227 | 212 | 2454 | 6095 | 703 | 469 | 17064 | 1502480 |
| js/semver-many | ours-pgo | 6912 | 5985 | 792 | 153 | 401 | 413 | 6293 | 19662 | 1897 | 1096 | 43821 | 3337800 |
| js/semver-many | ours-wasm | 3666 | 2761 |  |  |  |  |  |  | 3996 |  | 10423 | 1153632 |
| js/semver-many | ours-pgo-wasm | 7031 | 5644 |  |  |  |  |  |  | 9454 |  | 22129 | 2253352 |
| js/picomatch-many | ours | 3515 | 3240 | 316 | 104 | 258 | 245 | 2726 | 3657 | 764 | 491 | 15413 | 1698760 |
| js/picomatch-many | ours-pgo | 4073 | 3651 | 342 | 102 | 267 | 267 | 3517 | 4944 | 875 | 557 | 18696 | 1764336 |
| js/picomatch-many | ours-wasm | 3515 | 3240 |  |  |  |  |  |  | 4300 |  | 11055 | 1314959 |
| js/picomatch-many | ours-pgo-wasm | 3910 | 3717 |  |  |  |  |  |  | 5030 |  | 12656 | 1410136 |
| js/cookie-many | ours | 1726 | 2027 | 124 | 63 | 157 | 139 | 1437 | 1093 | 385 | 264 | 7469 | 973704 |
| js/cookie-many | ours-pgo | 1653 | 2330 | 133 | 66 | 163 | 157 | 1498 | 1175 | 417 | 284 | 7933 | 1039336 |
| js/cookie-many | ours-wasm | 1726 | 2027 |  |  |  |  |  |  | 2115 |  | 5868 | 672756 |
| js/cookie-many | ours-pgo-wasm | 1486 | 1968 |  |  |  |  |  |  | 2288 |  | 5742 | 719577 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 968 |
| js/richards | ours-pgo-wasm | 0 | 654 |
| js/deltablue | ours-wasm | 72 | 2273 |
| js/deltablue | ours-pgo-wasm | 72 | 1823 |
| js/navier-stokes | ours-wasm | 1142 | 909 |
| js/navier-stokes | ours-pgo-wasm | 1 | 407 |
| js/splay | ours-wasm | 12 | 519 |
| js/splay | ours-pgo-wasm | 12 | 858 |
| js/crypto | ours-wasm | 0 | 888 |
| js/crypto | ours-pgo-wasm | 0 | 1035 |
| js/acorn-parse | ours-wasm | 68 | 7152 |
| js/acorn-parse | ours-pgo-wasm | 68 | 5870 |
| js/react-ssr | ours-wasm | 482 | 8168 |
| js/react-ssr | ours-pgo-wasm | 482 | 2577 |
| js/semver-many | ours-wasm | 6068 | 13675 |
| js/semver-many | ours-pgo-wasm | 6068 | 9950 |
| js/picomatch-many | ours-wasm | 3574 | 22040 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 7165 |
| js/cookie-many | ours-wasm | 989 | 1517 |
| js/cookie-many | ours-pgo-wasm | 989 | 1425 |
