# Benchmarks: js017i-bling-before-k

- **Run:** 2026-12-11 20:01 UTC, commit 80a7cd2; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.11 0.86 0.45 → 1.01 0.93 0.55.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 311 | 188 | 187 | 236 | 236 |
| js/loop | 312 | 103 | 102 | 306 | 309 |
| js/gcd | 388 | 318 | 219 | 393 | 250 |
| js/collatz | 127 | 310 | 110 | 404 | 303 |
| js/primes | 399 | 404 | 393 | 753 | 437 |
| js/mandel | 30.2 | 11.4~ | 9.56 | 35.1 | 38.3 |
| js/series | 25.7~ | 6.43~ | 5.76~ | 35.3 | 36.4 |
| js/strbuild | 66.2 | 279 | 242 | 421 | 372 |
| js/numstr | 314 | 553 | 457 | 694 | 558 |
| js/closures | 41.9 | 134 | 82.3 | 279 | 173 |
| js/trycatch | 792 | 21.6 | 20.1 | 60.0 | 61.1 |
| js/strsearch | 342 | 290 | 279 | 235 | 233 |
| js/props | 202 | 3256 | 2632 | 5274 | 4020 |
| js/sched | 169 | 2649 | 1833 | 3579 | 2049 |
| js/nbody | 155 | 3544 | 1224 | 4801 | 1188 |
| js/arrays | 216 | 912 | 518 | 1126 | 557 |
| js/startup | 18.0 | 2.23 | 1.48~ | 20.8 | 21.3 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 292 | 185 | 185 | 215 | 215 |
| js/loop | 293 | 100 | 101 | 285 | 288 |
| js/gcd | 370 | 315 | 218 | 373 | 229 |
| js/collatz | 110 | 307 | 108 | 384 | 281 |
| js/primes | 382 | 402 | 392 | 731 | 415 |
| js/mandel | 11.8 | 9.21 | 8.08 | 15.5 | 15.8 |
| js/series | 7.42 | 4.20 | 4.28 | 14.2 | 14.9 |
| js/strbuild | 48.4 | 277 | 240 | 398 | 350 |
| js/numstr | 292 | 550 | 455 | 672 | 536 |
| js/closures | 24.4 | 132 | 80.8 | 257 | 150 |
| js/trycatch | 773 | 19.4 | 18.7 | 38.0 | 37.9 |
| js/strsearch | 324 | 288 | 278 | 213 | 210 |
| js/props | 183 | 3254 | 2630 | 5250 | 3997 |
| js/sched | 150 | 2646 | 1832 | 3557 | 2026 |
| js/nbody | 137 | 3542 | 1223 | 4779 | 1163 |
| js/arrays | 199 | 910 | 517 | 1104 | 535 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.63 | 0.63 | 0.74 | 0.74 |
| js/loop | 0.34 | 0.34 | 0.97 | 0.98 |
| js/gcd | 0.85 | 0.59 | 1.01 | 0.62 |
| js/collatz | 2.80 | 0.99 | 3.50 | 2.56 |
| js/primes | 1.05 | 1.03 | 1.91 | 1.09 |
| js/mandel | 0.78 | 0.69 | 1.32 | 1.34 |
| js/series | 0.57 | 0.58 | 1.91 | 2.01 |
| js/strbuild | 5.73 | 4.96 | 8.22 | 7.23 |
| js/numstr | 1.89 | 1.56 | 2.30 | 1.83 |
| js/closures | 5.40 | 3.31 | 10.53 | 6.15 |
| js/trycatch | 0.03 | 0.02 | 0.05 | 0.05 |
| js/strsearch | 0.89 | 0.86 | 0.66 | 0.65 |
| js/props | 17.82 | 14.41 | 28.75 | 21.89 |
| js/sched | 17.61 | 12.19 | 23.67 | 13.48 |
| js/nbody | 25.89 | 8.94 | 34.93 | 8.51 |
| js/arrays | 4.57 | 2.60 | 5.55 | 2.69 |
| **geometric mean (kernels)** | **1.796** | **1.343** | **2.745** | **1.987** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1479 | 1429 | 75 | 30 | 88 | 73 | 756 | 594 | 200 | 144 | 4869 | 617800 |
| js/fib | ours-pgo | 1214 | 1277 | 74 | 29 | 77 | 75 | 721 | 512 | 181 | 143 | 4301 | 617104 |
| js/fib | ours-wasm | 1479 | 1429 |  |  |  |  |  |  | 1145 |  | 4053 | 429514 |
| js/fib | ours-pgo-wasm | 1214 | 1277 |  |  |  |  |  |  | 1034 |  | 3525 | 425513 |
| js/loop | ours | 1394 | 1161 | 67 | 29 | 70 | 70 | 693 | 523 | 189 | 145 | 4339 | 617512 |
| js/loop | ours-pgo | 1058 | 1108 | 64 | 28 | 68 | 67 | 706 | 480 | 173 | 143 | 3893 | 551304 |
| js/loop | ours-wasm | 1394 | 1161 |  |  |  |  |  |  | 1000 |  | 3555 | 428673 |
| js/loop | ours-pgo-wasm | 1058 | 1108 |  |  |  |  |  |  | 1002 |  | 3167 | 424672 |
| js/gcd | ours | 1473 | 1160 | 56 | 29 | 71 | 72 | 707 | 517 | 187 | 148 | 4419 | 617840 |
| js/gcd | ours-pgo | 1052 | 1106 | 55 | 28 | 69 | 69 | 688 | 492 | 171 | 146 | 3875 | 617176 |
| js/gcd | ours-wasm | 1473 | 1160 |  |  |  |  |  |  | 1017 |  | 3651 | 430254 |
| js/gcd | ours-pgo-wasm | 1052 | 1106 |  |  |  |  |  |  | 1027 |  | 3186 | 427080 |
| js/collatz | ours | 1157 | 1207 | 65 | 28 | 71 | 71 | 919 | 529 | 194 | 148 | 4389 | 617984 |
| js/collatz | ours-pgo | 1069 | 1141 | 60 | 28 | 70 | 70 | 645 | 493 | 169 | 148 | 3891 | 617320 |
| js/collatz | ours-wasm | 1157 | 1207 |  |  |  |  |  |  | 1047 |  | 3411 | 432057 |
| js/collatz | ours-pgo-wasm | 1069 | 1141 |  |  |  |  |  |  | 1013 |  | 3223 | 431428 |
| js/primes | ours | 1145 | 1191 | 58 | 31 | 73 | 71 | 695 | 526 | 167 | 149 | 4106 | 617984 |
| js/primes | ours-pgo | 1359 | 1138 | 60 | 28 | 68 | 68 | 686 | 514 | 195 | 147 | 4263 | 617320 |
| js/primes | ours-wasm | 1145 | 1191 |  |  |  |  |  |  | 1023 |  | 3359 | 431760 |
| js/primes | ours-pgo-wasm | 1359 | 1138 |  |  |  |  |  |  | 1100 |  | 3597 | 429954 |
| js/mandel | ours | 1147 | 1164 | 65 | 29 | 70 | 71 | 703 | 480 | 179 | 149 | 4056 | 617840 |
| js/mandel | ours-pgo | 1103 | 1106 | 55 | 29 | 70 | 71 | 683 | 470 | 187 | 146 | 3920 | 617176 |
| js/mandel | ours-wasm | 1147 | 1164 |  |  |  |  |  |  | 1266 |  | 3577 | 430346 |
| js/mandel | ours-pgo-wasm | 1103 | 1106 |  |  |  |  |  |  | 1053 |  | 3262 | 426678 |
| js/series | ours | 1138 | 1168 | 64 | 29 | 70 | 70 | 705 | 482 | 177 | 159 | 4061 | 617656 |
| js/series | ours-pgo | 1059 | 1113 | 55 | 29 | 70 | 69 | 684 | 474 | 174 | 147 | 3875 | 617008 |
| js/series | ours-wasm | 1138 | 1168 |  |  |  |  |  |  | 1340 |  | 3646 | 430560 |
| js/series | ours-pgo-wasm | 1059 | 1113 |  |  |  |  |  |  | 1034 |  | 3206 | 427684 |
| js/strbuild | ours | 1147 | 1196 | 66 | 29 | 71 | 71 | 956 | 522 | 199 | 150 | 4406 | 618416 |
| js/strbuild | ours-pgo | 1061 | 1153 | 57 | 30 | 74 | 72 | 670 | 490 | 179 | 152 | 3938 | 618416 |
| js/strbuild | ours-wasm | 1147 | 1196 |  |  |  |  |  |  | 1144 |  | 3487 | 435841 |
| js/strbuild | ours-pgo-wasm | 1061 | 1153 |  |  |  |  |  |  | 1052 |  | 3266 | 438752 |
| js/numstr | ours | 1159 | 1203 | 60 | 34 | 71 | 71 | 715 | 502 | 167 | 153 | 4134 | 618480 |
| js/numstr | ours-pgo | 1121 | 1170 | 63 | 29 | 72 | 72 | 713 | 484 | 200 | 155 | 4080 | 618480 |
| js/numstr | ours-wasm | 1159 | 1203 |  |  |  |  |  |  | 1343 |  | 3705 | 437477 |
| js/numstr | ours-pgo-wasm | 1121 | 1170 |  |  |  |  |  |  | 1088 |  | 3380 | 444593 |
| js/closures | ours | 1142 | 1189 | 68 | 30 | 72 | 73 | 717 | 490 | 179 | 151 | 4110 | 618616 |
| js/closures | ours-pgo | 1058 | 1126 | 56 | 28 | 70 | 70 | 696 | 482 | 177 | 161 | 3924 | 618024 |
| js/closures | ours-wasm | 1142 | 1189 |  |  |  |  |  |  | 1362 |  | 3692 | 434414 |
| js/closures | ours-pgo-wasm | 1058 | 1126 |  |  |  |  |  |  | 1024 |  | 3208 | 433397 |
| js/trycatch | ours | 1175 | 1196 | 67 | 29 | 71 | 71 | 918 | 530 | 188 | 151 | 4395 | 618168 |
| js/trycatch | ours-pgo | 1071 | 1156 | 57 | 30 | 73 | 71 | 660 | 487 | 174 | 151 | 3931 | 618168 |
| js/trycatch | ours-wasm | 1175 | 1196 |  |  |  |  |  |  | 1118 |  | 3489 | 434690 |
| js/trycatch | ours-pgo-wasm | 1071 | 1156 |  |  |  |  |  |  | 1079 |  | 3307 | 434616 |
| js/strsearch | ours | 1161 | 1251 | 285 | 29 | 75 | 74 | 775 | 557 | 198 | 157 | 4560 | 619936 |
| js/strsearch | ours-pgo | 1087 | 1237 | 66 | 31 | 76 | 77 | 717 | 520 | 184 | 162 | 4158 | 619784 |
| js/strsearch | ours-wasm | 1161 | 1251 |  |  |  |  |  |  | 1138 |  | 3549 | 448699 |
| js/strsearch | ours-pgo-wasm | 1087 | 1237 |  |  |  |  |  |  | 1188 |  | 3512 | 457499 |
| js/props | ours | 1169 | 1431 | 61 | 31 | 77 | 75 | 744 | 551 | 200 | 155 | 4495 | 618632 |
| js/props | ours-pgo | 1100 | 1193 | 65 | 30 | 74 | 75 | 764 | 530 | 177 | 159 | 4168 | 618456 |
| js/props | ours-wasm | 1169 | 1431 |  |  |  |  |  |  | 1112 |  | 3713 | 447817 |
| js/props | ours-pgo-wasm | 1100 | 1193 |  |  |  |  |  |  | 1429 |  | 3723 | 457450 |
| js/sched | ours | 1190 | 2100 | 120 | 57 | 137 | 135 | 1334 | 899 | 366 | 275 | 6613 | 972416 |
| js/sched | ours-pgo | 1631 | 2163 | 125 | 59 | 140 | 141 | 1375 | 985 | 365 | 284 | 7267 | 972432 |
| js/sched | ours-wasm | 1190 | 2100 |  |  |  |  |  |  | 2125 |  | 5415 | 710549 |
| js/sched | ours-pgo-wasm | 1631 | 2163 |  |  |  |  |  |  | 2138 |  | 5931 | 719683 |
| js/nbody | ours | 1266 | 1327 | 71 | 37 | 78 | 81 | 813 | 596 | 195 | 170 | 4634 | 684672 |
| js/nbody | ours-pgo | 1710 | 1504 | 85 | 42 | 92 | 94 | 922 | 872 | 266 | 189 | 5775 | 750208 |
| js/nbody | ours-wasm | 1266 | 1327 |  |  |  |  |  |  | 1288 |  | 3881 | 486908 |
| js/nbody | ours-pgo-wasm | 1710 | 1504 |  |  |  |  |  |  | 2131 |  | 5345 | 840405 |
| js/arrays | ours | 1172 | 1203 | 61 | 32 | 77 | 75 | 727 | 498 | 190 | 154 | 4188 | 618592 |
| js/arrays | ours-pgo | 1095 | 1182 | 63 | 30 | 74 | 75 | 723 | 505 | 195 | 156 | 4097 | 618416 |
| js/arrays | ours-wasm | 1172 | 1203 |  |  |  |  |  |  | 1403 |  | 3777 | 439399 |
| js/arrays | ours-pgo-wasm | 1095 | 1182 |  |  |  |  |  |  | 1096 |  | 3373 | 445154 |
| js/startup | ours | 1048 | 1112 | 61 | 28 | 69 | 69 | 903 | 521 | 182 | 150 | 4142 | 617400 |
| js/startup | ours-pgo | 1055 | 1123 | 54 | 28 | 69 | 70 | 642 | 478 | 166 | 149 | 3833 | 617400 |
| js/startup | ours-wasm | 1048 | 1112 |  |  |  |  |  |  | 1100 |  | 3261 | 428270 |
| js/startup | ours-pgo-wasm | 1055 | 1123 |  |  |  |  |  |  | 1016 |  | 3194 | 428270 |
