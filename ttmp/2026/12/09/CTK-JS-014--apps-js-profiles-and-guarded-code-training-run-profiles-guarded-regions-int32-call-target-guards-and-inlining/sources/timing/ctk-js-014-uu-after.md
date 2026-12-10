# Benchmarks: ctk-js-014-uu-after

- **Run:** 2026-12-10 02:02 UTC, commit 0eeebae; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.35 4.22 11.79 → 1.77 2.69 9.15.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 367 | 1443 | 301 | 321 | 301 | 321 |
| js/loop | 479 | 3081 | 176 | 280 | 176 | 280 |
| js/gcd | 573 | 809 | 591 | 602 | 397 | 421 |
| js/collatz | 274 | 1585 | 755 | 745 | 231 | 484 |
| js/primes | 1034 | 2180 | 1070 | 1085 | 1045 | 1082 |
| js/mandel | 47.7 | 254 | 19.6 | 59.5 | 19.6 | 58.1 |
| js/series | 53.2~ | 296 | 22.9 | 55.9 | 22.8 | 56.4 |
| js/strbuild | 119 | 667 | 810 | 1117 | 711 | 1028 |
| js/numstr | 803 | 2684 | 3517 | 2953 | 3384 | 2943 |
| js/closures | 69.8 | 388 | 288 | 397 | 218~ | 281 |
| js/trycatch | 1787 | 1122 | 56.8 | 93.4 | 54.6 | 94.0 |
| js/strsearch | 306 | 320 | 1424 | 1156 | 1462 | 1121 |
| js/startup | 28.6 | 34.6 | 2.89 | 35.5 | 2.92 | 34.6 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 337 | 1407 | 298 | 286 | 298 | 286 |
| js/loop | 450 | 3047 | 173 | 245 | 173 | 245 |
| js/gcd | 543 | 773 | 588 | 567 | 394 | 386 |
| js/collatz | 245 | 1551 | 752 | 710 | 228 | 449 |
| js/primes | 1005 | 2146 | 1067 | 1050 | 1042 | 1046 |
| js/mandel | 17.6 | 220 | 16.7 | 23.0 | 16.6 | 23.4 |
| js/series | 24.3 | 261 | 20.0 | 21.3 | 19.8 | 21.4 |
| js/strbuild | 88.9 | 632 | 807 | 1079 | 708 | 992 |
| js/numstr | 767 | 2643 | 3514 | 2915 | 3381 | 2906 |
| js/closures | 41.2 | 353 | 285 | 359 | 215 | 243 |
| js/trycatch | 1755 | 1085 | 53.9 | 57.7 | 51.7 | 56.1 |
| js/strsearch | 276 | 285 | 1421 | 1119 | 1459 | 1084 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.21 | 0.20 | 0.21 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.08 | 0.06 | 0.08 |
| js/gcd | 0.70 | 0.76 | 0.73 | 0.51 | 0.50 |
| js/collatz | 0.16 | 0.48 | 0.46 | 0.15 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.08 | 0.10 | 0.08 | 0.11 |
| js/series | 0.09 | 0.08 | 0.08 | 0.08 | 0.08 |
| js/strbuild | 0.14 | 1.28 | 1.71 | 1.12 | 1.57 |
| js/numstr | 0.29 | 1.33 | 1.10 | 1.28 | 1.10 |
| js/closures | 0.12 | 0.81 | 1.02 | 0.61 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.05 | 0.05 |
| js/strsearch | 0.97 | 4.98 | 3.92 | 5.12 | 3.80 |
| **geometric mean** | **0.261** | **0.357** | **0.380** | **0.300** | **0.339** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.17 | 0.88 | 0.85 | 0.88 | 0.85 |
| js/loop | 6.77 | 0.38 | 0.54 | 0.38 | 0.54 |
| js/gcd | 1.42 | 1.08 | 1.05 | 0.73 | 0.71 |
| js/collatz | 6.33 | 3.07 | 2.90 | 0.93 | 1.83 |
| js/primes | 2.14 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.54 | 0.95 | 1.31 | 0.95 | 1.33 |
| js/series | 10.76 | 0.82 | 0.88 | 0.82 | 0.88 |
| js/strbuild | 7.11 | 9.07 | 12.14 | 7.96 | 11.15 |
| js/numstr | 3.45 | 4.58 | 3.80 | 4.41 | 3.79 |
| js/closures | 8.56 | 6.91 | 8.71 | 5.22 | 5.89 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 5.15 | 4.05 | 5.28 | 3.92 |
| **geometric mean** | **3.825** | **1.367** | **1.454** | **1.148** | **1.298** |
