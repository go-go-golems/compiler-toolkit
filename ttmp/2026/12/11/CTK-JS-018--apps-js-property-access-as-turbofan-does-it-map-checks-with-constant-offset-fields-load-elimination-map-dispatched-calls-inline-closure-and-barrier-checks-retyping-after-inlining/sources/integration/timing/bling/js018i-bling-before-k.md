# Benchmarks: js018i-bling-before-k

- **Run:** 2026-12-12 00:40 UTC, commit c028429; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.32 1.16 2.22 → 2.01 1.34 2.11.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 311 | 187 | 186 | 236 | 236 |
| js/loop | 312 | 103 | 101 | 305 | 306 |
| js/gcd | 387 | 315 | 221 | 396 | 290 |
| js/collatz | 127 | 312 | 111 | 406 | 130 |
| js/primes | 399 | 398 | 387 | 758 | 420 |
| js/mandel | 29.1 | 10.0~ | 9.47 | 35.7 | 36.3 |
| js/series | 25.2~ | 6.34~ | 5.55 | 33.8 | 35.4 |
| js/strbuild | 66.4 | 277 | 247 | 425 | 372 |
| js/numstr | 313 | 471 | 371 | 712 | 574 |
| js/closures | 41.8 | 134 | 68.9 | 265 | 159 |
| js/trycatch | 809 | 21.4 | 19.8 | 57.3 | 59.0 |
| js/strsearch | 341 | 295 | 282 | 264 | 263 |
| js/props | 201 | 3119 | 2343 | 4465 | 3505 |
| js/sched | 168 | 2493 | 1577 | 3590 | 1842 |
| js/nbody | 156 | 3350 | 1287 | 4685 | 1187 |
| js/arrays | 218 | 867 | 509 | 1122 | 552 |
| js/startup | 17.0~ | 2.18 | 1.42~ | 19.8 | 22.0 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 292 | 185 | 185 | 215 | 215 |
| js/loop | 295 | 101 | 99.8 | 284 | 285 |
| js/gcd | 370 | 313 | 219 | 373 | 269 |
| js/collatz | 109 | 310 | 109 | 386 | 109 |
| js/primes | 382 | 396 | 386 | 738 | 399 |
| js/mandel | 12.2 | 7.86 | 8.05 | 15.5 | 15.8 |
| js/series | 7.42 | 4.15 | 4.12 | 14.2 | 14.9 |
| js/strbuild | 48.3 | 275 | 245 | 400 | 350 |
| js/numstr | 292 | 469 | 369 | 690 | 552 |
| js/closures | 23.5 | 131 | 67.5 | 243 | 137 |
| js/trycatch | 789 | 19.2 | 18.4 | 35.5 | 36.1 |
| js/strsearch | 323 | 293 | 281 | 242 | 241 |
| js/props | 182 | 3117 | 2341 | 4443 | 3482 |
| js/sched | 150 | 2491 | 1576 | 3568 | 1818 |
| js/nbody | 137 | 3348 | 1286 | 4661 | 1161 |
| js/arrays | 200 | 865 | 507 | 1100 | 530 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 0.34 | 0.34 | 0.96 | 0.97 |
| js/gcd | 0.85 | 0.59 | 1.01 | 0.73 |
| js/collatz | 2.83 | 1.00 | 3.52 | 0.99 |
| js/primes | 1.04 | 1.01 | 1.93 | 1.04 |
| js/mandel | 0.64 | 0.66 | 1.27 | 1.29 |
| js/series | 0.56 | 0.56 | 1.92 | 2.01 |
| js/strbuild | 5.70 | 5.09 | 8.30 | 7.24 |
| js/numstr | 1.61 | 1.27 | 2.37 | 1.89 |
| js/closures | 5.60 | 2.87 | 10.36 | 5.84 |
| js/trycatch | 0.02 | 0.02 | 0.05 | 0.05 |
| js/strsearch | 0.91 | 0.87 | 0.75 | 0.74 |
| js/props | 17.13 | 12.87 | 24.42 | 19.13 |
| js/sched | 16.64 | 10.53 | 23.85 | 12.15 |
| js/nbody | 24.44 | 9.39 | 34.03 | 8.48 |
| js/arrays | 4.33 | 2.54 | 5.51 | 2.65 |
| **geometric mean (kernels)** | **1.733** | **1.287** | **2.719** | **1.856** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1583 | 1085 | 67 | 29 | 90 | 76 | 720 | 565 | 195 | 136 | 4573 | 552264 |
| js/fib | ours-pgo | 1358 | 987 | 56 | 33 | 82 | 78 | 672 | 507 | 181 | 135 | 4115 | 551568 |
| js/fib | ours-wasm | 1583 | 1085 |  |  |  |  |  |  | 1054 |  | 3722 | 406765 |
| js/fib | ours-pgo-wasm | 1241 | 1043 |  |  |  |  |  |  | 1149 |  | 3434 | 402767 |
| js/loop | ours | 1606 | 1093 | 62 | 30 | 91 | 75 | 725 | 568 | 196 | 135 | 4610 | 551976 |
| js/loop | ours-pgo | 1279 | 958 | 61 | 30 | 84 | 80 | 722 | 519 | 189 | 135 | 4085 | 551304 |
| js/loop | ours-wasm | 1606 | 1093 |  |  |  |  |  |  | 1047 |  | 3747 | 405938 |
| js/loop | ours-pgo-wasm | 1285 | 1069 |  |  |  |  |  |  | 1023 |  | 3376 | 401925 |
| js/gcd | ours | 1595 | 1091 | 63 | 31 | 91 | 75 | 719 | 567 | 197 | 136 | 4593 | 552304 |
| js/gcd | ours-pgo | 1286 | 1093 | 62 | 31 | 86 | 82 | 691 | 512 | 183 | 136 | 4190 | 551640 |
| js/gcd | ours-wasm | 1595 | 1091 |  |  |  |  |  |  | 1036 |  | 3722 | 407543 |
| js/gcd | ours-pgo-wasm | 1254 | 1056 |  |  |  |  |  |  | 1039 |  | 3349 | 404865 |
| js/collatz | ours | 1599 | 1100 | 63 | 31 | 93 | 75 | 726 | 574 | 200 | 138 | 4628 | 552448 |
| js/collatz | ours-pgo | 1303 | 1082 | 59 | 35 | 88 | 83 | 708 | 516 | 185 | 138 | 4229 | 551784 |
| js/collatz | ours-wasm | 1599 | 1100 |  |  |  |  |  |  | 1070 |  | 3768 | 409230 |
| js/collatz | ours-pgo-wasm | 1228 | 1073 |  |  |  |  |  |  | 1061 |  | 3362 | 407888 |
| js/primes | ours | 1596 | 1100 | 66 | 28 | 90 | 77 | 722 | 574 | 198 | 137 | 4618 | 552448 |
| js/primes | ours-pgo | 1297 | 1101 | 57 | 32 | 88 | 82 | 705 | 509 | 187 | 138 | 4223 | 551784 |
| js/primes | ours-wasm | 1596 | 1100 |  |  |  |  |  |  | 1055 |  | 3751 | 408969 |
| js/primes | ours-pgo-wasm | 1279 | 1066 |  |  |  |  |  |  | 1051 |  | 3396 | 406637 |
| js/mandel | ours | 1540 | 1086 | 117 | 65 | 92 | 75 | 723 | 571 | 203 | 136 | 4634 | 552304 |
| js/mandel | ours-pgo | 1260 | 954 | 63 | 31 | 80 | 76 | 677 | 499 | 182 | 137 | 3984 | 551640 |
| js/mandel | ours-wasm | 1540 | 1086 |  |  |  |  |  |  | 1047 |  | 3673 | 407597 |
| js/mandel | ours-pgo-wasm | 1256 | 1053 |  |  |  |  |  |  | 979 |  | 3287 | 403910 |
| js/series | ours | 1559 | 1089 | 151 | 29 | 91 | 75 | 737 | 573 | 195 | 137 | 4666 | 552120 |
| js/series | ours-pgo | 1300 | 990 | 65 | 31 | 80 | 81 | 694 | 492 | 182 | 136 | 4080 | 551448 |
| js/series | ours-wasm | 1559 | 1089 |  |  |  |  |  |  | 1066 |  | 3713 | 407732 |
| js/series | ours-pgo-wasm | 1270 | 1061 |  |  |  |  |  |  | 984 |  | 3315 | 404726 |
| js/strbuild | ours | 1640 | 1117 | 63 | 30 | 93 | 76 | 729 | 574 | 201 | 139 | 4691 | 552904 |
| js/strbuild | ours-pgo | 1390 | 995 | 59 | 36 | 89 | 85 | 727 | 536 | 195 | 143 | 4285 | 618440 |
| js/strbuild | ours-wasm | 1640 | 1117 |  |  |  |  |  |  | 1073 |  | 3831 | 412877 |
| js/strbuild | ours-pgo-wasm | 1239 | 1081 |  |  |  |  |  |  | 1069 |  | 3388 | 415550 |
| js/numstr | ours | 1592 | 1112 | 106 | 39 | 92 | 78 | 742 | 582 | 203 | 140 | 4716 | 552920 |
| js/numstr | ours-pgo | 1326 | 1054 | 61 | 35 | 88 | 85 | 736 | 536 | 193 | 146 | 4291 | 618456 |
| js/numstr | ours-wasm | 1592 | 1112 |  |  |  |  |  |  | 1113 |  | 3817 | 414241 |
| js/numstr | ours-pgo-wasm | 1301 | 1102 |  |  |  |  |  |  | 1073 |  | 3476 | 420823 |
| js/closures | ours | 1547 | 1227 | 67 | 29 | 90 | 76 | 742 | 580 | 194 | 138 | 4719 | 553080 |
| js/closures | ours-pgo | 1301 | 1019 | 57 | 32 | 84 | 80 | 899 | 533 | 193 | 140 | 4364 | 552488 |
| js/closures | ours-wasm | 1547 | 1227 |  |  |  |  |  |  | 1078 |  | 3851 | 411283 |
| js/closures | ours-pgo-wasm | 1298 | 1136 |  |  |  |  |  |  | 1065 |  | 3498 | 410001 |
| js/trycatch | ours | 1586 | 1111 | 132 | 31 | 93 | 75 | 750 | 579 | 199 | 138 | 4723 | 552632 |
| js/trycatch | ours-pgo | 1317 | 1045 | 56 | 34 | 91 | 75 | 710 | 506 | 184 | 140 | 4187 | 552632 |
| js/trycatch | ours-wasm | 1586 | 1111 |  |  |  |  |  |  | 1107 |  | 3804 | 411668 |
| js/trycatch | ours-pgo-wasm | 1294 | 1033 |  |  |  |  |  |  | 1004 |  | 3330 | 411562 |
| js/strsearch | ours | 1559 | 1158 | 117 | 32 | 98 | 79 | 773 | 605 | 217 | 143 | 4812 | 619960 |
| js/strsearch | ours-pgo | 1325 | 1083 | 64 | 40 | 90 | 88 | 774 | 531 | 201 | 149 | 4373 | 619784 |
| js/strsearch | ours-wasm | 1559 | 1158 |  |  |  |  |  |  | 1148 |  | 3865 | 424536 |
| js/strsearch | ours-pgo-wasm | 1324 | 1156 |  |  |  |  |  |  | 1125 |  | 3604 | 432654 |
| js/props | ours | 1554 | 1270 | 64 | 30 | 94 | 77 | 761 | 599 | 205 | 142 | 4826 | 618608 |
| js/props | ours-pgo | 1421 | 1213 | 65 | 32 | 90 | 81 | 824 | 665 | 211 | 155 | 4787 | 618672 |
| js/props | ours-wasm | 1554 | 1270 |  |  |  |  |  |  | 1151 |  | 3976 | 423843 |
| js/props | ours-pgo-wasm | 1419 | 1075 |  |  |  |  |  |  | 1094 |  | 3588 | 430088 |
| js/sched | ours | 1674 | 2023 | 115 | 58 | 154 | 133 | 1384 | 998 | 371 | 245 | 7205 | 906880 |
| js/sched | ours-pgo | 1706 | 2237 | 134 | 66 | 170 | 161 | 1537 | 1332 | 438 | 299 | 8141 | 1037968 |
| js/sched | ours-wasm | 1674 | 2023 |  |  |  |  |  |  | 2045 |  | 5742 | 657193 |
| js/sched | ours-pgo-wasm | 1409 | 1934 |  |  |  |  |  |  | 2169 |  | 5512 | 697555 |
| js/nbody | ours | 1723 | 1215 | 79 | 34 | 104 | 83 | 834 | 671 | 226 | 168 | 5165 | 619112 |
| js/nbody | ours-pgo | 2069 | 1612 | 110 | 46 | 113 | 105 | 1111 | 1104 | 321 | 196 | 6826 | 750256 |
| js/nbody | ours-wasm | 1723 | 1215 |  |  |  |  |  |  | 1290 |  | 4228 | 459422 |
| js/nbody | ours-pgo-wasm | 1524 | 1292 |  |  |  |  |  |  | 2090 |  | 4905 | 650845 |
| js/arrays | ours | 1586 | 1118 | 121 | 36 | 91 | 78 | 755 | 589 | 202 | 141 | 4747 | 553032 |
| js/arrays | ours-pgo | 1343 | 1075 | 65 | 33 | 92 | 77 | 735 | 500 | 194 | 154 | 4295 | 618416 |
| js/arrays | ours-wasm | 1586 | 1118 |  |  |  |  |  |  | 1125 |  | 3829 | 416267 |
| js/arrays | ours-pgo-wasm | 1323 | 1051 |  |  |  |  |  |  | 1060 |  | 3434 | 421911 |
| js/startup | ours | 1574 | 1081 | 74 | 32 | 93 | 78 | 725 | 558 | 200 | 136 | 4582 | 551864 |
| js/startup | ours-pgo | 1288 | 1021 | 61 | 27 | 68 | 69 | 682 | 482 | 177 | 136 | 4036 | 551864 |
| js/startup | ours-wasm | 1574 | 1081 |  |  |  |  |  |  | 1034 |  | 3688 | 405553 |
| js/startup | ours-pgo-wasm | 1230 | 977 |  |  |  |  |  |  | 996 |  | 3203 | 405553 |
