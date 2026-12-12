# Compile time: js018i-ct-after

2026-12-12T00:53:39.085Z, uu (linux-x64), commit ff1540c+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 185556 → 167672 | 150820 | 798 | 131 | 3770 | 4342 | 7842 | 336 | 289 | 141 | 357 | 247 | 108 | 126 | 3130 | 707 | 2723 | 4988835 | 978872 |
| js/richards | off | 156918 → 141809 | 129097 | 791 | 69 | 2605 | 4201 | 5701 | 292 | 192 | 105 | 224 | 218 | 100 | 114 | 2294 | 582 | 1860 | 4277973 | 843192 |
| js/deltablue | on | 208727 → 190880 | 173637 | 891 | 117 | 3398 | 3820 | 7982 | 496 | 273 | 142 | 286 | 299 | 45 | 149 | 3328 | 733 | 2711 | 5690388 | 1122344 |
| js/deltablue | off | 162502 → 148482 | 137469 | 949 | 147 | 3511 | 2912 | 5831 | 315 | 181 | 115 | 248 | 242 | 32 | 120 | 2625 | 515 | 1738 | 4497187 | 888360 |
| js/navier-stokes | on | 188841 → 169875 | 151009 | 845 | 90 | 3622 | 3136 | 6842 | 354 | 180 | 144 | 255 | 234 | 76 | 126 | 2768 | 599 | 2447 | 4999577 | 953488 |
| js/navier-stokes | off | 167026 → 150493 | 136150 | 840 | 62 | 3691 | 3044 | 5821 | 322 | 170 | 111 | 237 | 241 | 33 | 106 | 2224 | 589 | 2096 | 4507413 | 875152 |
| js/splay | on | 114947 → 101077 | 90570 | 1233 | 49 | 2713 | 2378 | 4698 | 219 | 153 | 95 | 210 | 204 | 29 | 82 | 2090 | 328 | 1497 | 3208135 | 654368 |
| js/splay | off | 96012 → 84769 | 76851 | 1256 | 38 | 2393 | 1819 | 3172 | 256 | 96 | 69 | 154 | 154 | 21 | 44 | 1278 | 283 | 1066 | 2751066 | 563656 |
| js/crypto | on | 331320 → 304904 | 279724 | 1136 | 222 | 9582 | 5357 | 27630 | 915 | 727 | 165 | 367 | 420 | 53 | 190 | 4442 | 2079 | 19165 | 11999208 | 2420184 |
| js/crypto | off | 205748 → 190084 | 175818 | 1030 | 156 | 3661 | 3635 | 7126 | 418 | 272 | 166 | 239 | 243 | 63 | 90 | 2435 | 592 | 3012 | 6052778 | 1174400 |
| js/acorn-parse | on | 619440 → 574415 | 542812 | 1970 | 623 | 9004 | 8897 | 28637 | 1423 | 967 | 280 | 601 | 619 | 93 | 320 | 7264 | 2000 | 16462 | 19736603 | 3924952 |
| js/acorn-parse | off | 262081 → 256917 | 263543 | 1983 | 514 | 4995 | 4848 | 7972 | 618 | 306 | 183 | 270 | 286 | 75 | 117 | 3362 | 742 | 2613 | 9790649 | 2023696 |
| js/react-ssr | on | 473412 → 439880 | 409181 | 1767 | 656 | 8820 | 5911 | 36912 | 1315 | 981 | 265 | 528 | 507 | 34 | 202 | 6303 | 1904 | 26160 | 15977229 | 3096968 |
| js/react-ssr | off | 228444 → 227267 | 227015 | 1700 | 559 | 4740 | 3128 | 8460 | 501 | 341 | 161 | 271 | 256 | 27 | 73 | 3177 | 615 | 3520 | 7112991 | 1363752 |
| js/semver-many | on | 276053 → 251203 | 231830 | 1408 | 127 | 5314 | 3341 | 15098 | 735 | 457 | 185 | 302 | 311 | 44 | 115 | 3433 | 921 | 9314 | 9888870 | 1968416 |
| js/semver-many | off | 170838 → 156300 | 146515 | 1423 | 139 | 3808 | 2434 | 5291 | 347 | 177 | 154 | 224 | 247 | 78 | 94 | 2130 | 434 | 1737 | 4780028 | 939792 |
| js/picomatch-many | on | 308191 → 285721 | 264030 | 1200 | 230 | 5185 | 4310 | 16377 | 769 | 522 | 174 | 422 | 424 | 93 | 202 | 3920 | 1163 | 9432 | 10419062 | 2041640 |
| js/picomatch-many | off | 182205 → 179977 | 172715 | 1196 | 186 | 3953 | 3233 | 8911 | 405 | 229 | 174 | 267 | 283 | 84 | 105 | 4615 | 620 | 2519 | 5513860 | 1070288 |
| js/cookie-many | on | 168678 → 150241 | 135832 | 1049 | 78 | 2520 | 2561 | 5140 | 315 | 165 | 109 | 223 | 212 | 68 | 83 | 2146 | 367 | 1750 | 4517315 | 882584 |
| js/cookie-many | off | 154931 → 139858 | 127400 | 1040 | 39 | 2314 | 2489 | 5068 | 316 | 143 | 111 | 190 | 194 | 37 | 73 | 2293 | 398 | 1615 | 4226446 | 828736 |
| rung/react | on | 460234 → 426849 | 396844 | 1138 | 393 | 8029 | 6463 | 26919 | 1283 | 915 | 255 | 509 | 495 | 124 | 236 | 5918 | 1478 | 16958 | 15569846 | 3017896 |
| rung/react | off | 223879 → 220320 | 219385 | 1132 | 365 | 4868 | 4064 | 8008 | 485 | 316 | 153 | 277 | 300 | 75 | 96 | 2987 | 653 | 3134 | 6908650 | 1321552 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.32 | 2723 |
| opt:simplify | 75 | 0.81 | 2391 |
| opt:gvn | 39 | 0.79 | 803 |
| emit | 14 | 1.03 | 623 |
| vectorize-loops | 25 | 0.82 | 343 |
| legalize-mid | 25 | 1.41 | 275 |
| opt:licm | 26 | 0.71 | 266 |
| unroll-loops | 25 | 0.94 | 232 |
| fold-loads | 35 | 1.06 | 178 |
| dce | 34 | 0.83 | 153 |
| hoist-v128-constants | 25 | 1.02 | 128 |
| split-branches | 25 | 1.02 | 112 |
| opt:unswitch | 25 | 1.43 | 97 |
| opt:sr | 25 | 1.63 | 81 |
| opt:tre | 31 | 0.93 | 30 |
| opt:idiom | 25 | 0.00 | 14 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 1.02 | 1859 |
| opt:simplify | 56 | 1.07 | 1740 |
| opt:gvn | 32 | 0.86 | 947 |
| opt:licm | 19 | 0.92 | 533 |
| emit | 9 | 0.92 | 528 |
| opt:unswitch | 18 | 1.52 | 364 |
| vectorize-loops | 18 | 1.07 | 212 |
| unroll-loops | 18 | 0.84 | 205 |
| legalize-mid | 18 | 0.95 | 174 |
| dce | 24 | 0.99 | 131 |
| fold-loads | 25 | 0.95 | 117 |
| opt:sr | 18 | 2.15 | 111 |
| split-branches | 18 | 0.94 | 102 |
| hoist-v128-constants | 18 | 1.81 | 93 |
| opt:tre | 24 | 0.80 | 40 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 1.43 | 2711 |
| opt:simplify | 82 | 1.00 | 2035 |
| emit | 19 | 1.17 | 655 |
| opt:gvn | 45 | 0.90 | 613 |
| unroll-loops | 29 | 1.03 | 282 |
| vectorize-loops | 29 | 0.89 | 270 |
| legalize-mid | 29 | 1.14 | 257 |
| opt:licm | 30 | 0.98 | 221 |
| dce | 37 | 1.19 | 197 |
| fold-loads | 38 | 0.94 | 137 |
| hoist-v128-constants | 29 | 0.92 | 127 |
| split-branches | 29 | 0.97 | 120 |
| opt:sr | 29 | 1.62 | 90 |
| opt:unswitch | 29 | 0.91 | 87 |
| opt:tre | 35 | 0.85 | 53 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.12 | 1737 |
| opt:simplify | 56 | 0.84 | 1497 |
| opt:gvn | 33 | 1.11 | 522 |
| emit | 10 | 0.91 | 457 |
| vectorize-loops | 18 | 0.94 | 234 |
| unroll-loops | 18 | 0.87 | 229 |
| opt:licm | 19 | 0.83 | 198 |
| dce | 25 | 0.93 | 186 |
| legalize-mid | 18 | 1.13 | 167 |
| hoist-v128-constants | 18 | 1.05 | 102 |
| split-branches | 18 | 0.90 | 95 |
| opt:unswitch | 18 | 1.01 | 93 |
| opt:sr | 18 | 1.99 | 78 |
| fold-loads | 26 | 0.93 | 69 |
| opt:tre | 25 | 0.71 | 22 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 16 | 1.36 | 2446 |
| opt:simplify | 73 | 0.98 | 1789 |
| emit | 16 | 1.12 | 530 |
| opt:gvn | 41 | 0.91 | 527 |
| vectorize-loops | 25 | 1.04 | 241 |
| unroll-loops | 25 | 0.93 | 222 |
| opt:licm | 26 | 1.17 | 176 |
| legalize-mid | 25 | 1.26 | 168 |
| dce | 32 | 0.96 | 146 |
| hoist-v128-constants | 25 | 1.00 | 131 |
| split-branches | 25 | 0.96 | 106 |
| fold-loads | 33 | 0.91 | 100 |
| opt:unswitch | 25 | 1.05 | 79 |
| opt:sr | 25 | 1.41 | 78 |
| opt:tre | 31 | 0.93 | 29 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.06 | 2094 |
| opt:simplify | 67 | 1.07 | 1519 |
| emit | 14 | 0.98 | 541 |
| opt:gvn | 40 | 0.88 | 516 |
| opt:licm | 25 | 1.13 | 253 |
| unroll-loops | 24 | 0.94 | 227 |
| vectorize-loops | 24 | 0.87 | 225 |
| legalize-mid | 24 | 1.20 | 157 |
| dce | 30 | 0.98 | 155 |
| hoist-v128-constants | 24 | 1.01 | 100 |
| split-branches | 24 | 1.03 | 92 |
| opt:sr | 24 | 1.58 | 91 |
| opt:unswitch | 24 | 0.95 | 74 |
| fold-loads | 31 | 1.02 | 67 |
| opt:tre | 30 | 0.89 | 15 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 9 | 1.33 | 1496 |
| opt:simplify | 51 | 0.95 | 1253 |
| opt:gvn | 27 | 0.96 | 424 |
| emit | 9 | 0.82 | 287 |
| vectorize-loops | 18 | 1.14 | 199 |
| unroll-loops | 18 | 0.97 | 193 |
| dce | 23 | 0.97 | 142 |
| legalize-mid | 18 | 1.45 | 141 |
| opt:licm | 19 | 1.07 | 128 |
| opt:sr | 18 | 1.85 | 90 |
| hoist-v128-constants | 18 | 1.02 | 84 |
| split-branches | 18 | 1.13 | 70 |
| opt:unswitch | 18 | 0.88 | 65 |
| fold-loads | 24 | 1.01 | 53 |
| opt:tre | 23 | 0.91 | 10 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 6 | 1.13 | 1066 |
| opt:simplify | 39 | 1.09 | 968 |
| opt:gvn | 22 | 0.96 | 305 |
| emit | 6 | 1.28 | 223 |
| unroll-loops | 13 | 1.00 | 146 |
| vectorize-loops | 13 | 0.83 | 146 |
| opt:licm | 14 | 1.05 | 97 |
| legalize-mid | 13 | 1.17 | 88 |
| opt:unswitch | 13 | 1.58 | 84 |
| dce | 19 | 0.89 | 66 |
| hoist-v128-constants | 13 | 0.94 | 62 |
| opt:sr | 13 | 2.25 | 61 |
| fold-loads | 20 | 1.02 | 37 |
| split-branches | 13 | 1.05 | 37 |
| opt:tre | 18 | 0.98 | 8 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 34 | 1.55 | 19164 |
| opt:simplify | 122 | 1.06 | 3246 |
| emit | 34 | 0.96 | 1984 |
| opt:gvn | 71 | 0.90 | 856 |
| legalize-mid | 47 | 1.31 | 708 |
| unroll-loops | 47 | 0.88 | 398 |
| vectorize-loops | 47 | 0.88 | 347 |
| opt:licm | 48 | 0.98 | 287 |
| dce | 58 | 0.95 | 277 |
| fold-loads | 59 | 0.97 | 202 |
| split-branches | 47 | 0.89 | 166 |
| hoist-v128-constants | 47 | 0.80 | 123 |
| opt:unswitch | 48 | 0.74 | 122 |
| opt:sr | 48 | 1.12 | 114 |
| opt:tre | 56 | 0.87 | 34 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.52 | 3011 |
| opt:simplify | 84 | 1.03 | 2134 |
| emit | 20 | 0.84 | 526 |
| opt:gvn | 52 | 0.92 | 484 |
| legalize-mid | 32 | 1.48 | 256 |
| opt:licm | 33 | 1.01 | 227 |
| vectorize-loops | 32 | 0.73 | 225 |
| unroll-loops | 32 | 0.83 | 219 |
| hoist-v128-constants | 32 | 0.66 | 151 |
| dce | 38 | 0.93 | 124 |
| fold-loads | 39 | 1.02 | 111 |
| split-branches | 32 | 0.74 | 77 |
| opt:unswitch | 32 | 0.81 | 66 |
| opt:sr | 32 | 1.07 | 65 |
| opt:tre | 38 | 0.97 | 35 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 107 | 1.63 | 16461 |
| opt:simplify | 277 | 0.99 | 5088 |
| emit | 107 | 1.08 | 1763 |
| opt:gvn | 141 | 0.98 | 1168 |
| legalize-mid | 123 | 1.24 | 934 |
| unroll-loops | 123 | 0.98 | 588 |
| vectorize-loops | 123 | 0.95 | 570 |
| dce | 137 | 0.96 | 417 |
| opt:sr | 123 | 0.89 | 360 |
| opt:licm | 124 | 0.97 | 331 |
| split-branches | 123 | 0.84 | 286 |
| hoist-v128-constants | 123 | 0.97 | 248 |
| fold-loads | 138 | 1.04 | 245 |
| opt:unswitch | 123 | 0.98 | 152 |
| opt:tre | 130 | 0.99 | 87 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.29 | 2612 |
| opt:simplify | 122 | 0.87 | 2542 |
| emit | 41 | 1.04 | 608 |
| opt:gvn | 60 | 1.04 | 580 |
| legalize-mid | 45 | 0.99 | 289 |
| unroll-loops | 45 | 0.95 | 269 |
| vectorize-loops | 45 | 0.79 | 254 |
| dce | 60 | 1.04 | 211 |
| opt:licm | 46 | 0.95 | 201 |
| fold-loads | 61 | 0.95 | 175 |
| hoist-v128-constants | 45 | 0.93 | 168 |
| split-branches | 45 | 0.76 | 101 |
| opt:tre | 52 | 0.79 | 92 |
| opt:unswitch | 45 | 0.95 | 87 |
| opt:sr | 45 | 0.68 | 54 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 40 | 1.61 | 26127 |
| opt:simplify | 128 | 0.99 | 3592 |
| emit | 40 | 1.14 | 1774 |
| opt:gvn | 64 | 0.97 | 953 |
| legalize-mid | 50 | 1.29 | 950 |
| vectorize-loops | 50 | 0.90 | 497 |
| unroll-loops | 50 | 0.94 | 480 |
| dce | 61 | 0.97 | 330 |
| opt:licm | 51 | 0.97 | 325 |
| hoist-v128-constants | 50 | 0.83 | 238 |
| fold-loads | 62 | 1.00 | 220 |
| opt:sr | 50 | 1.24 | 189 |
| split-branches | 50 | 0.88 | 160 |
| opt:unswitch | 50 | 0.92 | 125 |
| opt:tre | 56 | 0.99 | 32 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.30 | 3519 |
| opt:simplify | 98 | 0.75 | 1719 |
| opt:gvn | 53 | 1.02 | 547 |
| emit | 31 | 0.92 | 544 |
| legalize-mid | 39 | 1.64 | 327 |
| vectorize-loops | 39 | 0.76 | 254 |
| unroll-loops | 39 | 0.86 | 241 |
| dce | 50 | 1.13 | 205 |
| opt:licm | 40 | 0.94 | 179 |
| hoist-v128-constants | 39 | 0.77 | 146 |
| fold-loads | 51 | 0.91 | 136 |
| opt:sr | 39 | 1.60 | 83 |
| opt:unswitch | 39 | 0.94 | 68 |
| split-branches | 39 | 0.80 | 61 |
| opt:tre | 45 | 0.86 | 17 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.56 | 9314 |
| opt:simplify | 82 | 0.93 | 1932 |
| emit | 18 | 1.22 | 849 |
| opt:gvn | 42 | 0.92 | 554 |
| legalize-mid | 28 | 1.37 | 442 |
| unroll-loops | 28 | 0.89 | 294 |
| vectorize-loops | 28 | 0.95 | 285 |
| dce | 37 | 0.99 | 203 |
| hoist-v128-constants | 28 | 0.73 | 171 |
| opt:licm | 29 | 0.76 | 164 |
| fold-loads | 38 | 1.14 | 152 |
| opt:sr | 28 | 1.30 | 100 |
| split-branches | 28 | 1.04 | 100 |
| opt:unswitch | 28 | 0.81 | 67 |
| opt:tre | 34 | 0.97 | 19 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.50 | 1736 |
| opt:simplify | 64 | 0.89 | 1246 |
| opt:gvn | 36 | 1.04 | 477 |
| emit | 14 | 0.86 | 390 |
| unroll-loops | 21 | 0.82 | 232 |
| vectorize-loops | 21 | 0.90 | 210 |
| legalize-mid | 21 | 1.27 | 163 |
| opt:licm | 22 | 1.14 | 141 |
| hoist-v128-constants | 21 | 0.92 | 139 |
| dce | 31 | 1.11 | 108 |
| fold-loads | 32 | 1.38 | 95 |
| opt:unswitch | 21 | 0.94 | 73 |
| split-branches | 21 | 0.82 | 70 |
| opt:sr | 21 | 1.34 | 54 |
| opt:tre | 28 | 0.85 | 13 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.44 | 9431 |
| opt:simplify | 96 | 1.03 | 2456 |
| emit | 27 | 1.17 | 1058 |
| opt:gvn | 51 | 0.98 | 679 |
| legalize-mid | 37 | 1.37 | 503 |
| unroll-loops | 37 | 0.96 | 402 |
| vectorize-loops | 37 | 0.95 | 396 |
| opt:licm | 38 | 1.00 | 283 |
| dce | 44 | 0.97 | 217 |
| split-branches | 37 | 0.99 | 175 |
| hoist-v128-constants | 37 | 0.97 | 155 |
| opt:sr | 37 | 0.58 | 147 |
| fold-loads | 45 | 0.97 | 145 |
| opt:unswitch | 37 | 0.97 | 95 |
| opt:tre | 43 | 0.98 | 52 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.25 | 2518 |
| opt:simplify | 80 | 0.96 | 1666 |
| opt:gvn | 44 | 0.97 | 560 |
| emit | 21 | 1.00 | 541 |
| unroll-loops | 30 | 0.90 | 265 |
| vectorize-loops | 30 | 0.80 | 250 |
| legalize-mid | 30 | 1.09 | 212 |
| opt:licm | 31 | 1.09 | 207 |
| hoist-v128-constants | 30 | 0.88 | 156 |
| dce | 37 | 0.97 | 143 |
| fold-loads | 38 | 1.21 | 138 |
| opt:unswitch | 30 | 1.02 | 84 |
| opt:sr | 30 | 1.40 | 84 |
| split-branches | 30 | 0.73 | 77 |
| opt:tre | 36 | 1.00 | 16 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.15 | 1750 |
| opt:simplify | 64 | 0.96 | 1317 |
| opt:gvn | 35 | 1.01 | 470 |
| emit | 11 | 1.01 | 324 |
| vectorize-loops | 21 | 0.96 | 211 |
| unroll-loops | 21 | 0.91 | 200 |
| dce | 28 | 0.97 | 171 |
| legalize-mid | 21 | 1.13 | 151 |
| opt:licm | 22 | 0.92 | 141 |
| hoist-v128-constants | 21 | 0.59 | 97 |
| opt:unswitch | 21 | 0.94 | 75 |
| opt:sr | 21 | 1.59 | 68 |
| fold-loads | 29 | 0.96 | 68 |
| split-branches | 21 | 1.09 | 61 |
| opt:tre | 27 | 1.01 | 37 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.40 | 1615 |
| opt:simplify | 58 | 1.11 | 1323 |
| opt:gvn | 33 | 1.09 | 442 |
| emit | 10 | 0.35 | 359 |
| unroll-loops | 19 | 1.03 | 182 |
| vectorize-loops | 19 | 1.20 | 178 |
| dce | 26 | 0.93 | 138 |
| opt:licm | 20 | 1.10 | 135 |
| legalize-mid | 19 | 1.56 | 130 |
| fold-loads | 27 | 0.90 | 123 |
| hoist-v128-constants | 19 | 1.02 | 101 |
| opt:sr | 19 | 1.91 | 67 |
| opt:unswitch | 19 | 1.09 | 66 |
| split-branches | 19 | 0.90 | 61 |
| opt:tre | 25 | 0.97 | 15 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.58 | 16957 |
| opt:simplify | 123 | 0.97 | 3738 |
| emit | 37 | 1.21 | 1308 |
| opt:gvn | 62 | 0.95 | 1088 |
| legalize-mid | 48 | 1.36 | 887 |
| vectorize-loops | 48 | 0.91 | 479 |
| unroll-loops | 48 | 0.86 | 467 |
| dce | 58 | 1.05 | 362 |
| opt:licm | 49 | 0.95 | 342 |
| fold-loads | 59 | 1.01 | 260 |
| hoist-v128-constants | 48 | 0.84 | 226 |
| split-branches | 48 | 0.95 | 207 |
| opt:sr | 48 | 1.24 | 193 |
| opt:unswitch | 48 | 0.91 | 143 |
| opt:tre | 54 | 0.99 | 34 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.40 | 3133 |
| opt:simplify | 95 | 0.87 | 2323 |
| emit | 29 | 1.02 | 584 |
| opt:gvn | 52 | 0.86 | 540 |
| legalize-mid | 38 | 1.40 | 302 |
| unroll-loops | 38 | 0.67 | 272 |
| vectorize-loops | 38 | 0.89 | 259 |
| opt:licm | 39 | 0.81 | 205 |
| dce | 47 | 0.97 | 205 |
| hoist-v128-constants | 38 | 0.93 | 136 |
| fold-loads | 48 | 1.02 | 126 |
| opt:unswitch | 38 | 0.79 | 83 |
| opt:sr | 38 | 1.37 | 83 |
| split-branches | 38 | 0.89 | 77 |
| opt:tre | 44 | 1.07 | 41 |

