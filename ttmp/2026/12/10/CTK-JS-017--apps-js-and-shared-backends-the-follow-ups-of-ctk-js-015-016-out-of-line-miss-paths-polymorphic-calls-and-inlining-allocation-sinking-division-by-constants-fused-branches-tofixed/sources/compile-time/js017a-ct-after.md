# Compile time: js017a-ct-after

2026-12-11T15:57:53.695Z, uu (linux-x64), commit caa030a+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 183286 → 168348 | 153135 | 790 | 136 | 4047 | 4039 | 9376 | 340 | 320 | 113 | 364 | 242 | 164 | 3031 | 1073 | 4054 | 5054448 | 999272 |
| js/richards | off | 154631 → 142816 | 130822 | 788 | 91 | 2235 | 2359 | 7091 | 286 | 188 | 100 | 182 | 166 | 53 | 4304 | 517 | 1571 | 4324775 | 859416 |
| js/deltablue | on | 205697 → 190677 | 175890 | 967 | 108 | 2516 | 2686 | 5557 | 384 | 239 | 131 | 257 | 255 | 47 | 2144 | 554 | 1919 | 5770505 | 1146840 |
| js/deltablue | off | 159449 → 149880 | 139369 | 982 | 109 | 1845 | 2116 | 4197 | 303 | 111 | 88 | 160 | 155 | 21 | 1795 | 345 | 1512 | 4552178 | 904592 |
| js/navier-stokes | on | 187245 → 171560 | 154166 | 903 | 57 | 2695 | 2685 | 5787 | 351 | 189 | 119 | 235 | 224 | 58 | 2182 | 544 | 2219 | 5084769 | 977984 |
| js/navier-stokes | off | 165452 → 151640 | 138253 | 837 | 73 | 2141 | 2329 | 5042 | 311 | 146 | 135 | 230 | 203 | 62 | 2100 | 436 | 1721 | 4562617 | 891384 |
| js/splay | on | 113818 → 101151 | 91639 | 1167 | 62 | 2102 | 1736 | 4248 | 215 | 96 | 64 | 128 | 125 | 97 | 2241 | 341 | 1149 | 3238736 | 666576 |
| js/splay | off | 94708 → 84229 | 76599 | 1185 | 34 | 2404 | 1605 | 3676 | 184 | 58 | 49 | 97 | 109 | 13 | 1060 | 752 | 1533 | 2745703 | 567448 |
| js/crypto | on | 328217 → 305735 | 283292 | 1036 | 164 | 7150 | 3380 | 20680 | 908 | 521 | 157 | 321 | 299 | 53 | 3230 | 1049 | 15035 | 12025982 | 2440584 |
| js/crypto | off | 202592 → 189484 | 176276 | 1035 | 187 | 3599 | 2913 | 6548 | 420 | 177 | 136 | 212 | 184 | 31 | 2456 | 453 | 2886 | 6076835 | 1186536 |
| js/acorn-parse | on | 610025 → 572495 | 548178 | 1990 | 661 | 8791 | 6621 | 28128 | 1451 | 822 | 287 | 573 | 707 | 72 | 7062 | 1760 | 16827 | 20080064 | 4027272 |
| js/acorn-parse | off | 252489 → 260085 | 264447 | 1973 | 513 | 4453 | 2999 | 7541 | 619 | 249 | 145 | 268 | 277 | 73 | 3100 | 655 | 2762 | 9861740 | 2039920 |
| js/react-ssr | on | 469937 → 429958 | 410466 | 1707 | 418 | 6627 | 6204 | 28254 | 1236 | 860 | 186 | 439 | 424 | 29 | 5049 | 1423 | 19823 | 16008317 | 3133752 |
| js/react-ssr | off | 224957 → 213924 | 212252 | 1701 | 497 | 4036 | 2687 | 7374 | 492 | 268 | 120 | 240 | 238 | 36 | 2615 | 596 | 3249 | 6846703 | 1326736 |
| js/semver-many | on | 273647 → 253214 | 235528 | 1421 | 127 | 4479 | 2674 | 15538 | 748 | 328 | 128 | 277 | 289 | 42 | 2728 | 964 | 10771 | 9953483 | 1988816 |
| js/semver-many | off | 168546 → 157327 | 147818 | 1413 | 162 | 2879 | 2508 | 5545 | 350 | 125 | 120 | 219 | 238 | 80 | 2401 | 460 | 1892 | 4822470 | 956024 |
| js/picomatch-many | on | 306026 → 284142 | 266639 | 1208 | 204 | 5022 | 4780 | 21597 | 818 | 563 | 175 | 373 | 404 | 50 | 4406 | 1123 | 14483 | 10427323 | 2053848 |
| js/picomatch-many | off | 180066 → 171235 | 163273 | 1207 | 231 | 3776 | 2728 | 6801 | 382 | 250 | 198 | 346 | 313 | 82 | 2505 | 520 | 2569 | 5306561 | 1041464 |
| js/cookie-many | on | 167234 → 151351 | 138044 | 1038 | 27 | 2076 | 2888 | 5113 | 331 | 148 | 137 | 204 | 213 | 30 | 2162 | 414 | 1790 | 4582945 | 902984 |
| js/cookie-many | off | 153494 → 139661 | 127668 | 1045 | 39 | 2269 | 2230 | 4418 | 306 | 144 | 112 | 249 | 215 | 28 | 1810 | 329 | 1520 | 4236373 | 836776 |
| rung/react | on | 456932 → 417194 | 397947 | 1111 | 428 | 7056 | 5126 | 28704 | 1273 | 627 | 200 | 428 | 496 | 40 | 5027 | 1452 | 20408 | 15589367 | 3050584 |
| rung/react | off | 220565 → 208322 | 206260 | 1123 | 383 | 4656 | 2830 | 6853 | 483 | 259 | 108 | 244 | 222 | 55 | 2361 | 508 | 3079 | 6680384 | 1296816 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.08 | 4053 |
| opt:simplify | 78 | 1.00 | 2147 |
| emit | 16 | 0.90 | 996 |
| opt:gvn | 40 | 0.88 | 730 |
| vectorize-loops | 26 | 0.88 | 349 |
| legalize-mid | 26 | 1.62 | 305 |
| opt:licm | 27 | 0.60 | 265 |
| unroll-loops | 26 | 0.94 | 228 |
| opt:unswitch | 27 | 1.05 | 142 |
| fold-loads | 36 | 1.24 | 138 |
| dce | 35 | 0.96 | 131 |
| opt:sr | 27 | 1.50 | 113 |
| hoist-v128-constants | 26 | 0.92 | 100 |
| opt:tre | 31 | 1.14 | 33 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.02 | 1571 |
| opt:simplify | 58 | 0.98 | 1225 |
| emit | 11 | 1.11 | 470 |
| opt:gvn | 33 | 1.07 | 398 |
| opt:licm | 20 | 1.11 | 173 |
| vectorize-loops | 19 | 0.86 | 172 |
| legalize-mid | 19 | 0.95 | 168 |
| unroll-loops | 19 | 1.03 | 157 |
| dce | 26 | 0.98 | 110 |
| hoist-v128-constants | 19 | 0.94 | 90 |
| opt:unswitch | 20 | 0.92 | 68 |
| fold-loads | 27 | 0.96 | 66 |
| opt:sr | 20 | 2.04 | 60 |
| opt:tre | 24 | 0.82 | 17 |
| opt:idiom | 20 | 0.00 | 1 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.27 | 1918 |
| opt:simplify | 84 | 0.94 | 1457 |
| opt:gvn | 46 | 0.98 | 486 |
| emit | 21 | 1.06 | 484 |
| vectorize-loops | 30 | 0.92 | 243 |
| unroll-loops | 30 | 1.11 | 232 |
| legalize-mid | 30 | 1.17 | 227 |
| opt:licm | 31 | 0.84 | 131 |
| hoist-v128-constants | 30 | 0.94 | 116 |
| fold-loads | 40 | 1.12 | 90 |
| dce | 39 | 1.03 | 86 |
| opt:unswitch | 31 | 0.92 | 72 |
| opt:sr | 31 | 1.59 | 71 |
| opt:tre | 35 | 1.04 | 27 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.03 | 1512 |
| opt:simplify | 60 | 1.27 | 1056 |
| opt:gvn | 35 | 1.11 | 342 |
| emit | 12 | 0.81 | 305 |
| vectorize-loops | 20 | 0.98 | 151 |
| unroll-loops | 20 | 0.98 | 147 |
| opt:licm | 21 | 1.27 | 121 |
| legalize-mid | 20 | 0.83 | 104 |
| fold-loads | 28 | 1.00 | 101 |
| dce | 27 | 0.98 | 92 |
| hoist-v128-constants | 20 | 1.00 | 79 |
| opt:unswitch | 21 | 0.98 | 60 |
| opt:sr | 21 | 2.07 | 47 |
| opt:tre | 25 | 0.94 | 15 |
| opt:idiom | 21 | -0.00 | 2 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.36 | 2219 |
| opt:simplify | 76 | 0.94 | 1445 |
| emit | 18 | 1.14 | 482 |
| opt:gvn | 42 | 1.09 | 462 |
| vectorize-loops | 26 | 0.92 | 223 |
| unroll-loops | 26 | 1.08 | 213 |
| legalize-mid | 26 | 1.20 | 177 |
| opt:licm | 27 | 1.24 | 147 |
| dce | 33 | 0.95 | 134 |
| hoist-v128-constants | 26 | 1.00 | 106 |
| fold-loads | 34 | 1.25 | 97 |
| opt:unswitch | 27 | 1.12 | 73 |
| opt:sr | 27 | 1.46 | 71 |
| opt:tre | 31 | 0.82 | 30 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 15 | 1.03 | 1720 |
| opt:simplify | 67 | 0.95 | 1173 |
| opt:gvn | 39 | 0.99 | 411 |
| emit | 15 | 0.90 | 389 |
| vectorize-loops | 23 | 1.07 | 216 |
| unroll-loops | 23 | 1.02 | 192 |
| opt:licm | 24 | 1.16 | 146 |
| legalize-mid | 23 | 1.06 | 134 |
| hoist-v128-constants | 23 | 1.13 | 122 |
| dce | 30 | 0.89 | 107 |
| opt:sr | 24 | 1.77 | 79 |
| opt:unswitch | 24 | 1.11 | 72 |
| fold-loads | 31 | 0.95 | 54 |
| opt:tre | 28 | 0.94 | 12 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.32 | 1149 |
| opt:simplify | 53 | 0.96 | 1025 |
| opt:gvn | 27 | 0.97 | 294 |
| emit | 10 | 0.75 | 288 |
| vectorize-loops | 18 | 0.97 | 121 |
| unroll-loops | 18 | 0.93 | 118 |
| dce | 23 | 1.04 | 111 |
| opt:licm | 19 | 0.82 | 105 |
| legalize-mid | 18 | 1.31 | 90 |
| hoist-v128-constants | 18 | 0.64 | 57 |
| opt:sr | 19 | 1.64 | 55 |
| fold-loads | 24 | 1.13 | 52 |
| opt:unswitch | 19 | 0.97 | 46 |
| opt:tre | 23 | 0.92 | 9 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 7 | 0.77 | 1532 |
| opt:simplify | 41 | 1.08 | 849 |
| emit | 7 | 2.06 | 711 |
| opt:gvn | 22 | 0.87 | 268 |
| unroll-loops | 13 | 0.85 | 103 |
| vectorize-loops | 13 | 1.16 | 92 |
| opt:sr | 14 | 2.29 | 85 |
| opt:licm | 14 | 1.32 | 69 |
| opt:unswitch | 14 | 1.28 | 53 |
| legalize-mid | 13 | 1.11 | 53 |
| dce | 18 | 0.97 | 50 |
| hoist-v128-constants | 13 | 1.13 | 45 |
| opt:tre | 18 | 0.97 | 30 |
| fold-loads | 19 | 1.17 | 30 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 36 | 1.55 | 15035 |
| opt:simplify | 124 | 1.06 | 1987 |
| emit | 36 | 1.15 | 948 |
| opt:gvn | 69 | 0.89 | 596 |
| legalize-mid | 48 | 1.38 | 508 |
| vectorize-loops | 48 | 0.85 | 304 |
| unroll-loops | 48 | 0.81 | 283 |
| opt:licm | 49 | 1.03 | 182 |
| dce | 59 | 1.04 | 177 |
| hoist-v128-constants | 48 | 0.93 | 141 |
| fold-loads | 60 | 0.90 | 111 |
| opt:unswitch | 49 | 0.84 | 67 |
| opt:sr | 49 | 1.08 | 67 |
| opt:tre | 54 | 1.01 | 21 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.46 | 2885 |
| opt:simplify | 86 | 1.01 | 1611 |
| opt:gvn | 53 | 0.94 | 550 |
| emit | 23 | 1.00 | 394 |
| vectorize-loops | 33 | 0.75 | 201 |
| dce | 39 | 1.05 | 179 |
| unroll-loops | 33 | 0.70 | 175 |
| legalize-mid | 33 | 1.42 | 167 |
| opt:licm | 34 | 0.98 | 158 |
| hoist-v128-constants | 33 | 0.58 | 126 |
| fold-loads | 40 | 0.85 | 122 |
| opt:unswitch | 34 | 0.69 | 76 |
| opt:sr | 34 | 1.04 | 60 |
| opt:tre | 38 | 0.82 | 16 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 111 | 1.51 | 16826 |
| opt:simplify | 276 | 1.01 | 3777 |
| emit | 111 | 1.12 | 1539 |
| opt:gvn | 142 | 0.95 | 1116 |
| legalize-mid | 125 | 1.29 | 800 |
| unroll-loops | 125 | 0.92 | 676 |
| vectorize-loops | 125 | 0.98 | 548 |
| dce | 139 | 0.95 | 346 |
| opt:sr | 126 | 0.85 | 332 |
| opt:licm | 126 | 0.86 | 330 |
| hoist-v128-constants | 125 | 0.96 | 264 |
| fold-loads | 140 | 0.97 | 240 |
| opt:unswitch | 126 | 0.88 | 183 |
| opt:tre | 130 | 0.92 | 39 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 40 | 1.11 | 2761 |
| opt:simplify | 114 | 0.92 | 1495 |
| opt:gvn | 60 | 0.98 | 559 |
| emit | 40 | 1.09 | 532 |
| unroll-loops | 44 | 0.78 | 263 |
| vectorize-loops | 44 | 0.78 | 255 |
| legalize-mid | 44 | 1.13 | 237 |
| opt:licm | 45 | 0.77 | 209 |
| dce | 62 | 1.07 | 179 |
| hoist-v128-constants | 44 | 1.33 | 133 |
| fold-loads | 63 | 1.19 | 123 |
| opt:unswitch | 45 | 0.93 | 79 |
| opt:sr | 45 | 0.37 | 50 |
| opt:tre | 51 | 0.89 | 37 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 42 | 1.55 | 19822 |
| opt:simplify | 130 | 1.01 | 3760 |
| emit | 42 | 1.21 | 1277 |
| opt:gvn | 66 | 0.95 | 1061 |
| legalize-mid | 51 | 1.34 | 837 |
| vectorize-loops | 51 | 0.89 | 418 |
| unroll-loops | 51 | 0.94 | 406 |
| opt:licm | 52 | 0.88 | 342 |
| dce | 63 | 0.94 | 235 |
| fold-loads | 64 | 0.95 | 223 |
| opt:sr | 52 | 1.21 | 201 |
| hoist-v128-constants | 51 | 0.94 | 167 |
| opt:unswitch | 52 | 0.89 | 145 |
| opt:tre | 57 | 0.94 | 69 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 28 | 1.24 | 3248 |
| opt:simplify | 91 | 0.81 | 1438 |
| emit | 28 | 1.06 | 524 |
| opt:gvn | 49 | 0.91 | 472 |
| legalize-mid | 35 | 1.61 | 257 |
| vectorize-loops | 35 | 0.84 | 227 |
| unroll-loops | 35 | 0.83 | 226 |
| opt:licm | 36 | 0.89 | 160 |
| dce | 43 | 1.00 | 126 |
| hoist-v128-constants | 35 | 0.95 | 108 |
| fold-loads | 44 | 0.84 | 103 |
| opt:sr | 36 | 1.41 | 76 |
| opt:unswitch | 36 | 1.05 | 68 |
| opt:tre | 40 | 0.97 | 16 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.54 | 10770 |
| opt:simplify | 83 | 0.91 | 1541 |
| emit | 21 | 1.26 | 887 |
| opt:gvn | 43 | 0.95 | 460 |
| legalize-mid | 29 | 1.32 | 318 |
| unroll-loops | 29 | 0.91 | 274 |
| vectorize-loops | 29 | 0.92 | 264 |
| dce | 39 | 1.03 | 178 |
| opt:licm | 30 | 0.77 | 148 |
| fold-loads | 40 | 0.90 | 121 |
| hoist-v128-constants | 29 | 0.89 | 117 |
| opt:sr | 30 | 1.30 | 80 |
| opt:unswitch | 30 | 0.84 | 69 |
| opt:tre | 34 | 0.96 | 16 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 15 | 1.37 | 1891 |
| opt:simplify | 65 | 0.88 | 1302 |
| opt:gvn | 36 | 1.08 | 454 |
| emit | 15 | 1.17 | 412 |
| unroll-loops | 22 | 0.69 | 225 |
| vectorize-loops | 22 | 0.78 | 207 |
| opt:licm | 23 | 1.04 | 174 |
| dce | 31 | 0.76 | 166 |
| fold-loads | 32 | 0.95 | 124 |
| legalize-mid | 22 | 1.41 | 116 |
| hoist-v128-constants | 22 | 0.71 | 97 |
| opt:unswitch | 23 | 0.95 | 92 |
| opt:sr | 23 | 1.41 | 53 |
| opt:tre | 27 | 0.81 | 14 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.47 | 14482 |
| opt:simplify | 99 | 1.03 | 2865 |
| emit | 29 | 1.11 | 1010 |
| opt:gvn | 52 | 0.98 | 718 |
| legalize-mid | 38 | 1.40 | 545 |
| unroll-loops | 38 | 1.00 | 385 |
| vectorize-loops | 38 | 0.92 | 355 |
| opt:licm | 39 | 0.97 | 320 |
| dce | 45 | 0.96 | 261 |
| opt:sr | 39 | 0.72 | 178 |
| fold-loads | 46 | 0.94 | 163 |
| hoist-v128-constants | 38 | 0.89 | 150 |
| opt:unswitch | 39 | 0.99 | 115 |
| opt:tre | 43 | 0.99 | 30 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 1.33 | 2568 |
| opt:simplify | 72 | 1.13 | 1390 |
| opt:gvn | 40 | 1.03 | 507 |
| emit | 17 | 0.90 | 452 |
| vectorize-loops | 26 | 1.09 | 326 |
| unroll-loops | 26 | 0.84 | 295 |
| legalize-mid | 26 | 1.20 | 232 |
| hoist-v128-constants | 26 | 1.13 | 180 |
| opt:licm | 27 | 1.21 | 165 |
| dce | 34 | 1.01 | 117 |
| fold-loads | 35 | 0.96 | 108 |
| opt:sr | 27 | 1.38 | 95 |
| opt:unswitch | 27 | 1.05 | 68 |
| opt:tre | 31 | 0.96 | 14 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.29 | 1789 |
| opt:simplify | 67 | 0.92 | 1605 |
| opt:gvn | 36 | 1.07 | 461 |
| emit | 14 | 1.04 | 367 |
| unroll-loops | 22 | 1.00 | 202 |
| vectorize-loops | 22 | 0.95 | 193 |
| opt:licm | 23 | 1.02 | 166 |
| legalize-mid | 22 | 1.15 | 128 |
| hoist-v128-constants | 22 | 0.67 | 125 |
| dce | 29 | 0.96 | 111 |
| fold-loads | 30 | 0.97 | 105 |
| opt:unswitch | 23 | 1.01 | 74 |
| opt:sr | 23 | 1.63 | 72 |
| opt:tre | 27 | 0.89 | 41 |
| opt:promote | 23 | 0.00 | 3 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.17 | 1520 |
| opt:simplify | 60 | 1.21 | 1195 |
| opt:gvn | 34 | 1.16 | 435 |
| emit | 12 | 0.96 | 256 |
| vectorize-loops | 20 | 0.86 | 235 |
| unroll-loops | 20 | 0.95 | 204 |
| opt:licm | 21 | 1.53 | 175 |
| legalize-mid | 20 | 1.17 | 133 |
| dce | 26 | 0.92 | 102 |
| hoist-v128-constants | 20 | 0.91 | 101 |
| opt:unswitch | 21 | 1.03 | 66 |
| opt:sr | 21 | 2.08 | 57 |
| fold-loads | 27 | 0.88 | 50 |
| opt:tre | 25 | 0.95 | 39 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.60 | 20408 |
| opt:simplify | 125 | 0.94 | 3046 |
| emit | 39 | 1.22 | 1282 |
| opt:gvn | 64 | 0.94 | 865 |
| legalize-mid | 49 | 1.30 | 611 |
| unroll-loops | 49 | 0.96 | 474 |
| vectorize-loops | 49 | 0.92 | 408 |
| opt:licm | 50 | 0.88 | 285 |
| dce | 60 | 0.99 | 210 |
| hoist-v128-constants | 49 | 0.93 | 184 |
| fold-loads | 61 | 0.99 | 162 |
| opt:sr | 50 | 1.19 | 157 |
| opt:unswitch | 50 | 0.95 | 139 |
| opt:tre | 55 | 0.96 | 29 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 26 | 1.31 | 3078 |
| opt:simplify | 88 | 0.83 | 1467 |
| opt:gvn | 48 | 0.81 | 515 |
| emit | 26 | 1.05 | 443 |
| legalize-mid | 34 | 1.64 | 249 |
| vectorize-loops | 34 | 0.89 | 232 |
| unroll-loops | 34 | 0.77 | 208 |
| opt:licm | 35 | 0.80 | 166 |
| dce | 40 | 0.85 | 98 |
| hoist-v128-constants | 34 | 0.95 | 98 |
| fold-loads | 41 | 0.79 | 94 |
| opt:sr | 35 | 1.39 | 93 |
| opt:unswitch | 35 | 0.90 | 71 |
| opt:tre | 39 | 0.92 | 16 |

