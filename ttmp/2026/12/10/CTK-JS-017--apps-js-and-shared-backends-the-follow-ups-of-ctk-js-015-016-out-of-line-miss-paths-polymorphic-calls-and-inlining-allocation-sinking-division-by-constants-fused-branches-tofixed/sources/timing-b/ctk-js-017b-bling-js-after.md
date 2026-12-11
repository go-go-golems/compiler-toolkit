# Benchmarks: ctk-js-017b-bling-js-after

- **Run:** 2026-12-11 01:05 UTC, commit 8bfb12c; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.25 3.68 6.69 → 1.1 2.96 6.14.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 309 | 187 | 186 |
| js/loop | 313 | 104 | 105~ |
| js/gcd | 387 | 315 | 225 |
| js/collatz | 126 | 312 | 108~ |
| js/primes | 399 | 402 | 393 |
| js/mandel | 28.9 | 10.3 | 9.41 |
| js/series | 23.3 | 6.50~ | 5.70 |
| js/strbuild | 66.8 | 278 | 238 |
| js/numstr | 312 | 535 | 433 |
| js/closures | 43.7 | 134 | 83.4 |
| js/trycatch | 799 | 20.8 | 19.9 |
| js/strsearch | 341 | 286 | 277 |
| js/props | 199 | 3145 | 2533 |
| js/sched | 169 | 2519 | 1692 |
| js/nbody | 154 | 3373 | 1215 |
| js/arrays | 220 | 866 | 508 |
| js/startup | 15.7 | 2.23 | 1.50~ |
| js/richards | 97.9 | 748 | 539 |
| js/deltablue | 123 | 1646 | 1168 |
| js/navier-stokes | 132 | 639 | 191 |
| js/splay | 276 | 450 | 419 |
| js/crypto | 124 | 595 | 290 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 292 | 185 | 185 |
| js/loop | 295 | 101 | 103 |
| js/gcd | 370 | 312 | 224 |
| js/collatz | 109 | 310 | 106 |
| js/primes | 381 | 400 | 391 |
| js/mandel | 11.9 | 8.03 | 7.91 |
| js/series | 7.43 | 4.27 | 4.19 |
| js/strbuild | 48.3 | 276 | 237 |
| js/numstr | 289 | 533 | 432 |
| js/closures | 25.9 | 131 | 81.9 |
| js/trycatch | 781 | 18.6 | 18.4 |
| js/strsearch | 324 | 284 | 276 |
| js/props | 182 | 3142 | 2531 |
| js/sched | 150 | 2517 | 1690 |
| js/nbody | 136 | 3371 | 1214 |
| js/arrays | 199 | 863 | 506 |
| js/richards | 78.2 | 746 | 538 |
| js/deltablue | 105 | 1644 | 1166 |
| js/navier-stokes | 111 | 637 | 189 |
| js/splay | 234 | 448 | 417 |
| js/crypto | 105 | 593 | 289 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo |
|---|---:|---:|
| js/fib | 0.63 | 0.63 |
| js/loop | 0.34 | 0.35 |
| js/gcd | 0.85 | 0.61 |
| js/collatz | 2.84 | 0.97 |
| js/primes | 1.05 | 1.03 |
| js/mandel | 0.67 | 0.66 |
| js/series | 0.57 | 0.56 |
| js/strbuild | 5.71 | 4.90 |
| js/numstr | 1.84 | 1.49 |
| js/closures | 5.06 | 3.16 |
| js/trycatch | 0.02 | 0.02 |
| js/strsearch | 0.88 | 0.85 |
| js/props | 17.28 | 13.92 |
| js/sched | 16.83 | 11.30 |
| js/nbody | 24.72 | 8.90 |
| js/arrays | 4.33 | 2.54 |
| **geometric mean (kernels)** | **1.744** | **1.317** |
| js/richards | 9.54 | 6.88 |
| js/deltablue | 15.67 | 11.12 |
| js/navier-stokes | 5.73 | 1.70 |
| js/splay | 1.92 | 1.78 |
| js/crypto | 5.65 | 2.75 |
| **geometric mean (programs)** | **6.216** | **3.641** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1551 | 1491 | 72 | 32 | 90 | 74 | 783 | 596 | 205 | 141 | 5063 | 617776 |
| js/fib | ours-pgo | 1239 | 1338 | 90 | 28 | 77 | 70 | 728 | 527 | 189 | 144 | 4456 | 551568 |
| js/loop | ours | 1243 | 1486 | 65 | 29 | 72 | 71 | 724 | 519 | 193 | 144 | 4571 | 551976 |
| js/loop | ours-pgo | 1086 | 1191 | 67 | 27 | 68 | 68 | 679 | 463 | 175 | 143 | 3989 | 551304 |
| js/gcd | ours | 1175 | 1306 | 65 | 28 | 70 | 72 | 995 | 526 | 199 | 146 | 4606 | 617840 |
| js/gcd | ours-pgo | 1160 | 1238 | 56 | 30 | 69 | 71 | 706 | 500 | 186 | 162 | 4201 | 551640 |
| js/collatz | ours | 1205 | 1407 | 76 | 41 | 87 | 72 | 790 | 510 | 186 | 148 | 4549 | 617984 |
| js/collatz | ours-pgo | 1314 | 1588 | 74 | 30 | 71 | 76 | 838 | 559 | 216 | 151 | 4942 | 617320 |
| js/primes | ours | 1230 | 1328 | 64 | 37 | 76 | 72 | 822 | 504 | 574 | 200 | 4932 | 617984 |
| js/primes | ours-pgo | 1331 | 1303 | 58 | 30 | 73 | 70 | 780 | 542 | 189 | 150 | 4547 | 617320 |
| js/mandel | ours | 1287 | 1338 | 63 | 32 | 75 | 72 | 767 | 479 | 179 | 147 | 4464 | 617840 |
| js/mandel | ours-pgo | 1279 | 1389 | 71 | 34 | 75 | 72 | 784 | 508 | 171 | 146 | 4548 | 551640 |
| js/series | ours | 1736 | 1375 | 63 | 32 | 74 | 72 | 789 | 542 | 191 | 150 | 5046 | 617680 |
| js/series | ours-pgo | 1225 | 1268 | 66 | 29 | 69 | 69 | 718 | 471 | 164 | 145 | 4248 | 551448 |
| js/strbuild | ours | 1178 | 1279 | 59 | 32 | 74 | 71 | 731 | 484 | 167 | 148 | 4245 | 618416 |
| js/strbuild | ours-pgo | 1419 | 1245 | 61 | 28 | 70 | 70 | 787 | 523 | 190 | 151 | 4565 | 618416 |
| js/numstr | ours | 1163 | 1273 | 60 | 31 | 73 | 71 | 743 | 476 | 182 | 150 | 4244 | 618480 |
| js/numstr | ours-pgo | 1518 | 1293 | 57 | 35 | 71 | 71 | 740 | 524 | 195 | 151 | 4678 | 618480 |
| js/closures | ours | 1117 | 1265 | 60 | 30 | 72 | 72 | 739 | 473 | 184 | 149 | 4182 | 618640 |
| js/closures | ours-pgo | 1227 | 1282 | 67 | 29 | 70 | 71 | 752 | 493 | 171 | 150 | 4334 | 618024 |
| js/trycatch | ours | 1243 | 1608 | 57 | 34 | 73 | 71 | 756 | 548 | 208 | 151 | 4772 | 618168 |
| js/trycatch | ours-pgo | 1115 | 1248 | 66 | 32 | 72 | 75 | 972 | 554 | 215 | 164 | 4538 | 618168 |
| js/strsearch | ours | 2269 | 1901 | 73 | 41 | 84 | 77 | 1049 | 655 | 261 | 160 | 6597 | 619960 |
| js/strsearch | ours-pgo | 1595 | 2075 | 93 | 38 | 84 | 80 | 1004 | 572 | 240 | 173 | 5983 | 619784 |
| js/props | ours | 1766 | 2335 | 70 | 47 | 79 | 79 | 982 | 618 | 266 | 952 | 7219 | 618608 |
| js/props | ours-pgo | 1490 | 1964 | 92 | 38 | 85 | 80 | 1021 | 610 | 208 | 159 | 5771 | 618456 |
| js/sched | ours | 2187 | 2878 | 121 | 67 | 161 | 143 | 1734 | 1041 | 462 | 363 | 9200 | 972416 |
| js/sched | ours-pgo | 1679 | 3401 | 1064 | 66 | 145 | 154 | 1875 | 1167 | 457 | 289 | 10355 | 972408 |
| js/nbody | ours | 1626 | 2044 | 101 | 42 | 88 | 87 | 1048 | 621 | 235 | 169 | 6088 | 684648 |
| js/nbody | ours-pgo | 1855 | 2058 | 114 | 43 | 97 | 98 | 1088 | 990 | 355 | 198 | 6932 | 684648 |
| js/arrays | ours | 2500 | 1612 | 72 | 34 | 77 | 77 | 854 | 581 | 240 | 167 | 6238 | 618568 |
| js/arrays | ours-pgo | 1341 | 1738 | 89 | 35 | 78 | 77 | 983 | 572 | 264 | 159 | 5362 | 618416 |
| js/startup | ours | 1491 | 1768 | 62 | 35 | 77 | 73 | 848 | 551 | 195 | 167 | 5290 | 551864 |
| js/startup | ours-pgo | 1358 | 1947 | 63 | 35 | 78 | 75 | 859 | 593 | 237 | 168 | 5435 | 551864 |
| js/richards | ours | 1781 | 3521 | 166 | 77 | 187 | 156 | 3264 | 1216 | 522 | 305 | 11253 | 1106872 |
| js/richards | ours-pgo | 1991 | 3876 | 186 | 83 | 168 | 172 | 1989 | 1265 | 483 | 338 | 10610 | 1107088 |
| js/deltablue | ours | 2132 | 4861 | 243 | 84 | 213 | 180 | 2195 | 1496 | 495 | 387 | 12351 | 1242136 |
| js/deltablue | ours-pgo | 2584 | 4417 | 254 | 93 | 210 | 219 | 3440 | 1750 | 656 | 406 | 14113 | 1373424 |
| js/navier-stokes | ours | 2097 | 3851 | 195 | 84 | 167 | 175 | 1868 | 1264 | 443 | 312 | 10507 | 1040512 |
| js/navier-stokes | ours-pgo | 3476 | 4060 | 195 | 78 | 189 | 193 | 2055 | 1914 | 982 | 361 | 13566 | 1171800 |
| js/splay | ours | 1792 | 2247 | 112 | 50 | 104 | 103 | 1216 | 917 | 343 | 202 | 7124 | 753672 |
| js/splay | ours-pgo | 1883 | 2446 | 153 | 53 | 123 | 128 | 1638 | 1416 | 362 | 245 | 8498 | 884960 |
| js/crypto | ours | 7541 | 5808 | 1164 | 105 | 255 | 259 | 6803 | 12812 | 1204 | 746 | 36781 | 2290296 |
| js/crypto | ours-pgo | 6086 | 7125 | 1214 | 121 | 307 | 311 | 6722 | 9093 | 1365 | 778 | 33240 | 2355968 |
