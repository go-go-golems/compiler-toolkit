# Benchmarks: js018i-after-k

- **Run:** 2026-12-12 00:53 UTC, commit ff1540c+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.81 10.45 7.67 → 10.28 10.35 7.74.
- **Timing:** tools/uu/timed.sh, CPUs 11, 15 (each workload on one; its cells' `cpu` in the JSON); clock 3783–3793 MHz over the rounds; other reserved CPUs at most 67.9 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/arrays | 360 | 2029 | 803 | 2186 | 711 |
| js/startup | 30.7~ | 3.23~ | 2.56~ | 37.5~ | 37.7~ |
| js/closures | 73.7 | 226 | 125 | 422 | 240~ |
| js/collatz | 275 | 570 | 270 | 745 | 259 |
| js/fib | 372 | 196 | 196 | 333 | 332 |
| js/gcd | 576 | 515 | 342 | 603 | 446 |
| js/loop | 483 | 176 | 175 | 282 | 282 |
| js/mandel | 48.0~ | 17.8 | 17.6~ | 61.5 | 60.0~ |
| js/nbody | 328 | 8994 | 1748 | 9473 | 1879 |
| js/numstr | 813 | 1102 | 930 | 1387 | 1216 |
| js/primes | 1035 | 1048 | 1019 | 1087 | 1075 |
| js/props | 314 | 7088 | 3739 | 7978 | 6309 |
| js/sched | 294 | 6326 | 789 | 6936~ | 1302 |
| js/series | 56.7 | 23.0 | 23.0~ | 59.1 | 60.6 |
| js/strbuild | 121 | 538 | 395 | 741 | 547 |
| js/strsearch | 307 | 490 | 514 | 379 | 378 |
| js/trycatch | 1785 | 42.4 | 44.4 | 98.3 | 97.8 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/arrays | 329 | 2026 | 800 | 2148 | 671 |
| js/closures | 41.8 | 223 | 123 | 380 | 201 |
| js/collatz | 245 | 567 | 267 | 707 | 223 |
| js/fib | 338 | 193 | 193 | 287 | 287 |
| js/gcd | 544 | 512 | 339 | 565 | 407 |
| js/loop | 451 | 173 | 173 | 244 | 242 |
| js/mandel | 17.6 | 14.6 | 15.0 | 22.9 | 23.7 |
| js/nbody | 298 | 8991 | 1746 | 9432 | 1840 |
| js/numstr | 775 | 1098 | 927 | 1348 | 1177 |
| js/primes | 1005 | 1045 | 1016 | 1050 | 1038 |
| js/props | 284 | 7085 | 3737 | 7939 | 6263 |
| js/sched | 264 | 6323 | 786 | 6896 | 1263 |
| js/series | 24.8 | 19.8 | 20.5 | 21.3 | 23.5 |
| js/strbuild | 89.5 | 535 | 392 | 703 | 504 |
| js/strsearch | 276 | 487 | 512 | 341 | 338 |
| js/trycatch | 1756 | 39.2 | 41.9 | 58.9 | 56.5 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/arrays | 6.16 | 2.44 | 6.54 | 2.04 |
| js/closures | 5.33 | 2.94 | 9.10 | 4.81 |
| js/collatz | 2.31 | 1.09 | 2.88 | 0.91 |
| js/fib | 0.57 | 0.57 | 0.85 | 0.85 |
| js/gcd | 0.94 | 0.62 | 1.04 | 0.75 |
| js/loop | 0.38 | 0.38 | 0.54 | 0.54 |
| js/mandel | 0.83 | 0.85 | 1.30 | 1.34 |
| js/nbody | 30.12 | 5.85 | 31.60 | 6.16 |
| js/numstr | 1.42 | 1.20 | 1.74 | 1.52 |
| js/primes | 1.04 | 1.01 | 1.04 | 1.03 |
| js/props | 24.96 | 13.16 | 27.97 | 22.06 |
| js/sched | 23.98 | 2.98 | 26.16 | 4.79 |
| js/series | 0.80 | 0.83 | 0.86 | 0.95 |
| js/strbuild | 5.98 | 4.38 | 7.85 | 5.63 |
| js/strsearch | 1.76 | 1.85 | 1.23 | 1.22 |
| js/trycatch | 0.02 | 0.02 | 0.03 | 0.03 |
| **geometric mean (kernels)** | **1.998** | **1.260** | **2.404** | **1.527** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/arrays | ours | 1830 | 1189 | 88 | 31 | 115 | 75 | 15 | 774 | 733 | 189 | 160 | 5231 | 523352 |
| js/arrays | ours-pgo | 1582 | 1224 | 59 | 40 | 103 | 80 | 15 | 701 | 615 | 177 | 161 | 4790 | 527296 |
| js/arrays | ours-wasm | 1830 | 1189 |  |  |  |  |  |  |  | 1242 |  | 4260 | 416729 |
| js/arrays | ours-pgo-wasm | 1340 | 1086 |  |  |  |  |  |  |  | 1330 |  | 3755 | 423134 |
| js/startup | ours | 2089 | 1343 | 78 | 80 | 322 | 122 | 23 | 900 | 789 | 210 | 156 | 6151 | 501712 |
| js/startup | ours-pgo | 1609 | 1229 | 78 | 43 | 94 | 91 | 13 | 870 | 692 | 198 | 160 | 5109 | 501712 |
| js/startup | ours-wasm | 2089 | 1343 |  |  |  |  |  |  |  | 1362 |  | 4794 | 406014 |
| js/startup | ours-pgo-wasm | 1528 | 1151 |  |  |  |  |  |  |  | 1432 |  | 4111 | 406014 |
| js/closures | ours | 3191 | 1980 | 119 | 60 | 146 | 128 | 32 | 1670 | 1207 | 319 | 181 | 9085 | 515216 |
| js/closures | ours-pgo | 2519 | 1760 | 122 | 49 | 157 | 117 | 23 | 1389 | 1075 | 283 | 179 | 7712 | 518872 |
| js/closures | ours-wasm | 3191 | 1980 |  |  |  |  |  |  |  | 2336 |  | 7508 | 411745 |
| js/closures | ours-pgo-wasm | 2453 | 1849 |  |  |  |  |  |  |  | 1842 |  | 6143 | 411147 |
| js/collatz | ours | 1593 | 1055 | 186 | 27 | 86 | 67 | 13 | 626 | 652 | 174 | 155 | 4660 | 514576 |
| js/collatz | ours-pgo | 1360 | 968 | 72 | 40 | 80 | 68 | 12 | 639 | 595 | 157 | 158 | 4176 | 514136 |
| js/collatz | ours-wasm | 1593 | 1055 |  |  |  |  |  |  |  | 1159 |  | 3808 | 409690 |
| js/collatz | ours-pgo-wasm | 1245 | 852 |  |  |  |  |  |  |  | 921 |  | 3018 | 409087 |
| js/fib | ours | 1637 | 1047 | 75 | 37 | 85 | 66 | 12 | 647 | 737 | 237 | 150 | 4755 | 510272 |
| js/fib | ours-pgo | 1323 | 943 | 66 | 30 | 94 | 64 | 13 | 624 | 579 | 162 | 149 | 4071 | 501640 |
| js/fib | ours-wasm | 1637 | 1047 |  |  |  |  |  |  |  | 1136 |  | 3821 | 407226 |
| js/fib | ours-pgo-wasm | 1253 | 900 |  |  |  |  |  |  |  | 986 |  | 3139 | 404035 |
| js/gcd | ours | 1684 | 966 | 78 | 44 | 212 | 74 | 12 | 703 | 668 | 179 | 151 | 4796 | 510344 |
| js/gcd | ours-pgo | 1291 | 915 | 62 | 33 | 75 | 68 | 12 | 602 | 552 | 163 | 163 | 3959 | 505808 |
| js/gcd | ours-wasm | 1684 | 966 |  |  |  |  |  |  |  | 1160 |  | 3810 | 408005 |
| js/gcd | ours-pgo-wasm | 1262 | 858 |  |  |  |  |  |  |  | 940 |  | 3060 | 406133 |
| js/loop | ours | 1549 | 952 | 191 | 29 | 109 | 76 | 13 | 630 | 601 | 165 | 149 | 4489 | 510008 |
| js/loop | ours-pgo | 1361 | 945 | 62 | 24 | 80 | 62 | 12 | 617 | 562 | 159 | 147 | 4061 | 501376 |
| js/loop | ours-wasm | 1549 | 952 |  |  |  |  |  |  |  | 1068 |  | 3569 | 406399 |
| js/loop | ours-pgo-wasm | 1228 | 849 |  |  |  |  |  |  |  | 926 |  | 3002 | 403193 |
| js/mandel | ours | 4349 | 2964 | 172 | 69 | 278 | 200 | 43 | 2231 | 1904 | 552 | 217 | 13045 | 510344 |
| js/mandel | ours-pgo | 3852 | 2668 | 99 | 69 | 192 | 161 | 26 | 1577 | 1293 | 365 | 220 | 10577 | 505808 |
| js/mandel | ours-wasm | 4349 | 2964 |  |  |  |  |  |  |  | 2862 |  | 10176 | 408059 |
| js/mandel | ours-pgo-wasm | 3178 | 2390 |  |  |  |  |  |  |  | 2920 |  | 8489 | 405178 |
| js/nbody | ours | 2216 | 1537 | 121 | 57 | 115 | 98 | 17 | 975 | 983 | 239 | 193 | 6595 | 573056 |
| js/nbody | ours-pgo | 2245 | 1599 | 126 | 57 | 139 | 129 | 24 | 1136 | 1254 | 279 | 222 | 7273 | 659296 |
| js/nbody | ours-wasm | 2216 | 1537 |  |  |  |  |  |  |  | 1574 |  | 5328 | 460494 |
| js/nbody | ours-pgo-wasm | 1756 | 1387 |  |  |  |  |  |  |  | 2333 |  | 5475 | 542057 |
| js/numstr | ours | 2463 | 1617 | 281 | 61 | 199 | 166 | 36 | 1458 | 1057 | 306 | 186 | 7896 | 519144 |
| js/numstr | ours-pgo | 2076 | 1967 | 124 | 59 | 135 | 119 | 31 | 1192 | 1082 | 292 | 201 | 7329 | 531512 |
| js/numstr | ours-wasm | 2463 | 1617 |  |  |  |  |  |  |  | 2022 |  | 6101 | 414702 |
| js/numstr | ours-pgo-wasm | 2631 | 1966 |  |  |  |  |  |  |  | 2111 |  | 6708 | 422412 |
| js/primes | ours | 1579 | 960 | 91 | 38 | 92 | 70 | 13 | 641 | 1046 | 306 | 184 | 5043 | 514576 |
| js/primes | ours-pgo | 2068 | 2204 | 137 | 84 | 246 | 168 | 26 | 2348 | 1394 | 410 | 222 | 9360 | 510040 |
| js/primes | ours-wasm | 1579 | 960 |  |  |  |  |  |  |  | 1544 |  | 4083 | 409429 |
| js/primes | ours-pgo-wasm | 3217 | 3184 |  |  |  |  |  |  |  | 2913 |  | 9315 | 407868 |
| js/props | ours | 2570 | 2395 | 118 | 48 | 139 | 113 | 22 | 1063 | 1044 | 287 | 175 | 8012 | 527488 |
| js/props | ours-pgo | 2017 | 1543 | 89 | 39 | 127 | 110 | 18 | 1402 | 870 | 215 | 174 | 6640 | 552128 |
| js/props | ours-wasm | 2570 | 2395 |  |  |  |  |  |  |  | 1705 |  | 6669 | 424305 |
| js/props | ours-pgo-wasm | 1481 | 1107 |  |  |  |  |  |  |  | 1225 |  | 3812 | 434334 |
| js/sched | ours | 1857 | 1881 | 132 | 68 | 177 | 153 | 26 | 1642 | 1623 | 431 | 299 | 8343 | 860816 |
| js/sched | ours-pgo | 2335 | 2546 | 153 | 104 | 228 | 222 | 33 | 1854 | 1635 | 417 | 352 | 9958 | 963208 |
| js/sched | ours-wasm | 1857 | 1881 |  |  |  |  |  |  |  | 2330 |  | 6068 | 657803 |
| js/sched | ours-pgo-wasm | 1768 | 2348 |  |  |  |  |  |  |  | 3050 |  | 7167 | 702677 |
| js/series | ours | 4072 | 3359 | 153 | 89 | 309 | 174 | 34 | 1838 | 1674 | 412 | 212 | 12388 | 510152 |
| js/series | ours-pgo | 2818 | 2407 | 152 | 68 | 254 | 167 | 26 | 1238 | 1077 | 278 | 190 | 8730 | 505616 |
| js/series | ours-wasm | 4072 | 3359 |  |  |  |  |  |  |  | 3330 |  | 10761 | 408194 |
| js/series | ours-pgo-wasm | 2372 | 1765 |  |  |  |  |  |  |  | 2486 |  | 6623 | 407309 |
| js/strbuild | ours | 2640 | 1995 | 114 | 68 | 157 | 130 | 27 | 1260 | 1248 | 337 | 190 | 8210 | 519104 |
| js/strbuild | ours-pgo | 1977 | 1590 | 74 | 74 | 134 | 104 | 17 | 1446 | 964 | 254 | 199 | 6869 | 531552 |
| js/strbuild | ours-wasm | 2640 | 1995 |  |  |  |  |  |  |  | 1707 |  | 6342 | 413337 |
| js/strbuild | ours-pgo-wasm | 2037 | 1360 |  |  |  |  |  |  |  | 1523 |  | 4920 | 418912 |
| js/strsearch | ours | 3212 | 2411 | 153 | 112 | 472 | 179 | 35 | 1560 | 1294 | 334 | 181 | 10016 | 532912 |
| js/strsearch | ours-pgo | 2500 | 2016 | 161 | 83 | 202 | 153 | 39 | 1562 | 1301 | 337 | 242 | 8655 | 540952 |
| js/strsearch | ours-wasm | 3212 | 2411 |  |  |  |  |  |  |  | 2284 |  | 7907 | 424997 |
| js/strsearch | ours-pgo-wasm | 2402 | 2041 |  |  |  |  |  |  |  | 2652 |  | 7095 | 436199 |
| js/trycatch | ours | 2902 | 2454 | 148 | 66 | 226 | 167 | 34 | 1625 | 1769 | 430 | 219 | 10105 | 514768 |
| js/trycatch | ours-pgo | 2389 | 1521 | 157 | 78 | 181 | 140 | 30 | 1865 | 1167 | 339 | 223 | 8143 | 514768 |
| js/trycatch | ours-wasm | 2902 | 2454 |  |  |  |  |  |  |  | 2503 |  | 7859 | 412128 |
| js/trycatch | ours-pgo-wasm | 2514 | 2082 |  |  |  |  |  |  |  | 2495 |  | 7091 | 412036 |
