# Benchmarks: js017a-bling-before-p2

- **Run:** 2026-12-11 01:25 UTC, commit 3b0b671+; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 1.06 1.14 2.64 → 1.09 1.13 2.2.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/startup | 18.2~ | 2.18~ | 1.96~ | 20.2 |
| js/acorn-parse | 230 | 4477 | 901 | 7310 |
| js/react-ssr | 182 | 5176 | 1347 | 8763 |
| js/semver-many | 288 | 10163 | 5432 | 13733 |
| js/picomatch-many | 238 | 14783 | 4774 | 21772 |
| js/cookie-many | 157 | 1151 | 1055 | 1588 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 204 | 4475 | 899 | 7278 |
| js/react-ssr | 159 | 5174 | 1345 | 8718 |
| js/semver-many | 268 | 10161 | 5430 | 13708 |
| js/picomatch-many | 216 | 14781 | 4772 | 21736 |
| js/cookie-many | 139 | 1149 | 1053 | 1564 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/acorn-parse | 21.94 | 4.41 | 35.68 |
| js/react-ssr | 32.53 | 8.46 | 54.82 |
| js/semver-many | 37.87 | 20.24 | 51.09 |
| js/picomatch-many | 68.40 | 22.08 | 100.58 |
| js/cookie-many | 8.29 | 7.60 | 11.29 |
| **geometric mean (programs)** | **27.359** | **10.485** | **40.831** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2583 | 3885 | 152 | 37 | 143 | 141 | 1229 | 1037 | 369 | 143 | 9718 | 617400 |
| js/startup | ours-pgo | 2487 | 2054 | 119 | 35 | 113 | 126 | 1110 | 719 | 276 | 151 | 7191 | 617400 |
| js/startup | ours-wasm | 2583 | 3885 |  |  |  |  |  |  | 2629 |  | 9097 | 428270 |
| js/acorn-parse | ours | 7771 | 11170 | 973 | 184 | 517 | 533 | 7627 | 10699 | 2321 | 1067 | 42859 | 4143144 |
| js/acorn-parse | ours-pgo | 11465 | 12466 | 1409 | 239 | 662 | 667 | 12052 | 14769 | 8679 | 1903 | 64311 | 4602192 |
| js/acorn-parse | ours-wasm | 7771 | 11170 |  |  |  |  |  |  | 11963 |  | 30904 | 3562801 |
| js/react-ssr | ours | 11106 | 7321 | 958 | 149 | 380 | 365 | 5927 | 8203 | 1404 | 862 | 36673 | 2815344 |
| js/react-ssr | ours-pgo | 8449 | 6513 | 1368 | 146 | 338 | 343 | 5691 | 6394 | 1227 | 849 | 31316 | 2487880 |
| js/react-ssr | ours-wasm | 11106 | 7321 |  |  |  |  |  |  | 11047 |  | 29473 | 2516379 |
| js/semver-many | ours | 3931 | 4358 | 476 | 102 | 222 | 223 | 3290 | 7398 | 837 | 567 | 21401 | 1764648 |
| js/semver-many | ours-pgo | 6585 | 7612 | 1138 | 163 | 387 | 386 | 6367 | 26655 | 2223 | 1276 | 52791 | 3862088 |
| js/semver-many | ours-wasm | 3931 | 4358 |  |  |  |  |  |  | 8010 |  | 16298 | 1356441 |
| js/picomatch-many | ours | 4398 | 5379 | 490 | 119 | 276 | 261 | 3576 | 4152 | 891 | 578 | 20120 | 1829656 |
| js/picomatch-many | ours-pgo | 4625 | 7002 | 573 | 121 | 288 | 305 | 4043 | 7570 | 1016 | 645 | 26188 | 1960944 |
| js/picomatch-many | ours-wasm | 4398 | 5379 |  |  |  |  |  |  | 6861 |  | 16639 | 1520761 |
| js/cookie-many | ours | 1666 | 2773 | 169 | 70 | 148 | 157 | 1828 | 1214 | 448 | 309 | 8782 | 1039264 |
| js/cookie-many | ours-pgo | 1755 | 2846 | 183 | 83 | 152 | 157 | 1950 | 1233 | 429 | 330 | 9116 | 1039336 |
| js/cookie-many | ours-wasm | 1666 | 2773 |  |  |  |  |  |  | 2942 |  | 7382 | 735509 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 7278 |
| js/react-ssr | ours-wasm | 482 | 8718 |
| js/semver-many | ours-wasm | 6068 | 13708 |
| js/picomatch-many | ours-wasm | 3574 | 21736 |
| js/cookie-many | ours-wasm | 989 | 1564 |
