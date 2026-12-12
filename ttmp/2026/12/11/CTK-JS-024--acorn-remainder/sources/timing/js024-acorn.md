# Benchmarks: js024-acorn

- **Run:** 2026-12-12 04:58 UTC, commit 7d31a77; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 14.87 14.86 16.94 → 16.73 15.56 16.82.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3765–3793 MHz over the rounds; other reserved CPUs at most 88.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|
| js/startup | 34.6~ | 3.82~ | 41.7~ |
| js/acorn-parse | 484 | 2167 | 7975 |
| js/cookie-many | 433 | 2372 | 3036~ |
| js/crypto | 234~ | 451 | 2368~ |
| js/deltablue | 221 | 1132 | 2086 |
| js/navier-stokes | 222~ | 554~ | 1804~ |
| js/picomatch-many | 510 | 6866 | 7679 |
| js/react-ssr | 403~ | 2126 | 4112 |
| js/richards | 186 | 366 | 678 |
| js/semver-many | 687~ | 8545 | 8449 |
| js/splay | 655~ | 1210~ | 2314 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo | ours-pgo-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 436 | 2163 | 7897 |
| js/cookie-many | 397 | 2368 | 2991 |
| js/crypto | 188 | 447 | 2297 |
| js/deltablue | 183 | 1128 | 2038 |
| js/navier-stokes | 185 | 550 | 1750 |
| js/picomatch-many | 464 | 6863 | 7623 |
| js/react-ssr | 362 | 2123 | 4056 |
| js/richards | 151 | 363 | 633 |
| js/semver-many | 647 | 8541 | 8394 |
| js/splay | 557 | 1207 | 2172 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo | ours-pgo-wasm |
|---|---:|---:|
| js/acorn-parse | 4.96 | 18.13 |
| js/cookie-many | 5.97 | 7.54 |
| js/crypto | 2.38 | 12.21 |
| js/deltablue | 6.17 | 11.15 |
| js/navier-stokes | 2.97 | 9.47 |
| js/picomatch-many | 14.81 | 16.45 |
| js/react-ssr | 5.87 | 11.22 |
| js/richards | 2.40 | 4.20 |
| js/semver-many | 13.21 | 12.98 |
| js/splay | 2.17 | 3.90 |
| **geometric mean (programs)** | **4.885** | **9.637** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 4365 | 3053 | 118 | 106 | 341 | 671 | 37 | 2491 | 2062 | 647 | 304 | 14291 | 501712 |
| js/startup | ours-pgo-wasm | 3726 | 3072 |  |  |  |  |  |  |  | 3048 |  | 9845 | 406030 |
| js/acorn-parse | ours-pgo | 41747 | 37881 | 3016 | 835 | 2981 | 3192 | 206 | 29860 | 93781 | 7590 | 4494 | 226958 | 6739376 |
| js/acorn-parse | ours-pgo-wasm | 42173 | 38349 |  |  |  |  |  |  |  | 63972 |  | 144495 | 6029803 |
| js/cookie-many | ours-pgo | 2689 | 3641 | 297 | 123 | 326 | 272 | 50 | 3231 | 2783 | 566 | 455 | 14566 | 956536 |
| js/cookie-many | ours-pgo-wasm | 3531 | 3396 |  |  |  |  |  |  |  | 5045 |  | 11972 | 740022 |
| js/crypto | ours-pgo | 16249 | 17163 | 2390 | 1300 | 1189 | 1113 | 112 | 10365 | 33811 | 3089 | 2061 | 89248 | 2834256 |
| js/crypto | ours-pgo-wasm | 12787 | 14366 |  |  |  |  |  |  |  | 32123 |  | 59276 | 2154460 |
| js/deltablue | ours-pgo | 12355 | 14935 | 1133 | 493 | 1405 | 2420 | 229 | 9300 | 18386 | 2777 | 1244 | 66264 | 1937824 |
| js/deltablue | ours-pgo-wasm | 11233 | 12849 |  |  |  |  |  |  |  | 19660 |  | 43742 | 1550330 |
| js/navier-stokes | ours-pgo | 6579 | 7758 | 487 | 239 | 518 | 563 | 64 | 4030 | 6579 | 1394 | 790 | 29189 | 1101320 |
| js/navier-stokes | ours-pgo-wasm | 4851 | 7122 |  |  |  |  |  |  |  | 17659 |  | 29632 | 1037047 |
| js/picomatch-many | ours-pgo | 7419 | 6800 | 661 | 239 | 558 | 496 | 49 | 4719 | 14839 | 1411 | 1119 | 38518 | 2390264 |
| js/picomatch-many | ours-pgo-wasm | 7435 | 5621 |  |  |  |  |  |  |  | 9468 |  | 22523 | 1607772 |
| js/react-ssr | ours-pgo | 14518 | 12667 | 1359 | 360 | 945 | 725 | 72 | 11378 | 27236 | 2174 | 1603 | 73402 | 2720600 |
| js/react-ssr | ours-pgo-wasm | 12773 | 10798 |  |  |  |  |  |  |  | 19928 |  | 43499 | 2131166 |
| js/richards | ours-pgo | 9635 | 7276 | 476 | 260 | 656 | 545 | 58 | 4820 | 5969 | 1380 | 723 | 31982 | 1208616 |
| js/richards | ours-pgo-wasm | 5122 | 6112 |  |  |  |  |  |  |  | 8065 |  | 19298 | 899614 |
| js/semver-many | ours-pgo | 15615 | 11258 | 2573 | 274 | 706 | 715 | 80 | 7773 | 29870 | 2471 | 1999 | 73759 | 3705584 |
| js/semver-many | ours-pgo-wasm | 14607 | 9777 |  |  |  |  |  |  |  | 13479 |  | 37863 | 1966333 |
| js/splay | ours-pgo | 8611 | 11212 | 727 | 243 | 608 | 620 | 60 | 6455 | 19516 | 1782 | 983 | 51054 | 1572240 |
| js/splay | ours-pgo-wasm | 7306 | 7767 |  |  |  |  |  |  |  | 13198 |  | 28271 | 1507976 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-pgo-wasm | 68 | 7897 |
| js/cookie-many | ours-pgo-wasm | 989 | 2991 |
| js/crypto | ours-pgo-wasm | 0 | 2297 |
| js/deltablue | ours-pgo-wasm | 72 | 2038 |
| js/navier-stokes | ours-pgo-wasm | 74 | 1750 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 7623 |
| js/react-ssr | ours-pgo-wasm | 482 | 4056 |
| js/richards | ours-pgo-wasm | 0 | 633 |
| js/semver-many | ours-pgo-wasm | 6068 | 8394 |
| js/splay | ours-pgo-wasm | 12 | 2172 |
