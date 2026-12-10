# Compile time: js016-ct-before

2026-12-10T13:26:07.117Z, uu (linux-x64), commit 343a064, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 180838 → 164594 | 151078 | 786 | 118 | 2664 | 3691 | 5535 | 338 | 316 | 80 | 204 | 136 | 74 | 1855 | 464 | 2400 | 5030404 | 1005928 |
| js/richards | off | 157138 → 143137 | 132619 | 788 | 79 | 1685 | 2354 | 4343 | 295 | 211 | 54 | 115 | 118 | 47 | 1889 | 368 | 1535 | 4432746 | 886632 |
| js/deltablue | on | 204602 → 187369 | 173872 | 879 | 109 | 2254 | 3239 | 5428 | 408 | 253 | 91 | 151 | 157 | 27 | 1673 | 479 | 2588 | 5750218 | 1157600 |
| js/deltablue | off | 165653 → 151553 | 142856 | 891 | 79 | 1497 | 2203 | 3575 | 319 | 226 | 66 | 125 | 119 | 22 | 1297 | 283 | 1431 | 4731374 | 948192 |
| js/navier-stokes | on | 182070 → 165459 | 150450 | 833 | 49 | 1982 | 2780 | 4356 | 357 | 169 | 72 | 138 | 131 | 47 | 1495 | 375 | 1918 | 4988744 | 980552 |
| js/navier-stokes | off | 168577 → 153320 | 141121 | 832 | 75 | 1437 | 2405 | 3887 | 332 | 159 | 67 | 126 | 123 | 27 | 1350 | 391 | 1638 | 4706931 | 926792 |
| js/splay | on | 109634 → 96745 | 88751 | 1068 | 40 | 1518 | 1523 | 3066 | 205 | 107 | 28 | 86 | 85 | 10 | 1309 | 230 | 1207 | 3182063 | 661480 |
| js/splay | off | 94643 → 84318 | 78139 | 1060 | 33 | 1399 | 1428 | 2042 | 184 | 92 | 25 | 75 | 70 | 23 | 707 | 197 | 851 | 2831826 | 587160 |
| js/crypto | on | 347978 → 325089 | 304519 | 1021 | 146 | 94312 | 5717 | 62328 | 1072 | 12538 | 105 | 227 | 261 | 237 | 2767 | 982 | 45200 | 14044530 | 2987832 |
| js/crypto | off | 276451 → 261783 | 249266 | 1027 | 140 | 101068 | 3426 | 33596 | 890 | 11637 | 81 | 164 | 167 | 28 | 2255 | 870 | 18384 | 12281342 | 2590008 |
| js/acorn-parse | on | 596673 → 556830 | 530674 | 1966 | 486 | 23782 | 17192 | 54924 | 1387 | 3741 | 322 | 540 | 540 | 30 | 4954 | 1579 | 43201 | 19594528 | 3980488 |
| js/acorn-parse | off | 333502 → 328452 | 332570 | 1944 | 450 | 3296 | 3703 | 11991 | 833 | 3163 | 146 | 258 | 262 | 50 | 2739 | 738 | 4624 | 12435114 | 2484912 |
| js/react-ssr | on | 471788 → 433819 | 415914 | 1665 | 468 | 9998 | 13074 | 52014 | 1207 | 4017 | 197 | 328 | 325 | 40 | 3571 | 3067 | 40454 | 15792698 | 3181368 |
| js/react-ssr | off | 310993 → 306225 | 304070 | 1687 | 429 | 4927 | 4018 | 15991 | 784 | 3776 | 110 | 188 | 189 | 31 | 3580 | 631 | 7475 | 10484603 | 2025696 |
| js/semver-many | on | 264376 → 244147 | 229002 | 1391 | 115 | 6603 | 4612 | 30539 | 711 | 4244 | 121 | 197 | 197 | 44 | 1940 | 727 | 23062 | 9678089 | 1966808 |
| js/semver-many | off | 208376 → 195125 | 186545 | 1399 | 109 | 1970 | 2450 | 13737 | 577 | 3737 | 79 | 145 | 142 | 34 | 2389 | 543 | 6661 | 8122680 | 1642688 |
| js/picomatch-many | on | 302422 → 280977 | 265151 | 1176 | 143 | 4457 | 10174 | 41619 | 776 | 3684 | 114 | 232 | 232 | 43 | 3631 | 835 | 32837 | 10483811 | 2101472 |
| js/picomatch-many | off | 222527 → 219854 | 211829 | 1174 | 137 | 2368 | 3322 | 13071 | 533 | 3411 | 112 | 159 | 161 | 47 | 1814 | 541 | 6816 | 7298721 | 1408640 |
| js/cookie-many | on | 166641 → 149423 | 137505 | 1019 | 34 | 1435 | 2322 | 3819 | 322 | 144 | 80 | 119 | 130 | 17 | 1395 | 286 | 1643 | 4605853 | 917752 |
| js/cookie-many | off | 155974 → 141820 | 131135 | 1020 | 32 | 1247 | 2100 | 3385 | 297 | 138 | 77 | 110 | 112 | 14 | 1225 | 273 | 1430 | 4393898 | 876280 |
| rung/react | on | 458529 → 420956 | 403120 | 1099 | 299 | 9702 | 13021 | 48123 | 1176 | 3994 | 165 | 299 | 298 | 21 | 4983 | 1061 | 37290 | 15369595 | 3098200 |
| rung/react | off | 303344 → 297537 | 294896 | 1099 | 298 | 4974 | 3859 | 14520 | 755 | 3755 | 112 | 183 | 181 | 18 | 2376 | 595 | 7291 | 10202367 | 1979392 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 19 | 0.98 | 2399 |
| opt:simplify | 73 | 1.37 | 2131 |
| opt:gvn | 38 | 1.47 | 823 |
| emit | 19 | 1.03 | 411 |
| legalize-mid | 26 | 1.92 | 309 |
| vectorize-loops | 26 | 0.66 | 197 |
| opt:licm | 27 | 0.71 | 157 |
| unroll-loops | 26 | 0.89 | 129 |
| fold-loads | 29 | 1.26 | 115 |
| opt:unswitch | 26 | 1.18 | 103 |
| hoist-v128-constants | 26 | 0.98 | 74 |
| dce | 29 | 1.03 | 70 |
| opt:sr | 26 | 1.18 | 35 |
| opt:tre | 28 | 0.71 | 22 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 15 | 1.23 | 1533 |
| opt:simplify | 60 | 1.37 | 1310 |
| opt:gvn | 34 | 1.44 | 532 |
| emit | 15 | 1.04 | 323 |
| legalize-mid | 21 | 1.71 | 204 |
| unroll-loops | 21 | 0.92 | 111 |
| vectorize-loops | 21 | 0.93 | 109 |
| opt:licm | 22 | 0.81 | 106 |
| dce | 24 | 0.95 | 58 |
| hoist-v128-constants | 21 | 1.09 | 48 |
| opt:sr | 21 | 1.50 | 42 |
| fold-loads | 24 | 0.98 | 37 |
| opt:unswitch | 21 | 1.14 | 37 |
| opt:tre | 23 | 0.80 | 21 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 25 | 1.51 | 2588 |
| opt:simplify | 83 | 1.35 | 1874 |
| opt:gvn | 46 | 1.49 | 791 |
| emit | 25 | 1.16 | 403 |
| legalize-mid | 32 | 1.63 | 247 |
| unroll-loops | 32 | 1.03 | 150 |
| vectorize-loops | 32 | 1.02 | 143 |
| opt:licm | 33 | 0.96 | 91 |
| dce | 35 | 0.78 | 91 |
| hoist-v128-constants | 32 | 1.12 | 85 |
| fold-loads | 35 | 0.99 | 73 |
| opt:unswitch | 32 | 1.21 | 44 |
| opt:sr | 32 | 1.60 | 42 |
| opt:tre | 34 | 0.90 | 23 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.25 | 1431 |
| opt:simplify | 65 | 1.31 | 1251 |
| opt:gvn | 37 | 1.39 | 505 |
| emit | 18 | 0.98 | 226 |
| legalize-mid | 24 | 1.61 | 220 |
| vectorize-loops | 24 | 1.03 | 119 |
| unroll-loops | 24 | 0.86 | 113 |
| dce | 26 | 0.93 | 79 |
| opt:licm | 25 | 1.05 | 73 |
| hoist-v128-constants | 24 | 1.10 | 60 |
| opt:unswitch | 24 | 1.22 | 45 |
| fold-loads | 26 | 1.00 | 38 |
| opt:sr | 24 | 1.34 | 30 |
| opt:tre | 26 | 0.92 | 14 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 22 | 1.40 | 1917 |
| opt:simplify | 75 | 1.19 | 1551 |
| opt:gvn | 44 | 1.52 | 668 |
| emit | 22 | 1.23 | 323 |
| legalize-mid | 28 | 1.64 | 163 |
| vectorize-loops | 28 | 0.89 | 132 |
| unroll-loops | 28 | 0.93 | 126 |
| opt:licm | 29 | 1.14 | 119 |
| dce | 32 | 1.28 | 97 |
| fold-loads | 32 | 1.29 | 69 |
| hoist-v128-constants | 28 | 1.06 | 66 |
| opt:sr | 28 | 1.34 | 53 |
| opt:unswitch | 28 | 1.15 | 39 |
| opt:tre | 31 | 0.89 | 25 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.42 | 1637 |
| opt:simplify | 73 | 1.36 | 1394 |
| opt:gvn | 42 | 1.52 | 578 |
| emit | 21 | 1.19 | 344 |
| legalize-mid | 27 | 1.47 | 154 |
| vectorize-loops | 27 | 0.91 | 120 |
| unroll-loops | 27 | 0.88 | 116 |
| opt:licm | 28 | 1.15 | 81 |
| dce | 29 | 0.93 | 77 |
| hoist-v128-constants | 27 | 1.00 | 62 |
| opt:unswitch | 27 | 1.10 | 49 |
| fold-loads | 29 | 0.97 | 41 |
| opt:sr | 27 | 1.02 | 33 |
| opt:tre | 29 | 0.97 | 10 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 12 | 1.12 | 1207 |
| opt:simplify | 50 | 1.35 | 925 |
| opt:gvn | 27 | 1.41 | 342 |
| emit | 12 | 0.99 | 199 |
| legalize-mid | 19 | 2.07 | 104 |
| vectorize-loops | 19 | 0.71 | 83 |
| unroll-loops | 19 | 0.92 | 81 |
| dce | 22 | 0.95 | 59 |
| opt:licm | 20 | 1.05 | 44 |
| opt:sr | 19 | 1.24 | 29 |
| fold-loads | 22 | 1.04 | 28 |
| hoist-v128-constants | 19 | 0.98 | 25 |
| opt:unswitch | 19 | 1.04 | 22 |
| opt:tre | 21 | 0.93 | 6 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.27 | 851 |
| opt:simplify | 44 | 1.51 | 791 |
| opt:gvn | 25 | 1.29 | 337 |
| emit | 10 | 0.83 | 151 |
| legalize-mid | 16 | 1.66 | 89 |
| vectorize-loops | 16 | 0.86 | 72 |
| unroll-loops | 16 | 0.87 | 67 |
| dce | 19 | 1.14 | 59 |
| opt:licm | 17 | 0.91 | 57 |
| opt:sr | 16 | 1.86 | 25 |
| fold-loads | 19 | 0.96 | 24 |
| hoist-v128-constants | 16 | 0.99 | 22 |
| opt:unswitch | 16 | 1.11 | 20 |
| opt:tre | 18 | 0.91 | 5 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.73 | 45199 |
| legalize-mid | 48 | 1.89 | 12528 |
| opt:simplify | 118 | 1.32 | 3448 |
| opt:gvn | 68 | 1.35 | 1592 |
| emit | 39 | 1.24 | 879 |
| unroll-loops | 48 | 0.83 | 248 |
| vectorize-loops | 48 | 0.85 | 216 |
| fold-loads | 53 | 1.11 | 164 |
| opt:licm | 49 | 1.04 | 147 |
| dce | 53 | 0.97 | 116 |
| hoist-v128-constants | 48 | 0.94 | 95 |
| opt:unswitch | 48 | 1.02 | 68 |
| opt:sr | 48 | 1.06 | 45 |
| opt:tre | 52 | 0.96 | 19 |
| opt:idiom | 48 | -0.00 | 2 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.63 | 18382 |
| legalize-mid | 37 | 2.17 | 11628 |
| opt:simplify | 95 | 1.03 | 1996 |
| opt:gvn | 56 | 1.07 | 874 |
| emit | 31 | 1.17 | 783 |
| unroll-loops | 37 | 0.75 | 158 |
| vectorize-loops | 37 | 0.75 | 152 |
| opt:licm | 38 | 0.93 | 112 |
| fold-loads | 43 | 1.18 | 112 |
| dce | 43 | 0.93 | 87 |
| hoist-v128-constants | 37 | 0.84 | 73 |
| opt:unswitch | 37 | 0.68 | 63 |
| opt:sr | 37 | 0.94 | 39 |
| opt:tre | 40 | 0.94 | 16 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 105 | 1.72 | 43200 |
| opt:simplify | 265 | 1.36 | 9551 |
| opt:gvn | 137 | 1.52 | 6206 |
| legalize-mid | 117 | 1.66 | 3664 |
| emit | 105 | 1.11 | 1370 |
| unroll-loops | 117 | 1.05 | 523 |
| vectorize-loops | 117 | 1.02 | 522 |
| opt:licm | 118 | 1.13 | 357 |
| hoist-v128-constants | 117 | 1.17 | 304 |
| dce | 128 | 0.99 | 248 |
| opt:unswitch | 117 | 1.19 | 231 |
| opt:sr | 117 | 1.07 | 194 |
| fold-loads | 128 | 1.06 | 192 |
| opt:tre | 123 | 0.99 | 33 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 59 | 1.32 | 4622 |
| legalize-mid | 63 | 1.96 | 3153 |
| opt:simplify | 157 | 0.92 | 1806 |
| opt:gvn | 77 | 1.24 | 996 |
| emit | 59 | 1.13 | 600 |
| unroll-loops | 63 | 1.01 | 248 |
| vectorize-loops | 63 | 1.01 | 245 |
| opt:licm | 64 | 1.12 | 169 |
| dce | 78 | 0.98 | 139 |
| hoist-v128-constants | 63 | 1.07 | 130 |
| fold-loads | 78 | 0.98 | 115 |
| opt:unswitch | 63 | 1.19 | 87 |
| opt:sr | 63 | 0.22 | 30 |
| opt:tre | 66 | 0.93 | 18 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 46 | 1.81 | 40453 |
| opt:simplify | 128 | 1.31 | 7885 |
| opt:gvn | 68 | 1.45 | 4314 |
| legalize-mid | 54 | 1.92 | 4003 |
| emit | 46 | 1.29 | 2922 |
| vectorize-loops | 54 | 0.93 | 312 |
| unroll-loops | 54 | 0.95 | 308 |
| opt:licm | 55 | 1.01 | 196 |
| dce | 58 | 1.04 | 188 |
| hoist-v128-constants | 54 | 0.98 | 179 |
| fold-loads | 58 | 0.97 | 156 |
| opt:unswitch | 54 | 1.00 | 92 |
| opt:sr | 54 | 1.13 | 89 |
| opt:tre | 56 | 0.99 | 25 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.52 | 7475 |
| legalize-mid | 47 | 2.31 | 3766 |
| opt:simplify | 114 | 0.74 | 2083 |
| opt:gvn | 61 | 1.11 | 1270 |
| emit | 41 | 1.00 | 544 |
| unroll-loops | 47 | 0.75 | 179 |
| vectorize-loops | 47 | 0.76 | 179 |
| dce | 51 | 0.99 | 133 |
| opt:licm | 48 | 0.88 | 125 |
| fold-loads | 51 | 1.04 | 110 |
| hoist-v128-constants | 47 | 0.94 | 101 |
| opt:unswitch | 47 | 0.87 | 76 |
| opt:sr | 47 | 0.65 | 47 |
| opt:tre | 49 | 0.90 | 17 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 26 | 1.71 | 23061 |
| legalize-mid | 32 | 1.99 | 4236 |
| opt:simplify | 84 | 1.15 | 2461 |
| opt:gvn | 44 | 1.41 | 1538 |
| emit | 26 | 1.29 | 664 |
| unroll-loops | 32 | 0.99 | 189 |
| vectorize-loops | 32 | 1.01 | 189 |
| opt:licm | 33 | 1.05 | 128 |
| hoist-v128-constants | 32 | 1.12 | 90 |
| dce | 37 | 0.98 | 89 |
| fold-loads | 37 | 0.97 | 82 |
| opt:unswitch | 32 | 1.17 | 72 |
| opt:sr | 32 | 1.22 | 44 |
| opt:tre | 34 | 0.95 | 27 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 23 | 1.64 | 6661 |
| legalize-mid | 28 | 2.11 | 3731 |
| opt:simplify | 74 | 0.80 | 1339 |
| opt:gvn | 42 | 1.10 | 637 |
| emit | 23 | 1.20 | 480 |
| vectorize-loops | 28 | 0.85 | 138 |
| unroll-loops | 28 | 0.91 | 135 |
| dce | 32 | 0.92 | 97 |
| opt:licm | 29 | 1.02 | 91 |
| hoist-v128-constants | 28 | 1.04 | 73 |
| fold-loads | 32 | 0.96 | 54 |
| opt:unswitch | 28 | 1.10 | 44 |
| opt:tre | 31 | 0.84 | 33 |
| opt:sr | 28 | 0.66 | 32 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 33 | 1.72 | 32837 |
| opt:simplify | 99 | 1.38 | 5922 |
| legalize-mid | 40 | 1.90 | 3674 |
| opt:gvn | 53 | 1.52 | 3512 |
| emit | 33 | 1.18 | 737 |
| fold-loads | 44 | 0.91 | 539 |
| vectorize-loops | 40 | 0.98 | 223 |
| unroll-loops | 40 | 1.02 | 222 |
| opt:licm | 41 | 1.19 | 192 |
| dce | 44 | 0.98 | 116 |
| hoist-v128-constants | 40 | 1.10 | 105 |
| opt:unswitch | 40 | 1.17 | 90 |
| opt:sr | 40 | 0.73 | 85 |
| opt:tre | 42 | 0.97 | 18 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 28 | 1.39 | 6815 |
| legalize-mid | 34 | 2.15 | 3404 |
| opt:simplify | 86 | 1.00 | 1731 |
| opt:gvn | 47 | 1.28 | 1014 |
| emit | 28 | 1.11 | 485 |
| unroll-loops | 34 | 0.84 | 153 |
| vectorize-loops | 34 | 0.90 | 151 |
| opt:licm | 35 | 1.17 | 127 |
| hoist-v128-constants | 34 | 1.06 | 104 |
| dce | 37 | 0.95 | 81 |
| fold-loads | 37 | 1.12 | 79 |
| opt:unswitch | 34 | 1.18 | 53 |
| opt:sr | 34 | 0.62 | 42 |
| opt:tre | 36 | 0.91 | 13 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 1.36 | 1643 |
| opt:simplify | 66 | 1.32 | 1321 |
| opt:gvn | 36 | 1.36 | 578 |
| emit | 17 | 0.91 | 236 |
| legalize-mid | 24 | 1.61 | 139 |
| unroll-loops | 24 | 0.91 | 124 |
| vectorize-loops | 24 | 1.07 | 114 |
| hoist-v128-constants | 24 | 0.99 | 75 |
| opt:licm | 25 | 1.07 | 73 |
| dce | 26 | 0.93 | 58 |
| fold-loads | 26 | 0.98 | 44 |
| opt:unswitch | 24 | 1.17 | 42 |
| opt:sr | 24 | 1.43 | 31 |
| opt:tre | 26 | 0.94 | 10 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 17 | 1.17 | 1430 |
| opt:simplify | 63 | 1.37 | 1182 |
| opt:gvn | 36 | 1.42 | 512 |
| emit | 17 | 1.03 | 236 |
| legalize-mid | 23 | 1.82 | 133 |
| unroll-loops | 23 | 0.94 | 107 |
| vectorize-loops | 23 | 0.86 | 105 |
| dce | 25 | 1.06 | 89 |
| opt:licm | 24 | 0.93 | 75 |
| hoist-v128-constants | 23 | 1.00 | 72 |
| fold-loads | 25 | 0.96 | 42 |
| opt:sr | 23 | 1.14 | 33 |
| opt:unswitch | 23 | 1.10 | 31 |
| opt:tre | 25 | 0.91 | 9 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.78 | 37289 |
| opt:simplify | 121 | 1.31 | 7947 |
| opt:gvn | 64 | 1.45 | 4225 |
| legalize-mid | 50 | 1.94 | 3980 |
| emit | 43 | 1.12 | 915 |
| unroll-loops | 50 | 0.94 | 284 |
| vectorize-loops | 50 | 0.93 | 282 |
| opt:licm | 51 | 0.97 | 179 |
| dce | 55 | 1.02 | 165 |
| fold-loads | 55 | 1.02 | 155 |
| hoist-v128-constants | 50 | 1.04 | 125 |
| opt:unswitch | 50 | 0.99 | 92 |
| opt:sr | 50 | 1.08 | 91 |
| opt:tre | 52 | 0.98 | 24 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.52 | 7290 |
| legalize-mid | 45 | 2.32 | 3742 |
| opt:simplify | 108 | 0.75 | 2040 |
| opt:gvn | 60 | 1.11 | 1181 |
| emit | 39 | 1.01 | 512 |
| vectorize-loops | 45 | 0.72 | 174 |
| unroll-loops | 45 | 0.74 | 172 |
| dce | 47 | 1.02 | 130 |
| opt:licm | 46 | 0.89 | 128 |
| hoist-v128-constants | 45 | 0.82 | 103 |
| fold-loads | 47 | 0.96 | 80 |
| opt:sr | 45 | 0.50 | 66 |
| opt:unswitch | 45 | 0.89 | 55 |
| opt:tre | 47 | 0.88 | 16 |

