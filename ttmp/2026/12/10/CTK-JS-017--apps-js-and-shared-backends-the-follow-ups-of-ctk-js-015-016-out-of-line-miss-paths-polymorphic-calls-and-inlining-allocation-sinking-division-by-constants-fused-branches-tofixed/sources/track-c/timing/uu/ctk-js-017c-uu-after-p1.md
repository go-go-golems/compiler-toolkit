# Benchmarks: ctk-js-017c-uu-after-p1

- **Run:** 2026-12-11 15:29 UTC, commit 94263fe; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.21 10.23 7.37 → 10.81 10.16 8.02.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3792 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/startup | 29.7~ | 35.6~ | 3.24~ | 2.61~ | 36.0~ | 38.9~ |
| js/richards | 182 | 2264 | 1770 | 1356 | 1764 | 1480 |
| js/deltablue | 215 | 3977 | 3705 | 3189 | 4219 | 4225 |
| js/navier-stokes | 204 | 2209 | 1475 | 382 | 1765 | 794 |
| js/splay | 519~ | 710~ | 1080~ | 1027~ | 1262~ | 1947~ |
| js/crypto | 219 | 3477 | 1568 | 629 | 1882 | 2836~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| js/richards | 151 | 2229 | 1767 | 1353 | 1720 | 1440 |
| js/deltablue | 181 | 3936 | 3701 | 3186 | 4171 | 4178 |
| js/navier-stokes | 170 | 2172 | 1471 | 380 | 1725 | 750 |
| js/splay | 444 | 646 | 1077 | 1024 | 1155 | 1836 |
| js/crypto | 187 | 3437 | 1565 | 626 | 1839 | 2770 |

## JS: run time relative to node-sparkplug (lower is faster)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 0.07 | 0.79 | 0.61 | 0.77 | 0.65 |
| js/deltablue | 0.05 | 0.94 | 0.81 | 1.06 | 1.06 |
| js/navier-stokes | 0.08 | 0.68 | 0.17 | 0.79 | 0.35 |
| js/splay | 0.69 | 1.67 | 1.58 | 1.79 | 2.84 |
| js/crypto | 0.05 | 0.46 | 0.18 | 0.54 | 0.81 |
| **geometric mean (programs)** | **0.098** | **0.825** | **0.477** | **0.909** | **0.885** |

## JS: run time relative to node (lower is faster)

| workload | node-sparkplug | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 14.80 | 11.73 | 8.99 | 11.43 | 9.56 |
| js/deltablue | 21.73 | 20.44 | 17.59 | 23.03 | 23.07 |
| js/navier-stokes | 12.76 | 8.64 | 2.23 | 10.13 | 4.40 |
| js/splay | 1.46 | 2.42 | 2.31 | 2.60 | 4.13 |
| js/crypto | 18.41 | 8.38 | 3.35 | 9.85 | 14.84 |
| **geometric mean (programs)** | **10.191** | **8.412** | **4.865** | **9.266** | **9.016** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1823 | 1737 | 138 | 45 | 124 | 112 | 16 | 953 | 847 | 215 | 174 | 6182 | 542592 |
| js/startup | ours-pgo | 1473 | 1872 | 118 | 35 | 108 | 100 | 20 | 816 | 678 | 180 | 175 | 5574 | 542592 |
| js/startup | ours-wasm | 1823 | 1737 |  |  |  |  |  |  |  | 1477 |  | 5037 | 428270 |
| js/startup | ours-pgo-wasm | 1473 | 1872 |  |  |  |  |  |  |  | 1266 |  | 4610 | 428270 |
| js/richards | ours | 1860 | 2963 | 202 | 91 | 207 | 247 | 40 | 1885 | 1601 | 434 | 417 | 9947 | 1073000 |
| js/richards | ours-pgo | 2774 | 4538 | 293 | 119 | 251 | 256 | 23 | 3693 | 3286 | 637 | 665 | 16533 | 1421376 |
| js/richards | ours-wasm | 1860 | 2963 |  |  |  |  |  |  |  | 2757 |  | 7579 | 814477 |
| js/richards | ours-pgo-wasm | 2774 | 4538 |  |  |  |  |  |  |  | 4845 |  | 12157 | 1071110 |
| js/deltablue | ours | 2245 | 3898 | 280 | 95 | 232 | 226 | 28 | 3335 | 2378 | 482 | 500 | 13698 | 1245144 |
| js/deltablue | ours-pgo | 5986 | 10369 | 774 | 231 | 540 | 571 | 51 | 5528 | 11144 | 1247 | 1336 | 37776 | 2539696 |
| js/deltablue | ours-wasm | 2245 | 3898 |  |  |  |  |  |  |  | 3941 |  | 10084 | 944917 |
| js/deltablue | ours-pgo-wasm | 5986 | 10369 |  |  |  |  |  |  |  | 11523 |  | 27878 | 1970933 |
| js/navier-stokes | ours | 2807 | 3602 | 239 | 116 | 228 | 249 | 42 | 2142 | 2152 | 438 | 438 | 12454 | 1051712 |
| js/navier-stokes | ours-pgo | 3426 | 3862 | 263 | 104 | 233 | 249 | 35 | 2404 | 2681 | 477 | 597 | 14330 | 1199384 |
| js/navier-stokes | ours-wasm | 2807 | 3602 |  |  |  |  |  |  |  | 3523 |  | 9932 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 3426 | 3862 |  |  |  |  |  |  |  | 6426 |  | 13713 | 1047805 |
| js/splay | ours | 1774 | 1853 | 109 | 50 | 118 | 124 | 15 | 1111 | 1145 | 271 | 251 | 6819 | 711632 |
| js/splay | ours-pgo | 4461 | 5725 | 511 | 127 | 324 | 322 | 22 | 3276 | 13573 | 942 | 1066 | 30348 | 2063520 |
| js/splay | ours-wasm | 1774 | 1853 |  |  |  |  |  |  |  | 1904 |  | 5530 | 552638 |
| js/splay | ours-pgo-wasm | 4461 | 5725 |  |  |  |  |  |  |  | 7515 |  | 17701 | 1468916 |
| js/crypto | ours | 5898 | 6591 | 1408 | 136 | 364 | 365 | 38 | 3720 | 18284 | 1153 | 1458 | 39414 | 3521928 |
| js/crypto | ours-pgo | 8864 | 9766 | 1836 | 218 | 511 | 447 | 27 | 5905 | 45890 | 2130 | 2295 | 77888 | 5217888 |
| js/crypto | ours-wasm | 5898 | 6591 |  |  |  |  |  |  |  | 10937 |  | 23425 | 1891820 |
| js/crypto | ours-pgo-wasm | 8864 | 9766 |  |  |  |  |  |  |  | 29554 |  | 48184 | 3269186 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1720 |
| js/richards | ours-pgo-wasm | 0 | 1440 |
| js/deltablue | ours-wasm | 72 | 4171 |
| js/deltablue | ours-pgo-wasm | 72 | 4178 |
| js/navier-stokes | ours-wasm | 1142 | 1725 |
| js/navier-stokes | ours-pgo-wasm | 1 | 750 |
| js/splay | ours-wasm | 12 | 1155 |
| js/splay | ours-pgo-wasm | 12 | 1836 |
| js/crypto | ours-wasm | 0 | 1839 |
| js/crypto | ours-pgo-wasm | 0 | 2770 |
