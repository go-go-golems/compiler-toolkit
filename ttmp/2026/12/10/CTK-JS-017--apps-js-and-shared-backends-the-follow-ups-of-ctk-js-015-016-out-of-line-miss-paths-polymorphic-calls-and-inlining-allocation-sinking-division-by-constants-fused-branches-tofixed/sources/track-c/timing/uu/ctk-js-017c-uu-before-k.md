# Benchmarks: ctk-js-017c-uu-before-k

- **Run:** 2026-12-11 01:04 UTC, commit 3b0b671; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 5.07 7.18 8.42 → 2.26 2.98 5.16.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3794 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1445 | 174 | 178 | 320 | 321 |
| js/loop | 480 | 3073 | 176 | 175 | 283 | 281 |
| js/gcd | 573 | 808 | 539 | 341 | 606 | 424 |
| js/collatz | 275 | 1588 | 576 | 223 | 746 | 488 |
| js/primes | 1033 | 2179 | 1062 | 1031 | 1087 | 1083 |
| js/mandel | 47.5 | 257 | 17.6 | 17.1~ | 57.2 | 60.9 |
| js/series | 52.9~ | 297 | 22.8 | 22.4 | 57.7 | 59.0 |
| js/strbuild | 119 | 666 | 578 | 447 | 737 | 592 |
| js/numstr | 805 | 2667 | 1242 | 1062 | 1361 | 1145 |
| js/closures | 71.3 | 383 | 251 | 179 | 427 | 282 |
| js/trycatch | 1781 | 1120 | 43.4 | 42.5 | 95.8 | 93.2 |
| js/strsearch | 305 | 320 | 522 | 601 | 382 | 379 |
| js/props | 312 | 10595 | 7470 | 7671 | 9395 | 7256 |
| js/sched | 292 | 7482 | 6822 | 4827 | 6865 | 4315 |
| js/nbody | 328 | 10519 | 9759 | 3704 | 9672 | 2104 |
| js/arrays | 360 | 5652 | 2203 | 880 | 2190 | 818 |
| js/startup | 28.4~ | 34.6~ | 2.93~ | 2.63~ | 36.2~ | 36.1~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1411 | 171 | 175 | 286 | 285 |
| js/loop | 450 | 3039 | 173 | 172 | 247 | 246 |
| js/gcd | 543 | 773 | 536 | 338 | 569 | 387 |
| js/collatz | 245 | 1553 | 573 | 220 | 709 | 451 |
| js/primes | 1005 | 2146 | 1059 | 1028 | 1050 | 1047 |
| js/mandel | 17.5 | 220 | 14.7 | 14.5 | 22.9 | 24.9 |
| js/series | 24.4 | 261 | 19.9 | 19.8 | 21.3 | 22.1 |
| js/strbuild | 88.7 | 632 | 575 | 444 | 699 | 555 |
| js/numstr | 769 | 2628 | 1239 | 1059 | 1322 | 1107 |
| js/closures | 41.1 | 349 | 248 | 177 | 390 | 245 |
| js/trycatch | 1753 | 1085 | 40.4 | 39.9 | 59.4 | 56.9 |
| js/strsearch | 276 | 285 | 519 | 598 | 346 | 342 |
| js/props | 283 | 10560 | 7467 | 7669 | 9358 | 7217 |
| js/sched | 263 | 7450 | 6819 | 4824 | 6829 | 4277 |
| js/nbody | 298 | 10481 | 9756 | 3701 | 9635 | 2064 |
| js/arrays | 332 | 5616 | 2200 | 877 | 2153 | 781 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.12 | 0.12 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.69 | 0.44 | 0.74 | 0.50 |
| js/collatz | 0.16 | 0.37 | 0.14 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.49 | 0.48 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.07 | 0.10 | 0.11 |
| js/series | 0.09 | 0.08 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 0.91 | 0.70 | 1.11 | 0.88 |
| js/numstr | 0.29 | 0.47 | 0.40 | 0.50 | 0.42 |
| js/closures | 0.12 | 0.71 | 0.51 | 1.12 | 0.70 |
| js/trycatch | 1.62 | 0.04 | 0.04 | 0.05 | 0.05 |
| js/strsearch | 0.97 | 1.82 | 2.10 | 1.21 | 1.20 |
| js/props | 0.03 | 0.71 | 0.73 | 0.89 | 0.68 |
| js/sched | 0.04 | 0.92 | 0.65 | 0.92 | 0.57 |
| js/nbody | 0.03 | 0.93 | 0.35 | 0.92 | 0.20 |
| js/arrays | 0.06 | 0.39 | 0.16 | 0.38 | 0.14 |
| **geometric mean (kernels)** | **0.159** | **0.332** | **0.254** | **0.389** | **0.286** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.18 | 0.51 | 0.52 | 0.85 | 0.85 |
| js/loop | 6.75 | 0.38 | 0.38 | 0.55 | 0.55 |
| js/gcd | 1.42 | 0.99 | 0.62 | 1.05 | 0.71 |
| js/collatz | 6.34 | 2.34 | 0.90 | 2.89 | 1.84 |
| js/primes | 2.14 | 1.05 | 1.02 | 1.04 | 1.04 |
| js/mandel | 12.60 | 0.84 | 0.83 | 1.31 | 1.43 |
| js/series | 10.70 | 0.81 | 0.81 | 0.87 | 0.91 |
| js/strbuild | 7.12 | 6.48 | 5.01 | 7.88 | 6.25 |
| js/numstr | 3.42 | 1.61 | 1.38 | 1.72 | 1.44 |
| js/closures | 8.49 | 6.04 | 4.30 | 9.48 | 5.97 |
| js/trycatch | 0.62 | 0.02 | 0.02 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 1.88 | 2.16 | 1.25 | 1.24 |
| js/props | 37.34 | 26.41 | 27.12 | 33.09 | 25.52 |
| js/sched | 28.34 | 25.94 | 18.35 | 25.98 | 16.27 |
| js/nbody | 35.14 | 32.71 | 12.41 | 32.30 | 6.92 |
| js/arrays | 16.92 | 6.63 | 2.64 | 6.49 | 2.35 |
| **geometric mean (kernels)** | **6.295** | **2.089** | **1.599** | **2.447** | **1.798** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1765 | 1481 | 110 | 42 | 132 | 94 | 19 | 826 | 803 | 203 | 176 | 5650 | 547056 |
| js/fib | ours-pgo | 1323 | 1469 | 90 | 40 | 80 | 79 | 16 | 806 | 586 | 168 | 184 | 4839 | 538192 |
| js/fib | ours-wasm | 1765 | 1481 |  |  |  |  |  |  |  | 1265 |  | 4511 | 429514 |
| js/fib | ours-pgo-wasm | 1323 | 1469 |  |  |  |  |  |  |  | 1609 |  | 4401 | 425513 |
| js/loop | ours | 1667 | 1675 | 105 | 41 | 135 | 117 | 29 | 1236 | 814 | 197 | 197 | 6213 | 542696 |
| js/loop | ours-pgo | 1749 | 1652 | 120 | 40 | 134 | 114 | 21 | 1087 | 921 | 243 | 193 | 6273 | 537936 |
| js/loop | ours-wasm | 1667 | 1675 |  |  |  |  |  |  |  | 2033 |  | 5376 | 428673 |
| js/loop | ours-pgo-wasm | 1749 | 1652 |  |  |  |  |  |  |  | 1660 |  | 5061 | 424672 |
| js/gcd | ours | 1858 | 1725 | 89 | 48 | 88 | 86 | 13 | 1004 | 961 | 269 | 221 | 6363 | 551224 |
| js/gcd | ours-pgo | 1783 | 1514 | 73 | 51 | 97 | 85 | 21 | 857 | 822 | 209 | 202 | 5714 | 542360 |
| js/gcd | ours-wasm | 1858 | 1725 |  |  |  |  |  |  |  | 2670 |  | 6254 | 430254 |
| js/gcd | ours-pgo-wasm | 1783 | 1514 |  |  |  |  |  |  |  | 1680 |  | 4977 | 427080 |
| js/collatz | ours | 1602 | 1742 | 114 | 45 | 146 | 117 | 16 | 1170 | 1093 | 317 | 221 | 6582 | 551360 |
| js/collatz | ours-pgo | 2622 | 1863 | 119 | 57 | 106 | 118 | 16 | 1412 | 803 | 234 | 189 | 7539 | 546600 |
| js/collatz | ours-wasm | 1602 | 1742 |  |  |  |  |  |  |  | 1986 |  | 5331 | 432057 |
| js/collatz | ours-pgo-wasm | 2622 | 1863 |  |  |  |  |  |  |  | 1501 |  | 5986 | 431428 |
| js/primes | ours | 1351 | 1337 | 100 | 45 | 128 | 121 | 12 | 969 | 1022 | 192 | 182 | 5460 | 551360 |
| js/primes | ours-pgo | 1334 | 1313 | 89 | 29 | 106 | 87 | 9 | 799 | 623 | 181 | 179 | 4748 | 546600 |
| js/primes | ours-wasm | 1351 | 1337 |  |  |  |  |  |  |  | 1705 |  | 4393 | 431760 |
| js/primes | ours-pgo-wasm | 1334 | 1313 |  |  |  |  |  |  |  | 1240 |  | 3886 | 429954 |
| js/mandel | ours | 1410 | 1414 | 129 | 55 | 135 | 104 | 18 | 799 | 711 | 164 | 173 | 5111 | 551224 |
| js/mandel | ours-pgo | 1923 | 1340 | 88 | 36 | 102 | 106 | 10 | 871 | 729 | 172 | 177 | 5553 | 538264 |
| js/mandel | ours-wasm | 1410 | 1414 |  |  |  |  |  |  |  | 1360 |  | 4183 | 430346 |
| js/mandel | ours-pgo-wasm | 1923 | 1340 |  |  |  |  |  |  |  | 1621 |  | 4884 | 426678 |
| js/series | ours | 1291 | 1347 | 82 | 30 | 95 | 78 | 10 | 801 | 599 | 164 | 199 | 4694 | 551032 |
| js/series | ours-pgo | 2052 | 1420 | 78 | 46 | 80 | 75 | 14 | 693 | 597 | 167 | 171 | 5391 | 542168 |
| js/series | ours-wasm | 1291 | 1347 |  |  |  |  |  |  |  | 1445 |  | 4083 | 430560 |
| js/series | ours-pgo-wasm | 2052 | 1420 |  |  |  |  |  |  |  | 1263 |  | 4734 | 427684 |
| js/strbuild | ours | 1552 | 1384 | 74 | 46 | 106 | 107 | 11 | 849 | 669 | 186 | 183 | 5165 | 555888 |
| js/strbuild | ours-pgo | 1459 | 1586 | 74 | 56 | 114 | 110 | 11 | 930 | 685 | 170 | 185 | 5378 | 559984 |
| js/strbuild | ours-wasm | 1552 | 1384 |  |  |  |  |  |  |  | 1370 |  | 4306 | 435841 |
| js/strbuild | ours-pgo-wasm | 1459 | 1586 |  |  |  |  |  |  |  | 1522 |  | 4566 | 438752 |
| js/numstr | ours | 1457 | 1369 | 82 | 50 | 111 | 120 | 13 | 898 | 732 | 185 | 180 | 5197 | 560024 |
| js/numstr | ours-pgo | 1442 | 1376 | 84 | 43 | 81 | 77 | 10 | 776 | 711 | 198 | 198 | 4995 | 564120 |
| js/numstr | ours-wasm | 1457 | 1369 |  |  |  |  |  |  |  | 1690 |  | 4516 | 437477 |
| js/numstr | ours-pgo-wasm | 1442 | 1376 |  |  |  |  |  |  |  | 1614 |  | 4432 | 444593 |
| js/closures | ours | 1520 | 1365 | 79 | 31 | 90 | 102 | 11 | 820 | 658 | 177 | 186 | 5038 | 556096 |
| js/closures | ours-pgo | 1640 | 1488 | 107 | 63 | 101 | 93 | 11 | 1034 | 643 | 185 | 180 | 5546 | 551400 |
| js/closures | ours-wasm | 1520 | 1365 |  |  |  |  |  |  |  | 1812 |  | 4696 | 434414 |
| js/closures | ours-pgo-wasm | 1640 | 1488 |  |  |  |  |  |  |  | 1178 |  | 4306 | 433397 |
| js/trycatch | ours | 1690 | 1673 | 70 | 60 | 97 | 108 | 11 | 803 | 806 | 211 | 196 | 5727 | 555648 |
| js/trycatch | ours-pgo | 1523 | 1544 | 98 | 54 | 106 | 96 | 13 | 917 | 741 | 205 | 198 | 5495 | 555648 |
| js/trycatch | ours-wasm | 1690 | 1673 |  |  |  |  |  |  |  | 1643 |  | 5006 | 434690 |
| js/trycatch | ours-pgo-wasm | 1523 | 1544 |  |  |  |  |  |  |  | 1534 |  | 4602 | 434616 |
| js/strsearch | ours | 1486 | 1440 | 72 | 42 | 81 | 98 | 11 | 837 | 699 | 190 | 189 | 5145 | 573792 |
| js/strsearch | ours-pgo | 1644 | 1460 | 85 | 44 | 89 | 84 | 11 | 792 | 722 | 209 | 192 | 5331 | 585928 |
| js/strsearch | ours-wasm | 1486 | 1440 |  |  |  |  |  |  |  | 1566 |  | 4492 | 448699 |
| js/strsearch | ours-pgo-wasm | 1644 | 1460 |  |  |  |  |  |  |  | 1475 |  | 4578 | 457499 |
| js/props | ours | 1323 | 1440 | 79 | 28 | 84 | 73 | 9 | 742 | 666 | 169 | 185 | 4798 | 568368 |
| js/props | ours-pgo | 1328 | 1748 | 81 | 30 | 88 | 89 | 11 | 857 | 778 | 210 | 211 | 5432 | 580504 |
| js/props | ours-wasm | 1323 | 1440 |  |  |  |  |  |  |  | 1678 |  | 4442 | 447817 |
| js/props | ours-pgo-wasm | 1328 | 1748 |  |  |  |  |  |  |  | 1483 |  | 4559 | 457450 |
| js/sched | ours | 1643 | 2833 | 184 | 93 | 166 | 163 | 25 | 1507 | 1509 | 388 | 338 | 8849 | 938560 |
| js/sched | ours-pgo | 1592 | 2405 | 169 | 86 | 184 | 182 | 22 | 2306 | 1524 | 357 | 348 | 9174 | 959032 |
| js/sched | ours-wasm | 1643 | 2833 |  |  |  |  |  |  |  | 2790 |  | 7265 | 710549 |
| js/sched | ours-pgo-wasm | 1592 | 2405 |  |  |  |  |  |  |  | 2897 |  | 6894 | 719683 |
| js/nbody | ours | 1526 | 1645 | 93 | 45 | 93 | 95 | 11 | 787 | 748 | 157 | 201 | 5400 | 622128 |
| js/nbody | ours-pgo | 1426 | 1908 | 90 | 34 | 95 | 90 | 10 | 844 | 1060 | 203 | 236 | 5996 | 691760 |
| js/nbody | ours-wasm | 1526 | 1645 |  |  |  |  |  |  |  | 1289 |  | 4460 | 486908 |
| js/nbody | ours-pgo-wasm | 1426 | 1908 |  |  |  |  |  |  |  | 2083 |  | 5417 | 840405 |
| js/arrays | ours | 1199 | 1178 | 67 | 25 | 75 | 67 | 9 | 632 | 646 | 160 | 179 | 4236 | 564232 |
| js/arrays | ours-pgo | 1189 | 1127 | 66 | 27 | 77 | 69 | 9 | 652 | 578 | 142 | 187 | 4122 | 568176 |
| js/arrays | ours-wasm | 1199 | 1178 |  |  |  |  |  |  |  | 1413 |  | 3790 | 439399 |
| js/arrays | ours-pgo-wasm | 1189 | 1127 |  |  |  |  |  |  |  | 1169 |  | 3484 | 445154 |
| js/startup | ours | 1096 | 1100 | 70 | 35 | 73 | 68 | 9 | 591 | 515 | 147 | 171 | 3876 | 542592 |
| js/startup | ours-pgo | 1082 | 1061 | 62 | 24 | 72 | 65 | 7 | 608 | 546 | 152 | 175 | 3854 | 542592 |
| js/startup | ours-wasm | 1096 | 1100 |  |  |  |  |  |  |  | 1305 |  | 3501 | 428270 |
| js/startup | ours-pgo-wasm | 1082 | 1061 |  |  |  |  |  |  |  | 1041 |  | 3183 | 428270 |
