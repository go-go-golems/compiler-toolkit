# Benchmarks: ctk-js-007-bling-after

- **Run:** 2026-12-10 07:51 UTC, commit e399751; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.14 0.78 0.59 → 1.03 0.97 0.75.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 704 | 191 | 190 | 236 | 236 |
| js/loop | 312 | 1256 | 89.1 | 88.3 | 311 | 308 |
| js/gcd | 389 | 525 | 326 | 227 | 392 | 248 |
| js/collatz | 127 | 719 | 328 | 116 | 405 | 300 |
| js/primes | 399 | 1004 | 411 | 397 | 752 | 436 |
| js/mandel | 29.3 | 112 | 11.5 | 10.7 | 36.1 | 36.3 |
| js/series | 24.7~ | 116 | 11.6 | 10.6 | 34.6 | 35.6 |
| js/strbuild | 66.7 | 235 | 338 | 302 | 485 | 456 |
| js/numstr | 313 | 899 | 1005 | 905 | 704 | 549 |
| js/closures | 42.3 | 181 | 147 | 99.9 | 284 | 172 |
| js/trycatch | 795 | 473 | 25.5 | 23.0 | 59.8 | 61.3 |
| js/strsearch | 342 | 348 | 605 | 648 | 738 | 737 |
| js/props | 202 | 4042 | 3073 | 2634 | 4916 | 3780 |
| js/sched | 167 | 2917 | 2540 | 1737 | 3328 | 1734 |
| js/nbody | 155 | 4032 | 2486 | 2078 | 2916 | 2134 |
| js/arrays | 219 | 2155 | 917 | 603 | 1039 | 626 |
| js/startup | 16.6~ | 19.9 | 2.14~ | 1.48~ | 19.6 | 20.2~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 189 | 215 | 216 |
| js/loop | 295 | 1235 | 86.9 | 86.8 | 290 | 287 |
| js/gcd | 370 | 505 | 324 | 226 | 372 | 227 |
| js/collatz | 109 | 699 | 326 | 115 | 384 | 279 |
| js/primes | 381 | 983 | 409 | 396 | 731 | 415 |
| js/mandel | 11.9 | 91.8 | 9.37 | 9.21 | 15.6 | 15.8 |
| js/series | 7.45 | 95.5 | 9.49 | 9.13 | 14.2 | 14.2 |
| js/strbuild | 48.5 | 215 | 335 | 300 | 463 | 433 |
| js/numstr | 291 | 874 | 1003 | 903 | 681 | 526 |
| js/closures | 23.4 | 161 | 145 | 98.4 | 261 | 149 |
| js/trycatch | 777 | 452 | 23.3 | 21.5 | 38.4 | 37.8 |
| js/strsearch | 324 | 327 | 603 | 646 | 717 | 716 |
| js/props | 183 | 4021 | 3071 | 2633 | 4894 | 3757 |
| js/sched | 148 | 2896 | 2538 | 1736 | 3305 | 1712 |
| js/nbody | 136 | 4009 | 2484 | 2076 | 2894 | 2108 |
| js/arrays | 200 | 2133 | 915 | 602 | 1016 | 603 |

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
| js/strbuild | 0.23 | 1.56 | 1.40 | 2.16 | 2.02 |
| js/numstr | 0.33 | 1.15 | 1.03 | 0.78 | 0.60 |
| js/closures | 0.15 | 0.90 | 0.61 | 1.62 | 0.93 |
| js/trycatch | 1.72 | 0.05 | 0.05 | 0.08 | 0.08 |
| js/strsearch | 0.99 | 1.84 | 1.98 | 2.19 | 2.19 |
| js/props | 0.05 | 0.76 | 0.65 | 1.22 | 0.93 |
| js/sched | 0.05 | 0.88 | 0.60 | 1.14 | 0.59 |
| js/nbody | 0.03 | 0.62 | 0.52 | 0.72 | 0.53 |
| js/arrays | 0.09 | 0.43 | 0.28 | 0.48 | 0.28 |
| **geometric mean** | **0.199** | **0.411** | **0.336** | **0.573** | **0.445** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.19 | 0.30 | 0.29 | 0.98 | 0.98 |
| js/gcd | 1.36 | 0.88 | 0.61 | 1.01 | 0.61 |
| js/collatz | 6.39 | 2.98 | 1.05 | 3.52 | 2.56 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.09 |
| js/mandel | 7.72 | 0.79 | 0.77 | 1.31 | 1.33 |
| js/series | 12.82 | 1.27 | 1.23 | 1.90 | 1.90 |
| js/strbuild | 4.42 | 6.91 | 6.19 | 9.55 | 8.93 |
| js/numstr | 3.00 | 3.45 | 3.10 | 2.34 | 1.81 |
| js/closures | 6.89 | 6.19 | 4.21 | 11.19 | 6.39 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 1.86 | 2.00 | 2.21 | 2.21 |
| js/props | 22.01 | 16.81 | 14.41 | 26.79 | 20.56 |
| js/sched | 19.51 | 17.10 | 11.70 | 22.27 | 11.54 |
| js/nbody | 29.41 | 18.22 | 15.23 | 21.23 | 15.46 |
| js/arrays | 10.68 | 4.58 | 3.01 | 5.09 | 3.02 |
| **geometric mean** | **5.013** | **2.062** | **1.684** | **2.874** | **2.233** |
