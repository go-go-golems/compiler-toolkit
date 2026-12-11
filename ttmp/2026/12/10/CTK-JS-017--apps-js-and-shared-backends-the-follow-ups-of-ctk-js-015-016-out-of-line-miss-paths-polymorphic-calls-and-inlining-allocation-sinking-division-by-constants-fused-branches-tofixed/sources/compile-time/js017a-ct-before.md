# Compile time: js017a-ct-before

2026-12-11T00:11:16.835Z, uu (linux-x64), commit 3b0b671, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 198881 → 178079 | 162699 | 782 | 117 | 2864 | 3158 | 6959 | 378 | 288 | 111 | 282 | 170 | 67 | 3253 | 576 | 2201 | 5400578 | 1073000 |
| js/richards | off | 169286 → 152040 | 140087 | 784 | 63 | 1778 | 1941 | 3876 | 324 | 190 | 75 | 140 | 134 | 49 | 1617 | 364 | 1302 | 4657666 | 924952 |
| js/deltablue | on | 225367 → 203521 | 188327 | 884 | 119 | 2097 | 2269 | 6039 | 443 | 209 | 98 | 169 | 184 | 41 | 2953 | 507 | 1868 | 6211922 | 1245144 |
| js/deltablue | off | 177801 → 160483 | 150333 | 886 | 64 | 1606 | 1810 | 3576 | 340 | 186 | 72 | 144 | 139 | 47 | 1480 | 331 | 1169 | 4955945 | 986512 |
| js/navier-stokes | on | 202653 → 181488 | 163774 | 829 | 50 | 1834 | 1923 | 5474 | 397 | 171 | 78 | 156 | 160 | 48 | 2717 | 465 | 1673 | 5433988 | 1051712 |
| js/navier-stokes | off | 180725 → 162173 | 148559 | 828 | 45 | 1629 | 1811 | 3597 | 342 | 138 | 90 | 142 | 139 | 28 | 1453 | 343 | 1258 | 4930988 | 969208 |
| js/splay | on | 123180 → 106596 | 97462 | 1079 | 39 | 1567 | 1151 | 2424 | 228 | 82 | 59 | 113 | 113 | 13 | 984 | 198 | 860 | 3456328 | 711632 |
| js/splay | off | 103888 → 90734 | 83560 | 1086 | 47 | 1892 | 1270 | 2939 | 197 | 107 | 32 | 93 | 80 | 37 | 1626 | 221 | 740 | 2990043 | 616600 |
| js/crypto | on | 398684 → 369562 | 345570 | 1019 | 166 | 5171 | 3448 | 23427 | 1253 | 1311 | 113 | 242 | 243 | 23 | 3299 | 1164 | 17019 | 16495187 | 3521928 |
| js/crypto | off | 288599 → 270712 | 256742 | 1024 | 165 | 2855 | 2565 | 10534 | 926 | 1080 | 92 | 188 | 187 | 19 | 2361 | 807 | 5766 | 12506326 | 2632424 |
| js/acorn-parse | on | 682652 → 629639 | 599575 | 1950 | 674 | 7376 | 5123 | 26383 | 1563 | 1007 | 204 | 449 | 464 | 33 | 8637 | 1475 | 14091 | 21993488 | 4436872 |
| js/acorn-parse | off | 345745 → 337290 | 340033 | 1942 | 466 | 3966 | 2794 | 9621 | 861 | 651 | 119 | 220 | 247 | 24 | 4825 | 685 | 2839 | 12659939 | 2523248 |
| js/react-ssr | on | 550274 → 501761 | 477761 | 1659 | 475 | 5441 | 4149 | 26894 | 1545 | 999 | 171 | 342 | 348 | 23 | 4365 | 2574 | 18055 | 19746807 | 3981624 |
| js/react-ssr | off | 323236 → 314984 | 311506 | 1668 | 434 | 3004 | 2531 | 8363 | 817 | 737 | 129 | 200 | 200 | 20 | 2695 | 615 | 3755 | 10708122 | 2068112 |
| js/semver-many | on | 309516 → 282003 | 263151 | 1393 | 113 | 3682 | 3693 | 13525 | 891 | 527 | 125 | 210 | 215 | 38 | 2539 | 2628 | 7233 | 11833978 | 2398416 |
| js/semver-many | off | 220524 → 203985 | 194025 | 1392 | 95 | 1928 | 1933 | 7928 | 603 | 382 | 82 | 155 | 150 | 29 | 1789 | 569 | 4762 | 8346500 | 1681016 |
| js/picomatch-many | on | 344687 → 315583 | 296256 | 1174 | 135 | 3621 | 3063 | 13902 | 919 | 514 | 133 | 242 | 239 | 21 | 2807 | 866 | 9066 | 12118921 | 2422488 |
| js/picomatch-many | off | 234769 → 228580 | 219487 | 1173 | 134 | 2178 | 2182 | 6028 | 552 | 412 | 104 | 169 | 167 | 54 | 2044 | 488 | 2581 | 7522858 | 1442872 |
| js/cookie-many | on | 181779 → 160973 | 147458 | 1019 | 43 | 1583 | 2521 | 3798 | 345 | 140 | 90 | 137 | 138 | 16 | 1547 | 354 | 1370 | 4913494 | 972616 |
| js/cookie-many | off | 168311 → 150948 | 138987 | 1037 | 31 | 1506 | 1646 | 3245 | 323 | 140 | 70 | 130 | 127 | 17 | 1369 | 291 | 1094 | 4626343 | 914600 |
| rung/react | on | 534750 → 487173 | 463406 | 1113 | 292 | 6419 | 4005 | 26072 | 1484 | 1011 | 157 | 336 | 343 | 23 | 4130 | 1383 | 18674 | 19252292 | 3886168 |
| rung/react | off | 315587 → 306332 | 302335 | 1104 | 269 | 2948 | 2496 | 8347 | 784 | 740 | 115 | 192 | 195 | 21 | 2751 | 623 | 3696 | 10426588 | 2017712 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 22 | 0.80 | 2200 |
| opt:simplify | 86 | 1.00 | 1707 |
| opt:gvn | 45 | 1.13 | 603 |
| emit | 22 | 0.88 | 512 |
| legalize-mid | 30 | 1.68 | 280 |
| vectorize-loops | 30 | 1.02 | 272 |
| opt:licm | 31 | 0.84 | 232 |
| unroll-loops | 30 | 0.90 | 160 |
| fold-loads | 37 | 1.54 | 124 |
| hoist-v128-constants | 30 | 0.71 | 102 |
| opt:unswitch | 30 | 0.96 | 91 |
| opt:sr | 30 | 1.59 | 83 |
| dce | 37 | 0.93 | 82 |
| opt:tre | 34 | 0.97 | 22 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 0.81 | 1300 |
| opt:simplify | 67 | 1.02 | 1015 |
| opt:gvn | 37 | 0.97 | 349 |
| emit | 17 | 1.14 | 321 |
| legalize-mid | 23 | 1.00 | 184 |
| vectorize-loops | 23 | 0.85 | 133 |
| unroll-loops | 23 | 1.00 | 127 |
| opt:licm | 24 | 0.90 | 92 |
| hoist-v128-constants | 23 | 1.55 | 68 |
| fold-loads | 28 | 1.03 | 67 |
| dce | 28 | 0.96 | 59 |
| opt:sr | 23 | 2.01 | 51 |
| opt:unswitch | 23 | 1.02 | 42 |
| opt:tre | 26 | 0.82 | 34 |
| opt:idiom | 23 | 0.00 | 1 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.08 | 1868 |
| opt:simplify | 95 | 0.97 | 1187 |
| emit | 27 | 1.06 | 451 |
| opt:gvn | 51 | 0.97 | 389 |
| legalize-mid | 35 | 1.15 | 201 |
| unroll-loops | 35 | 0.93 | 166 |
| vectorize-loops | 35 | 0.89 | 160 |
| opt:licm | 36 | 0.93 | 113 |
| dce | 42 | 0.99 | 86 |
| fold-loads | 42 | 1.18 | 80 |
| opt:unswitch | 35 | 0.97 | 68 |
| hoist-v128-constants | 35 | 0.94 | 67 |
| opt:sr | 35 | 1.57 | 51 |
| opt:tre | 38 | 0.89 | 36 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 0.98 | 1168 |
| opt:simplify | 72 | 1.14 | 856 |
| opt:gvn | 41 | 0.95 | 352 |
| emit | 20 | 0.70 | 276 |
| legalize-mid | 26 | 1.37 | 180 |
| vectorize-loops | 26 | 0.87 | 137 |
| unroll-loops | 26 | 0.78 | 131 |
| opt:licm | 27 | 0.77 | 96 |
| dce | 30 | 0.97 | 91 |
| fold-loads | 30 | 1.02 | 74 |
| hoist-v128-constants | 26 | 0.92 | 65 |
| opt:unswitch | 26 | 0.94 | 47 |
| opt:sr | 26 | 1.61 | 43 |
| opt:tre | 29 | 0.94 | 38 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 24 | 1.14 | 1672 |
| opt:simplify | 85 | 0.93 | 1036 |
| emit | 24 | 1.17 | 412 |
| opt:gvn | 46 | 0.92 | 351 |
| legalize-mid | 30 | 1.45 | 164 |
| unroll-loops | 30 | 1.10 | 152 |
| vectorize-loops | 30 | 0.85 | 149 |
| opt:licm | 31 | 1.15 | 113 |
| dce | 36 | 1.00 | 92 |
| fold-loads | 36 | 1.20 | 84 |
| hoist-v128-constants | 30 | 1.05 | 71 |
| opt:sr | 30 | 1.41 | 55 |
| opt:unswitch | 30 | 1.10 | 52 |
| opt:tre | 33 | 0.98 | 12 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 0.93 | 1258 |
| opt:simplify | 80 | 0.92 | 893 |
| opt:gvn | 45 | 0.95 | 354 |
| emit | 23 | 1.07 | 291 |
| opt:licm | 30 | 1.04 | 138 |
| vectorize-loops | 29 | 0.97 | 133 |
| unroll-loops | 29 | 0.88 | 133 |
| legalize-mid | 29 | 1.17 | 131 |
| dce | 33 | 1.32 | 116 |
| hoist-v128-constants | 29 | 0.97 | 84 |
| fold-loads | 33 | 1.01 | 69 |
| opt:sr | 29 | 1.56 | 54 |
| opt:unswitch | 29 | 1.05 | 47 |
| opt:tre | 32 | 0.96 | 15 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 13 | 1.03 | 859 |
| opt:simplify | 57 | 1.01 | 575 |
| opt:gvn | 29 | 0.97 | 204 |
| emit | 13 | 0.78 | 160 |
| vectorize-loops | 21 | 0.87 | 108 |
| unroll-loops | 21 | 0.87 | 104 |
| legalize-mid | 21 | 1.33 | 78 |
| opt:licm | 22 | 0.89 | 67 |
| fold-loads | 24 | 0.95 | 65 |
| hoist-v128-constants | 21 | 0.91 | 54 |
| dce | 24 | 0.91 | 43 |
| opt:sr | 21 | 1.51 | 39 |
| opt:unswitch | 21 | 1.28 | 34 |
| opt:tre | 23 | 0.91 | 8 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 0.66 | 740 |
| opt:simplify | 48 | 0.96 | 639 |
| dce | 21 | 1.42 | 561 |
| opt:gvn | 25 | 0.82 | 202 |
| emit | 11 | 0.96 | 191 |
| fold-loads | 21 | 0.99 | 163 |
| opt:licm | 18 | 1.00 | 127 |
| legalize-mid | 17 | 1.28 | 103 |
| vectorize-loops | 17 | 0.86 | 88 |
| unroll-loops | 17 | 1.02 | 76 |
| opt:sr | 17 | 2.16 | 40 |
| opt:unswitch | 17 | 1.34 | 29 |
| hoist-v128-constants | 17 | 0.93 | 27 |
| opt:tre | 19 | 0.90 | 22 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 44 | 1.47 | 17018 |
| opt:simplify | 136 | 1.05 | 2122 |
| legalize-mid | 56 | 1.42 | 1298 |
| emit | 44 | 1.16 | 1057 |
| opt:gvn | 78 | 0.87 | 574 |
| unroll-loops | 56 | 0.88 | 229 |
| vectorize-loops | 56 | 0.89 | 223 |
| fold-loads | 61 | 1.06 | 169 |
| opt:licm | 57 | 0.90 | 165 |
| dce | 61 | 0.91 | 149 |
| hoist-v128-constants | 56 | 0.89 | 100 |
| opt:unswitch | 56 | 0.92 | 84 |
| opt:sr | 56 | 1.07 | 63 |
| opt:tre | 60 | 0.98 | 21 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.36 | 5765 |
| opt:simplify | 102 | 1.06 | 1461 |
| legalize-mid | 39 | 1.58 | 1071 |
| emit | 33 | 1.11 | 726 |
| opt:gvn | 60 | 0.85 | 485 |
| vectorize-loops | 39 | 0.74 | 177 |
| unroll-loops | 39 | 0.76 | 176 |
| opt:licm | 40 | 0.75 | 149 |
| fold-loads | 47 | 1.18 | 129 |
| dce | 47 | 0.94 | 94 |
| hoist-v128-constants | 39 | 0.76 | 82 |
| opt:unswitch | 39 | 0.57 | 49 |
| opt:sr | 39 | 0.79 | 44 |
| opt:tre | 43 | 0.94 | 16 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 118 | 1.43 | 14089 |
| opt:simplify | 292 | 1.02 | 2806 |
| emit | 118 | 1.06 | 1254 |
| legalize-mid | 130 | 1.29 | 956 |
| opt:gvn | 148 | 0.93 | 929 |
| unroll-loops | 130 | 0.93 | 442 |
| vectorize-loops | 130 | 0.92 | 428 |
| opt:sr | 130 | 0.76 | 284 |
| opt:licm | 131 | 0.92 | 264 |
| dce | 141 | 0.94 | 263 |
| fold-loads | 141 | 0.99 | 213 |
| hoist-v128-constants | 130 | 0.93 | 184 |
| opt:unswitch | 130 | 0.94 | 132 |
| opt:tre | 134 | 0.97 | 35 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 61 | 1.11 | 2836 |
| opt:simplify | 164 | 0.79 | 1407 |
| legalize-mid | 65 | 1.41 | 639 |
| emit | 61 | 1.06 | 555 |
| opt:gvn | 81 | 0.88 | 529 |
| unroll-loops | 65 | 0.81 | 232 |
| vectorize-loops | 65 | 0.78 | 206 |
| opt:licm | 66 | 0.63 | 138 |
| dce | 82 | 0.98 | 132 |
| fold-loads | 82 | 0.96 | 110 |
| hoist-v128-constants | 65 | 0.79 | 107 |
| opt:sr | 65 | 0.28 | 69 |
| opt:unswitch | 65 | 0.71 | 64 |
| opt:tre | 69 | 0.93 | 19 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 52 | 1.44 | 18054 |
| opt:simplify | 146 | 0.98 | 2466 |
| emit | 52 | 1.21 | 2415 |
| legalize-mid | 58 | 1.31 | 982 |
| opt:gvn | 73 | 0.93 | 738 |
| unroll-loops | 58 | 0.92 | 330 |
| vectorize-loops | 58 | 0.92 | 325 |
| opt:licm | 59 | 0.91 | 213 |
| dce | 66 | 0.99 | 199 |
| hoist-v128-constants | 58 | 0.93 | 154 |
| fold-loads | 66 | 0.99 | 135 |
| opt:sr | 58 | 1.13 | 114 |
| opt:unswitch | 58 | 0.89 | 88 |
| opt:tre | 62 | 0.99 | 29 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.24 | 3754 |
| opt:simplify | 121 | 0.73 | 1310 |
| legalize-mid | 49 | 1.55 | 632 |
| emit | 43 | 0.87 | 539 |
| opt:gvn | 63 | 0.83 | 503 |
| unroll-loops | 49 | 0.71 | 189 |
| vectorize-loops | 49 | 0.67 | 189 |
| opt:licm | 50 | 0.66 | 138 |
| dce | 54 | 0.91 | 125 |
| hoist-v128-constants | 49 | 0.72 | 118 |
| fold-loads | 54 | 0.96 | 111 |
| opt:sr | 49 | 0.75 | 63 |
| opt:unswitch | 49 | 0.57 | 57 |
| opt:tre | 52 | 0.88 | 17 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.31 | 7232 |
| emit | 29 | 1.38 | 2533 |
| opt:simplify | 98 | 1.00 | 2267 |
| legalize-mid | 36 | 1.31 | 516 |
| opt:gvn | 50 | 0.92 | 464 |
| unroll-loops | 36 | 0.92 | 202 |
| vectorize-loops | 36 | 0.87 | 199 |
| opt:licm | 37 | 0.79 | 120 |
| hoist-v128-constants | 36 | 0.87 | 114 |
| dce | 44 | 0.98 | 107 |
| fold-loads | 44 | 0.98 | 98 |
| opt:sr | 36 | 1.28 | 63 |
| opt:unswitch | 36 | 0.97 | 59 |
| opt:tre | 39 | 0.99 | 38 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.39 | 4762 |
| opt:simplify | 81 | 0.78 | 984 |
| emit | 25 | 1.28 | 514 |
| opt:gvn | 45 | 0.87 | 401 |
| legalize-mid | 30 | 1.24 | 374 |
| vectorize-loops | 30 | 0.70 | 146 |
| unroll-loops | 30 | 0.73 | 140 |
| opt:licm | 31 | 0.57 | 113 |
| fold-loads | 36 | 1.02 | 81 |
| hoist-v128-constants | 30 | 0.76 | 74 |
| dce | 36 | 0.93 | 74 |
| opt:unswitch | 30 | 0.52 | 61 |
| opt:sr | 30 | 0.75 | 53 |
| opt:tre | 34 | 0.94 | 13 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 36 | 1.35 | 9066 |
| opt:simplify | 109 | 0.98 | 1688 |
| emit | 36 | 1.19 | 781 |
| opt:gvn | 56 | 0.96 | 548 |
| legalize-mid | 42 | 1.37 | 502 |
| vectorize-loops | 42 | 0.92 | 231 |
| unroll-loops | 42 | 0.90 | 228 |
| opt:licm | 43 | 0.99 | 215 |
| hoist-v128-constants | 42 | 0.90 | 122 |
| opt:sr | 42 | 0.68 | 120 |
| dce | 49 | 0.98 | 119 |
| fold-loads | 49 | 1.06 | 99 |
| opt:unswitch | 42 | 0.94 | 73 |
| opt:tre | 45 | 0.97 | 20 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 30 | 1.02 | 2580 |
| opt:simplify | 93 | 0.88 | 1130 |
| emit | 30 | 0.92 | 424 |
| opt:gvn | 50 | 0.90 | 407 |
| legalize-mid | 36 | 1.49 | 403 |
| opt:licm | 37 | 0.91 | 166 |
| vectorize-loops | 36 | 0.80 | 159 |
| unroll-loops | 36 | 0.78 | 157 |
| dce | 41 | 1.07 | 104 |
| hoist-v128-constants | 36 | 0.71 | 93 |
| fold-loads | 41 | 0.97 | 91 |
| opt:sr | 36 | 0.75 | 55 |
| opt:unswitch | 36 | 0.83 | 48 |
| opt:tre | 39 | 0.95 | 14 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 75 | 1.17 | 1444 |
| allocate | 20 | 0.98 | 1369 |
| opt:gvn | 40 | 0.94 | 336 |
| emit | 20 | 1.29 | 308 |
| legalize-mid | 26 | 1.18 | 133 |
| unroll-loops | 26 | 0.91 | 131 |
| vectorize-loops | 26 | 0.88 | 130 |
| opt:licm | 27 | 0.92 | 96 |
| hoist-v128-constants | 26 | 0.96 | 74 |
| fold-loads | 31 | 0.99 | 71 |
| dce | 31 | 0.95 | 63 |
| opt:sr | 26 | 1.62 | 49 |
| opt:unswitch | 26 | 0.96 | 49 |
| opt:tre | 29 | 1.01 | 48 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.66 | 1094 |
| opt:simplify | 70 | 1.01 | 928 |
| opt:gvn | 39 | 0.96 | 302 |
| emit | 19 | 0.85 | 238 |
| legalize-mid | 25 | 1.19 | 133 |
| vectorize-loops | 25 | 0.91 | 123 |
| unroll-loops | 25 | 0.95 | 121 |
| opt:licm | 26 | 1.10 | 92 |
| fold-loads | 29 | 0.96 | 70 |
| hoist-v128-constants | 25 | 0.92 | 64 |
| dce | 29 | 0.94 | 59 |
| opt:sr | 25 | 1.39 | 45 |
| opt:unswitch | 25 | 1.02 | 37 |
| opt:tre | 28 | 0.94 | 10 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 48 | 1.47 | 18674 |
| opt:simplify | 139 | 0.96 | 2361 |
| emit | 48 | 1.12 | 1230 |
| legalize-mid | 55 | 1.37 | 946 |
| opt:gvn | 70 | 0.94 | 717 |
| unroll-loops | 55 | 0.88 | 323 |
| vectorize-loops | 55 | 0.90 | 317 |
| opt:licm | 56 | 0.90 | 214 |
| dce | 62 | 0.98 | 184 |
| hoist-v128-constants | 55 | 0.89 | 140 |
| fold-loads | 62 | 0.98 | 123 |
| opt:sr | 55 | 1.10 | 122 |
| opt:unswitch | 55 | 0.82 | 104 |
| opt:tre | 59 | 0.98 | 28 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.25 | 3695 |
| opt:simplify | 115 | 0.77 | 1227 |
| legalize-mid | 47 | 1.66 | 728 |
| emit | 41 | 0.92 | 535 |
| opt:gvn | 61 | 0.88 | 483 |
| unroll-loops | 47 | 0.68 | 184 |
| vectorize-loops | 47 | 0.71 | 181 |
| opt:licm | 48 | 0.65 | 139 |
| dce | 51 | 0.98 | 130 |
| hoist-v128-constants | 47 | 0.78 | 104 |
| fold-loads | 51 | 1.03 | 99 |
| opt:sr | 47 | 0.73 | 62 |
| opt:unswitch | 47 | 0.61 | 56 |
| opt:tre | 50 | 0.89 | 17 |

