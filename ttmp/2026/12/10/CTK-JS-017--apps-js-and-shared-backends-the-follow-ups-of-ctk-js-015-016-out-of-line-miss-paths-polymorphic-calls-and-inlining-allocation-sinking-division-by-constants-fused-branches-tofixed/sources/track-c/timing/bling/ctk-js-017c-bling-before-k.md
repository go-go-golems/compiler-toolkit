# Benchmarks: ctk-js-017c-bling-before-k

- **Run:** 2026-12-11 01:08 UTC, commit 3b0b671; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.39 2.57 5.69 → 1 1.46 4.13.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 312 | 705 | 188~ | 187 | 235 | 237 |
| js/loop | 312 | 1256 | 103 | 103 | 305 | 309 |
| js/gcd | 388 | 526 | 319 | 219 | 394 | 251 |
| js/collatz | 128 | 722 | 313 | 110~ | 405 | 302 |
| js/primes | 400 | 1003 | 404 | 394 | 753 | 437 |
| js/mandel | 30.1~ | 113 | 10.4 | 9.40 | 36.0 | 37.7 |
| js/series | 25.1~ | 118 | 6.48 | 5.66~ | 34.9 | 35.8 |
| js/strbuild | 66.2 | 235 | 281 | 242 | 421 | 373 |
| js/numstr | 314 | 898 | 553 | 457 | 695 | 559 |
| js/closures | 41.8 | 182 | 133 | 83.9 | 279 | 174 |
| js/trycatch | 794 | 472 | 21.5 | 19.9 | 60.8 | 60.8 |
| js/strsearch | 342 | 348 | 278 | 288 | 234 | 235 |
| js/props | 201 | 4037 | 3254 | 2629 | 5259 | 4010 |
| js/sched | 168 | 2894 | 2648 | 1833 | 3580 | 2047 |
| js/nbody | 155 | 4038 | 3544 | 1225 | 4799 | 1191 |
| js/arrays | 215 | 2156 | 902 | 511 | 1127 | 556 |
| js/startup | 17.2 | 19.5~ | 3.34~ | 1.56~ | 20.0 | 20.8~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 684 | 184 | 185 | 215 | 215 |
| js/loop | 295 | 1234 | 99.3 | 101 | 284 | 287 |
| js/gcd | 370 | 505 | 316 | 218 | 372 | 229 |
| js/collatz | 110 | 701 | 310 | 109 | 384 | 281 |
| js/primes | 381 | 983 | 401 | 392 | 731 | 415 |
| js/mandel | 12.2 | 91.8 | 7.06 | 7.83 | 15.5 | 15.8 |
| js/series | 7.41 | 95.8 | 3.14 | 4.09 | 14.3 | 14.7 |
| js/strbuild | 48.3 | 215 | 278 | 240 | 398 | 349 |
| js/numstr | 292 | 873 | 549 | 456 | 672 | 537 |
| js/closures | 23.7 | 160 | 130 | 82.4 | 256 | 151 |
| js/trycatch | 776 | 452 | 18.2 | 18.3 | 38.5 | 38.1 |
| js/strsearch | 324 | 327 | 275 | 286 | 212 | 212 |
| js/props | 183 | 4015 | 3251 | 2627 | 5234 | 3987 |
| js/sched | 149 | 2873 | 2645 | 1831 | 3558 | 2024 |
| js/nbody | 136 | 4012 | 3541 | 1224 | 4777 | 1163 |
| js/arrays | 197 | 2133 | 899 | 510 | 1104 | 534 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.27 | 0.27 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.08 | 0.08 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.63 | 0.43 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.44 | 0.15 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.41 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.13 | 0.08 | 0.09 | 0.17 | 0.17 |
| js/series | 0.08 | 0.03 | 0.04 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.29 | 1.12 | 1.85 | 1.63 |
| js/numstr | 0.33 | 0.63 | 0.52 | 0.77 | 0.61 |
| js/closures | 0.15 | 0.81 | 0.51 | 1.60 | 0.94 |
| js/trycatch | 1.72 | 0.04 | 0.04 | 0.09 | 0.08 |
| js/strsearch | 0.99 | 0.84 | 0.87 | 0.65 | 0.65 |
| js/props | 0.05 | 0.81 | 0.65 | 1.30 | 0.99 |
| js/sched | 0.05 | 0.92 | 0.64 | 1.24 | 0.70 |
| js/nbody | 0.03 | 0.88 | 0.31 | 1.19 | 0.29 |
| js/arrays | 0.09 | 0.42 | 0.24 | 0.52 | 0.25 |
| **geometric mean (kernels)** | **0.200** | **0.344** | **0.268** | **0.549** | **0.397** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 4.19 | 0.34 | 0.34 | 0.96 | 0.97 |
| js/gcd | 1.37 | 0.85 | 0.59 | 1.01 | 0.62 |
| js/collatz | 6.37 | 2.81 | 0.99 | 3.49 | 2.55 |
| js/primes | 2.58 | 1.05 | 1.03 | 1.92 | 1.09 |
| js/mandel | 7.55 | 0.58 | 0.64 | 1.28 | 1.30 |
| js/series | 12.92 | 0.42 | 0.55 | 1.92 | 1.99 |
| js/strbuild | 4.44 | 5.75 | 4.97 | 8.23 | 7.23 |
| js/numstr | 2.99 | 1.88 | 1.56 | 2.30 | 1.84 |
| js/closures | 6.76 | 5.46 | 3.47 | 10.80 | 6.35 |
| js/trycatch | 0.58 | 0.02 | 0.02 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 0.85 | 0.88 | 0.66 | 0.65 |
| js/props | 21.98 | 17.79 | 14.38 | 28.65 | 21.82 |
| js/sched | 19.24 | 17.71 | 12.26 | 23.83 | 13.56 |
| js/nbody | 29.42 | 25.97 | 8.98 | 35.03 | 8.53 |
| js/arrays | 10.81 | 4.56 | 2.58 | 5.60 | 2.71 |
| **geometric mean (kernels)** | **5.000** | **1.719** | **1.339** | **2.746** | **1.986** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 3541 | 3423 | 146 | 81 | 243 | 176 | 1787 | 1487 | 597 | 157 | 11640 | 617800 |
| js/fib | ours-pgo | 2718 | 2791 | 179 | 57 | 110 | 174 | 1314 | 846 | 378 | 208 | 8773 | 617104 |
| js/fib | ours-wasm | 3541 | 3423 |  |  |  |  |  |  | 4605 |  | 11569 | 429514 |
| js/fib | ours-pgo-wasm | 2718 | 2791 |  |  |  |  |  |  | 3118 |  | 8626 | 425513 |
| js/loop | ours | 2108 | 2024 | 172 | 44 | 96 | 86 | 1157 | 795 | 300 | 192 | 6973 | 617512 |
| js/loop | ours-pgo | 1905 | 2856 | 85 | 44 | 93 | 92 | 1905 | 867 | 326 | 174 | 8346 | 551304 |
| js/loop | ours-wasm | 2108 | 2024 |  |  |  |  |  |  | 2469 |  | 6601 | 428673 |
| js/loop | ours-pgo-wasm | 1905 | 2856 |  |  |  |  |  |  | 1854 |  | 6614 | 424672 |
| js/gcd | ours | 2109 | 2187 | 117 | 41 | 111 | 108 | 1400 | 838 | 306 | 184 | 7401 | 617840 |
| js/gcd | ours-pgo | 2115 | 2887 | 125 | 65 | 163 | 131 | 3252 | 1096 | 494 | 275 | 10603 | 617176 |
| js/gcd | ours-wasm | 2109 | 2187 |  |  |  |  |  |  | 1608 |  | 5904 | 430254 |
| js/gcd | ours-pgo-wasm | 2115 | 2887 |  |  |  |  |  |  | 3049 |  | 8051 | 427080 |
| js/collatz | ours | 1873 | 2095 | 102 | 41 | 88 | 89 | 1216 | 646 | 250 | 163 | 6564 | 617984 |
| js/collatz | ours-pgo | 2336 | 2060 | 86 | 69 | 104 | 111 | 1248 | 1415 | 349 | 378 | 8154 | 617320 |
| js/collatz | ours-wasm | 1873 | 2095 |  |  |  |  |  |  | 1730 |  | 5698 | 432057 |
| js/collatz | ours-pgo-wasm | 2336 | 2060 |  |  |  |  |  |  | 2307 |  | 6703 | 431428 |
| js/primes | ours | 3409 | 4749 | 180 | 73 | 171 | 172 | 2114 | 1795 | 749 | 499 | 13910 | 617984 |
| js/primes | ours-pgo | 3503 | 3566 | 182 | 74 | 157 | 157 | 2065 | 1339 | 517 | 445 | 12005 | 617320 |
| js/primes | ours-wasm | 3409 | 4749 |  |  |  |  |  |  | 3255 |  | 11413 | 431760 |
| js/primes | ours-pgo-wasm | 3503 | 3566 |  |  |  |  |  |  | 3158 |  | 10227 | 429954 |
| js/mandel | ours | 3414 | 3165 | 76 | 51 | 91 | 97 | 1376 | 694 | 262 | 165 | 9390 | 617864 |
| js/mandel | ours-pgo | 2465 | 1509 | 67 | 35 | 75 | 75 | 987 | 656 | 253 | 146 | 6266 | 617176 |
| js/mandel | ours-wasm | 3414 | 3165 |  |  |  |  |  |  | 1590 |  | 8169 | 430346 |
| js/mandel | ours-pgo-wasm | 2465 | 1509 |  |  |  |  |  |  | 1574 |  | 5548 | 426678 |
| js/series | ours | 3457 | 3139 | 186 | 67 | 152 | 151 | 1849 | 1267 | 456 | 508 | 11231 | 617680 |
| js/series | ours-pgo | 3239 | 3168 | 214 | 86 | 178 | 160 | 2023 | 1320 | 516 | 445 | 11349 | 617008 |
| js/series | ours-wasm | 3457 | 3139 |  |  |  |  |  |  | 3368 |  | 9964 | 430560 |
| js/series | ours-pgo-wasm | 3239 | 3168 |  |  |  |  |  |  | 3627 |  | 10034 | 427684 |
| js/strbuild | ours | 3864 | 3543 | 149 | 101 | 154 | 157 | 2032 | 1264 | 484 | 693 | 12440 | 618416 |
| js/strbuild | ours-pgo | 5081 | 3355 | 203 | 109 | 191 | 179 | 2239 | 1374 | 512 | 375 | 13619 | 618416 |
| js/strbuild | ours-wasm | 3864 | 3543 |  |  |  |  |  |  | 3407 |  | 10813 | 435841 |
| js/strbuild | ours-pgo-wasm | 5081 | 3355 |  |  |  |  |  |  | 3519 |  | 11955 | 438752 |
| js/numstr | ours | 3337 | 2512 | 134 | 64 | 116 | 76 | 964 | 574 | 215 | 158 | 8150 | 618480 |
| js/numstr | ours-pgo | 1743 | 2295 | 92 | 39 | 86 | 84 | 1056 | 709 | 280 | 171 | 6555 | 618480 |
| js/numstr | ours-wasm | 3337 | 2512 |  |  |  |  |  |  | 1622 |  | 7472 | 437477 |
| js/numstr | ours-pgo-wasm | 1743 | 2295 |  |  |  |  |  |  | 1887 |  | 5925 | 444593 |
| js/closures | ours | 1964 | 1653 | 173 | 42 | 133 | 126 | 1520 | 855 | 396 | 198 | 7061 | 618616 |
| js/closures | ours-pgo | 1760 | 1858 | 104 | 37 | 86 | 112 | 1126 | 668 | 262 | 220 | 6232 | 618024 |
| js/closures | ours-wasm | 1964 | 1653 |  |  |  |  |  |  | 2036 |  | 5653 | 434414 |
| js/closures | ours-pgo-wasm | 1760 | 1858 |  |  |  |  |  |  | 1735 |  | 5352 | 433397 |
| js/trycatch | ours | 2970 | 2018 | 80 | 42 | 90 | 94 | 1134 | 746 | 345 | 179 | 7698 | 618168 |
| js/trycatch | ours-pgo | 1927 | 1674 | 91 | 36 | 76 | 74 | 965 | 566 | 214 | 152 | 5775 | 618168 |
| js/trycatch | ours-wasm | 2970 | 2018 |  |  |  |  |  |  | 1736 |  | 6724 | 434690 |
| js/trycatch | ours-pgo-wasm | 1927 | 1674 |  |  |  |  |  |  | 1472 |  | 5073 | 434616 |
| js/strsearch | ours | 2281 | 3497 | 100 | 62 | 103 | 106 | 1334 | 845 | 371 | 464 | 9163 | 619936 |
| js/strsearch | ours-pgo | 2360 | 2129 | 98 | 53 | 113 | 107 | 1365 | 798 | 310 | 429 | 7762 | 619784 |
| js/strsearch | ours-wasm | 2281 | 3497 |  |  |  |  |  |  | 3396 |  | 9173 | 448699 |
| js/strsearch | ours-pgo-wasm | 2360 | 2129 |  |  |  |  |  |  | 4754 |  | 9243 | 457499 |
| js/props | ours | 1697 | 1511 | 97 | 41 | 88 | 89 | 1034 | 615 | 242 | 155 | 5569 | 618632 |
| js/props | ours-pgo | 1556 | 1522 | 75 | 41 | 86 | 77 | 1010 | 612 | 217 | 160 | 5357 | 618456 |
| js/props | ours-wasm | 1697 | 1511 |  |  |  |  |  |  | 1580 |  | 4788 | 447817 |
| js/props | ours-pgo-wasm | 1556 | 1522 |  |  |  |  |  |  | 2451 |  | 5529 | 457450 |
| js/sched | ours | 1834 | 3172 | 183 | 78 | 201 | 163 | 2215 | 1250 | 501 | 311 | 9907 | 972416 |
| js/sched | ours-pgo | 2132 | 3136 | 173 | 75 | 160 | 163 | 1867 | 1228 | 461 | 280 | 9674 | 972432 |
| js/sched | ours-wasm | 1834 | 3172 |  |  |  |  |  |  | 4176 |  | 9182 | 710549 |
| js/sched | ours-pgo-wasm | 2132 | 3136 |  |  |  |  |  |  | 3147 |  | 8416 | 719683 |
| js/nbody | ours | 1713 | 1638 | 81 | 51 | 84 | 87 | 1079 | 719 | 282 | 172 | 5906 | 684672 |
| js/nbody | ours-pgo | 1702 | 1807 | 106 | 52 | 99 | 100 | 1127 | 1126 | 432 | 195 | 6746 | 750208 |
| js/nbody | ours-wasm | 1713 | 1638 |  |  |  |  |  |  | 1752 |  | 5103 | 486908 |
| js/nbody | ours-pgo-wasm | 1702 | 1807 |  |  |  |  |  |  | 3617 |  | 7125 | 840405 |
| js/arrays | ours | 2130 | 1470 | 68 | 30 | 74 | 79 | 972 | 654 | 223 | 159 | 5859 | 618568 |
| js/arrays | ours-pgo | 1855 | 1534 | 76 | 35 | 93 | 94 | 1016 | 589 | 219 | 159 | 5669 | 618416 |
| js/arrays | ours-wasm | 2130 | 1470 |  |  |  |  |  |  | 2021 |  | 5621 | 439399 |
| js/arrays | ours-pgo-wasm | 1855 | 1534 |  |  |  |  |  |  | 2240 |  | 5629 | 445154 |
| js/startup | ours | 1341 | 1466 | 70 | 32 | 74 | 72 | 791 | 576 | 243 | 157 | 4823 | 617400 |
| js/startup | ours-pgo | 1293 | 1452 | 106 | 44 | 88 | 83 | 902 | 733 | 203 | 414 | 5318 | 617400 |
| js/startup | ours-wasm | 1341 | 1466 |  |  |  |  |  |  | 1376 |  | 4183 | 428270 |
| js/startup | ours-pgo-wasm | 1293 | 1452 |  |  |  |  |  |  | 1915 |  | 4660 | 428270 |
