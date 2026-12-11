# Benchmarks: ctk-js-017c-uu-after-k

- **Run:** 2026-12-11 15:17 UTC, commit 94263fe; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.02 7.9 3.88 → 9.62 9.88 7.6.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3775–3792 MHz over the rounds; other reserved CPUs at most 4.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 371 | 1425 | 177 | 178 | 324 | 325 |
| js/loop | 484 | 3131 | 176 | 175 | 288~ | 287 |
| js/gcd | 577 | 811 | 539 | 342 | 608 | 446 |
| js/collatz | 277 | 1589 | 576 | 215 | 750 | 390 |
| js/primes | 1039 | 2189~ | 1063 | 1028 | 1093 | 1075 |
| js/mandel | 50.6 | 259 | 18.1 | 17.5~ | 60.3~ | 63.3~ |
| js/series | 58.9~ | 302 | 23.4 | 23.2 | 66.7~ | 63.9~ |
| js/strbuild | 128~ | 682 | 583 | 437 | 744 | 744 |
| js/numstr | 817 | 2672 | 1245 | 1087 | 1372 | 1630 |
| js/closures | 77.3~ | 396~ | 247~ | 131~ | 439 | 253~ |
| js/trycatch | 1790 | 1126 | 44.9 | 43.4~ | 102~ | 99.1 |
| js/strsearch | 310 | 325 | 522 | 615 | 387 | 377 |
| js/props | 318 | 10645 | 7531 | 6286 | 9415 | 7564 |
| js/sched | 296 | 7506 | 6815 | 4898 | 6894 | 7597 |
| js/nbody | 331 | 10518 | 9772 | 2785 | 9745 | 6066~ |
| js/arrays | 363 | 5637 | 2205 | 911 | 2208 | 827 |
| js/startup | 33.8~ | 40.5~ | 3.73~ | 2.80~ | 39.6~ | 45.3~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 339 | 1386 | 173 | 175 | 286 | 286 |
| js/loop | 451 | 3096 | 173 | 172 | 247 | 247 |
| js/gcd | 544 | 774 | 535 | 339 | 569 | 406 |
| js/collatz | 246 | 1552 | 573 | 213 | 710 | 351 |
| js/primes | 1006 | 2149 | 1059 | 1025 | 1052 | 1036 |
| js/mandel | 18.1 | 221 | 14.3 | 14.7 | 22.8 | 24.9 |
| js/series | 25.3 | 264 | 19.7 | 20.4 | 22.4 | 22.6 |
| js/strbuild | 91.9 | 637 | 579 | 434 | 703 | 700 |
| js/numstr | 777 | 2630 | 1241 | 1084 | 1325 | 1591 |
| js/closures | 42.1 | 356 | 244 | 129 | 394 | 212 |
| js/trycatch | 1756 | 1085 | 41.2 | 40.6 | 60.4 | 58.5 |
| js/strsearch | 278 | 285 | 518 | 612 | 347 | 338 |
| js/props | 284 | 10605 | 7528 | 6283 | 9369 | 7520 |
| js/sched | 263 | 7468 | 6811 | 4896 | 6855 | 7556 |
| js/nbody | 299 | 10472 | 9768 | 2783 | 9699 | 6023 |
| js/arrays | 330 | 5595 | 2202 | 908 | 2162 | 785 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.12 | 0.13 | 0.21 | 0.21 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.69 | 0.44 | 0.74 | 0.53 |
| js/collatz | 0.16 | 0.37 | 0.14 | 0.46 | 0.23 |
| js/primes | 0.47 | 0.49 | 0.48 | 0.49 | 0.48 |
| js/mandel | 0.08 | 0.06 | 0.07 | 0.10 | 0.11 |
| js/series | 0.10 | 0.07 | 0.08 | 0.09 | 0.09 |
| js/strbuild | 0.14 | 0.91 | 0.68 | 1.10 | 1.10 |
| js/numstr | 0.30 | 0.47 | 0.41 | 0.50 | 0.61 |
| js/closures | 0.12 | 0.68 | 0.36 | 1.11 | 0.60 |
| js/trycatch | 1.62 | 0.04 | 0.04 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 1.82 | 2.14 | 1.22 | 1.18 |
| js/props | 0.03 | 0.71 | 0.59 | 0.88 | 0.71 |
| js/sched | 0.04 | 0.91 | 0.66 | 0.92 | 1.01 |
| js/nbody | 0.03 | 0.93 | 0.27 | 0.93 | 0.58 |
| js/arrays | 0.06 | 0.39 | 0.16 | 0.39 | 0.14 |
| **geometric mean (kernels)** | **0.160** | **0.331** | **0.242** | **0.390** | **0.322** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.09 | 0.51 | 0.52 | 0.84 | 0.84 |
| js/loop | 6.87 | 0.38 | 0.38 | 0.55 | 0.55 |
| js/gcd | 1.42 | 0.98 | 0.62 | 1.05 | 0.75 |
| js/collatz | 6.32 | 2.33 | 0.87 | 2.89 | 1.43 |
| js/primes | 2.14 | 1.05 | 1.02 | 1.05 | 1.03 |
| js/mandel | 12.20 | 0.79 | 0.81 | 1.25 | 1.37 |
| js/series | 10.42 | 0.78 | 0.81 | 0.89 | 0.89 |
| js/strbuild | 6.93 | 6.31 | 4.72 | 7.65 | 7.62 |
| js/numstr | 3.38 | 1.60 | 1.40 | 1.71 | 2.05 |
| js/closures | 8.44 | 5.78 | 3.05 | 9.35 | 5.03 |
| js/trycatch | 0.62 | 0.02 | 0.02 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 1.86 | 2.20 | 1.25 | 1.21 |
| js/props | 37.36 | 26.52 | 22.13 | 33.01 | 26.49 |
| js/sched | 28.37 | 25.87 | 18.60 | 26.04 | 28.70 |
| js/nbody | 35.02 | 32.67 | 9.31 | 32.44 | 20.14 |
| js/arrays | 16.97 | 6.68 | 2.76 | 6.56 | 2.38 |
| **geometric mean (kernels)** | **6.251** | **2.067** | **1.515** | **2.438** | **2.012** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 2039 | 1784 | 114 | 38 | 130 | 89 | 29 | 935 | 835 | 227 | 177 | 6396 | 547056 |
| js/fib | ours-pgo | 1727 | 1867 | 89 | 30 | 102 | 95 | 16 | 834 | 777 | 215 | 190 | 5940 | 538192 |
| js/fib | ours-wasm | 2039 | 1784 |  |  |  |  |  |  |  | 1494 |  | 5316 | 429514 |
| js/fib | ours-pgo-wasm | 1727 | 1867 |  |  |  |  |  |  |  | 1256 |  | 4849 | 425513 |
| js/loop | ours | 1513 | 1689 | 93 | 50 | 95 | 86 | 19 | 848 | 767 | 224 | 184 | 5565 | 542696 |
| js/loop | ours-pgo | 1385 | 1518 | 73 | 50 | 82 | 90 | 16 | 908 | 659 | 197 | 180 | 5158 | 537936 |
| js/loop | ours-wasm | 1513 | 1689 |  |  |  |  |  |  |  | 1719 |  | 4920 | 428673 |
| js/loop | ours-pgo-wasm | 1385 | 1518 |  |  |  |  |  |  |  | 1256 |  | 4158 | 424657 |
| js/gcd | ours | 1505 | 1611 | 92 | 35 | 103 | 95 | 10 | 817 | 769 | 208 | 185 | 5429 | 551224 |
| js/gcd | ours-pgo | 1582 | 1769 | 74 | 51 | 106 | 106 | 14 | 792 | 679 | 199 | 177 | 5549 | 542360 |
| js/gcd | ours-wasm | 1505 | 1611 |  |  |  |  |  |  |  | 1629 |  | 4745 | 430254 |
| js/gcd | ours-pgo-wasm | 1582 | 1769 |  |  |  |  |  |  |  | 1278 |  | 4629 | 427373 |
| js/collatz | ours | 1555 | 1469 | 102 | 40 | 99 | 115 | 11 | 894 | 644 | 179 | 176 | 5283 | 551360 |
| js/collatz | ours-pgo | 1798 | 1607 | 91 | 44 | 96 | 98 | 14 | 904 | 682 | 182 | 177 | 5692 | 546600 |
| js/collatz | ours-wasm | 1555 | 1469 |  |  |  |  |  |  |  | 1351 |  | 4375 | 432057 |
| js/collatz | ours-pgo-wasm | 1798 | 1607 |  |  |  |  |  |  |  | 1394 |  | 4798 | 431363 |
| js/primes | ours | 1346 | 1392 | 84 | 48 | 94 | 86 | 11 | 772 | 641 | 170 | 183 | 4827 | 551360 |
| js/primes | ours-pgo | 1585 | 1425 | 88 | 46 | 78 | 84 | 10 | 829 | 699 | 185 | 174 | 5203 | 546600 |
| js/primes | ours-wasm | 1346 | 1392 |  |  |  |  |  |  |  | 1688 |  | 4426 | 431760 |
| js/primes | ours-pgo-wasm | 1585 | 1425 |  |  |  |  |  |  |  | 1295 |  | 4305 | 429993 |
| js/mandel | ours | 1292 | 1573 | 80 | 39 | 80 | 88 | 17 | 729 | 632 | 170 | 176 | 4875 | 551224 |
| js/mandel | ours-pgo | 1805 | 1576 | 75 | 51 | 95 | 93 | 15 | 889 | 732 | 251 | 182 | 5764 | 538264 |
| js/mandel | ours-wasm | 1292 | 1573 |  |  |  |  |  |  |  | 1564 |  | 4429 | 430346 |
| js/mandel | ours-pgo-wasm | 1805 | 1576 |  |  |  |  |  |  |  | 1417 |  | 4798 | 426644 |
| js/series | ours | 1379 | 1471 | 93 | 39 | 77 | 81 | 10 | 786 | 706 | 197 | 185 | 5024 | 551032 |
| js/series | ours-pgo | 1509 | 1466 | 94 | 37 | 108 | 106 | 11 | 911 | 778 | 208 | 180 | 5407 | 542168 |
| js/series | ours-wasm | 1379 | 1471 |  |  |  |  |  |  |  | 1832 |  | 4682 | 430560 |
| js/series | ours-pgo-wasm | 1509 | 1466 |  |  |  |  |  |  |  | 1427 |  | 4401 | 427677 |
| js/strbuild | ours | 1596 | 1591 | 82 | 30 | 92 | 86 | 9 | 728 | 628 | 168 | 180 | 5189 | 555888 |
| js/strbuild | ours-pgo | 1598 | 1608 | 118 | 58 | 121 | 115 | 16 | 867 | 796 | 213 | 191 | 5699 | 568176 |
| js/strbuild | ours-wasm | 1596 | 1591 |  |  |  |  |  |  |  | 1724 |  | 4911 | 435841 |
| js/strbuild | ours-pgo-wasm | 1598 | 1608 |  |  |  |  |  |  |  | 1452 |  | 4658 | 445716 |
| js/numstr | ours | 1469 | 1493 | 103 | 42 | 108 | 103 | 13 | 814 | 623 | 163 | 176 | 5107 | 560024 |
| js/numstr | ours-pgo | 1487 | 1627 | 92 | 39 | 98 | 87 | 10 | 845 | 861 | 231 | 212 | 5586 | 572312 |
| js/numstr | ours-wasm | 1469 | 1493 |  |  |  |  |  |  |  | 1621 |  | 4584 | 437477 |
| js/numstr | ours-pgo-wasm | 1487 | 1627 |  |  |  |  |  |  |  | 1645 |  | 4758 | 451680 |
| js/closures | ours | 1474 | 1474 | 94 | 52 | 396 | 86 | 37 | 845 | 693 | 221 | 178 | 5548 | 556096 |
| js/closures | ours-pgo | 1350 | 1304 | 88 | 63 | 96 | 96 | 12 | 796 | 675 | 194 | 191 | 4864 | 555496 |
| js/closures | ours-wasm | 1474 | 1474 |  |  |  |  |  |  |  | 1450 |  | 4397 | 434414 |
| js/closures | ours-pgo-wasm | 1350 | 1304 |  |  |  |  |  |  |  | 1544 |  | 4197 | 435865 |
| js/trycatch | ours | 1458 | 1547 | 112 | 43 | 145 | 84 | 11 | 861 | 824 | 226 | 182 | 5492 | 555648 |
| js/trycatch | ours-pgo | 1701 | 1391 | 110 | 53 | 91 | 80 | 13 | 830 | 735 | 202 | 183 | 5389 | 555648 |
| js/trycatch | ours-wasm | 1458 | 1547 |  |  |  |  |  |  |  | 1461 |  | 4466 | 434690 |
| js/trycatch | ours-pgo-wasm | 1701 | 1391 |  |  |  |  |  |  |  | 1445 |  | 4537 | 434604 |
| js/strsearch | ours | 1403 | 1952 | 87 | 42 | 86 | 75 | 9 | 763 | 878 | 238 | 213 | 5745 | 573792 |
| js/strsearch | ours-pgo | 1608 | 1719 | 90 | 80 | 82 | 116 | 10 | 910 | 912 | 239 | 216 | 5980 | 585928 |
| js/strsearch | ours-wasm | 1403 | 1952 |  |  |  |  |  |  |  | 1543 |  | 4897 | 448699 |
| js/strsearch | ours-pgo-wasm | 1608 | 1719 |  |  |  |  |  |  |  | 2124 |  | 5450 | 457492 |
| js/props | ours | 1527 | 1569 | 112 | 64 | 107 | 118 | 12 | 932 | 926 | 223 | 202 | 5791 | 568368 |
| js/props | ours-pgo | 1653 | 1859 | 92 | 45 | 97 | 110 | 10 | 996 | 1477 | 236 | 224 | 6796 | 613488 |
| js/props | ours-wasm | 1527 | 1569 |  |  |  |  |  |  |  | 1473 |  | 4568 | 447817 |
| js/props | ours-pgo-wasm | 1653 | 1859 |  |  |  |  |  |  |  | 1668 |  | 5179 | 486885 |
| js/sched | ours | 1411 | 2691 | 181 | 79 | 157 | 150 | 20 | 1490 | 1366 | 337 | 338 | 8218 | 938560 |
| js/sched | ours-pgo | 2789 | 3110 | 188 | 79 | 182 | 228 | 27 | 1889 | 2204 | 454 | 441 | 11592 | 1081912 |
| js/sched | ours-wasm | 1411 | 2691 |  |  |  |  |  |  |  | 2539 |  | 6640 | 710549 |
| js/sched | ours-pgo-wasm | 2789 | 3110 |  |  |  |  |  |  |  | 3358 |  | 9256 | 811945 |
| js/nbody | ours | 1492 | 1472 | 89 | 58 | 97 | 80 | 10 | 840 | 862 | 195 | 212 | 5406 | 622128 |
| js/nbody | ours-pgo | 1679 | 1981 | 142 | 58 | 115 | 114 | 21 | 1094 | 1365 | 253 | 265 | 7085 | 769656 |
| js/nbody | ours-wasm | 1492 | 1472 |  |  |  |  |  |  |  | 1477 |  | 4441 | 486908 |
| js/nbody | ours-pgo-wasm | 1679 | 1981 |  |  |  |  |  |  |  | 3822 |  | 7483 | 794862 |
| js/arrays | ours | 1403 | 1252 | 78 | 42 | 96 | 75 | 9 | 729 | 594 | 172 | 181 | 4630 | 564232 |
| js/arrays | ours-pgo | 1406 | 1325 | 73 | 38 | 85 | 73 | 9 | 735 | 752 | 193 | 189 | 4878 | 568176 |
| js/arrays | ours-wasm | 1403 | 1252 |  |  |  |  |  |  |  | 1225 |  | 3879 | 439399 |
| js/arrays | ours-pgo-wasm | 1406 | 1325 |  |  |  |  |  |  |  | 1342 |  | 4073 | 445140 |
| js/startup | ours | 1916 | 1401 | 70 | 28 | 116 | 75 | 12 | 798 | 649 | 200 | 189 | 5455 | 542592 |
| js/startup | ours-pgo | 1373 | 1259 | 55 | 54 | 76 | 78 | 9 | 759 | 661 | 195 | 182 | 4699 | 542592 |
| js/startup | ours-wasm | 1916 | 1401 |  |  |  |  |  |  |  | 1339 |  | 4656 | 428270 |
| js/startup | ours-pgo-wasm | 1373 | 1259 |  |  |  |  |  |  |  | 1215 |  | 3846 | 428270 |
