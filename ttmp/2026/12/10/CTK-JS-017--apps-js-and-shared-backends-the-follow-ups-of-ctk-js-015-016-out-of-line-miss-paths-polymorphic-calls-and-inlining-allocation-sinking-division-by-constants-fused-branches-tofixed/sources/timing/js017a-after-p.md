# Benchmarks: js017a-after-p

- **Run:** 2026-12-11 15:43 UTC, commit caa030a+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.19 10.29 9.08 → 9.38 10.19 9.65.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3793 MHz over the rounds; other reserved CPUs at most 7.5 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/startup | 32.6 | 3.78~ | 2.80~ | 38.8~ |
| js/acorn-parse | 454 | 8026 | 2358 | 11415 |
| js/react-ssr | 388~ | 8624 | 2900 | 13811~ |
| js/semver-many | 688 | 18386 | 11038 | 22268 |
| js/picomatch-many | 502 | 26039 | 9883 | 35357~ |
| js/cookie-many | 431 | 2530~ | 2368~ | 3123 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 415 | 8022 | 2355 | 11349 |
| js/react-ssr | 348 | 8621 | 2898 | 13755 |
| js/semver-many | 655 | 18383 | 11035 | 22221 |
| js/picomatch-many | 460 | 26036 | 9881 | 35310 |
| js/cookie-many | 398 | 2526 | 2366 | 3085 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 19.32 | 5.67 | 27.33 |
| js/react-ssr | 24.78 | 8.33 | 39.54 |
| js/semver-many | 28.08 | 16.86 | 33.95 |
| js/picomatch-many | 56.55 | 21.46 | 76.70 |
| js/cookie-many | 6.35 | 5.95 | 7.75 |
| **geometric mean (programs)** | **21.713** | **10.032** | **29.358** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1837 | 1424 | 75 | 34 | 110 | 93 | 17 | 815 | 770 | 195 | 158 | 5528 | 509824 |
| js/startup | ours-pgo | 1664 | 1721 | 83 | 34 | 113 | 99 | 19 | 906 | 732 | 180 | 157 | 5707 | 509824 |
| js/startup | ours-wasm | 1837 | 1424 |  |  |  |  |  |  |  | 1279 |  | 4541 | 407322 |
| js/acorn-parse | ours | 8616 | 9428 | 850 | 246 | 594 | 605 | 50 | 6195 | 12869 | 1795 | 1442 | 42689 | 4027272 |
| js/acorn-parse | ours-pgo | 8996 | 10926 | 895 | 281 | 704 | 803 | 62 | 7319 | 19639 | 1967 | 1904 | 53497 | 4494432 |
| js/acorn-parse | ours-wasm | 8616 | 9428 |  |  |  |  |  |  |  | 11408 |  | 29452 | 3229206 |
| js/react-ssr | ours | 6506 | 6420 | 638 | 188 | 423 | 412 | 34 | 3941 | 13793 | 1221 | 1263 | 34838 | 3133752 |
| js/react-ssr | ours-pgo | 5217 | 6335 | 585 | 153 | 354 | 382 | 46 | 3585 | 12200 | 1038 | 1043 | 30936 | 2384400 |
| js/react-ssr | ours-wasm | 6506 | 6420 |  |  |  |  |  |  |  | 10774 |  | 23700 | 2050963 |
| js/semver-many | ours | 4524 | 4066 | 392 | 114 | 266 | 259 | 27 | 2633 | 7581 | 716 | 752 | 21331 | 1988816 |
| js/semver-many | ours-pgo | 7368 | 8183 | 942 | 175 | 426 | 453 | 38 | 4535 | 25295 | 1576 | 1899 | 50889 | 4831656 |
| js/semver-many | ours-wasm | 4524 | 4066 |  |  |  |  |  |  |  | 5400 |  | 13990 | 1163222 |
| js/picomatch-many | ours | 3924 | 4751 | 389 | 148 | 304 | 307 | 33 | 3206 | 7687 | 856 | 788 | 22392 | 2053848 |
| js/picomatch-many | ours-pgo | 4903 | 6773 | 421 | 138 | 307 | 318 | 32 | 3633 | 8935 | 926 | 923 | 27308 | 2217904 |
| js/picomatch-many | ours-wasm | 3924 | 4751 |  |  |  |  |  |  |  | 5709 |  | 14384 | 1323540 |
| js/cookie-many | ours | 1590 | 2719 | 126 | 78 | 175 | 180 | 25 | 1568 | 1558 | 319 | 322 | 8658 | 902984 |
| js/cookie-many | ours-pgo | 1993 | 2860 | 165 | 74 | 202 | 177 | 18 | 1751 | 1961 | 424 | 411 | 10035 | 944016 |
| js/cookie-many | ours-wasm | 1590 | 2719 |  |  |  |  |  |  |  | 3679 |  | 7988 | 678368 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 67 | 11349 |
| js/react-ssr | ours-wasm | 485 | 13755 |
| js/semver-many | ours-wasm | 6069 | 22221 |
| js/picomatch-many | ours-wasm | 3574 | 35310 |
| js/cookie-many | ours-wasm | 989 | 3085 |
