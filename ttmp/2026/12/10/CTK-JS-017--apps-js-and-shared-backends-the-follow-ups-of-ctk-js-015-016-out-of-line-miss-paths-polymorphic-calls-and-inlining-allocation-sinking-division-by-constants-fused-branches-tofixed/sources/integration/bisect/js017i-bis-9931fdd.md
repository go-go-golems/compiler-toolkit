# Benchmarks: js017i-bis-9931fdd

- **Run:** 2026-12-11 21:34 UTC, commit 9931fdd; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.23 11.15 11.57 → 9.36 10.46 11.27.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3790 MHz over the rounds; other reserved CPUs at most 9.7 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 30.4 | 3.55~ | 3.00~ | 35.7 | 36.6 |
| js/splay | 549~ | 1061 | 1002~ | 1203~ | 1259 |
| js/acorn-parse | 451 | 8430 | 2032 | 12690~ | 3797 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/splay | 475 | 1057 | 999 | 1095 | 1154 |
| js/acorn-parse | 409 | 8426 | 2029 | 12638 | 3746 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/splay | 2.22 | 2.10 | 2.30 | 2.43 |
| js/acorn-parse | 20.62 | 4.97 | 30.93 | 9.17 |
| **geometric mean (programs)** | **6.772** | **3.231** | **8.440** | **4.718** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2031 | 1346 | 121 | 78 | 365 | 134 | 30 | 1045 | 858 | 220 | 162 | 6451 | 501632 |
| js/startup | ours-pgo | 1967 | 1386 | 95 | 36 | 122 | 112 | 26 | 919 | 754 | 204 | 159 | 5811 | 501632 |
| js/startup | ours-wasm | 2031 | 1346 |  |  |  |  |  |  |  | 1416 |  | 4793 | 405553 |
| js/startup | ours-pgo-wasm | 1967 | 1386 |  |  |  |  |  |  |  | 1304 |  | 4657 | 405553 |
| js/splay | ours | 2144 | 1814 | 119 | 56 | 153 | 111 | 26 | 1512 | 1425 | 345 | 209 | 7963 | 654288 |
| js/splay | ours-pgo | 2363 | 2228 | 177 | 67 | 171 | 155 | 20 | 1711 | 1744 | 390 | 268 | 9366 | 793760 |
| js/splay | ours-wasm | 2144 | 1814 |  |  |  |  |  |  |  | 1806 |  | 5765 | 516019 |
| js/splay | ours-pgo-wasm | 2363 | 2228 |  |  |  |  |  |  |  | 2529 |  | 7119 | 622043 |
| js/acorn-parse | ours | 8775 | 7255 | 863 | 293 | 658 | 585 | 49 | 7567 | 13797 | 1763 | 1586 | 43415 | 3908488 |
| js/acorn-parse | ours-pgo | 12618 | 11509 | 1152 | 425 | 933 | 862 | 94 | 11413 | 19335 | 2112 | 1913 | 62876 | 4297824 |
| js/acorn-parse | ours-wasm | 8775 | 7255 |  |  |  |  |  |  |  | 13448 |  | 29478 | 3201728 |
| js/acorn-parse | ours-pgo-wasm | 12618 | 11509 |  |  |  |  |  |  |  | 16074 |  | 40200 | 3436432 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/splay | ours-wasm | 12 | 1095 |
| js/splay | ours-pgo-wasm | 12 | 1154 |
| js/acorn-parse | ours-wasm | 68 | 12638 |
| js/acorn-parse | ours-pgo-wasm | 68 | 3746 |
