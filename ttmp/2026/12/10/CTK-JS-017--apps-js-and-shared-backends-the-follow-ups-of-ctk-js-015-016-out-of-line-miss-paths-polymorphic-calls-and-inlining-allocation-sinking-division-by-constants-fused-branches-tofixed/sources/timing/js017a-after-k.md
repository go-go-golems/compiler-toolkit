# Benchmarks: js017a-after-k

- **Run:** 2026-12-11 15:43 UTC, commit caa030a+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.38 10.33 9.08 → 10.82 10.56 9.59.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3793 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 370 | 178 | 195~ | 323 |
| js/loop | 486 | 176 | 175 | 277 |
| js/gcd | 576 | 530 | 343 | 605 |
| js/collatz | 276 | 598 | 228 | 750 |
| js/primes | 1040 | 1060 | 1027 | 1089 |
| js/mandel | 50.2 | 18.2 | 17.3 | 62.1 |
| js/series | 58.3 | 23.4 | 22.5 | 60.9 |
| js/strbuild | 124 | 600 | 452 | 735 |
| js/numstr | 818 | 1138 | 930 | 1388 |
| js/closures | 75.4~ | 252 | 145 | 373 |
| js/trycatch | 1784 | 43.6 | 44.0 | 99.0 |
| js/strsearch | 309 | 623 | 508 | 378 |
| js/props | 314 | 8164 | 7114 | 7746 |
| js/sched | 293 | 6773 | 4845 | 6958~ |
| js/nbody | 335 | 9168 | 3732 | 9763 |
| js/arrays | 365 | 2198 | 1005 | 2190 |
| js/startup | 30.8~ | 3.77~ | 2.70 | 38.8 |
| js/richards | 186~ | 1759 | 1371 | 1766 |
| js/deltablue | 214 | 3664 | 2933 | 4109 |
| js/navier-stokes | 206 | 1470 | 382 | 1754 |
| js/splay | 579 | 1109 | 1110~ | 1278 |
| js/crypto | 220 | 1549 | 603 | 1851 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|---:|
| js/fib | 338 | 174 | 192 | 286 |
| js/loop | 451 | 172 | 172 | 241 |
| js/gcd | 544 | 527 | 340 | 565 |
| js/collatz | 245 | 594 | 225 | 710 |
| js/primes | 1005 | 1056 | 1024 | 1050 |
| js/mandel | 18.1 | 14.4 | 14.6 | 23.0 |
| js/series | 24.8 | 19.6 | 19.8 | 21.7 |
| js/strbuild | 90.2 | 597 | 450 | 694 |
| js/numstr | 776 | 1134 | 927 | 1344 |
| js/closures | 42.7 | 248 | 143 | 329 |
| js/trycatch | 1753 | 39.8 | 41.3 | 59.4 |
| js/strsearch | 278 | 619 | 505 | 338 |
| js/props | 284 | 8160 | 7111 | 7706 |
| js/sched | 262 | 6769 | 4842 | 6918 |
| js/nbody | 299 | 9164 | 3729 | 9723 |
| js/arrays | 334 | 2194 | 1002 | 2150 |
| js/richards | 152 | 1755 | 1368 | 1723 |
| js/deltablue | 181 | 3660 | 2930 | 4065 |
| js/navier-stokes | 171 | 1467 | 379 | 1712 |
| js/splay | 501 | 1105 | 1107 | 1171 |
| js/crypto | 187 | 1545 | 600 | 1806 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm |
|---|---:|---:|---:|
| js/fib | 0.51 | 0.57 | 0.85 |
| js/loop | 0.38 | 0.38 | 0.54 |
| js/gcd | 0.97 | 0.63 | 1.04 |
| js/collatz | 2.42 | 0.92 | 2.90 |
| js/primes | 1.05 | 1.02 | 1.04 |
| js/mandel | 0.80 | 0.80 | 1.27 |
| js/series | 0.79 | 0.80 | 0.88 |
| js/strbuild | 6.62 | 4.99 | 7.70 |
| js/numstr | 1.46 | 1.19 | 1.73 |
| js/closures | 5.82 | 3.35 | 7.72 |
| js/trycatch | 0.02 | 0.02 | 0.03 |
| js/strsearch | 2.23 | 1.82 | 1.22 |
| js/props | 28.76 | 25.06 | 27.16 |
| js/sched | 25.83 | 18.48 | 26.40 |
| js/nbody | 30.63 | 12.46 | 32.50 |
| js/arrays | 6.57 | 3.00 | 6.44 |
| **geometric mean (kernels)** | **2.088** | **1.558** | **2.372** |
| js/richards | 11.56 | 9.01 | 11.35 |
| js/deltablue | 20.17 | 16.15 | 22.40 |
| js/navier-stokes | 8.59 | 2.22 | 10.03 |
| js/splay | 2.20 | 2.21 | 2.34 |
| js/crypto | 8.25 | 3.20 | 9.64 |
| **geometric mean (programs)** | **8.170** | **4.697** | **8.949** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/fib | ours | 1824 | 1549 | 83 | 47 | 127 | 96 | 19 | 755 | 773 | 194 | 156 | 5620 | 518384 |
| js/fib | ours-pgo | 1555 | 1660 | 55 | 37 | 93 | 81 | 14 | 710 | 627 | 168 | 150 | 5149 | 505424 |
| js/fib | ours-wasm | 1824 | 1549 |  |  |  |  |  |  |  | 1270 |  | 4643 | 408559 |
| js/loop | ours | 1285 | 1216 | 64 | 26 | 76 | 67 | 11 | 631 | 590 | 156 | 163 | 4284 | 509928 |
| js/loop | ours-pgo | 1695 | 1229 | 44 | 46 | 87 | 76 | 11 | 709 | 603 | 174 | 154 | 4827 | 505168 |
| js/loop | ours-wasm | 1285 | 1216 |  |  |  |  |  |  |  | 1256 |  | 3757 | 407700 |
| js/gcd | ours | 1279 | 1469 | 59 | 27 | 89 | 78 | 10 | 641 | 656 | 164 | 168 | 4640 | 518456 |
| js/gcd | ours-pgo | 1322 | 1154 | 45 | 49 | 77 | 78 | 9 | 923 | 670 | 177 | 163 | 4667 | 509592 |
| js/gcd | ours-wasm | 1279 | 1469 |  |  |  |  |  |  |  | 1224 |  | 3972 | 409337 |
| js/collatz | ours | 1297 | 1243 | 73 | 38 | 86 | 89 | 13 | 815 | 568 | 162 | 161 | 4544 | 518592 |
| js/collatz | ours-pgo | 1182 | 1191 | 42 | 39 | 82 | 73 | 9 | 683 | 667 | 151 | 158 | 4278 | 513832 |
| js/collatz | ours-wasm | 1297 | 1243 |  |  |  |  |  |  |  | 1137 |  | 3677 | 411088 |
| js/primes | ours | 1321 | 1196 | 52 | 38 | 68 | 73 | 10 | 717 | 697 | 173 | 164 | 4510 | 518592 |
| js/primes | ours-pgo | 1471 | 1167 | 62 | 27 | 86 | 78 | 10 | 630 | 641 | 157 | 163 | 4494 | 513832 |
| js/primes | ours-wasm | 1321 | 1196 |  |  |  |  |  |  |  | 1223 |  | 3740 | 410795 |
| js/mandel | ours | 1278 | 1203 | 47 | 41 | 76 | 73 | 10 | 856 | 687 | 181 | 160 | 4612 | 518456 |
| js/mandel | ours-pgo | 1350 | 1367 | 59 | 35 | 79 | 78 | 9 | 632 | 584 | 142 | 161 | 4496 | 509592 |
| js/mandel | ours-wasm | 1278 | 1203 |  |  |  |  |  |  |  | 1289 |  | 3770 | 409391 |
| js/series | ours | 1341 | 1383 | 73 | 49 | 80 | 73 | 11 | 633 | 608 | 163 | 167 | 4581 | 518264 |
| js/series | ours-pgo | 1954 | 1216 | 45 | 41 | 96 | 76 | 10 | 704 | 631 | 159 | 161 | 5093 | 509400 |
| js/series | ours-wasm | 1341 | 1383 |  |  |  |  |  |  |  | 1166 |  | 3889 | 409558 |
| js/strbuild | ours | 1368 | 1250 | 69 | 47 | 86 | 90 | 10 | 712 | 595 | 143 | 163 | 4533 | 527216 |
| js/strbuild | ours-pgo | 1279 | 1295 | 44 | 54 | 86 | 74 | 15 | 780 | 647 | 167 | 165 | 4605 | 531312 |
| js/strbuild | ours-wasm | 1368 | 1250 |  |  |  |  |  |  |  | 1223 |  | 3840 | 414913 |
| js/numstr | ours | 1744 | 1294 | 63 | 40 | 83 | 71 | 12 | 725 | 689 | 178 | 192 | 5091 | 527256 |
| js/numstr | ours-pgo | 1357 | 1325 | 48 | 47 | 86 | 86 | 12 | 763 | 670 | 160 | 167 | 4720 | 531352 |
| js/numstr | ours-wasm | 1744 | 1294 |  |  |  |  |  |  |  | 1382 |  | 4419 | 416345 |
| js/closures | ours | 1525 | 1567 | 66 | 31 | 84 | 92 | 11 | 709 | 618 | 167 | 174 | 5044 | 523328 |
| js/closures | ours-pgo | 1458 | 1369 | 68 | 45 | 95 | 87 | 10 | 676 | 644 | 181 | 176 | 4807 | 522728 |
| js/closures | ours-wasm | 1525 | 1567 |  |  |  |  |  |  |  | 1841 |  | 4933 | 413319 |
| js/trycatch | ours | 1506 | 1412 | 68 | 37 | 72 | 79 | 10 | 689 | 615 | 153 | 163 | 4801 | 522880 |
| js/trycatch | ours-pgo | 1552 | 1265 | 62 | 39 | 73 | 78 | 9 | 712 | 625 | 174 | 163 | 4751 | 522880 |
| js/trycatch | ours-wasm | 1506 | 1412 |  |  |  |  |  |  |  | 1512 |  | 4430 | 413634 |
| js/strsearch | ours | 1348 | 1333 | 50 | 40 | 75 | 76 | 9 | 744 | 639 | 175 | 168 | 4656 | 541024 |
| js/strsearch | ours-pgo | 1862 | 1425 | 63 | 33 | 100 | 84 | 10 | 765 | 701 | 181 | 175 | 5397 | 553160 |
| js/strsearch | ours-wasm | 1348 | 1333 |  |  |  |  |  |  |  | 1213 |  | 3894 | 426925 |
| js/props | ours | 1307 | 1351 | 66 | 30 | 90 | 87 | 11 | 723 | 663 | 180 | 182 | 4687 | 535600 |
| js/props | ours-pgo | 1437 | 1623 | 69 | 37 | 95 | 104 | 11 | 936 | 851 | 199 | 182 | 5543 | 547736 |
| js/props | ours-wasm | 1307 | 1351 |  |  |  |  |  |  |  | 1304 |  | 3961 | 425995 |
| js/sched | ours | 2001 | 2707 | 167 | 87 | 185 | 190 | 28 | 1731 | 1404 | 336 | 343 | 9178 | 877120 |
| js/sched | ours-pgo | 1821 | 3444 | 137 | 80 | 168 | 194 | 30 | 1796 | 1547 | 364 | 314 | 9896 | 897592 |
| js/sched | ours-wasm | 2001 | 2707 |  |  |  |  |  |  |  | 2914 |  | 7622 | 663396 |
| js/nbody | ours | 1620 | 1861 | 82 | 70 | 129 | 136 | 25 | 1091 | 1022 | 215 | 207 | 6458 | 585264 |
| js/nbody | ours-pgo | 2295 | 2192 | 82 | 75 | 201 | 166 | 17 | 1263 | 1356 | 280 | 242 | 8170 | 650800 |
| js/nbody | ours-wasm | 1620 | 1861 |  |  |  |  |  |  |  | 2348 |  | 5829 | 461780 |
| js/arrays | ours | 1875 | 1521 | 57 | 49 | 102 | 88 | 10 | 935 | 785 | 222 | 173 | 5817 | 531464 |
| js/arrays | ours-pgo | 1801 | 1509 | 56 | 46 | 89 | 84 | 11 | 847 | 738 | 213 | 171 | 5565 | 535408 |
| js/arrays | ours-wasm | 1875 | 1521 |  |  |  |  |  |  |  | 1696 |  | 5091 | 418343 |
| js/startup | ours | 1506 | 1305 | 61 | 43 | 75 | 95 | 10 | 775 | 727 | 196 | 177 | 4969 | 509824 |
| js/startup | ours-pgo | 1495 | 1630 | 52 | 48 | 103 | 108 | 16 | 923 | 650 | 166 | 173 | 5362 | 509824 |
| js/startup | ours-wasm | 1506 | 1305 |  |  |  |  |  |  |  | 1276 |  | 4087 | 407322 |
| js/richards | ours | 1855 | 2801 | 143 | 84 | 194 | 195 | 17 | 2128 | 1576 | 371 | 354 | 9719 | 999272 |
| js/richards | ours-pgo | 2095 | 2919 | 136 | 89 | 192 | 188 | 19 | 1905 | 1851 | 420 | 380 | 10193 | 1032256 |
| js/richards | ours-wasm | 1855 | 2801 |  |  |  |  |  |  |  | 2817 |  | 7473 | 754793 |
| js/deltablue | ours | 2152 | 3592 | 173 | 109 | 219 | 272 | 35 | 2451 | 2037 | 505 | 449 | 11992 | 1146840 |
| js/deltablue | ours-pgo | 2701 | 3893 | 236 | 147 | 238 | 284 | 22 | 2371 | 2623 | 513 | 527 | 13554 | 1278128 |
| js/deltablue | ours-wasm | 2152 | 3592 |  |  |  |  |  |  |  | 3201 |  | 8944 | 865433 |
| js/navier-stokes | ours | 1798 | 3324 | 166 | 111 | 258 | 238 | 25 | 1748 | 1895 | 402 | 393 | 10357 | 977984 |
| js/navier-stokes | ours-pgo | 2311 | 3612 | 192 | 128 | 308 | 317 | 53 | 2133 | 2829 | 541 | 456 | 12878 | 1088792 |
| js/navier-stokes | ours-wasm | 1798 | 3324 |  |  |  |  |  |  |  | 3429 |  | 8551 | 737349 |
| js/splay | ours | 1907 | 1763 | 97 | 56 | 111 | 114 | 11 | 1134 | 1074 | 213 | 220 | 6699 | 666576 |
| js/splay | ours-pgo | 2178 | 2595 | 139 | 67 | 174 | 203 | 16 | 1949 | 1885 | 368 | 296 | 9870 | 818336 |
| js/splay | ours-wasm | 1907 | 1763 |  |  |  |  |  |  |  | 1927 |  | 5597 | 519690 |
| js/crypto | ours | 6706 | 5374 | 600 | 121 | 304 | 301 | 25 | 2987 | 13468 | 944 | 999 | 31829 | 2440584 |
| js/crypto | ours-pgo | 5188 | 5734 | 555 | 172 | 383 | 358 | 37 | 3552 | 8732 | 948 | 910 | 26569 | 1908320 |
| js/crypto | ours-wasm | 6706 | 5374 |  |  |  |  |  |  |  | 7806 |  | 19886 | 1429243 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 1723 |
| js/deltablue | ours-wasm | 74 | 4065 |
| js/navier-stokes | ours-wasm | 1143 | 1712 |
| js/splay | ours-wasm | 12 | 1171 |
| js/crypto | ours-wasm | 0 | 1806 |
