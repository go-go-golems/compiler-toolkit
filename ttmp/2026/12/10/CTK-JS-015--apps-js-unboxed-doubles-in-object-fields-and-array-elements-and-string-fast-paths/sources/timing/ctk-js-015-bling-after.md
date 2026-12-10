# Benchmarks: ctk-js-015-bling-after

- **Run:** 2026-12-10 16:08 UTC, commit a820da5; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.07 4.84 6.74 → 1 2.06 4.79.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 310 | 706 | 192 | 190 | 235 | 237 |
| js/loop | 312 | 1255 | 89.1 | 88.1 | 305 | 308 |
| js/gcd | 387 | 525 | 328 | 228 | 393 | 250 |
| js/collatz | 127 | 719 | 330 | 117 | 405 | 302 |
| js/primes | 399 | 1004 | 411 | 397 | 752 | 437 |
| js/mandel | 29.2 | 112 | 11.5 | 10.6 | 36.0 | 37.6 |
| js/series | 25.7~ | 118 | 11.6 | 10.7 | 34.7 | 35.6 |
| js/strbuild | 66.3 | 235 | 331 | 261 | 419 | 373 |
| js/numstr | 314 | 897 | 588 | 493 | 695 | 558 |
| js/closures | 41.6 | 181 | 150 | 95.1 | 279 | 173 |
| js/trycatch | 797 | 471 | 25.7 | 23.5 | 59.7 | 59.9 |
| js/strsearch | 343 | 348 | 289 | 283 | 234 | 236 |
| js/props | 200 | 4045 | 3557 | 2957 | 5255 | 3993 |
| js/sched | 167 | 2896 | 2939 | 2185 | 3584 | 2050 |
| js/nbody | 155 | 4031 | 3806 | 1471 | 4795 | 1190 |
| js/arrays | 216 | 2159 | 988 | 485 | 1126 | 557 |
| js/startup | 17.0~ | 21.7~ | 2.17~ | 1.48~ | 19.8 | 20.8 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 188 | 215 | 215 |
| js/loop | 294 | 1235 | 86.9 | 86.7 | 285 | 286 |
| js/gcd | 369 | 505 | 326 | 227 | 372 | 229 |
| js/collatz | 109 | 699 | 327 | 116 | 384 | 281 |
| js/primes | 381 | 985 | 409 | 395 | 731 | 415 |
| js/mandel | 12.1 | 91.1 | 9.28 | 9.13 | 15.5 | 15.7 |
| js/series | 7.50 | 95.6 | 9.41 | 9.26 | 14.2 | 14.7 |
| js/strbuild | 48.5 | 214 | 329 | 259 | 397 | 349 |
| js/numstr | 292 | 872 | 586 | 491 | 672 | 535 |
| js/closures | 23.0 | 161 | 148 | 93.6 | 257 | 150 |
| js/trycatch | 780 | 450 | 23.6 | 22.1 | 37.4 | 37.5 |
| js/strsearch | 324 | 327 | 287 | 281 | 212 | 212 |
| js/props | 182 | 4021 | 3555 | 2956 | 5231 | 3970 |
| js/sched | 148 | 2873 | 2937 | 2184 | 3562 | 2028 |
| js/nbody | 137 | 4006 | 3804 | 1469 | 4772 | 1165 |
| js/arrays | 198 | 2137 | 986 | 483 | 1104 | 535 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.28 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.07 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.65 | 0.45 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.47 | 0.17 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.13 | 0.10 | 0.10 | 0.17 | 0.17 |
| js/series | 0.08 | 0.10 | 0.10 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.53 | 1.21 | 1.85 | 1.63 |
| js/numstr | 0.33 | 0.67 | 0.56 | 0.77 | 0.61 |
| js/closures | 0.14 | 0.92 | 0.58 | 1.60 | 0.93 |
| js/trycatch | 1.73 | 0.05 | 0.05 | 0.08 | 0.08 |
| js/strsearch | 0.99 | 0.88 | 0.86 | 0.65 | 0.65 |
| js/props | 0.05 | 0.88 | 0.74 | 1.30 | 0.99 |
| js/sched | 0.05 | 1.02 | 0.76 | 1.24 | 0.71 |
| js/nbody | 0.03 | 0.95 | 0.37 | 1.19 | 0.29 |
| js/arrays | 0.09 | 0.46 | 0.23 | 0.52 | 0.25 |
| **geometric mean** | **0.200** | **0.399** | **0.300** | **0.549** | **0.397** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.20 | 0.30 | 0.29 | 0.97 | 0.97 |
| js/gcd | 1.37 | 0.88 | 0.61 | 1.01 | 0.62 |
| js/collatz | 6.39 | 2.99 | 1.06 | 3.51 | 2.57 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.09 |
| js/mandel | 7.55 | 0.77 | 0.76 | 1.28 | 1.30 |
| js/series | 12.75 | 1.25 | 1.23 | 1.90 | 1.96 |
| js/strbuild | 4.42 | 6.77 | 5.35 | 8.18 | 7.20 |
| js/numstr | 2.99 | 2.01 | 1.68 | 2.30 | 1.84 |
| js/closures | 6.99 | 6.42 | 4.07 | 11.18 | 6.54 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 0.89 | 0.87 | 0.66 | 0.65 |
| js/props | 22.12 | 19.55 | 16.26 | 28.77 | 21.84 |
| js/sched | 19.36 | 19.79 | 14.71 | 24.00 | 13.66 |
| js/nbody | 29.31 | 27.84 | 10.75 | 34.92 | 8.52 |
| js/arrays | 10.80 | 4.98 | 2.44 | 5.58 | 2.70 |
| **geometric mean** | **5.008** | **2.000** | **1.503** | **2.747** | **1.988** |