## The synthetic function big (inline caches on): ms per pass on it, and each pass's slope over k

| k | values | opt:simplify | opt:tre | opt:gvn | opt:licm | opt:unswitch | opt:sr | legalize-mid | hoist-v128-constants | vectorize-loops | unroll-loops | fold-loads | dce | allocate | emit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 10048 | 290 | 1 | 199 | 10 | 7 | 0 | 15 | 8 | 14 | 12 | 3 | 4 | 191 | 27 |
| 128 | 20080 | 1141 | 2 | 875 | 41 | 31 | 0 | 11 | 32 | 43 | 41 | 5 | 7 | 538 | 86 |
| 256 | 40144 | 3996 | 3 | 3303 | 146 | 118 | 0 | 27 | 117 | 138 | 148 | 10 | 14 | 1752 | 317 |
| 512 | 80272 | 18350 | 8 | 15818 | 753 | 597 | 1 | 71 | 619 | 656 | 666 | 17 | 31 | 6878 | 1306 |
| 1024 | 160528 | 248780 | 18 | 154819 | 4094 | 3251 | 5 | 219 | 3211 | 3380 | 3387 | 66 | 67 | 29455 | 6863 |
| slope |  | 2.35 | 1.22 | 2.34 | 2.17 | 2.19 | 1.52 | 1.04 | 2.16 | 1.97 | 2.03 | 1.13 | 1.08 | 1.82 | 1.99 |

