# Benchmarks: ctk-js-007-uu-before

- **Run:** 2026-12-10 04:21 UTC, commit a08c6ed; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.2 0.87 1.21 → 1.15 1.17 1.17.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1438 | 303 | 302 | 320 | 320 |
| js/loop | 480 | 3074 | 176 | 175 | 279 | 279 |
| js/gcd | 573 | 811 | 555 | 369 | 602 | 424 |
| js/collatz | 274 | 1585 | 755 | 231 | 742 | 486 |
| js/primes | 1035 | 2179 | 1071 | 1045 | 1085 | 1082 |
| js/mandel | 46.6 | 256 | 19.6 | 19.1 | 57.2 | 58.3~ |
| js/series | 53.1 | 295 | 22.8 | 22.4 | 55.9 | 56.4 |
| js/strbuild | 118 | 672 | 823 | 737 | 1177 | 1127 |
| js/numstr | 803 | 2671 | 3553 | 3432 | 3004 | 3249 |
| js/closures | 70.8 | 388 | 283 | 210 | 410 | 281 |
| js/trycatch | 1789 | 1117 | 58.4 | 53.6~ | 95.2 | 92.0 |
| js/strsearch | 305 | 320 | 1278 | 1274 | 1155 | 1121 |
| js/props | 313 | 10535 | 27484 | 27649 | 35629 | 33804 |
| js/sched | 291 | 7465 | 21406 | 21114 | 23412 | 21775 |
| js/nbody | 328 | 10513 | 24226 | 24246 | 28257 | 26078 |
| js/arrays | 358 | 5613 | 3713 | 2881 | 4912 | 3572 |
| js/startup | 28.4 | 34.1~ | 3.48~ | 2.76~ | 34.9 | 35.2 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 337 | 1399 | 299 | 299 | 285 | 285 |
| js/loop | 450 | 3040 | 172 | 172 | 245 | 245 |
| js/gcd | 543 | 775 | 552 | 366 | 567 | 388 |
| js/collatz | 245 | 1551 | 751 | 228 | 708 | 452 |
| js/primes | 1005 | 2145 | 1067 | 1042 | 1050 | 1047 |
| js/mandel | 17.3 | 220 | 16.2 | 16.3 | 23.0 | 23.4 |
| js/series | 24.2 | 262 | 19.3 | 19.6 | 21.4 | 21.3 |
| js/strbuild | 88.3 | 638 | 820 | 734 | 1140 | 1091 |
| js/numstr | 766 | 2629 | 3549 | 3429 | 2966 | 3214 |
| js/closures | 41.2 | 352 | 280 | 208 | 373 | 243 |
| js/trycatch | 1757 | 1081 | 54.9 | 50.8 | 57.6 | 55.5 |
| js/strsearch | 276 | 285 | 1274 | 1271 | 1119 | 1083 |
| js/props | 283 | 10499 | 27480 | 27646 | 35591 | 33765 |
| js/sched | 262 | 7430 | 21402 | 21112 | 23375 | 21736 |
| js/nbody | 298 | 10473 | 24222 | 24243 | 28219 | 26041 |
| js/arrays | 328 | 5574 | 3709 | 2878 | 4876 | 3535 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.21 | 0.21 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.71 | 0.47 | 0.73 | 0.50 |
| js/collatz | 0.16 | 0.48 | 0.15 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.07 | 0.10 | 0.11 |
| js/series | 0.09 | 0.07 | 0.07 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.29 | 1.15 | 1.79 | 1.71 |
| js/numstr | 0.29 | 1.35 | 1.30 | 1.13 | 1.22 |
| js/closures | 0.12 | 0.79 | 0.59 | 1.06 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.05 | 0.05 |
| js/strsearch | 0.97 | 4.48 | 4.47 | 3.93 | 3.80 |
| js/props | 0.03 | 2.62 | 2.63 | 3.39 | 3.22 |
| js/sched | 0.04 | 2.88 | 2.84 | 3.15 | 2.93 |
| js/nbody | 0.03 | 2.31 | 2.31 | 2.69 | 2.49 |
| js/arrays | 0.06 | 0.67 | 0.52 | 0.87 | 0.63 |
| **geometric mean** | **0.158** | **0.532** | **0.458** | **0.597** | **0.533** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.15 | 0.89 | 0.89 | 0.85 | 0.85 |
| js/loop | 6.75 | 0.38 | 0.38 | 0.54 | 0.54 |
| js/gcd | 1.43 | 1.02 | 0.67 | 1.04 | 0.71 |
| js/collatz | 6.33 | 3.07 | 0.93 | 2.89 | 1.84 |
| js/primes | 2.13 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.73 | 0.93 | 0.94 | 1.33 | 1.35 |
| js/series | 10.82 | 0.80 | 0.81 | 0.89 | 0.88 |
| js/strbuild | 7.22 | 9.28 | 8.32 | 12.92 | 12.36 |
| js/numstr | 3.43 | 4.63 | 4.48 | 3.87 | 4.19 |
| js/closures | 8.56 | 6.80 | 5.04 | 9.07 | 5.91 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 4.62 | 4.61 | 4.05 | 3.92 |
| js/props | 37.16 | 97.26 | 97.85 | 125.97 | 119.50 |
| js/sched | 28.38 | 81.75 | 80.64 | 89.29 | 83.03 |
| js/nbody | 35.18 | 81.37 | 81.44 | 94.80 | 87.48 |
| js/arrays | 16.99 | 11.30 | 8.77 | 14.86 | 10.77 |
| **geometric mean** | **6.310** | **3.356** | **2.891** | **3.765** | **3.362** |
