# Benchmarks: ctk-js-007-bling-before

- **Run:** 2026-12-10 04:21 UTC, commit a08c6ed; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.2 0.72 0.7 → 1.02 1.03 0.97.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 310 | 704 | 191 | 190 | 235 | 237 |
| js/loop | 312 | 1257 | 89.4 | 88.4 | 307 | 309 |
| js/gcd | 389 | 526 | 325 | 228 | 395 | 251 |
| js/collatz | 127 | 720 | 327 | 117 | 405 | 302 |
| js/primes | 399 | 1004 | 412 | 397 | 752 | 435 |
| js/mandel | 29.2 | 112 | 11.7~ | 10.9 | 35.6 | 37.5 |
| js/series | 25.6 | 117 | 11.8 | 10.8 | 35.0 | 35.8 |
| js/strbuild | 66.4 | 235 | 421 | 384 | 657 | 628 |
| js/numstr | 314 | 896 | 1539 | 1514 | 1794 | 1765 |
| js/closures | 41.3 | 182 | 147 | 98.2 | 281 | 174 |
| js/trycatch | 800 | 474 | 26.5 | 24.2 | 57.7 | 58.8 |
| js/strsearch | 343 | 348 | 609 | 607 | 748 | 749 |
| js/props | 201 | 4038 | 14407 | 14003 | 22891 | 22284 |
| js/sched | 167 | 2893 | 10835 | 10297 | 15868 | 14774 |
| js/nbody | 155 | 4035 | 11357 | 11114 | 17719 | 17697 |
| js/arrays | 216 | 2149 | 1755 | 1511 | 2567 | 2146 |
| js/startup | 17.5~ | 19.9~ | 2.38~ | 1.61~ | 19.4~ | 21.0~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 189 | 215 | 215 |
| js/loop | 293 | 1235 | 87.1 | 86.8 | 287 | 287 |
| js/gcd | 370 | 505 | 322 | 227 | 374 | 229 |
| js/collatz | 109 | 699 | 325 | 115 | 384 | 280 |
| js/primes | 381 | 983 | 409 | 396 | 731 | 413 |
| js/mandel | 11.5 | 91.5 | 9.34 | 9.25 | 15.5 | 15.8 |
| js/series | 7.48 | 96.0 | 9.37 | 9.20 | 14.3 | 14.1 |
| js/strbuild | 48.5 | 214 | 418 | 382 | 634 | 604 |
| js/numstr | 291 | 869 | 1536 | 1513 | 1772 | 1742 |
| js/closures | 21.8 | 161 | 145 | 96.6 | 259 | 150 |
| js/trycatch | 782 | 453 | 24.1 | 22.6 | 36.1 | 35.5 |
| js/strsearch | 324 | 327 | 607 | 606 | 727 | 726 |
| js/props | 182 | 4016 | 14404 | 14001 | 22867 | 22261 |
| js/sched | 149 | 2873 | 10832 | 10295 | 15843 | 14750 |
| js/nbody | 137 | 4011 | 11355 | 11112 | 17695 | 17672 |
| js/arrays | 198 | 2127 | 1752 | 1509 | 2544 | 2124 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.28 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.07 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.64 | 0.45 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.46 | 0.16 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.13 | 0.10 | 0.10 | 0.17 | 0.17 |
| js/series | 0.08 | 0.10 | 0.10 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.95 | 1.78 | 2.95 | 2.82 |
| js/numstr | 0.33 | 1.77 | 1.74 | 2.04 | 2.00 |
| js/closures | 0.14 | 0.90 | 0.60 | 1.61 | 0.94 |
| js/trycatch | 1.73 | 0.05 | 0.05 | 0.08 | 0.08 |
| js/strsearch | 0.99 | 1.86 | 1.85 | 2.22 | 2.22 |
| js/props | 0.05 | 3.59 | 3.49 | 5.69 | 5.54 |
| js/sched | 0.05 | 3.77 | 3.58 | 5.52 | 5.13 |
| js/nbody | 0.03 | 2.83 | 2.77 | 4.41 | 4.41 |
| js/arrays | 0.09 | 0.82 | 0.71 | 1.20 | 1.00 |
| **geometric mean** | **0.198** | **0.593** | **0.514** | **0.891** | **0.773** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.21 | 0.30 | 0.30 | 0.98 | 0.98 |
| js/gcd | 1.37 | 0.87 | 0.61 | 1.01 | 0.62 |
| js/collatz | 6.40 | 2.97 | 1.05 | 3.51 | 2.56 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.08 |
| js/mandel | 7.93 | 0.81 | 0.80 | 1.35 | 1.37 |
| js/series | 12.83 | 1.25 | 1.23 | 1.91 | 1.89 |
| js/strbuild | 4.42 | 8.62 | 7.88 | 13.07 | 12.45 |
| js/numstr | 2.99 | 5.27 | 5.19 | 6.08 | 5.98 |
| js/closures | 7.37 | 6.64 | 4.43 | 11.87 | 6.90 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 1.88 | 1.87 | 2.25 | 2.24 |
| js/props | 22.09 | 79.22 | 77.00 | 125.76 | 122.43 |
| js/sched | 19.23 | 72.52 | 68.92 | 106.07 | 98.75 |
| js/nbody | 29.34 | 83.07 | 81.29 | 129.44 | 129.28 |
| js/arrays | 10.77 | 8.87 | 7.64 | 12.88 | 10.75 |
| **geometric mean** | **5.039** | **2.987** | **2.589** | **4.491** | **3.897** |