## The synthetic function big (inline caches off): ms per pass on it, and each pass's slope over k

| k | values | opt:simplify | opt:tre | opt:gvn | opt:licm | opt:unswitch | opt:sr | legalize-mid | hoist-v128-constants | vectorize-loops | unroll-loops | fold-loads | dce | allocate | emit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 5585 | 621 | 0 | 85 | 7 | 5 | 0 | 3 | 5 | 7 | 7 | 1 | 2 | 39 | 17 |
| 128 | 11153 | 470 | 1 | 346 | 26 | 19 | 0 | 8 | 21 | 24 | 25 | 4 | 4 | 105 | 54 |
| 256 | 22289 | 1771 | 1 | 1432 | 107 | 78 | 0 | 19 | 89 | 86 | 90 | 6 | 36 | 332 | 196 |
| 512 | 44561 | 7189 | 4 | 5930 | 528 | 394 | 0 | 57 | 413 | 413 | 413 | 11 | 20 | 1187 | 906 |
| 1024 | 89105 | 37270 | 9 | 41665 | 2720 | 2047 | 2 | 184 | 2062 | 2138 | 2142 | 48 | 36 | 5276 | 4271 |
| slope |  | 1.58 | 1.23 | 2.20 | 2.16 | 2.18 | 1.31 | 1.44 | 2.14 | 2.05 | 2.04 | 1.16 | 1.07 | 1.77 | 2.01 |

