# Benchmarks: ctk-js-014-bling-before

- **Run:** 2026-12-09 23:59 UTC, commit 16c958e; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.26 4.42 4.91 → 7.26 4.91 5.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 311 | 706 | 192 | 236 |
| js/loop | 312 | 1255 | 89.5 | 305 |
| js/gcd | 388 | 527 | 326 | 393 |
| js/collatz | 129 | 721 | 328 | 405 |
| js/primes | 400 | 1004 | 411 | 751 |
| js/mandel | 31.0~ | 114 | 11.9 | 36.6 |
| js/series | 25.1~ | 117 | 11.8 | 34.6~ |
| js/strbuild | 67.2 | 236 | 407 | 643 |
| js/numstr | 314 | 894 | 1528 | 1780 |
| js/closures | 42.2~ | 183 | 152 | 281 |
| js/trycatch | 797 | 477 | 25.9 | 58.6~ |
| js/strsearch | 343 | 351 | 656 | 748 |
| js/startup | 18.7~ | 20.8~ | 3.19~ | 20.8~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 292 | 686 | 189 | 215 |
| js/loop | 295 | 1234 | 86.3 | 285 |
| js/gcd | 369 | 506 | 323 | 372 |
| js/collatz | 110 | 699 | 325 | 384 |
| js/primes | 381 | 984 | 408 | 730 |
| js/mandel | 12.1 | 91.5 | 8.67 | 15.7 |
| js/series | 7.43 | 95.6 | 8.63 | 14.0 |
| js/strbuild | 48.5 | 214 | 404 | 620 |
| js/numstr | 291 | 868 | 1525 | 1756 |
| js/closures | 23.6 | 161 | 149 | 258 |
| js/trycatch | 777 | 455 | 22.7 | 35.9 |
| js/strsearch | 324 | 328 | 653 | 727 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.43 | 0.27 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.23 |
| js/gcd | 0.73 | 0.64 | 0.74 |
| js/collatz | 0.16 | 0.46 | 0.55 |
| js/primes | 0.39 | 0.41 | 0.74 |
| js/mandel | 0.13 | 0.09 | 0.17 |
| js/series | 0.08 | 0.09 | 0.15 |
| js/strbuild | 0.23 | 1.89 | 2.90 |
| js/numstr | 0.34 | 1.76 | 2.02 |
| js/closures | 0.15 | 0.93 | 1.60 |
| js/trycatch | 1.71 | 0.05 | 0.08 |
| js/strsearch | 0.99 | 1.99 | 2.21 |
| **geometric mean** | **0.313** | **0.368** | **0.557** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.74 |
| js/loop | 4.19 | 0.29 | 0.97 |
| js/gcd | 1.37 | 0.87 | 1.01 |
| js/collatz | 6.34 | 2.95 | 3.49 |
| js/primes | 2.58 | 1.07 | 1.91 |
| js/mandel | 7.55 | 0.72 | 1.29 |
| js/series | 12.85 | 1.16 | 1.89 |
| js/strbuild | 4.42 | 8.34 | 12.80 |
| js/numstr | 2.98 | 5.23 | 6.03 |
| js/closures | 6.83 | 6.33 | 10.95 |
| js/trycatch | 0.59 | 0.03 | 0.05 |
| js/strsearch | 1.01 | 2.02 | 2.24 |
| **geometric mean** | **3.197** | **1.177** | **1.782** |
