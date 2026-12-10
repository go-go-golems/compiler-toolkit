# Benchmarks: ctk-js-014-bling-after

- **Run:** 2026-12-10 02:02 UTC, commit 0eeebae; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.26 3.85 6.65 → 1.17 2.82 5.87.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 707 | 191 | 235 | 191 | 235 |
| js/loop | 311 | 1255 | 89.1 | 305 | 89.1 | 305 |
| js/gcd | 388 | 527 | 326 | 393 | 228 | 248 |
| js/collatz | 126 | 720 | 328 | 405 | 119 | 301 |
| js/primes | 399 | 1003 | 411 | 751 | 398 | 434 |
| js/mandel | 28.8 | 112 | 11.6 | 36.0 | 11.4 | 36.6 |
| js/series | 26.5~ | 117 | 11.4 | 34.6 | 11.4 | 34.5 |
| js/strbuild | 66.5 | 234 | 408 | 644 | 370 | 623 |
| js/numstr | 313 | 897 | 1526 | 1777 | 1500 | 1746 |
| js/closures | 42.3 | 181 | 150 | 280 | 101 | 173 |
| js/trycatch | 797 | 474 | 25.6 | 58.4 | 23.9 | 58.0 |
| js/strsearch | 341 | 348 | 655 | 748 | 655 | 748 |
| js/startup | 16.4 | 19.8 | 2.08~ | 20.8~ | 2.31~ | 20.0 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 687 | 189 | 215 | 189 | 215 |
| js/loop | 294 | 1235 | 87.0 | 285 | 86.7 | 284 |
| js/gcd | 370 | 506 | 324 | 372 | 226 | 227 |
| js/collatz | 109 | 700 | 326 | 384 | 116 | 281 |
| js/primes | 381 | 983 | 409 | 731 | 396 | 413 |
| js/mandel | 11.5 | 91.6 | 9.52 | 15.6 | 9.13 | 15.8 |
| js/series | 9.38 | 96.6 | 9.35 | 14.3 | 9.12 | 14.1 |
| js/strbuild | 48.4 | 214 | 406 | 622 | 367 | 600 |
| js/numstr | 292 | 871 | 1524 | 1753 | 1498 | 1723 |
| js/closures | 22.4 | 161 | 148 | 258 | 99.0 | 150 |
| js/trycatch | 779 | 454 | 23.5 | 35.8 | 21.6 | 35.5 |
| js/strsearch | 324 | 327 | 653 | 726 | 652 | 726 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.42 | 0.27 | 0.31 | 0.27 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.23 | 0.07 | 0.23 |
| js/gcd | 0.73 | 0.64 | 0.74 | 0.45 | 0.45 |
| js/collatz | 0.16 | 0.47 | 0.55 | 0.17 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.74 | 0.40 | 0.42 |
| js/mandel | 0.13 | 0.10 | 0.17 | 0.10 | 0.17 |
| js/series | 0.10 | 0.10 | 0.15 | 0.09 | 0.15 |
| js/strbuild | 0.23 | 1.89 | 2.90 | 1.71 | 2.80 |
| js/numstr | 0.33 | 1.75 | 2.01 | 1.72 | 1.98 |
| js/closures | 0.14 | 0.92 | 1.61 | 0.62 | 0.94 |
| js/trycatch | 1.72 | 0.05 | 0.08 | 0.05 | 0.08 |
| js/strsearch | 0.99 | 2.00 | 2.22 | 1.99 | 2.22 |
| **geometric mean** | **0.316** | **0.374** | **0.557** | **0.314** | **0.473** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.74 | 0.65 | 0.74 |
| js/loop | 4.19 | 0.30 | 0.97 | 0.29 | 0.97 |
| js/gcd | 1.37 | 0.87 | 1.01 | 0.61 | 0.61 |
| js/collatz | 6.40 | 2.98 | 3.51 | 1.07 | 2.57 |
| js/primes | 2.58 | 1.07 | 1.92 | 1.04 | 1.08 |
| js/mandel | 7.96 | 0.83 | 1.35 | 0.79 | 1.37 |
| js/series | 10.30 | 1.00 | 1.53 | 0.97 | 1.51 |
| js/strbuild | 4.42 | 8.38 | 12.84 | 7.58 | 12.39 |
| js/numstr | 2.99 | 5.23 | 6.01 | 5.14 | 5.91 |
| js/closures | 7.17 | 6.59 | 11.54 | 4.42 | 6.72 |
| js/trycatch | 0.58 | 0.03 | 0.05 | 0.03 | 0.05 |
| js/strsearch | 1.01 | 2.02 | 2.25 | 2.02 | 2.25 |
| **geometric mean** | **3.167** | **1.186** | **1.766** | **0.996** | **1.497** |
