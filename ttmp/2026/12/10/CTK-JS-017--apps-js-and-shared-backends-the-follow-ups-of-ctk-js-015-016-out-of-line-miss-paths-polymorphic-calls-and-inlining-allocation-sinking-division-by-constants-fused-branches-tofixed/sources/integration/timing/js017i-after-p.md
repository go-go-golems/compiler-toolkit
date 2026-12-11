# Benchmarks: js017i-after-p

- **Run:** 2026-12-11 20:55 UTC, commit d302197+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.65 11.2 12.43 → 12.08 12.54 12.61.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3793 MHz over the rounds; other reserved CPUs at most 8.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 31.1~ | 3.41 | 2.61~ | 37.6~ | 36.9 |
| js/richards | 186 | 1590 | 1161 | 1781 | 1267 |
| js/deltablue | 219 | 3241 | 2301 | 4017 | 3799 |
| js/navier-stokes | 205 | 1413~ | 380 | 1783 | 820 |
| js/splay | 665~ | 1255 | 1164~ | 1446 | 2171~ |
| js/crypto | 225 | 1430 | 560 | 1841 | 2436 |
| js/acorn-parse | 469~ | 8774 | 5093 | 12296 | 11453~ |
| js/react-ssr | 398 | 8180 | 2844 | 13673~ | 5376~ |
| js/semver-many | 681 | 17394 | 13294 | 22216 | 18193~ |
| js/picomatch-many | 496 | 25308~ | 10426 | 38041 | 14461~ |
| js/cookie-many | 439 | 2475 | 2275 | 3095 | 2906 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 150 | 1587 | 1158 | 1740 | 1220 |
| js/deltablue | 184 | 3238 | 2298 | 3975 | 3748 |
| js/navier-stokes | 171 | 1409 | 377 | 1739 | 773 |
| js/splay | 581 | 1252 | 1161 | 1326 | 2055 |
| js/crypto | 188 | 1427 | 557 | 1796 | 2381 |
| js/acorn-parse | 424 | 8770 | 5091 | 12234 | 11379 |
| js/react-ssr | 356 | 8177 | 2841 | 13616 | 5317 |
| js/semver-many | 644 | 17390 | 13291 | 22171 | 18144 |
| js/picomatch-many | 457 | 25305 | 10423 | 37978 | 14408 |
| js/cookie-many | 403 | 2472 | 2272 | 3034 | 2861 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 10.55 | 7.70 | 11.57 | 8.11 |
| js/deltablue | 17.59 | 12.49 | 21.60 | 20.37 |
| js/navier-stokes | 8.23 | 2.20 | 10.16 | 4.52 |
| js/splay | 2.15 | 2.00 | 2.28 | 3.54 |
| js/crypto | 7.57 | 2.95 | 9.53 | 12.63 |
| js/acorn-parse | 20.67 | 12.00 | 28.83 | 26.82 |
| js/react-ssr | 22.95 | 7.97 | 38.21 | 14.92 |
| js/semver-many | 26.99 | 20.63 | 34.41 | 28.16 |
| js/picomatch-many | 55.32 | 22.79 | 83.03 | 31.50 |
| js/cookie-many | 6.13 | 5.63 | 7.52 | 7.09 |
| **geometric mean (programs)** | **12.687** | **7.080** | **16.278** | **12.370** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 4293 | 3280 | 173 | 93 | 258 | 198 | 42 | 2413 | 1890 | 520 | 217 | 13451 | 501632 |
| js/startup | ours-pgo | 3806 | 2892 | 215 | 508 | 315 | 212 | 139 | 2097 | 1408 | 404 | 269 | 12342 | 501632 |
| js/startup | ours-wasm | 4293 | 3280 |  |  |  |  |  |  |  | 3451 |  | 11024 | 405553 |
| js/startup | ours-pgo-wasm | 3091 | 2296 |  |  |  |  |  |  |  | 2149 |  | 7536 | 405553 |
| js/richards | ours | 3743 | 4333 | 253 | 166 | 401 | 357 | 65 | 3392 | 2690 | 754 | 381 | 16671 | 974696 |
| js/richards | ours-pgo | 4826 | 5676 | 338 | 185 | 394 | 409 | 55 | 4341 | 4856 | 1079 | 787 | 23117 | 1265728 |
| js/richards | ours-wasm | 3743 | 4333 |  |  |  |  |  |  |  | 5169 |  | 13245 | 747760 |
| js/richards | ours-pgo-wasm | 4380 | 5035 |  |  |  |  |  |  |  | 6837 |  | 16252 | 911629 |
| js/deltablue | ours | 4079 | 4063 | 295 | 167 | 408 | 332 | 64 | 3097 | 3107 | 757 | 514 | 17027 | 1122264 |
| js/deltablue | ours-pgo | 9351 | 9694 | 915 | 267 | 939 | 857 | 72 | 8022 | 15240 | 2025 | 1517 | 49241 | 2220208 |
| js/deltablue | ours-wasm | 4079 | 4063 |  |  |  |  |  |  |  | 5456 |  | 13597 | 857323 |
| js/deltablue | ours-pgo-wasm | 8662 | 9578 |  |  |  |  |  |  |  | 14522 |  | 32762 | 1669910 |
| js/navier-stokes | ours | 3542 | 3748 | 262 | 142 | 306 | 250 | 42 | 2840 | 3012 | 688 | 368 | 15314 | 953408 |
| js/navier-stokes | ours-pgo | 3564 | 3443 | 285 | 167 | 377 | 355 | 46 | 3229 | 3299 | 768 | 490 | 16169 | 1076504 |
| js/navier-stokes | ours-wasm | 3542 | 3748 |  |  |  |  |  |  |  | 3764 |  | 11053 | 730369 |
| js/navier-stokes | ours-pgo-wasm | 2934 | 3255 |  |  |  |  |  |  |  | 6001 |  | 12190 | 941647 |
| js/splay | ours | 2176 | 1707 | 122 | 68 | 145 | 133 | 20 | 1437 | 1300 | 302 | 210 | 7667 | 654288 |
| js/splay | ours-pgo | 5205 | 4490 | 449 | 139 | 341 | 369 | 25 | 3571 | 15304 | 1095 | 861 | 32013 | 1911968 |
| js/splay | ours-wasm | 2176 | 1707 |  |  |  |  |  |  |  | 1735 |  | 5618 | 516403 |
| js/splay | ours-pgo-wasm | 4487 | 3763 |  |  |  |  |  |  |  | 5376 |  | 13625 | 1129727 |
| js/crypto | ours | 5923 | 4255 | 813 | 141 | 332 | 285 | 30 | 3288 | 11410 | 846 | 928 | 28374 | 2420104 |
| js/crypto | ours-pgo | 6798 | 5922 | 773 | 195 | 451 | 489 | 43 | 4324 | 16857 | 1223 | 1224 | 38494 | 2694752 |
| js/crypto | ours-wasm | 5923 | 4255 |  |  |  |  |  |  |  | 7187 |  | 17365 | 1423137 |
| js/crypto | ours-pgo-wasm | 6851 | 7250 |  |  |  |  |  |  |  | 14257 |  | 28359 | 1927178 |
| js/acorn-parse | ours | 7783 | 6749 | 891 | 256 | 698 | 547 | 51 | 5780 | 12613 | 1647 | 1464 | 38719 | 3920776 |
| js/acorn-parse | ours-pgo | 20375 | 20200 | 2314 | 694 | 1488 | 1740 | 90 | 19545 | 101931 | 13347 | 4725 | 187025 | 8451168 |
| js/acorn-parse | ours-wasm | 7783 | 6749 |  |  |  |  |  |  |  | 10215 |  | 24748 | 3209364 |
| js/acorn-parse | ours-pgo-wasm | 32792 | 26760 |  |  |  |  |  |  |  | 48344 |  | 107896 | 6684553 |
| js/react-ssr | ours | 8253 | 5755 | 988 | 207 | 560 | 494 | 46 | 5164 | 20287 | 1724 | 1368 | 45043 | 3060024 |
| js/react-ssr | ours-pgo | 7794 | 6023 | 814 | 198 | 445 | 467 | 54 | 6301 | 13099 | 1192 | 1191 | 37793 | 2458128 |
| js/react-ssr | ours-wasm | 8253 | 5755 |  |  |  |  |  |  |  | 11059 |  | 25068 | 2042357 |
| js/react-ssr | ours-pgo-wasm | 7250 | 5101 |  |  |  |  |  |  |  | 9170 |  | 21521 | 1861305 |
| js/semver-many | ours | 5255 | 3484 | 515 | 188 | 406 | 290 | 45 | 2695 | 9280 | 1048 | 795 | 24098 | 1968336 |
| js/semver-many | ours-pgo | 9141 | 7705 | 2869 | 236 | 522 | 584 | 50 | 5236 | 27325 | 1932 | 1993 | 57973 | 4676008 |
| js/semver-many | ours-wasm | 5255 | 3484 |  |  |  |  |  |  |  | 5446 |  | 14184 | 1153658 |
| js/semver-many | ours-pgo-wasm | 7475 | 6703 |  |  |  |  |  |  |  | 13908 |  | 28086 | 2253378 |
| js/picomatch-many | ours | 3930 | 4032 | 403 | 128 | 306 | 295 | 35 | 2733 | 8544 | 823 | 819 | 22159 | 2037464 |
| js/picomatch-many | ours-pgo | 4826 | 4182 | 469 | 129 | 309 | 338 | 54 | 3486 | 9549 | 1815 | 1037 | 26355 | 2181040 |
| js/picomatch-many | ours-wasm | 3930 | 4032 |  |  |  |  |  |  |  | 5314 |  | 13276 | 1315139 |
| js/picomatch-many | ours-pgo-wasm | 5730 | 5598 |  |  |  |  |  |  |  | 7039 |  | 18367 | 1410316 |
| js/cookie-many | ours | 2355 | 2420 | 165 | 83 | 210 | 200 | 46 | 1979 | 2292 | 488 | 301 | 10625 | 882504 |
| js/cookie-many | ours-pgo | 2049 | 2798 | 193 | 88 | 180 | 188 | 34 | 2144 | 2264 | 496 | 344 | 10863 | 939920 |
| js/cookie-many | ours-wasm | 2355 | 2420 |  |  |  |  |  |  |  | 2688 |  | 7462 | 672782 |
| js/cookie-many | ours-pgo-wasm | 2390 | 2584 |  |  |  |  |  |  |  | 3148 |  | 8122 | 719603 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1740 |
| js/richards | ours-pgo-wasm | 0 | 1220 |
| js/deltablue | ours-wasm | 72 | 3975 |
| js/deltablue | ours-pgo-wasm | 72 | 3748 |
| js/navier-stokes | ours-wasm | 1142 | 1739 |
| js/navier-stokes | ours-pgo-wasm | 1 | 773 |
| js/splay | ours-wasm | 12 | 1326 |
| js/splay | ours-pgo-wasm | 12 | 2055 |
| js/crypto | ours-wasm | 0 | 1796 |
| js/crypto | ours-pgo-wasm | 0 | 2381 |
| js/acorn-parse | ours-wasm | 68 | 12234 |
| js/acorn-parse | ours-pgo-wasm | 68 | 11379 |
| js/react-ssr | ours-wasm | 482 | 13616 |
| js/react-ssr | ours-pgo-wasm | 482 | 5317 |
| js/semver-many | ours-wasm | 6068 | 22171 |
| js/semver-many | ours-pgo-wasm | 6068 | 18144 |
| js/picomatch-many | ours-wasm | 3574 | 37978 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 14408 |
| js/cookie-many | ours-wasm | 989 | 3034 |
| js/cookie-many | ours-pgo-wasm | 989 | 2861 |
