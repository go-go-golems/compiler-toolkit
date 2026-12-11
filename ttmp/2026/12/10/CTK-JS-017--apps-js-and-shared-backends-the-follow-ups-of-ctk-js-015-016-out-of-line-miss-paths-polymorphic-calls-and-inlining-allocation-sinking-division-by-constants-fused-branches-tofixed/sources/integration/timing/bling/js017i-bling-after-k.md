# Benchmarks: js017i-bling-after-k

- **Run:** 2026-12-11 20:11 UTC, commit 874cfa6; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.17 1.09 0.75 → 1.03 1.07 0.8.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 310 | 187 | 186 | 234 | 236 |
| js/loop | 311 | 104 | 101 | 305 | 306 |
| js/gcd | 388 | 315 | 222 | 394 | 289 |
| js/collatz | 127 | 312 | 111 | 406 | 130 |
| js/primes | 399 | 399 | 387 | 759 | 420 |
| js/mandel | 29.6 | 10.3~ | 9.34 | 35.4 | 36.1 |
| js/series | 24.3~ | 6.28~ | 5.53 | 34.3 | 35.5~ |
| js/strbuild | 66.2 | 278 | 247 | 421 | 373 |
| js/numstr | 314 | 475 | 370 | 711 | 573 |
| js/closures | 41.9 | 136 | 68.7 | 264 | 162 |
| js/trycatch | 803 | 21.5 | 20.0 | 57.4 | 56.6 |
| js/strsearch | 342 | 290 | 282 | 263 | 263 |
| js/props | 200 | 3118 | 2337 | 4463 | 3509 |
| js/sched | 168 | 2494 | 1574 | 3588 | 1844 |
| js/nbody | 156 | 3348 | 1285 | 4682 | 1185 |
| js/arrays | 215 | 863 | 508 | 1121 | 553 |
| js/startup | 16.2 | 2.14 | 1.47~ | 20.1 | 21.0 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 292 | 185 | 185 | 215 | 215 |
| js/loop | 294 | 101 | 100.0 | 285 | 285 |
| js/gcd | 370 | 313 | 220 | 374 | 269 |
| js/collatz | 109 | 310 | 109 | 386 | 109 |
| js/primes | 382 | 397 | 386 | 738 | 398 |
| js/mandel | 11.9 | 8.12 | 7.87 | 15.6 | 15.7 |
| js/series | 7.40 | 4.15 | 4.06 | 14.3 | 14.9 |
| js/strbuild | 48.5 | 276 | 245 | 398 | 351 |
| js/numstr | 292 | 473 | 369 | 689 | 550 |
| js/closures | 23.6 | 134 | 67.2 | 241 | 138 |
| js/trycatch | 785 | 19.4 | 18.5 | 35.8 | 34.4 |
| js/strsearch | 324 | 288 | 280 | 242 | 241 |
| js/props | 182 | 3116 | 2336 | 4440 | 3485 |
| js/sched | 150 | 2492 | 1573 | 3566 | 1822 |
| js/nbody | 137 | 3346 | 1283 | 4659 | 1162 |
| js/arrays | 197 | 860 | 506 | 1099 | 530 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 0.35 | 0.34 | 0.97 | 0.97 |
| js/gcd | 0.85 | 0.60 | 1.01 | 0.73 |
| js/collatz | 2.83 | 1.00 | 3.53 | 0.99 |
| js/primes | 1.04 | 1.01 | 1.93 | 1.04 |
| js/mandel | 0.68 | 0.66 | 1.30 | 1.32 |
| js/series | 0.56 | 0.55 | 1.93 | 2.01 |
| js/strbuild | 5.68 | 5.05 | 8.21 | 7.23 |
| js/numstr | 1.62 | 1.26 | 2.36 | 1.88 |
| js/closures | 5.68 | 2.85 | 10.24 | 5.84 |
| js/trycatch | 0.02 | 0.02 | 0.05 | 0.04 |
| js/strsearch | 0.89 | 0.87 | 0.75 | 0.74 |
| js/props | 17.11 | 12.82 | 24.38 | 19.14 |
| js/sched | 16.61 | 10.48 | 23.77 | 12.15 |
| js/nbody | 24.46 | 9.38 | 34.05 | 8.49 |
| js/arrays | 4.36 | 2.57 | 5.57 | 2.69 |
| **geometric mean (kernels)** | **1.743** | **1.287** | **2.725** | **1.855** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1560 | 1092 | 112 | 30 | 93 | 76 | 720 | 562 | 199 | 137 | 4611 | 552264 |
| js/fib | ours-pgo | 1285 | 972 | 54 | 32 | 82 | 77 | 692 | 493 | 179 | 136 | 4029 | 551568 |
| js/fib | ours-wasm | 1560 | 1092 |  |  |  |  |  |  | 1070 |  | 3723 | 406765 |
| js/fib | ours-pgo-wasm | 1279 | 1062 |  |  |  |  |  |  | 988 |  | 3330 | 402767 |
| js/loop | ours | 1555 | 1089 | 74 | 60 | 180 | 72 | 724 | 571 | 194 | 134 | 4681 | 551976 |
| js/loop | ours-pgo | 1259 | 964 | 55 | 31 | 83 | 72 | 692 | 488 | 179 | 136 | 3983 | 551304 |
| js/loop | ours-wasm | 1555 | 1089 |  |  |  |  |  |  | 1043 |  | 3686 | 405938 |
| js/loop | ours-pgo-wasm | 1284 | 1051 |  |  |  |  |  |  | 983 |  | 3318 | 401925 |
| js/gcd | ours | 1547 | 1090 | 64 | 36 | 95 | 78 | 720 | 570 | 194 | 136 | 4560 | 552304 |
| js/gcd | ours-pgo | 1278 | 973 | 52 | 27 | 68 | 69 | 686 | 492 | 179 | 137 | 3985 | 551640 |
| js/gcd | ours-wasm | 1547 | 1090 |  |  |  |  |  |  | 1065 |  | 3703 | 407543 |
| js/gcd | ours-pgo-wasm | 1229 | 926 |  |  |  |  |  |  | 1027 |  | 3182 | 404865 |
| js/collatz | ours | 1548 | 1095 | 129 | 29 | 92 | 77 | 746 | 574 | 196 | 137 | 4654 | 552448 |
| js/collatz | ours-pgo | 1288 | 985 | 58 | 32 | 92 | 74 | 704 | 507 | 175 | 139 | 4082 | 551784 |
| js/collatz | ours-wasm | 1548 | 1095 |  |  |  |  |  |  | 1071 |  | 3715 | 409230 |
| js/collatz | ours-pgo-wasm | 1281 | 1066 |  |  |  |  |  |  | 1008 |  | 3354 | 407888 |
| js/primes | ours | 1622 | 1108 | 61 | 32 | 92 | 77 | 724 | 582 | 196 | 137 | 4657 | 552448 |
| js/primes | ours-pgo | 1356 | 949 | 55 | 33 | 84 | 79 | 684 | 507 | 188 | 137 | 4102 | 551784 |
| js/primes | ours-wasm | 1622 | 1108 |  |  |  |  |  |  | 1080 |  | 3810 | 408969 |
| js/primes | ours-pgo-wasm | 1218 | 1061 |  |  |  |  |  |  | 1058 |  | 3337 | 406637 |
| js/mandel | ours | 1548 | 1094 | 117 | 57 | 91 | 75 | 719 | 560 | 206 | 136 | 4631 | 552304 |
| js/mandel | ours-pgo | 1271 | 1048 | 61 | 31 | 86 | 72 | 678 | 489 | 182 | 135 | 4080 | 551640 |
| js/mandel | ours-wasm | 1548 | 1094 |  |  |  |  |  |  | 1073 |  | 3715 | 407597 |
| js/mandel | ours-pgo-wasm | 1264 | 1058 |  |  |  |  |  |  | 965 |  | 3287 | 403910 |
| js/series | ours | 1606 | 1093 | 67 | 28 | 89 | 75 | 723 | 571 | 199 | 135 | 4614 | 552120 |
| js/series | ours-pgo | 1279 | 1142 | 54 | 33 | 90 | 77 | 698 | 511 | 182 | 137 | 4229 | 551448 |
| js/series | ours-wasm | 1606 | 1093 |  |  |  |  |  |  | 1056 |  | 3755 | 407732 |
| js/series | ours-pgo-wasm | 1198 | 1049 |  |  |  |  |  |  | 1007 |  | 3254 | 404726 |
| js/strbuild | ours | 1585 | 1115 | 63 | 30 | 93 | 76 | 726 | 579 | 200 | 139 | 4633 | 552904 |
| js/strbuild | ours-pgo | 1295 | 1118 | 61 | 39 | 89 | 88 | 719 | 542 | 196 | 144 | 4320 | 618440 |
| js/strbuild | ours-wasm | 1585 | 1115 |  |  |  |  |  |  | 1097 |  | 3797 | 412877 |
| js/strbuild | ours-pgo-wasm | 1233 | 1188 |  |  |  |  |  |  | 1074 |  | 3495 | 415550 |
| js/numstr | ours | 1596 | 1112 | 63 | 31 | 93 | 77 | 732 | 573 | 203 | 139 | 4646 | 552920 |
| js/numstr | ours-pgo | 1335 | 1154 | 66 | 34 | 94 | 81 | 734 | 544 | 197 | 144 | 4413 | 618456 |
| js/numstr | ours-wasm | 1596 | 1112 |  |  |  |  |  |  | 1085 |  | 3793 | 414241 |
| js/numstr | ours-pgo-wasm | 1292 | 1091 |  |  |  |  |  |  | 1096 |  | 3479 | 420823 |
| js/closures | ours | 1558 | 1212 | 63 | 32 | 92 | 76 | 731 | 577 | 197 | 137 | 4704 | 553080 |
| js/closures | ours-pgo | 1286 | 1002 | 55 | 32 | 89 | 76 | 705 | 502 | 194 | 142 | 4109 | 552488 |
| js/closures | ours-wasm | 1558 | 1212 |  |  |  |  |  |  | 1105 |  | 3874 | 411283 |
| js/closures | ours-pgo-wasm | 1406 | 993 |  |  |  |  |  |  | 1021 |  | 3420 | 410001 |
| js/trycatch | ours | 1598 | 1111 | 116 | 39 | 91 | 77 | 751 | 575 | 205 | 138 | 4732 | 552632 |
| js/trycatch | ours-pgo | 1318 | 1052 | 55 | 33 | 88 | 75 | 713 | 512 | 186 | 139 | 4199 | 552632 |
| js/trycatch | ours-wasm | 1598 | 1111 |  |  |  |  |  |  | 1111 |  | 3820 | 411668 |
| js/trycatch | ours-pgo-wasm | 1296 | 1034 |  |  |  |  |  |  | 1020 |  | 3350 | 411562 |
| js/strsearch | ours | 1606 | 1201 | 63 | 31 | 91 | 77 | 760 | 606 | 208 | 143 | 4815 | 619960 |
| js/strsearch | ours-pgo | 1419 | 1075 | 59 | 37 | 89 | 78 | 742 | 562 | 205 | 147 | 4447 | 619784 |
| js/strsearch | ours-wasm | 1606 | 1201 |  |  |  |  |  |  | 1144 |  | 3951 | 424536 |
| js/strsearch | ours-pgo-wasm | 1282 | 1214 |  |  |  |  |  |  | 1264 |  | 3760 | 432654 |
| js/props | ours | 1607 | 1157 | 67 | 31 | 95 | 78 | 765 | 591 | 207 | 143 | 4769 | 618608 |
| js/props | ours-pgo | 1482 | 1206 | 63 | 32 | 90 | 80 | 866 | 674 | 217 | 154 | 4894 | 618672 |
| js/props | ours-wasm | 1607 | 1157 |  |  |  |  |  |  | 1176 |  | 3940 | 423843 |
| js/props | ours-pgo-wasm | 1274 | 1087 |  |  |  |  |  |  | 1122 |  | 3482 | 430088 |
| js/sched | ours | 1669 | 2015 | 119 | 61 | 167 | 147 | 1404 | 1032 | 373 | 256 | 7298 | 906880 |
| js/sched | ours-pgo | 1720 | 2260 | 134 | 65 | 158 | 158 | 1567 | 1351 | 438 | 298 | 8208 | 1037968 |
| js/sched | ours-wasm | 1669 | 2015 |  |  |  |  |  |  | 2040 |  | 5724 | 657193 |
| js/sched | ours-pgo-wasm | 1412 | 1962 |  |  |  |  |  |  | 2204 |  | 5578 | 697555 |
| js/nbody | ours | 1725 | 1219 | 86 | 34 | 102 | 84 | 1041 | 685 | 226 | 155 | 5390 | 619112 |
| js/nbody | ours-pgo | 1762 | 1388 | 110 | 53 | 123 | 121 | 1070 | 1082 | 309 | 195 | 6253 | 750256 |
| js/nbody | ours-wasm | 1725 | 1219 |  |  |  |  |  |  | 1309 |  | 4253 | 459422 |
| js/nbody | ours-pgo-wasm | 1566 | 1351 |  |  |  |  |  |  | 2097 |  | 5014 | 650845 |
| js/arrays | ours | 1601 | 1122 | 124 | 36 | 90 | 77 | 751 | 583 | 204 | 139 | 4758 | 553032 |
| js/arrays | ours-pgo | 1327 | 1072 | 58 | 36 | 90 | 75 | 737 | 503 | 191 | 143 | 4262 | 618416 |
| js/arrays | ours-wasm | 1601 | 1122 |  |  |  |  |  |  | 1133 |  | 3856 | 416267 |
| js/arrays | ours-pgo-wasm | 1321 | 1047 |  |  |  |  |  |  | 1070 |  | 3437 | 421911 |
| js/startup | ours | 1652 | 1084 | 66 | 28 | 89 | 74 | 730 | 562 | 197 | 136 | 4644 | 551864 |
| js/startup | ours-pgo | 1281 | 1124 | 55 | 32 | 84 | 80 | 700 | 512 | 181 | 137 | 4214 | 551864 |
| js/startup | ours-wasm | 1652 | 1084 |  |  |  |  |  |  | 1046 |  | 3781 | 405553 |
| js/startup | ours-pgo-wasm | 1214 | 1058 |  |  |  |  |  |  | 1044 |  | 3316 | 405553 |
