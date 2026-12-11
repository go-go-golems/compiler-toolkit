# Benchmarks: js017a-bling-after2-k

- **Run:** 2026-12-11 17:07 UTC, commit 4b15a13; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.03 1.47 2.09 → 1.02 1.28 1.91.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 311 | 188 | 186 | 235 |
| js/loop | 315 | 102 | 93.1 | 305 |
| js/gcd | 388 | 317 | 218 | 395 |
| js/collatz | 128 | 311 | 107 | 405 |
| js/primes | 398 | 402 | 392 | 758 |
| js/mandel | 29.1~ | 10.1 | 9.27 | 35.5 |
| js/series | 25.0 | 6.38~ | 5.55 | 34.2 |
| js/strbuild | 66.0 | 281 | 245 | 421 |
| js/numstr | 314 | 494 | 395 | 716 |
| js/closures | 41.8 | 140 | 77.9 | 268 |
| js/trycatch | 803 | 21.6 | 20.9 | 57.1 |
| js/strsearch | 341 | 284 | 285 | 264 |
| js/props | 201 | 3228 | 2615 | 4487 |
| js/sched | 167 | 2701 | 1834 | 3668 |
| js/nbody | 156 | 3554 | 1226 | 4679 |
| js/arrays | 216 | 912 | 510 | 1122 |
| js/startup | 17.3 | 2.26~ | 1.63~ | 19.9 |
| js/richards | 97.8 | 809 | 593 | 1018 |
| js/deltablue | 122 | 1745 | 1251 | 2363 |
| js/navier-stokes | 130 | 658 | 190 | 936 |
| js/splay | 284 | 457 | 425 | 584 |
| js/crypto | 125 | 654 | 311 | 925 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 292 | 185 | 185 | 215 |
| js/loop | 295 | 100 | 91.4 | 285 |
| js/gcd | 370 | 315 | 217 | 374 |
| js/collatz | 109 | 309 | 105 | 386 |
| js/primes | 381 | 400 | 391 | 738 |
| js/mandel | 12.2 | 7.82 | 7.64 | 15.5 |
| js/series | 7.40 | 4.12 | 3.92 | 14.1 |
| js/strbuild | 48.9 | 278 | 244 | 398 |
| js/numstr | 291 | 492 | 393 | 693 |
| js/closures | 23.3 | 138 | 76.3 | 242 |
| js/trycatch | 784 | 19.4 | 19.3 | 35.5 |
| js/strsearch | 323 | 282 | 284 | 242 |
| js/props | 183 | 3226 | 2613 | 4464 |
| js/sched | 149 | 2699 | 1832 | 3645 |
| js/nbody | 137 | 3552 | 1224 | 4656 |
| js/arrays | 199 | 910 | 509 | 1099 |
| js/richards | 78.2 | 806 | 592 | 995 |
| js/deltablue | 102 | 1743 | 1250 | 2340 |
| js/navier-stokes | 111 | 656 | 188 | 912 |
| js/splay | 238 | 455 | 424 | 521 |
| js/crypto | 105 | 652 | 310 | 900 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 |
| js/loop | 0.34 | 0.31 | 0.96 |
| js/gcd | 0.85 | 0.59 | 1.01 |
| js/collatz | 2.83 | 0.96 | 3.53 |
| js/primes | 1.05 | 1.02 | 1.93 |
| js/mandel | 0.64 | 0.63 | 1.28 |
| js/series | 0.56 | 0.53 | 1.91 |
| js/strbuild | 5.69 | 4.98 | 8.14 |
| js/numstr | 1.69 | 1.35 | 2.38 |
| js/closures | 5.91 | 3.27 | 10.35 |
| js/trycatch | 0.02 | 0.02 | 0.05 |
| js/strsearch | 0.87 | 0.88 | 0.75 |
| js/props | 17.63 | 14.28 | 24.40 |
| js/sched | 18.11 | 12.30 | 24.46 |
| js/nbody | 25.92 | 8.94 | 33.98 |
| js/arrays | 4.58 | 2.56 | 5.53 |
| **geometric mean (kernels)** | **1.767** | **1.306** | **2.723** |
| js/richards | 10.31 | 7.57 | 12.72 |
| js/deltablue | 17.05 | 12.23 | 22.90 |
| js/navier-stokes | 5.90 | 1.69 | 8.20 |
| js/splay | 1.91 | 1.78 | 2.19 |
| js/crypto | 6.18 | 2.94 | 8.54 |
| **geometric mean (programs)** | **6.570** | **3.824** | **8.508** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1582 | 1312 | 66 | 28 | 88 | 73 | 707 | 566 | 195 | 137 | 4753 | 552264 |
| js/fib | ours-pgo | 1430 | 1256 | 61 | 27 | 76 | 71 | 703 | 509 | 181 | 135 | 4449 | 551568 |
| js/fib | ours-wasm | 1582 | 1312 |  |  |  |  |  |  | 1067 |  | 3961 | 406765 |
| js/loop | ours | 1255 | 1240 | 59 | 27 | 68 | 68 | 688 | 473 | 177 | 138 | 4192 | 551976 |
| js/loop | ours-pgo | 1208 | 1361 | 46 | 28 | 69 | 69 | 651 | 501 | 177 | 135 | 4244 | 551304 |
| js/loop | ours-wasm | 1255 | 1240 |  |  |  |  |  |  | 1054 |  | 3548 | 405938 |
| js/gcd | ours | 1190 | 1219 | 53 | 25 | 70 | 69 | 680 | 462 | 172 | 142 | 4080 | 552304 |
| js/gcd | ours-pgo | 1588 | 1214 | 48 | 29 | 73 | 73 | 729 | 521 | 192 | 160 | 4626 | 551640 |
| js/gcd | ours-wasm | 1190 | 1219 |  |  |  |  |  |  | 1034 |  | 3443 | 407543 |
| js/collatz | ours | 1325 | 1313 | 56 | 30 | 73 | 72 | 758 | 479 | 177 | 144 | 4426 | 552448 |
| js/collatz | ours-pgo | 1297 | 1270 | 51 | 29 | 74 | 71 | 705 | 496 | 176 | 142 | 4312 | 551784 |
| js/collatz | ours-wasm | 1325 | 1313 |  |  |  |  |  |  | 1120 |  | 3758 | 409230 |
| js/primes | ours | 1531 | 1223 | 47 | 28 | 70 | 70 | 702 | 501 | 181 | 144 | 4498 | 552448 |
| js/primes | ours-pgo | 1133 | 1198 | 46 | 28 | 70 | 69 | 656 | 457 | 171 | 142 | 3969 | 551784 |
| js/primes | ours-wasm | 1531 | 1223 |  |  |  |  |  |  | 1000 |  | 3753 | 408969 |
| js/mandel | ours | 1174 | 1553 | 62 | 26 | 77 | 75 | 732 | 499 | 192 | 146 | 4537 | 552304 |
| js/mandel | ours-pgo | 1401 | 1366 | 50 | 32 | 70 | 70 | 1102 | 520 | 189 | 145 | 4946 | 551640 |
| js/mandel | ours-wasm | 1174 | 1553 |  |  |  |  |  |  | 1203 |  | 3930 | 407597 |
| js/series | ours | 1438 | 1388 | 54 | 34 | 78 | 71 | 794 | 566 | 206 | 233 | 4861 | 552120 |
| js/series | ours-pgo | 1377 | 1378 | 53 | 31 | 77 | 71 | 752 | 476 | 163 | 144 | 4521 | 551472 |
| js/series | ours-wasm | 1438 | 1388 |  |  |  |  |  |  | 1366 |  | 4192 | 407732 |
| js/strbuild | ours | 1370 | 1735 | 55 | 34 | 77 | 79 | 776 | 537 | 195 | 148 | 5007 | 618440 |
| js/strbuild | ours-pgo | 1277 | 1293 | 51 | 32 | 74 | 72 | 717 | 501 | 170 | 150 | 4339 | 618440 |
| js/strbuild | ours-wasm | 1370 | 1735 |  |  |  |  |  |  | 1224 |  | 4330 | 412877 |
| js/numstr | ours | 1822 | 1410 | 67 | 31 | 77 | 75 | 794 | 528 | 199 | 151 | 5154 | 552920 |
| js/numstr | ours-pgo | 1450 | 1515 | 56 | 39 | 72 | 73 | 911 | 548 | 187 | 150 | 5000 | 618456 |
| js/numstr | ours-wasm | 1822 | 1410 |  |  |  |  |  |  | 1305 |  | 4537 | 414241 |
| js/closures | ours | 1377 | 1343 | 62 | 39 | 79 | 73 | 874 | 587 | 232 | 148 | 4813 | 553080 |
| js/closures | ours-pgo | 2218 | 1764 | 57 | 33 | 75 | 75 | 884 | 578 | 245 | 163 | 6092 | 552488 |
| js/closures | ours-wasm | 1377 | 1343 |  |  |  |  |  |  | 1358 |  | 4077 | 411283 |
| js/trycatch | ours | 1965 | 1925 | 69 | 40 | 80 | 78 | 1211 | 611 | 222 | 150 | 6350 | 552632 |
| js/trycatch | ours-pgo | 1759 | 1874 | 56 | 34 | 79 | 80 | 899 | 556 | 241 | 649 | 6227 | 552632 |
| js/trycatch | ours-wasm | 1965 | 1925 |  |  |  |  |  |  | 2471 |  | 6361 | 411668 |
| js/strsearch | ours | 3806 | 2542 | 77 | 47 | 103 | 96 | 1088 | 719 | 281 | 656 | 9415 | 619936 |
| js/strsearch | ours-pgo | 2393 | 1982 | 61 | 38 | 88 | 90 | 968 | 654 | 244 | 187 | 6704 | 619784 |
| js/strsearch | ours-wasm | 3806 | 2542 |  |  |  |  |  |  | 2114 |  | 8463 | 424536 |
| js/props | ours | 1774 | 1906 | 64 | 35 | 80 | 82 | 936 | 557 | 232 | 186 | 5850 | 618632 |
| js/props | ours-pgo | 1789 | 2455 | 65 | 40 | 84 | 87 | 990 | 635 | 257 | 170 | 6572 | 618456 |
| js/props | ours-wasm | 1774 | 1906 |  |  |  |  |  |  | 1847 |  | 5526 | 423804 |
| js/sched | ours | 1629 | 3105 | 121 | 67 | 166 | 138 | 1704 | 970 | 381 | 254 | 8535 | 972416 |
| js/sched | ours-pgo | 2487 | 3116 | 126 | 58 | 141 | 147 | 1674 | 1165 | 469 | 312 | 9694 | 972432 |
| js/sched | ours-wasm | 1629 | 3105 |  |  |  |  |  |  | 2826 |  | 7559 | 656608 |
| js/nbody | ours | 1922 | 2122 | 71 | 43 | 93 | 89 | 1128 | 648 | 232 | 177 | 6525 | 619112 |
| js/nbody | ours-pgo | 2063 | 2304 | 96 | 43 | 102 | 105 | 1205 | 963 | 369 | 218 | 7468 | 684648 |
| js/nbody | ours-wasm | 1922 | 2122 |  |  |  |  |  |  | 2647 |  | 6691 | 459383 |
| js/arrays | ours | 1544 | 1761 | 61 | 33 | 75 | 75 | 907 | 565 | 201 | 149 | 5371 | 618568 |
| js/arrays | ours-pgo | 2397 | 1866 | 58 | 33 | 92 | 92 | 1105 | 741 | 319 | 154 | 6856 | 618440 |
| js/arrays | ours-wasm | 1544 | 1761 |  |  |  |  |  |  | 1676 |  | 4981 | 416267 |
| js/startup | ours | 1481 | 1756 | 61 | 39 | 77 | 73 | 859 | 544 | 209 | 228 | 5325 | 551864 |
| js/startup | ours-pgo | 1524 | 1706 | 52 | 31 | 75 | 86 | 1589 | 588 | 297 | 146 | 6092 | 551864 |
| js/startup | ours-wasm | 1481 | 1756 |  |  |  |  |  |  | 2077 |  | 5314 | 405553 |
| js/richards | ours | 2009 | 3117 | 121 | 68 | 159 | 152 | 1618 | 1060 | 390 | 297 | 8992 | 1041336 |
| js/richards | ours-pgo | 1665 | 3006 | 124 | 67 | 162 | 164 | 1568 | 1170 | 437 | 309 | 8671 | 1107064 |
| js/richards | ours-wasm | 2009 | 3117 |  |  |  |  |  |  | 2440 |  | 7565 | 746467 |
| js/deltablue | ours | 1909 | 3263 | 156 | 71 | 178 | 174 | 1708 | 1274 | 436 | 333 | 9502 | 1176600 |
| js/deltablue | ours-pgo | 2112 | 3601 | 179 | 514 | 200 | 201 | 2073 | 1498 | 536 | 382 | 11295 | 1307912 |
| js/deltablue | ours-wasm | 1909 | 3263 |  |  |  |  |  |  | 2595 |  | 7768 | 855043 |
| js/navier-stokes | ours | 1715 | 2700 | 132 | 67 | 158 | 161 | 1716 | 1183 | 381 | 300 | 8511 | 1040536 |
| js/navier-stokes | ours-pgo | 1986 | 3139 | 153 | 83 | 180 | 187 | 1834 | 2359 | 472 | 329 | 10722 | 1106264 |
| js/navier-stokes | ours-wasm | 1715 | 2700 |  |  |  |  |  |  | 2426 |  | 6841 | 730171 |
| js/splay | ours | 1528 | 1587 | 74 | 45 | 93 | 97 | 962 | 680 | 236 | 183 | 5484 | 688136 |
| js/splay | ours-pgo | 1826 | 2102 | 102 | 53 | 119 | 124 | 1271 | 1201 | 291 | 233 | 7322 | 884960 |
| js/splay | ours-wasm | 1528 | 1587 |  |  |  |  |  |  | 1481 |  | 4596 | 516019 |
| js/crypto | ours | 4849 | 4119 | 394 | 97 | 237 | 242 | 3369 | 8038 | 706 | 574 | 22625 | 1765928 |
| js/crypto | ours-pgo | 3748 | 5240 | 295 | 115 | 272 | 280 | 2751 | 4176 | 733 | 536 | 18146 | 1700512 |
| js/crypto | ours-wasm | 4849 | 4119 |  |  |  |  |  |  | 5592 |  | 14560 | 1421245 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 995 |
| js/deltablue | ours-wasm | 72 | 2340 |
| js/navier-stokes | ours-wasm | 1142 | 912 |
| js/splay | ours-wasm | 12 | 521 |
| js/crypto | ours-wasm | 0 | 900 |
