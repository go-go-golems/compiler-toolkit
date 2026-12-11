# Compile time: js017a-ct-a1

2026-12-11T00:48:41.076Z, uu (linux-x64), commit 9b1f79f, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 188219 → 171893 | 157189 | 785 | 123 | 3583 | 3933 | 8219 | 358 | 292 | 113 | 348 | 215 | 111 | 3824 | 660 | 2642 | 5217274 | 1023848 |
| js/richards | off | 160499 → 147297 | 135811 | 786 | 65 | 1951 | 2499 | 4876 | 309 | 200 | 87 | 193 | 196 | 82 | 2024 | 505 | 1579 | 4520931 | 883992 |
| js/deltablue | on | 211555 → 195147 | 180869 | 887 | 122 | 2460 | 3041 | 7575 | 412 | 199 | 132 | 243 | 251 | 39 | 3820 | 570 | 2311 | 5966885 | 1175512 |
| js/deltablue | off | 167314 → 155662 | 145832 | 889 | 69 | 2070 | 2132 | 4305 | 331 | 173 | 97 | 178 | 166 | 20 | 1680 | 475 | 1509 | 4808167 | 941456 |
| js/navier-stokes | on | 192570 → 175497 | 158614 | 836 | 56 | 2209 | 2431 | 7117 | 375 | 156 | 100 | 186 | 199 | 62 | 3793 | 524 | 2084 | 5261893 | 1002560 |
| js/navier-stokes | off | 171474 → 156275 | 143396 | 835 | 47 | 1978 | 2678 | 4831 | 339 | 149 | 115 | 186 | 230 | 35 | 2187 | 393 | 1526 | 4765035 | 920056 |
| js/splay | on | 117261 → 103223 | 94206 | 1175 | 41 | 2054 | 1417 | 2965 | 221 | 106 | 64 | 142 | 149 | 21 | 1257 | 243 | 975 | 3349835 | 682960 |
| js/splay | off | 99040 → 87191 | 80055 | 1131 | 49 | 2083 | 1537 | 2601 | 201 | 83 | 59 | 101 | 94 | 29 | 1031 | 251 | 946 | 2887571 | 587928 |
| js/crypto | on | 350367 → 326497 | 304563 | 1027 | 170 | 6659 | 4095 | 24845 | 1097 | 918 | 157 | 282 | 303 | 60 | 4166 | 1210 | 17724 | 13906817 | 2805128 |
| js/crypto | off | 251818 → 237323 | 224623 | 1026 | 189 | 2973 | 2815 | 13029 | 808 | 726 | 173 | 224 | 209 | 70 | 4365 | 863 | 6386 | 10560541 | 2104040 |
| js/acorn-parse | on | 632857 → 593822 | 570057 | 1976 | 625 | 9952 | 6846 | 37191 | 1835 | 1129 | 387 | 749 | 771 | 53 | 12128 | 2059 | 19889 | 21163607 | 4207496 |
| js/acorn-parse | off | 306706 → 312638 | 317519 | 1993 | 625 | 6023 | 4000 | 12071 | 826 | 814 | 207 | 403 | 390 | 39 | 4595 | 1016 | 4589 | 11914481 | 2322544 |
| js/react-ssr | on | 491864 → 450226 | 431377 | 1724 | 633 | 9694 | 5867 | 36955 | 1496 | 1049 | 219 | 495 | 489 | 36 | 6328 | 3493 | 24828 | 17309669 | 3354936 |
| js/react-ssr | off | 277726 → 264150 | 263274 | 1712 | 525 | 4725 | 4652 | 10762 | 732 | 663 | 156 | 264 | 238 | 32 | 3605 | 736 | 5046 | 9567907 | 1773200 |
| js/semver-many | on | 290932 → 269112 | 251940 | 1416 | 161 | 5046 | 3618 | 17326 | 848 | 590 | 155 | 327 | 339 | 58 | 5251 | 955 | 9633 | 11244612 | 2234576 |
| js/semver-many | off | 205860 → 193254 | 184259 | 1421 | 153 | 3363 | 2420 | 10322 | 587 | 395 | 129 | 203 | 212 | 49 | 4488 | 763 | 4064 | 7915268 | 1562232 |
| js/picomatch-many | on | 320726 → 297083 | 280249 | 1192 | 232 | 5178 | 4257 | 18715 | 861 | 530 | 210 | 375 | 425 | 48 | 6342 | 1172 | 9596 | 11296267 | 2205400 |
| js/picomatch-many | off | 214189 → 203971 | 196531 | 1190 | 188 | 3186 | 2986 | 8576 | 530 | 459 | 165 | 231 | 239 | 72 | 3142 | 636 | 3615 | 6869121 | 1283128 |
| js/cookie-many | on | 172442 → 155165 | 142373 | 1038 | 46 | 2254 | 2308 | 6524 | 339 | 177 | 1186 | 255 | 210 | 62 | 2330 | 502 | 1793 | 4755730 | 927560 |
| js/cookie-many | off | 159438 → 144211 | 132735 | 1057 | 47 | 2089 | 2281 | 4693 | 322 | 180 | 106 | 205 | 200 | 33 | 1990 | 407 | 1558 | 4435959 | 865448 |
| rung/react | on | 477732 → 436270 | 417658 | 1111 | 328 | 6819 | 5231 | 31736 | 1424 | 1095 | 248 | 422 | 491 | 42 | 5805 | 1793 | 21800 | 16838255 | 3263576 |
| rung/react | off | 271259 → 256480 | 255210 | 1121 | 372 | 4512 | 4840 | 11876 | 700 | 840 | 159 | 284 | 304 | 39 | 3861 | 756 | 5617 | 9321466 | 1726896 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.89 | 2641 |
| opt:simplify | 81 | 0.89 | 2144 |
| opt:gvn | 41 | 0.94 | 800 |
| emit | 19 | 0.97 | 584 |
| vectorize-loops | 27 | 0.87 | 336 |
| legalize-mid | 27 | 1.85 | 270 |
| opt:licm | 28 | 0.53 | 241 |
| unroll-loops | 27 | 0.85 | 203 |
| fold-loads | 37 | 1.20 | 191 |
| dce | 37 | 0.89 | 124 |
| opt:unswitch | 27 | 0.98 | 121 |
| hoist-v128-constants | 27 | 0.90 | 102 |
| opt:sr | 27 | 1.58 | 82 |
| opt:tre | 31 | 0.94 | 35 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 0.99 | 1577 |
| opt:simplify | 61 | 1.01 | 1251 |
| emit | 14 | 0.88 | 459 |
| opt:gvn | 34 | 0.92 | 422 |
| legalize-mid | 20 | 1.28 | 190 |
| unroll-loops | 20 | 1.01 | 184 |
| vectorize-loops | 20 | 0.58 | 182 |
| opt:licm | 21 | 0.69 | 163 |
| fold-loads | 28 | 1.08 | 90 |
| dce | 28 | 0.93 | 82 |
| hoist-v128-constants | 20 | 0.89 | 79 |
| opt:unswitch | 20 | 0.93 | 77 |
| opt:sr | 20 | 1.90 | 64 |
| opt:tre | 24 | 0.71 | 23 |
| opt:idiom | 20 | -0.00 | 1 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 24 | 1.20 | 2310 |
| opt:simplify | 87 | 0.89 | 1714 |
| opt:gvn | 47 | 0.86 | 513 |
| emit | 24 | 1.06 | 496 |
| vectorize-loops | 31 | 1.07 | 230 |
| unroll-loops | 31 | 0.96 | 224 |
| legalize-mid | 31 | 1.31 | 188 |
| opt:licm | 32 | 0.96 | 159 |
| dce | 41 | 1.02 | 136 |
| hoist-v128-constants | 31 | 0.83 | 120 |
| opt:unswitch | 31 | 0.73 | 82 |
| fold-loads | 41 | 1.07 | 74 |
| opt:sr | 31 | 1.59 | 73 |
| opt:tre | 35 | 0.95 | 27 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 0.75 | 1508 |
| opt:simplify | 64 | 0.98 | 1072 |
| opt:gvn | 37 | 1.08 | 415 |
| emit | 16 | 0.89 | 412 |
| vectorize-loops | 21 | 0.99 | 168 |
| legalize-mid | 21 | 1.20 | 163 |
| unroll-loops | 21 | 0.81 | 156 |
| opt:licm | 22 | 0.86 | 117 |
| hoist-v128-constants | 21 | 0.85 | 87 |
| fold-loads | 30 | 1.07 | 85 |
| dce | 30 | 0.98 | 71 |
| opt:unswitch | 21 | 0.91 | 69 |
| opt:sr | 21 | 1.84 | 47 |
| opt:tre | 26 | 0.89 | 34 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.09 | 2084 |
| opt:simplify | 79 | 0.76 | 1277 |
| emit | 21 | 1.27 | 473 |
| opt:gvn | 43 | 0.93 | 451 |
| unroll-loops | 27 | 1.04 | 186 |
| vectorize-loops | 27 | 1.05 | 176 |
| dce | 35 | 1.02 | 162 |
| opt:licm | 28 | 1.21 | 153 |
| legalize-mid | 27 | 1.33 | 147 |
| fold-loads | 35 | 1.10 | 131 |
| hoist-v128-constants | 27 | 1.06 | 92 |
| opt:unswitch | 27 | 0.91 | 81 |
| opt:sr | 27 | 1.60 | 65 |
| opt:tre | 31 | 1.03 | 13 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.92 | 1526 |
| opt:simplify | 72 | 0.85 | 1317 |
| opt:gvn | 41 | 0.98 | 533 |
| emit | 19 | 1.20 | 326 |
| unroll-loops | 25 | 0.82 | 218 |
| vectorize-loops | 25 | 1.07 | 176 |
| opt:licm | 26 | 1.05 | 175 |
| legalize-mid | 25 | 1.09 | 139 |
| opt:sr | 25 | 1.46 | 112 |
| hoist-v128-constants | 25 | 0.99 | 106 |
| dce | 33 | 1.04 | 97 |
| fold-loads | 33 | 1.09 | 88 |
| opt:unswitch | 25 | 0.97 | 66 |
| opt:tre | 29 | 0.91 | 18 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 0.93 | 974 |
| opt:simplify | 54 | 0.92 | 795 |
| opt:gvn | 27 | 0.96 | 238 |
| emit | 12 | 0.93 | 204 |
| unroll-loops | 19 | 1.07 | 142 |
| vectorize-loops | 19 | 0.98 | 135 |
| legalize-mid | 19 | 1.44 | 99 |
| opt:licm | 20 | 1.01 | 75 |
| hoist-v128-constants | 19 | 1.02 | 57 |
| dce | 24 | 1.04 | 50 |
| opt:sr | 19 | 1.78 | 46 |
| opt:unswitch | 19 | 0.98 | 36 |
| fold-loads | 24 | 1.02 | 35 |
| opt:tre | 22 | 0.79 | 9 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 0.68 | 946 |
| opt:simplify | 42 | 1.13 | 808 |
| opt:gvn | 22 | 0.73 | 265 |
| emit | 9 | 0.80 | 220 |
| opt:licm | 15 | 0.87 | 142 |
| vectorize-loops | 14 | 0.85 | 95 |
| unroll-loops | 14 | 1.09 | 88 |
| legalize-mid | 14 | 1.31 | 67 |
| dce | 19 | 0.91 | 57 |
| hoist-v128-constants | 14 | 1.04 | 52 |
| opt:sr | 14 | 2.23 | 46 |
| opt:unswitch | 14 | 1.08 | 35 |
| fold-loads | 19 | 1.03 | 29 |
| opt:tre | 17 | 0.93 | 20 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.47 | 17723 |
| opt:simplify | 127 | 1.05 | 2360 |
| emit | 39 | 1.13 | 1093 |
| legalize-mid | 49 | 1.50 | 901 |
| opt:gvn | 71 | 0.86 | 679 |
| unroll-loops | 49 | 0.88 | 286 |
| dce | 61 | 1.03 | 274 |
| vectorize-loops | 49 | 0.80 | 266 |
| opt:licm | 50 | 0.91 | 219 |
| fold-loads | 61 | 1.10 | 164 |
| hoist-v128-constants | 49 | 0.90 | 141 |
| opt:unswitch | 49 | 0.89 | 112 |
| opt:sr | 49 | 1.07 | 83 |
| opt:tre | 55 | 1.04 | 26 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.39 | 6385 |
| opt:simplify | 90 | 1.00 | 1488 |
| emit | 27 | 1.00 | 775 |
| legalize-mid | 34 | 1.61 | 713 |
| opt:gvn | 54 | 0.85 | 501 |
| vectorize-loops | 34 | 0.61 | 210 |
| unroll-loops | 34 | 0.69 | 196 |
| dce | 43 | 1.13 | 165 |
| opt:licm | 35 | 0.66 | 164 |
| hoist-v128-constants | 34 | 0.64 | 159 |
| fold-loads | 43 | 1.01 | 132 |
| opt:unswitch | 34 | 0.61 | 68 |
| opt:sr | 34 | 0.71 | 55 |
| opt:tre | 38 | 0.81 | 35 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 114 | 1.52 | 19887 |
| opt:simplify | 279 | 0.99 | 3972 |
| emit | 114 | 1.10 | 1765 |
| opt:gvn | 143 | 0.96 | 1137 |
| legalize-mid | 126 | 1.36 | 1052 |
| unroll-loops | 126 | 0.92 | 732 |
| vectorize-loops | 126 | 0.96 | 707 |
| dce | 141 | 1.00 | 488 |
| hoist-v128-constants | 126 | 0.82 | 346 |
| opt:sr | 126 | 0.87 | 344 |
| opt:licm | 127 | 0.93 | 315 |
| fold-loads | 141 | 1.02 | 291 |
| opt:unswitch | 126 | 0.92 | 173 |
| opt:tre | 130 | 0.97 | 40 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 55 | 1.15 | 4585 |
| opt:simplify | 139 | 0.78 | 2037 |
| emit | 55 | 0.96 | 850 |
| legalize-mid | 57 | 1.48 | 791 |
| opt:gvn | 73 | 0.92 | 685 |
| vectorize-loops | 57 | 0.79 | 373 |
| unroll-loops | 57 | 0.85 | 364 |
| dce | 78 | 0.93 | 237 |
| fold-loads | 78 | 0.98 | 230 |
| opt:licm | 58 | 0.67 | 203 |
| hoist-v128-constants | 57 | 0.81 | 183 |
| opt:sr | 57 | 0.39 | 105 |
| opt:unswitch | 57 | 0.98 | 104 |
| opt:tre | 62 | 0.89 | 44 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 47 | 1.32 | 24827 |
| opt:simplify | 136 | 0.94 | 3720 |
| emit | 47 | 1.21 | 3279 |
| legalize-mid | 54 | 1.45 | 1024 |
| opt:gvn | 69 | 0.89 | 862 |
| unroll-loops | 54 | 0.93 | 463 |
| vectorize-loops | 54 | 0.92 | 462 |
| dce | 65 | 1.00 | 346 |
| opt:licm | 55 | 0.97 | 291 |
| fold-loads | 65 | 1.07 | 272 |
| hoist-v128-constants | 54 | 0.92 | 196 |
| opt:sr | 54 | 1.16 | 138 |
| opt:unswitch | 54 | 0.88 | 111 |
| opt:tre | 59 | 0.95 | 34 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 35 | 1.40 | 5045 |
| opt:simplify | 103 | 0.70 | 3049 |
| legalize-mid | 41 | 1.64 | 649 |
| emit | 35 | 1.04 | 640 |
| opt:gvn | 55 | 0.88 | 594 |
| vectorize-loops | 41 | 0.72 | 247 |
| unroll-loops | 41 | 0.71 | 223 |
| dce | 48 | 0.92 | 200 |
| opt:licm | 42 | 0.67 | 200 |
| fold-loads | 48 | 0.99 | 176 |
| hoist-v128-constants | 41 | 0.80 | 142 |
| opt:unswitch | 41 | 0.72 | 89 |
| opt:sr | 41 | 0.91 | 80 |
| opt:tre | 45 | 0.85 | 22 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.33 | 9632 |
| opt:simplify | 87 | 0.89 | 2075 |
| emit | 25 | 1.17 | 868 |
| opt:gvn | 46 | 0.86 | 630 |
| legalize-mid | 31 | 1.43 | 550 |
| unroll-loops | 31 | 0.90 | 319 |
| vectorize-loops | 31 | 0.88 | 304 |
| opt:licm | 32 | 0.80 | 210 |
| dce | 44 | 1.01 | 163 |
| fold-loads | 44 | 1.05 | 145 |
| hoist-v128-constants | 31 | 0.88 | 138 |
| opt:sr | 31 | 1.23 | 103 |
| opt:unswitch | 31 | 0.80 | 89 |
| opt:tre | 36 | 1.05 | 40 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.30 | 4063 |
| opt:simplify | 72 | 0.78 | 1324 |
| emit | 20 | 1.27 | 700 |
| opt:gvn | 39 | 0.84 | 422 |
| legalize-mid | 25 | 1.50 | 371 |
| unroll-loops | 25 | 0.69 | 198 |
| vectorize-loops | 25 | 0.64 | 190 |
| dce | 34 | 0.89 | 154 |
| opt:licm | 26 | 0.58 | 131 |
| fold-loads | 34 | 0.94 | 123 |
| hoist-v128-constants | 25 | 0.73 | 118 |
| opt:unswitch | 25 | 0.53 | 75 |
| opt:sr | 25 | 0.74 | 66 |
| opt:tre | 29 | 0.91 | 14 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.37 | 9596 |
| opt:simplify | 103 | 0.97 | 2405 |
| emit | 33 | 1.14 | 1046 |
| opt:gvn | 53 | 0.93 | 737 |
| legalize-mid | 39 | 1.28 | 511 |
| unroll-loops | 39 | 0.93 | 402 |
| vectorize-loops | 39 | 0.90 | 354 |
| opt:licm | 40 | 1.00 | 294 |
| dce | 49 | 1.01 | 234 |
| hoist-v128-constants | 39 | 0.94 | 190 |
| fold-loads | 49 | 1.08 | 152 |
| opt:sr | 39 | 0.64 | 140 |
| opt:unswitch | 39 | 0.91 | 120 |
| opt:tre | 43 | 1.00 | 23 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.20 | 3614 |
| opt:simplify | 79 | 0.91 | 1527 |
| emit | 23 | 1.05 | 568 |
| opt:gvn | 43 | 0.85 | 558 |
| legalize-mid | 29 | 1.44 | 426 |
| unroll-loops | 29 | 0.75 | 224 |
| vectorize-loops | 29 | 0.80 | 215 |
| opt:licm | 30 | 0.99 | 191 |
| dce | 36 | 0.86 | 144 |
| hoist-v128-constants | 29 | 0.75 | 138 |
| fold-loads | 36 | 1.14 | 127 |
| opt:sr | 29 | 1.14 | 88 |
| opt:unswitch | 29 | 0.73 | 73 |
| opt:tre | 33 | 0.89 | 15 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 0.93 | 1792 |
| opt:simplify | 70 | 1.00 | 1293 |
| hoist-v128-constants | 23 | 0.40 | 1098 |
| emit | 17 | 1.17 | 441 |
| opt:gvn | 37 | 1.03 | 397 |
| vectorize-loops | 23 | 0.82 | 218 |
| unroll-loops | 23 | 0.99 | 197 |
| legalize-mid | 23 | 1.15 | 166 |
| opt:licm | 24 | 1.10 | 126 |
| fold-loads | 31 | 0.93 | 122 |
| dce | 31 | 0.94 | 120 |
| opt:unswitch | 23 | 1.07 | 73 |
| opt:sr | 23 | 1.70 | 63 |
| opt:tre | 27 | 0.84 | 12 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 15 | 0.80 | 1557 |
| opt:simplify | 63 | 0.97 | 1276 |
| opt:gvn | 35 | 0.99 | 429 |
| emit | 15 | 0.91 | 355 |
| vectorize-loops | 21 | 0.92 | 192 |
| unroll-loops | 21 | 1.08 | 187 |
| legalize-mid | 21 | 1.07 | 166 |
| dce | 28 | 0.80 | 153 |
| opt:licm | 22 | 1.05 | 115 |
| hoist-v128-constants | 21 | 0.88 | 94 |
| opt:unswitch | 21 | 0.97 | 71 |
| fold-loads | 28 | 0.95 | 67 |
| opt:sr | 21 | 1.83 | 53 |
| opt:tre | 25 | 0.91 | 11 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.53 | 21799 |
| opt:simplify | 130 | 0.99 | 3110 |
| emit | 43 | 1.13 | 1618 |
| legalize-mid | 51 | 1.37 | 1007 |
| opt:gvn | 66 | 0.95 | 948 |
| unroll-loops | 51 | 0.91 | 463 |
| vectorize-loops | 51 | 0.83 | 397 |
| dce | 62 | 0.95 | 315 |
| opt:licm | 52 | 0.92 | 288 |
| fold-loads | 62 | 0.98 | 237 |
| hoist-v128-constants | 51 | 0.90 | 190 |
| opt:sr | 51 | 1.21 | 175 |
| opt:unswitch | 51 | 0.88 | 120 |
| opt:tre | 56 | 1.01 | 29 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.34 | 5616 |
| opt:simplify | 98 | 0.55 | 2930 |
| legalize-mid | 38 | 1.71 | 820 |
| opt:gvn | 52 | 0.81 | 669 |
| emit | 33 | 1.02 | 660 |
| unroll-loops | 38 | 0.65 | 274 |
| vectorize-loops | 38 | 0.74 | 267 |
| opt:licm | 39 | 0.64 | 219 |
| dce | 46 | 0.91 | 194 |
| fold-loads | 46 | 1.03 | 148 |
| hoist-v128-constants | 38 | 0.70 | 141 |
| opt:unswitch | 38 | 0.54 | 117 |
| opt:sr | 38 | 0.65 | 107 |
| opt:tre | 42 | 0.79 | 19 |

