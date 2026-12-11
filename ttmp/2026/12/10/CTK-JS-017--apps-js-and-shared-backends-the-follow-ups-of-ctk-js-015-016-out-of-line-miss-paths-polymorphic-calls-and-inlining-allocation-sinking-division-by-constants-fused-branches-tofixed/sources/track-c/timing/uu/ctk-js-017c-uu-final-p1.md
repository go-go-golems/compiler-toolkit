# Benchmarks: ctk-js-017c-uu-final-p1

- **Run:** 2026-12-11 16:37 UTC, commit 5bf8f5d+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 13.93 12.6 11.29 → 10.24 11.14 11.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3791 MHz over the rounds; other reserved CPUs at most 15.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 33.8~ | 40.7~ | 3.48~ | 2.70~ | 40.6~ | 41.6~ |
| js/richards | 191 | 2286 | 1774 | 1380 | 1775 | 1428~ |
| js/deltablue | 221 | 3940 | 3969~ | 2916 | 4184 | 3940~ |
| js/navier-stokes | 207~ | 2218 | 1473~ | 382 | 1776~ | 811~ |
| js/splay | 548~ | 764~ | 1031~ | 1042~ | 1336~ | 1928~ |
| js/crypto | 226 | 3500~ | 1568 | 618 | 1887 | 2412~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/richards | 153 | 2245 | 1771 | 1378 | 1731 | 1377 |
| js/deltablue | 182 | 3901 | 3966 | 2913 | 4141 | 3885 |
| js/navier-stokes | 172 | 2176 | 1469 | 379 | 1733 | 759 |
| js/splay | 472 | 704 | 1027 | 1039 | 1218 | 1815 |
| js/crypto | 188 | 3455 | 1565 | 615 | 1841 | 2353 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 0.07 | 0.79 | 0.61 | 0.77 | 0.61 |
| js/deltablue | 0.05 | 1.02 | 0.75 | 1.06 | 1.00 |
| js/navier-stokes | 0.08 | 0.68 | 0.17 | 0.80 | 0.35 |
| js/splay | 0.67 | 1.46 | 1.48 | 1.73 | 2.58 |
| js/crypto | 0.05 | 0.45 | 0.18 | 0.53 | 0.68 |
| **geometric mean (programs)** | **0.098** | **0.814** | **0.462** | **0.903** | **0.822** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 14.69 | 11.59 | 9.02 | 11.33 | 9.02 |
| js/deltablue | 21.41 | 21.77 | 15.99 | 22.73 | 21.33 |
| js/navier-stokes | 12.68 | 8.56 | 2.21 | 10.10 | 4.42 |
| js/splay | 1.49 | 2.18 | 2.20 | 2.58 | 3.84 |
| js/crypto | 18.33 | 8.30 | 3.26 | 9.77 | 12.48 |
| **geometric mean (programs)** | **10.175** | **8.285** | **4.698** | **9.190** | **8.359** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 2036 | 1646 | 109 | 34 | 127 | 75 | 14 | 788 | 823 | 225 | 181 | 6057 | 542592 |
| js/startup | ours-pgo | 1992 | 1455 | 84 | 37 | 95 | 77 | 23 | 749 | 817 | 242 | 188 | 5756 | 542592 |
| js/startup | ours-wasm | 2036 | 1646 |  |  |  |  |  |  |  | 1669 |  | 5351 | 428270 |
| js/startup | ours-pgo-wasm | 1992 | 1455 |  |  |  |  |  |  |  | 1518 |  | 4965 | 428270 |
| js/richards | ours | 1957 | 2924 | 200 | 89 | 196 | 182 | 27 | 1722 | 1578 | 379 | 401 | 9655 | 1073000 |
| js/richards | ours-pgo | 2965 | 3769 | 285 | 138 | 244 | 221 | 27 | 2267 | 2672 | 545 | 601 | 13733 | 1343552 |
| js/richards | ours-wasm | 1957 | 2924 |  |  |  |  |  |  |  | 2790 |  | 7671 | 814477 |
| js/richards | ours-pgo-wasm | 2965 | 3769 |  |  |  |  |  |  |  | 5086 |  | 11820 | 1009358 |
| js/deltablue | ours | 2955 | 5279 | 1151 | 146 | 343 | 325 | 201 | 3203 | 2747 | 642 | 479 | 17471 | 1245144 |
| js/deltablue | ours-pgo | 5566 | 7315 | 631 | 158 | 377 | 429 | 28 | 6374 | 8537 | 1111 | 1214 | 31739 | 2420912 |
| js/deltablue | ours-wasm | 2955 | 5279 |  |  |  |  |  |  |  | 4911 |  | 13145 | 944917 |
| js/deltablue | ours-pgo-wasm | 5566 | 7315 |  |  |  |  |  |  |  | 10183 |  | 23064 | 1884295 |
| js/navier-stokes | ours | 2849 | 4548 | 318 | 156 | 251 | 308 | 39 | 3044 | 2824 | 640 | 488 | 15464 | 1051712 |
| js/navier-stokes | ours-pgo | 3370 | 5744 | 356 | 125 | 324 | 326 | 42 | 3381 | 4283 | 764 | 820 | 19533 | 1174808 |
| js/navier-stokes | ours-wasm | 2849 | 4548 |  |  |  |  |  |  |  | 4698 |  | 12094 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 3370 | 5744 |  |  |  |  |  |  |  | 9074 |  | 18188 | 1025097 |
| js/splay | ours | 2729 | 4185 | 195 | 59 | 193 | 183 | 24 | 1771 | 1716 | 394 | 293 | 11742 | 711632 |
| js/splay | ours-pgo | 6254 | 7544 | 1533 | 212 | 441 | 467 | 188 | 4679 | 14440 | 1097 | 976 | 37830 | 1686688 |
| js/splay | ours-wasm | 2729 | 4185 |  |  |  |  |  |  |  | 3156 |  | 10070 | 552638 |
| js/splay | ours-pgo-wasm | 6254 | 7544 |  |  |  |  |  |  |  | 8906 |  | 22703 | 1220221 |
| js/crypto | ours | 8042 | 7622 | 1621 | 181 | 415 | 447 | 30 | 5945 | 18982 | 1528 | 1768 | 46581 | 3521928 |
| js/crypto | ours-pgo | 11252 | 14225 | 2736 | 322 | 716 | 872 | 83 | 8601 | 29238 | 2356 | 2642 | 73043 | 4890208 |
| js/crypto | ours-wasm | 8042 | 7622 |  |  |  |  |  |  |  | 14028 |  | 29692 | 1891820 |
| js/crypto | ours-pgo-wasm | 11252 | 14225 |  |  |  |  |  |  |  | 30061 |  | 55538 | 2953766 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1731 |
| js/richards | ours-pgo-wasm | 0 | 1377 |
| js/deltablue | ours-wasm | 72 | 4141 |
| js/deltablue | ours-pgo-wasm | 72 | 3885 |
| js/navier-stokes | ours-wasm | 1142 | 1733 |
| js/navier-stokes | ours-pgo-wasm | 1 | 759 |
| js/splay | ours-wasm | 12 | 1218 |
| js/splay | ours-pgo-wasm | 12 | 1815 |
| js/crypto | ours-wasm | 0 | 1841 |
| js/crypto | ours-pgo-wasm | 0 | 2353 |
