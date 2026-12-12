# Compile time: js018i-ct-before

2026-12-12T00:52:55.769Z, uu (linux-x64), commit c028429, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/richards | on | 185353 → 166586 | 150370 | 803 | 142 | 4786 | 5040 | 8507 | 349 | 331 | 147 | 410 | 256 | 119 | 118 | 3109 | 863 | 3139 | 4976914 | 974696 |
| js/richards | off | 156669 → 141567 | 128916 | 796 | 86 | 2388 | 3667 | 5393 | 292 | 217 | 93 | 211 | 192 | 69 | 85 | 2339 | 503 | 1671 | 4272828 | 843032 |
| js/deltablue | on | 208524 → 188838 | 172857 | 891 | 130 | 2942 | 4717 | 6745 | 399 | 241 | 150 | 255 | 261 | 45 | 136 | 2730 | 621 | 2292 | 5673038 | 1122264 |
| js/deltablue | off | 162253 → 148240 | 137288 | 894 | 114 | 2381 | 2878 | 5941 | 324 | 157 | 103 | 231 | 225 | 36 | 114 | 2726 | 521 | 1815 | 4492012 | 888208 |
| js/navier-stokes | on | 188638 → 169527 | 150815 | 865 | 111 | 3037 | 5067 | 6822 | 352 | 162 | 139 | 235 | 236 | 82 | 110 | 2870 | 605 | 2369 | 4997367 | 953408 |
| js/navier-stokes | off | 166777 → 150251 | 135969 | 841 | 69 | 2722 | 3096 | 5483 | 313 | 205 | 121 | 250 | 243 | 87 | 90 | 2328 | 470 | 1675 | 4502267 | 875000 |
| js/splay | on | 114787 → 100279 | 90245 | 1206 | 63 | 2331 | 3204 | 4313 | 217 | 119 | 60 | 177 | 164 | 38 | 96 | 1768 | 346 | 1538 | 3200913 | 654288 |
| js/splay | off | 95638 → 84382 | 76536 | 1308 | 38 | 2781 | 1776 | 3033 | 186 | 86 | 73 | 128 | 119 | 18 | 46 | 1415 | 255 | 885 | 2741749 | 563352 |
| js/crypto | on | 331117 → 304198 | 279407 | 1046 | 187 | 8327 | 5257 | 27892 | 926 | 703 | 212 | 391 | 385 | 98 | 183 | 4763 | 1323 | 19815 | 11993903 | 2420104 |
| js/crypto | off | 205499 → 189842 | 175637 | 1034 | 220 | 4208 | 3707 | 7845 | 421 | 274 | 197 | 348 | 348 | 89 | 136 | 2836 | 511 | 3092 | 6047614 | 1174248 |
| js/acorn-parse | on | 619237 → 569019 | 540889 | 1968 | 564 | 7580 | 6343 | 24759 | 1510 | 954 | 344 | 671 | 671 | 47 | 275 | 7032 | 1595 | 13097 | 19707042 | 3920776 |
| js/acorn-parse | off | 261832 → 256675 | 263362 | 1978 | 573 | 5466 | 3447 | 8029 | 622 | 344 | 150 | 281 | 317 | 66 | 112 | 3429 | 672 | 2644 | 9785428 | 2019440 |
| js/react-ssr | on | 473209 → 427848 | 405011 | 1703 | 536 | 6859 | 4619 | 28451 | 1315 | 816 | 250 | 489 | 487 | 36 | 167 | 7949 | 1511 | 16723 | 15784641 | 3060024 |
| js/react-ssr | off | 228195 → 227025 | 226834 | 1775 | 646 | 4500 | 3732 | 8898 | 516 | 346 | 156 | 292 | 274 | 82 | 101 | 3368 | 698 | 3557 | 7107879 | 1359504 |
| js/semver-many | on | 275850 → 250653 | 231564 | 1414 | 174 | 5722 | 3408 | 17704 | 759 | 522 | 176 | 292 | 309 | 62 | 135 | 6098 | 1021 | 9072 | 9883100 | 1968336 |
| js/semver-many | off | 170589 → 156058 | 146334 | 1419 | 161 | 2677 | 2448 | 4877 | 339 | 182 | 133 | 230 | 239 | 54 | 69 | 2052 | 411 | 1493 | 4774875 | 939640 |
| js/picomatch-many | on | 307988 → 281883 | 262678 | 1191 | 159 | 4906 | 3943 | 17926 | 764 | 471 | 173 | 300 | 338 | 30 | 143 | 3765 | 1059 | 11618 | 10393092 | 2037464 |
| js/picomatch-many | off | 181956 → 179735 | 172534 | 1192 | 180 | 3464 | 2655 | 6053 | 399 | 179 | 145 | 221 | 222 | 55 | 76 | 2240 | 489 | 2413 | 5508703 | 1070136 |
| js/cookie-many | on | 168475 → 149741 | 135584 | 1040 | 31 | 2140 | 2399 | 5110 | 319 | 146 | 99 | 202 | 203 | 30 | 71 | 2080 | 427 | 1842 | 4512288 | 882504 |
| js/cookie-many | off | 154682 → 139616 | 127219 | 1039 | 29 | 2052 | 2560 | 4928 | 317 | 144 | 100 | 224 | 235 | 35 | 89 | 2145 | 383 | 1561 | 4221293 | 828584 |
| rung/react | on | 460031 → 415433 | 392884 | 1122 | 375 | 7895 | 5787 | 31251 | 1257 | 936 | 250 | 480 | 540 | 38 | 192 | 9870 | 1565 | 17352 | 15378213 | 2985048 |
| rung/react | off | 223630 → 220078 | 219204 | 1123 | 396 | 4849 | 3520 | 8889 | 504 | 438 | 139 | 287 | 291 | 33 | 117 | 3484 | 562 | 3524 | 6903463 | 1321392 |

