# Benchmarks: ctk-js-013-uu-after

- **Run:** 2026-12-09 22:52 UTC, commit e3ec057+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 3.28 3.85 6.45 → 1.45 2.85 5.56.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 366 | 1438 | 323 | 322 |
| js/loop | 481 | 3079 | 176 | 280 |
| js/gcd | 573 | 812 | 614 | 603 |
| js/collatz | 274 | 1585 | 918 | 744 |
| js/primes | 1034 | 2183 | 1179 | 1086 |
| js/mandel | 47.1 | 255 | 19.6 | 57.2 |
| js/series | 53.4 | 298 | 22.9 | 57.9 |
| js/strbuild | 120 | 666 | 860 | 1113 |
| js/numstr | 801 | 2679 | 3706 | 2890 |
| js/closures | 71.4 | 386 | 294 | 402 |
| js/trycatch | 1784 | 1118 | 61.6 | 94.9 |
| js/strsearch | 305 | 320 | 1401 | 1154 |
| js/startup | 29.3~ | 34.6 | 2.88 | 35.0 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 337 | 1403 | 321 | 286 |
| js/loop | 450 | 3042 | 173 | 245 |
| js/gcd | 543 | 778 | 611 | 568 |
| js/collatz | 245 | 1552 | 915 | 709 |
| js/primes | 1005 | 2147 | 1176 | 1050 |
| js/mandel | 17.3 | 220 | 16.7 | 22.3 |
| js/series | 24.2 | 261 | 20.0 | 22.0 |
| js/strbuild | 89.3 | 632 | 857 | 1076 |
| js/numstr | 765 | 2639 | 3703 | 2852 |
| js/closures | 41.2 | 351 | 291 | 364 |
| js/trycatch | 1754 | 1084 | 58.7 | 57.6 |
| js/strsearch | 276 | 285 | 1398 | 1117 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.24 | 0.23 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.08 |
| js/gcd | 0.70 | 0.79 | 0.73 |
| js/collatz | 0.16 | 0.59 | 0.46 |
| js/primes | 0.47 | 0.55 | 0.49 |
| js/mandel | 0.08 | 0.08 | 0.10 |
| js/series | 0.09 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.36 | 1.70 |
| js/numstr | 0.29 | 1.40 | 1.08 |
| js/closures | 0.12 | 0.83 | 1.04 |
| js/trycatch | 1.62 | 0.05 | 0.05 |
| js/strsearch | 0.97 | 4.91 | 3.92 |
| **geometric mean** | **0.261** | **0.376** | **0.380** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 4.16 | 0.95 | 0.85 |
| js/loop | 6.76 | 0.38 | 0.54 |
| js/gcd | 1.43 | 1.13 | 1.05 |
| js/collatz | 6.34 | 3.74 | 2.90 |
| js/primes | 2.14 | 1.17 | 1.04 |
| js/mandel | 12.70 | 0.96 | 1.29 |
| js/series | 10.80 | 0.83 | 0.91 |
| js/strbuild | 7.08 | 9.60 | 12.06 |
| js/numstr | 3.45 | 4.84 | 3.73 |
| js/closures | 8.52 | 7.05 | 8.83 |
| js/trycatch | 0.62 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 5.07 | 4.05 |
| **geometric mean** | **3.829** | **1.440** | **1.456** |
