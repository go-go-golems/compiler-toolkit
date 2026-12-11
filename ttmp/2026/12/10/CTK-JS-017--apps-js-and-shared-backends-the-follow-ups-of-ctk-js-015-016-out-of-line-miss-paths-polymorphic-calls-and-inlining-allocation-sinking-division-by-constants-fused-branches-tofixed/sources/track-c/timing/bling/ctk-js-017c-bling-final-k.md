# Benchmarks: ctk-js-017c-bling-final-k

- **Run:** 2026-12-11 16:38 UTC, commit 5bf8f5d; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.17 2.73 2.29 → 1.23 1.68 1.93.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 704 | 187 | 187 | 236 | 237 |
| js/loop | 311 | 1257 | 103 | 103 | 305 | 308 |
| js/gcd | 389 | 526 | 319 | 219 | 395 | 289 |
| js/collatz | 127 | 721 | 313 | 109 | 405 | 132 |
| js/primes | 400 | 1004 | 404 | 395 | 752 | 422 |
| js/mandel | 29.0 | 112 | 10.3 | 9.37 | 35.6 | 36.7 |
| js/series | 25.3 | 117 | 6.43 | 5.56 | 34.7 | 36.2 |
| js/strbuild | 67.4 | 235 | 281 | 242 | 420 | 373 |
| js/numstr | 313 | 895 | 554 | 461 | 696 | 560 |
| js/closures | 41.8 | 181 | 133 | 79.1 | 283 | 170 |
| js/trycatch | 798 | 473 | 21.2 | 19.8 | 60.6 | 59.7 |
| js/strsearch | 342 | 348 | 293 | 283 | 235 | 241 |
| js/props | 203 | 4045 | 3258 | 2589 | 5269 | 3978 |
| js/sched | 166 | 2928 | 2648 | 1781 | 3584 | 2109 |
| js/nbody | 154 | 4040 | 3544 | 1225 | 4810 | 1186 |
| js/arrays | 217 | 2157 | 902 | 518 | 1127 | 555 |
| js/startup | 17.1~ | 19.5~ | 2.26~ | 1.52~ | 20.6 | 21.2~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 683 | 185 | 185 | 215 | 215 |
| js/loop | 293 | 1235 | 100 | 101 | 285 | 287 |
| js/gcd | 370 | 505 | 317 | 217 | 373 | 268 |
| js/collatz | 110 | 701 | 311 | 107 | 384 | 110 |
| js/primes | 382 | 983 | 402 | 393 | 731 | 400 |
| js/mandel | 11.8 | 91.7 | 8.06 | 7.85 | 15.5 | 15.8 |
| js/series | 7.59 | 95.7 | 4.17 | 4.04 | 14.3 | 14.8 |
| js/strbuild | 48.8 | 214 | 279 | 241 | 397 | 350 |
| js/numstr | 291 | 870 | 552 | 460 | 672 | 537 |
| js/closures | 24.0 | 161 | 131 | 77.6 | 259 | 146 |
| js/trycatch | 779 | 453 | 19.0 | 18.3 | 38.5 | 36.8 |
| js/strsearch | 324 | 327 | 291 | 282 | 212 | 219 |
| js/props | 185 | 4023 | 3256 | 2587 | 5246 | 3956 |
| js/sched | 148 | 2908 | 2645 | 1780 | 3561 | 2085 |
| js/nbody | 136 | 4015 | 3542 | 1223 | 4786 | 1162 |
| js/arrays | 197 | 2135 | 900 | 516 | 1104 | 532 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.27 | 0.27 | 0.32 | 0.31 |
| js/loop | 0.24 | 0.08 | 0.08 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.63 | 0.43 | 0.74 | 0.53 |
| js/collatz | 0.16 | 0.44 | 0.15 | 0.55 | 0.16 |
| js/primes | 0.39 | 0.41 | 0.40 | 0.74 | 0.41 |
| js/mandel | 0.13 | 0.09 | 0.09 | 0.17 | 0.17 |
| js/series | 0.08 | 0.04 | 0.04 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.30 | 1.12 | 1.85 | 1.63 |
| js/numstr | 0.33 | 0.64 | 0.53 | 0.77 | 0.62 |
| js/closures | 0.15 | 0.81 | 0.48 | 1.61 | 0.91 |
| js/trycatch | 1.72 | 0.04 | 0.04 | 0.08 | 0.08 |
| js/strsearch | 0.99 | 0.89 | 0.86 | 0.65 | 0.67 |
| js/props | 0.05 | 0.81 | 0.64 | 1.30 | 0.98 |
| js/sched | 0.05 | 0.91 | 0.61 | 1.22 | 0.72 |
| js/nbody | 0.03 | 0.88 | 0.30 | 1.19 | 0.29 |
| js/arrays | 0.09 | 0.42 | 0.24 | 0.52 | 0.25 |
| **geometric mean (kernels)** | **0.200** | **0.356** | **0.265** | **0.549** | **0.377** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 4.21 | 0.34 | 0.34 | 0.97 | 0.98 |
| js/gcd | 1.37 | 0.86 | 0.59 | 1.01 | 0.73 |
| js/collatz | 6.39 | 2.83 | 0.98 | 3.50 | 1.00 |
| js/primes | 2.58 | 1.05 | 1.03 | 1.91 | 1.05 |
| js/mandel | 7.78 | 0.68 | 0.67 | 1.31 | 1.34 |
| js/series | 12.60 | 0.55 | 0.53 | 1.88 | 1.95 |
| js/strbuild | 4.39 | 5.71 | 4.93 | 8.13 | 7.17 |
| js/numstr | 2.99 | 1.90 | 1.58 | 2.31 | 1.85 |
| js/closures | 6.70 | 5.44 | 3.23 | 10.79 | 6.09 |
| js/trycatch | 0.58 | 0.02 | 0.02 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 0.90 | 0.87 | 0.66 | 0.67 |
| js/props | 21.80 | 17.65 | 14.02 | 28.43 | 21.44 |
| js/sched | 19.70 | 17.92 | 12.06 | 24.13 | 14.13 |
| js/nbody | 29.43 | 25.97 | 8.97 | 35.09 | 8.52 |
| js/arrays | 10.81 | 4.56 | 2.62 | 5.59 | 2.69 |
| **geometric mean (kernels)** | **5.001** | **1.779** | **1.328** | **2.747** | **1.886** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1664 | 1423 | 79 | 30 | 90 | 74 | 792 | 614 | 205 | 143 | 5114 | 617800 |
| js/fib | ours-pgo | 1598 | 1331 | 72 | 33 | 77 | 76 | 807 | 553 | 200 | 143 | 4889 | 617104 |
| js/fib | ours-wasm | 1664 | 1423 |  |  |  |  |  |  | 1199 |  | 4286 | 429514 |
| js/fib | ours-pgo-wasm | 1598 | 1331 |  |  |  |  |  |  | 1114 |  | 4043 | 425513 |
| js/loop | ours | 1270 | 1251 | 77 | 28 | 70 | 70 | 755 | 525 | 183 | 145 | 4372 | 617512 |
| js/loop | ours-pgo | 1228 | 1221 | 67 | 29 | 71 | 70 | 731 | 509 | 183 | 143 | 4251 | 551304 |
| js/loop | ours-wasm | 1270 | 1251 |  |  |  |  |  |  | 1041 |  | 3562 | 428673 |
| js/loop | ours-pgo-wasm | 1228 | 1221 |  |  |  |  |  |  | 1029 |  | 3479 | 424657 |
| js/gcd | ours | 1751 | 1293 | 74 | 28 | 70 | 73 | 1246 | 612 | 252 | 154 | 5554 | 617840 |
| js/gcd | ours-pgo | 1393 | 1398 | 64 | 41 | 77 | 74 | 863 | 526 | 225 | 156 | 4816 | 617176 |
| js/gcd | ours-wasm | 1751 | 1293 |  |  |  |  |  |  | 1300 |  | 4344 | 430254 |
| js/gcd | ours-pgo-wasm | 1393 | 1398 |  |  |  |  |  |  | 1224 |  | 4014 | 427439 |
| js/collatz | ours | 1440 | 1363 | 74 | 32 | 73 | 74 | 835 | 513 | 187 | 150 | 4741 | 617984 |
| js/collatz | ours-pgo | 1332 | 1594 | 59 | 33 | 78 | 75 | 784 | 569 | 198 | 149 | 4872 | 617320 |
| js/collatz | ours-wasm | 1440 | 1363 |  |  |  |  |  |  | 1138 |  | 3941 | 432057 |
| js/collatz | ours-pgo-wasm | 1332 | 1594 |  |  |  |  |  |  | 1129 |  | 4056 | 430928 |
| js/primes | ours | 1263 | 1250 | 68 | 30 | 76 | 73 | 1184 | 574 | 215 | 148 | 4878 | 617984 |
| js/primes | ours-pgo | 1458 | 1528 | 66 | 43 | 72 | 74 | 867 | 549 | 208 | 148 | 5012 | 617320 |
| js/primes | ours-wasm | 1263 | 1250 |  |  |  |  |  |  | 1493 |  | 4005 | 431760 |
| js/primes | ours-pgo-wasm | 1458 | 1528 |  |  |  |  |  |  | 1412 |  | 4397 | 429535 |
| js/mandel | ours | 1520 | 1469 | 70 | 35 | 76 | 75 | 901 | 526 | 181 | 149 | 5002 | 617864 |
| js/mandel | ours-pgo | 1569 | 1436 | 65 | 33 | 76 | 74 | 879 | 634 | 229 | 148 | 5143 | 617176 |
| js/mandel | ours-wasm | 1520 | 1469 |  |  |  |  |  |  | 2158 |  | 5146 | 430346 |
| js/mandel | ours-pgo-wasm | 1569 | 1436 |  |  |  |  |  |  | 1394 |  | 4400 | 426663 |
| js/series | ours | 1403 | 1347 | 64 | 37 | 78 | 73 | 855 | 544 | 206 | 149 | 4756 | 617680 |
| js/series | ours-pgo | 1608 | 1527 | 71 | 35 | 81 | 102 | 967 | 608 | 225 | 147 | 5369 | 617008 |
| js/series | ours-wasm | 1403 | 1347 |  |  |  |  |  |  | 2002 |  | 4752 | 430560 |
| js/series | ours-pgo-wasm | 1608 | 1527 |  |  |  |  |  |  | 2021 |  | 5156 | 427677 |
| js/strbuild | ours | 2414 | 2372 | 129 | 55 | 119 | 117 | 1348 | 910 | 376 | 305 | 8143 | 618416 |
| js/strbuild | ours-pgo | 2268 | 1511 | 82 | 33 | 77 | 75 | 914 | 611 | 228 | 180 | 5979 | 618416 |
| js/strbuild | ours-wasm | 2414 | 2372 |  |  |  |  |  |  | 4595 |  | 9380 | 435841 |
| js/strbuild | ours-pgo-wasm | 2268 | 1511 |  |  |  |  |  |  | 1889 |  | 5668 | 438738 |
| js/numstr | ours | 3150 | 2800 | 198 | 161 | 305 | 169 | 1990 | 805 | 285 | 284 | 10147 | 618480 |
| js/numstr | ours-pgo | 1653 | 1575 | 69 | 46 | 101 | 74 | 1032 | 606 | 238 | 160 | 5554 | 618480 |
| js/numstr | ours-wasm | 3150 | 2800 |  |  |  |  |  |  | 2656 |  | 8606 | 437477 |
| js/numstr | ours-pgo-wasm | 1653 | 1575 |  |  |  |  |  |  | 1588 |  | 4816 | 444586 |
| js/closures | ours | 1377 | 1425 | 86 | 33 | 75 | 74 | 942 | 553 | 219 | 151 | 4935 | 618616 |
| js/closures | ours-pgo | 1493 | 1461 | 80 | 32 | 75 | 74 | 890 | 587 | 250 | 150 | 5090 | 618024 |
| js/closures | ours-wasm | 1377 | 1425 |  |  |  |  |  |  | 2225 |  | 5028 | 434414 |
| js/closures | ours-pgo-wasm | 1493 | 1461 |  |  |  |  |  |  | 1358 |  | 4311 | 433148 |
| js/trycatch | ours | 1636 | 1510 | 71 | 36 | 78 | 76 | 981 | 583 | 194 | 151 | 5314 | 618168 |
| js/trycatch | ours-pgo | 1514 | 1564 | 81 | 33 | 76 | 74 | 956 | 524 | 217 | 149 | 5187 | 618168 |
| js/trycatch | ours-wasm | 1636 | 1510 |  |  |  |  |  |  | 2260 |  | 5405 | 434690 |
| js/trycatch | ours-pgo-wasm | 1514 | 1564 |  |  |  |  |  |  | 1360 |  | 4437 | 434604 |
| js/strsearch | ours | 2712 | 2489 | 112 | 46 | 96 | 111 | 1399 | 841 | 327 | 217 | 8349 | 619936 |
| js/strsearch | ours-pgo | 1656 | 1588 | 69 | 46 | 79 | 81 | 1032 | 580 | 232 | 159 | 5522 | 619784 |
| js/strsearch | ours-wasm | 2712 | 2489 |  |  |  |  |  |  | 4106 |  | 9307 | 448699 |
| js/strsearch | ours-pgo-wasm | 1656 | 1588 |  |  |  |  |  |  | 1565 |  | 4808 | 457492 |
| js/props | ours | 1554 | 1520 | 71 | 39 | 82 | 76 | 1735 | 640 | 250 | 156 | 6123 | 618632 |
| js/props | ours-pgo | 2306 | 3200 | 190 | 73 | 173 | 171 | 2004 | 1238 | 452 | 848 | 10655 | 618528 |
| js/props | ours-wasm | 1554 | 1520 |  |  |  |  |  |  | 2394 |  | 5469 | 447817 |
| js/props | ours-pgo-wasm | 2306 | 3200 |  |  |  |  |  |  | 2953 |  | 8459 | 455052 |
| js/sched | ours | 3264 | 3745 | 142 | 72 | 175 | 141 | 2833 | 1119 | 441 | 270 | 12202 | 972416 |
| js/sched | ours-pgo | 1805 | 3068 | 172 | 73 | 156 | 157 | 1852 | 1177 | 434 | 290 | 9183 | 1037968 |
| js/sched | ours-wasm | 3264 | 3745 |  |  |  |  |  |  | 3044 |  | 10053 | 710549 |
| js/sched | ours-pgo-wasm | 1805 | 3068 |  |  |  |  |  |  | 3217 |  | 8091 | 755756 |
| js/nbody | ours | 1478 | 1905 | 76 | 42 | 84 | 84 | 1309 | 705 | 241 | 173 | 6097 | 684672 |
| js/nbody | ours-pgo | 2001 | 1887 | 108 | 42 | 95 | 95 | 1075 | 851 | 272 | 191 | 6617 | 684720 |
| js/nbody | ours-wasm | 1478 | 1905 |  |  |  |  |  |  | 1914 |  | 5296 | 486908 |
| js/nbody | ours-pgo-wasm | 2001 | 1887 |  |  |  |  |  |  | 2430 |  | 6318 | 686994 |
| js/arrays | ours | 1332 | 1342 | 63 | 35 | 76 | 74 | 834 | 531 | 633 | 186 | 5106 | 618568 |
| js/arrays | ours-pgo | 1294 | 1327 | 67 | 37 | 80 | 75 | 779 | 527 | 193 | 156 | 4534 | 618416 |
| js/arrays | ours-wasm | 1332 | 1342 |  |  |  |  |  |  | 1486 |  | 4160 | 439399 |
| js/arrays | ours-pgo-wasm | 1294 | 1327 |  |  |  |  |  |  | 1229 |  | 3850 | 445140 |
| js/startup | ours | 1285 | 1254 | 75 | 30 | 72 | 70 | 771 | 495 | 181 | 148 | 4381 | 617400 |
| js/startup | ours-pgo | 1776 | 1225 | 66 | 29 | 70 | 69 | 749 | 532 | 189 | 148 | 4852 | 617400 |
| js/startup | ours-wasm | 1285 | 1254 |  |  |  |  |  |  | 1181 |  | 3720 | 428270 |
| js/startup | ours-pgo-wasm | 1776 | 1225 |  |  |  |  |  |  | 1198 |  | 4199 | 428270 |
