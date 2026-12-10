# Benchmarks: ctk-js-007-uu-after

- **Run:** 2026-12-10 05:58 UTC, commit 64d5db5; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.92 2.03 1.9 → 1.25 1.53 1.74.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 366 | 1438 | 308 | 293 | 320 | 320 |
| js/loop | 478 | 3067 | 175 | 175 | 276 | 280 |
| js/gcd | 572 | 809 | 555 | 365 | 603 | 424 |
| js/collatz | 275 | 1587 | 761 | 211 | 744 | 485 |
| js/primes | 1034 | 2184 | 1071 | 1045 | 1085 | 1081 |
| js/mandel | 46.7 | 256 | 19.6 | 19.1 | 56.9 | 58.1 |
| js/series | 54.4~ | 297 | 22.8 | 22.4 | 55.9 | 56.3 |
| js/strbuild | 119 | 671 | 688 | 549 | 789 | 718 |
| js/numstr | 802 | 2676 | 2335 | 2193 | 1242 | 1095~ |
| js/closures | 69.9 | 386 | 292 | 218~ | 382 | 279 |
| js/trycatch | 1785 | 1117 | 57.3 | 51.7 | 97.8 | 94.0 |
| js/strsearch | 306 | 319 | 1268 | 1334 | 1139 | 1140 |
| js/props | 312 | 10618 | 6828 | 6876 | 8611~ | 7213 |
| js/sched | 291 | 7470 | 5278 | 4650 | 5129 | 3801 |
| js/nbody | 328 | 10532 | 6133 | 4805 | 6264~ | 3921 |
| js/arrays | 359 | 5619 | 2182 | 1171 | 1956 | 991 |
| js/startup | 29.0 | 34.5 | 3.04~ | 2.63~ | 35.3~ | 35.1 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 337 | 1400 | 305 | 290 | 285 | 286 |
| js/loop | 450 | 3032 | 172 | 172 | 241 | 245 |
| js/gcd | 543 | 773 | 552 | 362 | 569 | 388 |
| js/collatz | 245 | 1553 | 758 | 208 | 708 | 450 |
| js/primes | 1005 | 2147 | 1068 | 1042 | 1050 | 1046 |
| js/mandel | 17.5 | 220 | 16.6 | 16.5 | 22.9 | 23.1 |
| js/series | 24.2 | 262 | 19.8 | 19.8 | 21.3 | 21.3 |
| js/strbuild | 89.5 | 634 | 685 | 546 | 753 | 682 |
| js/numstr | 767 | 2634 | 2332 | 2191 | 1204 | 1059 |
| js/closures | 41.3 | 353 | 289 | 215 | 346 | 243 |
| js/trycatch | 1754 | 1083 | 54.3 | 49.1 | 61.0 | 57.3 |
| js/strsearch | 276 | 285 | 1265 | 1332 | 1100 | 1103 |
| js/props | 283 | 10578 | 6825 | 6873 | 8575 | 7177 |
| js/sched | 263 | 7435 | 5275 | 4647 | 5092 | 3762 |
| js/nbody | 298 | 10490 | 6130 | 4802 | 6228 | 3883 |
| js/arrays | 330 | 5584 | 2179 | 1169 | 1918 | 953 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.22 | 0.21 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.71 | 0.47 | 0.74 | 0.50 |
| js/collatz | 0.16 | 0.49 | 0.13 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.08 | 0.07 | 0.10 | 0.10 |
| js/series | 0.09 | 0.08 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.08 | 0.86 | 1.19 | 1.07 |
| js/numstr | 0.29 | 0.89 | 0.83 | 0.46 | 0.40 |
| js/closures | 0.12 | 0.82 | 0.61 | 0.98 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 4.45 | 4.68 | 3.87 | 3.88 |
| js/props | 0.03 | 0.65 | 0.65 | 0.81 | 0.68 |
| js/sched | 0.04 | 0.71 | 0.63 | 0.68 | 0.51 |
| js/nbody | 0.03 | 0.58 | 0.46 | 0.59 | 0.37 |
| js/arrays | 0.06 | 0.39 | 0.21 | 0.34 | 0.17 |
| **geometric mean** | **0.159** | **0.384** | **0.310** | **0.391** | **0.322** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.15 | 0.91 | 0.86 | 0.85 | 0.85 |
| js/loop | 6.74 | 0.38 | 0.38 | 0.54 | 0.54 |
| js/gcd | 1.43 | 1.02 | 0.67 | 1.05 | 0.71 |
| js/collatz | 6.34 | 3.09 | 0.85 | 2.89 | 1.84 |
| js/primes | 2.14 | 1.06 | 1.04 | 1.05 | 1.04 |
| js/mandel | 12.63 | 0.95 | 0.95 | 1.31 | 1.33 |
| js/series | 10.83 | 0.82 | 0.82 | 0.88 | 0.88 |
| js/strbuild | 7.09 | 7.66 | 6.10 | 8.41 | 7.62 |
| js/numstr | 3.44 | 3.04 | 2.86 | 1.57 | 1.38 |
| js/closures | 8.53 | 7.00 | 5.21 | 8.37 | 5.88 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 4.58 | 4.82 | 3.98 | 3.99 |
| js/props | 37.34 | 24.09 | 24.26 | 30.27 | 25.33 |
| js/sched | 28.26 | 20.05 | 17.67 | 19.36 | 14.30 |
| js/nbody | 35.22 | 20.58 | 16.12 | 20.91 | 13.04 |
| js/arrays | 16.94 | 6.61 | 3.54 | 5.82 | 2.89 |
| **geometric mean** | **6.299** | **2.418** | **1.954** | **2.460** | **2.027** |
