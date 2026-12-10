# Benchmarks: ctk-js-007-bling-after

- **Run:** 2026-12-10 05:27 UTC, commit dfdd1cf; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.42 0.83 0.46 → 1.1 1.04 0.73.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 707 | 191 | 190 | 236 | 237 |
| js/loop | 312 | 1256 | 89.0 | 88.1 | 305 | 308 |
| js/gcd | 388 | 526 | 325 | 228 | 392 | 249 |
| js/collatz | 127 | 720 | 328 | 116 | 405 | 300 |
| js/primes | 399 | 1003 | 411 | 397 | 752 | 435 |
| js/mandel | 28.9 | 113 | 11.4 | 10.7 | 35.6~ | 36.4 |
| js/series | 24.3~ | 116 | 11.6 | 10.6 | 34.5 | 34.6 |
| js/strbuild | 65.9 | 235 | 329 | 300 | 467 | 441 |
| js/numstr | 314 | 894 | 930 | 903 | 592 | 548 |
| js/closures | 42.7~ | 182 | 148 | 99.8 | 281 | 172 |
| js/trycatch | 800 | 473 | 26.3 | 23.9 | 63.5 | 60.1 |
| js/strsearch | 341 | 348 | 650 | 600 | 736 | 738 |
| js/props | 200 | 4036 | 9761 | 2624 | 14118 | 3797 |
| js/sched | 167 | 2922 | 7668 | 1746 | 10043 | 1735 |
| js/nbody | 154 | 4052 | 2400 | 2094 | 2836 | 2155 |
| js/arrays | 217 | 2151 | 926 | 588 | 1035 | 623 |
| js/startup | 17.6~ | 19.3 | 2.08~ | 1.44~ | 20.0~ | 20.3 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 189 | 215 | 215 |
| js/loop | 294 | 1235 | 87.0 | 86.7 | 284 | 286 |
| js/gcd | 370 | 505 | 323 | 226 | 372 | 228 |
| js/collatz | 110 | 699 | 326 | 115 | 384 | 279 |
| js/primes | 382 | 983 | 409 | 396 | 731 | 414 |
| js/mandel | 11.7 | 91.4 | 9.34 | 9.21 | 15.5 | 15.8 |
| js/series | 7.49 | 95.5 | 9.48 | 9.20 | 14.2 | 14.1 |
| js/strbuild | 48.4 | 214 | 327 | 299 | 444 | 418 |
| js/numstr | 293 | 869 | 928 | 902 | 569 | 525 |
| js/closures | 25.5 | 161 | 146 | 98.4 | 259 | 149 |
| js/trycatch | 780 | 452 | 24.2 | 22.4 | 41.9 | 38.4 |
| js/strsearch | 324 | 328 | 647 | 598 | 715 | 716 |
| js/props | 183 | 4014 | 9759 | 2623 | 14094 | 3773 |
| js/sched | 150 | 2898 | 7666 | 1745 | 10021 | 1713 |
| js/nbody | 137 | 4029 | 2398 | 2093 | 2812 | 2130 |
| js/arrays | 198 | 2129 | 924 | 586 | 1013 | 601 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.28 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.07 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.64 | 0.45 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.47 | 0.16 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.13 | 0.10 | 0.10 | 0.17 | 0.17 |
| js/series | 0.08 | 0.10 | 0.10 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.53 | 1.40 | 2.08 | 1.95 |
| js/numstr | 0.34 | 1.07 | 1.04 | 0.65 | 0.60 |
| js/closures | 0.16 | 0.90 | 0.61 | 1.61 | 0.92 |
| js/trycatch | 1.73 | 0.05 | 0.05 | 0.09 | 0.08 |
| js/strsearch | 0.99 | 1.98 | 1.83 | 2.18 | 2.19 |
| js/props | 0.05 | 2.43 | 0.65 | 3.51 | 0.94 |
| js/sched | 0.05 | 2.65 | 0.60 | 3.46 | 0.59 |
| js/nbody | 0.03 | 0.60 | 0.52 | 0.70 | 0.53 |
| js/arrays | 0.09 | 0.43 | 0.28 | 0.48 | 0.28 |
| **geometric mean** | **0.201** | **0.473** | **0.335** | **0.648** | **0.445** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.20 | 0.30 | 0.29 | 0.97 | 0.97 |
| js/gcd | 1.37 | 0.87 | 0.61 | 1.00 | 0.62 |
| js/collatz | 6.37 | 2.97 | 1.05 | 3.50 | 2.55 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.09 |
| js/mandel | 7.79 | 0.80 | 0.78 | 1.32 | 1.34 |
| js/series | 12.75 | 1.27 | 1.23 | 1.89 | 1.88 |
| js/strbuild | 4.42 | 6.75 | 6.17 | 9.18 | 8.63 |
| js/numstr | 2.97 | 3.17 | 3.08 | 1.94 | 1.79 |
| js/closures | 6.32 | 5.71 | 3.85 | 10.15 | 5.82 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 2.00 | 1.85 | 2.21 | 2.21 |
| js/props | 21.96 | 53.40 | 14.35 | 77.12 | 20.65 |
| js/sched | 19.32 | 51.10 | 11.63 | 66.80 | 11.42 |
| js/nbody | 29.49 | 17.55 | 15.32 | 20.58 | 15.59 |
| js/arrays | 10.77 | 4.68 | 2.97 | 5.13 | 3.04 |
| **geometric mean** | **4.982** | **2.358** | **1.668** | **3.230** | **2.216** |
