# Benchmarks: js016-before-main

- **Run:** 2026-12-10 12:46 UTC, commit e8172b7; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.23 0.72 0.58 → 1.02 0.83 0.65.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 310 | 191 | 190 |
| js/loop | 311 | 89.0 | 88.2 |
| js/gcd | 387 | 328 | 227 |
| js/collatz | 126 | 330 | 117 |
| js/primes | 398 | 411 | 397 |
| js/mandel | 29.1 | 11.4 | 10.6 |
| js/series | 24.8~ | 11.5~ | 10.7 |
| js/strbuild | 66.7 | 338 | 303 |
| js/numstr | 313 | 1007 | 900 |
| js/closures | 43.4 | 147 | 99.8 |
| js/trycatch | 795 | 25.5 | 23.1 |
| js/strsearch | 342 | 602 | 648 |
| js/props | 199 | 3039 | 2665 |
| js/sched | 168 | 2527 | 1748 |
| js/nbody | 154 | 2497 | 2095 |
| js/arrays | 218 | 918 | 603 |
| js/startup | 16.8 | 2.06 | 1.41~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 292 | 189 | 189 |
| js/loop | 295 | 86.9 | 86.8 |
| js/gcd | 370 | 326 | 226 |
| js/collatz | 110 | 328 | 115 |
| js/primes | 381 | 409 | 396 |
| js/mandel | 11.9 | 9.37 | 9.23 |
| js/series | 7.40 | 9.39 | 9.28 |
| js/strbuild | 48.4 | 336 | 302 |
| js/numstr | 291 | 1005 | 898 |
| js/closures | 25.6 | 144 | 98.4 |
| js/trycatch | 777 | 23.4 | 21.7 |
| js/strsearch | 324 | 600 | 647 |
| js/props | 182 | 3037 | 2664 |
| js/sched | 150 | 2524 | 1747 |
| js/nbody | 137 | 2495 | 2094 |
| js/arrays | 200 | 916 | 602 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo |
|---|---:|---:|
| js/fib | 0.65 | 0.65 |
| js/loop | 0.30 | 0.29 |
| js/gcd | 0.88 | 0.61 |
| js/collatz | 2.99 | 1.05 |
| js/primes | 1.07 | 1.04 |
| js/mandel | 0.79 | 0.77 |
| js/series | 1.27 | 1.26 |
| js/strbuild | 6.94 | 6.23 |
| js/numstr | 3.45 | 3.08 |
| js/closures | 5.65 | 3.85 |
| js/trycatch | 0.03 | 0.03 |
| js/strsearch | 1.86 | 2.00 |
| js/props | 16.70 | 14.65 |
| js/sched | 16.84 | 11.65 |
| js/nbody | 18.25 | 15.32 |
| js/arrays | 4.59 | 3.02 |
| **geometric mean** | **2.048** | **1.679** |
