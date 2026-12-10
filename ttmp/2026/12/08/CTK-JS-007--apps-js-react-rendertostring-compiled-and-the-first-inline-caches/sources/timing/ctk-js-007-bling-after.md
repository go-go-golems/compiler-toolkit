# Benchmarks: ctk-js-007-bling-after

- **Run:** 2026-12-10 05:57 UTC, commit d3e31b9; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.03 0.72 0.52 → 1.01 0.96 0.71.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 705 | 192 | 190 | 236 | 237 |
| js/loop | 311 | 1255 | 89.1 | 88.1 | 304 | 307 |
| js/gcd | 387 | 526 | 327 | 227 | 394 | 250 |
| js/collatz | 126 | 721 | 327 | 117 | 405 | 300 |
| js/primes | 399 | 1005 | 411 | 397 | 752 | 436 |
| js/mandel | 28.6 | 113 | 11.4 | 10.7 | 35.9 | 37.1 |
| js/series | 25.2~ | 117 | 11.4 | 10.6 | 35.2 | 35.6 |
| js/strbuild | 65.9 | 235 | 331 | 301 | 471 | 440 |
| js/numstr | 313 | 899 | 932 | 903 | 594 | 547 |
| js/closures | 40.7~ | 182 | 149 | 100.0 | 282 | 172 |
| js/trycatch | 798 | 474 | 26.2~ | 23.8 | 62.1 | 61.3 |
| js/strsearch | 341 | 347 | 649 | 595 | 737 | 739 |
| js/props | 201 | 4040 | 2826 | 2623 | 4469 | 3805 |
| js/sched | 167 | 2893 | 2136 | 1746 | 2656 | 1734 |
| js/nbody | 154 | 4034 | 2460 | 2094 | 2855 | 2134 |
| js/arrays | 216 | 2159 | 928 | 588 | 1042 | 624 |
| js/startup | 16.6~ | 19.5~ | 2.14~ | 1.43~ | 19.6 | 20.6~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 189 | 216 | 216 |
| js/loop | 294 | 1234 | 86.9 | 86.7 | 284 | 286 |
| js/gcd | 369 | 505 | 325 | 226 | 375 | 227 |
| js/collatz | 109 | 700 | 325 | 115 | 384 | 279 |
| js/primes | 381 | 985 | 409 | 396 | 731 | 414 |
| js/mandel | 11.4 | 90.9 | 9.31 | 9.26 | 15.6 | 15.8 |
| js/series | 7.44 | 95.5 | 9.30 | 9.19 | 14.4 | 14.1 |
| js/strbuild | 48.4 | 214 | 329 | 300 | 448 | 418 |
| js/numstr | 291 | 873 | 930 | 901 | 571 | 526 |
| js/closures | 23.0 | 161 | 147 | 98.5 | 259 | 149 |
| js/trycatch | 780 | 454 | 24.1 | 22.3 | 39.5 | 38.4 |
| js/strsearch | 323 | 327 | 647 | 593 | 716 | 717 |
| js/props | 182 | 4019 | 2824 | 2621 | 4447 | 3781 |
| js/sched | 149 | 2873 | 2134 | 1744 | 2634 | 1712 |
| js/nbody | 136 | 4011 | 2458 | 2093 | 2832 | 2109 |
| js/arrays | 197 | 2136 | 925 | 586 | 1020 | 600 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.28 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.07 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.64 | 0.45 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.46 | 0.16 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.12 | 0.10 | 0.10 | 0.17 | 0.17 |
| js/series | 0.08 | 0.10 | 0.10 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.54 | 1.40 | 2.09 | 1.95 |
| js/numstr | 0.33 | 1.06 | 1.03 | 0.65 | 0.60 |
| js/closures | 0.14 | 0.91 | 0.61 | 1.61 | 0.93 |
| js/trycatch | 1.72 | 0.05 | 0.05 | 0.09 | 0.08 |
| js/strsearch | 0.99 | 1.98 | 1.81 | 2.19 | 2.19 |
| js/props | 0.05 | 0.70 | 0.65 | 1.11 | 0.94 |
| js/sched | 0.05 | 0.74 | 0.61 | 0.92 | 0.60 |
| js/nbody | 0.03 | 0.61 | 0.52 | 0.71 | 0.53 |
| js/arrays | 0.09 | 0.43 | 0.27 | 0.48 | 0.28 |
| **geometric mean** | **0.199** | **0.405** | **0.335** | **0.555** | **0.445** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.20 | 0.30 | 0.29 | 0.97 | 0.97 |
| js/gcd | 1.37 | 0.88 | 0.61 | 1.01 | 0.61 |
| js/collatz | 6.41 | 2.98 | 1.06 | 3.52 | 2.56 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.09 |
| js/mandel | 8.01 | 0.82 | 0.82 | 1.37 | 1.39 |
| js/series | 12.84 | 1.25 | 1.24 | 1.93 | 1.89 |
| js/strbuild | 4.43 | 6.81 | 6.20 | 9.27 | 8.63 |
| js/numstr | 3.00 | 3.19 | 3.09 | 1.96 | 1.80 |
| js/closures | 7.03 | 6.38 | 4.29 | 11.31 | 6.50 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 2.00 | 1.83 | 2.21 | 2.22 |
| js/props | 22.10 | 15.53 | 14.42 | 24.46 | 20.79 |
| js/sched | 19.22 | 14.28 | 11.67 | 17.63 | 11.45 |
| js/nbody | 29.39 | 18.01 | 15.33 | 20.75 | 15.45 |
| js/arrays | 10.84 | 4.69 | 2.97 | 5.17 | 3.05 |
| **geometric mean** | **5.035** | **2.038** | **1.686** | **2.794** | **2.239** |
