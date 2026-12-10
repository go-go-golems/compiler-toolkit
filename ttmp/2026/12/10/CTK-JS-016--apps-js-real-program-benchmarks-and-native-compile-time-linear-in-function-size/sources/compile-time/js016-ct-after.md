# Compile time: js016-ct-after

2026-12-10T13:44:15.721Z, uu (linux-x64), commit 000def1, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 180842 → 164598 | 151081 | 786 | 104 | 2733 | 2976 | 6367 | 335 | 286 | 82 | 227 | 151 | 65 | 2043 | 669 | 2836 | 5030497 | 1005928 |
| js/richards | off | 157142 → 143141 | 132622 | 785 | 62 | 1672 | 1853 | 3768 | 299 | 147 | 86 | 125 | 131 | 48 | 1626 | 395 | 1205 | 4432888 | 886632 |
| js/deltablue | on | 204606 → 187373 | 173875 | 887 | 90 | 1914 | 2167 | 6003 | 404 | 220 | 83 | 165 | 170 | 39 | 1904 | 704 | 2710 | 5751250 | 1157600 |
| js/deltablue | off | 165657 → 151557 | 142859 | 887 | 88 | 1537 | 1695 | 4456 | 320 | 136 | 85 | 132 | 143 | 46 | 2430 | 339 | 1138 | 4731516 | 948192 |
| js/navier-stokes | on | 182074 → 165463 | 150453 | 828 | 87 | 1633 | 1852 | 3760 | 347 | 150 | 75 | 145 | 146 | 48 | 1538 | 357 | 1289 | 4988905 | 976456 |
| js/navier-stokes | off | 168581 → 153324 | 141124 | 827 | 57 | 1362 | 1663 | 3449 | 324 | 217 | 85 | 129 | 134 | 18 | 1348 | 297 | 1215 | 4707073 | 926792 |
| js/splay | on | 109638 → 96749 | 88754 | 1063 | 27 | 1818 | 1265 | 2994 | 207 | 73 | 50 | 97 | 93 | 11 | 1615 | 235 | 816 | 3182221 | 661480 |
| js/splay | off | 94647 → 84322 | 78142 | 1131 | 65 | 1452 | 1043 | 1903 | 184 | 71 | 53 | 76 | 74 | 10 | 803 | 178 | 635 | 2832076 | 587160 |
| js/crypto | on | 347982 → 325093 | 304522 | 1027 | 168 | 4599 | 3132 | 19815 | 1058 | 1772 | 710 | 216 | 216 | 201 | 2961 | 906 | 12823 | 14044779 | 2987832 |
| js/crypto | off | 276455 → 261787 | 249269 | 1025 | 158 | 3061 | 2478 | 10491 | 903 | 1068 | 102 | 170 | 169 | 18 | 2285 | 817 | 5853 | 12281519 | 2590008 |
| js/acorn-parse | on | 596677 → 556834 | 530677 | 1940 | 486 | 6267 | 6350 | 19769 | 1380 | 782 | 204 | 428 | 430 | 30 | 5212 | 1386 | 11277 | 19590455 | 3980488 |
| js/acorn-parse | off | 333506 → 328456 | 332573 | 1933 | 460 | 3990 | 2699 | 9832 | 833 | 670 | 110 | 218 | 215 | 23 | 2993 | 746 | 4844 | 12435199 | 2484912 |
| js/react-ssr | on | 471792 → 433823 | 415917 | 1661 | 491 | 4890 | 5247 | 21581 | 1214 | 839 | 174 | 309 | 307 | 23 | 5632 | 1053 | 13227 | 15795357 | 3181368 |
| js/react-ssr | off | 310997 → 306229 | 304073 | 1655 | 445 | 3076 | 3747 | 9529 | 778 | 735 | 112 | 189 | 191 | 19 | 3869 | 594 | 3809 | 10484761 | 2025696 |
| js/semver-many | on | 264380 → 244151 | 229005 | 1399 | 115 | 2889 | 2353 | 10361 | 709 | 407 | 101 | 180 | 180 | 23 | 3471 | 616 | 5375 | 9679758 | 1966808 |
| js/semver-many | off | 208380 → 195129 | 186548 | 1392 | 95 | 1857 | 1813 | 7082 | 582 | 364 | 75 | 144 | 145 | 53 | 2792 | 518 | 2983 | 8122822 | 1642688 |
| js/picomatch-many | on | 302426 → 280981 | 265154 | 1173 | 149 | 3139 | 2795 | 11792 | 779 | 419 | 122 | 219 | 219 | 45 | 4034 | 774 | 5950 | 10483765 | 2101472 |
| js/picomatch-many | off | 222531 → 219858 | 211832 | 1186 | 124 | 2119 | 2879 | 5929 | 540 | 389 | 100 | 157 | 158 | 49 | 2051 | 448 | 2569 | 7298857 | 1408640 |
| js/cookie-many | on | 166645 → 149427 | 137508 | 1028 | 47 | 1500 | 1616 | 3331 | 322 | 140 | 70 | 132 | 130 | 18 | 1390 | 312 | 1134 | 4606028 | 917752 |
| js/cookie-many | off | 155978 → 141824 | 131138 | 1018 | 34 | 1332 | 1629 | 3280 | 301 | 128 | 73 | 130 | 125 | 18 | 1378 | 302 | 1121 | 4394040 | 876280 |
| rung/react | on | 458533 → 420960 | 403123 | 1112 | 294 | 4584 | 3657 | 18647 | 1218 | 825 | 157 | 295 | 295 | 25 | 3711 | 1071 | 12252 | 15372381 | 3098200 |
| rung/react | off | 303348 → 297541 | 294899 | 1104 | 268 | 2744 | 3190 | 8114 | 761 | 699 | 156 | 201 | 201 | 20 | 2644 | 624 | 3560 | 10202525 | 1979392 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.63 | 2835 |
| opt:simplify | 73 | 1.00 | 1593 |
| emit | 19 | 0.96 | 615 |
| opt:gvn | 38 | 1.20 | 567 |
| legalize-mid | 26 | 1.76 | 279 |
| opt:licm | 27 | 0.55 | 220 |
| vectorize-loops | 26 | 0.63 | 219 |
| unroll-loops | 26 | 0.81 | 143 |
| opt:unswitch | 26 | 0.89 | 121 |
| fold-loads | 29 | 1.23 | 121 |
| hoist-v128-constants | 26 | 0.89 | 75 |
| dce | 29 | 1.03 | 74 |
| opt:sr | 26 | 1.18 | 38 |
| opt:tre | 28 | 0.46 | 29 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 15 | 1.00 | 1203 |
| opt:simplify | 60 | 1.08 | 979 |
| emit | 15 | 0.99 | 355 |
| opt:gvn | 34 | 0.92 | 337 |
| legalize-mid | 21 | 1.30 | 141 |
| unroll-loops | 21 | 0.86 | 124 |
| vectorize-loops | 21 | 1.05 | 118 |
| opt:licm | 22 | 0.76 | 84 |
| hoist-v128-constants | 21 | 0.88 | 79 |
| fold-loads | 24 | 1.00 | 72 |
| dce | 24 | 0.95 | 60 |
| opt:unswitch | 21 | 0.66 | 48 |
| opt:sr | 21 | 2.21 | 46 |
| opt:tre | 23 | 0.76 | 21 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.24 | 2689 |
| opt:simplify | 83 | 0.98 | 1181 |
| emit | 25 | 0.92 | 635 |
| opt:gvn | 46 | 0.96 | 357 |
| legalize-mid | 32 | 1.18 | 187 |
| unroll-loops | 32 | 0.87 | 162 |
| vectorize-loops | 32 | 0.91 | 157 |
| opt:licm | 33 | 0.79 | 120 |
| dce | 35 | 0.90 | 81 |
| fold-loads | 35 | 0.98 | 77 |
| hoist-v128-constants | 32 | 0.95 | 76 |
| opt:unswitch | 32 | 0.95 | 48 |
| opt:sr | 32 | 1.51 | 37 |
| opt:tre | 34 | 0.92 | 18 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 0.67 | 1137 |
| opt:simplify | 65 | 0.95 | 852 |
| opt:gvn | 37 | 0.82 | 339 |
| emit | 18 | 0.87 | 297 |
| unroll-loops | 24 | 0.79 | 135 |
| legalize-mid | 24 | 1.17 | 129 |
| vectorize-loops | 24 | 0.68 | 124 |
| opt:licm | 25 | 0.65 | 92 |
| hoist-v128-constants | 24 | 0.78 | 79 |
| fold-loads | 26 | 1.02 | 75 |
| dce | 26 | 0.98 | 64 |
| opt:unswitch | 24 | 0.79 | 40 |
| opt:tre | 26 | 0.84 | 30 |
| opt:sr | 24 | 1.27 | 28 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 22 | 1.25 | 1289 |
| opt:simplify | 75 | 0.83 | 947 |
| opt:gvn | 44 | 0.92 | 360 |
| emit | 22 | 1.18 | 307 |
| legalize-mid | 28 | 1.39 | 143 |
| unroll-loops | 28 | 0.95 | 139 |
| vectorize-loops | 28 | 0.90 | 138 |
| opt:licm | 29 | 1.23 | 113 |
| fold-loads | 32 | 0.91 | 69 |
| hoist-v128-constants | 28 | 0.86 | 69 |
| dce | 32 | 1.08 | 66 |
| opt:sr | 28 | 1.50 | 53 |
| opt:unswitch | 28 | 1.00 | 42 |
| opt:tre | 31 | 0.94 | 11 |
| opt:idiom | 28 | 0.00 | 2 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 0.92 | 1215 |
| opt:simplify | 73 | 1.01 | 858 |
| opt:gvn | 42 | 0.92 | 317 |
| emit | 21 | 0.86 | 249 |
| legalize-mid | 27 | 1.66 | 211 |
| opt:licm | 28 | 1.18 | 129 |
| unroll-loops | 27 | 0.87 | 128 |
| vectorize-loops | 27 | 0.90 | 123 |
| hoist-v128-constants | 27 | 1.23 | 79 |
| dce | 29 | 1.07 | 65 |
| opt:unswitch | 27 | 0.93 | 48 |
| fold-loads | 29 | 0.96 | 40 |
| opt:sr | 27 | 1.33 | 36 |
| opt:tre | 29 | 0.97 | 15 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.14 | 815 |
| opt:simplify | 50 | 0.99 | 642 |
| opt:gvn | 27 | 0.75 | 234 |
| emit | 12 | 0.83 | 205 |
| vectorize-loops | 19 | 0.60 | 91 |
| unroll-loops | 19 | 0.83 | 89 |
| legalize-mid | 19 | 1.25 | 69 |
| opt:licm | 20 | 0.61 | 61 |
| fold-loads | 22 | 0.74 | 55 |
| dce | 22 | 0.87 | 48 |
| hoist-v128-constants | 19 | 0.88 | 46 |
| opt:unswitch | 19 | 0.85 | 39 |
| opt:sr | 19 | 1.38 | 26 |
| opt:tre | 21 | 0.90 | 7 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 0.85 | 635 |
| opt:simplify | 44 | 1.08 | 490 |
| opt:gvn | 25 | 0.80 | 235 |
| emit | 10 | 0.74 | 147 |
| vectorize-loops | 16 | 0.80 | 72 |
| unroll-loops | 16 | 0.62 | 70 |
| legalize-mid | 16 | 1.63 | 67 |
| fold-loads | 19 | 1.01 | 56 |
| opt:tre | 18 | 0.88 | 46 |
| opt:licm | 17 | 0.81 | 45 |
| hoist-v128-constants | 16 | 1.00 | 39 |
| dce | 19 | 0.95 | 37 |
| opt:sr | 16 | 1.91 | 24 |
| opt:unswitch | 16 | 0.94 | 22 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.44 | 12822 |
| opt:simplify | 118 | 1.08 | 1983 |
| legalize-mid | 48 | 1.35 | 1723 |
| emit | 39 | 1.18 | 814 |
| hoist-v128-constants | 48 | 0.72 | 669 |
| opt:gvn | 68 | 0.91 | 504 |
| unroll-loops | 48 | 0.85 | 204 |
| vectorize-loops | 48 | 0.85 | 202 |
| opt:licm | 49 | 0.89 | 140 |
| fold-loads | 53 | 1.04 | 138 |
| dce | 53 | 0.90 | 137 |
| opt:unswitch | 48 | 0.83 | 64 |
| opt:sr | 48 | 1.01 | 50 |
| opt:tre | 52 | 0.95 | 24 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.40 | 5852 |
| opt:simplify | 95 | 0.97 | 1384 |
| legalize-mid | 37 | 1.60 | 1058 |
| emit | 31 | 1.05 | 739 |
| opt:gvn | 56 | 0.86 | 441 |
| vectorize-loops | 37 | 0.72 | 160 |
| unroll-loops | 37 | 0.68 | 160 |
| fold-loads | 43 | 1.16 | 135 |
| opt:licm | 38 | 0.72 | 128 |
| dce | 43 | 0.93 | 95 |
| hoist-v128-constants | 37 | 0.72 | 92 |
| opt:unswitch | 37 | 0.52 | 49 |
| opt:sr | 37 | 0.68 | 37 |
| opt:tre | 40 | 0.92 | 29 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 105 | 1.44 | 11276 |
| opt:simplify | 265 | 0.96 | 3912 |
| emit | 105 | 1.15 | 1183 |
| opt:gvn | 137 | 0.96 | 861 |
| legalize-mid | 117 | 1.29 | 733 |
| unroll-loops | 117 | 0.95 | 410 |
| vectorize-loops | 117 | 0.93 | 405 |
| opt:licm | 118 | 0.88 | 247 |
| dce | 128 | 0.96 | 242 |
| opt:sr | 117 | 0.77 | 214 |
| fold-loads | 128 | 1.00 | 190 |
| hoist-v128-constants | 117 | 0.93 | 185 |
| opt:unswitch | 117 | 0.96 | 114 |
| opt:tre | 123 | 0.98 | 34 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 59 | 1.35 | 4842 |
| opt:simplify | 157 | 0.80 | 1300 |
| legalize-mid | 63 | 1.40 | 658 |
| emit | 59 | 0.93 | 620 |
| opt:gvn | 77 | 0.90 | 522 |
| vectorize-loops | 63 | 0.75 | 205 |
| unroll-loops | 63 | 0.73 | 202 |
| dce | 78 | 1.06 | 161 |
| opt:licm | 64 | 0.55 | 139 |
| fold-loads | 78 | 1.11 | 117 |
| hoist-v128-constants | 63 | 0.78 | 99 |
| opt:unswitch | 63 | 0.68 | 65 |
| opt:sr | 63 | 0.11 | 37 |
| opt:tre | 66 | 0.93 | 18 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 46 | 1.51 | 13226 |
| opt:simplify | 128 | 0.99 | 2461 |
| opt:gvn | 68 | 0.98 | 1378 |
| emit | 46 | 1.08 | 923 |
| legalize-mid | 54 | 1.37 | 822 |
| opt:licm | 55 | 0.95 | 382 |
| vectorize-loops | 54 | 0.91 | 290 |
| unroll-loops | 54 | 0.87 | 290 |
| opt:unswitch | 54 | 0.89 | 195 |
| dce | 58 | 0.96 | 170 |
| hoist-v128-constants | 54 | 0.84 | 158 |
| opt:sr | 54 | 1.15 | 149 |
| fold-loads | 58 | 0.98 | 137 |
| opt:tre | 56 | 0.99 | 38 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.29 | 3808 |
| opt:simplify | 114 | 0.68 | 1574 |
| opt:gvn | 61 | 0.90 | 898 |
| legalize-mid | 47 | 1.70 | 725 |
| opt:licm | 48 | 0.74 | 537 |
| emit | 41 | 0.90 | 519 |
| unroll-loops | 47 | 0.65 | 180 |
| vectorize-loops | 47 | 0.68 | 178 |
| opt:unswitch | 47 | 0.48 | 137 |
| fold-loads | 51 | 1.04 | 131 |
| dce | 51 | 0.90 | 113 |
| hoist-v128-constants | 47 | 0.77 | 101 |
| opt:sr | 47 | 0.60 | 91 |
| opt:tre | 49 | 0.89 | 17 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 26 | 1.39 | 5374 |
| opt:simplify | 84 | 0.97 | 1253 |
| emit | 26 | 1.17 | 545 |
| opt:gvn | 44 | 0.90 | 455 |
| legalize-mid | 32 | 1.36 | 398 |
| vectorize-loops | 32 | 0.83 | 171 |
| unroll-loops | 32 | 0.87 | 170 |
| opt:licm | 33 | 0.83 | 129 |
| dce | 37 | 0.97 | 96 |
| hoist-v128-constants | 32 | 0.86 | 91 |
| fold-loads | 37 | 1.07 | 90 |
| opt:sr | 32 | 1.22 | 49 |
| opt:unswitch | 32 | 0.83 | 49 |
| opt:tre | 34 | 0.97 | 15 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.37 | 2983 |
| opt:simplify | 74 | 0.72 | 911 |
| emit | 23 | 1.30 | 455 |
| opt:gvn | 42 | 0.88 | 370 |
| legalize-mid | 28 | 1.32 | 356 |
| unroll-loops | 28 | 0.66 | 137 |
| vectorize-loops | 28 | 0.75 | 136 |
| opt:licm | 29 | 0.55 | 86 |
| fold-loads | 32 | 1.22 | 79 |
| dce | 32 | 0.94 | 78 |
| hoist-v128-constants | 28 | 0.73 | 67 |
| opt:unswitch | 28 | 0.56 | 39 |
| opt:sr | 28 | 0.64 | 33 |
| opt:tre | 31 | 0.92 | 27 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.33 | 5950 |
| opt:simplify | 99 | 0.96 | 1467 |
| emit | 33 | 1.09 | 679 |
| opt:gvn | 53 | 0.97 | 494 |
| legalize-mid | 40 | 1.32 | 380 |
| unroll-loops | 40 | 0.94 | 207 |
| vectorize-loops | 40 | 0.90 | 207 |
| opt:licm | 41 | 0.97 | 192 |
| dce | 44 | 1.00 | 119 |
| hoist-v128-constants | 40 | 0.92 | 110 |
| fold-loads | 44 | 1.07 | 100 |
| opt:sr | 40 | 0.60 | 91 |
| opt:unswitch | 40 | 0.98 | 78 |
| opt:tre | 42 | 0.99 | 18 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 28 | 1.07 | 2568 |
| opt:simplify | 86 | 0.80 | 1536 |
| emit | 28 | 0.98 | 395 |
| legalize-mid | 34 | 1.51 | 380 |
| opt:gvn | 47 | 0.87 | 379 |
| unroll-loops | 34 | 0.73 | 149 |
| vectorize-loops | 34 | 0.74 | 148 |
| opt:licm | 35 | 0.88 | 124 |
| dce | 37 | 1.11 | 111 |
| fold-loads | 37 | 0.96 | 89 |
| hoist-v128-constants | 34 | 0.78 | 84 |
| opt:unswitch | 34 | 0.71 | 44 |
| opt:sr | 34 | 0.60 | 39 |
| opt:tre | 36 | 0.89 | 13 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 1.03 | 1134 |
| opt:simplify | 66 | 0.87 | 856 |
| opt:gvn | 36 | 0.95 | 287 |
| emit | 17 | 0.69 | 259 |
| legalize-mid | 24 | 1.47 | 129 |
| vectorize-loops | 24 | 0.65 | 125 |
| unroll-loops | 24 | 0.88 | 124 |
| opt:licm | 25 | 0.86 | 85 |
| dce | 26 | 0.93 | 84 |
| hoist-v128-constants | 24 | 0.90 | 64 |
| opt:unswitch | 24 | 0.93 | 44 |
| fold-loads | 26 | 0.97 | 43 |
| opt:sr | 24 | 1.70 | 35 |
| opt:tre | 26 | 0.93 | 26 |
| opt:idiom | 24 | 0.00 | 2 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 0.89 | 1120 |
| opt:simplify | 63 | 0.99 | 873 |
| opt:gvn | 36 | 0.85 | 320 |
| emit | 17 | 1.05 | 267 |
| vectorize-loops | 23 | 0.80 | 123 |
| legalize-mid | 23 | 1.37 | 122 |
| unroll-loops | 23 | 0.90 | 118 |
| opt:licm | 24 | 0.89 | 80 |
| fold-loads | 25 | 0.91 | 70 |
| hoist-v128-constants | 23 | 0.88 | 66 |
| dce | 25 | 0.89 | 57 |
| opt:unswitch | 23 | 0.92 | 39 |
| opt:sr | 23 | 1.01 | 30 |
| opt:tre | 25 | 0.94 | 10 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.48 | 12251 |
| opt:simplify | 121 | 1.00 | 2068 |
| emit | 43 | 1.13 | 946 |
| legalize-mid | 50 | 1.43 | 809 |
| opt:gvn | 64 | 0.96 | 688 |
| unroll-loops | 50 | 0.88 | 278 |
| vectorize-loops | 50 | 0.89 | 277 |
| opt:licm | 51 | 0.93 | 188 |
| dce | 55 | 0.98 | 176 |
| hoist-v128-constants | 50 | 0.97 | 142 |
| fold-loads | 55 | 1.01 | 132 |
| opt:sr | 50 | 1.06 | 103 |
| opt:unswitch | 50 | 0.87 | 79 |
| opt:tre | 52 | 0.99 | 25 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.26 | 3559 |
| opt:simplify | 108 | 0.77 | 1218 |
| legalize-mid | 45 | 1.60 | 688 |
| emit | 39 | 0.94 | 549 |
| opt:gvn | 60 | 0.81 | 479 |
| unroll-loops | 45 | 0.65 | 189 |
| vectorize-loops | 45 | 0.66 | 189 |
| hoist-v128-constants | 45 | 0.67 | 142 |
| fold-loads | 47 | 0.86 | 133 |
| opt:licm | 46 | 0.65 | 128 |
| dce | 47 | 0.91 | 113 |
| opt:unswitch | 45 | 0.60 | 58 |
| opt:sr | 45 | 0.68 | 54 |
| opt:tre | 47 | 0.87 | 16 |

