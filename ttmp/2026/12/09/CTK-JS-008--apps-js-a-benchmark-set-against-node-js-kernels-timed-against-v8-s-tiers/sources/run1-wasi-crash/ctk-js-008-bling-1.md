# Benchmarks: ctk-js-008-bling-1

- **Run:** 2026-12-09 06:21 UTC, commit 290e45e; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 0.83 1.09 1.48 → 4.33 2.19 1.78.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** **6 cell(s) failed**: js/gcd ours-wasm host (exit SIGSEGV); js/mandel ours-wasm host (exit SIGSEGV); js/series ours-wasm host (exit SIGSEGV); js/strbuild ours-wasm host (exit SIGSEGV); js/numstr ours-wasm host (exit SIGSEGV); js/closures ours-wasm host (exit SIGSEGV).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 311 | 706 | 1907 | 713 | 896 | 1216 |
| js/loop | 313 | 1256 | 2507 | 1982 | 2120 | 877 |
| js/gcd | 389 | 526 | 618 | 356 | 434! | 701 |
| js/collatz | 130 | 721 | 1413 | 754 | 739 | 851 |
| js/primes | 401 | 1005 | 2453 | 1122 | 573 | 733 |
| js/mandel | 31.0~ | 115 | 191 | 396 | failed | 675 |
| js/series | 26.3~ | 119 | 201 | 362 | 1129! | 684 |
| js/strbuild | 68.6 | 236 | 380 | 521 | 1238! | 604~ |
| js/numstr | 312 | 895 | 1443 | 1559 | failed | 830 |
| js/closures | 45.4~ | 183 | 403 | 269 | failed | 815 |
| js/trycatch | 802 | 477 | 462 | 81.3 | 123 | 690 |
| js/strsearch | 345 | 348 | 352 | 599 | 626 | 494 |
| js/startup | 17.0~ | 21.8~ | 20.2 | 2.39~ | 20.3 | 384 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 684 | 1886 | 710 | 875 | 207220* |
| js/loop | 295 | 1235 | 2486 | 1979 | 2098 | 245287* |
| js/gcd | 370 | 505 | 598 | 354 |  | 47185* |
| js/collatz | 110 | 700 | 1391 | 751 | 718 | 155881* |
| js/primes | 382 | 983 | 2431 | 1120 | 552 | 348325* |
| js/mandel | 12.4 | 91.5 | 169 | 393 |  | 15708* |
| js/series | 7.71 | 95.7 | 179 | 360 |  | 15152* |
| js/strbuild | 48.7 | 214 | 360 | 518 |  | 32607* |
| js/numstr | 291 | 869 | 1418 | 1557 |  | 88219* |
| js/closures | 25.7 | 161 | 382 | 267 |  | 42271* |
| js/trycatch | 782 | 454 | 441 | 78.9 | 97.5 | 30065* |
| js/strsearch | 324 | 328 | 332 | 597 | 605 | 2111* |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 2.76 | 1.04 | 1.28 | 302.92 |
| js/loop | 0.24 | 2.01 | 1.60 | 1.70 | 198.68 |
| js/gcd | 0.73 | 1.18 | 0.70 |  | 93.43 |
| js/collatz | 0.16 | 1.99 | 1.07 | 1.03 | 222.65 |
| js/primes | 0.39 | 2.47 | 1.14 | 0.56 | 354.35 |
| js/mandel | 0.14 | 1.85 | 4.30 |  | 171.74 |
| js/series | 0.08 | 1.87 | 3.76 |  | 158.37 |
| js/strbuild | 0.23 | 1.68 | 2.42 |  | 152.08 |
| js/numstr | 0.33 | 1.63 | 1.79 |  | 101.53 |
| js/closures | 0.16 | 2.37 | 1.65 |  | 261.75 |
| js/trycatch | 1.72 | 0.97 | 0.17 | 0.22 | 66.27 |
| js/strsearch | 0.99 | 1.01 | 1.82 | 1.85 | 6.44 |
| **geometric mean** | **0.317** | **1.729** | **1.391** | **0.890** | **128.785** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 6.45 | 2.43 | 3.00 | 709.31 |
| js/loop | 4.19 | 8.44 | 6.72 | 7.12 | 832.73 |
| js/gcd | 1.36 | 1.61 | 0.96 |  | 127.50 |
| js/collatz | 6.37 | 12.65 | 6.83 | 6.53 | 1417.71 |
| js/primes | 2.57 | 6.36 | 2.93 | 1.44 | 911.78 |
| js/mandel | 7.39 | 13.66 | 31.76 |  | 1268.69 |
| js/series | 12.42 | 23.26 | 46.72 |  | 1966.39 |
| js/strbuild | 4.40 | 7.38 | 10.64 |  | 669.31 |
| js/numstr | 2.99 | 4.88 | 5.36 |  | 303.63 |
| js/closures | 6.27 | 14.84 | 10.36 |  | 1642.43 |
| js/trycatch | 0.58 | 0.56 | 0.10 | 0.12 | 38.43 |
| js/strsearch | 1.01 | 1.02 | 1.84 | 1.87 | 6.51 |
| **geometric mean** | **3.156** | **5.454** | **4.388** | **1.899** | **406.386** |
