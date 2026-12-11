# Compile time: js017a-ct-after2

2026-12-11T17:08:03.332Z, uu (linux-x64), commit 4b15a13, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 184677 → 165943 | 152257 | 797 | 147 | 3402 | 3663 | 7687 | 325 | 250 | 95 | 316 | 185 | 116 | 2464 | 757 | 3494 | 5012386 | 991080 |
| js/richards | off | 155915 → 140846 | 130337 | 785 | 78 | 2337 | 2164 | 5448 | 277 | 152 | 91 | 163 | 155 | 80 | 2838 | 433 | 1528 | 4294669 | 855320 |
| js/deltablue | on | 207371 → 187743 | 174724 | 889 | 126 | 2380 | 2806 | 5742 | 370 | 239 | 98 | 205 | 213 | 35 | 2282 | 619 | 2036 | 5708202 | 1138648 |
| js/deltablue | off | 161018 → 147063 | 138460 | 891 | 107 | 2109 | 2075 | 4332 | 295 | 143 | 101 | 163 | 159 | 20 | 1930 | 366 | 1441 | 4506501 | 900496 |
| js/navier-stokes | on | 188548 → 169441 | 153458 | 833 | 58 | 2753 | 2653 | 5382 | 346 | 199 | 104 | 216 | 183 | 71 | 2153 | 492 | 1950 | 5049831 | 973888 |
| js/navier-stokes | off | 166679 → 150157 | 138167 | 831 | 73 | 1834 | 2290 | 4477 | 311 | 131 | 87 | 202 | 211 | 53 | 1908 | 432 | 1446 | 4544532 | 891384 |
| js/splay | on | 114564 → 100081 | 91505 | 1123 | 45 | 2003 | 1318 | 2712 | 206 | 73 | 56 | 114 | 97 | 14 | 1096 | 263 | 994 | 3222582 | 662480 |
| js/splay | off | 95393 → 84148 | 77497 | 1117 | 33 | 2066 | 1374 | 2456 | 178 | 66 | 35 | 106 | 91 | 15 | 1091 | 206 | 841 | 2756882 | 571544 |
| js/crypto | on | 330160 → 303287 | 282520 | 1033 | 151 | 6462 | 3486 | 17275 | 884 | 488 | 149 | 260 | 244 | 26 | 4777 | 882 | 10436 | 11963898 | 2428296 |
| js/crypto | off | 204453 → 188842 | 177602 | 1026 | 149 | 3149 | 2779 | 6228 | 436 | 189 | 138 | 209 | 194 | 60 | 2292 | 452 | 2680 | 6088485 | 1194728 |
| js/acorn-parse | on | 615392 → 565348 | 545085 | 1968 | 609 | 8778 | 5918 | 27565 | 1440 | 846 | 254 | 614 | 627 | 64 | 6983 | 1692 | 16452 | 19734940 | 3961736 |
| js/acorn-parse | off | 257638 → 252668 | 262995 | 1977 | 600 | 4997 | 3931 | 8419 | 621 | 381 | 160 | 320 | 324 | 34 | 3625 | 745 | 2808 | 9753220 | 2023536 |
| js/react-ssr | on | 473179 → 427840 | 410174 | 1724 | 497 | 7858 | 5036 | 27064 | 1225 | 830 | 226 | 443 | 431 | 38 | 5477 | 1152 | 18436 | 15759903 | 3084600 |
| js/react-ssr | off | 228143 → 226974 | 229231 | 1695 | 468 | 4354 | 3263 | 8109 | 518 | 296 | 161 | 239 | 232 | 25 | 3035 | 634 | 3476 | 7160168 | 1379984 |
| js/semver-many | on | 275505 → 250340 | 234558 | 1406 | 121 | 4677 | 3143 | 12427 | 749 | 381 | 120 | 213 | 228 | 43 | 2981 | 736 | 7714 | 9902389 | 1980624 |
| js/semver-many | off | 170232 → 155718 | 148204 | 1415 | 109 | 2525 | 2022 | 4622 | 347 | 119 | 102 | 169 | 174 | 27 | 1908 | 370 | 1744 | 4808329 | 956024 |
| js/picomatch-many | on | 307988 → 281883 | 266033 | 1193 | 143 | 5883 | 3790 | 16679 | 789 | 445 | 134 | 318 | 309 | 33 | 3511 | 1145 | 10769 | 10364792 | 2045656 |
| js/picomatch-many | off | 181956 → 179735 | 174549 | 1215 | 173 | 2841 | 2957 | 5651 | 397 | 220 | 140 | 216 | 218 | 51 | 2108 | 491 | 2194 | 5548033 | 1086520 |
| js/cookie-many | on | 168475 → 149741 | 137738 | 1052 | 26 | 1986 | 2302 | 4908 | 323 | 194 | 102 | 246 | 224 | 26 | 2039 | 378 | 1690 | 4551720 | 898888 |
| js/cookie-many | off | 154682 → 139616 | 129174 | 1037 | 36 | 2027 | 2269 | 4350 | 312 | 134 | 89 | 193 | 213 | 25 | 1941 | 332 | 1415 | 4256874 | 840872 |
| rung/react | on | 460001 → 415425 | 397876 | 1121 | 432 | 7397 | 5607 | 26672 | 1199 | 771 | 199 | 391 | 398 | 44 | 7907 | 1364 | 15574 | 15351364 | 3005528 |
| rung/react | off | 223578 → 220027 | 221543 | 1130 | 322 | 4281 | 3120 | 6944 | 512 | 255 | 143 | 219 | 236 | 22 | 2442 | 476 | 3139 | 6953905 | 1341872 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.06 | 3493 |
| opt:simplify | 75 | 1.17 | 1952 |
| opt:gvn | 39 | 0.98 | 735 |
| emit | 16 | 0.88 | 690 |
| vectorize-loops | 25 | 0.94 | 305 |
| legalize-mid | 25 | 1.37 | 241 |
| opt:licm | 26 | 0.87 | 229 |
| unroll-loops | 25 | 0.90 | 175 |
| fold-loads | 34 | 1.30 | 139 |
| dce | 33 | 1.00 | 117 |
| opt:unswitch | 25 | 0.91 | 100 |
| opt:sr | 25 | 1.84 | 87 |
| hoist-v128-constants | 25 | 0.92 | 86 |
| opt:tre | 31 | 0.90 | 25 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.09 | 1526 |
| opt:simplify | 56 | 1.01 | 1105 |
| opt:gvn | 32 | 1.16 | 390 |
| emit | 11 | 1.33 | 389 |
| vectorize-loops | 18 | 0.92 | 153 |
| unroll-loops | 18 | 0.91 | 145 |
| legalize-mid | 18 | 1.13 | 143 |
| opt:licm | 19 | 1.14 | 130 |
| dce | 24 | 1.34 | 96 |
| hoist-v128-constants | 18 | 0.96 | 80 |
| opt:sr | 18 | 2.26 | 61 |
| opt:unswitch | 18 | 1.17 | 53 |
| fold-loads | 25 | 0.99 | 45 |
| opt:tre | 24 | 0.84 | 22 |
| opt:idiom | 18 | -0.00 | 2 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.31 | 2035 |
| opt:simplify | 81 | 1.01 | 1558 |
| emit | 21 | 1.08 | 527 |
| opt:gvn | 45 | 1.01 | 476 |
| legalize-mid | 29 | 1.08 | 230 |
| vectorize-loops | 29 | 0.96 | 194 |
| unroll-loops | 29 | 0.81 | 190 |
| opt:licm | 30 | 0.81 | 131 |
| fold-loads | 38 | 0.91 | 91 |
| dce | 37 | 0.99 | 89 |
| hoist-v128-constants | 29 | 0.95 | 88 |
| opt:sr | 29 | 1.83 | 72 |
| opt:unswitch | 29 | 1.04 | 58 |
| opt:tre | 35 | 0.80 | 29 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.08 | 1440 |
| opt:simplify | 56 | 1.00 | 1083 |
| opt:gvn | 33 | 0.88 | 368 |
| emit | 12 | 0.88 | 311 |
| vectorize-loops | 18 | 1.08 | 154 |
| unroll-loops | 18 | 0.93 | 150 |
| opt:licm | 19 | 0.86 | 132 |
| legalize-mid | 18 | 0.97 | 125 |
| dce | 25 | 0.99 | 95 |
| hoist-v128-constants | 18 | 1.42 | 92 |
| fold-loads | 26 | 0.93 | 80 |
| opt:unswitch | 18 | 0.78 | 64 |
| opt:sr | 18 | 2.06 | 56 |
| opt:tre | 25 | 1.00 | 15 |
| opt:idiom | 18 | -0.00 | 2 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.36 | 1949 |
| opt:simplify | 73 | 0.78 | 1377 |
| opt:gvn | 41 | 0.95 | 480 |
| emit | 18 | 1.09 | 436 |
| opt:licm | 26 | 1.23 | 222 |
| vectorize-loops | 25 | 0.98 | 204 |
| legalize-mid | 25 | 1.48 | 185 |
| unroll-loops | 25 | 0.95 | 173 |
| dce | 32 | 1.09 | 145 |
| fold-loads | 33 | 1.06 | 106 |
| hoist-v128-constants | 25 | 1.04 | 93 |
| opt:unswitch | 25 | 0.90 | 72 |
| opt:sr | 25 | 1.46 | 64 |
| opt:tre | 31 | 0.98 | 28 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.13 | 1445 |
| opt:simplify | 67 | 1.13 | 1156 |
| opt:gvn | 40 | 1.07 | 416 |
| emit | 16 | 1.11 | 387 |
| unroll-loops | 24 | 0.90 | 198 |
| vectorize-loops | 24 | 1.06 | 190 |
| opt:licm | 25 | 1.04 | 168 |
| legalize-mid | 24 | 1.43 | 122 |
| hoist-v128-constants | 24 | 1.01 | 78 |
| opt:unswitch | 24 | 0.84 | 73 |
| opt:sr | 24 | 1.59 | 71 |
| dce | 30 | 0.97 | 70 |
| fold-loads | 31 | 1.03 | 45 |
| opt:tre | 30 | 0.99 | 12 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.18 | 993 |
| opt:simplify | 51 | 1.06 | 728 |
| opt:gvn | 27 | 1.02 | 238 |
| emit | 10 | 1.12 | 217 |
| vectorize-loops | 18 | 0.94 | 108 |
| unroll-loops | 18 | 1.00 | 92 |
| fold-loads | 24 | 0.83 | 71 |
| opt:licm | 19 | 0.90 | 68 |
| legalize-mid | 18 | 1.28 | 68 |
| dce | 23 | 0.95 | 55 |
| hoist-v128-constants | 18 | 0.99 | 51 |
| opt:sr | 18 | 1.95 | 45 |
| opt:unswitch | 18 | 1.20 | 33 |
| opt:tre | 23 | 0.95 | 7 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 7 | 1.21 | 840 |
| opt:simplify | 39 | 1.22 | 708 |
| opt:gvn | 22 | 0.86 | 241 |
| emit | 7 | 1.09 | 176 |
| vectorize-loops | 13 | 0.86 | 100 |
| unroll-loops | 13 | 1.16 | 86 |
| fold-loads | 20 | 1.88 | 67 |
| opt:licm | 14 | 1.00 | 65 |
| legalize-mid | 13 | 0.81 | 61 |
| opt:sr | 13 | 2.23 | 51 |
| dce | 19 | 0.78 | 49 |
| hoist-v128-constants | 13 | 1.10 | 31 |
| opt:unswitch | 13 | 1.03 | 28 |
| opt:tre | 18 | 0.93 | 6 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 36 | 1.54 | 10435 |
| opt:simplify | 121 | 1.00 | 2056 |
| emit | 36 | 1.16 | 780 |
| opt:gvn | 68 | 0.84 | 582 |
| legalize-mid | 47 | 1.37 | 476 |
| vectorize-loops | 47 | 0.89 | 246 |
| unroll-loops | 47 | 0.93 | 232 |
| opt:licm | 48 | 0.97 | 187 |
| dce | 58 | 1.03 | 168 |
| hoist-v128-constants | 47 | 0.80 | 137 |
| fold-loads | 59 | 1.03 | 124 |
| opt:sr | 47 | 1.03 | 80 |
| opt:unswitch | 47 | 0.83 | 77 |
| opt:tre | 54 | 0.93 | 20 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.64 | 2679 |
| opt:simplify | 83 | 0.91 | 1444 |
| opt:gvn | 52 | 0.66 | 477 |
| emit | 23 | 1.02 | 393 |
| vectorize-loops | 32 | 0.79 | 197 |
| unroll-loops | 32 | 0.77 | 183 |
| legalize-mid | 32 | 1.56 | 178 |
| opt:licm | 33 | 0.94 | 164 |
| hoist-v128-constants | 32 | 0.83 | 127 |
| dce | 38 | 1.02 | 102 |
| fold-loads | 39 | 0.98 | 93 |
| opt:unswitch | 32 | 0.80 | 69 |
| opt:sr | 32 | 1.19 | 63 |
| opt:tre | 38 | 0.89 | 38 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 109 | 1.54 | 16451 |
| opt:simplify | 277 | 1.06 | 3286 |
| emit | 109 | 1.05 | 1465 |
| opt:gvn | 140 | 0.93 | 1032 |
| legalize-mid | 123 | 1.21 | 782 |
| unroll-loops | 123 | 0.94 | 593 |
| vectorize-loops | 123 | 0.96 | 580 |
| dce | 134 | 0.99 | 471 |
| fold-loads | 135 | 1.05 | 353 |
| opt:sr | 123 | 0.86 | 319 |
| opt:licm | 124 | 0.93 | 290 |
| hoist-v128-constants | 123 | 0.95 | 229 |
| opt:unswitch | 123 | 0.93 | 153 |
| opt:tre | 129 | 0.96 | 36 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.33 | 2807 |
| opt:simplify | 120 | 1.01 | 2058 |
| opt:gvn | 60 | 0.95 | 673 |
| emit | 43 | 0.90 | 624 |
| legalize-mid | 44 | 0.98 | 361 |
| unroll-loops | 44 | 0.90 | 305 |
| vectorize-loops | 44 | 0.90 | 300 |
| opt:licm | 45 | 0.72 | 238 |
| dce | 60 | 0.95 | 183 |
| hoist-v128-constants | 44 | 0.92 | 143 |
| fold-loads | 61 | 1.18 | 134 |
| opt:unswitch | 45 | 1.02 | 105 |
| opt:sr | 45 | 0.57 | 73 |
| opt:tre | 52 | 0.97 | 19 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 42 | 1.56 | 18436 |
| opt:simplify | 128 | 0.96 | 2948 |
| emit | 42 | 1.16 | 1017 |
| opt:gvn | 64 | 0.96 | 817 |
| legalize-mid | 50 | 1.43 | 808 |
| vectorize-loops | 50 | 0.92 | 413 |
| unroll-loops | 50 | 0.91 | 408 |
| opt:licm | 51 | 0.94 | 277 |
| dce | 61 | 0.99 | 230 |
| hoist-v128-constants | 50 | 0.96 | 203 |
| fold-loads | 62 | 1.10 | 186 |
| opt:sr | 50 | 1.19 | 169 |
| opt:unswitch | 50 | 0.91 | 122 |
| opt:tre | 56 | 0.98 | 29 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.24 | 3475 |
| opt:simplify | 98 | 0.80 | 1578 |
| opt:gvn | 53 | 0.94 | 617 |
| emit | 33 | 0.94 | 573 |
| legalize-mid | 39 | 1.51 | 282 |
| vectorize-loops | 39 | 0.68 | 225 |
| unroll-loops | 39 | 0.93 | 219 |
| opt:licm | 40 | 0.87 | 178 |
| dce | 50 | 0.91 | 137 |
| hoist-v128-constants | 39 | 0.93 | 133 |
| fold-loads | 51 | 1.03 | 112 |
| opt:sr | 39 | 1.58 | 95 |
| opt:unswitch | 39 | 0.84 | 93 |
| opt:tre | 45 | 0.87 | 17 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.49 | 7713 |
| opt:simplify | 81 | 0.88 | 1844 |
| emit | 20 | 1.08 | 659 |
| opt:gvn | 42 | 0.90 | 501 |
| legalize-mid | 28 | 1.47 | 371 |
| unroll-loops | 28 | 0.92 | 217 |
| vectorize-loops | 28 | 0.94 | 202 |
| dce | 37 | 1.06 | 190 |
| opt:licm | 29 | 0.89 | 147 |
| hoist-v128-constants | 28 | 0.92 | 109 |
| fold-loads | 38 | 0.96 | 97 |
| opt:unswitch | 28 | 0.87 | 76 |
| opt:sr | 28 | 1.17 | 70 |
| opt:tre | 34 | 0.98 | 18 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.49 | 1743 |
| opt:simplify | 64 | 0.82 | 1073 |
| opt:gvn | 35 | 0.87 | 334 |
| emit | 16 | 1.25 | 316 |
| unroll-loops | 21 | 0.97 | 165 |
| vectorize-loops | 21 | 1.02 | 159 |
| opt:licm | 22 | 0.96 | 120 |
| legalize-mid | 21 | 1.21 | 110 |
| dce | 30 | 1.05 | 99 |
| hoist-v128-constants | 21 | 1.02 | 94 |
| opt:sr | 21 | 1.53 | 81 |
| opt:unswitch | 21 | 1.05 | 61 |
| fold-loads | 31 | 0.95 | 49 |
| opt:tre | 27 | 0.72 | 44 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.41 | 10768 |
| opt:simplify | 96 | 1.04 | 2160 |
| emit | 29 | 1.21 | 1044 |
| opt:gvn | 51 | 0.97 | 613 |
| legalize-mid | 37 | 1.22 | 429 |
| vectorize-loops | 37 | 0.93 | 300 |
| unroll-loops | 37 | 0.97 | 291 |
| opt:licm | 38 | 1.00 | 267 |
| dce | 44 | 0.98 | 152 |
| fold-loads | 45 | 1.08 | 151 |
| opt:sr | 37 | 0.75 | 148 |
| hoist-v128-constants | 37 | 0.99 | 118 |
| opt:unswitch | 37 | 1.04 | 103 |
| opt:tre | 43 | 1.01 | 21 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.36 | 2194 |
| opt:simplify | 80 | 0.86 | 1604 |
| opt:gvn | 44 | 1.04 | 481 |
| emit | 23 | 1.05 | 415 |
| unroll-loops | 30 | 0.90 | 205 |
| legalize-mid | 30 | 1.22 | 203 |
| vectorize-loops | 30 | 0.79 | 203 |
| opt:licm | 31 | 1.21 | 199 |
| dce | 37 | 0.86 | 154 |
| fold-loads | 38 | 1.08 | 138 |
| hoist-v128-constants | 30 | 1.08 | 127 |
| opt:unswitch | 30 | 0.99 | 81 |
| opt:sr | 30 | 1.48 | 71 |
| opt:tre | 36 | 0.93 | 15 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.18 | 1690 |
| opt:simplify | 64 | 1.01 | 1218 |
| opt:gvn | 35 | 1.04 | 397 |
| emit | 14 | 0.74 | 337 |
| vectorize-loops | 21 | 0.92 | 232 |
| unroll-loops | 21 | 0.95 | 211 |
| legalize-mid | 21 | 1.13 | 179 |
| opt:licm | 22 | 1.10 | 154 |
| dce | 28 | 0.99 | 142 |
| hoist-v128-constants | 21 | 0.96 | 91 |
| opt:sr | 21 | 1.65 | 83 |
| fold-loads | 29 | 0.92 | 73 |
| opt:unswitch | 21 | 0.93 | 62 |
| opt:tre | 27 | 1.07 | 35 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.12 | 1415 |
| opt:simplify | 58 | 0.93 | 1170 |
| opt:gvn | 33 | 1.01 | 418 |
| emit | 12 | 0.69 | 292 |
| unroll-loops | 19 | 1.07 | 200 |
| vectorize-loops | 19 | 0.92 | 178 |
| opt:licm | 20 | 0.97 | 128 |
| legalize-mid | 19 | 1.27 | 123 |
| opt:sr | 19 | 1.90 | 100 |
| dce | 26 | 1.01 | 88 |
| fold-loads | 27 | 1.03 | 76 |
| hoist-v128-constants | 19 | 0.85 | 60 |
| opt:unswitch | 19 | 1.15 | 54 |
| opt:tre | 25 | 1.02 | 11 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.55 | 15573 |
| opt:simplify | 123 | 0.91 | 3237 |
| emit | 39 | 1.20 | 1232 |
| opt:gvn | 62 | 0.83 | 1025 |
| legalize-mid | 48 | 1.42 | 750 |
| unroll-loops | 48 | 0.96 | 379 |
| vectorize-loops | 48 | 0.96 | 370 |
| opt:licm | 49 | 0.85 | 337 |
| dce | 58 | 1.03 | 316 |
| fold-loads | 59 | 0.98 | 193 |
| opt:sr | 48 | 1.15 | 192 |
| hoist-v128-constants | 48 | 0.93 | 178 |
| opt:unswitch | 48 | 0.84 | 150 |
| opt:tre | 54 | 0.97 | 51 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.35 | 3139 |
| opt:simplify | 95 | 0.63 | 1584 |
| opt:gvn | 52 | 0.83 | 556 |
| emit | 31 | 1.03 | 417 |
| legalize-mid | 38 | 1.53 | 244 |
| unroll-loops | 38 | 0.73 | 220 |
| vectorize-loops | 38 | 0.87 | 207 |
| opt:licm | 39 | 0.80 | 181 |
| dce | 47 | 0.93 | 140 |
| fold-loads | 48 | 0.95 | 135 |
| hoist-v128-constants | 38 | 0.94 | 116 |
| opt:sr | 38 | 1.55 | 115 |
| opt:unswitch | 38 | 0.83 | 90 |
| opt:tre | 44 | 0.81 | 44 |

