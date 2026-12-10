# Benchmarks: ctk-js-013-uu-before

- **Run:** 2026-12-09 21:25 UTC, commit b2ba1e4; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.68 3.63 4.13 → 13.16 9.18 6.29.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3785–3793 MHz over the rounds; other reserved CPUs at most 2.9 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 375 | 1447 | 1154 | 1625 |
| js/loop | 484 | 3095 | 3216 | 6617 |
| js/gcd | 584 | 810 | 512 | 694 |
| js/collatz | 279 | 1603 | 1635 | 1955~ |
| js/primes | 1040 | 2196 | 2271~ | 2454 |
| js/mandel | 50.1~ | 259 | 436 | 684 |
| js/series | 57.2~ | 300 | 489 | 1204 |
| js/strbuild | 129~ | 675 | 1162 | 1457 |
| js/numstr | 816~ | 2692 | 4046 | 4085 |
| js/closures | 75.6~ | 391 | 391 | 623 |
| js/trycatch | 1786 | 1125 | 178 | 299 |
| js/strsearch | 312 | 326 | 1348 | 1137 |
| js/startup | 32.8~ | 38.2~ | 3.50~ | 38.9~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 339 | 1407 | 1150 | 1586 |
| js/loop | 451 | 3058 | 3213 | 6577 |
| js/gcd | 545 | 772 | 508 | 653 |
| js/collatz | 246 | 1564 | 1631 | 1910 |
| js/primes | 1006 | 2152 | 2268 | 2406 |
| js/mandel | 18.4 | 221 | 432 | 643 |
| js/series | 25.5 | 262 | 485 | 1162 |
| js/strbuild | 91.5 | 637 | 1159 | 1415 |
| js/numstr | 779 | 2645 | 4043 | 4042 |
| js/closures | 42.3 | 356 | 387 | 580 |
| js/trycatch | 1754 | 1085 | 174 | 259 |
| js/strsearch | 278 | 286 | 1344 | 1095 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.24 | 0.82 | 1.13 |
| js/loop | 0.15 | 1.05 | 2.15 |
| js/gcd | 0.71 | 0.66 | 0.85 |
| js/collatz | 0.16 | 1.04 | 1.22 |
| js/primes | 0.47 | 1.05 | 1.12 |
| js/mandel | 0.08 | 1.95 | 2.90 |
| js/series | 0.10 | 1.85 | 4.44 |
| js/strbuild | 0.14 | 1.82 | 2.22 |
| js/numstr | 0.29 | 1.53 | 1.53 |
| js/closures | 0.12 | 1.09 | 1.63 |
| js/trycatch | 1.62 | 0.16 | 0.24 |
| js/strsearch | 0.97 | 4.70 | 3.83 |
| **geometric mean** | **0.265** | **1.146** | **1.543** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 4.15 | 3.39 | 4.68 |
| js/loop | 6.78 | 7.12 | 14.57 |
| js/gcd | 1.42 | 0.93 | 1.20 |
| js/collatz | 6.35 | 6.63 | 7.76 |
| js/primes | 2.14 | 2.25 | 2.39 |
| js/mandel | 12.04 | 23.50 | 34.97 |
| js/series | 10.25 | 19.01 | 45.51 |
| js/strbuild | 6.96 | 12.67 | 15.47 |
| js/numstr | 3.40 | 5.19 | 5.19 |
| js/closures | 8.41 | 9.16 | 13.72 |
| js/trycatch | 0.62 | 0.10 | 0.15 |
| js/strsearch | 1.03 | 4.83 | 3.94 |
| **geometric mean** | **3.777** | **4.330** | **5.830** |