## js/richards (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.28 | 3138 |
| opt:simplify | 75 | 0.92 | 2706 |
| opt:gvn | 39 | 0.98 | 911 |
| emit | 14 | 0.88 | 775 |
| vectorize-loops | 25 | 0.79 | 392 |
| opt:licm | 26 | 0.99 | 344 |
| legalize-mid | 25 | 1.76 | 314 |
| unroll-loops | 25 | 1.05 | 241 |
| opt:unswitch | 25 | 0.80 | 179 |
| dce | 34 | 0.96 | 155 |
| fold-loads | 35 | 1.11 | 148 |
| opt:sr | 25 | 1.42 | 131 |
| hoist-v128-constants | 25 | 0.89 | 131 |
| split-branches | 25 | 1.19 | 102 |
| opt:tre | 31 | 0.79 | 33 |

## js/richards (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 56 | 0.90 | 1889 |
| allocate | 9 | 1.01 | 1671 |
| opt:gvn | 32 | 1.00 | 457 |
| emit | 9 | 1.09 | 454 |
| legalize-mid | 18 | 1.06 | 206 |
| vectorize-loops | 18 | 0.87 | 199 |
| unroll-loops | 18 | 0.81 | 181 |
| opt:licm | 19 | 1.05 | 150 |
| dce | 24 | 1.14 | 142 |
| opt:unswitch | 18 | 0.95 | 83 |
| hoist-v128-constants | 18 | 0.94 | 82 |
| split-branches | 18 | 1.27 | 74 |
| opt:sr | 18 | 2.18 | 63 |
| fold-loads | 25 | 0.90 | 59 |
| opt:tre | 24 | 0.67 | 58 |
| opt:idiom | 18 | -0.00 | 2 |

## js/deltablue (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 82 | 1.01 | 3126 |
| allocate | 19 | 1.15 | 2292 |
| opt:gvn | 45 | 1.02 | 539 |
| emit | 19 | 0.98 | 537 |
| unroll-loops | 29 | 1.00 | 246 |
| vectorize-loops | 29 | 1.04 | 241 |
| legalize-mid | 29 | 1.03 | 228 |
| opt:licm | 30 | 0.92 | 177 |
| dce | 37 | 1.04 | 162 |
| hoist-v128-constants | 29 | 1.44 | 136 |
| fold-loads | 38 | 0.98 | 119 |
| split-branches | 29 | 1.05 | 112 |
| opt:unswitch | 29 | 1.04 | 88 |
| opt:tre | 35 | 0.90 | 69 |
| opt:sr | 29 | 1.66 | 67 |

