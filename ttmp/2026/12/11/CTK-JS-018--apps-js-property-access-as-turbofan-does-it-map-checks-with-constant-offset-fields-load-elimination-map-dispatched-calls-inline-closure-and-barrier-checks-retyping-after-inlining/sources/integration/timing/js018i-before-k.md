# Benchmarks: js018i-before-k

- **Run:** 2026-12-12 00:39 UTC, commit c028429; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 4.57 2.45 1.46 → 5.68 2.91 1.64.
- **Timing:** tools/uu/timed.sh, CPUs 7, 11, 15 (each workload on one; its cells' `cpu` in the JSON); clock 3788–3795 MHz over the rounds; other reserved CPUs at most 2.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/arrays | 358 | 2011 | 878 | 2192 | 786 |
| js/startup | 28.1~ | 2.94~ | 2.52~ | 34.3~ | 34.5~ |
| js/closures | 69.8 | 226 | 127 | 399 | 269 |
| js/collatz | 273 | 559 | 212 | 742 | 259 |
| js/fib | 365 | 178 | 182 | 320 | 320 |
| js/gcd | 571 | 514 | 337 | 599 | 438 |
| js/loop | 477 | 176 | 175 | 276 | 282 |
| js/mandel | 47.0 | 17.7~ | 17.6~ | 57.1 | 58.8 |
| js/nbody | 328 | 9095 | 3123 | 9574 | 2057 |
| js/numstr | 799 | 1135 | 886 | 1390 | 1126 |
| js/primes | 1033 | 1047 | 1019 | 1084 | 1072 |
| js/props | 312 | 7763 | 5032 | 7890 | 6917 |
| js/sched | 290 | 6397 | 4130 | 6821 | 4079 |
| js/series | 53.7 | 22.8~ | 22.5 | 55.4 | 57.2 |
| js/strbuild | 118 | 541 | 424 | 742 | 617 |
| js/strsearch | 304 | 516 | 469 | 369 | 368 |
| js/trycatch | 1783 | 42.0~ | 41.5 | 94.0 | 91.5 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/arrays | 329 | 2008 | 875 | 2154 | 750 |
| js/closures | 41.3 | 223 | 124 | 361 | 234 |
| js/collatz | 245 | 556 | 210 | 707 | 224 |
| js/fib | 338 | 175 | 179 | 285 | 286 |
| js/gcd | 543 | 511 | 335 | 564 | 403 |
| js/loop | 450 | 173 | 172 | 243 | 248 |
| js/mandel | 17.4 | 14.7 | 15.1 | 22.8 | 23.4 |
| js/nbody | 298 | 9092 | 3120 | 9538 | 2021 |
| js/numstr | 765 | 1132 | 883 | 1355 | 1090 |
| js/primes | 1005 | 1044 | 1017 | 1049 | 1037 |
| js/props | 282 | 7760 | 5030 | 7852 | 6882 |
| js/sched | 263 | 6394 | 4127 | 6785 | 4043 |
| js/series | 24.3 | 19.9 | 20.0 | 21.3 | 22.1 |
| js/strbuild | 88.5 | 538 | 422 | 707 | 582 |
| js/strsearch | 276 | 513 | 467 | 332 | 331 |
| js/trycatch | 1754 | 39.1 | 39.0 | 57.7 | 55.4 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/arrays | 6.10 | 2.66 | 6.54 | 2.28 |
| js/closures | 5.40 | 3.00 | 8.75 | 5.66 |
| js/collatz | 2.27 | 0.86 | 2.89 | 0.92 |
| js/fib | 0.52 | 0.53 | 0.84 | 0.85 |
| js/gcd | 0.94 | 0.62 | 1.04 | 0.74 |
| js/loop | 0.38 | 0.38 | 0.54 | 0.55 |
| js/mandel | 0.85 | 0.87 | 1.31 | 1.34 |
| js/nbody | 30.51 | 10.47 | 32.01 | 6.78 |
| js/numstr | 1.48 | 1.15 | 1.77 | 1.42 |
| js/primes | 1.04 | 1.01 | 1.04 | 1.03 |
| js/props | 27.47 | 17.81 | 27.80 | 24.36 |
| js/sched | 24.29 | 15.68 | 25.77 | 15.35 |
| js/series | 0.82 | 0.82 | 0.88 | 0.91 |
| js/strbuild | 6.08 | 4.76 | 7.98 | 6.57 |
| js/strsearch | 1.86 | 1.69 | 1.20 | 1.20 |
| js/trycatch | 0.02 | 0.02 | 0.03 | 0.03 |
| **geometric mean (kernels)** | **2.020** | **1.448** | **2.400** | **1.695** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/arrays | ours | 1557 | 974 | 67 | 26 | 89 | 65 | 13 | 633 | 648 | 174 | 157 | 4430 | 523272 |
| js/arrays | ours-pgo | 1350 | 941 | 50 | 36 | 80 | 68 | 12 | 623 | 570 | 159 | 158 | 4068 | 527216 |
| js/arrays | ours-wasm | 1557 | 974 |  |  |  |  |  |  |  | 1082 |  | 3613 | 416267 |
| js/arrays | ours-pgo-wasm | 1133 | 851 |  |  |  |  |  |  |  | 1010 |  | 2993 | 421911 |
| js/startup | ours | 1578 | 920 | 68 | 33 | 84 | 65 | 12 | 603 | 601 | 171 | 148 | 4306 | 501632 |
| js/startup | ours-pgo | 1214 | 901 | 82 | 46 | 181 | 65 | 29 | 590 | 549 | 149 | 150 | 3979 | 501632 |
| js/startup | ours-wasm | 1578 | 920 |  |  |  |  |  |  |  | 986 |  | 3484 | 405553 |
| js/startup | ours-pgo-wasm | 1162 | 825 |  |  |  |  |  |  |  | 913 |  | 2900 | 405553 |
| js/closures | ours | 1588 | 968 | 56 | 41 | 90 | 66 | 13 | 629 | 605 | 173 | 153 | 4407 | 515136 |
| js/closures | ours-pgo | 1252 | 917 | 62 | 25 | 82 | 64 | 12 | 616 | 898 | 194 | 154 | 4301 | 518632 |
| js/closures | ours-wasm | 1588 | 968 |  |  |  |  |  |  |  | 1041 |  | 3597 | 411283 |
| js/closures | ours-pgo-wasm | 1204 | 892 |  |  |  |  |  |  |  | 1178 |  | 3274 | 410001 |
| js/collatz | ours | 1501 | 947 | 54 | 64 | 230 | 73 | 13 | 634 | 618 | 185 | 152 | 4493 | 514496 |
| js/collatz | ours-pgo | 1236 | 904 | 62 | 24 | 85 | 67 | 12 | 613 | 555 | 155 | 151 | 3891 | 505640 |
| js/collatz | ours-wasm | 1501 | 947 |  |  |  |  |  |  |  | 1039 |  | 3487 | 409230 |
| js/collatz | ours-pgo-wasm | 1178 | 838 |  |  |  |  |  |  |  | 918 |  | 2934 | 407888 |
| js/fib | ours | 1470 | 946 | 71 | 32 | 83 | 65 | 13 | 780 | 618 | 164 | 149 | 4413 | 510192 |
| js/fib | ours-pgo | 1215 | 899 | 63 | 34 | 75 | 64 | 11 | 594 | 558 | 161 | 150 | 3845 | 501328 |
| js/fib | ours-wasm | 1470 | 946 |  |  |  |  |  |  |  | 1039 |  | 3454 | 406765 |
| js/fib | ours-pgo-wasm | 1157 | 824 |  |  |  |  |  |  |  | 892 |  | 2874 | 402767 |
| js/gcd | ours | 1524 | 954 | 55 | 37 | 85 | 67 | 13 | 620 | 613 | 160 | 149 | 4301 | 510264 |
| js/gcd | ours-pgo | 1231 | 1003 | 46 | 34 | 78 | 66 | 12 | 615 | 556 | 145 | 149 | 3959 | 501400 |
| js/gcd | ours-wasm | 1524 | 954 |  |  |  |  |  |  |  | 1014 |  | 3491 | 407543 |
| js/gcd | ours-pgo-wasm | 1120 | 806 |  |  |  |  |  |  |  | 928 |  | 2854 | 404865 |
| js/loop | ours | 1504 | 953 | 73 | 33 | 83 | 66 | 12 | 652 | 614 | 169 | 150 | 4332 | 501736 |
| js/loop | ours-pgo | 1227 | 891 | 48 | 59 | 209 | 69 | 26 | 597 | 536 | 147 | 147 | 3979 | 496976 |
| js/loop | ours-wasm | 1504 | 953 |  |  |  |  |  |  |  | 986 |  | 3442 | 405938 |
| js/loop | ours-pgo-wasm | 1134 | 820 |  |  |  |  |  |  |  | 907 |  | 2860 | 401925 |
| js/mandel | ours | 1537 | 957 | 71 | 27 | 90 | 65 | 14 | 643 | 606 | 172 | 150 | 4355 | 510264 |
| js/mandel | ours-pgo | 1228 | 1085 | 60 | 31 | 75 | 63 | 11 | 590 | 541 | 152 | 149 | 4009 | 501400 |
| js/mandel | ours-wasm | 1537 | 957 |  |  |  |  |  |  |  | 1014 |  | 3508 | 407597 |
| js/mandel | ours-pgo-wasm | 1149 | 848 |  |  |  |  |  |  |  | 926 |  | 2923 | 403910 |
| js/nbody | ours | 1747 | 1127 | 78 | 30 | 101 | 77 | 14 | 741 | 771 | 201 | 178 | 5094 | 572976 |
| js/nbody | ours-pgo | 2043 | 1444 | 105 | 48 | 111 | 99 | 14 | 975 | 1278 | 255 | 232 | 6645 | 700024 |
| js/nbody | ours-wasm | 1747 | 1127 |  |  |  |  |  |  |  | 1265 |  | 4139 | 459422 |
| js/nbody | ours-pgo-wasm | 1541 | 1218 |  |  |  |  |  |  |  | 2056 |  | 4816 | 650845 |
| js/numstr | ours | 1575 | 977 | 55 | 41 | 89 | 66 | 13 | 639 | 628 | 165 | 153 | 4427 | 519064 |
| js/numstr | ours-pgo | 1288 | 1073 | 50 | 35 | 83 | 68 | 12 | 635 | 600 | 161 | 159 | 4188 | 531352 |
| js/numstr | ours-wasm | 1575 | 977 |  |  |  |  |  |  |  | 1044 |  | 3597 | 414241 |
| js/numstr | ours-pgo-wasm | 1140 | 844 |  |  |  |  |  |  |  | 1006 |  | 2990 | 420823 |
| js/primes | ours | 1547 | 963 | 67 | 33 | 84 | 67 | 13 | 624 | 610 | 164 | 152 | 4348 | 510400 |
| js/primes | ours-pgo | 1235 | 1284 | 54 | 52 | 88 | 70 | 13 | 615 | 563 | 151 | 150 | 4299 | 505640 |
| js/primes | ours-wasm | 1547 | 963 |  |  |  |  |  |  |  | 1021 |  | 3532 | 408969 |
| js/primes | ours-pgo-wasm | 1162 | 854 |  |  |  |  |  |  |  | 960 |  | 2976 | 406637 |
| js/props | ours | 1531 | 1004 | 58 | 40 | 140 | 196 | 13 | 662 | 654 | 174 | 157 | 4654 | 527408 |
| js/props | ours-pgo | 1334 | 1017 | 73 | 28 | 90 | 75 | 12 | 685 | 766 | 169 | 173 | 4448 | 560240 |
| js/props | ours-wasm | 1531 | 1004 |  |  |  |  |  |  |  | 1080 |  | 3614 | 423843 |
| js/props | ours-pgo-wasm | 1281 | 903 |  |  |  |  |  |  |  | 1006 |  | 3190 | 430088 |
| js/sched | ours | 1633 | 1659 | 132 | 129 | 300 | 144 | 20 | 1204 | 1170 | 324 | 281 | 7047 | 860736 |
| js/sched | ours-pgo | 1594 | 1900 | 131 | 77 | 160 | 162 | 20 | 1379 | 1519 | 351 | 353 | 7705 | 991800 |
| js/sched | ours-wasm | 1633 | 1659 |  |  |  |  |  |  |  | 1897 |  | 5189 | 657193 |
| js/sched | ours-pgo-wasm | 1584 | 1635 |  |  |  |  |  |  |  | 2004 |  | 5224 | 697555 |
| js/series | ours | 1491 | 948 | 54 | 55 | 231 | 73 | 17 | 629 | 609 | 176 | 149 | 4457 | 510072 |
| js/series | ours-pgo | 1257 | 968 | 61 | 33 | 77 | 67 | 12 | 637 | 552 | 158 | 150 | 3999 | 501208 |
| js/series | ours-wasm | 1491 | 948 |  |  |  |  |  |  |  | 1020 |  | 3460 | 407732 |
| js/series | ours-pgo-wasm | 1229 | 898 |  |  |  |  |  |  |  | 1126 |  | 3253 | 404726 |
| js/strbuild | ours | 1515 | 960 | 72 | 35 | 87 | 68 | 13 | 673 | 889 | 192 | 154 | 4680 | 519024 |
| js/strbuild | ours-pgo | 1264 | 947 | 52 | 39 | 79 | 69 | 11 | 634 | 628 | 185 | 162 | 4094 | 527216 |
| js/strbuild | ours-wasm | 1515 | 960 |  |  |  |  |  |  |  | 1070 |  | 3544 | 412877 |
| js/strbuild | ours-pgo-wasm | 1188 | 854 |  |  |  |  |  |  |  | 967 |  | 3009 | 415550 |
| js/strsearch | ours | 1510 | 1142 | 72 | 37 | 86 | 69 | 14 | 670 | 635 | 190 | 159 | 4610 | 532832 |
| js/strsearch | ours-pgo | 1270 | 970 | 53 | 44 | 86 | 72 | 12 | 690 | 614 | 164 | 164 | 4169 | 540872 |
| js/strsearch | ours-wasm | 1510 | 1142 |  |  |  |  |  |  |  | 1106 |  | 3759 | 424536 |
| js/strsearch | ours-pgo-wasm | 1335 | 898 |  |  |  |  |  |  |  | 1049 |  | 3282 | 432654 |
| js/trycatch | ours | 1559 | 965 | 65 | 25 | 91 | 66 | 13 | 624 | 638 | 167 | 153 | 4392 | 514688 |
| js/trycatch | ours-pgo | 1254 | 922 | 110 | 62 | 292 | 75 | 12 | 633 | 584 | 165 | 154 | 4287 | 514688 |
| js/trycatch | ours-wasm | 1559 | 965 |  |  |  |  |  |  |  | 1050 |  | 3573 | 411668 |
| js/trycatch | ours-pgo-wasm | 1219 | 867 |  |  |  |  |  |  |  | 983 |  | 3068 | 411562 |
