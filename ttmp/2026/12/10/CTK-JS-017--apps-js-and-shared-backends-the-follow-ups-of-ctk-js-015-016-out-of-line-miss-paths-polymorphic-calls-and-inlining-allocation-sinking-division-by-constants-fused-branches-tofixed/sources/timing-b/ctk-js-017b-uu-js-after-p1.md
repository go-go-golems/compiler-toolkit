# Benchmarks: ctk-js-017b-uu-js-after-p1

- **Run:** 2026-12-11 01:22 UTC, commit 8bfb12c+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.78 2.79 4.5 → 2.81 2.78 4.34.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3796 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/startup | 30.0~ | 2.98 | 2.53 |
| js/richards | 180~ | 1635 | 1343 |
| js/deltablue | 209 | 3528 | 3022 |
| js/navier-stokes | 201 | 1395 | 378 |
| js/splay | 477 | 873 | 830 |
| js/crypto | 216 | 1459 | 550 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo |
|---|---:|---:|---:|
| js/richards | 150 | 1632 | 1340 |
| js/deltablue | 179 | 3525 | 3020 |
| js/navier-stokes | 169 | 1392 | 375 |
| js/splay | 406 | 870 | 827 |
| js/crypto | 185 | 1456 | 547 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo |
|---|---:|---:|
| js/richards | 10.90 | 8.96 |
| js/deltablue | 19.64 | 16.83 |
| js/navier-stokes | 8.24 | 2.22 |
| js/splay | 2.14 | 2.04 |
| js/crypto | 7.86 | 2.95 |
| **geometric mean (programs)** | **7.844** | **4.578** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1474 | 1186 | 82 | 31 | 86 | 65 | 14 | 684 | 658 | 186 | 167 | 4660 | 534400 |
| js/startup | ours-pgo | 1143 | 1394 | 56 | 34 | 68 | 65 | 10 | 621 | 541 | 145 | 168 | 4267 | 534400 |
| js/richards | ours | 1365 | 2253 | 164 | 66 | 148 | 138 | 18 | 1365 | 1305 | 335 | 399 | 7603 | 1056616 |
| js/richards | ours-pgo | 1835 | 2398 | 169 | 69 | 169 | 154 | 17 | 1451 | 1386 | 347 | 426 | 8481 | 1085504 |
| js/deltablue | ours | 1643 | 2587 | 518 | 68 | 164 | 156 | 74 | 1521 | 1599 | 365 | 452 | 9208 | 1224664 |
| js/deltablue | ours-pgo | 1850 | 2878 | 223 | 80 | 180 | 183 | 21 | 1772 | 2751 | 464 | 579 | 11052 | 1351856 |
| js/navier-stokes | ours | 1543 | 2299 | 157 | 71 | 146 | 145 | 17 | 1380 | 1428 | 321 | 406 | 7961 | 1031232 |
| js/navier-stokes | ours-pgo | 1670 | 2885 | 178 | 74 | 165 | 171 | 18 | 1521 | 1806 | 369 | 493 | 9411 | 1142040 |
| js/splay | ours | 1325 | 1593 | 93 | 42 | 90 | 86 | 13 | 809 | 816 | 191 | 228 | 5313 | 703440 |
| js/splay | ours-pgo | 1531 | 1758 | 125 | 56 | 123 | 130 | 12 | 1094 | 1687 | 333 | 301 | 7200 | 855200 |
| js/crypto | ours | 4591 | 4503 | 1159 | 106 | 231 | 268 | 23 | 3336 | 14072 | 806 | 1286 | 30473 | 3509640 |
| js/crypto | ours-pgo | 3859 | 5584 | 1211 | 129 | 282 | 285 | 27 | 2954 | 11903 | 931 | 1386 | 28668 | 3341920 |
