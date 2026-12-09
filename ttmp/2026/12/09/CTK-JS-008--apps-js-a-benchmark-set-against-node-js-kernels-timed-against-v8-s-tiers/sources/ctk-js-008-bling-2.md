# Benchmarks: ctk-js-008-bling-2

- **Run:** 2026-12-09 06:40 UTC, commit d52fd32; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 0.66 2.05 2.35 → 1.6 1.83 2.17.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 310 | 705 | 1906 | 713 | 896 | 1223 |
| js/loop | 313 | 1256 | 2512 | 1977 | 2114 | 884 |
| js/gcd | 389 | 526 | 618 | 356 | 432 | 706 |
| js/collatz | 128 | 721 | 1413 | 753 | 736 | 847 |
| js/primes | 400 | 1005 | 2456 | 1119 | 572 | 717 |
| js/mandel | 30.0 | 113 | 191 | 402 | 1017 | 666 |
| js/series | 26.6 | 118 | 200 | 369 | 1136 | 682 |
| js/strbuild | 67.6 | 235 | 380 | 526 | 1244 | 609 |
| js/numstr | 312 | 899 | 1440 | 1562 | 1663 | 832 |
| js/closures | 43.1~ | 182 | 402 | 272 | 904 | 819 |
| js/trycatch | 801 | 476 | 460 | 83.6 | 123 | 691 |
| js/strsearch | 342 | 348 | 352 | 600 | 625 | 499 |
| js/startup | 17.1 | 19.4 | 19.1 | 2.01 | 18.6~ | 383 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 1885 | 710 | 876 | 208793* |
| js/loop | 294 | 1236 | 2491 | 1975 | 2093 | 248389* |
| js/gcd | 370 | 506 | 597 | 354 | 406 | 47348* |
| js/collatz | 110 | 699 | 1391 | 751 | 717 | 153579* |
| js/primes | 382 | 983 | 2436 | 1117 | 552 | 329881* |
| js/mandel | 11.7 | 92.0 | 169 | 400 | 966 | 15389* |
| js/series | 7.63 | 96.2 | 179 | 367 | 1088 | 14954* |
| js/strbuild | 48.6 | 214 | 359 | 524 | 1198 | 32952* |
| js/numstr | 289 | 873 | 1416 | 1560 | 1628 | 88326* |
| js/closures | 24.1 | 162 | 381 | 270 | 853 | 41623* |
| js/trycatch | 781 | 454 | 441 | 81.6 | 99.8 | 29992* |
| js/strsearch | 324 | 327 | 332 | 597 | 603 | 2084* |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 2.75 | 1.04 | 1.28 | 304.99 |
| js/loop | 0.24 | 2.02 | 1.60 | 1.69 | 201.02 |
| js/gcd | 0.73 | 1.18 | 0.70 | 0.80 | 93.65 |
| js/collatz | 0.16 | 1.99 | 1.07 | 1.02 | 219.59 |
| js/primes | 0.39 | 2.48 | 1.14 | 0.56 | 335.60 |
| js/mandel | 0.13 | 1.84 | 4.35 | 10.50 | 167.21 |
| js/series | 0.08 | 1.86 | 3.81 | 11.32 | 155.48 |
| js/strbuild | 0.23 | 1.68 | 2.45 | 5.59 | 153.86 |
| js/numstr | 0.33 | 1.62 | 1.79 | 1.86 | 101.15 |
| js/closures | 0.15 | 2.36 | 1.67 | 5.28 | 257.34 |
| js/trycatch | 1.72 | 0.97 | 0.18 | 0.22 | 66.02 |
| js/strsearch | 0.99 | 1.01 | 1.82 | 1.84 | 6.36 |
| **geometric mean** | **0.313** | **1.726** | **1.399** | **1.928** | **127.533** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 6.45 | 2.43 | 3.00 | 714.38 |
| js/loop | 4.20 | 8.46 | 6.71 | 7.11 | 843.89 |
| js/gcd | 1.37 | 1.61 | 0.96 | 1.10 | 127.91 |
| js/collatz | 6.36 | 12.65 | 6.83 | 6.52 | 1397.03 |
| js/primes | 2.58 | 6.38 | 2.93 | 1.44 | 864.27 |
| js/mandel | 7.87 | 14.47 | 34.20 | 82.57 | 1315.24 |
| js/series | 12.60 | 23.43 | 48.06 | 142.60 | 1959.18 |
| js/strbuild | 4.41 | 7.39 | 10.79 | 24.64 | 677.97 |
| js/numstr | 3.02 | 4.89 | 5.39 | 5.63 | 305.20 |
| js/closures | 6.71 | 15.82 | 11.20 | 35.42 | 1727.42 |
| js/trycatch | 0.58 | 0.56 | 0.10 | 0.13 | 38.38 |
| js/strsearch | 1.01 | 1.02 | 1.84 | 1.86 | 6.43 |
| **geometric mean** | **3.198** | **5.518** | **4.474** | **6.167** | **407.836** |
