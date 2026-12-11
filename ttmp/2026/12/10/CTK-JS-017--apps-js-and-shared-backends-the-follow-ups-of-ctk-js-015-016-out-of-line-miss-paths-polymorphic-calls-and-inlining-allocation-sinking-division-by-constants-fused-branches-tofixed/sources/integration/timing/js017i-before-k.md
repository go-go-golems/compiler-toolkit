# Benchmarks: js017i-before-k

- **Run:** 2026-12-11 20:05 UTC, commit 80a7cd2; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 13.79 14.03 8.58 → 9.13 10.11 9.08.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3792 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 370 | 175 | 175 | 330 | 327 |
| js/loop | 485 | 176 | 175 | 287 | 283 |
| js/gcd | 577 | 538 | 341 | 609 | 427 |
| js/collatz | 281 | 577 | 223 | 749 | 490 |
| js/primes | 1038 | 1063 | 1032 | 1090 | 1090 |
| js/mandel | 50.1~ | 18.2 | 17.3 | 62.8~ | 63.2~ |
| js/series | 57.4~ | 23.3 | 22.6 | 59.3~ | 62.4~ |
| js/strbuild | 123 | 578 | 441 | 745 | 599 |
| js/numstr | 820 | 1245 | 1099 | 1377~ | 1155 |
| js/closures | 75.7~ | 249 | 180 | 430 | 290 |
| js/trycatch | 1786 | 44.4 | 43.2 | 101 | 101~ |
| js/strsearch | 309 | 523 | 604 | 393 | 379 |
| js/props | 316 | 7582 | 7672 | 9395 | 7235 |
| js/sched | 295 | 6810 | 4824 | 6885 | 4315 |
| js/nbody | 335 | 9768 | 3693 | 9708 | 2135 |
| js/arrays | 365 | 2203 | 877 | 2197 | 820~ |
| js/startup | 32.0~ | 3.67~ | 2.60 | 39.3~ | 39.8~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 338 | 171 | 173 | 286 | 286 |
| js/loop | 451 | 173 | 173 | 247 | 245 |
| js/gcd | 544 | 534 | 339 | 570 | 387 |
| js/collatz | 246 | 573 | 220 | 710 | 451 |
| js/primes | 1005 | 1059 | 1029 | 1051 | 1047 |
| js/mandel | 18.2 | 14.5 | 14.7 | 23.3 | 23.6 |
| js/series | 24.8 | 19.6 | 20.0 | 21.6 | 22.5 |
| js/strbuild | 90.4 | 574 | 438 | 704 | 557 |
| js/numstr | 780 | 1241 | 1096 | 1337 | 1113 |
| js/closures | 42.5 | 245 | 177 | 390 | 247 |
| js/trycatch | 1754 | 40.7 | 40.6 | 61.0 | 59.0 |
| js/strsearch | 277 | 519 | 601 | 348 | 338 |
| js/props | 284 | 7578 | 7669 | 9354 | 7194 |
| js/sched | 262 | 6807 | 4821 | 6847 | 4276 |
| js/nbody | 299 | 9764 | 3690 | 9668 | 2087 |
| js/arrays | 332 | 2200 | 875 | 2157 | 781 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.51 | 0.51 | 0.84 | 0.84 |
| js/loop | 0.38 | 0.38 | 0.55 | 0.54 |
| js/gcd | 0.98 | 0.62 | 1.05 | 0.71 |
| js/collatz | 2.33 | 0.89 | 2.89 | 1.83 |
| js/primes | 1.05 | 1.02 | 1.04 | 1.04 |
| js/mandel | 0.79 | 0.81 | 1.28 | 1.30 |
| js/series | 0.79 | 0.80 | 0.87 | 0.91 |
| js/strbuild | 6.35 | 4.85 | 7.78 | 6.16 |
| js/numstr | 1.59 | 1.41 | 1.71 | 1.43 |
| js/closures | 5.77 | 4.17 | 9.17 | 5.80 |
| js/trycatch | 0.02 | 0.02 | 0.03 | 0.03 |
| js/strsearch | 1.87 | 2.17 | 1.26 | 1.22 |
| js/props | 26.71 | 27.03 | 32.97 | 25.35 |
| js/sched | 25.98 | 18.40 | 26.13 | 16.32 |
| js/nbody | 32.71 | 12.36 | 32.38 | 6.99 |
| js/arrays | 6.63 | 2.64 | 6.51 | 2.36 |
| **geometric mean (kernels)** | **2.068** | **1.590** | **2.440** | **1.783** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 4356 | 3645 | 257 | 93 | 363 | 255 | 49 | 2179 | 1653 | 426 | 219 | 13495 | 547056 |
| js/fib | ours-pgo | 2964 | 3765 | 269 | 54 | 187 | 214 | 30 | 1823 | 1428 | 384 | 253 | 11369 | 538192 |
| js/fib | ours-wasm | 4356 | 3645 |  |  |  |  |  |  |  | 3195 |  | 11196 | 429514 |
| js/fib | ours-pgo-wasm | 2964 | 3765 |  |  |  |  |  |  |  | 3622 |  | 10350 | 425513 |
| js/loop | ours | 3249 | 3271 | 197 | 51 | 171 | 209 | 49 | 2255 | 1491 | 442 | 268 | 11652 | 542696 |
| js/loop | ours-pgo | 2944 | 3181 | 149 | 59 | 216 | 161 | 23 | 2062 | 1455 | 436 | 243 | 10930 | 537936 |
| js/loop | ours-wasm | 3249 | 3271 |  |  |  |  |  |  |  | 3427 |  | 9947 | 428673 |
| js/loop | ours-pgo-wasm | 2944 | 3181 |  |  |  |  |  |  |  | 3185 |  | 9311 | 424672 |
| js/gcd | ours | 4846 | 3754 | 151 | 114 | 245 | 217 | 30 | 2252 | 1560 | 437 | 332 | 13937 | 551224 |
| js/gcd | ours-pgo | 3072 | 3610 | 187 | 97 | 212 | 216 | 29 | 1895 | 1364 | 368 | 227 | 11276 | 542360 |
| js/gcd | ours-wasm | 4846 | 3754 |  |  |  |  |  |  |  | 3301 |  | 11901 | 430254 |
| js/gcd | ours-pgo-wasm | 3072 | 3610 |  |  |  |  |  |  |  | 3017 |  | 9699 | 427080 |
| js/collatz | ours | 3679 | 3759 | 208 | 79 | 267 | 247 | 35 | 1834 | 1882 | 549 | 310 | 12850 | 551360 |
| js/collatz | ours-pgo | 3456 | 3276 | 175 | 108 | 175 | 198 | 28 | 2077 | 2132 | 538 | 344 | 12507 | 546600 |
| js/collatz | ours-wasm | 3679 | 3759 |  |  |  |  |  |  |  | 3949 |  | 11387 | 432057 |
| js/collatz | ours-pgo-wasm | 3456 | 3276 |  |  |  |  |  |  |  | 3627 |  | 10358 | 431428 |
| js/primes | ours | 3161 | 3556 | 177 | 92 | 226 | 214 | 32 | 2633 | 1737 | 444 | 251 | 12522 | 551360 |
| js/primes | ours-pgo | 4081 | 3872 | 164 | 53 | 185 | 155 | 30 | 2104 | 1477 | 417 | 271 | 12809 | 546600 |
| js/primes | ours-wasm | 3161 | 3556 |  |  |  |  |  |  |  | 5004 |  | 11721 | 431760 |
| js/primes | ours-pgo-wasm | 4081 | 3872 |  |  |  |  |  |  |  | 3091 |  | 11045 | 429954 |
| js/mandel | ours | 3121 | 3476 | 144 | 120 | 224 | 255 | 40 | 1810 | 1320 | 351 | 313 | 11174 | 551224 |
| js/mandel | ours-pgo | 3404 | 3291 | 178 | 101 | 186 | 150 | 18 | 1711 | 1578 | 448 | 238 | 11303 | 538264 |
| js/mandel | ours-wasm | 3121 | 3476 |  |  |  |  |  |  |  | 4263 |  | 10860 | 430346 |
| js/mandel | ours-pgo-wasm | 3404 | 3291 |  |  |  |  |  |  |  | 3101 |  | 9795 | 426678 |
| js/series | ours | 3315 | 3494 | 181 | 69 | 169 | 211 | 33 | 2066 | 1534 | 470 | 231 | 11773 | 551032 |
| js/series | ours-pgo | 3148 | 2400 | 150 | 61 | 156 | 163 | 16 | 1401 | 1106 | 314 | 213 | 9128 | 542168 |
| js/series | ours-wasm | 3315 | 3494 |  |  |  |  |  |  |  | 2704 |  | 9512 | 430560 |
| js/series | ours-pgo-wasm | 3148 | 2400 |  |  |  |  |  |  |  | 2172 |  | 7720 | 427684 |
| js/strbuild | ours | 2191 | 1950 | 109 | 40 | 128 | 116 | 16 | 1118 | 922 | 237 | 203 | 7031 | 555888 |
| js/strbuild | ours-pgo | 2338 | 1978 | 128 | 59 | 157 | 118 | 16 | 1330 | 979 | 263 | 213 | 7577 | 559984 |
| js/strbuild | ours-wasm | 2191 | 1950 |  |  |  |  |  |  |  | 2322 |  | 6463 | 435841 |
| js/strbuild | ours-pgo-wasm | 2338 | 1978 |  |  |  |  |  |  |  | 2229 |  | 6545 | 438752 |
| js/numstr | ours | 2088 | 2272 | 118 | 54 | 154 | 128 | 15 | 1219 | 1245 | 325 | 206 | 7824 | 560024 |
| js/numstr | ours-pgo | 2118 | 2249 | 139 | 61 | 130 | 114 | 14 | 1495 | 1109 | 287 | 237 | 7952 | 564120 |
| js/numstr | ours-wasm | 2088 | 2272 |  |  |  |  |  |  |  | 2512 |  | 6872 | 437477 |
| js/numstr | ours-pgo-wasm | 2118 | 2249 |  |  |  |  |  |  |  | 2694 |  | 7061 | 444593 |
| js/closures | ours | 1978 | 2367 | 114 | 68 | 149 | 120 | 19 | 1353 | 986 | 257 | 201 | 7611 | 556096 |
| js/closures | ours-pgo | 2523 | 2404 | 112 | 79 | 131 | 145 | 14 | 1273 | 977 | 259 | 210 | 8127 | 551400 |
| js/closures | ours-wasm | 1978 | 2367 |  |  |  |  |  |  |  | 2616 |  | 6960 | 434414 |
| js/closures | ours-pgo-wasm | 2523 | 2404 |  |  |  |  |  |  |  | 1890 |  | 6817 | 433397 |
| js/trycatch | ours | 2176 | 2121 | 157 | 66 | 135 | 149 | 17 | 1384 | 1202 | 380 | 240 | 8026 | 555648 |
| js/trycatch | ours-pgo | 2694 | 2436 | 138 | 81 | 140 | 157 | 27 | 1556 | 1132 | 332 | 262 | 8956 | 555648 |
| js/trycatch | ours-wasm | 2176 | 2121 |  |  |  |  |  |  |  | 2952 |  | 7248 | 434690 |
| js/trycatch | ours-pgo-wasm | 2694 | 2436 |  |  |  |  |  |  |  | 1933 |  | 7063 | 434616 |
| js/strsearch | ours | 2146 | 2479 | 126 | 73 | 142 | 138 | 13 | 1565 | 1155 | 317 | 246 | 8399 | 573792 |
| js/strsearch | ours-pgo | 2289 | 2445 | 135 | 58 | 124 | 132 | 15 | 1314 | 1012 | 290 | 213 | 8025 | 585928 |
| js/strsearch | ours-wasm | 2146 | 2479 |  |  |  |  |  |  |  | 2936 |  | 7561 | 448699 |
| js/strsearch | ours-pgo-wasm | 2289 | 2445 |  |  |  |  |  |  |  | 2032 |  | 6766 | 457499 |
| js/props | ours | 2143 | 2459 | 157 | 57 | 157 | 153 | 14 | 1838 | 1204 | 302 | 214 | 8697 | 568368 |
| js/props | ours-pgo | 2160 | 2178 | 157 | 68 | 151 | 157 | 18 | 1393 | 1026 | 276 | 270 | 7854 | 580504 |
| js/props | ours-wasm | 2143 | 2459 |  |  |  |  |  |  |  | 2452 |  | 7054 | 447817 |
| js/props | ours-pgo-wasm | 2160 | 2178 |  |  |  |  |  |  |  | 2632 |  | 6970 | 457450 |
| js/sched | ours | 2978 | 5201 | 342 | 134 | 352 | 359 | 49 | 3877 | 2537 | 616 | 386 | 16830 | 938560 |
| js/sched | ours-pgo | 2422 | 4648 | 254 | 121 | 295 | 299 | 39 | 2550 | 2239 | 559 | 443 | 13870 | 959032 |
| js/sched | ours-wasm | 2978 | 5201 |  |  |  |  |  |  |  | 5096 |  | 13275 | 710549 |
| js/sched | ours-pgo-wasm | 2422 | 4648 |  |  |  |  |  |  |  | 4655 |  | 11725 | 719683 |
| js/nbody | ours | 2328 | 2550 | 169 | 67 | 690 | 135 | 109 | 1469 | 1459 | 326 | 244 | 9546 | 622128 |
| js/nbody | ours-pgo | 2474 | 2546 | 188 | 78 | 178 | 148 | 17 | 1707 | 1635 | 301 | 255 | 9526 | 691760 |
| js/nbody | ours-wasm | 2328 | 2550 |  |  |  |  |  |  |  | 2484 |  | 7362 | 486908 |
| js/nbody | ours-pgo-wasm | 2474 | 2546 |  |  |  |  |  |  |  | 3560 |  | 8580 | 840405 |
| js/arrays | ours | 3001 | 1967 | 114 | 68 | 138 | 144 | 29 | 1395 | 927 | 267 | 207 | 8254 | 564232 |
| js/arrays | ours-pgo | 2344 | 2693 | 158 | 99 | 182 | 150 | 32 | 1402 | 1108 | 315 | 229 | 8711 | 568176 |
| js/arrays | ours-wasm | 3001 | 1967 |  |  |  |  |  |  |  | 1998 |  | 6965 | 439399 |
| js/arrays | ours-pgo-wasm | 2344 | 2693 |  |  |  |  |  |  |  | 2766 |  | 7802 | 445154 |
| js/startup | ours | 2390 | 2314 | 157 | 59 | 137 | 123 | 12 | 1282 | 1464 | 304 | 226 | 8470 | 542592 |
| js/startup | ours-pgo | 2181 | 2187 | 112 | 66 | 121 | 115 | 19 | 1366 | 1148 | 289 | 221 | 7823 | 542592 |
| js/startup | ours-wasm | 2390 | 2314 |  |  |  |  |  |  |  | 1944 |  | 6649 | 428270 |
| js/startup | ours-pgo-wasm | 2181 | 2187 |  |  |  |  |  |  |  | 1835 |  | 6202 | 428270 |
