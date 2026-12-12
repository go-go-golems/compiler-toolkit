# Benchmarks: js018i-bling-after-k

- **Run:** 2026-12-12 01:15 UTC, commit ff1540c; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.24 6.13 7.89 → 1.1 4.25 6.94.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 312 | 187 | 186 | 237 | 236 |
| js/loop | 311 | 103 | 103 | 305 | 306 |
| js/gcd | 387 | 315 | 223 | 395 | 289 |
| js/collatz | 127 | 312 | 106 | 406 | 130 |
| js/primes | 399 | 399 | 387 | 759 | 421 |
| js/mandel | 29.0 | 10.0 | 9.39 | 35.8 | 36.4 |
| js/series | 25.5~ | 6.35~ | 5.54 | 35.5 | 36.1 |
| js/strbuild | 67.2 | 280 | 222 | 424 | 349 |
| js/numstr | 314 | 475 | 383 | 713 | 597 |
| js/closures | 41.4 | 135 | 67.1 | 264 | 158 |
| js/trycatch | 803 | 21.1 | 19.1 | 59.3 | 58.7 |
| js/strsearch | 343 | 284 | 284 | 263 | 266 |
| js/props | 199 | 3105 | 1706 | 4496 | 3230 |
| js/sched | 167 | 2505 | 329 | 3585 | 688 |
| js/nbody | 155 | 3379 | 728 | 4619 | 964 |
| js/arrays | 218 | 872 | 461 | 1116 | 465 |
| js/startup | 16.7 | 2.13~ | 1.43~ | 19.9 | 21.8~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 293 | 185 | 185 | 215 | 215 |
| js/loop | 294 | 101 | 101 | 284 | 284 |
| js/gcd | 370 | 313 | 221 | 374 | 268 |
| js/collatz | 109 | 310 | 104 | 386 | 109 |
| js/primes | 382 | 396 | 386 | 738 | 398 |
| js/mandel | 11.5 | 7.90 | 7.96 | 15.5 | 15.7 |
| js/series | 7.44 | 4.22 | 4.11 | 14.4 | 15.4 |
| js/strbuild | 48.6 | 277 | 221 | 401 | 327 |
| js/numstr | 293 | 473 | 381 | 691 | 574 |
| js/closures | 23.0 | 133 | 65.7 | 243 | 136 |
| js/trycatch | 782 | 19.0 | 17.7 | 35.8 | 35.4 |
| js/strsearch | 324 | 282 | 282 | 242 | 243 |
| js/props | 182 | 3103 | 1705 | 4473 | 3208 |
| js/sched | 148 | 2503 | 328 | 3563 | 666 |
| js/nbody | 137 | 3377 | 726 | 4595 | 940 |
| js/arrays | 199 | 870 | 459 | 1095 | 443 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 0.34 | 0.34 | 0.96 | 0.97 |
| js/gcd | 0.85 | 0.60 | 1.01 | 0.73 |
| js/collatz | 2.83 | 0.95 | 3.52 | 1.00 |
| js/primes | 1.04 | 1.01 | 1.93 | 1.04 |
| js/mandel | 0.68 | 0.69 | 1.35 | 1.36 |
| js/series | 0.57 | 0.55 | 1.94 | 2.07 |
| js/strbuild | 5.71 | 4.55 | 8.26 | 6.74 |
| js/numstr | 1.62 | 1.30 | 2.36 | 1.96 |
| js/closures | 5.78 | 2.85 | 10.53 | 5.89 |
| js/trycatch | 0.02 | 0.02 | 0.05 | 0.05 |
| js/strsearch | 0.87 | 0.87 | 0.75 | 0.75 |
| js/props | 17.05 | 9.37 | 24.58 | 17.63 |
| js/sched | 16.88 | 2.21 | 24.03 | 4.49 |
| js/nbody | 24.65 | 5.30 | 33.54 | 6.86 |
| js/arrays | 4.37 | 2.31 | 5.50 | 2.23 |
| **geometric mean (kernels)** | **1.744** | **1.091** | **2.734** | **1.700** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1965 | 1308 | 133 | 34 | 106 | 91 | 962 | 709 | 262 | 139 | 5752 | 552320 |
| js/fib | ours-pgo | 1558 | 1237 | 74 | 34 | 90 | 91 | 828 | 557 | 213 | 140 | 4864 | 551872 |
| js/fib | ours-wasm | 1965 | 1308 |  |  |  |  |  |  | 1354 |  | 4626 | 407226 |
| js/fib | ours-pgo-wasm | 1536 | 1270 |  |  |  |  |  |  | 1176 |  | 3983 | 404035 |
| js/loop | ours | 2059 | 1401 | 137 | 99 | 165 | 76 | 851 | 667 | 227 | 140 | 5857 | 552056 |
| js/loop | ours-pgo | 1542 | 1131 | 57 | 36 | 90 | 91 | 803 | 547 | 198 | 139 | 4666 | 551640 |
| js/loop | ours-wasm | 2059 | 1401 |  |  |  |  |  |  | 1248 |  | 4708 | 406399 |
| js/loop | ours-pgo-wasm | 1542 | 1223 |  |  |  |  |  |  | 1205 |  | 3969 | 403193 |
| js/gcd | ours | 2096 | 1346 | 66 | 30 | 101 | 88 | 871 | 674 | 238 | 138 | 5685 | 552384 |
| js/gcd | ours-pgo | 1539 | 1263 | 61 | 38 | 101 | 89 | 822 | 574 | 221 | 136 | 4877 | 551968 |
| js/gcd | ours-wasm | 2096 | 1346 |  |  |  |  |  |  | 1283 |  | 4726 | 408005 |
| js/gcd | ours-pgo-wasm | 1585 | 1232 |  |  |  |  |  |  | 1194 |  | 4010 | 406133 |
| js/collatz | ours | 1953 | 1332 | 114 | 44 | 114 | 83 | 918 | 673 | 242 | 138 | 5645 | 552528 |
| js/collatz | ours-pgo | 1588 | 1208 | 81 | 29 | 71 | 71 | 827 | 557 | 197 | 140 | 4796 | 552088 |
| js/collatz | ours-wasm | 1953 | 1332 |  |  |  |  |  |  | 1275 |  | 4560 | 409690 |
| js/collatz | ours-pgo-wasm | 1475 | 1138 |  |  |  |  |  |  | 1450 |  | 4063 | 409087 |
| js/primes | ours | 1929 | 1320 | 86 | 34 | 108 | 89 | 841 | 658 | 238 | 139 | 5486 | 552528 |
| js/primes | ours-pgo | 1552 | 1246 | 60 | 32 | 73 | 74 | 840 | 545 | 198 | 141 | 4788 | 552088 |
| js/primes | ours-wasm | 1929 | 1320 |  |  |  |  |  |  | 1265 |  | 4514 | 409429 |
| js/primes | ours-pgo-wasm | 1498 | 1130 |  |  |  |  |  |  | 1254 |  | 3882 | 407868 |
| js/mandel | ours | 1946 | 1315 | 199 | 33 | 105 | 82 | 852 | 641 | 234 | 138 | 5585 | 552384 |
| js/mandel | ours-pgo | 1601 | 1153 | 75 | 35 | 103 | 76 | 800 | 536 | 202 | 141 | 4751 | 551944 |
| js/mandel | ours-wasm | 1946 | 1315 |  |  |  |  |  |  | 1351 |  | 4611 | 408059 |
| js/mandel | ours-pgo-wasm | 1541 | 1125 |  |  |  |  |  |  | 1151 |  | 3818 | 405178 |
| js/series | ours | 2017 | 1285 | 71 | 37 | 102 | 81 | 852 | 673 | 231 | 142 | 5522 | 552224 |
| js/series | ours-pgo | 1514 | 1095 | 98 | 39 | 93 | 100 | 1113 | 578 | 219 | 140 | 5032 | 551752 |
| js/series | ours-wasm | 2017 | 1285 |  |  |  |  |  |  | 1212 |  | 4514 | 408194 |
| js/series | ours-pgo-wasm | 1529 | 1236 |  |  |  |  |  |  | 1236 |  | 4001 | 407309 |
| js/strbuild | ours | 2012 | 1388 | 65 | 39 | 123 | 99 | 911 | 702 | 256 | 141 | 5765 | 552960 |
| js/strbuild | ours-pgo | 1606 | 1481 | 91 | 53 | 111 | 102 | 878 | 627 | 234 | 146 | 5362 | 618656 |
| js/strbuild | ours-wasm | 2012 | 1388 |  |  |  |  |  |  | 1310 |  | 4709 | 413337 |
| js/strbuild | ours-pgo-wasm | 1560 | 1259 |  |  |  |  |  |  | 1290 |  | 4109 | 418912 |
| js/numstr | ours | 2026 | 1297 | 91 | 39 | 101 | 81 | 897 | 662 | 231 | 141 | 5600 | 553000 |
| js/numstr | ours-pgo | 1632 | 1438 | 69 | 38 | 103 | 84 | 866 | 634 | 218 | 149 | 5267 | 618640 |
| js/numstr | ours-wasm | 2026 | 1297 |  |  |  |  |  |  | 1307 |  | 4630 | 414702 |
| js/numstr | ours-pgo-wasm | 1550 | 1289 |  |  |  |  |  |  | 1310 |  | 4149 | 422412 |
| js/closures | ours | 1946 | 1266 | 67 | 31 | 108 | 87 | 870 | 655 | 246 | 145 | 5448 | 553160 |
| js/closures | ours-pgo | 1545 | 1192 | 73 | 40 | 96 | 87 | 895 | 617 | 215 | 144 | 4932 | 552720 |
| js/closures | ours-wasm | 1946 | 1266 |  |  |  |  |  |  | 1446 |  | 4658 | 411745 |
| js/closures | ours-pgo-wasm | 1737 | 1209 |  |  |  |  |  |  | 1216 |  | 4161 | 411147 |
| js/trycatch | ours | 2195 | 1256 | 77 | 31 | 104 | 77 | 875 | 650 | 226 | 147 | 5669 | 552712 |
| js/trycatch | ours-pgo | 1651 | 1260 | 78 | 32 | 98 | 86 | 827 | 776 | 278 | 144 | 5271 | 552712 |
| js/trycatch | ours-wasm | 2195 | 1256 |  |  |  |  |  |  | 1322 |  | 4773 | 412128 |
| js/trycatch | ours-pgo-wasm | 1524 | 1349 |  |  |  |  |  |  | 1162 |  | 4036 | 412036 |
| js/strsearch | ours | 2004 | 1354 | 103 | 45 | 132 | 107 | 908 | 780 | 248 | 147 | 5872 | 620016 |
| js/strsearch | ours-pgo | 1674 | 1315 | 77 | 44 | 101 | 116 | 946 | 603 | 235 | 151 | 5299 | 619864 |
| js/strsearch | ours-wasm | 2004 | 1354 |  |  |  |  |  |  | 1388 |  | 4746 | 424997 |
| js/strsearch | ours-pgo-wasm | 1637 | 1399 |  |  |  |  |  |  | 1615 |  | 4651 | 436199 |
| js/props | ours | 1924 | 1631 | 102 | 36 | 124 | 93 | 881 | 713 | 241 | 147 | 5926 | 618688 |
| js/props | ours-pgo | 1702 | 1461 | 66 | 34 | 110 | 88 | 925 | 710 | 257 | 163 | 5554 | 618752 |
| js/props | ours-wasm | 1924 | 1631 |  |  |  |  |  |  | 1409 |  | 4964 | 424305 |
| js/props | ours-pgo-wasm | 1568 | 1442 |  |  |  |  |  |  | 1339 |  | 4349 | 434334 |
| js/sched | ours | 2212 | 2239 | 129 | 83 | 181 | 139 | 1687 | 1220 | 483 | 266 | 8692 | 972520 |
| js/sched | ours-pgo | 2050 | 2622 | 143 | 69 | 192 | 172 | 1808 | 1235 | 507 | 283 | 9146 | 1038048 |
| js/sched | ours-wasm | 2212 | 2239 |  |  |  |  |  |  | 2936 |  | 7388 | 657803 |
| js/sched | ours-pgo-wasm | 1760 | 2425 |  |  |  |  |  |  | 2439 |  | 6624 | 702677 |
| js/nbody | ours | 2094 | 1391 | 231 | 58 | 126 | 89 | 1067 | 810 | 282 | 160 | 6344 | 619192 |
| js/nbody | ours-pgo | 2043 | 1591 | 126 | 57 | 155 | 162 | 1228 | 1031 | 343 | 194 | 6980 | 684960 |
| js/nbody | ours-wasm | 2094 | 1391 |  |  |  |  |  |  | 1563 |  | 5048 | 460494 |
| js/nbody | ours-pgo-wasm | 2048 | 1643 |  |  |  |  |  |  | 2002 |  | 5693 | 542057 |
| js/arrays | ours | 2064 | 1295 | 80 | 32 | 104 | 83 | 859 | 668 | 244 | 145 | 5615 | 553112 |
| js/arrays | ours-pgo | 1656 | 1407 | 70 | 40 | 121 | 95 | 879 | 610 | 235 | 146 | 5296 | 618496 |
| js/arrays | ours-wasm | 2064 | 1295 |  |  |  |  |  |  | 1414 |  | 4773 | 416729 |
| js/arrays | ours-pgo-wasm | 1629 | 1246 |  |  |  |  |  |  | 1379 |  | 4254 | 423134 |
| js/startup | ours | 2061 | 1303 | 237 | 33 | 104 | 82 | 862 | 650 | 237 | 138 | 5743 | 551944 |
| js/startup | ours-pgo | 1531 | 1275 | 75 | 43 | 94 | 88 | 820 | 592 | 208 | 141 | 4929 | 551944 |
| js/startup | ours-wasm | 2061 | 1303 |  |  |  |  |  |  | 1301 |  | 4665 | 406014 |
| js/startup | ours-pgo-wasm | 1590 | 1272 |  |  |  |  |  |  | 1131 |  | 3993 | 406014 |