## The synthetic function big (inline caches on): ms per pass on it, and each pass's slope over k

| k | values | opt:simplify | opt:tre | opt:gvn | opt:licm | opt:unswitch | legalize-mid | hoist-v128-constants | vectorize-loops | unroll-loops | fold-loads | dce | allocate | emit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 10048 | 60 | 1 | 13 | 4 | 2 | 5 | 3 | 7 | 9 | 3 | 4 | 92 | 20 |
| 128 | 20080 | 82 | 1 | 26 | 9 | 5 | 9 | 6 | 16 | 15 | 5 | 7 | 205 | 38 |
| 256 | 40144 | 175 | 3 | 53 | 26 | 11 | 20 | 13 | 34 | 37 | 130 | 21 | 491 | 79 |
| 512 | 80272 | 416 | 7 | 126 | 56 | 46 | 40 | 36 | 86 | 97 | 18 | 36 | 1104 | 186 |
| 1024 | 160528 | 920 | 19 | 290 | 231 | 98 | 115 | 121 | 239 | 259 | 34 | 92 | 2363 | 473 |
| slope |  | 1.02 | 1.24 | 1.13 | 1.45 | 1.42 | 1.14 | 1.31 | 1.26 | 1.24 | 0.91 | 1.15 | 1.18 | 1.15 |

