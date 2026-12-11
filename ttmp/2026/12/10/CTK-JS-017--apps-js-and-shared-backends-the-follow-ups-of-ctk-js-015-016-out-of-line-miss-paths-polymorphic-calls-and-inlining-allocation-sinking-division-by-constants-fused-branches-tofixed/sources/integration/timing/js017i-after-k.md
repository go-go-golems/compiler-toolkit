# Benchmarks: js017i-after-k

- **Run:** 2026-12-11 20:07 UTC, commit 874cfa6; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 12.12 13.24 8.95 → 10.31 10.26 9.21.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3794 MHz over the rounds; other reserved CPUs at most 1.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 368 | 179 | 181 | 324 | 322 |
| js/loop | 482 | 176 | 175 | 281 | 286 |
| js/gcd | 576 | 513 | 335 | 603 | 443 |
| js/collatz | 276 | 560 | 212 | 744 | 263 |
| js/primes | 1035 | 1047 | 1019 | 1087 | 1075 |
| js/mandel | 50.4~ | 18.3 | 17.3 | 61.4~ | 59.6~ |
| js/series | 56.8~ | 23.4 | 22.5 | 57.1~ | 58.7~ |
| js/strbuild | 122 | 547 | 423~ | 742 | 624 |
| js/numstr | 809 | 1137 | 885 | 1396 | 1132 |
| js/closures | 74.2 | 228 | 128 | 404 | 274 |
| js/trycatch | 1788 | 43.2 | 42.2 | 101 | 95.2 |
| js/strsearch | 309 | 515 | 469 | 375 | 373 |
| js/props | 313 | 7769 | 4982 | 7897 | 6991 |
| js/sched | 294 | 6411 | 4120 | 6842 | 4093 |
| js/nbody | 330 | 8920 | 3122 | 9586 | 2067 |
| js/arrays | 364 | 2006 | 876 | 2194 | 788 |
| js/startup | 31.9 | 3.24~ | 2.66~ | 37.4~ | 37.9 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 338 | 176 | 178 | 286 | 286 |
| js/loop | 451 | 173 | 172 | 244 | 247 |
| js/gcd | 544 | 510 | 332 | 563 | 404 |
| js/collatz | 246 | 556 | 210 | 707 | 225 |
| js/primes | 1006 | 1044 | 1016 | 1050 | 1037 |
| js/mandel | 18.1 | 15.1 | 14.7 | 23.2 | 23.4 |
| js/series | 25.3 | 20.1 | 19.9 | 21.6 | 22.3 |
| js/strbuild | 89.7 | 543 | 420 | 704 | 586 |
| js/numstr | 773 | 1133 | 883 | 1356 | 1093 |
| js/closures | 42.0 | 224 | 126 | 363 | 235 |
| js/trycatch | 1756 | 39.9 | 39.6 | 59.3 | 56.3 |
| js/strsearch | 278 | 512 | 467 | 334 | 333 |
| js/props | 283 | 7766 | 4979 | 7854 | 6951 |
| js/sched | 263 | 6408 | 4117 | 6803 | 4053 |
| js/nbody | 299 | 8917 | 3120 | 9546 | 2030 |
| js/arrays | 332 | 2003 | 873 | 2154 | 751 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/fib | 0.52 | 0.53 | 0.85 | 0.84 |
| js/loop | 0.38 | 0.38 | 0.54 | 0.55 |
| js/gcd | 0.94 | 0.61 | 1.04 | 0.74 |
| js/collatz | 2.27 | 0.85 | 2.88 | 0.92 |
| js/primes | 1.04 | 1.01 | 1.04 | 1.03 |
| js/mandel | 0.84 | 0.81 | 1.28 | 1.30 |
| js/series | 0.80 | 0.79 | 0.85 | 0.88 |
| js/strbuild | 6.06 | 4.69 | 7.84 | 6.53 |
| js/numstr | 1.47 | 1.14 | 1.75 | 1.41 |
| js/closures | 5.34 | 2.99 | 8.64 | 5.60 |
| js/trycatch | 0.02 | 0.02 | 0.03 | 0.03 |
| js/strsearch | 1.84 | 1.68 | 1.20 | 1.20 |
| js/props | 27.40 | 17.57 | 27.71 | 24.52 |
| js/sched | 24.37 | 15.66 | 25.87 | 15.41 |
| js/nbody | 29.87 | 10.45 | 31.98 | 6.80 |
| js/arrays | 6.04 | 2.63 | 6.50 | 2.27 |
| **geometric mean (kernels)** | **2.008** | **1.432** | **2.388** | **1.687** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 4085 | 3162 | 188 | 60 | 237 | 182 | 31 | 2462 | 1677 | 510 | 220 | 12898 | 510192 |
| js/fib | ours-pgo | 3830 | 3154 | 170 | 109 | 251 | 237 | 50 | 2006 | 1666 | 470 | 231 | 12257 | 501328 |
| js/fib | ours-wasm | 4085 | 3162 |  |  |  |  |  |  |  | 3363 |  | 10609 | 406765 |
| js/fib | ours-pgo-wasm | 3830 | 3065 |  |  |  |  |  |  |  | 3067 |  | 9963 | 402767 |
| js/loop | ours | 4019 | 3138 | 177 | 94 | 248 | 188 | 38 | 1947 | 1945 | 517 | 241 | 12623 | 501736 |
| js/loop | ours-pgo | 3653 | 2468 | 161 | 540 | 190 | 167 | 141 | 2232 | 1571 | 434 | 244 | 11859 | 496976 |
| js/loop | ours-wasm | 4019 | 3138 |  |  |  |  |  |  |  | 3205 |  | 10362 | 405938 |
| js/loop | ours-pgo-wasm | 3430 | 3015 |  |  |  |  |  |  |  | 3085 |  | 9530 | 401925 |
| js/gcd | ours | 4488 | 2898 | 173 | 88 | 268 | 181 | 35 | 2498 | 2089 | 595 | 277 | 13651 | 510264 |
| js/gcd | ours-pgo | 4993 | 3325 | 167 | 130 | 208 | 213 | 43 | 2084 | 1520 | 455 | 242 | 13448 | 501400 |
| js/gcd | ours-wasm | 4488 | 2898 |  |  |  |  |  |  |  | 3707 |  | 11093 | 407543 |
| js/gcd | ours-pgo-wasm | 3500 | 2691 |  |  |  |  |  |  |  | 2417 |  | 8608 | 404865 |
| js/collatz | ours | 4511 | 3346 | 193 | 555 | 285 | 248 | 49 | 2207 | 1771 | 547 | 213 | 14027 | 514496 |
| js/collatz | ours-pgo | 3494 | 2641 | 137 | 81 | 231 | 196 | 38 | 1984 | 1690 | 518 | 211 | 11302 | 505640 |
| js/collatz | ours-wasm | 4511 | 3346 |  |  |  |  |  |  |  | 3193 |  | 11050 | 409230 |
| js/collatz | ours-pgo-wasm | 3809 | 2738 |  |  |  |  |  |  |  | 3114 |  | 9660 | 407888 |
| js/primes | ours | 3227 | 2317 | 174 | 242 | 167 | 128 | 24 | 1436 | 1116 | 300 | 190 | 9401 | 510400 |
| js/primes | ours-pgo | 2316 | 2098 | 115 | 65 | 161 | 118 | 19 | 1212 | 942 | 258 | 164 | 7535 | 505640 |
| js/primes | ours-wasm | 3227 | 2317 |  |  |  |  |  |  |  | 2195 |  | 7739 | 408969 |
| js/primes | ours-pgo-wasm | 2254 | 1658 |  |  |  |  |  |  |  | 2149 |  | 6061 | 406637 |
| js/mandel | ours | 2813 | 2213 | 105 | 85 | 187 | 129 | 23 | 1753 | 1074 | 285 | 164 | 8891 | 510264 |
| js/mandel | ours-pgo | 2443 | 1800 | 141 | 54 | 205 | 134 | 35 | 1370 | 945 | 266 | 196 | 7674 | 501400 |
| js/mandel | ours-wasm | 2813 | 2213 |  |  |  |  |  |  |  | 1969 |  | 6996 | 407597 |
| js/mandel | ours-pgo-wasm | 2189 | 1623 |  |  |  |  |  |  |  | 1728 |  | 5539 | 403910 |
| js/series | ours | 3144 | 2204 | 130 | 46 | 161 | 132 | 29 | 1692 | 1330 | 332 | 183 | 9461 | 510072 |
| js/series | ours-pgo | 2197 | 1780 | 114 | 43 | 156 | 113 | 23 | 1285 | 1280 | 426 | 218 | 7686 | 501208 |
| js/series | ours-wasm | 3144 | 2204 |  |  |  |  |  |  |  | 2151 |  | 7499 | 407732 |
| js/series | ours-pgo-wasm | 2355 | 1827 |  |  |  |  |  |  |  | 1835 |  | 6017 | 404726 |
| js/strbuild | ours | 2678 | 2089 | 140 | 61 | 177 | 125 | 38 | 1322 | 1219 | 305 | 192 | 8397 | 519024 |
| js/strbuild | ours-pgo | 2769 | 2226 | 107 | 104 | 178 | 132 | 36 | 1353 | 1337 | 348 | 189 | 8830 | 527216 |
| js/strbuild | ours-wasm | 2678 | 2089 |  |  |  |  |  |  |  | 2496 |  | 7263 | 412877 |
| js/strbuild | ours-pgo-wasm | 2397 | 1763 |  |  |  |  |  |  |  | 1786 |  | 5946 | 415550 |
| js/numstr | ours | 3038 | 2474 | 227 | 109 | 432 | 142 | 32 | 1363 | 1410 | 353 | 175 | 9814 | 519064 |
| js/numstr | ours-pgo | 2359 | 2054 | 83 | 71 | 153 | 122 | 24 | 1391 | 1158 | 308 | 190 | 7959 | 531352 |
| js/numstr | ours-wasm | 3038 | 2474 |  |  |  |  |  |  |  | 2279 |  | 7791 | 414241 |
| js/numstr | ours-pgo-wasm | 2322 | 1881 |  |  |  |  |  |  |  | 2041 |  | 6243 | 420823 |
| js/closures | ours | 3083 | 2103 | 120 | 52 | 167 | 127 | 36 | 1296 | 1253 | 324 | 186 | 8802 | 515136 |
| js/closures | ours-pgo | 3131 | 2004 | 123 | 54 | 162 | 125 | 24 | 1690 | 1045 | 407 | 225 | 9037 | 518632 |
| js/closures | ours-wasm | 3083 | 2103 |  |  |  |  |  |  |  | 2276 |  | 7462 | 411283 |
| js/closures | ours-pgo-wasm | 2738 | 2252 |  |  |  |  |  |  |  | 2526 |  | 7516 | 410001 |
| js/trycatch | ours | 3315 | 2439 | 182 | 114 | 556 | 162 | 34 | 1492 | 1303 | 334 | 205 | 10201 | 514688 |
| js/trycatch | ours-pgo | 2818 | 1985 | 97 | 95 | 175 | 169 | 27 | 1386 | 1060 | 276 | 175 | 8320 | 514688 |
| js/trycatch | ours-wasm | 3315 | 2439 |  |  |  |  |  |  |  | 2178 |  | 7932 | 411668 |
| js/trycatch | ours-pgo-wasm | 2492 | 2029 |  |  |  |  |  |  |  | 1869 |  | 6390 | 411562 |
| js/strsearch | ours | 2870 | 2115 | 98 | 71 | 170 | 125 | 23 | 1344 | 1217 | 341 | 194 | 8619 | 532832 |
| js/strsearch | ours-pgo | 2459 | 2425 | 118 | 56 | 161 | 137 | 19 | 1474 | 915 | 287 | 188 | 8299 | 540872 |
| js/strsearch | ours-wasm | 2870 | 2115 |  |  |  |  |  |  |  | 2216 |  | 7200 | 424536 |
| js/strsearch | ours-pgo-wasm | 2079 | 1871 |  |  |  |  |  |  |  | 1946 |  | 5895 | 432654 |
| js/props | ours | 2905 | 1884 | 117 | 63 | 160 | 129 | 22 | 1510 | 1286 | 329 | 184 | 8644 | 527408 |
| js/props | ours-pgo | 2865 | 2461 | 163 | 96 | 189 | 156 | 20 | 2031 | 1497 | 313 | 212 | 10066 | 560240 |
| js/props | ours-wasm | 2905 | 1884 |  |  |  |  |  |  |  | 1990 |  | 6779 | 423843 |
| js/props | ours-pgo-wasm | 2903 | 2156 |  |  |  |  |  |  |  | 2267 |  | 7326 | 430088 |
| js/sched | ours | 3036 | 3884 | 204 | 112 | 305 | 232 | 40 | 2267 | 2050 | 559 | 353 | 13140 | 860736 |
| js/sched | ours-pgo | 2683 | 3387 | 196 | 115 | 249 | 281 | 35 | 3398 | 2449 | 600 | 501 | 13986 | 991800 |
| js/sched | ours-wasm | 3036 | 3884 |  |  |  |  |  |  |  | 2944 |  | 9864 | 657193 |
| js/sched | ours-pgo-wasm | 2595 | 3688 |  |  |  |  |  |  |  | 3992 |  | 10275 | 697555 |
| js/nbody | ours | 2973 | 2309 | 164 | 96 | 358 | 146 | 18 | 1406 | 1473 | 410 | 198 | 9613 | 572976 |
| js/nbody | ours-pgo | 2961 | 2145 | 196 | 94 | 258 | 206 | 31 | 1995 | 2206 | 450 | 266 | 10882 | 700024 |
| js/nbody | ours-wasm | 2973 | 2309 |  |  |  |  |  |  |  | 2183 |  | 7466 | 459422 |
| js/nbody | ours-pgo-wasm | 2897 | 2195 |  |  |  |  |  |  |  | 4125 |  | 9217 | 650845 |
| js/arrays | ours | 2557 | 2000 | 109 | 49 | 139 | 108 | 29 | 1171 | 1165 | 311 | 181 | 7865 | 523272 |
| js/arrays | ours-pgo | 2169 | 1980 | 105 | 82 | 142 | 127 | 24 | 1144 | 999 | 307 | 187 | 7308 | 527216 |
| js/arrays | ours-wasm | 2557 | 2000 |  |  |  |  |  |  |  | 1974 |  | 6531 | 416267 |
| js/arrays | ours-pgo-wasm | 2044 | 2081 |  |  |  |  |  |  |  | 2467 |  | 6592 | 421911 |
| js/startup | ours | 2310 | 1387 | 174 | 197 | 130 | 97 | 20 | 980 | 966 | 261 | 174 | 6730 | 501632 |
| js/startup | ours-pgo | 2212 | 1727 | 120 | 47 | 187 | 159 | 28 | 1178 | 977 | 279 | 171 | 7155 | 501632 |
| js/startup | ours-wasm | 2310 | 1387 |  |  |  |  |  |  |  | 1586 |  | 5283 | 405553 |
| js/startup | ours-pgo-wasm | 2183 | 1449 |  |  |  |  |  |  |  | 1433 |  | 5065 | 405553 |
