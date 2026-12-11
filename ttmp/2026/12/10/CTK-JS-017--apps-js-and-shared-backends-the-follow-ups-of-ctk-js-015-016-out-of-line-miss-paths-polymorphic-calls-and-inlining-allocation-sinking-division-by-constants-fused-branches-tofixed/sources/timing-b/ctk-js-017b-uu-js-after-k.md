# Benchmarks: ctk-js-017b-uu-js-after-k

- **Run:** 2026-12-11 01:15 UTC, commit 8bfb12c+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.78 3.49 5.71 → 2.59 2.86 4.84.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3795 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 366 | 204 | 178 |
| js/loop | 480 | 176 | 175 |
| js/gcd | 572 | 514 | 336 |
| js/collatz | 273 | 563 | 229 |
| js/primes | 1034 | 1051 | 1027 |
| js/mandel | 46.1~ | 17.7 | 17.3 |
| js/series | 52.3 | 22.8~ | 22.4 |
| js/strbuild | 118 | 548 | 410 |
| js/numstr | 803 | 1200 | 934 |
| js/closures | 71.9 | 239 | 143 |
| js/trycatch | 1786 | 40.6 | 40.7~ |
| js/strsearch | 306 | 513 | 595 |
| js/props | 312 | 7710 | 6492 |
| js/sched | 291 | 6585 | 4532 |
| js/nbody | 329 | 9370 | 2733 |
| js/arrays | 360 | 2017 | 904 |
| js/startup | 29.0~ | 2.92~ | 2.49 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 338 | 201 | 176 |
| js/loop | 450 | 173 | 173 |
| js/gcd | 543 | 511 | 334 |
| js/collatz | 245 | 560 | 227 |
| js/primes | 1005 | 1048 | 1024 |
| js/mandel | 17.4 | 14.7 | 14.8 |
| js/series | 24.2 | 19.9 | 19.9 |
| js/strbuild | 88.7 | 546 | 408 |
| js/numstr | 768 | 1197 | 931 |
| js/closures | 41.2 | 236 | 140 |
| js/trycatch | 1756 | 37.7 | 38.2 |
| js/strsearch | 276 | 510 | 593 |
| js/props | 283 | 7707 | 6490 |
| js/sched | 262 | 6583 | 4530 |
| js/nbody | 299 | 9367 | 2730 |
| js/arrays | 328 | 2014 | 901 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo |
|---|---:|---:|
| js/fib | 0.59 | 0.52 |
| js/loop | 0.38 | 0.38 |
| js/gcd | 0.94 | 0.62 |
| js/collatz | 2.29 | 0.93 |
| js/primes | 1.04 | 1.02 |
| js/mandel | 0.85 | 0.85 |
| js/series | 0.82 | 0.82 |
| js/strbuild | 6.15 | 4.59 |
| js/numstr | 1.56 | 1.21 |
| js/closures | 5.72 | 3.41 |
| js/trycatch | 0.02 | 0.02 |
| js/strsearch | 1.85 | 2.15 |
| js/props | 27.27 | 22.97 |
| js/sched | 25.13 | 17.29 |
| js/nbody | 31.35 | 9.14 |
| js/arrays | 6.14 | 2.75 |
| **geometric mean (kernels)** | **2.057** | **1.508** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1481 | 1243 | 77 | 39 | 83 | 66 | 14 | 666 | 632 | 171 | 169 | 4666 | 538864 |
| js/fib | ours-pgo | 1189 | 1301 | 63 | 32 | 68 | 64 | 10 | 626 | 567 | 169 | 168 | 4278 | 530000 |
| js/loop | ours | 1069 | 1059 | 78 | 36 | 65 | 64 | 10 | 611 | 537 | 150 | 167 | 3865 | 534504 |
| js/loop | ours-pgo | 1106 | 1047 | 66 | 23 | 72 | 62 | 9 | 872 | 547 | 162 | 167 | 4157 | 529744 |
| js/gcd | ours | 1097 | 1073 | 50 | 33 | 69 | 66 | 8 | 574 | 507 | 146 | 171 | 3814 | 543032 |
| js/gcd | ours-pgo | 1039 | 1035 | 62 | 32 | 73 | 83 | 10 | 595 | 506 | 147 | 170 | 3777 | 534168 |
| js/collatz | ours | 1117 | 1090 | 70 | 24 | 71 | 64 | 8 | 847 | 535 | 151 | 173 | 4173 | 543168 |
| js/collatz | ours-pgo | 1096 | 1058 | 64 | 33 | 67 | 64 | 8 | 613 | 519 | 136 | 173 | 3853 | 538408 |
| js/primes | ours | 1035 | 1059 | 63 | 25 | 73 | 63 | 9 | 573 | 510 | 135 | 172 | 3737 | 543168 |
| js/primes | ours-pgo | 1047 | 1056 | 63 | 32 | 67 | 63 | 7 | 626 | 549 | 143 | 172 | 3847 | 538408 |
| js/mandel | ours | 1328 | 1064 | 64 | 32 | 68 | 64 | 7 | 602 | 536 | 149 | 171 | 4106 | 543032 |
| js/mandel | ours-pgo | 1041 | 1032 | 50 | 34 | 67 | 64 | 8 | 608 | 517 | 132 | 172 | 3744 | 530072 |
| js/series | ours | 1076 | 1271 | 63 | 33 | 67 | 63 | 9 | 597 | 522 | 153 | 171 | 4046 | 542840 |
| js/series | ours-pgo | 1047 | 1029 | 51 | 35 | 67 | 64 | 7 | 563 | 530 | 147 | 174 | 3734 | 533976 |
| js/strbuild | ours | 1381 | 1119 | 64 | 26 | 73 | 64 | 8 | 618 | 537 | 160 | 175 | 4248 | 547696 |
| js/strbuild | ours-pgo | 1051 | 1073 | 63 | 25 | 73 | 64 | 8 | 598 | 529 | 161 | 183 | 3847 | 551792 |
| js/numstr | ours | 1058 | 1085 | 71 | 35 | 68 | 66 | 10 | 600 | 524 | 141 | 176 | 3854 | 551832 |
| js/numstr | ours-pgo | 1119 | 1327 | 66 | 33 | 69 | 66 | 9 | 690 | 564 | 156 | 178 | 4296 | 555928 |
| js/closures | ours | 1064 | 1060 | 64 | 31 | 64 | 63 | 8 | 590 | 504 | 145 | 175 | 3787 | 547904 |
| js/closures | ours-pgo | 1034 | 1051 | 52 | 35 | 69 | 65 | 8 | 872 | 540 | 163 | 173 | 4081 | 543208 |
| js/trycatch | ours | 1107 | 1074 | 51 | 34 | 69 | 65 | 8 | 595 | 505 | 140 | 174 | 3843 | 547456 |
| js/trycatch | ours-pgo | 1045 | 1137 | 71 | 35 | 68 | 67 | 8 | 585 | 516 | 142 | 179 | 3874 | 547456 |
| js/strsearch | ours | 1050 | 1113 | 67 | 34 | 72 | 68 | 8 | 839 | 567 | 158 | 183 | 4180 | 565600 |
| js/strsearch | ours-pgo | 1121 | 1213 | 70 | 28 | 76 | 68 | 8 | 624 | 573 | 151 | 191 | 4148 | 573640 |
| js/props | ours | 1049 | 1105 | 66 | 32 | 69 | 66 | 9 | 603 | 575 | 153 | 184 | 3932 | 560176 |
| js/props | ours-pgo | 1090 | 1371 | 68 | 28 | 78 | 70 | 8 | 675 | 600 | 173 | 187 | 4373 | 572312 |
| js/sched | ours | 1121 | 1992 | 121 | 68 | 132 | 136 | 17 | 1177 | 1369 | 359 | 331 | 6872 | 922176 |
| js/sched | ours-pgo | 1248 | 2004 | 135 | 58 | 130 | 136 | 24 | 1240 | 1147 | 279 | 356 | 6803 | 942648 |
| js/nbody | ours | 1147 | 1185 | 95 | 39 | 80 | 78 | 11 | 709 | 698 | 160 | 199 | 4423 | 609840 |
| js/nbody | ours-pgo | 1791 | 1413 | 89 | 42 | 89 | 85 | 9 | 800 | 959 | 220 | 228 | 5754 | 675376 |
| js/arrays | ours | 1123 | 1097 | 64 | 25 | 74 | 65 | 11 | 631 | 523 | 155 | 178 | 3969 | 551944 |
| js/arrays | ours-pgo | 1060 | 1102 | 65 | 35 | 70 | 68 | 8 | 853 | 552 | 160 | 180 | 4172 | 559984 |
| js/startup | ours | 1134 | 1094 | 51 | 35 | 65 | 64 | 7 | 569 | 521 | 130 | 175 | 3864 | 534400 |
| js/startup | ours-pgo | 1056 | 1047 | 62 | 33 | 66 | 64 | 7 | 566 | 488 | 148 | 172 | 3728 | 534400 |
