# Compile time: js017i-ct-after

2026-12-11T22:22:47.314Z, uu (linux-x64), commit d302197+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 185353 → 166586 | 150370 | 801 | 136 | 4407 | 4849 | 9141 | 362 | 336 | 142 | 419 | 284 | 130 | 140 | 3655 | 859 | 3159 | 4976914 | 974696 |
| js/richards | off | 156669 → 141567 | 128916 | 799 | 81 | 2848 | 3459 | 9030 | 301 | 223 | 160 | 260 | 272 | 108 | 146 | 2766 | 878 | 4202 | 4272828 | 843032 |
| js/deltablue | on | 208524 → 188838 | 172857 | 901 | 128 | 4370 | 3767 | 7586 | 386 | 237 | 158 | 385 | 397 | 64 | 171 | 2906 | 704 | 2549 | 5673038 | 1122264 |
| js/deltablue | off | 162253 → 148240 | 137288 | 888 | 99 | 3336 | 2801 | 5688 | 311 | 234 | 140 | 256 | 251 | 30 | 115 | 2370 | 503 | 1774 | 4492012 | 888208 |
| js/navier-stokes | on | 188638 → 169527 | 150815 | 839 | 94 | 3344 | 2910 | 6643 | 350 | 211 | 145 | 345 | 310 | 82 | 113 | 2554 | 568 | 2303 | 4997367 | 953408 |
| js/navier-stokes | off | 166777 → 150251 | 135969 | 835 | 55 | 3027 | 2518 | 5601 | 323 | 185 | 109 | 235 | 254 | 64 | 106 | 2423 | 422 | 1786 | 4502267 | 875000 |
| js/splay | on | 114787 → 100279 | 90245 | 1270 | 63 | 2877 | 2392 | 4149 | 214 | 139 | 85 | 176 | 167 | 35 | 61 | 1665 | 394 | 1415 | 3200913 | 654288 |
| js/splay | off | 95638 → 84382 | 76536 | 1233 | 59 | 2958 | 1797 | 3288 | 184 | 90 | 56 | 125 | 125 | 19 | 45 | 1373 | 302 | 1146 | 2741749 | 563352 |
| js/crypto | on | 331117 → 304198 | 279407 | 1031 | 216 | 8808 | 4471 | 25715 | 953 | 674 | 176 | 353 | 365 | 96 | 182 | 6589 | 1072 | 16185 | 11993903 | 2420104 |
| js/crypto | off | 205499 → 189842 | 175637 | 1031 | 173 | 3214 | 2351 | 8589 | 437 | 250 | 114 | 235 | 226 | 35 | 79 | 4178 | 519 | 2936 | 6047614 | 1174248 |
| js/acorn-parse | on | 619237 → 569019 | 540889 | 1975 | 659 | 7885 | 8838 | 27476 | 1362 | 936 | 266 | 585 | 561 | 44 | 228 | 6497 | 1653 | 16685 | 19707077 | 3920776 |
| js/acorn-parse | off | 261832 → 256675 | 263362 | 2001 | 879 | 4688 | 3301 | 8733 | 619 | 312 | 1523 | 251 | 261 | 56 | 105 | 3094 | 729 | 2387 | 9785471 | 2019440 |
| js/react-ssr | on | 473209 → 427848 | 405011 | 1696 | 590 | 6863 | 6176 | 25796 | 1265 | 680 | 194 | 401 | 399 | 31 | 153 | 4990 | 1289 | 17642 | 15784798 | 3060024 |
| js/react-ssr | off | 228195 → 227025 | 226834 | 1680 | 517 | 4419 | 2683 | 7375 | 507 | 329 | 151 | 222 | 255 | 25 | 98 | 2577 | 633 | 3070 | 7107952 | 1359504 |
| js/semver-many | on | 275850 → 250653 | 231564 | 1409 | 154 | 4719 | 3797 | 12655 | 739 | 411 | 173 | 263 | 254 | 45 | 160 | 2842 | 783 | 7713 | 9883105 | 1968336 |
| js/semver-many | off | 170589 → 156058 | 146334 | 1411 | 120 | 3042 | 2054 | 4638 | 329 | 124 | 104 | 147 | 162 | 32 | 60 | 1950 | 411 | 1637 | 4774880 | 939640 |
| js/picomatch-many | on | 307988 → 281883 | 262678 | 1202 | 194 | 4892 | 3476 | 14827 | 764 | 403 | 128 | 250 | 269 | 35 | 93 | 4717 | 932 | 7987 | 10393289 | 2037464 |
| js/picomatch-many | off | 181956 → 179735 | 172534 | 1179 | 146 | 3379 | 2298 | 5219 | 390 | 174 | 112 | 193 | 179 | 60 | 59 | 1902 | 443 | 2086 | 5508896 | 1070136 |
| js/cookie-many | on | 168475 → 149741 | 135584 | 1025 | 58 | 1688 | 1984 | 4076 | 312 | 110 | 89 | 159 | 147 | 23 | 56 | 1630 | 362 | 1493 | 4512365 | 882504 |
| js/cookie-many | off | 154682 → 139616 | 127219 | 1032 | 60 | 1727 | 1856 | 3519 | 283 | 109 | 78 | 136 | 149 | 19 | 50 | 1548 | 322 | 1101 | 4221332 | 828584 |
| rung/react | on | 460031 → 415433 | 392884 | 1122 | 320 | 7421 | 5357 | 33080 | 1258 | 783 | 245 | 471 | 443 | 45 | 181 | 5579 | 2318 | 22992 | 15378353 | 2985048 |
| rung/react | off | 223630 → 220078 | 219204 | 1106 | 356 | 3995 | 4706 | 7884 | 510 | 365 | 160 | 244 | 292 | 32 | 99 | 2925 | 668 | 3089 | 6903580 | 1321392 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.43 | 3158 |
| opt:simplify | 75 | 0.89 | 2676 |
| opt:gvn | 39 | 1.22 | 882 |
| emit | 14 | 0.90 | 776 |
| vectorize-loops | 25 | 0.94 | 402 |
| opt:licm | 26 | 0.79 | 345 |
| legalize-mid | 25 | 1.39 | 319 |
| unroll-loops | 25 | 0.65 | 266 |
| fold-loads | 35 | 1.19 | 197 |
| dce | 34 | 0.97 | 169 |
| opt:unswitch | 25 | 0.99 | 149 |
| hoist-v128-constants | 25 | 0.90 | 127 |
| split-branches | 25 | 1.00 | 122 |
| opt:sr | 25 | 1.85 | 90 |
| opt:tre | 31 | 0.70 | 45 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 1.24 | 4201 |
| opt:simplify | 56 | 1.11 | 1780 |
| emit | 9 | 0.43 | 805 |
| opt:gvn | 32 | 1.06 | 534 |
| unroll-loops | 18 | 0.88 | 250 |
| vectorize-loops | 18 | 1.00 | 244 |
| legalize-mid | 18 | 1.04 | 208 |
| opt:licm | 19 | 0.86 | 203 |
| hoist-v128-constants | 18 | 1.03 | 145 |
| split-branches | 18 | 1.15 | 130 |
| dce | 24 | 1.10 | 129 |
| fold-loads | 25 | 0.82 | 127 |
| opt:unswitch | 18 | 1.00 | 89 |
| opt:sr | 18 | 2.12 | 81 |
| opt:tre | 24 | 0.78 | 32 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 1.29 | 2548 |
| opt:simplify | 82 | 0.95 | 2100 |
| emit | 19 | 0.98 | 605 |
| opt:gvn | 45 | 1.03 | 597 |
| unroll-loops | 29 | 0.91 | 375 |
| vectorize-loops | 29 | 0.98 | 364 |
| opt:licm | 30 | 0.96 | 232 |
| legalize-mid | 29 | 0.96 | 221 |
| hoist-v128-constants | 29 | 0.85 | 144 |
| split-branches | 29 | 1.07 | 140 |
| dce | 37 | 1.04 | 134 |
| fold-loads | 38 | 1.07 | 111 |
| opt:unswitch | 29 | 1.11 | 91 |
| opt:sr | 29 | 1.65 | 80 |
| opt:tre | 35 | 0.82 | 77 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 0.97 | 1773 |
| opt:simplify | 56 | 1.02 | 1387 |
| opt:gvn | 33 | 1.21 | 522 |
| emit | 10 | 0.82 | 442 |
| vectorize-loops | 18 | 0.94 | 241 |
| unroll-loops | 18 | 0.92 | 237 |
| legalize-mid | 18 | 1.39 | 219 |
| opt:licm | 19 | 1.29 | 182 |
| dce | 25 | 1.01 | 163 |
| hoist-v128-constants | 18 | 0.84 | 125 |
| opt:unswitch | 18 | 1.13 | 113 |
| fold-loads | 26 | 0.93 | 110 |
| split-branches | 18 | 0.86 | 91 |
| opt:sr | 18 | 2.24 | 69 |
| opt:tre | 25 | 1.03 | 14 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.25 | 2286 |
| opt:simplify | 73 | 0.78 | 1493 |
| emit | 16 | 1.04 | 525 |
| opt:gvn | 41 | 0.95 | 524 |
| vectorize-loops | 25 | 1.07 | 326 |
| unroll-loops | 25 | 0.91 | 293 |
| legalize-mid | 25 | 1.22 | 198 |
| opt:licm | 26 | 1.30 | 172 |
| dce | 32 | 0.87 | 133 |
| hoist-v128-constants | 25 | 0.95 | 131 |
| split-branches | 25 | 0.98 | 96 |
| opt:unswitch | 25 | 1.08 | 94 |
| opt:sr | 25 | 1.17 | 77 |
| fold-loads | 33 | 0.89 | 65 |
| opt:tre | 31 | 0.89 | 17 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.18 | 1785 |
| opt:simplify | 67 | 0.95 | 1252 |
| opt:gvn | 40 | 0.95 | 504 |
| emit | 14 | 1.06 | 371 |
| unroll-loops | 24 | 0.93 | 240 |
| vectorize-loops | 24 | 1.06 | 222 |
| legalize-mid | 24 | 1.30 | 172 |
| opt:licm | 25 | 1.24 | 171 |
| dce | 30 | 0.78 | 138 |
| hoist-v128-constants | 24 | 1.05 | 97 |
| split-branches | 24 | 0.91 | 93 |
| opt:unswitch | 24 | 1.06 | 77 |
| opt:sr | 24 | 1.53 | 71 |
| fold-loads | 31 | 0.99 | 69 |
| opt:tre | 30 | 0.98 | 24 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 1.60 | 1414 |
| opt:simplify | 51 | 1.02 | 1196 |
| opt:gvn | 27 | 0.91 | 451 |
| emit | 9 | 1.28 | 343 |
| vectorize-loops | 18 | 0.96 | 167 |
| unroll-loops | 18 | 0.85 | 157 |
| legalize-mid | 18 | 1.52 | 130 |
| opt:licm | 19 | 1.01 | 124 |
| opt:sr | 18 | 2.07 | 103 |
| fold-loads | 24 | 0.91 | 81 |
| dce | 23 | 0.92 | 77 |
| hoist-v128-constants | 18 | 0.81 | 74 |
| opt:unswitch | 18 | 1.04 | 61 |
| split-branches | 18 | 1.06 | 52 |
| opt:tre | 23 | 1.53 | 40 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 6 | 1.27 | 1146 |
| opt:simplify | 39 | 1.15 | 983 |
| opt:gvn | 22 | 0.87 | 296 |
| emit | 6 | 1.48 | 261 |
| opt:licm | 14 | 0.79 | 119 |
| vectorize-loops | 13 | 0.98 | 118 |
| unroll-loops | 13 | 1.05 | 118 |
| legalize-mid | 13 | 1.02 | 77 |
| dce | 19 | 0.95 | 72 |
| opt:sr | 13 | 2.41 | 60 |
| fold-loads | 20 | 1.03 | 51 |
| hoist-v128-constants | 13 | 1.15 | 50 |
| opt:unswitch | 13 | 1.08 | 39 |
| split-branches | 13 | 1.09 | 38 |
| opt:tre | 18 | 1.11 | 23 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 34 | 1.58 | 16184 |
| opt:simplify | 122 | 1.02 | 2641 |
| emit | 34 | 1.06 | 948 |
| opt:gvn | 71 | 0.86 | 764 |
| legalize-mid | 47 | 1.38 | 609 |
| unroll-loops | 47 | 0.86 | 345 |
| vectorize-loops | 47 | 0.91 | 335 |
| opt:licm | 48 | 0.91 | 256 |
| dce | 58 | 0.98 | 222 |
| hoist-v128-constants | 47 | 0.84 | 159 |
| split-branches | 47 | 0.89 | 159 |
| fold-loads | 59 | 1.12 | 145 |
| opt:unswitch | 48 | 0.84 | 101 |
| opt:sr | 48 | 1.11 | 93 |
| opt:tre | 56 | 0.95 | 28 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.62 | 2935 |
| opt:simplify | 84 | 0.99 | 1188 |
| opt:gvn | 52 | 0.87 | 474 |
| emit | 20 | 1.02 | 449 |
| legalize-mid | 32 | 1.41 | 239 |
| vectorize-loops | 32 | 0.77 | 222 |
| unroll-loops | 32 | 0.83 | 211 |
| opt:licm | 33 | 1.04 | 149 |
| dce | 38 | 0.90 | 105 |
| hoist-v128-constants | 32 | 0.77 | 103 |
| fold-loads | 39 | 0.98 | 84 |
| opt:unswitch | 32 | 0.91 | 81 |
| split-branches | 32 | 0.70 | 70 |
| opt:sr | 32 | 1.17 | 60 |
| opt:tre | 38 | 0.87 | 13 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 107 | 1.61 | 16683 |
| opt:simplify | 277 | 1.09 | 5683 |
| emit | 107 | 1.05 | 1434 |
| opt:gvn | 141 | 0.93 | 1096 |
| legalize-mid | 123 | 1.35 | 903 |
| vectorize-loops | 123 | 0.91 | 557 |
| unroll-loops | 123 | 0.98 | 533 |
| opt:sr | 123 | 0.87 | 354 |
| opt:licm | 124 | 0.93 | 335 |
| dce | 137 | 1.04 | 314 |
| hoist-v128-constants | 123 | 0.97 | 241 |
| fold-loads | 138 | 0.95 | 207 |
| split-branches | 123 | 0.92 | 187 |
| opt:unswitch | 123 | 0.99 | 150 |
| opt:tre | 130 | 0.97 | 77 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.20 | 2386 |
| opt:simplify | 122 | 0.93 | 1539 |
| hoist-v128-constants | 45 | 1.66 | 1216 |
| opt:gvn | 60 | 1.03 | 598 |
| emit | 41 | 1.08 | 597 |
| legalize-mid | 45 | 0.97 | 295 |
| unroll-loops | 45 | 1.01 | 246 |
| opt:licm | 46 | 0.90 | 242 |
| vectorize-loops | 45 | 1.05 | 236 |
| dce | 60 | 1.06 | 128 |
| fold-loads | 61 | 0.94 | 116 |
| split-branches | 45 | 0.92 | 91 |
| opt:unswitch | 45 | 1.04 | 85 |
| opt:sr | 45 | 0.65 | 50 |
| opt:tre | 52 | 1.55 | 39 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 40 | 1.44 | 17638 |
| opt:simplify | 128 | 0.98 | 4372 |
| emit | 40 | 1.12 | 1136 |
| opt:gvn | 64 | 0.94 | 704 |
| legalize-mid | 50 | 1.35 | 661 |
| vectorize-loops | 50 | 0.92 | 381 |
| unroll-loops | 50 | 0.95 | 378 |
| dce | 61 | 0.94 | 274 |
| opt:licm | 51 | 0.93 | 231 |
| hoist-v128-constants | 50 | 0.94 | 175 |
| fold-loads | 62 | 0.98 | 150 |
| opt:sr | 50 | 1.22 | 127 |
| split-branches | 50 | 0.91 | 126 |
| opt:unswitch | 50 | 0.94 | 91 |
| opt:tre | 56 | 1.01 | 28 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.41 | 3070 |
| opt:simplify | 98 | 0.84 | 1337 |
| emit | 31 | 0.89 | 558 |
| opt:gvn | 53 | 0.91 | 486 |
| legalize-mid | 39 | 1.49 | 313 |
| unroll-loops | 39 | 0.80 | 240 |
| vectorize-loops | 39 | 0.81 | 209 |
| opt:licm | 40 | 1.00 | 155 |
| hoist-v128-constants | 39 | 0.95 | 138 |
| dce | 50 | 0.91 | 116 |
| split-branches | 39 | 0.98 | 83 |
| opt:unswitch | 39 | 0.98 | 82 |
| opt:sr | 39 | 1.60 | 81 |
| fold-loads | 51 | 0.97 | 76 |
| opt:tre | 45 | 0.90 | 15 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.47 | 7712 |
| opt:simplify | 82 | 0.94 | 2470 |
| emit | 18 | 1.19 | 707 |
| opt:gvn | 42 | 0.91 | 492 |
| legalize-mid | 28 | 1.38 | 399 |
| vectorize-loops | 28 | 0.82 | 249 |
| unroll-loops | 28 | 0.93 | 238 |
| hoist-v128-constants | 28 | 0.84 | 160 |
| split-branches | 28 | 0.99 | 142 |
| opt:licm | 29 | 0.76 | 135 |
| dce | 37 | 1.02 | 128 |
| fold-loads | 38 | 1.11 | 99 |
| opt:sr | 28 | 1.28 | 92 |
| opt:unswitch | 28 | 0.83 | 61 |
| opt:tre | 34 | 0.92 | 17 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.62 | 1636 |
| opt:simplify | 64 | 0.77 | 966 |
| opt:gvn | 36 | 1.00 | 410 |
| emit | 14 | 1.01 | 367 |
| unroll-loops | 21 | 0.87 | 154 |
| vectorize-loops | 21 | 0.88 | 139 |
| opt:licm | 22 | 1.01 | 122 |
| legalize-mid | 21 | 1.02 | 115 |
| hoist-v128-constants | 21 | 0.87 | 95 |
| fold-loads | 32 | 1.19 | 93 |
| dce | 31 | 1.09 | 86 |
| opt:unswitch | 21 | 1.03 | 59 |
| opt:sr | 21 | 1.45 | 50 |
| split-branches | 21 | 0.91 | 43 |
| opt:tre | 28 | 0.95 | 11 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.48 | 7987 |
| opt:simplify | 96 | 1.00 | 1957 |
| emit | 27 | 1.19 | 824 |
| opt:gvn | 51 | 0.95 | 594 |
| legalize-mid | 37 | 1.37 | 390 |
| unroll-loops | 37 | 0.94 | 253 |
| vectorize-loops | 37 | 0.94 | 237 |
| opt:licm | 38 | 0.98 | 234 |
| dce | 44 | 0.94 | 150 |
| opt:sr | 37 | 0.67 | 135 |
| fold-loads | 45 | 0.96 | 124 |
| hoist-v128-constants | 37 | 0.99 | 116 |
| opt:unswitch | 37 | 0.98 | 86 |
| split-branches | 37 | 0.96 | 81 |
| opt:tre | 43 | 0.99 | 20 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.33 | 2086 |
| opt:simplify | 80 | 1.08 | 1142 |
| opt:gvn | 44 | 0.89 | 437 |
| emit | 21 | 1.14 | 381 |
| vectorize-loops | 30 | 0.89 | 180 |
| unroll-loops | 30 | 0.86 | 169 |
| legalize-mid | 30 | 1.38 | 164 |
| opt:licm | 31 | 1.18 | 130 |
| hoist-v128-constants | 30 | 0.99 | 100 |
| dce | 37 | 0.95 | 81 |
| fold-loads | 38 | 0.95 | 78 |
| opt:unswitch | 30 | 1.26 | 63 |
| opt:sr | 30 | 1.35 | 62 |
| split-branches | 30 | 0.89 | 51 |
| opt:tre | 36 | 0.95 | 13 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.51 | 1492 |
| opt:simplify | 64 | 0.80 | 1041 |
| opt:gvn | 35 | 1.07 | 365 |
| emit | 11 | 0.98 | 319 |
| vectorize-loops | 21 | 1.10 | 149 |
| unroll-loops | 21 | 0.84 | 140 |
| opt:licm | 22 | 1.10 | 109 |
| legalize-mid | 21 | 1.16 | 102 |
| hoist-v128-constants | 21 | 0.64 | 82 |
| fold-loads | 29 | 1.03 | 70 |
| dce | 28 | 0.98 | 67 |
| opt:sr | 21 | 1.67 | 48 |
| split-branches | 21 | 0.89 | 48 |
| opt:unswitch | 21 | 1.00 | 47 |
| opt:tre | 27 | 1.00 | 11 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.17 | 1101 |
| opt:simplify | 58 | 1.19 | 1011 |
| opt:gvn | 33 | 1.09 | 328 |
| emit | 10 | 0.95 | 279 |
| unroll-loops | 19 | 0.83 | 141 |
| vectorize-loops | 19 | 1.05 | 129 |
| dce | 26 | 0.97 | 114 |
| legalize-mid | 19 | 1.08 | 101 |
| opt:licm | 20 | 1.24 | 97 |
| hoist-v128-constants | 19 | 0.87 | 69 |
| opt:sr | 19 | 1.60 | 53 |
| opt:unswitch | 19 | 1.24 | 45 |
| fold-loads | 27 | 1.00 | 43 |
| split-branches | 19 | 0.98 | 42 |
| opt:tre | 25 | 1.03 | 11 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.60 | 22991 |
| opt:simplify | 123 | 0.93 | 3198 |
| emit | 37 | 1.08 | 2144 |
| opt:gvn | 62 | 0.90 | 939 |
| legalize-mid | 48 | 1.28 | 760 |
| vectorize-loops | 48 | 0.88 | 444 |
| unroll-loops | 48 | 0.87 | 417 |
| opt:licm | 49 | 0.91 | 291 |
| dce | 58 | 1.08 | 268 |
| hoist-v128-constants | 48 | 0.85 | 220 |
| fold-loads | 59 | 0.97 | 190 |
| opt:sr | 48 | 1.17 | 162 |
| split-branches | 48 | 0.94 | 157 |
| opt:unswitch | 48 | 0.90 | 145 |
| opt:tre | 54 | 0.98 | 31 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.44 | 3088 |
| opt:simplify | 95 | 0.73 | 1978 |
| emit | 29 | 0.73 | 581 |
| opt:gvn | 52 | 0.90 | 506 |
| legalize-mid | 38 | 1.66 | 348 |
| unroll-loops | 38 | 0.75 | 274 |
| vectorize-loops | 38 | 0.81 | 229 |
| opt:licm | 39 | 0.82 | 184 |
| hoist-v128-constants | 38 | 0.95 | 144 |
| dce | 47 | 1.04 | 126 |
| fold-loads | 48 | 0.93 | 108 |
| opt:sr | 38 | 1.36 | 89 |
| split-branches | 38 | 0.90 | 82 |
| opt:unswitch | 38 | 0.92 | 80 |
| opt:tre | 44 | 0.82 | 16 |