## js/deltablue (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 0.97 | 1814 |
| opt:simplify | 56 | 0.99 | 1541 |
| opt:gvn | 33 | 1.09 | 494 |
| emit | 10 | 1.10 | 461 |
| vectorize-loops | 18 | 1.04 | 218 |
| unroll-loops | 18 | 0.89 | 211 |
| opt:licm | 19 | 1.25 | 184 |
| dce | 25 | 0.91 | 175 |
| legalize-mid | 18 | 1.15 | 145 |
| hoist-v128-constants | 18 | 0.97 | 92 |
| split-branches | 18 | 0.92 | 89 |
| opt:unswitch | 18 | 1.10 | 77 |
| fold-loads | 26 | 0.95 | 76 |
| opt:sr | 18 | 2.09 | 59 |
| opt:tre | 25 | 0.92 | 19 |

## js/navier-stokes (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 73 | 0.80 | 3389 |
| allocate | 16 | 1.33 | 2368 |
| opt:gvn | 41 | 0.99 | 567 |
| emit | 16 | 1.30 | 541 |
| unroll-loops | 25 | 0.97 | 223 |
| vectorize-loops | 25 | 0.88 | 223 |
| opt:licm | 26 | 1.20 | 190 |
| legalize-mid | 25 | 1.18 | 150 |
| dce | 32 | 0.94 | 141 |
| opt:unswitch | 25 | 1.39 | 135 |
| hoist-v128-constants | 25 | 1.03 | 126 |
| fold-loads | 33 | 0.89 | 111 |
| split-branches | 25 | 1.12 | 91 |
| opt:sr | 25 | 1.51 | 82 |
| opt:tre | 31 | 0.86 | 38 |

## js/navier-stokes (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 67 | 1.03 | 1687 |
| allocate | 14 | 1.08 | 1674 |
| opt:gvn | 40 | 1.17 | 539 |
| emit | 14 | 0.96 | 422 |
| vectorize-loops | 24 | 0.93 | 236 |
| unroll-loops | 24 | 0.97 | 230 |
| opt:licm | 25 | 1.11 | 214 |
| legalize-mid | 24 | 0.92 | 192 |
| dce | 30 | 0.97 | 153 |
| hoist-v128-constants | 24 | 0.89 | 109 |
| opt:sr | 24 | 1.59 | 99 |
| opt:unswitch | 24 | 1.05 | 84 |
| split-branches | 24 | 0.93 | 77 |
| fold-loads | 31 | 0.95 | 65 |
| opt:tre | 30 | 0.98 | 20 |

## js/splay (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 51 | 1.26 | 2178 |
| allocate | 9 | 1.57 | 1537 |
| opt:gvn | 27 | 0.93 | 365 |
| emit | 9 | 1.02 | 305 |
| vectorize-loops | 18 | 1.06 | 168 |
| unroll-loops | 18 | 0.88 | 155 |
| legalize-mid | 18 | 1.43 | 111 |
| opt:licm | 19 | 1.02 | 101 |
| dce | 23 | 0.86 | 91 |
| split-branches | 18 | 1.11 | 79 |
| opt:sr | 18 | 1.93 | 55 |
| hoist-v128-constants | 18 | 0.95 | 52 |
| opt:unswitch | 18 | 0.92 | 50 |
| fold-loads | 24 | 1.00 | 48 |
| opt:tre | 23 | 1.47 | 30 |

## js/splay (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| opt:simplify | 39 | 1.13 | 906 |
| allocate | 6 | 1.14 | 885 |
| opt:gvn | 22 | 0.96 | 272 |
| emit | 6 | 1.22 | 211 |
| vectorize-loops | 13 | 0.97 | 121 |
| unroll-loops | 13 | 0.98 | 113 |
| opt:licm | 14 | 1.10 | 96 |
| legalize-mid | 13 | 1.21 | 78 |
| opt:tre | 18 | 0.79 | 75 |
| opt:unswitch | 13 | 0.88 | 70 |
| dce | 19 | 1.01 | 67 |
| hoist-v128-constants | 13 | 1.04 | 66 |
| opt:sr | 13 | 2.60 | 65 |
| split-branches | 13 | 0.90 | 39 |
| fold-loads | 20 | 0.98 | 36 |

