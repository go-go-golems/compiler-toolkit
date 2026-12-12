# Benchmarks: js018i-bling-after-p

- **Run:** 2026-12-12 01:55 UTC, commit 45f1b9c; 3 round(s).
- **Machine:** bling, unknown (arm64), 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia; governor performance; load 0.95 1.38 1.87 → 1.15 1.25 1.61.
- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 17.5 | 2.13~ | 1.47~ | 20.2 | 22.1 |
| js/richards | 97.3 | 740 | 129 | 991 | 351 |
| js/deltablue | 133 | 1625 | 470 | 2295 | 1089 |
| js/navier-stokes | 130 | 631 | 223 | 934 | 852 |
| js/splay | 280 | 449 | 414 | 581 | 940 |
| js/crypto | 123 | 586 | 227 | 913 | 1064 |
| js/acorn-parse | 228 | 4512 | 1384 | 7198 | 4439 |
| js/react-ssr | 182 | 5151 | 1360 | 8164 | 2670 |
| js/semver-many | 284 | 10206 | 5000 | 13716 | 6048 |
| js/picomatch-many | 237 | 15002 | 5437 | 21159 | 7448 |
| js/cookie-many | 159 | 1136 | 1052 | 1537 | 1494 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/richards | 78.6 | 738 | 128 | 969 | 326 |
| js/deltablue | 114 | 1623 | 468 | 2272 | 1061 |
| js/navier-stokes | 110 | 629 | 222 | 910 | 826 |
| js/splay | 235 | 447 | 413 | 519 | 867 |
| js/crypto | 104 | 584 | 225 | 887 | 1029 |
| js/acorn-parse | 204 | 4510 | 1383 | 7165 | 4397 |
| js/react-ssr | 160 | 5149 | 1359 | 8129 | 2637 |
| js/semver-many | 264 | 10204 | 4999 | 13690 | 6019 |
| js/picomatch-many | 216 | 15000 | 5435 | 21119 | 7410 |
| js/cookie-many | 140 | 1134 | 1050 | 1514 | 1470 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/richards | 9.39 | 1.62 | 12.33 | 4.15 |
| js/deltablue | 14.25 | 4.11 | 19.94 | 9.32 |
| js/navier-stokes | 5.69 | 2.01 | 8.24 | 7.48 |
| js/splay | 1.90 | 1.75 | 2.20 | 3.69 |
| js/crypto | 5.59 | 2.15 | 8.49 | 9.85 |
| js/acorn-parse | 22.15 | 6.79 | 35.18 | 21.59 |
| js/react-ssr | 32.09 | 8.47 | 50.67 | 16.43 |
| js/semver-many | 38.68 | 18.95 | 51.90 | 22.82 |
| js/picomatch-many | 69.35 | 25.13 | 97.63 | 34.26 |
| js/cookie-many | 8.11 | 7.51 | 10.83 | 10.51 |
| **geometric mean (programs)** | **12.873** | **5.032** | **18.069** | **11.184** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 1582 | 1069 | 168 | 29 | 92 | 75 | 744 | 568 | 196 | 134 | 4688 | 551944 |
| js/startup | ours-pgo | 1302 | 972 | 67 | 31 | 82 | 79 | 705 | 488 | 191 | 137 | 4081 | 551944 |
| js/startup | ours-wasm | 1582 | 1069 |  |  |  |  |  |  | 1034 |  | 3685 | 406014 |
| js/startup | ours-pgo-wasm | 1296 | 1076 |  |  |  |  |  |  | 999 |  | 3371 | 406014 |
| js/richards | ours | 1845 | 2230 | 142 | 64 | 179 | 158 | 1590 | 1163 | 444 | 287 | 8166 | 1041392 |
| js/richards | ours-pgo | 2382 | 2793 | 170 | 86 | 217 | 206 | 2004 | 1674 | 660 | 368 | 10644 | 1303936 |
| js/richards | ours-wasm | 1845 | 2230 |  |  |  |  |  |  | 2348 |  | 6424 | 750660 |
| js/richards | ours-pgo-wasm | 2103 | 2683 |  |  |  |  |  |  | 3040 |  | 7826 | 899598 |
| js/deltablue | ours | 2175 | 2314 | 162 | 72 | 203 | 184 | 1783 | 1718 | 553 | 326 | 9557 | 1176680 |
| js/deltablue | ours-pgo | 4036 | 4801 | 326 | 129 | 313 | 320 | 3536 | 3373 | 991 | 584 | 18552 | 1963480 |
| js/deltablue | ours-wasm | 2175 | 2314 |  |  |  |  |  |  | 2614 |  | 7103 | 862719 |
| js/deltablue | ours-pgo-wasm | 3844 | 4257 |  |  |  |  |  |  | 6581 |  | 14682 | 1550314 |
| js/navier-stokes | ours | 2056 | 2157 | 145 | 65 | 179 | 157 | 1587 | 1256 | 426 | 289 | 8376 | 1040616 |
| js/navier-stokes | ours-pgo | 1969 | 2574 | 166 | 80 | 199 | 191 | 1925 | 1769 | 556 | 331 | 9827 | 1106496 |
| js/navier-stokes | ours-wasm | 2056 | 2157 |  |  |  |  |  |  | 2519 |  | 6732 | 731416 |
| js/navier-stokes | ours-pgo-wasm | 1961 | 2728 |  |  |  |  |  |  | 4809 |  | 9499 | 1037031 |
| js/splay | ours | 1800 | 1376 | 700 | 44 | 118 | 97 | 953 | 766 | 270 | 177 | 6339 | 688240 |
| js/splay | ours-pgo | 3280 | 3182 | 280 | 104 | 257 | 257 | 3224 | 5363 | 831 | 470 | 17362 | 1540560 |
| js/splay | ours-wasm | 1800 | 1376 |  |  |  |  |  |  | 1474 |  | 4650 | 518545 |
| js/splay | ours-pgo-wasm | 2884 | 2878 |  |  |  |  |  |  | 4915 |  | 10677 | 1507960 |
| js/crypto | ours | 5137 | 3254 | 403 | 100 | 270 | 249 | 3411 | 8038 | 794 | 578 | 22326 | 1765912 |
| js/crypto | ours-pgo | 6349 | 5695 | 521 | 146 | 356 | 371 | 5198 | 7715 | 1211 | 758 | 28473 | 2290672 |
| js/crypto | ours-wasm | 5137 | 3254 |  |  |  |  |  |  | 5408 |  | 13799 | 1425100 |
| js/crypto | ours-pgo-wasm | 5393 | 5151 |  |  |  |  |  |  | 11754 |  | 22298 | 2154444 |
| js/acorn-parse | ours | 6222 | 5444 | 588 | 199 | 506 | 476 | 5067 | 6681 | 1539 | 962 | 27874 | 3880984 |
| js/acorn-parse | ours-pgo | 15741 | 15240 | 1271 | 420 | 1046 | 1091 | 15524 | 19342 | 5229 | 1913 | 77294 | 6437536 |
| js/acorn-parse | ours-wasm | 6222 | 5444 |  |  |  |  |  |  | 8321 |  | 19986 | 3224736 |
| js/acorn-parse | ours-pgo-wasm | 15374 | 15733 |  |  |  |  |  |  | 30440 |  | 61547 | 6029781 |
| js/react-ssr | ours | 5299 | 4427 | 528 | 155 | 386 | 366 | 4075 | 7782 | 1179 | 724 | 25058 | 2487848 |
| js/react-ssr | ours-pgo | 6138 | 5282 | 550 | 149 | 373 | 386 | 4451 | 6615 | 1246 | 784 | 26128 | 2488208 |
| js/react-ssr | ours-wasm | 5299 | 4427 |  |  |  |  |  |  | 6901 |  | 16626 | 2073626 |
| js/react-ssr | ours-pgo-wasm | 5913 | 5390 |  |  |  |  |  |  | 8706 |  | 20009 | 2131103 |
| js/semver-many | ours | 3679 | 2764 | 302 | 83 | 227 | 214 | 2732 | 5623 | 678 | 466 | 16845 | 1502584 |
| js/semver-many | ours-pgo | 7865 | 4863 | 633 | 138 | 347 | 356 | 4615 | 17382 | 1437 | 928 | 38748 | 2813744 |
| js/semver-many | ours-wasm | 3679 | 2764 |  |  |  |  |  |  | 4072 |  | 10515 | 1155136 |
| js/semver-many | ours-pgo-wasm | 7744 | 4719 |  |  |  |  |  |  | 7690 |  | 20152 | 1966303 |
| js/picomatch-many | ours | 3531 | 3457 | 310 | 104 | 267 | 255 | 2731 | 3660 | 1277 | 490 | 16170 | 1698664 |
| js/picomatch-many | ours-pgo | 4865 | 4232 | 413 | 120 | 298 | 308 | 3544 | 6370 | 1023 | 630 | 21927 | 2027056 |
| js/picomatch-many | ours-wasm | 3531 | 3457 |  |  |  |  |  |  | 4206 |  | 11195 | 1324951 |
| js/picomatch-many | ours-pgo-wasm | 4492 | 4357 |  |  |  |  |  |  | 5885 |  | 14734 | 1607696 |
| js/cookie-many | ours | 1878 | 1975 | 127 | 60 | 159 | 143 | 1434 | 1103 | 382 | 263 | 7578 | 973808 |
| js/cookie-many | ours-pgo | 1781 | 2214 | 126 | 63 | 162 | 156 | 1739 | 1251 | 447 | 291 | 8285 | 1039568 |
| js/cookie-many | ours-wasm | 1878 | 1975 |  |  |  |  |  |  | 2166 |  | 6019 | 674118 |
| js/cookie-many | ours-pgo-wasm | 1581 | 2183 |  |  |  |  |  |  | 2430 |  | 6193 | 740000 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/richards | ours-wasm | 0 | 969 |
| js/richards | ours-pgo-wasm | 0 | 326 |
| js/deltablue | ours-wasm | 72 | 2272 |
| js/deltablue | ours-pgo-wasm | 72 | 1061 |
| js/navier-stokes | ours-wasm | 1142 | 910 |
| js/navier-stokes | ours-pgo-wasm | 74 | 826 |
| js/splay | ours-wasm | 12 | 519 |
| js/splay | ours-pgo-wasm | 12 | 867 |
| js/crypto | ours-wasm | 0 | 887 |
| js/crypto | ours-pgo-wasm | 0 | 1029 |
| js/acorn-parse | ours-wasm | 68 | 7165 |
| js/acorn-parse | ours-pgo-wasm | 68 | 4397 |
| js/react-ssr | ours-wasm | 482 | 8129 |
| js/react-ssr | ours-pgo-wasm | 482 | 2637 |
| js/semver-many | ours-wasm | 6068 | 13690 |
| js/semver-many | ours-pgo-wasm | 6068 | 6019 |
| js/picomatch-many | ours-wasm | 3574 | 21119 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 7410 |
| js/cookie-many | ours-wasm | 989 | 1514 |
| js/cookie-many | ours-pgo-wasm | 989 | 1470 |
