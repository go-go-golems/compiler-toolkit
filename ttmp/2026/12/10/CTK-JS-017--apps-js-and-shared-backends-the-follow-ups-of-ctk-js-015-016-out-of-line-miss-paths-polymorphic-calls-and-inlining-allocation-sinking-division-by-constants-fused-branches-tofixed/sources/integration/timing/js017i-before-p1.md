# Benchmarks: js017i-before-p1

- **Run:** 2026-12-11 20:40 UTC, commit 80a7cd2; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.91 13.77 14.51 → 9.65 12.38 13.92.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3791 MHz over the rounds; other reserved CPUs at most 0.4 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 33.3~ | 3.13 | 2.59~ | 37.4~ | 38.3~ |
| js/richards | 186 | 1777 | 1402 | 1770 | 1231 |
| js/deltablue | 217 | 3709 | 3002 | 4176 | 2915 |
| js/navier-stokes | 205 | 1480 | 382 | 1779 | 771~ |
| js/splay | 606~ | 1048 | 1067~ | 1220~ | 1226~ |
| js/crypto | 221 | 1573 | 610 | 1906 | 1395 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 151 | 1774 | 1399 | 1729 | 1190 |
| js/deltablue | 182 | 3705 | 2999 | 4133 | 2874 |
| js/navier-stokes | 171 | 1477 | 380 | 1738 | 726 |
| js/splay | 523 | 1045 | 1065 | 1113 | 1117 |
| js/crypto | 187 | 1570 | 608 | 1856 | 1337 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 11.71 | 9.24 | 11.42 | 7.86 |
| js/deltablue | 20.38 | 16.50 | 22.74 | 15.81 |
| js/navier-stokes | 8.63 | 2.22 | 10.16 | 4.24 |
| js/splay | 2.00 | 2.03 | 2.13 | 2.14 |
| js/crypto | 8.39 | 3.25 | 9.91 | 7.14 |
| **geometric mean (programs)** | **8.082** | **4.676** | **8.893** | **6.041** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 3993 | 3912 | 194 | 78 | 229 | 221 | 39 | 2123 | 1994 | 541 | 271 | 13594 | 542592 |
| js/startup | ours-pgo | 4195 | 5130 | 219 | 114 | 240 | 243 | 54 | 2308 | 1813 | 588 | 284 | 15188 | 542592 |
| js/startup | ours-wasm | 3993 | 3912 |  |  |  |  |  |  |  | 3853 |  | 11757 | 428270 |
| js/startup | ours-pgo-wasm | 4195 | 5130 |  |  |  |  |  |  |  | 3946 |  | 13271 | 428270 |
| js/richards | ours | 4129 | 8566 | 418 | 213 | 502 | 541 | 87 | 4705 | 4281 | 1087 | 910 | 25439 | 1073000 |
| js/richards | ours-pgo | 4080 | 5848 | 329 | 138 | 335 | 342 | 47 | 3897 | 2775 | 650 | 473 | 18915 | 1110080 |
| js/richards | ours-wasm | 4129 | 8566 |  |  |  |  |  |  |  | 7386 |  | 20081 | 814477 |
| js/richards | ours-pgo-wasm | 4080 | 5848 |  |  |  |  |  |  |  | 5074 |  | 15002 | 834022 |
| js/deltablue | ours | 3531 | 5356 | 391 | 177 | 417 | 322 | 50 | 3632 | 3314 | 737 | 753 | 18680 | 1245144 |
| js/deltablue | ours-pgo | 4042 | 6791 | 428 | 161 | 366 | 444 | 61 | 3812 | 3987 | 832 | 672 | 21596 | 1388720 |
| js/deltablue | ours-wasm | 3531 | 5356 |  |  |  |  |  |  |  | 6299 |  | 15186 | 944917 |
| js/deltablue | ours-pgo-wasm | 4042 | 6791 |  |  |  |  |  |  |  | 6231 |  | 17064 | 1070960 |
| js/navier-stokes | ours | 3204 | 5891 | 285 | 129 | 280 | 354 | 40 | 3207 | 3134 | 743 | 489 | 17756 | 1051712 |
| js/navier-stokes | ours-pgo | 4153 | 7199 | 323 | 137 | 372 | 353 | 57 | 3431 | 3980 | 750 | 644 | 21399 | 1174808 |
| js/navier-stokes | ours-wasm | 3204 | 5891 |  |  |  |  |  |  |  | 5068 |  | 14162 | 797255 |
| js/navier-stokes | ours-pgo-wasm | 4153 | 7199 |  |  |  |  |  |  |  | 9547 |  | 20899 | 1026192 |
| js/splay | ours | 2099 | 2277 | 122 | 57 | 145 | 129 | 12 | 1322 | 1439 | 307 | 255 | 8164 | 711632 |
| js/splay | ours-pgo | 2425 | 3718 | 230 | 88 | 187 | 186 | 30 | 2238 | 2162 | 449 | 378 | 12091 | 875680 |
| js/splay | ours-wasm | 2099 | 2277 |  |  |  |  |  |  |  | 2262 |  | 6639 | 552638 |
| js/splay | ours-pgo-wasm | 2425 | 3718 |  |  |  |  |  |  |  | 3952 |  | 10095 | 667749 |
| js/crypto | ours | 6825 | 5448 | 1290 | 167 | 359 | 337 | 25 | 3314 | 15788 | 1489 | 1405 | 36447 | 3521928 |
| js/crypto | ours-pgo | 4738 | 6668 | 1359 | 165 | 354 | 365 | 29 | 3785 | 13030 | 1084 | 1461 | 33037 | 3399264 |
| js/crypto | ours-wasm | 6825 | 5448 |  |  |  |  |  |  |  | 9356 |  | 21629 | 1891820 |
| js/crypto | ours-pgo-wasm | 4738 | 6668 |  |  |  |  |  |  |  | 11936 |  | 23342 | 2197060 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1729 |
| js/richards | ours-pgo-wasm | 0 | 1190 |
| js/deltablue | ours-wasm | 72 | 4133 |
| js/deltablue | ours-pgo-wasm | 72 | 2874 |
| js/navier-stokes | ours-wasm | 1142 | 1738 |
| js/navier-stokes | ours-pgo-wasm | 1 | 726 |
| js/splay | ours-wasm | 12 | 1113 |
| js/splay | ours-pgo-wasm | 12 | 1117 |
| js/crypto | ours-wasm | 0 | 1856 |
| js/crypto | ours-pgo-wasm | 0 | 1337 |
