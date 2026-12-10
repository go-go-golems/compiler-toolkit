# Benchmarks: ctk-js-007-uu-after

- **Run:** 2026-12-10 05:27 UTC, commit dfdd1cf+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.18 1.69 1.14 → 2.1 2.25 1.99.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3794 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 366 | 1438 | 289 | 289 | 320 | 322 |
| js/loop | 479 | 3080 | 176 | 175 | 280 | 280 |
| js/gcd | 572 | 807 | 557 | 365 | 602 | 423 |
| js/collatz | 275 | 1587 | 763 | 212 | 745 | 486 |
| js/primes | 1033 | 2180 | 1071 | 1045 | 1085 | 1083 |
| js/mandel | 47.3 | 255 | 19.6 | 19.2 | 58.4 | 57.6 |
| js/series | 53.7 | 299 | 22.8 | 22.3 | 57.1 | 57.9 |
| js/strbuild | 118 | 670 | 644 | 536 | 777 | 710 |
| js/numstr | 802 | 2675 | 2345 | 2194 | 1223 | 1099 |
| js/closures | 71.1 | 385 | 287 | 220~ | 388 | 281 |
| js/trycatch | 1781 | 1120 | 58.0 | 52.3 | 98.7 | 93.8 |
| js/strsearch | 305 | 319 | 1268 | 1328 | 1140 | 1143 |
| js/props | 313 | 10550 | 21062 | 6878 | 23388 | 7205 |
| js/sched | 292 | 7459 | 18829 | 4644 | 16700 | 3806 |
| js/nbody | 328 | 10508 | 5406 | 4825 | 5741 | 3926 |
| js/arrays | 360 | 5634 | 2191 | 1178 | 1955 | 991 |
| js/startup | 29.1 | 33.2 | 3.21~ | 2.52~ | 34.9 | 35.6~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 337 | 1403 | 285 | 286 | 286 | 285 |
| js/loop | 450 | 3046 | 173 | 173 | 245 | 245 |
| js/gcd | 543 | 773 | 554 | 362 | 567 | 388 |
| js/collatz | 245 | 1552 | 760 | 210 | 711 | 451 |
| js/primes | 1005 | 2146 | 1067 | 1042 | 1050 | 1046 |
| js/mandel | 17.5 | 221 | 16.4 | 16.7 | 22.9 | 23.0 |
| js/series | 24.3 | 262 | 19.6 | 19.8 | 21.3 | 21.4 |
| js/strbuild | 88.6 | 633 | 640 | 533 | 737 | 674 |
| js/numstr | 767 | 2635 | 2341 | 2191 | 1185 | 1062 |
| js/closures | 41.4 | 349 | 284 | 218 | 353 | 244 |
| js/trycatch | 1751 | 1085 | 54.8 | 49.8 | 61.0 | 57.1 |
| js/strsearch | 276 | 285 | 1265 | 1326 | 1103 | 1106 |
| js/props | 283 | 10514 | 21058 | 6876 | 23352 | 7166 |
| js/sched | 262 | 7422 | 18826 | 4641 | 16661 | 3768 |
| js/nbody | 298 | 10468 | 5403 | 4823 | 5703 | 3885 |
| js/arrays | 329 | 5599 | 2187 | 1175 | 1918 | 954 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.20 | 0.20 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.72 | 0.47 | 0.73 | 0.50 |
| js/collatz | 0.16 | 0.49 | 0.14 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.08 | 0.10 | 0.10 |
| js/series | 0.09 | 0.07 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.01 | 0.84 | 1.17 | 1.07 |
| js/numstr | 0.29 | 0.89 | 0.83 | 0.45 | 0.40 |
| js/closures | 0.12 | 0.81 | 0.62 | 1.01 | 0.70 |
| js/trycatch | 1.61 | 0.05 | 0.05 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 4.44 | 4.65 | 3.87 | 3.88 |
| js/props | 0.03 | 2.00 | 0.65 | 2.22 | 0.68 |
| js/sched | 0.04 | 2.54 | 0.63 | 2.24 | 0.51 |
| js/nbody | 0.03 | 0.52 | 0.46 | 0.54 | 0.37 |
| js/arrays | 0.06 | 0.39 | 0.21 | 0.34 | 0.17 |
| **geometric mean** | **0.159** | **0.439** | **0.311** | **0.446** | **0.322** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.16 | 0.85 | 0.85 | 0.85 | 0.85 |
| js/loop | 6.77 | 0.38 | 0.38 | 0.54 | 0.54 |
| js/gcd | 1.42 | 1.02 | 0.67 | 1.04 | 0.71 |
| js/collatz | 6.34 | 3.10 | 0.86 | 2.90 | 1.84 |
| js/primes | 2.14 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.57 | 0.94 | 0.95 | 1.30 | 1.31 |
| js/series | 10.76 | 0.81 | 0.81 | 0.87 | 0.88 |
| js/strbuild | 7.14 | 7.23 | 6.02 | 8.32 | 7.61 |
| js/numstr | 3.44 | 3.05 | 2.86 | 1.55 | 1.39 |
| js/closures | 8.45 | 6.87 | 5.26 | 8.53 | 5.90 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 4.58 | 4.81 | 4.00 | 4.01 |
| js/props | 37.12 | 74.35 | 24.27 | 82.45 | 25.30 |
| js/sched | 28.31 | 71.81 | 17.70 | 63.56 | 14.37 |
| js/nbody | 35.13 | 18.13 | 16.19 | 19.14 | 13.04 |
| js/arrays | 17.00 | 6.64 | 3.57 | 5.82 | 2.90 |
| **geometric mean** | **6.297** | **2.762** | **1.956** | **2.807** | **2.026** |
