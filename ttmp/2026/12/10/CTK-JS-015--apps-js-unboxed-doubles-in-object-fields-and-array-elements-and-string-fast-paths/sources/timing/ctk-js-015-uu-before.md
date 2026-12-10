# Benchmarks: ctk-js-015-uu-before

- **Run:** 2026-12-10 12:31 UTC, commit 53fc3a5+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.48 0.93 0.52 → 2.27 2.03 1.46.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1454 | 308 | 294 | 322 | 321 |
| js/loop | 479 | 3075 | 176 | 175 | 283 | 280 |
| js/gcd | 572 | 809 | 557 | 366 | 601 | 423 |
| js/collatz | 274 | 1588 | 760 | 212 | 745 | 486 |
| js/primes | 1034 | 2181 | 1070 | 1044 | 1084 | 1082 |
| js/mandel | 47.3 | 256 | 19.6 | 19.1 | 56.9 | 58.8 |
| js/series | 53.9 | 297 | 22.8 | 22.4 | 56.4 | 56.3 |
| js/strbuild | 118 | 670 | 734 | 610 | 864 | 794 |
| js/numstr | 801 | 2678 | 2490 | 2218 | 1374 | 1140 |
| js/closures | 70.9 | 389 | 289 | 220 | 421 | 279 |
| js/trycatch | 1786 | 1121 | 57.5 | 53.0 | 97.0 | 94.6 |
| js/strsearch | 306 | 320 | 1317 | 1322 | 1147 | 1101 |
| js/props | 313 | 10604 | 7612 | 6952 | 8795 | 6672~ |
| js/sched | 292 | 7520 | 6822 | 4638 | 6052 | 3811~ |
| js/nbody | 328 | 10499 | 5862 | 4799 | 5413 | 3950 |
| js/arrays | 361 | 5643 | 2187 | 1207 | 1950 | 992 |
| js/startup | 28.8~ | 35.2~ | 3.10~ | 2.63~ | 35.4 | 35.2 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1419 | 305 | 292 | 286 | 285 |
| js/loop | 450 | 3039 | 172 | 172 | 248 | 245 |
| js/gcd | 543 | 775 | 554 | 363 | 567 | 388 |
| js/collatz | 245 | 1552 | 757 | 210 | 710 | 451 |
| js/primes | 1005 | 2146 | 1067 | 1042 | 1050 | 1046 |
| js/mandel | 17.5 | 220 | 16.5 | 16.5 | 22.8 | 23.2 |
| js/series | 24.3 | 262 | 19.7 | 19.7 | 21.3 | 21.4 |
| js/strbuild | 88.7 | 633 | 730 | 607 | 828 | 756 |
| js/numstr | 767 | 2637 | 2486 | 2215 | 1337 | 1104 |
| js/closures | 41.5 | 355 | 286 | 217 | 385 | 244 |
| js/trycatch | 1755 | 1084 | 54.4 | 50.4 | 60.1 | 58.2 |
| js/strsearch | 277 | 285 | 1314 | 1319 | 1110 | 1064 |
| js/props | 283 | 10568 | 7609 | 6950 | 8759 | 6635 |
| js/sched | 263 | 7486 | 6819 | 4636 | 6016 | 3775 |
| js/nbody | 298 | 10460 | 5859 | 4796 | 5376 | 3910 |
| js/arrays | 330 | 5606 | 2183 | 1205 | 1914 | 953 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.21 | 0.21 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.72 | 0.47 | 0.73 | 0.50 |
| js/collatz | 0.16 | 0.49 | 0.14 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.07 | 0.10 | 0.11 |
| js/series | 0.09 | 0.08 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.15 | 0.96 | 1.31 | 1.19 |
| js/numstr | 0.29 | 0.94 | 0.84 | 0.51 | 0.42 |
| js/closures | 0.12 | 0.81 | 0.61 | 1.08 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 4.61 | 4.63 | 3.90 | 3.74 |
| js/props | 0.03 | 0.72 | 0.66 | 0.83 | 0.63 |
| js/sched | 0.04 | 0.91 | 0.62 | 0.80 | 0.50 |
| js/nbody | 0.03 | 0.56 | 0.46 | 0.51 | 0.37 |
| js/arrays | 0.06 | 0.39 | 0.21 | 0.34 | 0.17 |
| **geometric mean** | **0.159** | **0.395** | **0.313** | **0.399** | **0.322** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.20 | 0.90 | 0.86 | 0.85 | 0.85 |
| js/loop | 6.75 | 0.38 | 0.38 | 0.55 | 0.54 |
| js/gcd | 1.43 | 1.02 | 0.67 | 1.04 | 0.71 |
| js/collatz | 6.34 | 3.09 | 0.86 | 2.90 | 1.84 |
| js/primes | 2.14 | 1.06 | 1.04 | 1.05 | 1.04 |
| js/mandel | 12.62 | 0.94 | 0.94 | 1.30 | 1.33 |
| js/series | 10.76 | 0.81 | 0.81 | 0.88 | 0.88 |
| js/strbuild | 7.14 | 8.24 | 6.85 | 9.33 | 8.52 |
| js/numstr | 3.44 | 3.24 | 2.89 | 1.74 | 1.44 |
| js/closures | 8.56 | 6.89 | 5.24 | 9.28 | 5.87 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 4.74 | 4.76 | 4.01 | 3.84 |
| js/props | 37.40 | 26.92 | 24.59 | 30.99 | 23.48 |
| js/sched | 28.51 | 25.97 | 17.66 | 22.91 | 14.38 |
| js/nbody | 35.06 | 19.64 | 16.08 | 18.02 | 13.11 |
| js/arrays | 16.97 | 6.61 | 3.65 | 5.79 | 2.88 |
| **geometric mean** | **6.309** | **2.489** | **1.977** | **2.517** | **2.034** |
