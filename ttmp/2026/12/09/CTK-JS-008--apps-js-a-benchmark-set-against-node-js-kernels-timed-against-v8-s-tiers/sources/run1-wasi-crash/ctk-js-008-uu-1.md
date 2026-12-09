# Benchmarks: ctk-js-008-uu-1

- **Run:** 2026-12-09 06:21 UTC, commit 290e45e; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.8 1.24 5.01 → 9.54 6.85 6.01.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3794 MHz over the rounds; other reserved CPUs at most 1.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** **6 cell(s) failed**: js/gcd ours-wasm host (exit SIGSEGV); js/mandel ours-wasm host (exit SIGSEGV); js/series ours-wasm host (exit SIGSEGV); js/strbuild ours-wasm host (exit SIGSEGV); js/numstr ours-wasm host (exit SIGSEGV); js/closures ours-wasm host (exit SIGSEGV).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 366 | 1447 | 4203 | 1134 | 969 | 2359~ |
| js/loop | 484 | 3089 | 4785 | 2596 | 5165 | 1642~ |
| js/gcd | 574 | 809 | 1195 | 548 | failed | 1209~ |
| js/collatz | 277 | 1590 | 2839 | 1488 | 1287~ | 1526 |
| js/primes | 1036 | 2182 | 5159 | 2053 | 1223 | 1287 |
| js/mandel | 50.6 | 260 | 362 | 743~ | failed | 1117~ |
| js/series | 55.8~ | 301 | 458 | 800~ | failed | 1209 |
| js/strbuild | 121 | 683 | 843 | 1129~ | failed | 1018~ |
| js/numstr | 826 | 2712 | 3418 | 3572 | failed | 1560~ |
| js/closures | 72.3 | 389 | 709 | 619~ | failed | 1554~ |
| js/trycatch | 1799 | 1114 | 1107 | 181 | 246 | 1296~ |
| js/strsearch | 308 | 320 | 325 | 1486 | 1013 | 781~ |
| js/startup | 30.2~ | 35.4 | 36.6~ | 3.10 | 38.1~ | 588~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1411 | 4163 | 1131 | 933 | 442946* |
| js/loop | 451 | 3049 | 4748 | 2593 | 5128 | 519046* |
| js/gcd | 543 | 773 | 1154 | 545 |  | 92350* |
| js/collatz | 246 | 1552 | 2802 | 1484 | 1251 | 316154* |
| js/primes | 1005 | 2146 | 5124 | 2050 | 1187 | 677615* |
| js/mandel | 17.8 | 221 | 325 | 740 |  | 29039* |
| js/series | 24.8 | 264 | 422 | 796 |  | 30890* |
| js/strbuild | 89.7 | 646 | 808 | 1126 |  | 64234* |
| js/numstr | 786 | 2664 | 3376 | 3569 |  | 190797* |
| js/closures | 41.5 | 355 | 670 | 616 |  | 92807* |
| js/trycatch | 1770 | 1078 | 1072 | 178 | 203 | 68175* |
| js/strsearch | 277 | 285 | 288 | 1482 | 976 | 3503* |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 2.95 | 0.80 | 0.66 | 313.89 |
| js/loop | 0.15 | 1.56 | 0.85 | 1.68 | 170.24 |
| js/gcd | 0.70 | 1.49 | 0.71 |  | 119.47 |
| js/collatz | 0.16 | 1.80 | 0.96 | 0.81 | 203.68 |
| js/primes | 0.47 | 2.39 | 0.96 | 0.55 | 315.76 |
| js/mandel | 0.08 | 1.47 | 3.35 |  | 131.46 |
| js/series | 0.09 | 1.60 | 3.01 |  | 116.88 |
| js/strbuild | 0.14 | 1.25 | 1.74 |  | 99.50 |
| js/numstr | 0.30 | 1.27 | 1.34 |  | 71.62 |
| js/closures | 0.12 | 1.89 | 1.74 |  | 261.46 |
| js/trycatch | 1.64 | 0.99 | 0.16 | 0.19 | 63.22 |
| js/strsearch | 0.97 | 1.01 | 5.21 | 3.43 | 12.30 |
| **geometric mean** | **0.262** | **1.561** | **1.256** | **0.827** | **120.251** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.18 | 12.33 | 3.35 | 2.76 | 1311.48 |
| js/loop | 6.76 | 10.53 | 5.75 | 11.38 | 1151.42 |
| js/gcd | 1.42 | 2.12 | 1.00 |  | 169.96 |
| js/collatz | 6.31 | 11.40 | 6.04 | 5.09 | 1285.99 |
| js/primes | 2.14 | 5.10 | 2.04 | 1.18 | 674.22 |
| js/mandel | 12.40 | 18.27 | 41.51 |  | 1630.17 |
| js/series | 10.66 | 17.03 | 32.13 |  | 1246.27 |
| js/strbuild | 7.20 | 9.01 | 12.55 |  | 715.97 |
| js/numstr | 3.39 | 4.30 | 4.54 |  | 242.73 |
| js/closures | 8.55 | 16.14 | 14.84 |  | 2235.63 |
| js/trycatch | 0.61 | 0.61 | 0.10 | 0.11 | 38.51 |
| js/strsearch | 1.03 | 1.04 | 5.36 | 3.53 | 12.65 |
| **geometric mean** | **3.810** | **5.949** | **4.785** | **2.059** | **458.181** |