## js/crypto (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 34 | 1.58 | 19814 |
| opt:simplify | 122 | 1.08 | 3158 |
| emit | 34 | 1.05 | 1201 |
| opt:gvn | 71 | 0.91 | 842 |
| legalize-mid | 47 | 1.36 | 664 |
| vectorize-loops | 47 | 0.87 | 371 |
| unroll-loops | 47 | 0.87 | 363 |
| opt:licm | 48 | 0.97 | 283 |
| dce | 58 | 0.99 | 254 |
| hoist-v128-constants | 47 | 0.80 | 192 |
| split-branches | 47 | 0.85 | 159 |
| fold-loads | 59 | 1.00 | 151 |
| opt:unswitch | 48 | 0.87 | 118 |
| opt:sr | 48 | 1.17 | 103 |
| opt:tre | 56 | 0.91 | 26 |

## js/crypto (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 20 | 1.66 | 3092 |
| opt:simplify | 84 | 0.97 | 2038 |
| opt:gvn | 52 | 0.82 | 640 |
| emit | 20 | 0.88 | 459 |
| unroll-loops | 32 | 0.75 | 331 |
| vectorize-loops | 32 | 0.78 | 330 |
| legalize-mid | 32 | 1.43 | 257 |
| opt:licm | 33 | 0.91 | 218 |
| hoist-v128-constants | 32 | 0.72 | 182 |
| dce | 38 | 0.87 | 136 |
| fold-loads | 39 | 1.02 | 119 |
| split-branches | 32 | 0.73 | 118 |
| opt:unswitch | 32 | 0.82 | 116 |
| opt:sr | 32 | 1.09 | 100 |
| opt:tre | 38 | 0.75 | 18 |

## js/acorn-parse (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 107 | 1.57 | 13094 |
| opt:simplify | 277 | 1.02 | 3517 |
| emit | 107 | 1.01 | 1361 |
| opt:gvn | 141 | 0.93 | 1092 |
| legalize-mid | 123 | 1.16 | 818 |
| unroll-loops | 123 | 0.89 | 643 |
| vectorize-loops | 123 | 1.02 | 641 |
| opt:licm | 124 | 0.97 | 344 |
| dce | 137 | 0.96 | 344 |
| opt:sr | 123 | 0.88 | 326 |
| hoist-v128-constants | 123 | 0.96 | 314 |
| split-branches | 123 | 0.93 | 219 |
| fold-loads | 138 | 0.97 | 214 |
| opt:unswitch | 123 | 0.97 | 167 |
| opt:tre | 130 | 0.98 | 36 |

## js/acorn-parse (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 41 | 1.17 | 2643 |
| opt:simplify | 122 | 1.18 | 1882 |
| opt:gvn | 60 | 1.09 | 563 |
| emit | 41 | 1.07 | 535 |
| legalize-mid | 45 | 1.35 | 296 |
| unroll-loops | 45 | 0.99 | 296 |
| vectorize-loops | 45 | 0.96 | 263 |
| opt:licm | 46 | 0.84 | 231 |
| dce | 60 | 1.00 | 167 |
| hoist-v128-constants | 45 | 0.81 | 134 |
| fold-loads | 61 | 1.04 | 118 |
| split-branches | 45 | 0.94 | 88 |
| opt:unswitch | 45 | 1.02 | 85 |
| opt:sr | 45 | 0.64 | 54 |
| opt:tre | 52 | 0.96 | 18 |

