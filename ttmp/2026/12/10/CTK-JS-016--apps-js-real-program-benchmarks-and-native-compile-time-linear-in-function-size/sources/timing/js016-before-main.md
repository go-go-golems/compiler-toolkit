# Benchmarks: js016-before-main

- **Run:** 2026-12-10 12:47 UTC, commit e8172b7; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.31 2.1 1.57 → 1.66 1.83 1.6.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3794 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 366 | 307 | 292 |
| js/loop | 479 | 175 | 175 |
| js/gcd | 572 | 559 | 366 |
| js/collatz | 273 | 761 | 214 |
| js/primes | 1034 | 1070 | 1045 |
| js/mandel | 46.9 | 19.5 | 19.2 |
| js/series | 54.4 | 22.8 | 22.4 |
| js/strbuild | 119 | 733 | 615 |
| js/numstr | 804 | 2499 | 2218 |
| js/closures | 71.2 | 285 | 220 |
| js/trycatch | 1785 | 57.7 | 54.8 |
| js/strsearch | 305 | 1314 | 1322 |
| js/props | 312 | 7890 | 6953 |
| js/sched | 291 | 6806 | 4657 |
| js/nbody | 327 | 5861 | 4799 |
| js/arrays | 358 | 2186 | 1211 |
| js/startup | 29.5 | 2.91 | 2.51 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/fib | 338 | 305 | 289 |
| js/loop | 450 | 173 | 172 |
| js/gcd | 543 | 556 | 364 |
| js/collatz | 245 | 758 | 212 |
| js/primes | 1005 | 1067 | 1042 |
| js/mandel | 17.4 | 16.6 | 16.7 |
| js/series | 24.2 | 19.9 | 19.9 |
| js/strbuild | 89.0 | 730 | 612 |
| js/numstr | 768 | 2496 | 2216 |
| js/closures | 41.3 | 282 | 217 |
| js/trycatch | 1755 | 54.8 | 52.3 |
| js/strsearch | 276 | 1311 | 1320 |
| js/props | 283 | 7887 | 6950 |
| js/sched | 262 | 6803 | 4654 |
| js/nbody | 298 | 5858 | 4796 |
| js/arrays | 327 | 2183 | 1208 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo |
|---|---:|---:|
| js/fib | 0.90 | 0.86 |
| js/loop | 0.38 | 0.38 |
| js/gcd | 1.02 | 0.67 |
| js/collatz | 3.09 | 0.86 |
| js/primes | 1.06 | 1.04 |
| js/mandel | 0.96 | 0.96 |
| js/series | 0.82 | 0.82 |
| js/strbuild | 8.20 | 6.88 |
| js/numstr | 3.25 | 2.88 |
| js/closures | 6.83 | 5.26 |
| js/trycatch | 0.03 | 0.03 |
| js/strsearch | 4.76 | 4.79 |
| js/props | 27.87 | 24.56 |
| js/sched | 26.00 | 17.79 |
| js/nbody | 19.68 | 16.11 |
| js/arrays | 6.68 | 3.70 |
| **geometric mean** | **2.502** | **1.989** |
