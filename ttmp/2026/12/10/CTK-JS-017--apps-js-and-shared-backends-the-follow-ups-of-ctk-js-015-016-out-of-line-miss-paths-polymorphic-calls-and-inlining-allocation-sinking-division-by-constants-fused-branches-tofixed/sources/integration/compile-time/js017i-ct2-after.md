# Compile time: js017i-ct2-after

2026-12-11T22:42:28.527Z, uu (linux-x64), commit 1d5f069+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 185353 → 166586 | 150370 | 785 | 140 | 3693 | 3661 | 8130 | 327 | 282 | 131 | 317 | 210 | 83 | 124 | 2443 | 685 | 3840 | 4976914 | 974696 |
| js/richards | off | 156669 → 141567 | 128916 | 789 | 73 | 2370 | 2678 | 5057 | 286 | 173 | 110 | 188 | 162 | 54 | 82 | 2016 | 532 | 1727 | 4272828 | 843032 |
| js/deltablue | on | 208524 → 188838 | 172857 | 888 | 110 | 2772 | 2765 | 6385 | 381 | 223 | 139 | 213 | 234 | 43 | 153 | 2525 | 630 | 2211 | 5673038 | 1122264 |
| js/deltablue | off | 162253 → 148240 | 137288 | 890 | 90 | 2200 | 2433 | 6003 | 303 | 163 | 119 | 197 | 194 | 69 | 94 | 3276 | 405 | 1471 | 4492012 | 888208 |
| js/navier-stokes | on | 188638 → 169527 | 150815 | 838 | 91 | 2487 | 2595 | 4984 | 349 | 177 | 108 | 219 | 219 | 65 | 86 | 1814 | 456 | 1830 | 4997367 | 953408 |
| js/navier-stokes | off | 166777 → 150251 | 135969 | 833 | 49 | 2047 | 2151 | 7580 | 326 | 541 | 890 | 210 | 216 | 94 | 98 | 2819 | 514 | 2187 | 4502267 | 875000 |
| js/splay | on | 114787 → 100279 | 90245 | 1257 | 50 | 3422 | 2095 | 4810 | 225 | 134 | 103 | 226 | 192 | 30 | 69 | 2165 | 379 | 1506 | 3200913 | 654288 |
| js/splay | off | 95638 → 84382 | 76536 | 1262 | 39 | 3282 | 2081 | 3855 | 203 | 105 | 100 | 185 | 182 | 50 | 70 | 1683 | 340 | 1130 | 2741749 | 563352 |
| js/crypto | on | 331117 → 304198 | 279407 | 1089 | 206 | 9422 | 4768 | 30648 | 1007 | 801 | 249 | 456 | 422 | 43 | 178 | 4798 | 1462 | 22222 | 11993903 | 2420104 |
| js/crypto | off | 205499 → 189842 | 175637 | 1040 | 208 | 5078 | 3888 | 10312 | 503 | 383 | 199 | 403 | 375 | 49 | 148 | 3904 | 688 | 4146 | 6047614 | 1174248 |
| js/acorn-parse | on | 619237 → 569019 | 540889 | 2015 | 813 | 12952 | 10374 | 43265 | 1752 | 1403 | 427 | 1029 | 1011 | 85 | 435 | 18922 | 2273 | 17630 | 19707042 | 3920776 |
| js/acorn-parse | off | 261832 → 256675 | 263362 | 2049 | 684 | 6518 | 4879 | 11559 | 644 | 434 | 276 | 475 | 485 | 61 | 193 | 4919 | 903 | 3793 | 9785428 | 2019440 |
| js/react-ssr | on | 473209 → 427848 | 405011 | 1787 | 718 | 11556 | 7567 | 38925 | 1386 | 1137 | 266 | 584 | 604 | 55 | 248 | 12704 | 1864 | 21424 | 15784641 | 3060024 |
| js/react-ssr | off | 228195 → 227025 | 226834 | 1783 | 736 | 5372 | 4097 | 10876 | 538 | 489 | 197 | 354 | 387 | 55 | 116 | 4205 | 730 | 4319 | 7107879 | 1359504 |
| js/semver-many | on | 275850 → 250653 | 231564 | 1417 | 204 | 7061 | 7336 | 20006 | 842 | 737 | 162 | 371 | 393 | 74 | 179 | 5203 | 1149 | 11717 | 9883100 | 1968336 |
| js/semver-many | off | 170589 → 156058 | 146334 | 1424 | 159 | 3821 | 3350 | 8619 | 366 | 215 | 155 | 237 | 284 | 33 | 103 | 4894 | 546 | 2135 | 4774875 | 939640 |
| js/picomatch-many | on | 307988 → 281883 | 262678 | 1210 | 220 | 6718 | 5234 | 21903 | 854 | 791 | 267 | 461 | 452 | 52 | 201 | 5609 | 1437 | 12605 | 10393092 | 2037464 |
| js/picomatch-many | off | 181956 → 179735 | 172534 | 1226 | 259 | 5851 | 4146 | 8298 | 417 | 262 | 142 | 264 | 305 | 87 | 140 | 3543 | 671 | 2864 | 5508703 | 1070136 |
| js/cookie-many | on | 168475 → 149741 | 135584 | 1065 | 83 | 2854 | 2968 | 5977 | 329 | 155 | 126 | 224 | 211 | 31 | 100 | 2642 | 495 | 1984 | 4512288 | 882504 |
| js/cookie-many | off | 154682 → 139616 | 127219 | 1046 | 59 | 2988 | 2906 | 7074 | 309 | 163 | 118 | 243 | 233 | 35 | 86 | 4027 | 458 | 1695 | 4221293 | 828584 |
| rung/react | on | 460031 → 415433 | 392884 | 1133 | 500 | 9299 | 7157 | 31497 | 1278 | 822 | 262 | 583 | 542 | 42 | 161 | 5410 | 1531 | 22119 | 15378213 | 2985048 |
| rung/react | off | 223630 → 220078 | 219204 | 1127 | 500 | 4830 | 4069 | 9912 | 513 | 385 | 157 | 279 | 305 | 31 | 101 | 3845 | 693 | 4099 | 6903463 | 1321392 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.26 | 3839 |
| opt:simplify | 75 | 1.06 | 1894 |
| opt:gvn | 39 | 1.10 | 739 |
| emit | 14 | 0.93 | 606 |
| vectorize-loops | 25 | 1.05 | 305 |
| opt:licm | 26 | 0.87 | 275 |
| legalize-mid | 25 | 1.90 | 268 |
| unroll-loops | 25 | 1.05 | 197 |
| hoist-v128-constants | 25 | 1.09 | 119 |
| fold-loads | 35 | 1.34 | 118 |
| split-branches | 25 | 0.97 | 112 |
| opt:unswitch | 25 | 0.94 | 100 |
| dce | 34 | 0.99 | 98 |
| opt:sr | 25 | 1.71 | 65 |
| opt:tre | 31 | 0.85 | 25 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 0.87 | 1726 |
| opt:simplify | 56 | 1.03 | 1340 |
| emit | 9 | 0.97 | 465 |
| opt:gvn | 32 | 0.88 | 455 |
| vectorize-loops | 18 | 1.15 | 177 |
| opt:licm | 19 | 0.94 | 174 |
| legalize-mid | 18 | 1.28 | 162 |
| unroll-loops | 18 | 0.91 | 153 |
| dce | 24 | 1.45 | 110 |
| fold-loads | 25 | 1.09 | 108 |
| hoist-v128-constants | 18 | 0.95 | 100 |
| opt:unswitch | 18 | 0.66 | 73 |
| split-branches | 18 | 1.05 | 69 |
| opt:sr | 18 | 2.44 | 69 |
| opt:tre | 24 | 0.88 | 24 |
| opt:idiom | 18 | -0.00 | 2 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 1.32 | 2210 |
| opt:simplify | 82 | 0.99 | 1514 |
| emit | 19 | 1.19 | 559 |
| opt:gvn | 45 | 0.94 | 459 |
| unroll-loops | 29 | 0.95 | 222 |
| legalize-mid | 29 | 0.90 | 211 |
| vectorize-loops | 29 | 1.11 | 201 |
| opt:licm | 30 | 0.87 | 138 |
| split-branches | 29 | 1.05 | 131 |
| hoist-v128-constants | 29 | 1.14 | 128 |
| dce | 37 | 0.96 | 115 |
| fold-loads | 38 | 0.97 | 99 |
| opt:tre | 35 | 0.81 | 78 |
| opt:unswitch | 29 | 1.22 | 65 |
| opt:sr | 29 | 1.60 | 56 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.12 | 1471 |
| opt:simplify | 56 | 1.06 | 1307 |
| opt:gvn | 33 | 0.99 | 372 |
| emit | 10 | 0.81 | 356 |
| vectorize-loops | 18 | 1.09 | 186 |
| unroll-loops | 18 | 0.92 | 183 |
| legalize-mid | 18 | 1.09 | 152 |
| opt:licm | 19 | 1.09 | 145 |
| hoist-v128-constants | 18 | 0.88 | 108 |
| fold-loads | 26 | 0.84 | 103 |
| dce | 25 | 0.94 | 101 |
| opt:unswitch | 18 | 1.03 | 83 |
| split-branches | 18 | 0.90 | 73 |
| opt:sr | 18 | 2.10 | 56 |
| opt:tre | 25 | 1.01 | 36 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.32 | 1830 |
| opt:simplify | 73 | 0.83 | 1306 |
| opt:gvn | 41 | 0.95 | 481 |
| emit | 16 | 1.29 | 390 |
| unroll-loops | 25 | 0.91 | 208 |
| vectorize-loops | 25 | 0.95 | 207 |
| opt:licm | 26 | 1.21 | 170 |
| legalize-mid | 25 | 1.53 | 165 |
| hoist-v128-constants | 25 | 0.88 | 96 |
| dce | 32 | 0.99 | 95 |
| opt:unswitch | 25 | 1.07 | 77 |
| split-branches | 25 | 0.86 | 74 |
| opt:sr | 25 | 1.47 | 71 |
| fold-loads | 33 | 0.94 | 57 |
| opt:tre | 31 | 0.98 | 39 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.24 | 2187 |
| opt:simplify | 67 | 0.86 | 1175 |
| hoist-v128-constants | 24 | 1.09 | 845 |
| legalize-mid | 24 | 1.54 | 527 |
| emit | 14 | 1.10 | 451 |
| opt:gvn | 40 | 1.00 | 367 |
| unroll-loops | 24 | 0.95 | 204 |
| vectorize-loops | 24 | 1.21 | 199 |
| dce | 30 | 0.88 | 158 |
| fold-loads | 31 | 1.00 | 151 |
| opt:licm | 25 | 1.18 | 146 |
| split-branches | 24 | 1.11 | 85 |
| opt:sr | 24 | 1.59 | 74 |
| opt:unswitch | 24 | 1.07 | 61 |
| opt:tre | 30 | 0.91 | 11 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 1.29 | 1505 |
| opt:simplify | 51 | 0.87 | 1165 |
| opt:gvn | 27 | 0.96 | 347 |
| emit | 9 | 1.06 | 321 |
| vectorize-loops | 18 | 1.18 | 214 |
| unroll-loops | 18 | 1.05 | 182 |
| dce | 23 | 0.90 | 165 |
| opt:licm | 19 | 0.90 | 147 |
| legalize-mid | 18 | 1.31 | 123 |
| hoist-v128-constants | 18 | 0.57 | 93 |
| opt:sr | 18 | 1.95 | 61 |
| fold-loads | 24 | 1.00 | 60 |
| split-branches | 18 | 1.02 | 59 |
| opt:unswitch | 18 | 1.02 | 49 |
| opt:tre | 23 | 0.82 | 9 |
| opt:idiom | 18 | 0.00 | 3 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 6 | 1.36 | 1130 |
| opt:simplify | 39 | 1.15 | 1012 |
| opt:gvn | 22 | 0.91 | 373 |
| emit | 6 | 0.88 | 301 |
| vectorize-loops | 13 | 0.99 | 175 |
| unroll-loops | 13 | 0.98 | 172 |
| opt:licm | 14 | 0.90 | 135 |
| legalize-mid | 13 | 1.44 | 97 |
| opt:sr | 13 | 2.46 | 90 |
| hoist-v128-constants | 13 | 1.14 | 90 |
| dce | 19 | 1.00 | 82 |
| opt:unswitch | 13 | 1.13 | 75 |
| split-branches | 13 | 1.10 | 61 |
| fold-loads | 20 | 0.97 | 50 |
| opt:tre | 18 | 0.99 | 9 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 34 | 1.62 | 22220 |
| opt:simplify | 122 | 1.07 | 2817 |
| emit | 34 | 1.15 | 1307 |
| opt:gvn | 71 | 0.87 | 816 |
| legalize-mid | 47 | 1.35 | 776 |
| vectorize-loops | 47 | 0.81 | 418 |
| unroll-loops | 47 | 0.85 | 399 |
| opt:licm | 48 | 0.92 | 316 |
| hoist-v128-constants | 47 | 0.85 | 227 |
| dce | 58 | 0.94 | 224 |
| fold-loads | 59 | 0.99 | 160 |
| split-branches | 47 | 0.87 | 155 |
| opt:unswitch | 48 | 0.85 | 112 |
| opt:sr | 48 | 1.16 | 98 |
| opt:tre | 56 | 0.96 | 45 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.70 | 4146 |
| opt:simplify | 84 | 0.87 | 2195 |
| opt:gvn | 52 | 0.84 | 683 |
| emit | 20 | 0.88 | 618 |
| vectorize-loops | 32 | 0.80 | 380 |
| legalize-mid | 32 | 1.30 | 363 |
| unroll-loops | 32 | 0.79 | 355 |
| opt:licm | 33 | 0.89 | 247 |
| fold-loads | 39 | 0.79 | 181 |
| dce | 38 | 0.90 | 180 |
| hoist-v128-constants | 32 | 0.53 | 179 |
| split-branches | 32 | 0.75 | 127 |
| opt:unswitch | 32 | 0.80 | 102 |
| opt:sr | 32 | 1.05 | 73 |
| opt:tre | 38 | 0.73 | 19 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 107 | 1.56 | 17628 |
| opt:simplify | 277 | 1.02 | 5865 |
| emit | 107 | 1.14 | 1932 |
| opt:gvn | 141 | 0.98 | 1662 |
| legalize-mid | 123 | 1.31 | 1357 |
| vectorize-loops | 123 | 1.00 | 969 |
| unroll-loops | 123 | 0.88 | 964 |
| dce | 137 | 0.96 | 567 |
| opt:sr | 123 | 0.94 | 547 |
| opt:licm | 124 | 0.87 | 531 |
| fold-loads | 138 | 1.00 | 405 |
| split-branches | 123 | 0.93 | 391 |
| hoist-v128-constants | 123 | 0.93 | 376 |
| opt:unswitch | 123 | 0.94 | 255 |
| opt:tre | 130 | 0.99 | 143 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.22 | 3792 |
| opt:simplify | 122 | 0.97 | 2578 |
| opt:gvn | 60 | 0.94 | 794 |
| emit | 41 | 0.95 | 727 |
| unroll-loops | 45 | 0.94 | 458 |
| vectorize-loops | 45 | 0.95 | 448 |
| legalize-mid | 45 | 1.09 | 393 |
| dce | 60 | 1.12 | 318 |
| opt:licm | 46 | 0.84 | 282 |
| hoist-v128-constants | 45 | 1.04 | 252 |
| fold-loads | 61 | 1.00 | 207 |
| split-branches | 45 | 0.86 | 167 |
| opt:unswitch | 45 | 0.95 | 151 |
| opt:sr | 45 | 0.56 | 73 |
| opt:tre | 52 | 0.90 | 23 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 40 | 1.57 | 21423 |
| opt:simplify | 128 | 0.94 | 4643 |
| emit | 40 | 1.10 | 1658 |
| opt:gvn | 64 | 0.96 | 1184 |
| legalize-mid | 50 | 1.41 | 1103 |
| unroll-loops | 50 | 0.88 | 558 |
| vectorize-loops | 50 | 0.95 | 552 |
| opt:licm | 51 | 0.93 | 435 |
| dce | 61 | 0.90 | 410 |
| fold-loads | 62 | 0.90 | 313 |
| hoist-v128-constants | 50 | 0.85 | 233 |
| opt:sr | 50 | 1.24 | 215 |
| split-branches | 50 | 0.91 | 213 |
| opt:unswitch | 50 | 0.88 | 163 |
| opt:tre | 56 | 0.95 | 71 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.32 | 4318 |
| opt:simplify | 98 | 0.80 | 2170 |
| opt:gvn | 53 | 1.03 | 710 |
| emit | 31 | 1.06 | 659 |
| legalize-mid | 39 | 1.64 | 466 |
| unroll-loops | 39 | 0.72 | 364 |
| vectorize-loops | 39 | 0.76 | 332 |
| dce | 50 | 0.91 | 279 |
| opt:licm | 40 | 0.96 | 238 |
| fold-loads | 51 | 1.01 | 190 |
| opt:unswitch | 39 | 0.80 | 148 |
| hoist-v128-constants | 39 | 0.88 | 137 |
| opt:sr | 39 | 1.67 | 121 |
| split-branches | 39 | 0.75 | 96 |
| opt:tre | 45 | 0.82 | 19 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.48 | 11716 |
| opt:simplify | 82 | 0.88 | 4549 |
| emit | 18 | 1.04 | 1025 |
| opt:gvn | 42 | 0.97 | 790 |
| legalize-mid | 28 | 1.27 | 647 |
| unroll-loops | 28 | 0.86 | 371 |
| vectorize-loops | 28 | 0.90 | 350 |
| dce | 37 | 0.96 | 239 |
| opt:licm | 29 | 0.82 | 235 |
| fold-loads | 38 | 0.95 | 203 |
| opt:sr | 28 | 1.37 | 170 |
| split-branches | 28 | 0.96 | 150 |
| hoist-v128-constants | 28 | 0.85 | 141 |
| opt:unswitch | 28 | 0.85 | 125 |
| opt:tre | 34 | 0.95 | 25 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.45 | 2134 |
| opt:simplify | 64 | 0.86 | 1871 |
| opt:gvn | 36 | 1.01 | 534 |
| emit | 14 | 0.97 | 478 |
| unroll-loops | 21 | 0.66 | 267 |
| vectorize-loops | 21 | 0.97 | 223 |
| opt:licm | 22 | 0.94 | 206 |
| legalize-mid | 21 | 1.36 | 197 |
| fold-loads | 32 | 0.77 | 141 |
| dce | 31 | 1.02 | 138 |
| hoist-v128-constants | 21 | 1.10 | 121 |
| opt:sr | 21 | 1.51 | 102 |
| opt:unswitch | 21 | 0.88 | 97 |
| split-branches | 21 | 1.07 | 86 |
| opt:tre | 28 | 0.93 | 16 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.50 | 12604 |
| opt:simplify | 96 | 0.98 | 2935 |
| emit | 27 | 1.24 | 1300 |
| opt:gvn | 51 | 0.99 | 839 |
| legalize-mid | 37 | 1.31 | 760 |
| vectorize-loops | 37 | 0.93 | 436 |
| unroll-loops | 37 | 0.96 | 428 |
| dce | 44 | 0.94 | 331 |
| opt:licm | 38 | 1.04 | 325 |
| hoist-v128-constants | 37 | 0.85 | 241 |
| fold-loads | 45 | 0.97 | 225 |
| split-branches | 37 | 0.86 | 175 |
| opt:unswitch | 37 | 0.94 | 165 |
| opt:sr | 37 | 0.65 | 160 |
| opt:tre | 43 | 0.99 | 33 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.31 | 2863 |
| opt:simplify | 80 | 0.94 | 1972 |
| opt:gvn | 44 | 0.96 | 684 |
| emit | 21 | 1.04 | 598 |
| unroll-loops | 30 | 0.85 | 285 |
| vectorize-loops | 30 | 0.88 | 247 |
| legalize-mid | 30 | 1.21 | 245 |
| opt:licm | 31 | 1.14 | 221 |
| dce | 37 | 0.88 | 166 |
| fold-loads | 38 | 0.90 | 139 |
| opt:sr | 30 | 1.50 | 128 |
| hoist-v128-constants | 30 | 0.85 | 125 |
| split-branches | 30 | 0.80 | 109 |
| opt:unswitch | 30 | 1.01 | 94 |
| opt:tre | 36 | 0.95 | 20 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.37 | 1983 |
| opt:simplify | 64 | 0.99 | 1729 |
| opt:gvn | 35 | 1.00 | 489 |
| emit | 11 | 0.93 | 427 |
| vectorize-loops | 21 | 0.89 | 211 |
| unroll-loops | 21 | 0.81 | 198 |
| opt:licm | 22 | 1.02 | 150 |
| legalize-mid | 21 | 1.17 | 141 |
| dce | 28 | 0.93 | 136 |
| hoist-v128-constants | 21 | 0.88 | 100 |
| opt:sr | 21 | 1.69 | 94 |
| split-branches | 21 | 0.99 | 85 |
| fold-loads | 29 | 1.04 | 72 |
| opt:unswitch | 21 | 0.95 | 66 |
| opt:tre | 27 | 0.96 | 15 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.03 | 1694 |
| opt:simplify | 58 | 0.94 | 1586 |
| opt:gvn | 33 | 1.03 | 442 |
| emit | 10 | 1.28 | 413 |
| vectorize-loops | 19 | 0.97 | 229 |
| unroll-loops | 19 | 0.86 | 218 |
| dce | 26 | 1.27 | 165 |
| opt:licm | 20 | 0.96 | 162 |
| legalize-mid | 19 | 1.20 | 149 |
| hoist-v128-constants | 19 | 1.06 | 83 |
| opt:unswitch | 19 | 1.14 | 81 |
| split-branches | 19 | 0.98 | 72 |
| fold-loads | 27 | 0.82 | 69 |
| opt:sr | 19 | 1.93 | 63 |
| opt:tre | 25 | 0.88 | 14 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.65 | 22118 |
| opt:simplify | 123 | 0.93 | 4449 |
| emit | 37 | 1.09 | 1364 |
| opt:gvn | 62 | 0.89 | 1086 |
| legalize-mid | 48 | 1.40 | 797 |
| vectorize-loops | 48 | 0.97 | 553 |
| unroll-loops | 48 | 0.92 | 515 |
| opt:licm | 49 | 0.90 | 342 |
| dce | 58 | 1.02 | 314 |
| hoist-v128-constants | 48 | 0.83 | 236 |
| fold-loads | 59 | 1.03 | 228 |
| opt:sr | 48 | 1.20 | 197 |
| opt:unswitch | 48 | 0.84 | 176 |
| split-branches | 48 | 0.83 | 140 |
| opt:tre | 54 | 0.95 | 37 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.43 | 4098 |
| opt:simplify | 95 | 0.72 | 2204 |
| opt:gvn | 52 | 0.87 | 704 |
| emit | 29 | 0.94 | 633 |
| legalize-mid | 38 | 1.61 | 367 |
| unroll-loops | 38 | 0.82 | 287 |
| vectorize-loops | 38 | 0.74 | 262 |
| opt:licm | 39 | 0.77 | 212 |
| dce | 47 | 0.91 | 210 |
| fold-loads | 48 | 0.97 | 170 |
| opt:unswitch | 38 | 0.61 | 150 |
| hoist-v128-constants | 38 | 0.91 | 141 |
| opt:sr | 38 | 1.42 | 116 |
| split-branches | 38 | 0.92 | 85 |
| opt:tre | 44 | 0.88 | 20 |

