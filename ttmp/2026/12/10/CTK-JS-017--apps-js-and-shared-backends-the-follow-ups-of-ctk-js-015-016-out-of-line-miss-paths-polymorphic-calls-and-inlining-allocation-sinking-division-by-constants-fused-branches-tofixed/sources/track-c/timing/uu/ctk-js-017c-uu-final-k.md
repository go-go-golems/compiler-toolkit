# Benchmarks: ctk-js-017c-uu-final-k

- **Run:** 2026-12-11 16:46 UTC, commit 5bf8f5d+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.42 10.92 10.9 → 9.8 9.54 9.95.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3788–3793 MHz over the rounds; other reserved CPUs at most 0.7 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 372 | 1441~ | 176 | 178 | 326 | 326 |
| js/loop | 486 | 3099 | 176 | 175 | 288 | 286 |
| js/gcd | 575 | 813 | 540 | 340 | 608 | 448 |
| js/collatz | 278 | 1590 | 577 | 232 | 748 | 262 |
| js/primes | 1037 | 2185 | 1063 | 1033 | 1090 | 1086 |
| js/mandel | 50.4 | 259 | 18.1 | 17.4~ | 61.7 | 62.6 |
| js/series | 57.3~ | 299 | 23.2 | 22.5 | 59.9~ | 62.6 |
| js/strbuild | 123 | 672 | 567 | 451 | 752 | 599 |
| js/numstr | 818 | 2698 | 1245 | 1064 | 1378 | 1155 |
| js/closures | 77.6 | 393 | 252 | 186 | 431 | 258 |
| js/trycatch | 1789 | 1126 | 44.5 | 42.4 | 103 | 98.0 |
| js/strsearch | 310 | 323 | 523 | 608 | 388 | 379 |
| js/props | 317 | 10608 | 7467 | 7214 | 9410~ | 7380 |
| js/sched | 295 | 7449 | 6809 | 4900 | 6906 | 4436 |
| js/nbody | 331 | 10512 | 9773 | 2771 | 9690~ | 2071 |
| js/arrays | 362 | 5640 | 2206~ | 912 | 2203 | 826 |
| js/startup | 31.0~ | 36.6~ | 3.59~ | 2.75~ | 37.9~ | 39.6~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1402 | 173 | 176 | 286 | 286 |
| js/loop | 451 | 3062 | 173 | 173 | 248 | 248 |
| js/gcd | 544 | 774 | 537 | 337 | 570 | 408 |
| js/collatz | 245 | 1552 | 573 | 229 | 710 | 224 |
| js/primes | 1006 | 2146 | 1059 | 1030 | 1051 | 1045 |
| js/mandel | 17.8 | 221 | 14.6 | 14.6 | 23.1 | 23.5 |
| js/series | 25.0 | 262 | 19.6 | 19.8 | 21.5 | 22.7 |
| js/strbuild | 90.1 | 633 | 563 | 449 | 706 | 558 |
| js/numstr | 779 | 2653 | 1242 | 1061 | 1335 | 1115 |
| js/closures | 42.2 | 355 | 248 | 183 | 388 | 217 |
| js/trycatch | 1756 | 1088 | 40.9 | 39.6 | 60.7 | 58.1 |
| js/strsearch | 277 | 286 | 519 | 605 | 348 | 338 |
| js/props | 284 | 10571 | 7464 | 7212 | 9369 | 7337 |
| js/sched | 263 | 7410 | 6806 | 4898 | 6865 | 4395 |
| js/nbody | 299 | 10467 | 9769 | 2768 | 9651 | 2028 |
| js/arrays | 330 | 5601 | 2202 | 909 | 2163 | 785 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.12 | 0.13 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.69 | 0.44 | 0.74 | 0.53 |
| js/collatz | 0.16 | 0.37 | 0.15 | 0.46 | 0.14 |
| js/primes | 0.47 | 0.49 | 0.48 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.07 | 0.10 | 0.11 |
| js/series | 0.10 | 0.07 | 0.08 | 0.08 | 0.09 |
| js/strbuild | 0.14 | 0.89 | 0.71 | 1.12 | 0.88 |
| js/numstr | 0.29 | 0.47 | 0.40 | 0.50 | 0.42 |
| js/closures | 0.12 | 0.70 | 0.52 | 1.09 | 0.61 |
| js/trycatch | 1.61 | 0.04 | 0.04 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 1.82 | 2.12 | 1.22 | 1.18 |
| js/props | 0.03 | 0.71 | 0.68 | 0.89 | 0.69 |
| js/sched | 0.04 | 0.92 | 0.66 | 0.93 | 0.59 |
| js/nbody | 0.03 | 0.93 | 0.26 | 0.92 | 0.19 |
| js/arrays | 0.06 | 0.39 | 0.16 | 0.39 | 0.14 |
| **geometric mean (kernels)** | **0.160** | **0.331** | **0.250** | **0.390** | **0.272** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.15 | 0.51 | 0.52 | 0.85 | 0.85 |
| js/loop | 6.79 | 0.38 | 0.38 | 0.55 | 0.55 |
| js/gcd | 1.42 | 0.99 | 0.62 | 1.05 | 0.75 |
| js/collatz | 6.32 | 2.34 | 0.93 | 2.89 | 0.91 |
| js/primes | 2.13 | 1.05 | 1.02 | 1.04 | 1.04 |
| js/mandel | 12.39 | 0.82 | 0.82 | 1.30 | 1.32 |
| js/series | 10.48 | 0.78 | 0.79 | 0.86 | 0.90 |
| js/strbuild | 7.02 | 6.25 | 4.98 | 7.84 | 6.19 |
| js/numstr | 3.40 | 1.59 | 1.36 | 1.71 | 1.43 |
| js/closures | 8.41 | 5.88 | 4.34 | 9.19 | 5.14 |
| js/trycatch | 0.62 | 0.02 | 0.02 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 1.87 | 2.18 | 1.25 | 1.22 |
| js/props | 37.23 | 26.29 | 25.40 | 33.00 | 25.84 |
| js/sched | 28.19 | 25.89 | 18.63 | 26.12 | 16.72 |
| js/nbody | 35.00 | 32.66 | 9.25 | 32.27 | 6.78 |
| js/arrays | 16.95 | 6.67 | 2.75 | 6.55 | 2.38 |
| **geometric mean (kernels)** | **6.263** | **2.072** | **1.568** | **2.442** | **1.704** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1961 | 2041 | 111 | 50 | 121 | 87 | 16 | 862 | 918 | 246 | 174 | 6587 | 547056 |
| js/fib | ours-pgo | 1801 | 1895 | 104 | 43 | 100 | 84 | 13 | 835 | 781 | 222 | 168 | 6044 | 538192 |
| js/fib | ours-wasm | 1961 | 2041 |  |  |  |  |  |  |  | 1446 |  | 5447 | 429514 |
| js/fib | ours-pgo-wasm | 1801 | 1895 |  |  |  |  |  |  |  | 1273 |  | 4968 | 425513 |
| js/loop | ours | 1565 | 1539 | 86 | 43 | 86 | 88 | 15 | 1222 | 711 | 190 | 171 | 5716 | 542696 |
| js/loop | ours-pgo | 1504 | 1387 | 86 | 47 | 95 | 93 | 11 | 907 | 754 | 190 | 173 | 5247 | 537936 |
| js/loop | ours-wasm | 1565 | 1539 |  |  |  |  |  |  |  | 1320 |  | 4424 | 428673 |
| js/loop | ours-pgo-wasm | 1504 | 1387 |  |  |  |  |  |  |  | 1524 |  | 4414 | 424657 |
| js/gcd | ours | 1422 | 1651 | 97 | 53 | 128 | 94 | 15 | 797 | 854 | 247 | 186 | 5542 | 551224 |
| js/gcd | ours-pgo | 2182 | 1468 | 82 | 51 | 86 | 83 | 14 | 889 | 735 | 210 | 181 | 5981 | 542360 |
| js/gcd | ours-wasm | 1422 | 1651 |  |  |  |  |  |  |  | 1272 |  | 4345 | 430254 |
| js/gcd | ours-pgo-wasm | 2182 | 1468 |  |  |  |  |  |  |  | 1569 |  | 5219 | 427439 |
| js/collatz | ours | 1452 | 1650 | 112 | 64 | 102 | 104 | 17 | 807 | 706 | 181 | 179 | 5374 | 551360 |
| js/collatz | ours-pgo | 1573 | 1753 | 96 | 45 | 91 | 92 | 11 | 1304 | 675 | 186 | 175 | 6001 | 546600 |
| js/collatz | ours-wasm | 1452 | 1650 |  |  |  |  |  |  |  | 1297 |  | 4399 | 432057 |
| js/collatz | ours-pgo-wasm | 1573 | 1753 |  |  |  |  |  |  |  | 1452 |  | 4779 | 430928 |
| js/primes | ours | 1351 | 1670 | 97 | 43 | 109 | 97 | 12 | 940 | 692 | 192 | 176 | 5380 | 551360 |
| js/primes | ours-pgo | 1471 | 1526 | 90 | 46 | 94 | 95 | 12 | 937 | 748 | 194 | 177 | 5390 | 542504 |
| js/primes | ours-wasm | 1351 | 1670 |  |  |  |  |  |  |  | 1323 |  | 4344 | 431760 |
| js/primes | ours-pgo-wasm | 1471 | 1526 |  |  |  |  |  |  |  | 1815 |  | 4812 | 429535 |
| js/mandel | ours | 1408 | 1551 | 93 | 50 | 96 | 93 | 19 | 849 | 738 | 212 | 189 | 5298 | 551224 |
| js/mandel | ours-pgo | 1643 | 1539 | 92 | 39 | 110 | 87 | 12 | 830 | 746 | 185 | 187 | 5468 | 538264 |
| js/mandel | ours-wasm | 1408 | 1551 |  |  |  |  |  |  |  | 1483 |  | 4442 | 430346 |
| js/mandel | ours-pgo-wasm | 1643 | 1539 |  |  |  |  |  |  |  | 1793 |  | 4974 | 426663 |
| js/series | ours | 1552 | 1640 | 106 | 55 | 97 | 115 | 21 | 902 | 680 | 185 | 179 | 5531 | 551032 |
| js/series | ours-pgo | 1575 | 1588 | 90 | 47 | 92 | 91 | 26 | 783 | 750 | 212 | 180 | 5433 | 542168 |
| js/series | ours-wasm | 1552 | 1640 |  |  |  |  |  |  |  | 1381 |  | 4574 | 430560 |
| js/series | ours-pgo-wasm | 1575 | 1588 |  |  |  |  |  |  |  | 1409 |  | 4572 | 427677 |
| js/strbuild | ours | 1955 | 1597 | 98 | 32 | 107 | 105 | 12 | 1079 | 808 | 234 | 195 | 6222 | 555888 |
| js/strbuild | ours-pgo | 1457 | 1557 | 84 | 49 | 98 | 92 | 14 | 915 | 876 | 231 | 193 | 5566 | 559984 |
| js/strbuild | ours-wasm | 1955 | 1597 |  |  |  |  |  |  |  | 1554 |  | 5106 | 435841 |
| js/strbuild | ours-pgo-wasm | 1457 | 1557 |  |  |  |  |  |  |  | 2024 |  | 5038 | 438738 |
| js/numstr | ours | 1459 | 1390 | 86 | 29 | 94 | 74 | 11 | 834 | 646 | 168 | 191 | 4983 | 560024 |
| js/numstr | ours-pgo | 1552 | 1530 | 85 | 37 | 99 | 96 | 14 | 919 | 714 | 193 | 201 | 5439 | 564120 |
| js/numstr | ours-wasm | 1459 | 1390 |  |  |  |  |  |  |  | 1326 |  | 4175 | 437477 |
| js/numstr | ours-pgo-wasm | 1552 | 1530 |  |  |  |  |  |  |  | 1922 |  | 5004 | 444586 |
| js/closures | ours | 1443 | 1583 | 74 | 32 | 84 | 73 | 13 | 854 | 607 | 178 | 178 | 5119 | 556096 |
| js/closures | ours-pgo | 1350 | 1474 | 85 | 389 | 123 | 75 | 62 | 787 | 808 | 234 | 185 | 5574 | 551400 |
| js/closures | ours-wasm | 1443 | 1583 |  |  |  |  |  |  |  | 1220 |  | 4246 | 434414 |
| js/closures | ours-pgo-wasm | 1350 | 1474 |  |  |  |  |  |  |  | 1368 |  | 4192 | 433148 |
| js/trycatch | ours | 1648 | 1546 | 70 | 50 | 89 | 83 | 10 | 856 | 731 | 179 | 192 | 5453 | 555648 |
| js/trycatch | ours-pgo | 1576 | 1410 | 406 | 32 | 94 | 111 | 19 | 1042 | 709 | 185 | 191 | 5774 | 555648 |
| js/trycatch | ours-wasm | 1648 | 1546 |  |  |  |  |  |  |  | 1331 |  | 4525 | 434690 |
| js/trycatch | ours-pgo-wasm | 1576 | 1410 |  |  |  |  |  |  |  | 1425 |  | 4411 | 434604 |
| js/strsearch | ours | 1424 | 1393 | 69 | 46 | 94 | 78 | 14 | 765 | 695 | 171 | 216 | 4964 | 573792 |
| js/strsearch | ours-pgo | 1386 | 1910 | 74 | 53 | 114 | 92 | 11 | 955 | 781 | 202 | 196 | 5773 | 585928 |
| js/strsearch | ours-wasm | 1424 | 1393 |  |  |  |  |  |  |  | 1473 |  | 4290 | 448699 |
| js/strsearch | ours-pgo-wasm | 1386 | 1910 |  |  |  |  |  |  |  | 1693 |  | 4989 | 457492 |
| js/props | ours | 1310 | 1280 | 64 | 41 | 84 | 91 | 9 | 824 | 675 | 168 | 187 | 4734 | 568368 |
| js/props | ours-pgo | 1877 | 1581 | 122 | 48 | 92 | 105 | 15 | 881 | 808 | 202 | 197 | 5929 | 576480 |
| js/props | ours-wasm | 1310 | 1280 |  |  |  |  |  |  |  | 1295 |  | 3885 | 447817 |
| js/props | ours-pgo-wasm | 1877 | 1581 |  |  |  |  |  |  |  | 1527 |  | 4985 | 455052 |
| js/sched | ours | 1467 | 2695 | 152 | 83 | 175 | 174 | 30 | 1929 | 1532 | 413 | 363 | 9013 | 938560 |
| js/sched | ours-pgo | 2186 | 3512 | 265 | 154 | 227 | 239 | 41 | 2505 | 2339 | 531 | 443 | 12441 | 1008184 |
| js/sched | ours-wasm | 1467 | 2695 |  |  |  |  |  |  |  | 3201 |  | 7362 | 710549 |
| js/sched | ours-pgo-wasm | 2186 | 3512 |  |  |  |  |  |  |  | 4450 |  | 10149 | 755756 |
| js/nbody | ours | 1935 | 2118 | 130 | 73 | 126 | 117 | 12 | 1291 | 1344 | 286 | 233 | 7665 | 622128 |
| js/nbody | ours-pgo | 2284 | 2315 | 189 | 74 | 195 | 128 | 13 | 1294 | 1484 | 299 | 258 | 8532 | 695928 |
| js/nbody | ours-wasm | 1935 | 2118 |  |  |  |  |  |  |  | 2604 |  | 6658 | 486908 |
| js/nbody | ours-pgo-wasm | 2284 | 2315 |  |  |  |  |  |  |  | 3069 |  | 7668 | 686994 |
| js/arrays | ours | 1496 | 1413 | 83 | 49 | 89 | 84 | 14 | 803 | 684 | 171 | 193 | 5079 | 564232 |
| js/arrays | ours-pgo | 1640 | 1524 | 76 | 49 | 115 | 124 | 14 | 939 | 716 | 204 | 201 | 5601 | 568176 |
| js/arrays | ours-wasm | 1496 | 1413 |  |  |  |  |  |  |  | 1817 |  | 4726 | 439399 |
| js/arrays | ours-pgo-wasm | 1640 | 1524 |  |  |  |  |  |  |  | 1482 |  | 4645 | 445140 |
| js/startup | ours | 1654 | 1687 | 84 | 35 | 93 | 89 | 15 | 840 | 803 | 193 | 195 | 5687 | 542592 |
| js/startup | ours-pgo | 1548 | 1602 | 97 | 43 | 97 | 99 | 15 | 1175 | 728 | 203 | 185 | 5791 | 542592 |
| js/startup | ours-wasm | 1654 | 1687 |  |  |  |  |  |  |  | 1640 |  | 4981 | 428270 |
| js/startup | ours-pgo-wasm | 1548 | 1602 |  |  |  |  |  |  |  | 1464 |  | 4614 | 428270 |
