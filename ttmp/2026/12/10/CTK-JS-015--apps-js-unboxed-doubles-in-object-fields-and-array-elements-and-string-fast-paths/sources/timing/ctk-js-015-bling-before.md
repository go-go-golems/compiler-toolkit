# Benchmarks: ctk-js-015-bling-before

- **Run:** 2026-12-10 12:30 UTC, commit 53fc3a5; 5 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.23 0.75 0.39 → 1.03 1.01 0.65.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 310 | 705 | 191 | 190 | 237 | 236 |
| js/loop | 312 | 1256 | 89.1 | 88.1 | 310 | 309 |
| js/gcd | 387 | 525 | 328 | 227 | 393 | 249 |
| js/collatz | 126 | 719 | 330 | 116 | 404 | 301 |
| js/primes | 399 | 1003 | 411 | 397 | 752 | 436 |
| js/mandel | 29.4 | 113 | 11.5 | 10.7 | 35.7 | 36.9 |
| js/series | 24.9 | 116 | 11.5 | 10.7 | 34.4 | 35.3 |
| js/strbuild | 66.5 | 235 | 338 | 302 | 485 | 456 |
| js/numstr | 313 | 893 | 1008 | 901 | 704 | 548 |
| js/closures | 43.4~ | 181 | 147 | 100 | 282 | 172 |
| js/trycatch | 796 | 473 | 25.5 | 23.3 | 60.5 | 61.4 |
| js/strsearch | 343 | 349 | 602 | 648 | 738 | 738 |
| js/props | 200 | 4036 | 3039 | 2663 | 4903 | 3771 |
| js/sched | 167 | 2898 | 2529 | 1749 | 3327 | 1734 |
| js/nbody | 155 | 4042 | 2497 | 2096 | 2919 | 2135 |
| js/arrays | 215 | 2147 | 931 | 603 | 1036 | 624 |
| js/startup | 16.5 | 20.0 | 2.57~ | 1.45~ | 19.5~ | 20.9 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 189 | 189 | 215 | 215 |
| js/loop | 294 | 1235 | 86.5 | 86.7 | 290 | 288 |
| js/gcd | 370 | 505 | 326 | 226 | 373 | 228 |
| js/collatz | 109 | 699 | 327 | 115 | 384 | 279 |
| js/primes | 381 | 983 | 409 | 396 | 731 | 415 |
| js/mandel | 11.5 | 91.9 | 8.92 | 9.27 | 15.5 | 15.7 |
| js/series | 7.50 | 96.0 | 8.95 | 9.20 | 14.3 | 14.1 |
| js/strbuild | 48.5 | 214 | 335 | 301 | 464 | 434 |
| js/numstr | 291 | 868 | 1006 | 900 | 682 | 525 |
| js/closures | 22.9 | 161 | 144 | 98.6 | 260 | 149 |
| js/trycatch | 778 | 452 | 23.0 | 21.9 | 38.2 | 38.0 |
| js/strsearch | 325 | 327 | 599 | 647 | 717 | 716 |
| js/props | 182 | 4014 | 3036 | 2662 | 4879 | 3748 |
| js/sched | 149 | 2878 | 2527 | 1747 | 3305 | 1712 |
| js/nbody | 137 | 4019 | 2495 | 2095 | 2896 | 2111 |
| js/arrays | 197 | 2125 | 928 | 601 | 1013 | 600 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 0.28 | 0.28 | 0.31 | 0.31 |
| js/loop | 0.24 | 0.07 | 0.07 | 0.23 | 0.23 |
| js/gcd | 0.73 | 0.65 | 0.45 | 0.74 | 0.45 |
| js/collatz | 0.16 | 0.47 | 0.16 | 0.55 | 0.40 |
| js/primes | 0.39 | 0.42 | 0.40 | 0.74 | 0.42 |
| js/mandel | 0.12 | 0.10 | 0.10 | 0.17 | 0.17 |
| js/series | 0.08 | 0.09 | 0.10 | 0.15 | 0.15 |
| js/strbuild | 0.23 | 1.57 | 1.40 | 2.16 | 2.03 |
| js/numstr | 0.34 | 1.16 | 1.04 | 0.78 | 0.61 |
| js/closures | 0.14 | 0.90 | 0.61 | 1.62 | 0.93 |
| js/trycatch | 1.72 | 0.05 | 0.05 | 0.08 | 0.08 |
| js/strsearch | 0.99 | 1.83 | 1.97 | 2.19 | 2.19 |
| js/props | 0.05 | 0.76 | 0.66 | 1.22 | 0.93 |
| js/sched | 0.05 | 0.88 | 0.61 | 1.15 | 0.59 |
| js/nbody | 0.03 | 0.62 | 0.52 | 0.72 | 0.53 |
| js/arrays | 0.09 | 0.44 | 0.28 | 0.48 | 0.28 |
| **geometric mean** | **0.199** | **0.408** | **0.337** | **0.573** | **0.445** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.35 | 0.65 | 0.65 | 0.74 | 0.74 |
| js/loop | 4.20 | 0.29 | 0.29 | 0.98 | 0.98 |
| js/gcd | 1.36 | 0.88 | 0.61 | 1.01 | 0.62 |
| js/collatz | 6.40 | 3.00 | 1.05 | 3.52 | 2.56 |
| js/primes | 2.58 | 1.07 | 1.04 | 1.92 | 1.09 |
| js/mandel | 8.01 | 0.78 | 0.81 | 1.35 | 1.37 |
| js/series | 12.80 | 1.19 | 1.23 | 1.91 | 1.88 |
| js/strbuild | 4.41 | 6.92 | 6.20 | 9.56 | 8.94 |
| js/numstr | 2.98 | 3.45 | 3.09 | 2.34 | 1.80 |
| js/closures | 7.02 | 6.30 | 4.30 | 11.35 | 6.52 |
| js/trycatch | 0.58 | 0.03 | 0.03 | 0.05 | 0.05 |
| js/strsearch | 1.01 | 1.84 | 1.99 | 2.20 | 2.20 |
| js/props | 22.06 | 16.68 | 14.63 | 26.81 | 20.59 |
| js/sched | 19.27 | 16.91 | 11.70 | 22.13 | 11.46 |
| js/nbody | 29.42 | 18.26 | 15.33 | 21.20 | 15.45 |
| js/arrays | 10.78 | 4.71 | 3.05 | 5.14 | 3.04 |
| **geometric mean** | **5.025** | **2.052** | **1.695** | **2.881** | **2.238** |
