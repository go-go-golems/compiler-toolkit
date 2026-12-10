# Benchmarks: ctk-js-013-bling-before

- **Run:** 2026-12-09 21:44 UTC, commit b2ba1e4; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.45 2.69 3.25 → 1.03 1.93 2.85.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 311 | 705 | 925 | 1263 |
| js/loop | 312 | 1255 | 2681 | 5044 |
| js/gcd | 389 | 526 | 379 | 482 |
| js/collatz | 128 | 720 | 917 | 1288 |
| js/primes | 400 | 1004 | 1520 | 1533 |
| js/mandel | 29.8~ | 112 | 272 | 433 |
| js/series | 24.7~ | 118 | 278 | 665 |
| js/strbuild | 67.8 | 235 | 538 | 866 |
| js/numstr | 313 | 895 | 1889 | 2291 |
| js/closures | 41.6 | 182 | 203 | 391 |
| js/trycatch | 798 | 474 | 93.7 | 188 |
| js/strsearch | 342 | 349 | 657 | 757 |
| js/startup | 17.0~ | 20.8 | 2.37~ | 19.6 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 292 | 685 | 923 | 1242 |
| js/loop | 294 | 1235 | 2678 | 5021 |
| js/gcd | 370 | 505 | 376 | 460 |
| js/collatz | 110 | 700 | 914 | 1266 |
| js/primes | 381 | 983 | 1518 | 1512 |
| js/mandel | 11.8 | 91.6 | 270 | 409 |
| js/series | 7.45 | 95.7 | 275 | 642 |
| js/strbuild | 48.5 | 214 | 536 | 844 |
| js/numstr | 291 | 870 | 1887 | 2267 |
| js/closures | 23.0 | 161 | 201 | 369 |
| js/trycatch | 778 | 452 | 91.3 | 166 |
| js/strsearch | 324 | 328 | 654 | 734 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.43 | 1.35 | 1.81 |
| js/loop | 0.24 | 2.17 | 4.07 |
| js/gcd | 0.73 | 0.74 | 0.91 |
| js/collatz | 0.16 | 1.31 | 1.81 |
| js/primes | 0.39 | 1.54 | 1.54 |
| js/mandel | 0.13 | 2.94 | 4.46 |
| js/series | 0.08 | 2.88 | 6.71 |
| js/strbuild | 0.23 | 2.50 | 3.94 |
| js/numstr | 0.33 | 2.17 | 2.61 |
| js/closures | 0.14 | 1.25 | 2.30 |
| js/trycatch | 1.72 | 0.20 | 0.37 |
| js/strsearch | 0.99 | 2.00 | 2.24 |
| **geometric mean** | **0.312** | **1.470** | **2.169** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 2.35 | 3.16 | 4.25 |
| js/loop | 4.19 | 9.10 | 17.05 |
| js/gcd | 1.37 | 1.02 | 1.24 |
| js/collatz | 6.35 | 8.29 | 11.47 |
| js/primes | 2.58 | 3.98 | 3.97 |
| js/mandel | 7.75 | 22.79 | 34.58 |
| js/series | 12.85 | 36.96 | 86.22 |
| js/strbuild | 4.42 | 11.05 | 17.42 |
| js/numstr | 2.99 | 6.49 | 7.80 |
| js/closures | 6.99 | 8.73 | 16.05 |
| js/trycatch | 0.58 | 0.12 | 0.21 |
| js/strsearch | 1.01 | 2.02 | 2.27 |
| **geometric mean** | **3.208** | **4.715** | **6.957** |
