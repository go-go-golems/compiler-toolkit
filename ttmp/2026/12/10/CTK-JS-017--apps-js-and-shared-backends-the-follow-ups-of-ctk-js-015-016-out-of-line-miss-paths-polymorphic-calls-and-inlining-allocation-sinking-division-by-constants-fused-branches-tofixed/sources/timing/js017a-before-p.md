# Benchmarks: js017a-before-p

- **Run:** 2026-12-11 01:25 UTC, commit 3b0b671+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.78 2.4 4.03 → 1.15 1.35 2.73.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/startup | 29.4 | 2.94 | 2.50~ | 36.4 |
| js/acorn-parse | 422 | 7658 | 1933 | 12569~ |
| js/react-ssr | 351 | 8624 | 2975 | 14540~ |
| js/semver-many | 668 | 17676 | 9883 | 25350 |
| js/picomatch-many | 484 | 25937 | 10422 | 35077 |
| js/cookie-many | 433 | 2489 | 2332 | 3031 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 381 | 7655 | 1930 | 12520 |
| js/react-ssr | 315 | 8621 | 2972 | 14483 |
| js/semver-many | 639 | 17673 | 9881 | 25308 |
| js/picomatch-many | 451 | 25934 | 10420 | 35031 |
| js/cookie-many | 402 | 2486 | 2330 | 2994 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 20.10 | 5.07 | 32.88 |
| js/react-ssr | 27.39 | 9.44 | 46.02 |
| js/semver-many | 27.65 | 15.46 | 39.60 |
| js/picomatch-many | 57.52 | 23.11 | 77.70 |
| js/cookie-many | 6.19 | 5.80 | 7.45 |
| **geometric mean (programs)** | **22.223** | **9.983** | **32.213** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1497 | 1269 | 76 | 27 | 93 | 70 | 12 | 666 | 637 | 173 | 165 | 4684 | 542592 |
| js/startup | ours-pgo | 1146 | 1290 | 60 | 33 | 69 | 65 | 11 | 628 | 573 | 141 | 166 | 4181 | 542592 |
| js/startup | ours-wasm | 1497 | 1269 |  |  |  |  |  |  |  | 1023 |  | 3789 | 428270 |
| js/acorn-parse | ours | 5713 | 6641 | 822 | 182 | 415 | 418 | 30 | 4640 | 11871 | 1253 | 1572 | 33557 | 4436872 |
| js/acorn-parse | ours-pgo | 7005 | 9395 | 1233 | 254 | 575 | 584 | 44 | 7859 | 15816 | 1640 | 2143 | 46547 | 5137504 |
| js/acorn-parse | ours-wasm | 5713 | 6641 |  |  |  |  |  |  |  | 9058 |  | 21412 | 3562827 |
| js/react-ssr | ours | 5155 | 6400 | 856 | 168 | 375 | 388 | 25 | 3746 | 12133 | 1027 | 1539 | 31811 | 3981624 |
| js/react-ssr | ours-pgo | 3987 | 4972 | 805 | 120 | 284 | 294 | 26 | 3357 | 11666 | 892 | 1363 | 27765 | 3301904 |
| js/react-ssr | ours-wasm | 5155 | 6400 |  |  |  |  |  |  |  | 8889 |  | 20444 | 2516519 |
| js/semver-many | ours | 3067 | 3249 | 398 | 89 | 187 | 187 | 26 | 1982 | 6570 | 642 | 900 | 17297 | 2398416 |
| js/semver-many | ours-pgo | 6209 | 6221 | 952 | 132 | 319 | 334 | 22 | 3459 | 21974 | 1397 | 2130 | 43148 | 5577128 |
| js/semver-many | ours-wasm | 3067 | 3249 |  |  |  |  |  |  |  | 4722 |  | 11038 | 1356467 |
| js/picomatch-many | ours | 2856 | 3881 | 415 | 97 | 222 | 225 | 17 | 2286 | 8446 | 674 | 928 | 20046 | 2422488 |
| js/picomatch-many | ours-pgo | 3232 | 4285 | 518 | 125 | 260 | 267 | 20 | 2618 | 7657 | 783 | 1086 | 20850 | 2725808 |
| js/picomatch-many | ours-wasm | 2856 | 3881 |  |  |  |  |  |  |  | 4990 |  | 11726 | 1520941 |
| js/cookie-many | ours | 1208 | 2098 | 131 | 69 | 131 | 134 | 14 | 1974 | 1247 | 301 | 360 | 7667 | 972616 |
| js/cookie-many | ours-pgo | 1294 | 2152 | 150 | 61 | 139 | 135 | 17 | 1321 | 1402 | 291 | 376 | 7337 | 1017744 |
| js/cookie-many | ours-wasm | 1208 | 2098 |  |  |  |  |  |  |  | 2214 |  | 5520 | 735535 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 12520 |
| js/react-ssr | ours-wasm | 482 | 14483 |
| js/semver-many | ours-wasm | 6068 | 25308 |
| js/picomatch-many | ours-wasm | 3574 | 35031 |
| js/cookie-many | ours-wasm | 989 | 2994 |
