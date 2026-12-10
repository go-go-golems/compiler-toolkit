# Benchmarks: ctk-js-015-uu-after2

- **Run:** 2026-12-10 16:30 UTC, commit a820da5; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 14.9 11.57 9.67 → 7.1 10.31 10.73.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3770–3792 MHz over the rounds; other reserved CPUs at most 14.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 372 | 1466 | 319~ | 308 | 336 | 327 |
| js/loop | 485 | 3084 | 177 | 176 | 289 | 290 |
| js/gcd | 580 | 814 | 576 | 380 | 611 | 427 |
| js/collatz | 280 | 1648~ | 754 | 223~ | 770~ | 505 |
| js/primes | 1042 | 2219~ | 1075 | 1046 | 1091 | 1091 |
| js/mandel | 52.7~ | 260 | 20.3 | 19.5 | 62.0 | 65.5 |
| js/series | 59.0~ | 305 | 23.3 | 22.7 | 62.8~ | 65.8~ |
| js/strbuild | 126 | 674 | 686 | 499 | 751 | 603~ |
| js/numstr | 831~ | 2719 | 1405 | 1218 | 1378 | 1157 |
| js/closures | 79.8~ | 396 | 297~ | 220~ | 434~ | 293 |
| js/trycatch | 1802 | 1130 | 62.9 | 61.2~ | 105~ | 102~ |
| js/strsearch | 316 | 325 | 521 | 526 | 393 | 382 |
| js/props | 317 | 10657 | 9263 | 8096 | 9505 | 7450 |
| js/sched | 298 | 7538 | 7549 | 5615 | 7045 | 4369~ |
| js/nbody | 338~ | 10623~ | 10461 | 4127 | 9711 | 2147~ |
| js/arrays | 363 | 5677 | 2451 | 983 | 2201~ | 835 |
| js/startup | 34.0~ | 38.8~ | 4.19~ | 2.78~ | 40.0~ | 42.5~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 339 | 1414 | 314 | 305 | 287 | 287 |
| js/loop | 451 | 3042 | 173 | 173 | 247 | 247 |
| js/gcd | 544 | 776 | 572 | 377 | 569 | 388 |
| js/collatz | 246 | 1607 | 750 | 220 | 726 | 462 |
| js/primes | 1007 | 2148 | 1071 | 1043 | 1051 | 1049 |
| js/mandel | 18.2 | 221 | 16.1 | 16.8 | 23.1 | 24.1 |
| js/series | 25.4 | 264 | 19.1 | 19.9 | 21.7 | 23.5 |
| js/strbuild | 91.0 | 635 | 682 | 496 | 707 | 559 |
| js/numstr | 789 | 2672 | 1401 | 1215 | 1331 | 1115 |
| js/closures | 42.3 | 358 | 293 | 217 | 391 | 246 |
| js/trycatch | 1764 | 1088 | 58.7 | 58.4 | 63.9 | 60.9 |
| js/strsearch | 278 | 285 | 517 | 523 | 350 | 340 |
| js/props | 284 | 10616 | 9259 | 8093 | 9464 | 7409 |
| js/sched | 263 | 7494 | 7545 | 5612 | 6997 | 4323 |
| js/nbody | 306 | 10574 | 10456 | 4124 | 9668 | 2098 |
| js/arrays | 330 | 5635 | 2447 | 980 | 2160 | 792 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 0.22 | 0.22 | 0.20 | 0.20 |
| js/loop | 0.15 | 0.06 | 0.06 | 0.08 | 0.08 |
| js/gcd | 0.70 | 0.74 | 0.49 | 0.73 | 0.50 |
| js/collatz | 0.15 | 0.47 | 0.14 | 0.45 | 0.29 |
| js/primes | 0.47 | 0.50 | 0.49 | 0.49 | 0.49 |
| js/mandel | 0.08 | 0.07 | 0.08 | 0.10 | 0.11 |
| js/series | 0.10 | 0.07 | 0.08 | 0.08 | 0.09 |
| js/strbuild | 0.14 | 1.07 | 0.78 | 1.11 | 0.88 |
| js/numstr | 0.30 | 0.52 | 0.45 | 0.50 | 0.42 |
| js/closures | 0.12 | 0.82 | 0.61 | 1.09 | 0.69 |
| js/trycatch | 1.62 | 0.05 | 0.05 | 0.06 | 0.06 |
| js/strsearch | 0.97 | 1.81 | 1.83 | 1.23 | 1.19 |
| js/props | 0.03 | 0.87 | 0.76 | 0.89 | 0.70 |
| js/sched | 0.04 | 1.01 | 0.75 | 0.93 | 0.58 |
| js/nbody | 0.03 | 0.99 | 0.39 | 0.91 | 0.20 |
| js/arrays | 0.06 | 0.43 | 0.17 | 0.38 | 0.14 |
| **geometric mean** | **0.160** | **0.381** | **0.285** | **0.391** | **0.287** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.17 | 0.93 | 0.90 | 0.85 | 0.85 |
| js/loop | 6.75 | 0.38 | 0.38 | 0.55 | 0.55 |
| js/gcd | 1.43 | 1.05 | 0.69 | 1.05 | 0.71 |
| js/collatz | 6.54 | 3.05 | 0.90 | 2.95 | 1.88 |
| js/primes | 2.13 | 1.06 | 1.04 | 1.04 | 1.04 |
| js/mandel | 12.16 | 0.89 | 0.92 | 1.27 | 1.33 |
| js/series | 10.37 | 0.75 | 0.78 | 0.85 | 0.93 |
| js/strbuild | 6.98 | 7.49 | 5.45 | 7.77 | 6.14 |
| js/numstr | 3.39 | 1.78 | 1.54 | 1.69 | 1.41 |
| js/closures | 8.45 | 6.93 | 5.13 | 9.25 | 5.83 |
| js/trycatch | 0.62 | 0.03 | 0.03 | 0.04 | 0.03 |
| js/strsearch | 1.03 | 1.86 | 1.88 | 1.26 | 1.22 |
| js/props | 37.41 | 32.63 | 28.52 | 33.35 | 26.11 |
| js/sched | 28.46 | 28.65 | 21.31 | 26.57 | 16.41 |
| js/nbody | 34.52 | 34.14 | 13.47 | 31.57 | 6.85 |
| js/arrays | 17.09 | 7.42 | 2.97 | 6.55 | 2.40 |
| **geometric mean** | **6.264** | **2.385** | **1.784** | **2.446** | **1.798** |
