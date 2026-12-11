# Compile time: js017i-ct2-before

2026-12-11T22:32:19.713Z, uu (linux-x64), commit 7238e1e+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 198881 → 178079 | 162699 | 793 | 146 | 4154 | 4656 | 7234 | 367 | 291 | 141 | 325 | 271 | 115 | 2921 | 638 | 2516 | 5400578 | 1073000 |
| js/richards | off | 169286 → 152040 | 140087 | 784 | 94 | 2775 | 4922 | 6887 | 341 | 282 | 144 | 275 | 236 | 146 | 2969 | 618 | 2202 | 4657666 | 924952 |
| js/deltablue | on | 225367 → 203521 | 188327 | 894 | 128 | 3241 | 2581 | 7651 | 458 | 300 | 1057 | 193 | 210 | 73 | 2445 | 711 | 2648 | 6211922 | 1245144 |
| js/deltablue | off | 177801 → 160483 | 150333 | 894 | 95 | 2576 | 3168 | 6455 | 361 | 304 | 116 | 235 | 242 | 39 | 3069 | 537 | 1900 | 4955945 | 986512 |
| js/navier-stokes | on | 202653 → 181488 | 163774 | 839 | 77 | 3016 | 3595 | 9349 | 406 | 287 | 136 | 314 | 322 | 79 | 5089 | 620 | 2489 | 5433988 | 1051712 |
| js/navier-stokes | off | 180725 → 162173 | 148559 | 840 | 96 | 2813 | 3256 | 6054 | 357 | 239 | 132 | 234 | 230 | 48 | 2810 | 484 | 1864 | 4930988 | 969208 |
| js/splay | on | 123180 → 106596 | 97462 | 1224 | 47 | 2616 | 2149 | 2997 | 228 | 154 | 95 | 200 | 199 | 25 | 1192 | 240 | 882 | 3456328 | 711632 |
| js/splay | off | 103888 → 90734 | 83560 | 1079 | 38 | 1557 | 1156 | 2351 | 204 | 76 | 52 | 105 | 94 | 21 | 946 | 200 | 854 | 2990043 | 616600 |
| js/crypto | on | 398684 → 369562 | 345570 | 1033 | 157 | 6592 | 4131 | 25490 | 1325 | 1492 | 176 | 363 | 343 | 62 | 3693 | 1173 | 18172 | 16495187 | 3521928 |
| js/crypto | off | 288599 → 270712 | 256742 | 1030 | 186 | 5977 | 4791 | 15635 | 982 | 1666 | 155 | 340 | 213 | 35 | 4664 | 1024 | 7486 | 12506326 | 2632424 |
| js/acorn-parse | on | 682652 → 629639 | 599575 | 1972 | 622 | 8668 | 9666 | 31725 | 1889 | 1284 | 271 | 579 | 611 | 52 | 11986 | 2074 | 14826 | 21993453 | 4436872 |
| js/acorn-parse | off | 345745 → 337290 | 340033 | 1991 | 603 | 7250 | 4331 | 12532 | 996 | 987 | 194 | 380 | 360 | 83 | 5027 | 1033 | 4443 | 12659896 | 2523248 |
| js/react-ssr | on | 550274 → 501761 | 477761 | 1748 | 652 | 10204 | 6594 | 40249 | 1644 | 1555 | 262 | 530 | 595 | 48 | 11253 | 1994 | 23974 | 19746650 | 3981624 |
| js/react-ssr | off | 323236 → 314984 | 311506 | 1737 | 528 | 4285 | 3598 | 13702 | 823 | 2926 | 339 | 324 | 324 | 96 | 3899 | 764 | 5005 | 10708049 | 2068112 |
| js/semver-many | on | 309516 → 282003 | 263151 | 1407 | 148 | 4719 | 3334 | 18668 | 895 | 623 | 144 | 270 | 263 | 52 | 3332 | 1121 | 12850 | 11833973 | 2398416 |
| js/semver-many | off | 220524 → 203985 | 194025 | 1407 | 135 | 2787 | 2684 | 10108 | 618 | 582 | 1568 | 273 | 201 | 92 | 2532 | 721 | 4121 | 8346495 | 1681016 |
| js/picomatch-many | on | 344687 → 315583 | 296256 | 1195 | 179 | 5402 | 4442 | 18844 | 948 | 645 | 179 | 354 | 371 | 40 | 3923 | 1188 | 12120 | 12118724 | 2422488 |
| js/picomatch-many | off | 234769 → 228580 | 219487 | 1182 | 249 | 2590 | 3140 | 8054 | 554 | 527 | 134 | 225 | 233 | 78 | 2893 | 591 | 3359 | 7522665 | 1442872 |
| js/cookie-many | on | 181779 → 160973 | 147458 | 1028 | 47 | 1932 | 2593 | 5110 | 353 | 182 | 152 | 208 | 189 | 27 | 2411 | 345 | 1585 | 4913417 | 972616 |
| js/cookie-many | off | 168311 → 150948 | 138987 | 1030 | 30 | 2129 | 2277 | 4786 | 339 | 189 | 171 | 210 | 213 | 21 | 2103 | 444 | 1426 | 4626304 | 914600 |
| rung/react | on | 534750 → 487173 | 463406 | 1114 | 374 | 7454 | 5407 | 31211 | 1608 | 1431 | 245 | 474 | 536 | 39 | 5790 | 1617 | 21051 | 19252152 | 3886168 |
| rung/react | off | 315587 → 306332 | 302335 | 1105 | 356 | 3669 | 3199 | 10656 | 788 | 879 | 176 | 266 | 265 | 26 | 3668 | 774 | 4588 | 10426471 | 2017712 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 86 | 0.99 | 2694 |
| allocate | 22 | 0.75 | 2515 |
| opt:gvn | 45 | 1.08 | 749 |
| emit | 22 | 0.86 | 578 |
| vectorize-loops | 30 | 1.11 | 312 |
| legalize-mid | 30 | 1.58 | 279 |
| unroll-loops | 30 | 0.91 | 251 |
| opt:licm | 31 | 0.77 | 236 |
| hoist-v128-constants | 30 | 0.87 | 130 |
| dce | 37 | 0.88 | 129 |
| fold-loads | 37 | 1.31 | 118 |
| opt:unswitch | 30 | 1.18 | 96 |
| opt:sr | 30 | 1.65 | 84 |
| opt:tre | 34 | 0.85 | 34 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 67 | 0.94 | 3031 |
| allocate | 17 | 0.90 | 2200 |
| emit | 17 | 0.86 | 551 |
| opt:gvn | 37 | 0.95 | 547 |
| legalize-mid | 23 | 1.10 | 266 |
| vectorize-loops | 23 | 1.01 | 259 |
| unroll-loops | 23 | 0.87 | 222 |
| opt:licm | 24 | 0.79 | 210 |
| dce | 28 | 0.98 | 142 |
| fold-loads | 28 | 0.98 | 131 |
| hoist-v128-constants | 23 | 0.88 | 128 |
| opt:sr | 23 | 1.99 | 98 |
| opt:unswitch | 23 | 0.90 | 80 |
| opt:tre | 26 | 0.70 | 28 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.12 | 2647 |
| opt:simplify | 95 | 1.00 | 1393 |
| hoist-v128-constants | 35 | 1.45 | 1012 |
| emit | 27 | 1.00 | 629 |
| opt:gvn | 51 | 1.01 | 417 |
| legalize-mid | 35 | 1.16 | 291 |
| unroll-loops | 35 | 0.90 | 189 |
| dce | 42 | 0.94 | 186 |
| vectorize-loops | 35 | 1.00 | 183 |
| fold-loads | 42 | 0.94 | 138 |
| opt:licm | 36 | 0.90 | 123 |
| opt:unswitch | 35 | 0.96 | 62 |
| opt:sr | 35 | 1.56 | 54 |
| opt:tre | 38 | 0.90 | 49 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 0.83 | 1899 |
| opt:simplify | 72 | 0.97 | 1700 |
| opt:gvn | 41 | 1.07 | 537 |
| emit | 20 | 1.05 | 476 |
| legalize-mid | 26 | 1.11 | 290 |
| unroll-loops | 26 | 0.78 | 227 |
| vectorize-loops | 26 | 0.74 | 220 |
| dce | 30 | 0.89 | 166 |
| opt:licm | 27 | 0.76 | 158 |
| hoist-v128-constants | 26 | 0.78 | 103 |
| opt:unswitch | 26 | 1.05 | 99 |
| opt:sr | 26 | 1.65 | 77 |
| fold-loads | 30 | 0.98 | 70 |
| opt:tre | 29 | 0.97 | 22 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 24 | 1.06 | 2489 |
| dce | 36 | 1.09 | 2075 |
| opt:simplify | 85 | 0.88 | 2054 |
| opt:gvn | 46 | 1.00 | 574 |
| emit | 24 | 1.32 | 555 |
| unroll-loops | 30 | 0.95 | 305 |
| vectorize-loops | 30 | 0.97 | 296 |
| legalize-mid | 30 | 1.25 | 272 |
| opt:licm | 31 | 1.12 | 228 |
| fold-loads | 36 | 0.95 | 132 |
| hoist-v128-constants | 30 | 1.10 | 122 |
| opt:unswitch | 30 | 1.14 | 88 |
| opt:sr | 30 | 1.59 | 88 |
| opt:tre | 33 | 0.97 | 33 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 0.97 | 1863 |
| opt:simplify | 80 | 0.94 | 1731 |
| opt:gvn | 45 | 0.83 | 572 |
| emit | 23 | 0.84 | 424 |
| opt:licm | 30 | 1.10 | 230 |
| legalize-mid | 29 | 0.99 | 226 |
| vectorize-loops | 29 | 1.00 | 221 |
| unroll-loops | 29 | 0.87 | 217 |
| dce | 33 | 0.91 | 151 |
| fold-loads | 33 | 0.62 | 133 |
| hoist-v128-constants | 29 | 1.44 | 121 |
| opt:sr | 29 | 1.57 | 90 |
| opt:unswitch | 29 | 0.99 | 81 |
| opt:tre | 32 | 0.92 | 22 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 57 | 0.90 | 1144 |
| allocate | 13 | 0.97 | 882 |
| opt:gvn | 29 | 0.89 | 390 |
| emit | 13 | 0.99 | 210 |
| vectorize-loops | 21 | 0.85 | 189 |
| unroll-loops | 21 | 0.74 | 188 |
| legalize-mid | 21 | 1.31 | 137 |
| opt:licm | 22 | 0.88 | 116 |
| hoist-v128-constants | 21 | 0.94 | 87 |
| opt:sr | 21 | 1.62 | 66 |
| opt:unswitch | 21 | 0.85 | 62 |
| fold-loads | 24 | 1.47 | 53 |
| dce | 24 | 0.96 | 42 |
| opt:tre | 23 | 0.86 | 11 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 0.65 | 853 |
| opt:simplify | 48 | 0.91 | 597 |
| opt:gvn | 25 | 0.98 | 184 |
| emit | 11 | 0.87 | 166 |
| vectorize-loops | 17 | 1.28 | 101 |
| unroll-loops | 17 | 0.92 | 89 |
| opt:licm | 18 | 0.95 | 81 |
| legalize-mid | 17 | 1.20 | 72 |
| fold-loads | 21 | 0.99 | 61 |
| hoist-v128-constants | 17 | 0.83 | 48 |
| opt:sr | 17 | 2.23 | 45 |
| dce | 21 | 0.97 | 41 |
| opt:unswitch | 17 | 1.04 | 38 |
| opt:tre | 19 | 0.92 | 19 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 44 | 1.43 | 18171 |
| opt:simplify | 136 | 1.06 | 2467 |
| legalize-mid | 56 | 1.46 | 1473 |
| emit | 44 | 1.12 | 1067 |
| opt:gvn | 78 | 0.84 | 736 |
| vectorize-loops | 56 | 0.86 | 341 |
| unroll-loops | 56 | 0.85 | 322 |
| opt:licm | 57 | 0.87 | 205 |
| fold-loads | 61 | 1.01 | 202 |
| dce | 61 | 0.89 | 189 |
| hoist-v128-constants | 56 | 0.88 | 156 |
| opt:sr | 56 | 1.13 | 103 |
| opt:unswitch | 56 | 0.77 | 84 |
| opt:tre | 60 | 0.97 | 28 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.32 | 7485 |
| opt:simplify | 102 | 0.87 | 2711 |
| legalize-mid | 39 | 1.49 | 1643 |
| emit | 33 | 1.00 | 926 |
| opt:gvn | 60 | 0.73 | 797 |
| vectorize-loops | 39 | 0.63 | 317 |
| opt:licm | 40 | 0.63 | 305 |
| unroll-loops | 39 | 0.71 | 189 |
| fold-loads | 47 | 1.15 | 143 |
| dce | 47 | 0.92 | 139 |
| hoist-v128-constants | 39 | 0.67 | 136 |
| opt:unswitch | 39 | 0.48 | 99 |
| opt:sr | 39 | 0.70 | 79 |
| opt:tre | 43 | 0.87 | 23 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 118 | 1.38 | 14825 |
| opt:simplify | 292 | 0.98 | 6023 |
| emit | 118 | 0.95 | 1785 |
| opt:gvn | 148 | 0.98 | 1292 |
| legalize-mid | 130 | 1.22 | 1254 |
| unroll-loops | 130 | 0.96 | 580 |
| vectorize-loops | 130 | 0.95 | 545 |
| dce | 141 | 0.92 | 410 |
| fold-loads | 141 | 0.92 | 371 |
| opt:sr | 130 | 0.79 | 365 |
| opt:licm | 131 | 0.94 | 331 |
| hoist-v128-constants | 130 | 0.97 | 243 |
| opt:unswitch | 130 | 0.94 | 177 |
| opt:tre | 134 | 0.96 | 134 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 61 | 1.12 | 4441 |
| opt:simplify | 164 | 0.81 | 2171 |
| legalize-mid | 65 | 1.45 | 948 |
| emit | 61 | 1.07 | 871 |
| opt:gvn | 81 | 0.90 | 818 |
| vectorize-loops | 65 | 0.71 | 355 |
| unroll-loops | 65 | 0.69 | 337 |
| opt:licm | 66 | 0.60 | 278 |
| fold-loads | 82 | 0.94 | 239 |
| dce | 82 | 0.92 | 229 |
| hoist-v128-constants | 65 | 0.70 | 161 |
| opt:unswitch | 65 | 0.59 | 112 |
| opt:sr | 65 | 0.26 | 69 |
| opt:tre | 69 | 0.83 | 23 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 52 | 1.45 | 23971 |
| opt:simplify | 146 | 0.95 | 3994 |
| dce | 66 | 0.91 | 2813 |
| emit | 52 | 1.00 | 1798 |
| fold-loads | 66 | 1.50 | 1686 |
| legalize-mid | 58 | 1.28 | 1523 |
| opt:gvn | 73 | 0.92 | 1113 |
| unroll-loops | 58 | 0.92 | 560 |
| vectorize-loops | 58 | 0.87 | 498 |
| opt:licm | 59 | 0.92 | 368 |
| hoist-v128-constants | 58 | 0.82 | 232 |
| opt:sr | 58 | 1.07 | 171 |
| opt:unswitch | 58 | 0.84 | 137 |
| opt:tre | 62 | 1.03 | 56 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.21 | 5004 |
| legalize-mid | 49 | 1.66 | 2906 |
| opt:simplify | 121 | 0.70 | 1782 |
| opt:gvn | 63 | 0.89 | 717 |
| emit | 43 | 0.81 | 673 |
| unroll-loops | 49 | 0.60 | 304 |
| vectorize-loops | 49 | 0.61 | 300 |
| hoist-v128-constants | 49 | 0.69 | 287 |
| dce | 54 | 0.88 | 231 |
| opt:licm | 50 | 0.63 | 192 |
| fold-loads | 54 | 0.99 | 157 |
| opt:sr | 49 | 0.71 | 95 |
| opt:unswitch | 49 | 0.60 | 80 |
| opt:tre | 52 | 0.81 | 20 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.44 | 12849 |
| opt:simplify | 98 | 0.99 | 2017 |
| emit | 29 | 1.28 | 1038 |
| legalize-mid | 36 | 1.28 | 608 |
| opt:gvn | 50 | 0.95 | 575 |
| vectorize-loops | 36 | 0.88 | 254 |
| unroll-loops | 36 | 0.87 | 248 |
| dce | 44 | 1.05 | 204 |
| opt:licm | 37 | 0.83 | 165 |
| hoist-v128-constants | 36 | 0.93 | 129 |
| fold-loads | 44 | 0.99 | 100 |
| opt:sr | 36 | 1.34 | 77 |
| opt:unswitch | 36 | 0.86 | 70 |
| opt:tre | 39 | 1.00 | 21 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.33 | 4121 |
| opt:simplify | 81 | 0.82 | 1333 |
| hoist-v128-constants | 30 | 0.90 | 1008 |
| emit | 25 | 1.19 | 635 |
| legalize-mid | 30 | 1.35 | 565 |
| opt:gvn | 45 | 0.90 | 526 |
| vectorize-loops | 30 | 0.59 | 261 |
| unroll-loops | 30 | 0.68 | 188 |
| opt:licm | 31 | 0.60 | 169 |
| dce | 36 | 0.90 | 124 |
| fold-loads | 36 | 0.91 | 90 |
| opt:unswitch | 30 | 0.60 | 87 |
| opt:sr | 30 | 0.83 | 66 |
| opt:tre | 34 | 1.02 | 40 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 36 | 1.38 | 12119 |
| opt:simplify | 109 | 0.92 | 2634 |
| emit | 36 | 1.13 | 1093 |
| opt:gvn | 56 | 0.91 | 685 |
| legalize-mid | 42 | 1.38 | 629 |
| unroll-loops | 42 | 0.89 | 351 |
| vectorize-loops | 42 | 0.93 | 334 |
| opt:licm | 43 | 0.98 | 300 |
| dce | 49 | 0.91 | 210 |
| hoist-v128-constants | 42 | 0.91 | 162 |
| fold-loads | 49 | 1.05 | 154 |
| opt:sr | 42 | 0.60 | 128 |
| opt:unswitch | 42 | 0.92 | 109 |
| opt:tre | 45 | 0.92 | 26 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 30 | 1.09 | 3359 |
| opt:simplify | 93 | 0.81 | 1713 |
| emit | 30 | 1.05 | 524 |
| opt:gvn | 50 | 0.80 | 522 |
| legalize-mid | 36 | 1.48 | 514 |
| unroll-loops | 36 | 0.78 | 215 |
| vectorize-loops | 36 | 0.78 | 211 |
| opt:licm | 37 | 0.74 | 193 |
| dce | 41 | 0.92 | 189 |
| fold-loads | 41 | 0.98 | 145 |
| hoist-v128-constants | 36 | 0.76 | 121 |
| opt:sr | 36 | 0.60 | 84 |
| opt:unswitch | 36 | 0.69 | 71 |
| opt:tre | 39 | 0.83 | 17 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.13 | 1584 |
| opt:simplify | 75 | 0.77 | 1417 |
| opt:gvn | 40 | 0.99 | 440 |
| emit | 20 | 0.92 | 303 |
| vectorize-loops | 26 | 0.84 | 195 |
| unroll-loops | 26 | 0.97 | 177 |
| legalize-mid | 26 | 1.17 | 171 |
| opt:licm | 27 | 1.20 | 153 |
| hoist-v128-constants | 26 | 0.91 | 140 |
| fold-loads | 31 | 1.06 | 120 |
| dce | 31 | 1.00 | 94 |
| opt:unswitch | 26 | 1.36 | 62 |
| opt:sr | 26 | 1.74 | 60 |
| opt:tre | 29 | 0.62 | 35 |
| opt:promote | 26 | 0.00 | 2 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.83 | 1425 |
| opt:simplify | 70 | 0.94 | 1289 |
| emit | 19 | 0.89 | 396 |
| opt:gvn | 39 | 1.17 | 375 |
| unroll-loops | 25 | 0.82 | 200 |
| vectorize-loops | 25 | 0.68 | 197 |
| hoist-v128-constants | 25 | 1.24 | 155 |
| legalize-mid | 25 | 1.22 | 143 |
| opt:licm | 26 | 1.12 | 123 |
| dce | 29 | 1.01 | 101 |
| opt:sr | 25 | 1.53 | 78 |
| fold-loads | 29 | 1.05 | 68 |
| opt:unswitch | 25 | 1.24 | 55 |
| opt:tre | 28 | 0.91 | 11 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 48 | 1.45 | 21050 |
| opt:simplify | 139 | 0.96 | 3329 |
| emit | 48 | 1.10 | 1430 |
| legalize-mid | 55 | 1.34 | 1315 |
| opt:gvn | 70 | 0.91 | 929 |
| unroll-loops | 55 | 0.90 | 505 |
| vectorize-loops | 55 | 0.88 | 445 |
| dce | 62 | 0.99 | 283 |
| opt:licm | 56 | 0.89 | 267 |
| fold-loads | 62 | 1.00 | 231 |
| hoist-v128-constants | 55 | 0.88 | 221 |
| opt:sr | 55 | 1.12 | 153 |
| opt:unswitch | 55 | 0.85 | 112 |
| opt:tre | 59 | 0.96 | 31 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.19 | 4587 |
| opt:simplify | 115 | 0.75 | 1651 |
| legalize-mid | 47 | 1.57 | 862 |
| emit | 41 | 0.99 | 701 |
| opt:gvn | 61 | 0.81 | 639 |
| unroll-loops | 47 | 0.62 | 249 |
| vectorize-loops | 47 | 0.58 | 249 |
| dce | 51 | 0.90 | 219 |
| opt:licm | 48 | 0.65 | 185 |
| hoist-v128-constants | 47 | 0.67 | 160 |
| fold-loads | 51 | 0.98 | 120 |
| opt:unswitch | 47 | 0.63 | 87 |
| opt:sr | 47 | 0.71 | 66 |
| opt:tre | 50 | 0.86 | 19 |

