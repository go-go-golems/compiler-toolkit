# Benchmarks: js017a-before-k

- **Run:** 2026-12-11 00:33 UTC, commit 3b0b671; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.18 10.38 8.48 → 10.44 9.98 8.84.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3792 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 369 | 175 | 175~ | 326 |
| js/loop | 484 | 176 | 175 | 288 |
| js/gcd | 575 | 540 | 341 | 606 |
| js/collatz | 277 | 576 | 223 | 748 |
| js/primes | 1039 | 1063 | 1032 | 1087 |
| js/mandel | 49.2 | 17.9 | 17.3 | 60.2 |
| js/series | 55.0 | 23.0 | 22.5 | 58.4 |
| js/strbuild | 124 | 578 | 436 | 737 |
| js/numstr | 817 | 1244 | 1061 | 1364 |
| js/closures | 74.7 | 249 | 180 | 430 |
| js/trycatch | 1786 | 43.4 | 43.1 | 103 |
| js/strsearch | 311 | 521 | 611 | 387 |
| js/props | 315 | 7320 | 7674 | 9450 |
| js/sched | 296 | 6803 | 4829 | 6874~ |
| js/nbody | 333 | 9774 | 3694 | 9495 |
| js/arrays | 362 | 2205 | 881 | 2200 |
| js/startup | 30.3 | 3.28~ | 2.55 | 38.3 |
| js/richards | 186 | 1770 | 1404 | 1759 |
| js/deltablue | 214 | 3756 | 3036 | 4165 |
| js/navier-stokes | 204 | 1468 | 383 | 1771~ |
| js/splay | 558 | 1050~ | 1062~ | 1243 |
| js/crypto | 222 | 1567 | 605 | 1880 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 338 | 172 | 173 | 286 |
| js/loop | 451 | 173 | 173 | 248 |
| js/gcd | 543 | 537 | 338 | 569 |
| js/collatz | 246 | 573 | 220 | 709 |
| js/primes | 1006 | 1060 | 1029 | 1050 |
| js/mandel | 18.1 | 14.6 | 14.7 | 23.1 |
| js/series | 24.6 | 19.7 | 19.9 | 21.3 |
| js/strbuild | 90.1 | 575 | 433 | 696 |
| js/numstr | 779 | 1240 | 1059 | 1323 |
| js/closures | 42.2 | 246 | 178 | 390 |
| js/trycatch | 1754 | 40.2 | 40.5 | 60.3 |
| js/strsearch | 278 | 518 | 608 | 346 |
| js/props | 283 | 7316 | 7672 | 9409 |
| js/sched | 263 | 6800 | 4827 | 6833 |
| js/nbody | 298 | 9771 | 3691 | 9456 |
| js/arrays | 330 | 2202 | 879 | 2159 |
| js/richards | 151 | 1767 | 1401 | 1720 |
| js/deltablue | 180 | 3753 | 3034 | 4124 |
| js/navier-stokes | 171 | 1465 | 380 | 1726 |
| js/splay | 479 | 1047 | 1060 | 1126 |
| js/crypto | 188 | 1564 | 602 | 1836 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.51 | 0.51 | 0.85 |
| js/loop | 0.38 | 0.38 | 0.55 |
| js/gcd | 0.99 | 0.62 | 1.05 |
| js/collatz | 2.33 | 0.90 | 2.89 |
| js/primes | 1.05 | 1.02 | 1.04 |
| js/mandel | 0.81 | 0.81 | 1.28 |
| js/series | 0.80 | 0.81 | 0.86 |
| js/strbuild | 6.38 | 4.81 | 7.73 |
| js/numstr | 1.59 | 1.36 | 1.70 |
| js/closures | 5.82 | 4.20 | 9.23 |
| js/trycatch | 0.02 | 0.02 | 0.03 |
| js/strsearch | 1.86 | 2.19 | 1.25 |
| js/props | 25.83 | 27.09 | 33.22 |
| js/sched | 25.84 | 18.34 | 25.96 |
| js/nbody | 32.74 | 12.37 | 31.69 |
| js/arrays | 6.68 | 2.67 | 6.55 |
| **geometric mean (kernels)** | **2.069** | **1.590** | **2.433** |
| js/richards | 11.69 | 9.27 | 11.38 |
| js/deltablue | 20.84 | 16.85 | 22.90 |
| js/navier-stokes | 8.55 | 2.22 | 10.08 |
| js/splay | 2.19 | 2.21 | 2.35 |
| js/crypto | 8.34 | 3.21 | 9.79 |
| **geometric mean (programs)** | **8.239** | **4.767** | **9.041** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 2078 | 1883 | 108 | 33 | 123 | 99 | 17 | 1009 | 1000 | 264 | 183 | 6799 | 547056 |
| js/fib | ours-pgo | 1846 | 1896 | 97 | 41 | 119 | 93 | 16 | 930 | 730 | 211 | 176 | 6155 | 538192 |
| js/fib | ours-wasm | 2078 | 1883 |  |  |  |  |  |  |  | 1602 |  | 5563 | 429514 |
| js/loop | ours | 1993 | 2501 | 93 | 61 | 115 | 97 | 13 | 983 | 1007 | 277 | 188 | 7329 | 542696 |
| js/loop | ours-pgo | 1857 | 1749 | 108 | 55 | 109 | 110 | 17 | 1097 | 788 | 218 | 174 | 6280 | 537936 |
| js/loop | ours-wasm | 1993 | 2501 |  |  |  |  |  |  |  | 2195 |  | 6689 | 428673 |
| js/gcd | ours | 1890 | 1843 | 108 | 42 | 128 | 117 | 14 | 948 | 751 | 199 | 187 | 6226 | 551224 |
| js/gcd | ours-pgo | 1682 | 2314 | 98 | 50 | 86 | 102 | 19 | 1052 | 770 | 226 | 179 | 6577 | 542360 |
| js/gcd | ours-wasm | 1890 | 1843 |  |  |  |  |  |  |  | 1457 |  | 5190 | 430254 |
| js/collatz | ours | 1631 | 1821 | 121 | 54 | 113 | 120 | 23 | 1038 | 822 | 222 | 201 | 6164 | 551360 |
| js/collatz | ours-pgo | 2283 | 1826 | 90 | 38 | 113 | 106 | 18 | 1152 | 842 | 224 | 186 | 6877 | 546600 |
| js/collatz | ours-wasm | 1631 | 1821 |  |  |  |  |  |  |  | 1932 |  | 5384 | 432057 |
| js/primes | ours | 1806 | 1829 | 83 | 37 | 103 | 100 | 13 | 847 | 712 | 196 | 187 | 5910 | 551360 |
| js/primes | ours-pgo | 1770 | 2154 | 77 | 63 | 113 | 116 | 13 | 1150 | 987 | 257 | 198 | 6897 | 546600 |
| js/primes | ours-wasm | 1806 | 1829 |  |  |  |  |  |  |  | 1558 |  | 5193 | 431760 |
| js/mandel | ours | 2059 | 2224 | 96 | 59 | 100 | 98 | 10 | 1155 | 918 | 282 | 223 | 7224 | 551224 |
| js/mandel | ours-pgo | 2232 | 2107 | 117 | 41 | 140 | 118 | 21 | 1131 | 911 | 231 | 198 | 7246 | 538264 |
| js/mandel | ours-wasm | 2059 | 2224 |  |  |  |  |  |  |  | 2537 |  | 6820 | 430346 |
| js/series | ours | 2137 | 2288 | 120 | 57 | 105 | 91 | 12 | 1229 | 1205 | 384 | 210 | 7837 | 551032 |
| js/series | ours-pgo | 2680 | 2172 | 84 | 58 | 101 | 111 | 11 | 1164 | 877 | 246 | 195 | 7699 | 542168 |
| js/series | ours-wasm | 2137 | 2288 |  |  |  |  |  |  |  | 1878 |  | 6303 | 430560 |
| js/strbuild | ours | 1949 | 2275 | 116 | 71 | 137 | 146 | 17 | 1181 | 849 | 262 | 224 | 7226 | 555888 |
| js/strbuild | ours-pgo | 2040 | 1982 | 119 | 71 | 138 | 141 | 23 | 1330 | 998 | 251 | 198 | 7290 | 559984 |
| js/strbuild | ours-wasm | 1949 | 2275 |  |  |  |  |  |  |  | 1855 |  | 6079 | 435841 |
| js/numstr | ours | 2556 | 2158 | 115 | 57 | 116 | 132 | 20 | 1227 | 963 | 255 | 205 | 7801 | 560024 |
| js/numstr | ours-pgo | 2030 | 2272 | 102 | 45 | 126 | 125 | 15 | 1153 | 893 | 218 | 219 | 7198 | 564120 |
| js/numstr | ours-wasm | 2556 | 2158 |  |  |  |  |  |  |  | 1941 |  | 6655 | 437477 |
| js/closures | ours | 2579 | 2096 | 86 | 65 | 107 | 92 | 15 | 1030 | 776 | 215 | 190 | 7250 | 556096 |
| js/closures | ours-pgo | 1955 | 1881 | 83 | 69 | 129 | 120 | 19 | 1012 | 858 | 214 | 193 | 6531 | 551400 |
| js/closures | ours-wasm | 2579 | 2096 |  |  |  |  |  |  |  | 1603 |  | 6278 | 434414 |
| js/trycatch | ours | 2000 | 1700 | 89 | 52 | 101 | 94 | 11 | 965 | 840 | 236 | 190 | 6279 | 555648 |
| js/trycatch | ours-pgo | 1752 | 2435 | 107 | 65 | 124 | 128 | 16 | 1200 | 799 | 227 | 195 | 7046 | 555648 |
| js/trycatch | ours-wasm | 2000 | 1700 |  |  |  |  |  |  |  | 1482 |  | 5182 | 434690 |
| js/strsearch | ours | 1853 | 2094 | 103 | 35 | 120 | 117 | 16 | 2039 | 1042 | 296 | 204 | 7918 | 573792 |
| js/strsearch | ours-pgo | 1984 | 2360 | 137 | 49 | 139 | 119 | 15 | 1365 | 1098 | 284 | 232 | 7781 | 585928 |
| js/strsearch | ours-wasm | 1853 | 2094 |  |  |  |  |  |  |  | 2038 |  | 5985 | 448699 |
| js/props | ours | 2009 | 2348 | 120 | 52 | 122 | 111 | 18 | 1153 | 918 | 235 | 198 | 7283 | 568368 |
| js/props | ours-pgo | 2537 | 2003 | 76 | 61 | 105 | 101 | 10 | 1132 | 1051 | 279 | 215 | 7569 | 580504 |
| js/props | ours-wasm | 2009 | 2348 |  |  |  |  |  |  |  | 1906 |  | 6264 | 447817 |
| js/sched | ours | 1818 | 3259 | 250 | 90 | 210 | 190 | 30 | 2814 | 1884 | 495 | 370 | 11408 | 938560 |
| js/sched | ours-pgo | 2183 | 3360 | 195 | 84 | 184 | 181 | 29 | 2045 | 1838 | 473 | 408 | 10982 | 959032 |
| js/sched | ours-wasm | 1818 | 3259 |  |  |  |  |  |  |  | 3572 |  | 8648 | 710549 |
| js/nbody | ours | 1982 | 2522 | 131 | 61 | 137 | 115 | 12 | 1134 | 1194 | 292 | 257 | 7837 | 622128 |
| js/nbody | ours-pgo | 2351 | 2860 | 158 | 63 | 133 | 158 | 19 | 2251 | 1720 | 331 | 245 | 10289 | 691760 |
| js/nbody | ours-wasm | 1982 | 2522 |  |  |  |  |  |  |  | 1959 |  | 6463 | 486908 |
| js/arrays | ours | 2133 | 1754 | 117 | 65 | 121 | 116 | 16 | 1150 | 807 | 192 | 193 | 6663 | 564232 |
| js/arrays | ours-pgo | 1776 | 2137 | 111 | 62 | 119 | 128 | 12 | 1076 | 1027 | 252 | 212 | 6910 | 568176 |
| js/arrays | ours-wasm | 2133 | 1754 |  |  |  |  |  |  |  | 1756 |  | 5643 | 439399 |
| js/startup | ours | 1937 | 1709 | 127 | 40 | 158 | 134 | 19 | 1140 | 794 | 201 | 199 | 6457 | 542592 |
| js/startup | ours-pgo | 1617 | 1904 | 89 | 32 | 100 | 90 | 9 | 826 | 890 | 244 | 195 | 5996 | 542592 |
| js/startup | ours-wasm | 1937 | 1709 |  |  |  |  |  |  |  | 1760 |  | 5406 | 428270 |
| js/richards | ours | 2504 | 4334 | 251 | 108 | 266 | 276 | 23 | 2841 | 2301 | 569 | 422 | 13897 | 1073000 |
| js/richards | ours-pgo | 2595 | 4652 | 289 | 125 | 247 | 258 | 26 | 3604 | 2568 | 604 | 417 | 15384 | 1110080 |
| js/richards | ours-wasm | 2504 | 4334 |  |  |  |  |  |  |  | 4097 |  | 10935 | 814477 |
| js/deltablue | ours | 3481 | 5138 | 403 | 152 | 372 | 365 | 45 | 3392 | 3200 | 717 | 496 | 17763 | 1245144 |
| js/deltablue | ours-pgo | 3707 | 4811 | 467 | 161 | 355 | 298 | 35 | 3418 | 3622 | 737 | 661 | 18272 | 1388720 |
| js/deltablue | ours-wasm | 3481 | 5138 |  |  |  |  |  |  |  | 5314 |  | 13933 | 944917 |
| js/navier-stokes | ours | 2268 | 4036 | 217 | 129 | 222 | 192 | 31 | 1943 | 2133 | 473 | 460 | 12103 | 1051712 |
| js/navier-stokes | ours-pgo | 2621 | 4405 | 266 | 112 | 222 | 269 | 22 | 2321 | 2738 | 529 | 573 | 14078 | 1174808 |
| js/navier-stokes | ours-wasm | 2268 | 4036 |  |  |  |  |  |  |  | 3749 |  | 10052 | 797255 |
| js/splay | ours | 1956 | 1896 | 96 | 46 | 113 | 109 | 17 | 1092 | 1097 | 258 | 254 | 6933 | 711632 |
| js/splay | ours-pgo | 2899 | 2648 | 179 | 71 | 163 | 171 | 15 | 1587 | 1945 | 389 | 319 | 10388 | 875680 |
| js/splay | ours-wasm | 1956 | 1896 |  |  |  |  |  |  |  | 2052 |  | 5903 | 552638 |
| js/crypto | ours | 5563 | 6406 | 1468 | 137 | 341 | 307 | 30 | 4708 | 21379 | 1484 | 1554 | 43378 | 3521928 |
| js/crypto | ours-pgo | 6462 | 5837 | 1229 | 139 | 306 | 298 | 23 | 4249 | 11522 | 2191 | 1368 | 33624 | 3399264 |
| js/crypto | ours-wasm | 5563 | 6406 |  |  |  |  |  |  |  | 12736 |  | 24705 | 1891820 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1720 |
| js/deltablue | ours-wasm | 72 | 4124 |
| js/navier-stokes | ours-wasm | 1142 | 1726 |
| js/splay | ours-wasm | 12 | 1126 |
| js/crypto | ours-wasm | 0 | 1836 |
