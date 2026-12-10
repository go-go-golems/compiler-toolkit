# Benchmarks: ctk-js-015-uu-after

- **Run:** 2026-12-10 15:00 UTC, commit 3cdffd8+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.17 12.91 12.28 → 9.94 10.75 11.3.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3792 MHz over the rounds; other reserved CPUs at most 5.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 371 | 1444 | 317 | 305 | 324 | 328 |
| js/loop | 483 | 3068 | 176 | 175 | 280 | 286 |
| js/gcd | 576 | 812 | 563 | 378 | 605 | 428 |
| js/collatz | 276 | 1590 | 753 | 215 | 747 | 491 |
| js/primes | 1037 | 2188 | 1071 | 1045 | 1089 | 1087 |
| js/mandel | 50.3~ | 258 | 19.9 | 19.3 | 61.1 | 61.6 |
| js/series | 57.6 | 299 | 23.3 | 22.6 | 61.6 | 61.6 |
| js/strbuild | 123 | 673 | 641 | 474 | 741 | 587 |
| js/numstr | 824 | 2695 | 1390 | 1137 | 1371 | 1150 |
| js/closures | 75.2 | 393 | 292 | 216 | 429 | 286 |
| js/trycatch | 1792 | 1124 | 62.3 | 54.6 | 104 | 103 |
| js/strsearch | 312 | 324 | 641 | 634 | 382 | 382 |
| js/props | 320 | 10607 | 9319 | 7830 | 10230 | 7301 |
| js/sched | 297 | 7473 | 7524 | 5166 | 6838 | 4052 |
| js/nbody | 336 | 10520 | 17439 | 4409 | 17044 | 2087 |
| js/arrays | 361 | 5640 | 4659 | 997 | 4407 | 822 |
| js/startup | 31.3~ | 38.1~ | 4.06~ | 2.65~ | 39.0 | 39.5~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1407 | 313 | 302 | 286 | 287 |
| js/loop | 451 | 3031 | 172 | 173 | 243 | 246 |
| js/gcd | 544 | 775 | 559 | 375 | 567 | 388 |
| js/collatz | 246 | 1553 | 749 | 212 | 709 | 451 |
| js/primes | 1006 | 2148 | 1067 | 1043 | 1051 | 1048 |
| js/mandel | 18.2 | 220 | 15.9 | 16.7 | 23.0 | 23.3 |
| js/series | 25.1 | 263 | 19.2 | 20.0 | 21.7 | 22.6 |
| js/strbuild | 90.2 | 632 | 637 | 471 | 701 | 543 |
| js/numstr | 783 | 2650 | 1386 | 1134 | 1328 | 1108 |
| js/closures | 42.5 | 355 | 288 | 213 | 389 | 245 |
| js/trycatch | 1758 | 1085 | 58.2 | 51.9 | 61.3 | 59.3 |
| js/strsearch | 278 | 286 | 637 | 631 | 340 | 340 |
| js/props | 284 | 10567 | 9315 | 7828 | 10184 | 7257 |
| js/sched | 263 | 7435 | 7520 | 5164 | 6796 | 4008 |
| js/nbody | 299 | 10478 | 17435 | 4407 | 16999 | 2043 |
| js/arrays | 329 | 5596 | 4655 | 994 | 4366 | 783 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.22 | 0.21 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.72 | 0.48 | 0.73 | 0.50 |
| js/collatz | 0.16 | 0.48 | 0.14 | 0.46 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.08 | 0.10 | 0.11 |
| js/series | 0.10 | 0.07 | 0.08 | 0.08 | 0.09 |
| js/strbuild | 0.14 | 1.01 | 0.75 | 1.11 | 0.86 |
| js/numstr | 0.30 | 0.52 | 0.43 | 0.50 | 0.42 |
| js/closures | 0.12 | 0.81 | 0.60 | 1.10 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.06 | 0.05 |
| js/strsearch | 0.97 | 2.23 | 2.21 | 1.19 | 1.19 |
| js/props | 0.03 | 0.88 | 0.74 | 0.96 | 0.69 |
| js/sched | 0.04 | 1.01 | 0.69 | 0.91 | 0.54 |
| js/nbody | 0.03 | 1.66 | 0.42 | 1.62 | 0.19 |
| js/arrays | 0.06 | 0.83 | 0.18 | 0.78 | 0.14 |
| **geometric mean** | **0.160** | **0.413** | **0.284** | **0.423** | **0.283** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.16 | 0.92 | 0.89 | 0.85 | 0.85 |
| js/loop | 6.72 | 0.38 | 0.38 | 0.54 | 0.54 |
| js/gcd | 1.43 | 1.03 | 0.69 | 1.04 | 0.71 |
| js/collatz | 6.32 | 3.05 | 0.86 | 2.89 | 1.84 |
| js/primes | 2.14 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.12 | 0.87 | 0.92 | 1.26 | 1.28 |
| js/series | 10.47 | 0.77 | 0.80 | 0.87 | 0.90 |
| js/strbuild | 7.01 | 7.06 | 5.22 | 7.77 | 6.02 |
| js/numstr | 3.38 | 1.77 | 1.45 | 1.70 | 1.42 |
| js/closures | 8.36 | 6.78 | 5.02 | 9.16 | 5.77 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.03 | 0.03 |
| js/strsearch | 1.03 | 2.29 | 2.27 | 1.22 | 1.23 |
| js/props | 37.18 | 32.78 | 27.54 | 35.83 | 25.53 |
| js/sched | 28.26 | 28.59 | 19.63 | 25.83 | 15.24 |
| js/nbody | 34.99 | 58.23 | 14.72 | 56.78 | 6.82 |
| js/arrays | 17.03 | 14.17 | 3.03 | 13.29 | 2.38 |
| **geometric mean** | **6.247** | **2.582** | **1.772** | **2.642** | **1.771** |