## The synthetic function big (inline caches off): ms per pass on it, and each pass's slope over k

| k | values | opt:simplify | opt:tre | opt:gvn | opt:licm | opt:unswitch | legalize-mid | hoist-v128-constants | vectorize-loops | unroll-loops | fold-loads | dce | allocate | emit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 5585 | 16 | 0 | 7 | 6 | 1 | 3 | 2 | 4 | 4 | 1 | 2 | 21 | 16 |
| 128 | 11153 | 34 | 1 | 13 | 5 | 3 | 6 | 4 | 10 | 8 | 3 | 5 | 63 | 31 |
| 256 | 22289 | 91 | 1 | 27 | 16 | 6 | 12 | 8 | 16 | 17 | 6 | 10 | 126 | 43 |
| 512 | 44561 | 195 | 4 | 63 | 33 | 17 | 27 | 18 | 37 | 40 | 10 | 21 | 298 | 100 |
| 1024 | 89105 | 481 | 10 | 137 | 89 | 48 | 75 | 49 | 110 | 112 | 20 | 40 | 605 | 257 |
| slope |  | 1.24 | 1.23 | 1.10 | 1.04 | 1.29 | 1.14 | 1.16 | 1.16 | 1.18 | 0.93 | 1.08 | 1.20 | 0.97 |

