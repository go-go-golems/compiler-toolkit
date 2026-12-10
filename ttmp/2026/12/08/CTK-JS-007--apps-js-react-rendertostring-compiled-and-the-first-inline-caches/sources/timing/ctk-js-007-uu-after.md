# Benchmarks: ctk-js-007-uu-after

- **Run:** 2026-12-10 07:51 UTC, commit e399751; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.13 1.79 1.47 → 1.2 1.24 1.33.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1441 | 310 | 288 | 321 | 322 |
| js/loop | 480 | 3060 | 176 | 175 | 284 | 281 |
| js/gcd | 572 | 812 | 557 | 366 | 602 | 423 |
| js/collatz | 274 | 1584 | 763 | 211 | 745 | 486 |
| js/primes | 1034 | 2179 | 1070 | 1045 | 1085 | 1082 |
| js/mandel | 46.9 | 255 | 19.6 | 19.2 | 57.8 | 59.5 |
| js/series | 52.9 | 296~ | 22.8 | 22.4 | 56.4 | 58.7 |
| js/strbuild | 119 | 670 | 728 | 601 | 905 | 729 |
| js/numstr | 801 | 2677 | 2503 | 2220 | 1369 | 1139~ |
| js/closures | 71.8 | 385 | 292 | 220 | 410 | 280 |
| js/trycatch | 1780 | 1119 | 57.9 | 54.4 | 96.8 | 93.4 |
| js/strsearch | 305 | 320 | 1329 | 1329 | 1108 | 1116 |
| js/props | 313 | 10657 | 7441 | 7026 | 9229 | 6631 |
| js/sched | 291 | 7596 | 6741 | 4638 | 6462 | 3910 |
| js/nbody | 327 | 10479 | 6430 | 4807 | 5361 | 3936 |
| js/arrays | 361 | 5633 | 2186 | 1201 | 1951 | 992 |
| js/startup | 28.4~ | 35.3~ | 3.13~ | 2.68~ | 34.4 | 36.4 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 337 | 1406 | 307 | 285 | 285 | 286 |
| js/loop | 450 | 3027 | 172 | 172 | 249 | 245 |
| js/gcd | 543 | 777 | 554 | 364 | 567 | 388 |
| js/collatz | 245 | 1550 | 760 | 208 | 710 | 452 |
| js/primes | 1005 | 2145 | 1067 | 1042 | 1050 | 1046 |
| js/mandel | 17.5 | 221 | 16.4 | 16.5 | 22.9 | 23.3 |
| js/series | 24.4 | 262 | 19.7 | 19.7 | 21.5 | 21.2 |
| js/strbuild | 89.5 | 634 | 725 | 598 | 866 | 692 |
| js/numstr | 766 | 2637 | 2500 | 2217 | 1331 | 1103 |
| js/closures | 41.1 | 349 | 289 | 217 | 373 | 244 |
| js/trycatch | 1751 | 1085 | 54.7 | 51.7 | 60.2 | 58.1 |
| js/strsearch | 276 | 285 | 1326 | 1327 | 1069 | 1080 |
| js/props | 283 | 10619 | 7438 | 7023 | 9190 | 6595 |
| js/sched | 262 | 7562 | 6738 | 4635 | 6427 | 3874 |
| js/nbody | 298 | 10440 | 6427 | 4804 | 5323 | 3897 |
| js/arrays | 330 | 5597 | 2183 | 1198 | 1914 | 956 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.22 | 0.20 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.71 | 0.47 | 0.73 | 0.50 |
| js/collatz | 0.16 | 0.49 | 0.13 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.07 | 0.10 | 0.11 |
| js/series | 0.09 | 0.08 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.14 | 0.94 | 1.37 | 1.09 |
| js/numstr | 0.29 | 0.95 | 0.84 | 0.50 | 0.42 |
| js/closures | 0.12 | 0.83 | 0.62 | 1.07 | 0.70 |
| js/trycatch | 1.61 | 0.05 | 0.05 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 4.66 | 4.66 | 3.76 | 3.79 |
| js/props | 0.03 | 0.70 | 0.66 | 0.87 | 0.62 |
| js/sched | 0.03 | 0.89 | 0.61 | 0.85 | 0.51 |
| js/nbody | 0.03 | 0.62 | 0.46 | 0.51 | 0.37 |
| js/arrays | 0.06 | 0.39 | 0.21 | 0.34 | 0.17 |
| **geometric mean** | **0.159** | **0.397** | **0.314** | **0.402** | **0.322** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.17 | 0.91 | 0.85 | 0.85 | 0.85 |
| js/loop | 6.72 | 0.38 | 0.38 | 0.55 | 0.54 |
| js/gcd | 1.43 | 1.02 | 0.67 | 1.04 | 0.71 |
| js/collatz | 6.33 | 3.10 | 0.85 | 2.90 | 1.84 |
| js/primes | 2.13 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.57 | 0.94 | 0.94 | 1.30 | 1.33 |
| js/series | 10.74 | 0.81 | 0.81 | 0.88 | 0.87 |
| js/strbuild | 7.09 | 8.10 | 6.69 | 9.68 | 7.74 |
| js/numstr | 3.44 | 3.26 | 2.89 | 1.74 | 1.44 |
| js/closures | 8.49 | 7.03 | 5.29 | 9.08 | 5.93 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 4.80 | 4.81 | 3.87 | 3.91 |
| js/props | 37.57 | 26.32 | 24.85 | 32.52 | 23.34 |
| js/sched | 28.89 | 25.74 | 17.71 | 24.55 | 14.80 |
| js/nbody | 35.00 | 21.55 | 16.11 | 17.85 | 13.07 |
| js/arrays | 16.95 | 6.61 | 3.63 | 5.80 | 2.89 |
| **geometric mean** | **6.304** | **2.504** | **1.977** | **2.531** | **2.028** |
