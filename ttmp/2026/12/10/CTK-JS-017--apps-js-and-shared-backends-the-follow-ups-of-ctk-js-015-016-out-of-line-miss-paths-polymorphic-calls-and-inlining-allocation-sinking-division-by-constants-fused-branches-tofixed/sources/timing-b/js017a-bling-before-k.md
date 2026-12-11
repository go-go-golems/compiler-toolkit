# Benchmarks: js017a-bling-before-k

- **Run:** 2026-12-11 01:02 UTC, commit 3b0b671; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.18 5.73 7.86 → 1.25 3.68 6.69.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 310 | 188 | 187 | 237 |
| js/loop | 312 | 102 | 103 | 305 |
| js/gcd | 388 | 317 | 220 | 393 |
| js/collatz | 126 | 310 | 110 | 406 |
| js/primes | 401 | 404 | 393 | 752 |
| js/mandel | 31.1 | 10.1 | 9.29 | 35.6 |
| js/series | 24.0 | 6.19 | 5.75~ | 34.2 |
| js/strbuild | 66.3 | 280 | 242 | 419 |
| js/numstr | 313 | 553 | 456 | 696 |
| js/closures | 42.3 | 133 | 82.4 | 280 |
| js/trycatch | 793 | 21.4 | 19.7 | 59.7 |
| js/strsearch | 342 | 281 | 277 | 233 |
| js/props | 201 | 3253 | 2629 | 5283 |
| js/sched | 165 | 2649 | 1834 | 3574 |
| js/nbody | 155 | 3544 | 1224 | 4801 |
| js/arrays | 216 | 911 | 517 | 1125 |
| js/startup | 16.3~ | 3.33~ | 1.63~ | 20.5 |
| js/richards | 96.0 | 801 | 591 | 1006 |
| js/deltablue | 123 | 1721 | 1251 | 2355 |
| js/navier-stokes | 131 | 648 | 191 | 952 |
| js/splay | 285 | 457 | 425 | 588 |
| js/crypto | 125 | 663 | 314 | 1603 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 292 | 184 | 185 | 215 |
| js/loop | 295 | 99.0 | 101 | 284 |
| js/gcd | 370 | 314 | 218 | 372 |
| js/collatz | 109 | 306 | 109 | 384 |
| js/primes | 382 | 401 | 391 | 731 |
| js/mandel | 12.1 | 6.79 | 7.66 | 15.5 |
| js/series | 7.27 | 2.86 | 4.11 | 14.1 |
| js/strbuild | 48.4 | 276 | 241 | 397 |
| js/numstr | 292 | 549 | 454 | 672 |
| js/closures | 23.8 | 130 | 80.8 | 257 |
| js/trycatch | 774 | 18.1 | 18.1 | 38.4 |
| js/strsearch | 324 | 278 | 276 | 212 |
| js/props | 182 | 3250 | 2628 | 5259 |
| js/sched | 148 | 2645 | 1832 | 3553 |
| js/nbody | 137 | 3541 | 1222 | 4777 |
| js/arrays | 197 | 908 | 516 | 1103 |
| js/richards | 75.8 | 797 | 589 | 984 |
| js/deltablue | 103 | 1717 | 1249 | 2330 |
| js/navier-stokes | 111 | 644 | 189 | 929 |
| js/splay | 237 | 454 | 424 | 526 |
| js/crypto | 105 | 659 | 312 | 1557 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 |
| js/loop | 0.34 | 0.34 | 0.96 |
| js/gcd | 0.85 | 0.59 | 1.01 |
| js/collatz | 2.80 | 0.99 | 3.52 |
| js/primes | 1.05 | 1.03 | 1.92 |
| js/mandel | 0.56 | 0.63 | 1.28 |
| js/series | 0.39 | 0.57 | 1.94 |
| js/strbuild | 5.70 | 4.97 | 8.20 |
| js/numstr | 1.88 | 1.56 | 2.31 |
| js/closures | 5.44 | 3.39 | 10.78 |
| js/trycatch | 0.02 | 0.02 | 0.05 |
| js/strsearch | 0.86 | 0.85 | 0.66 |
| js/props | 17.87 | 14.45 | 28.92 |
| js/sched | 17.88 | 12.38 | 24.01 |
| js/nbody | 25.90 | 8.94 | 34.94 |
| js/arrays | 4.60 | 2.61 | 5.59 |
| **geometric mean (kernels)** | **1.708** | **1.335** | **2.752** |
| js/richards | 10.53 | 7.78 | 12.99 |
| js/deltablue | 16.61 | 12.08 | 22.54 |
| js/navier-stokes | 5.79 | 1.70 | 8.35 |
| js/splay | 1.91 | 1.79 | 2.22 |
| js/crypto | 6.30 | 2.98 | 14.87 |
| **geometric mean (programs)** | **6.566** | **3.855** | **9.579** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1623 | 1414 | 71 | 31 | 89 | 74 | 806 | 651 | 216 | 144 | 5120 | 617800 |
| js/fib | ours-pgo | 1501 | 1385 | 78 | 29 | 79 | 75 | 780 | 595 | 192 | 143 | 4854 | 617104 |
| js/fib | ours-wasm | 1623 | 1414 |  |  |  |  |  |  | 1161 |  | 4198 | 429514 |
| js/loop | ours | 1237 | 1267 | 63 | 29 | 71 | 69 | 708 | 497 | 181 | 144 | 4267 | 617512 |
| js/loop | ours-pgo | 1161 | 1235 | 70 | 27 | 69 | 68 | 912 | 523 | 182 | 145 | 4391 | 551304 |
| js/loop | ours-wasm | 1237 | 1267 |  |  |  |  |  |  | 1080 |  | 3584 | 428673 |
| js/gcd | ours | 1154 | 1211 | 54 | 28 | 69 | 71 | 651 | 471 | 177 | 147 | 4033 | 617840 |
| js/gcd | ours-pgo | 1123 | 1253 | 56 | 30 | 71 | 74 | 695 | 560 | 185 | 151 | 4199 | 617176 |
| js/gcd | ours-wasm | 1154 | 1211 |  |  |  |  |  |  | 1052 |  | 3417 | 430254 |
| js/collatz | ours | 1295 | 1359 | 81 | 35 | 75 | 74 | 767 | 556 | 206 | 152 | 4600 | 617984 |
| js/collatz | ours-pgo | 1162 | 1243 | 63 | 29 | 70 | 70 | 679 | 489 | 163 | 149 | 4118 | 617320 |
| js/collatz | ours-wasm | 1295 | 1359 |  |  |  |  |  |  | 1122 |  | 3776 | 432057 |
| js/primes | ours | 1196 | 1279 | 68 | 29 | 71 | 71 | 995 | 528 | 193 | 148 | 4579 | 617984 |
| js/primes | ours-pgo | 1125 | 1225 | 56 | 30 | 72 | 70 | 666 | 485 | 172 | 147 | 4049 | 617320 |
| js/primes | ours-wasm | 1196 | 1279 |  |  |  |  |  |  | 1106 |  | 3581 | 431760 |
| js/mandel | ours | 1283 | 1335 | 65 | 28 | 69 | 69 | 719 | 503 | 173 | 151 | 4396 | 617840 |
| js/mandel | ours-pgo | 1665 | 1274 | 61 | 27 | 68 | 68 | 702 | 529 | 189 | 148 | 4733 | 617176 |
| js/mandel | ours-wasm | 1283 | 1335 |  |  |  |  |  |  | 1150 |  | 3767 | 430346 |
| js/series | ours | 1170 | 1314 | 60 | 41 | 71 | 71 | 882 | 541 | 175 | 156 | 4479 | 617656 |
| js/series | ours-pgo | 1227 | 1285 | 67 | 29 | 71 | 71 | 733 | 504 | 165 | 150 | 4302 | 617008 |
| js/series | ours-wasm | 1170 | 1314 |  |  |  |  |  |  | 1179 |  | 3662 | 430560 |
| js/strbuild | ours | 2105 | 1279 | 65 | 29 | 72 | 72 | 732 | 531 | 196 | 149 | 5231 | 618416 |
| js/strbuild | ours-pgo | 1503 | 1350 | 61 | 32 | 75 | 73 | 754 | 512 | 179 | 153 | 4690 | 618416 |
| js/strbuild | ours-wasm | 2105 | 1279 |  |  |  |  |  |  | 1216 |  | 4600 | 435841 |
| js/numstr | ours | 1240 | 1535 | 64 | 36 | 74 | 75 | 845 | 607 | 224 | 154 | 4855 | 618480 |
| js/numstr | ours-pgo | 1159 | 1295 | 58 | 31 | 75 | 73 | 712 | 498 | 185 | 154 | 4240 | 618480 |
| js/numstr | ours-wasm | 1240 | 1535 |  |  |  |  |  |  | 1174 |  | 3949 | 437477 |
| js/closures | ours | 1130 | 1364 | 453 | 27 | 78 | 71 | 811 | 546 | 197 | 156 | 4833 | 618616 |
| js/closures | ours-pgo | 1139 | 1252 | 66 | 29 | 71 | 70 | 700 | 499 | 172 | 153 | 4151 | 618024 |
| js/closures | ours-wasm | 1130 | 1364 |  |  |  |  |  |  | 1185 |  | 3679 | 434414 |
| js/trycatch | ours | 1167 | 1251 | 60 | 31 | 73 | 74 | 734 | 507 | 171 | 152 | 4218 | 618168 |
| js/trycatch | ours-pgo | 1159 | 1297 | 59 | 34 | 73 | 73 | 757 | 502 | 196 | 151 | 4301 | 618168 |
| js/trycatch | ours-wasm | 1167 | 1251 |  |  |  |  |  |  | 1523 |  | 3940 | 434690 |
| js/strsearch | ours | 1164 | 1291 | 67 | 31 | 77 | 76 | 747 | 519 | 186 | 156 | 4314 | 619936 |
| js/strsearch | ours-pgo | 1395 | 1399 | 71 | 31 | 77 | 79 | 879 | 549 | 227 | 199 | 4903 | 619784 |
| js/strsearch | ours-wasm | 1164 | 1291 |  |  |  |  |  |  | 1530 |  | 3985 | 448699 |
| js/props | ours | 1447 | 1574 | 70 | 31 | 74 | 76 | 1099 | 569 | 192 | 156 | 5286 | 618632 |
| js/props | ours-pgo | 1336 | 1625 | 101 | 42 | 79 | 77 | 903 | 574 | 209 | 160 | 5107 | 618456 |
| js/props | ours-wasm | 1447 | 1574 |  |  |  |  |  |  | 1622 |  | 4643 | 447817 |
| js/sched | ours | 1671 | 2951 | 125 | 56 | 136 | 137 | 1382 | 1288 | 357 | 267 | 8369 | 972416 |
| js/sched | ours-pgo | 1195 | 2465 | 124 | 58 | 138 | 138 | 1357 | 983 | 357 | 281 | 7095 | 972432 |
| js/sched | ours-wasm | 1671 | 2951 |  |  |  |  |  |  | 2172 |  | 6794 | 710549 |
| js/nbody | ours | 1271 | 1393 | 71 | 224 | 84 | 80 | 855 | 627 | 216 | 168 | 4990 | 684672 |
| js/nbody | ours-pgo | 1341 | 1614 | 89 | 43 | 94 | 94 | 936 | 828 | 253 | 187 | 5479 | 750208 |
| js/nbody | ours-wasm | 1271 | 1393 |  |  |  |  |  |  | 1292 |  | 3956 | 486908 |
| js/arrays | ours | 1176 | 1270 | 60 | 31 | 75 | 73 | 936 | 540 | 192 | 153 | 4506 | 618592 |
| js/arrays | ours-pgo | 1096 | 1260 | 67 | 29 | 72 | 72 | 715 | 504 | 173 | 152 | 4140 | 618416 |
| js/arrays | ours-wasm | 1176 | 1270 |  |  |  |  |  |  | 1140 |  | 3587 | 439399 |
| js/startup | ours | 1153 | 1240 | 57 | 28 | 69 | 70 | 679 | 487 | 160 | 148 | 4090 | 617400 |
| js/startup | ours-pgo | 1140 | 1185 | 55 | 29 | 70 | 70 | 680 | 496 | 180 | 146 | 4052 | 617400 |
| js/startup | ours-wasm | 1153 | 1240 |  |  |  |  |  |  | 1298 |  | 3690 | 428270 |
| js/richards | ours | 1341 | 2530 | 145 | 66 | 158 | 152 | 1928 | 1089 | 404 | 310 | 8123 | 1106848 |
| js/richards | ours-pgo | 1391 | 2677 | 154 | 69 | 161 | 164 | 1630 | 1139 | 407 | 327 | 8119 | 1172624 |
| js/richards | ours-wasm | 1341 | 2530 |  |  |  |  |  |  | 2447 |  | 6318 | 814477 |
| js/deltablue | ours | 2036 | 2827 | 186 | 73 | 173 | 170 | 1826 | 1306 | 445 | 351 | 9393 | 1242232 |
| js/deltablue | ours-pgo | 1931 | 3497 | 213 | 84 | 201 | 205 | 2039 | 1506 | 521 | 399 | 10596 | 1373424 |
| js/deltablue | ours-wasm | 2036 | 2827 |  |  |  |  |  |  | 2748 |  | 7612 | 944917 |
| js/navier-stokes | ours | 1565 | 2842 | 156 | 69 | 158 | 162 | 1537 | 1207 | 408 | 308 | 8413 | 1106048 |
| js/navier-stokes | ours-pgo | 1805 | 3002 | 593 | 80 | 180 | 183 | 1844 | 1624 | 471 | 353 | 10135 | 1171800 |
| js/navier-stokes | ours-wasm | 1565 | 2842 |  |  |  |  |  |  | 2414 |  | 6821 | 797255 |
| js/splay | ours | 1514 | 1708 | 93 | 39 | 93 | 93 | 997 | 720 | 228 | 195 | 5681 | 753696 |
| js/splay | ours-pgo | 2452 | 2241 | 128 | 55 | 123 | 127 | 1391 | 1356 | 346 | 249 | 8468 | 884960 |
| js/splay | ours-wasm | 1514 | 1708 |  |  |  |  |  |  | 1539 |  | 4761 | 552638 |
| js/crypto | ours | 4881 | 5395 | 1033 | 103 | 248 | 252 | 4670 | 13189 | 3881 | 731 | 34384 | 2224680 |
| js/crypto | ours-pgo | 5719 | 7373 | 1174 | 122 | 322 | 316 | 7400 | 7449 | 3795 | 764 | 34435 | 2421504 |
| js/crypto | ours-wasm | 4881 | 5395 |  |  |  |  |  |  | 10141 |  | 20417 | 1891820 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 984 |
| js/deltablue | ours-wasm | 72 | 2330 |
| js/navier-stokes | ours-wasm | 1142 | 929 |
| js/splay | ours-wasm | 12 | 526 |
| js/crypto | ours-wasm | 0 | 1557 |