## js/react-ssr (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 40 | 1.53 | 16722 |
| opt:simplify | 128 | 1.02 | 2891 |
| emit | 40 | 1.17 | 1335 |
| legalize-mid | 50 | 1.39 | 791 |
| opt:gvn | 64 | 0.95 | 719 |
| unroll-loops | 50 | 0.89 | 461 |
| vectorize-loops | 50 | 0.89 | 461 |
| dce | 61 | 0.99 | 287 |
| opt:licm | 51 | 0.95 | 255 |
| fold-loads | 62 | 0.96 | 237 |
| hoist-v128-constants | 50 | 0.91 | 225 |
| split-branches | 50 | 0.91 | 144 |
| opt:sr | 50 | 1.24 | 134 |
| opt:unswitch | 50 | 0.93 | 93 |
| opt:tre | 56 | 1.00 | 28 |

## js/react-ssr (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 31 | 1.42 | 3556 |
| opt:simplify | 98 | 0.71 | 1906 |
| opt:gvn | 53 | 0.92 | 679 |
| emit | 31 | 0.93 | 611 |
| legalize-mid | 39 | 1.53 | 329 |
| vectorize-loops | 39 | 0.77 | 274 |
| unroll-loops | 39 | 0.86 | 257 |
| dce | 50 | 0.98 | 221 |
| opt:licm | 40 | 0.75 | 209 |
| fold-loads | 51 | 0.86 | 143 |
| opt:sr | 39 | 1.56 | 103 |
| hoist-v128-constants | 39 | 0.86 | 102 |
| opt:unswitch | 39 | 0.76 | 96 |
| split-branches | 39 | 0.75 | 84 |
| opt:tre | 45 | 0.94 | 19 |

## js/semver-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 18 | 1.55 | 9072 |
| opt:simplify | 82 | 0.96 | 2012 |
| emit | 18 | 1.22 | 934 |
| opt:gvn | 42 | 0.98 | 548 |
| legalize-mid | 28 | 1.41 | 506 |
| unroll-loops | 28 | 0.92 | 292 |
| vectorize-loops | 28 | 0.89 | 275 |
| dce | 37 | 0.93 | 225 |
| opt:licm | 29 | 0.72 | 178 |
| hoist-v128-constants | 28 | 0.95 | 158 |
| fold-loads | 38 | 1.07 | 144 |
| split-branches | 28 | 0.86 | 117 |
| opt:sr | 28 | 1.29 | 114 |
| opt:unswitch | 28 | 0.87 | 83 |
| opt:tre | 34 | 0.95 | 18 |

## js/semver-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 14 | 1.61 | 1493 |
| opt:simplify | 64 | 0.94 | 1258 |
| opt:gvn | 36 | 0.99 | 462 |
| emit | 14 | 1.05 | 367 |
| unroll-loops | 21 | 0.97 | 225 |
| vectorize-loops | 21 | 0.75 | 217 |
| legalize-mid | 21 | 1.33 | 168 |
| opt:licm | 22 | 0.99 | 158 |
| hoist-v128-constants | 21 | 0.93 | 121 |
| dce | 31 | 0.99 | 118 |
| opt:unswitch | 21 | 0.72 | 85 |
| fold-loads | 32 | 1.00 | 79 |
| opt:sr | 21 | 1.49 | 71 |
| split-branches | 21 | 0.94 | 58 |
| opt:tre | 28 | 0.94 | 12 |

## js/picomatch-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 27 | 1.48 | 11618 |
| opt:simplify | 96 | 0.99 | 2329 |
| emit | 27 | 1.20 | 970 |
| opt:gvn | 51 | 1.00 | 635 |
| legalize-mid | 37 | 1.27 | 453 |
| unroll-loops | 37 | 0.92 | 319 |
| vectorize-loops | 37 | 0.98 | 281 |
| opt:licm | 38 | 1.07 | 270 |
| dce | 44 | 1.02 | 235 |
| fold-loads | 45 | 0.97 | 153 |
| opt:sr | 37 | 0.74 | 143 |
| hoist-v128-constants | 37 | 0.87 | 141 |
| split-branches | 37 | 1.02 | 126 |
| opt:unswitch | 37 | 0.87 | 95 |
| opt:tre | 43 | 0.99 | 22 |

