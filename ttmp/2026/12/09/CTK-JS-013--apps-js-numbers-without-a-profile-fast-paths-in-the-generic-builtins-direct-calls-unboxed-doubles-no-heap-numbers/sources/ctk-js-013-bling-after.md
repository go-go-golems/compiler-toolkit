# Benchmarks: ctk-js-013-bling-after

- **Run:** 2026-12-09 23:00 UTC, commit e3ec057+; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.36 2.39 2.97 → 2 2.32 2.88.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 311 | 706 | 191 | 238 |
| js/loop | 313 | 1257 | 89.4 | 308 |
| js/gcd | 389 | 526 | 326 | 395 |
| js/collatz | 129 | 721 | 328 | 407 |
| js/primes | 400 | 1006 | 411 | 753 |
| js/mandel | 30.8~ | 114 | 11.8 | 37.7 |
| js/series | 26.0~ | 117 | 11.8 | 36.9 |
| js/strbuild | 68.9 | 236 | 407 | 650 |
| js/numstr | 315 | 900 | 1530 | 1777 |
| js/closures | 43.0~ | 182 | 151 | 284 |
| js/trycatch | 801 | 474 | 26.2 | 59.6 |
| js/strsearch | 344 | 350 | 656 | 749 |
| js/startup | 17.3~ | 20.3~ | 2.33 | 20.6 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 216 |
| js/loop | 294 | 1235 | 87.1 | 285 |
| js/gcd | 370 | 504 | 324 | 372 |
| js/collatz | 110 | 700 | 326 | 385 |
| js/primes | 382 | 985 | 409 | 731 |
| js/mandel | 11.9 | 91.6 | 9.43 | 16.0 |
| js/series | 7.71 | 95.6 | 9.43 | 14.6 |
| js/strbuild | 49.1 | 214 | 405 | 627 |
| js/numstr | 293 | 875 | 1528 | 1754 |
| js/closures | 23.5 | 161 | 149 | 260 |
| js/trycatch | 782 | 452 | 23.9 | 36.1 |
| js/strsearch | 324 | 328 | 653 | 726 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.23 |
| js/gcd | 0.74 | 0.64 | 0.74 |
| js/collatz | 0.16 | 0.47 | 0.55 |
| js/primes | 0.39 | 0.42 | 0.74 |
| js/mandel | 0.13 | 0.10 | 0.17 |
| js/series | 0.08 | 0.10 | 0.15 |
| js/strbuild | 0.23 | 1.89 | 2.93 |
| js/numstr | 0.34 | 1.75 | 2.00 |
| js/closures | 0.15 | 0.93 | 1.61 |
| js/trycatch | 1.73 | 0.05 | 0.08 |
| js/strsearch | 0.99 | 1.99 | 2.21 |
| **geometric mean** | **0.314** | **0.376** | **0.561** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 2.34 | 0.65 | 0.74 |
| js/loop | 4.20 | 0.30 | 0.97 |
| js/gcd | 1.36 | 0.87 | 1.00 |
| js/collatz | 6.37 | 2.96 | 3.50 |
| js/primes | 2.58 | 1.07 | 1.91 |
| js/mandel | 7.71 | 0.79 | 1.34 |
| js/series | 12.40 | 1.22 | 1.89 |
| js/strbuild | 4.36 | 8.24 | 12.76 |
| js/numstr | 2.98 | 5.21 | 5.98 |
| js/closures | 6.86 | 6.36 | 11.08 |
| js/trycatch | 0.58 | 0.03 | 0.05 |
| js/strsearch | 1.01 | 2.02 | 2.24 |
| **geometric mean** | **3.186** | **1.197** | **1.787** |
