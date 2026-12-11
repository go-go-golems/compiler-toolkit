# Compile time: js017a-ct-before2

2026-12-11T16:32:59.109Z, uu (linux-x64), commit 3b0b671+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 198881 → 178079 | 162699 | 845 | 139 | 3381 | 3565 | 7821 | 375 | 315 | 117 | 280 | 175 | 92 | 3747 | 617 | 2466 | 5400578 | 1073000 |
| js/richards | off | 169286 → 152040 | 140087 | 832 | 64 | 1866 | 2430 | 4593 | 319 | 225 | 96 | 206 | 191 | 52 | 1883 | 444 | 1488 | 4657666 | 924952 |
| js/deltablue | on | 225367 → 203521 | 188327 | 894 | 123 | 2610 | 2646 | 6002 | 452 | 242 | 123 | 200 | 212 | 40 | 2240 | 522 | 2411 | 6211922 | 1245144 |
| js/deltablue | off | 177801 → 160483 | 150333 | 890 | 80 | 1992 | 2103 | 4466 | 352 | 230 | 87 | 179 | 169 | 67 | 1959 | 366 | 1400 | 4955945 | 986512 |
| js/navier-stokes | on | 202653 → 181488 | 163774 | 834 | 58 | 2047 | 2135 | 6553 | 389 | 193 | 129 | 192 | 205 | 63 | 3263 | 535 | 1964 | 5433988 | 1051712 |
| js/navier-stokes | off | 180725 → 162173 | 148559 | 836 | 47 | 1896 | 2115 | 3956 | 350 | 163 | 75 | 156 | 148 | 37 | 1694 | 323 | 1353 | 4930988 | 969208 |
| js/splay | on | 123180 → 106596 | 97462 | 1103 | 48 | 1672 | 1472 | 2866 | 241 | 116 | 44 | 127 | 121 | 18 | 1158 | 250 | 1025 | 3456328 | 711632 |
| js/splay | off | 103888 → 90734 | 83560 | 1129 | 29 | 1933 | 1625 | 3081 | 207 | 134 | 54 | 151 | 118 | 49 | 1433 | 222 | 907 | 2990043 | 616600 |
| js/crypto | on | 398684 → 369562 | 345570 | 1035 | 217 | 8490 | 4969 | 26941 | 1311 | 1646 | 178 | 330 | 311 | 68 | 7282 | 1372 | 15730 | 16495187 | 3521928 |
| js/crypto | off | 288599 → 270712 | 256742 | 1032 | 159 | 3831 | 3566 | 17756 | 971 | 1235 | 147 | 234 | 261 | 36 | 3178 | 1223 | 11428 | 12506326 | 2632424 |
| js/acorn-parse | on | 682652 → 629639 | 599575 | 1981 | 607 | 8466 | 6665 | 23939 | 1799 | 1075 | 281 | 660 | 715 | 65 | 6810 | 1465 | 12845 | 21993488 | 4436872 |
| js/acorn-parse | off | 345745 → 337290 | 340033 | 2016 | 592 | 7014 | 3989 | 13050 | 879 | 1012 | 174 | 266 | 282 | 70 | 6578 | 837 | 3816 | 12659939 | 2523248 |
| js/react-ssr | on | 550274 → 501761 | 477761 | 1692 | 538 | 7047 | 5074 | 29574 | 1750 | 1206 | 220 | 434 | 491 | 39 | 5635 | 1801 | 19724 | 19746807 | 3981624 |
| js/react-ssr | off | 323236 → 314984 | 311506 | 1845 | 648 | 7193 | 4645 | 14863 | 870 | 1494 | 200 | 363 | 350 | 39 | 5060 | 1000 | 6336 | 10708122 | 2068112 |
| js/semver-many | on | 309516 → 282003 | 263151 | 1452 | 140 | 5271 | 3783 | 18611 | 908 | 618 | 156 | 261 | 318 | 58 | 3851 | 1040 | 12294 | 11833978 | 2398416 |
| js/semver-many | off | 220524 → 203985 | 194025 | 1409 | 123 | 2525 | 2660 | 7715 | 633 | 475 | 145 | 206 | 185 | 31 | 2287 | 653 | 3723 | 8346500 | 1681016 |
| js/picomatch-many | on | 344687 → 315583 | 296256 | 1193 | 205 | 4785 | 4588 | 20062 | 976 | 967 | 172 | 350 | 382 | 37 | 5127 | 1400 | 11599 | 12118921 | 2422488 |
| js/picomatch-many | off | 234769 → 228580 | 219487 | 1196 | 196 | 5496 | 3785 | 14726 | 651 | 722 | 217 | 333 | 316 | 99 | 4265 | 990 | 7766 | 7522858 | 1442872 |
| js/cookie-many | on | 181779 → 160973 | 147458 | 1106 | 53 | 2907 | 3343 | 6935 | 402 | 290 | 160 | 314 | 298 | 34 | 3198 | 483 | 2138 | 4913494 | 972616 |
| js/cookie-many | off | 168311 → 150948 | 138987 | 1073 | 46 | 2471 | 2972 | 6020 | 377 | 269 | 137 | 273 | 222 | 31 | 2676 | 423 | 1972 | 4626343 | 914600 |
| rung/react | on | 534750 → 487173 | 463406 | 1125 | 459 | 9183 | 7207 | 49527 | 1759 | 1517 | 200 | 578 | 724 | 44 | 8660 | 3491 | 34279 | 19252292 | 3886168 |
| rung/react | off | 315587 → 306332 | 302335 | 1124 | 566 | 5869 | 4748 | 14133 | 822 | 1273 | 199 | 380 | 364 | 46 | 4963 | 960 | 5928 | 10426588 | 2017712 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 22 | 0.70 | 2461 |
| opt:simplify | 86 | 0.99 | 1944 |
| opt:gvn | 45 | 1.00 | 683 |
| emit | 22 | 0.88 | 558 |
| legalize-mid | 30 | 1.64 | 305 |
| vectorize-loops | 30 | 0.97 | 270 |
| opt:licm | 31 | 0.70 | 178 |
| unroll-loops | 30 | 0.86 | 165 |
| fold-loads | 37 | 1.38 | 143 |
| opt:unswitch | 30 | 0.92 | 109 |
| hoist-v128-constants | 30 | 0.87 | 104 |
| dce | 37 | 0.97 | 104 |
| opt:sr | 30 | 1.50 | 75 |
| opt:tre | 34 | 0.95 | 31 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 0.87 | 1486 |
| opt:simplify | 67 | 1.16 | 1282 |
| opt:gvn | 37 | 0.90 | 417 |
| emit | 17 | 1.15 | 380 |
| legalize-mid | 23 | 1.10 | 215 |
| vectorize-loops | 23 | 0.84 | 195 |
| unroll-loops | 23 | 0.83 | 180 |
| opt:licm | 24 | 0.89 | 163 |
| hoist-v128-constants | 23 | 0.95 | 87 |
| fold-loads | 28 | 1.00 | 78 |
| dce | 28 | 1.00 | 72 |
| opt:sr | 23 | 2.10 | 64 |
| opt:unswitch | 23 | 1.07 | 61 |
| opt:tre | 26 | 0.81 | 23 |
| opt:idiom | 23 | 0.00 | 3 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.21 | 2410 |
| opt:simplify | 95 | 1.04 | 1523 |
| emit | 27 | 0.95 | 443 |
| opt:gvn | 51 | 0.89 | 417 |
| legalize-mid | 35 | 1.38 | 233 |
| vectorize-loops | 35 | 1.00 | 189 |
| unroll-loops | 35 | 0.89 | 188 |
| opt:licm | 36 | 0.91 | 144 |
| hoist-v128-constants | 35 | 1.30 | 113 |
| dce | 42 | 0.95 | 104 |
| fold-loads | 42 | 0.90 | 100 |
| opt:unswitch | 35 | 1.00 | 68 |
| opt:sr | 35 | 1.69 | 54 |
| opt:tre | 38 | 0.90 | 25 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 0.91 | 1399 |
| opt:simplify | 72 | 1.00 | 1044 |
| opt:gvn | 41 | 1.07 | 394 |
| emit | 20 | 1.13 | 322 |
| legalize-mid | 26 | 1.21 | 222 |
| vectorize-loops | 26 | 0.87 | 169 |
| unroll-loops | 26 | 0.90 | 156 |
| opt:licm | 27 | 0.70 | 122 |
| dce | 30 | 0.85 | 109 |
| hoist-v128-constants | 26 | 0.88 | 78 |
| opt:unswitch | 26 | 0.96 | 54 |
| opt:sr | 26 | 1.66 | 51 |
| fold-loads | 30 | 1.04 | 49 |
| opt:tre | 29 | 0.87 | 36 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 24 | 1.08 | 1963 |
| opt:simplify | 85 | 0.79 | 1179 |
| emit | 24 | 1.02 | 464 |
| opt:gvn | 46 | 0.92 | 391 |
| unroll-loops | 30 | 0.87 | 195 |
| legalize-mid | 30 | 1.21 | 182 |
| vectorize-loops | 30 | 1.02 | 182 |
| opt:licm | 31 | 1.14 | 128 |
| hoist-v128-constants | 30 | 1.08 | 106 |
| fold-loads | 36 | 1.09 | 93 |
| dce | 36 | 1.02 | 92 |
| opt:sr | 30 | 1.46 | 56 |
| opt:unswitch | 30 | 1.10 | 55 |
| opt:tre | 33 | 0.97 | 12 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 0.96 | 1353 |
| opt:simplify | 80 | 1.04 | 1045 |
| opt:gvn | 45 | 0.90 | 396 |
| emit | 23 | 1.18 | 281 |
| legalize-mid | 29 | 1.23 | 156 |
| vectorize-loops | 29 | 0.78 | 149 |
| opt:licm | 30 | 1.20 | 148 |
| unroll-loops | 29 | 0.99 | 141 |
| dce | 33 | 0.94 | 119 |
| hoist-v128-constants | 29 | 1.03 | 69 |
| opt:sr | 29 | 1.58 | 68 |
| opt:unswitch | 29 | 1.01 | 53 |
| fold-loads | 33 | 1.02 | 48 |
| opt:tre | 32 | 0.94 | 16 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 13 | 1.12 | 1024 |
| opt:simplify | 57 | 0.97 | 790 |
| opt:gvn | 29 | 1.04 | 281 |
| emit | 13 | 0.85 | 203 |
| vectorize-loops | 21 | 0.92 | 121 |
| unroll-loops | 21 | 0.92 | 113 |
| legalize-mid | 21 | 1.37 | 111 |
| opt:licm | 22 | 1.03 | 98 |
| fold-loads | 24 | 1.02 | 67 |
| opt:unswitch | 21 | 0.94 | 49 |
| dce | 24 | 1.07 | 49 |
| opt:sr | 21 | 1.62 | 43 |
| hoist-v128-constants | 21 | 0.85 | 38 |
| opt:tre | 23 | 0.82 | 8 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 0.89 | 907 |
| opt:simplify | 48 | 1.17 | 801 |
| opt:gvn | 25 | 1.01 | 288 |
| emit | 11 | 1.18 | 190 |
| vectorize-loops | 17 | 0.92 | 144 |
| opt:licm | 18 | 1.20 | 127 |
| legalize-mid | 17 | 1.17 | 126 |
| unroll-loops | 17 | 1.04 | 108 |
| fold-loads | 21 | 1.05 | 102 |
| opt:unswitch | 17 | 0.97 | 82 |
| opt:sr | 17 | 2.13 | 75 |
| dce | 21 | 0.97 | 55 |
| hoist-v128-constants | 17 | 1.16 | 47 |
| opt:tre | 19 | 0.97 | 23 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 44 | 1.38 | 15729 |
| opt:simplify | 136 | 1.06 | 3099 |
| legalize-mid | 56 | 1.36 | 1628 |
| emit | 44 | 1.15 | 1255 |
| opt:gvn | 78 | 0.94 | 797 |
| vectorize-loops | 56 | 0.90 | 310 |
| unroll-loops | 56 | 0.87 | 294 |
| dce | 61 | 0.99 | 221 |
| opt:licm | 57 | 0.97 | 213 |
| fold-loads | 61 | 1.05 | 204 |
| hoist-v128-constants | 56 | 0.77 | 158 |
| opt:unswitch | 56 | 0.81 | 111 |
| opt:sr | 56 | 1.18 | 98 |
| opt:tre | 60 | 0.99 | 32 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.36 | 11426 |
| opt:simplify | 102 | 0.95 | 1941 |
| legalize-mid | 39 | 1.57 | 1221 |
| emit | 33 | 1.19 | 1128 |
| opt:gvn | 60 | 0.72 | 681 |
| unroll-loops | 39 | 0.65 | 247 |
| opt:licm | 40 | 0.69 | 237 |
| vectorize-loops | 39 | 0.72 | 221 |
| dce | 47 | 0.84 | 190 |
| fold-loads | 47 | 1.20 | 173 |
| hoist-v128-constants | 39 | 0.92 | 135 |
| opt:unswitch | 39 | 0.43 | 80 |
| opt:sr | 39 | 0.70 | 77 |
| opt:tre | 43 | 0.93 | 18 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 118 | 1.39 | 12844 |
| opt:simplify | 292 | 1.03 | 3619 |
| emit | 118 | 0.98 | 1242 |
| opt:gvn | 148 | 0.93 | 1190 |
| legalize-mid | 130 | 1.30 | 1044 |
| unroll-loops | 130 | 0.92 | 682 |
| vectorize-loops | 130 | 0.93 | 628 |
| opt:sr | 130 | 0.80 | 370 |
| opt:licm | 131 | 0.95 | 309 |
| dce | 141 | 1.05 | 297 |
| hoist-v128-constants | 130 | 0.97 | 255 |
| fold-loads | 141 | 1.04 | 241 |
| opt:unswitch | 130 | 0.97 | 152 |
| opt:tre | 134 | 0.99 | 42 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 61 | 1.12 | 3815 |
| opt:simplify | 164 | 0.83 | 2153 |
| legalize-mid | 65 | 1.22 | 926 |
| emit | 61 | 0.89 | 695 |
| opt:gvn | 81 | 0.95 | 657 |
| unroll-loops | 65 | 0.76 | 264 |
| vectorize-loops | 65 | 0.79 | 249 |
| opt:licm | 66 | 0.73 | 241 |
| fold-loads | 82 | 0.91 | 183 |
| dce | 82 | 1.02 | 177 |
| hoist-v128-constants | 65 | 0.72 | 156 |
| opt:unswitch | 65 | 0.79 | 95 |
| opt:sr | 65 | 0.35 | 54 |
| opt:tre | 69 | 0.90 | 27 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 52 | 1.44 | 19724 |
| opt:simplify | 146 | 1.00 | 3063 |
| emit | 52 | 1.19 | 1584 |
| legalize-mid | 58 | 1.40 | 1183 |
| opt:gvn | 73 | 0.96 | 908 |
| unroll-loops | 58 | 0.90 | 462 |
| vectorize-loops | 58 | 0.91 | 411 |
| dce | 66 | 1.01 | 298 |
| fold-loads | 66 | 0.93 | 295 |
| opt:licm | 59 | 0.90 | 254 |
| hoist-v128-constants | 58 | 0.90 | 192 |
| opt:sr | 58 | 1.16 | 156 |
| opt:unswitch | 58 | 0.89 | 113 |
| opt:tre | 62 | 0.98 | 31 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.25 | 6335 |
| opt:simplify | 121 | 0.71 | 2447 |
| legalize-mid | 49 | 1.52 | 1379 |
| emit | 43 | 0.90 | 866 |
| opt:gvn | 63 | 0.82 | 864 |
| vectorize-loops | 49 | 0.58 | 338 |
| unroll-loops | 49 | 0.59 | 316 |
| opt:licm | 50 | 0.61 | 261 |
| dce | 54 | 0.82 | 256 |
| fold-loads | 54 | 0.92 | 197 |
| hoist-v128-constants | 49 | 0.69 | 175 |
| opt:sr | 49 | 0.78 | 124 |
| opt:unswitch | 49 | 0.61 | 107 |
| opt:tre | 52 | 0.80 | 24 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.38 | 12293 |
| opt:simplify | 98 | 0.97 | 2264 |
| emit | 29 | 1.13 | 946 |
| opt:gvn | 50 | 0.91 | 627 |
| legalize-mid | 36 | 1.36 | 602 |
| unroll-loops | 36 | 0.96 | 300 |
| vectorize-loops | 36 | 0.88 | 245 |
| opt:licm | 37 | 0.82 | 165 |
| dce | 44 | 0.94 | 154 |
| hoist-v128-constants | 36 | 0.84 | 141 |
| fold-loads | 44 | 1.07 | 135 |
| opt:sr | 36 | 1.30 | 112 |
| opt:unswitch | 36 | 0.86 | 76 |
| opt:tre | 39 | 0.96 | 40 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.31 | 3722 |
| opt:simplify | 81 | 0.92 | 1465 |
| emit | 25 | 1.31 | 582 |
| opt:gvn | 45 | 0.86 | 502 |
| legalize-mid | 30 | 1.44 | 431 |
| vectorize-loops | 30 | 0.69 | 187 |
| unroll-loops | 30 | 0.63 | 171 |
| opt:licm | 31 | 0.56 | 151 |
| hoist-v128-constants | 30 | 0.71 | 131 |
| dce | 36 | 0.92 | 113 |
| fold-loads | 36 | 1.19 | 113 |
| opt:unswitch | 30 | 0.62 | 72 |
| opt:sr | 30 | 0.81 | 68 |
| opt:tre | 34 | 0.95 | 15 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 36 | 1.30 | 11598 |
| opt:simplify | 109 | 0.99 | 2655 |
| emit | 36 | 1.15 | 1254 |
| legalize-mid | 42 | 1.32 | 898 |
| opt:gvn | 56 | 0.99 | 810 |
| unroll-loops | 42 | 1.00 | 363 |
| vectorize-loops | 42 | 0.91 | 330 |
| opt:licm | 43 | 1.00 | 295 |
| dce | 49 | 0.94 | 247 |
| fold-loads | 49 | 0.95 | 236 |
| opt:sr | 42 | 0.61 | 172 |
| hoist-v128-constants | 42 | 0.94 | 153 |
| opt:unswitch | 42 | 0.90 | 104 |
| opt:tre | 45 | 1.00 | 24 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 30 | 1.18 | 7765 |
| opt:simplify | 93 | 0.83 | 1979 |
| emit | 30 | 1.03 | 851 |
| legalize-mid | 36 | 1.45 | 702 |
| opt:gvn | 50 | 0.87 | 668 |
| vectorize-loops | 36 | 0.69 | 308 |
| unroll-loops | 36 | 0.69 | 295 |
| opt:licm | 37 | 0.85 | 265 |
| dce | 41 | 0.86 | 228 |
| fold-loads | 41 | 0.80 | 182 |
| hoist-v128-constants | 36 | 0.81 | 182 |
| opt:unswitch | 36 | 0.64 | 97 |
| opt:sr | 36 | 0.61 | 92 |
| opt:tre | 39 | 0.88 | 19 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.13 | 2137 |
| opt:simplify | 75 | 1.05 | 1815 |
| opt:gvn | 40 | 0.86 | 625 |
| emit | 20 | 1.05 | 415 |
| vectorize-loops | 26 | 0.77 | 284 |
| unroll-loops | 26 | 1.02 | 280 |
| legalize-mid | 26 | 1.10 | 272 |
| opt:licm | 27 | 1.02 | 197 |
| dce | 31 | 1.01 | 194 |
| hoist-v128-constants | 26 | 0.81 | 145 |
| opt:sr | 26 | 1.55 | 99 |
| opt:unswitch | 26 | 0.76 | 97 |
| fold-loads | 31 | 1.07 | 89 |
| opt:tre | 29 | 0.80 | 15 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.75 | 1972 |
| opt:simplify | 70 | 0.98 | 1633 |
| opt:gvn | 39 | 1.00 | 482 |
| emit | 19 | 0.73 | 370 |
| vectorize-loops | 25 | 0.69 | 257 |
| legalize-mid | 25 | 1.19 | 252 |
| unroll-loops | 25 | 0.98 | 208 |
| opt:licm | 26 | 1.08 | 178 |
| fold-loads | 29 | 0.99 | 138 |
| dce | 29 | 0.97 | 136 |
| hoist-v128-constants | 25 | 0.95 | 123 |
| opt:sr | 25 | 1.30 | 92 |
| opt:unswitch | 25 | 0.84 | 76 |
| opt:tre | 28 | 0.92 | 14 |
| opt:promote | 25 | -0.00 | 2 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 48 | 1.49 | 34278 |
| opt:simplify | 139 | 0.97 | 4425 |
| emit | 48 | 1.09 | 3277 |
| legalize-mid | 55 | 1.36 | 1398 |
| opt:gvn | 70 | 0.97 | 1176 |
| unroll-loops | 55 | 0.96 | 686 |
| vectorize-loops | 55 | 0.97 | 547 |
| dce | 62 | 1.01 | 477 |
| opt:licm | 56 | 0.97 | 406 |
| fold-loads | 62 | 0.99 | 358 |
| opt:sr | 55 | 1.10 | 228 |
| hoist-v128-constants | 55 | 0.89 | 176 |
| opt:unswitch | 55 | 0.89 | 162 |
| opt:tre | 59 | 0.96 | 36 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.22 | 5927 |
| opt:simplify | 115 | 0.68 | 2547 |
| legalize-mid | 47 | 1.64 | 1250 |
| emit | 41 | 0.93 | 872 |
| opt:gvn | 61 | 0.80 | 844 |
| vectorize-loops | 47 | 0.61 | 355 |
| unroll-loops | 47 | 0.61 | 341 |
| dce | 51 | 0.84 | 279 |
| opt:licm | 48 | 0.54 | 273 |
| fold-loads | 51 | 0.90 | 204 |
| hoist-v128-constants | 47 | 0.74 | 178 |
| opt:sr | 47 | 0.77 | 151 |
| opt:unswitch | 47 | 0.59 | 105 |
| opt:tre | 50 | 0.80 | 24 |

