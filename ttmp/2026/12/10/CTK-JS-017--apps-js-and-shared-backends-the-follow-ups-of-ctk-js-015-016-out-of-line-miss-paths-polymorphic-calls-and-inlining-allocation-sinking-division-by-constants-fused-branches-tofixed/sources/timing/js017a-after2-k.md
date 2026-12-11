# Benchmarks: js017a-after2-k

- **Run:** 2026-12-11 16:58 UTC, commit 4b15a13; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.41 9.39 9.95 → 10.01 9.79 9.94.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3791–3792 MHz over the rounds; other reserved CPUs at most 5.9 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 371 | 195 | 178 | 325 |
| js/loop | 482 | 176 | 175 | 281 |
| js/gcd | 574 | 560 | 365 | 601 |
| js/collatz | 274 | 577 | 229 | 745 |
| js/primes | 1037 | 1060 | 1030 | 1092 |
| js/mandel | 50.1 | 18.0 | 17.4 | 60.4 |
| js/series | 57.0~ | 22.9 | 22.5 | 58.6 |
| js/strbuild | 122 | 624 | 429 | 750 |
| js/numstr | 818 | 1137 | 922 | 1443 |
| js/closures | 76.6 | 228 | 136 | 403 |
| js/trycatch | 1788 | 42.9 | 42.4 | 97.0 |
| js/strsearch | 309 | 494 | 506 | 373 |
| js/props | 316 | 7948 | 7593 | 8371 |
| js/sched | 295 | 6887 | 4882 | 7072 |
| js/nbody | 329 | 9724 | 3523 | 9646 |
| js/arrays | 362 | 2205 | 908 | 2195 |
| js/startup | 29.3~ | 3.66~ | 2.61 | 34.8~ |
| js/richards | 183 | 1769 | 1384 | 1808 |
| js/deltablue | 213 | 3734 | 3011 | 4200 |
| js/navier-stokes | 201 | 1469 | 383 | 1774 |
| js/splay | 525 | 931 | 895 | 1186 |
| js/crypto | 218 | 1548 | 604 | 1853 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 338 | 192 | 176 | 286 |
| js/loop | 451 | 172 | 173 | 243 |
| js/gcd | 543 | 556 | 362 | 564 |
| js/collatz | 245 | 574 | 226 | 708 |
| js/primes | 1006 | 1057 | 1027 | 1053 |
| js/mandel | 18.1 | 14.3 | 14.7 | 23.2 |
| js/series | 24.8 | 19.3 | 19.9 | 21.8 |
| js/strbuild | 90.4 | 621 | 426 | 710 |
| js/numstr | 780 | 1133 | 919 | 1405 |
| js/closures | 42.4 | 225 | 133 | 363 |
| js/trycatch | 1756 | 39.3 | 39.8 | 59.2 |
| js/strsearch | 277 | 490 | 504 | 333 |
| js/props | 284 | 7944 | 7591 | 8332 |
| js/sched | 263 | 6884 | 4879 | 7034 |
| js/nbody | 299 | 9720 | 3520 | 9608 |
| js/arrays | 333 | 2202 | 906 | 2156 |
| js/richards | 151 | 1765 | 1382 | 1769 |
| js/deltablue | 182 | 3730 | 3008 | 4158 |
| js/navier-stokes | 170 | 1465 | 380 | 1730 |
| js/splay | 449 | 928 | 892 | 1089 |
| js/crypto | 186 | 1544 | 602 | 1811 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.57 | 0.52 | 0.85 |
| js/loop | 0.38 | 0.38 | 0.54 |
| js/gcd | 1.02 | 0.67 | 1.04 |
| js/collatz | 2.34 | 0.92 | 2.88 |
| js/primes | 1.05 | 1.02 | 1.05 |
| js/mandel | 0.79 | 0.82 | 1.29 |
| js/series | 0.78 | 0.80 | 0.88 |
| js/strbuild | 6.87 | 4.72 | 7.85 |
| js/numstr | 1.45 | 1.18 | 1.80 |
| js/closures | 5.30 | 3.14 | 8.58 |
| js/trycatch | 0.02 | 0.02 | 0.03 |
| js/strsearch | 1.77 | 1.82 | 1.20 |
| js/props | 27.95 | 26.70 | 29.31 |
| js/sched | 26.15 | 18.54 | 26.73 |
| js/nbody | 32.53 | 11.78 | 32.15 |
| js/arrays | 6.62 | 2.72 | 6.48 |
| **geometric mean (kernels)** | **2.066** | **1.533** | **2.411** |
| js/richards | 11.71 | 9.17 | 11.74 |
| js/deltablue | 20.52 | 16.55 | 22.87 |
| js/navier-stokes | 8.60 | 2.23 | 10.16 |
| js/splay | 2.06 | 1.99 | 2.42 |
| js/crypto | 8.29 | 3.23 | 9.72 |
| **geometric mean (programs)** | **8.123** | **4.648** | **9.153** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1941 | 1569 | 86 | 36 | 119 | 100 | 23 | 1112 | 805 | 205 | 158 | 6153 | 518384 |
| js/fib | ours-pgo | 1741 | 1898 | 101 | 37 | 100 | 87 | 22 | 775 | 687 | 187 | 168 | 5803 | 505424 |
| js/fib | ours-wasm | 1941 | 1569 |  |  |  |  |  |  |  | 1502 |  | 5012 | 406765 |
| js/loop | ours | 1360 | 1300 | 88 | 26 | 79 | 70 | 9 | 844 | 770 | 237 | 172 | 4954 | 509928 |
| js/loop | ours-pgo | 1694 | 1273 | 71 | 33 | 82 | 91 | 9 | 743 | 628 | 178 | 161 | 4963 | 505168 |
| js/loop | ours-wasm | 1360 | 1300 |  |  |  |  |  |  |  | 1285 |  | 3945 | 405938 |
| js/gcd | ours | 1431 | 1374 | 66 | 41 | 76 | 95 | 11 | 835 | 701 | 192 | 170 | 4991 | 518456 |
| js/gcd | ours-pgo | 1438 | 1332 | 58 | 48 | 86 | 83 | 20 | 711 | 985 | 200 | 161 | 5122 | 509592 |
| js/gcd | ours-wasm | 1431 | 1374 |  |  |  |  |  |  |  | 1223 |  | 4028 | 407543 |
| js/collatz | ours | 1639 | 1287 | 68 | 26 | 91 | 70 | 10 | 792 | 717 | 184 | 178 | 5062 | 522688 |
| js/collatz | ours-pgo | 1545 | 1593 | 54 | 49 | 91 | 94 | 15 | 912 | 781 | 213 | 168 | 5514 | 513832 |
| js/collatz | ours-wasm | 1639 | 1287 |  |  |  |  |  |  |  | 1220 |  | 4147 | 409230 |
| js/primes | ours | 1368 | 1560 | 80 | 59 | 93 | 110 | 15 | 1045 | 738 | 186 | 172 | 5425 | 518592 |
| js/primes | ours-pgo | 1603 | 1417 | 52 | 46 | 82 | 85 | 10 | 727 | 682 | 168 | 169 | 5038 | 513832 |
| js/primes | ours-wasm | 1368 | 1560 |  |  |  |  |  |  |  | 1549 |  | 4477 | 408969 |
| js/mandel | ours | 1367 | 1483 | 64 | 43 | 74 | 90 | 14 | 668 | 663 | 160 | 178 | 4802 | 518456 |
| js/mandel | ours-pgo | 2131 | 1591 | 64 | 27 | 83 | 73 | 9 | 702 | 648 | 158 | 163 | 5647 | 509592 |
| js/mandel | ours-wasm | 1367 | 1483 |  |  |  |  |  |  |  | 1295 |  | 4145 | 407597 |
| js/series | ours | 1398 | 1359 | 64 | 27 | 101 | 79 | 9 | 751 | 713 | 209 | 171 | 4880 | 518264 |
| js/series | ours-pgo | 1381 | 1340 | 67 | 31 | 81 | 81 | 9 | 669 | 594 | 148 | 160 | 4561 | 509400 |
| js/series | ours-wasm | 1398 | 1359 |  |  |  |  |  |  |  | 1494 |  | 4251 | 407732 |
| js/strbuild | ours | 1568 | 1249 | 46 | 53 | 84 | 80 | 11 | 700 | 613 | 164 | 170 | 4737 | 527216 |
| js/strbuild | ours-pgo | 1229 | 1184 | 49 | 40 | 82 | 73 | 9 | 656 | 669 | 160 | 164 | 4315 | 531312 |
| js/strbuild | ours-wasm | 1568 | 1249 |  |  |  |  |  |  |  | 1189 |  | 4006 | 412877 |
| js/numstr | ours | 1237 | 1362 | 49 | 42 | 74 | 73 | 9 | 675 | 611 | 156 | 168 | 4455 | 527256 |
| js/numstr | ours-pgo | 1443 | 1387 | 66 | 59 | 108 | 86 | 15 | 845 | 621 | 174 | 169 | 4973 | 531352 |
| js/numstr | ours-wasm | 1237 | 1362 |  |  |  |  |  |  |  | 1464 |  | 4063 | 414241 |
| js/closures | ours | 1376 | 1433 | 46 | 44 | 86 | 74 | 9 | 795 | 648 | 166 | 171 | 4848 | 523328 |
| js/closures | ours-pgo | 1872 | 1497 | 74 | 45 | 106 | 71 | 8 | 737 | 698 | 170 | 175 | 5452 | 522728 |
| js/closures | ours-wasm | 1376 | 1433 |  |  |  |  |  |  |  | 1441 |  | 4250 | 411283 |
| js/trycatch | ours | 1270 | 1638 | 65 | 39 | 86 | 96 | 11 | 756 | 674 | 193 | 172 | 5000 | 522880 |
| js/trycatch | ours-pgo | 1381 | 1361 | 54 | 42 | 90 | 80 | 9 | 1161 | 707 | 190 | 193 | 5271 | 522880 |
| js/trycatch | ours-wasm | 1270 | 1638 |  |  |  |  |  |  |  | 1278 |  | 4186 | 411668 |
| js/strsearch | ours | 1581 | 1460 | 56 | 56 | 94 | 107 | 17 | 804 | 699 | 197 | 181 | 5250 | 541024 |
| js/strsearch | ours-pgo | 1350 | 1477 | 76 | 42 | 86 | 106 | 10 | 759 | 731 | 169 | 178 | 4984 | 553160 |
| js/strsearch | ours-wasm | 1581 | 1460 |  |  |  |  |  |  |  | 1398 |  | 4438 | 424536 |
| js/props | ours | 1462 | 1626 | 73 | 28 | 92 | 84 | 9 | 886 | 696 | 188 | 169 | 5312 | 535600 |
| js/props | ours-pgo | 1357 | 1334 | 56 | 51 | 82 | 83 | 8 | 772 | 857 | 202 | 183 | 4985 | 547736 |
| js/props | ours-wasm | 1462 | 1626 |  |  |  |  |  |  |  | 1222 |  | 4310 | 423804 |
| js/sched | ours | 1840 | 2886 | 158 | 83 | 191 | 168 | 29 | 1644 | 1506 | 374 | 309 | 9187 | 873024 |
| js/sched | ours-pgo | 1740 | 2867 | 147 | 90 | 187 | 171 | 32 | 1640 | 1465 | 353 | 322 | 9012 | 893496 |
| js/sched | ours-wasm | 1840 | 2886 |  |  |  |  |  |  |  | 2523 |  | 7249 | 656608 |
| js/nbody | ours | 1739 | 1636 | 94 | 46 | 109 | 115 | 13 | 848 | 809 | 172 | 185 | 5766 | 585264 |
| js/nbody | ours-pgo | 1838 | 2127 | 94 | 50 | 112 | 127 | 14 | 1046 | 1253 | 232 | 232 | 7125 | 650800 |
| js/nbody | ours-wasm | 1739 | 1636 |  |  |  |  |  |  |  | 1597 |  | 4972 | 459383 |
| js/arrays | ours | 2235 | 1673 | 101 | 37 | 109 | 112 | 9 | 967 | 790 | 206 | 183 | 6421 | 531464 |
| js/arrays | ours-pgo | 1533 | 1635 | 58 | 55 | 122 | 96 | 11 | 878 | 915 | 246 | 180 | 5729 | 535408 |
| js/arrays | ours-wasm | 2235 | 1673 |  |  |  |  |  |  |  | 1463 |  | 5372 | 416267 |
| js/startup | ours | 1434 | 1542 | 89 | 43 | 86 | 85 | 10 | 846 | 747 | 167 | 173 | 5222 | 509824 |
| js/startup | ours-pgo | 1941 | 1449 | 52 | 51 | 83 | 84 | 9 | 714 | 676 | 166 | 164 | 5388 | 509824 |
| js/startup | ours-wasm | 1434 | 1542 |  |  |  |  |  |  |  | 1413 |  | 4389 | 405553 |
| js/richards | ours | 1918 | 3120 | 169 | 118 | 217 | 188 | 20 | 1999 | 1669 | 415 | 386 | 10217 | 991080 |
| js/richards | ours-pgo | 2182 | 2974 | 162 | 84 | 192 | 192 | 28 | 1717 | 1701 | 396 | 438 | 10065 | 1028160 |
| js/richards | ours-wasm | 1918 | 3120 |  |  |  |  |  |  |  | 3335 |  | 8373 | 746467 |
| js/deltablue | ours | 2565 | 3622 | 200 | 99 | 232 | 213 | 23 | 2262 | 2224 | 521 | 455 | 12417 | 1138648 |
| js/deltablue | ours-pgo | 2938 | 4110 | 237 | 124 | 267 | 273 | 38 | 2563 | 2591 | 563 | 585 | 14287 | 1265840 |
| js/deltablue | ours-wasm | 2565 | 3622 |  |  |  |  |  |  |  | 3952 |  | 10140 | 855043 |
| js/navier-stokes | ours | 1779 | 2786 | 163 | 76 | 173 | 183 | 18 | 1573 | 1782 | 392 | 380 | 9305 | 973888 |
| js/navier-stokes | ours-pgo | 2327 | 3173 | 195 | 94 | 264 | 209 | 18 | 1850 | 2459 | 469 | 479 | 11536 | 1084696 |
| js/navier-stokes | ours-wasm | 1779 | 2786 |  |  |  |  |  |  |  | 3723 |  | 8287 | 730171 |
| js/splay | ours | 1697 | 1590 | 74 | 448 | 124 | 111 | 68 | 1056 | 1034 | 236 | 214 | 6651 | 662480 |
| js/splay | ours-pgo | 1879 | 2405 | 107 | 58 | 126 | 171 | 16 | 1635 | 1802 | 337 | 294 | 8830 | 818336 |
| js/splay | ours-wasm | 1697 | 1590 |  |  |  |  |  |  |  | 1617 |  | 4904 | 516019 |
| js/crypto | ours | 7213 | 5580 | 524 | 148 | 288 | 273 | 26 | 3087 | 12468 | 910 | 991 | 31507 | 2428296 |
| js/crypto | ours-pgo | 4647 | 5384 | 404 | 135 | 313 | 311 | 26 | 4409 | 7734 | 791 | 922 | 25076 | 1900128 |
| js/crypto | ours-wasm | 7213 | 5580 |  |  |  |  |  |  |  | 6906 |  | 19700 | 1421245 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1769 |
| js/deltablue | ours-wasm | 72 | 4158 |
| js/navier-stokes | ours-wasm | 1142 | 1730 |
| js/splay | ours-wasm | 12 | 1089 |
| js/crypto | ours-wasm | 0 | 1811 |