## js/picomatch-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 21 | 1.33 | 2413 |
| opt:simplify | 80 | 1.08 | 1378 |
| opt:gvn | 44 | 0.94 | 496 |
| emit | 21 | 1.13 | 419 |
| unroll-loops | 30 | 0.90 | 209 |
| vectorize-loops | 30 | 0.94 | 207 |
| legalize-mid | 30 | 1.20 | 166 |
| opt:licm | 31 | 1.11 | 163 |
| dce | 37 | 1.00 | 151 |
| hoist-v128-constants | 30 | 0.89 | 132 |
| fold-loads | 38 | 0.97 | 121 |
| opt:unswitch | 30 | 1.08 | 77 |
| opt:sr | 30 | 1.49 | 70 |
| split-branches | 30 | 0.81 | 65 |
| opt:tre | 36 | 1.00 | 14 |

## js/cookie-many (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 11 | 1.38 | 1841 |
| opt:simplify | 64 | 0.80 | 1359 |
| opt:gvn | 35 | 1.02 | 396 |
| emit | 11 | 1.21 | 386 |
| unroll-loops | 21 | 1.06 | 191 |
| vectorize-loops | 21 | 0.96 | 190 |
| dce | 28 | 0.95 | 137 |
| legalize-mid | 21 | 1.38 | 135 |
| opt:licm | 22 | 1.06 | 125 |
| hoist-v128-constants | 21 | 1.01 | 88 |
| fold-loads | 29 | 0.99 | 80 |
| opt:unswitch | 21 | 1.26 | 72 |
| opt:sr | 21 | 1.63 | 63 |
| opt:tre | 27 | 0.72 | 61 |
| split-branches | 21 | 1.24 | 60 |

## js/cookie-many (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 10 | 1.11 | 1561 |
| opt:simplify | 58 | 0.91 | 1330 |
| opt:gvn | 33 | 0.88 | 444 |
| emit | 10 | 1.16 | 331 |
| unroll-loops | 19 | 1.03 | 221 |
| vectorize-loops | 19 | 0.85 | 211 |
| opt:licm | 20 | 1.64 | 192 |
| legalize-mid | 19 | 0.87 | 132 |
| fold-loads | 27 | 1.00 | 104 |
| dce | 26 | 0.93 | 101 |
| hoist-v128-constants | 19 | 0.91 | 89 |
| split-branches | 19 | 1.09 | 75 |
| opt:unswitch | 19 | 1.22 | 62 |
| opt:sr | 19 | 1.85 | 60 |
| opt:tre | 25 | 0.76 | 12 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.54 | 17350 |
| opt:simplify | 123 | 0.95 | 3481 |
| emit | 37 | 1.16 | 1412 |
| opt:gvn | 62 | 0.92 | 925 |
| legalize-mid | 48 | 1.41 | 910 |
| unroll-loops | 48 | 0.95 | 506 |
| vectorize-loops | 48 | 0.91 | 454 |
| opt:licm | 49 | 0.85 | 307 |
| dce | 58 | 0.99 | 293 |
| hoist-v128-constants | 48 | 0.96 | 222 |
| fold-loads | 59 | 1.04 | 204 |
| opt:sr | 48 | 1.22 | 172 |
| opt:unswitch | 48 | 0.93 | 164 |
| split-branches | 48 | 0.97 | 155 |
| opt:tre | 54 | 1.02 | 44 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 29 | 1.45 | 3523 |
| opt:simplify | 95 | 0.75 | 1890 |
| opt:gvn | 52 | 0.88 | 587 |
| emit | 29 | 0.96 | 502 |
| legalize-mid | 38 | 1.56 | 421 |
| unroll-loops | 38 | 0.80 | 274 |
| vectorize-loops | 38 | 0.79 | 269 |
| opt:licm | 39 | 0.84 | 199 |
| fold-loads | 48 | 1.05 | 195 |
| dce | 47 | 0.94 | 148 |
| opt:unswitch | 38 | 0.99 | 132 |
| hoist-v128-constants | 38 | 0.86 | 123 |
| opt:sr | 38 | 1.43 | 99 |
| split-branches | 38 | 0.87 | 87 |
| opt:tre | 44 | 0.81 | 17 |

