# Benchmarks: ctk-js-008-uu-2

- **Run:** 2026-12-09 06:40 UTC, commit d52fd32; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 5.15 7.99 6.93 → 5.93 4.47 5.45.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3794 MHz over the rounds; other reserved CPUs at most 0.6 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1444 | 4190 | 1135 | 967 | 2270 |
| js/loop | 481 | 3071 | 4766 | 2596 | 4908 | 1565 |
| js/gcd | 572 | 806 | 1189 | 548 | 696 | 1190 |
| js/collatz | 274 | 1586 | 2897 | 1485 | 1281 | 1519 |
| js/primes | 1034 | 2180 | 5049 | 2051 | 1222 | 1237 |
| js/mandel | 48.3~ | 256 | 362 | 736 | 2453 | 1093 |
| js/series | 54.5~ | 300 | 457 | 753 | 2689 | 1199 |
| js/strbuild | 119 | 668 | 849 | 1081~ | 2622 | 975~ |
| js/numstr | 806 | 2690 | 3422 | 3585 | 3362 | 1516~ |
| js/closures | 72.2~ | 391 | 709 | 601~ | 1980~ | 1431~ |
| js/trycatch | 1801 | 1119 | 1111 | 175 | 241 | 1144~ |
| js/strsearch | 307 | 319 | 324 | 1481 | 1010 | 756 |
| js/startup | 29.7~ | 35.5 | 35.2~ | 2.98~ | 33.6 | 573 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1407 | 4157 | 1132 | 934 | 421491* |
| js/loop | 450 | 3034 | 4732 | 2593 | 4874 | 491796* |
| js/gcd | 543 | 772 | 1155 | 545 | 649 | 91238* |
| js/collatz | 245 | 1552 | 2862 | 1482 | 1249 | 314636* |
| js/primes | 1005 | 2145 | 5015 | 2048 | 1186 | 652303* |
| js/mandel | 17.5 | 220 | 327 | 733 | 2350 | 28495* |
| js/series | 24.4 | 264 | 422 | 750 | 2590 | 30966* |
| js/strbuild | 89.6 | 631 | 813 | 1078 | 2532 | 57823* |
| js/numstr | 770 | 2650 | 3382 | 3582 | 3304 | 182944* |
| js/closures | 41.2 | 355 | 673 | 598 | 1886 | 82845* |
| js/trycatch | 1767 | 1081 | 1073 | 172 | 202 | 55903* |
| js/strsearch | 276 | 285 | 288 | 1478 | 973 | 3385* |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 2.95 | 0.80 | 0.66 | 299.50 |
| js/loop | 0.15 | 1.56 | 0.85 | 1.61 | 162.08 |
| js/gcd | 0.70 | 1.50 | 0.71 | 0.84 | 118.21 |
| js/collatz | 0.16 | 1.84 | 0.96 | 0.80 | 202.76 |
| js/primes | 0.47 | 2.34 | 0.95 | 0.55 | 304.06 |
| js/mandel | 0.08 | 1.48 | 3.32 | 10.66 | 129.24 |
| js/series | 0.09 | 1.60 | 2.84 | 9.80 | 117.19 |
| js/strbuild | 0.14 | 1.29 | 1.71 | 4.01 | 91.61 |
| js/numstr | 0.29 | 1.28 | 1.35 | 1.25 | 69.03 |
| js/closures | 0.12 | 1.89 | 1.68 | 5.31 | 233.19 |
| js/trycatch | 1.63 | 0.99 | 0.16 | 0.19 | 51.69 |
| js/strsearch | 0.97 | 1.01 | 5.19 | 3.42 | 11.89 |
| **geometric mean** | **0.262** | **1.567** | **1.241** | **1.727** | **114.074** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.17 | 12.31 | 3.35 | 2.77 | 1248.44 |
| js/loop | 6.74 | 10.51 | 5.76 | 10.83 | 1092.26 |
| js/gcd | 1.42 | 2.13 | 1.00 | 1.20 | 168.09 |
| js/collatz | 6.33 | 11.67 | 6.04 | 5.09 | 1282.57 |
| js/primes | 2.13 | 4.99 | 2.04 | 1.18 | 649.07 |
| js/mandel | 12.63 | 18.70 | 41.98 | 134.61 | 1632.01 |
| js/series | 10.81 | 17.26 | 30.70 | 106.00 | 1267.14 |
| js/strbuild | 7.04 | 9.07 | 12.03 | 28.25 | 645.02 |
| js/numstr | 3.44 | 4.39 | 4.65 | 4.29 | 237.59 |
| js/closures | 8.63 | 16.34 | 14.51 | 45.80 | 2011.87 |
| js/trycatch | 0.61 | 0.61 | 0.10 | 0.11 | 31.64 |
| js/strsearch | 1.03 | 1.04 | 5.35 | 3.52 | 12.26 |
| **geometric mean** | **3.822** | **5.991** | **4.744** | **6.602** | **435.993** |
