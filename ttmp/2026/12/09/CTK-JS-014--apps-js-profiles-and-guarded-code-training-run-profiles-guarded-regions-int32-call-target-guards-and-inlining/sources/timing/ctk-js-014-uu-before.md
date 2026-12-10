# Benchmarks: ctk-js-014-uu-before

- **Run:** 2026-12-09 23:59 UTC, commit 16c958e; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.92 4.59 5.98 → 9.25 6.13 6.24.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3795 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 369 | 1445 | 322 | 322 |
| js/loop | 481 | 3071 | 176 | 281 |
| js/gcd | 577 | 810 | 614 | 602 |
| js/collatz | 277 | 1588 | 918 | 745 |
| js/primes | 1039 | 2186 | 1179 | 1088 |
| js/mandel | 50.1~ | 257 | 19.9 | 61.5 |
| js/series | 56.8~ | 299 | 23.2 | 60.7~ |
| js/strbuild | 121 | 667 | 878 | 1120 |
| js/numstr | 820 | 2680 | 4045 | 2962 |
| js/closures | 72.2 | 392 | 294 | 405 |
| js/trycatch | 1786 | 1123 | 63.1 | 94.8 |
| js/strsearch | 307 | 321 | 1397 | 1160 |
| js/startup | 30.2~ | 37.1~ | 3.38~ | 36.8~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 338 | 1407 | 319 | 286 |
| js/loop | 451 | 3037 | 172 | 246 |
| js/gcd | 543 | 774 | 610 | 567 |
| js/collatz | 245 | 1552 | 915 | 710 |
| js/primes | 1006 | 2146 | 1176 | 1050 |
| js/mandel | 18.4 | 221 | 16.5 | 22.7 |
| js/series | 25.6 | 262 | 19.8 | 22.3 |
| js/strbuild | 89.9 | 633 | 875 | 1081 |
| js/numstr | 778 | 2639 | 4042 | 2919 |
| js/closures | 41.8 | 353 | 291 | 364 |
| js/trycatch | 1752 | 1089 | 59.8 | 57.7 |
| js/strsearch | 276 | 285 | 1394 | 1120 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.24 | 0.23 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.08 |
| js/gcd | 0.70 | 0.79 | 0.73 |
| js/collatz | 0.16 | 0.59 | 0.46 |
| js/primes | 0.47 | 0.55 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.10 |
| js/series | 0.10 | 0.08 | 0.09 |
| js/strbuild | 0.14 | 1.38 | 1.71 |
| js/numstr | 0.29 | 1.53 | 1.11 |
| js/closures | 0.12 | 0.82 | 1.03 |
| js/trycatch | 1.61 | 0.05 | 0.05 |
| js/strsearch | 0.97 | 4.90 | 3.93 |
| **geometric mean** | **0.264** | **0.379** | **0.382** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-wasm |
|---|---:|---:|---:|
| js/fib | 4.17 | 0.94 | 0.85 |
| js/loop | 6.74 | 0.38 | 0.55 |
| js/gcd | 1.43 | 1.12 | 1.05 |
| js/collatz | 6.33 | 3.73 | 2.90 |
| js/primes | 2.13 | 1.17 | 1.04 |
| js/mandel | 12.03 | 0.90 | 1.24 |
| js/series | 10.21 | 0.77 | 0.87 |
| js/strbuild | 7.04 | 9.73 | 12.02 |
| js/numstr | 3.39 | 5.19 | 3.75 |
| js/closures | 8.46 | 6.97 | 8.72 |
| js/trycatch | 0.62 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 5.05 | 4.05 |
| **geometric mean** | **3.783** | **1.432** | **1.444** |
