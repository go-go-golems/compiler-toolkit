# Benchmarks: js022-osr-ab

- **Run:** 2026-12-12 03:55 UTC, commit dc38b2d+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.75 13.25 14.98 → 13.89 13.35 14.8.
- **Timing:** tools/uu/timed.sh, CPUs 11, 15 (each workload on one; its cells' `cpu` in the JSON); clock 3762–3795 MHz over the rounds; other reserved CPUs at most 97.7 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo | ours-pgo-no-osr |
|---|---:|---:|---:|
| js/startup | 31.3~ | 3.39~ | 2.69~ |
| js/acorn-parse | 456 | 3063 | 3035 |
| js/arrays | 363 | 859 | 825 |
| js/closures | 81.3 | 167 | 146 |
| js/collatz | 276 | 224 | 269 |
| js/cookie-many | 439 | 2343 | 2306 |
| js/crypto | 221 | 447 | 446 |
| js/deltablue | 213 | 1189 | 1193 |
| js/fib | 370 | 195 | 195 |
| js/gcd | 576 | 327 | 341 |
| js/loop | 483 | 176 | 175 |
| js/mandel | 50.8 | 18.5 | 17.3 |
| js/navier-stokes | 201 | 386 | 516 |
| js/nbody | 329 | 1748 | 1745 |
| js/numstr | 817 | 848 | 930 |
| js/picomatch-many | 489 | 10610 | 10590 |
| js/primes | 1038 | 1021 | 1019 |
| js/props | 314 | 549 | 3769 |
| js/react-ssr | 381 | 2849 | 2768~ |
| js/richards | 181 | 375 | 368 |
| js/sched | 293 | 797 | 777 |
| js/semver-many | 671 | 9328 | 9320 |
| js/series | 56.8 | 23.5 | 22.6 |
| js/splay | 619~ | 1001~ | 941~ |
| js/strbuild | 124 | 397 | 396~ |
| js/strsearch | 309 | 516 | 512 |
| js/trycatch | 1784 | 45.3 | 42.9 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo | ours-pgo-no-osr |
|---|---:|---:|---:|
| js/acorn-parse | 413 | 3059 | 3032 |
| js/arrays | 330 | 856 | 822 |
| js/closures | 44.9 | 164 | 143 |
| js/collatz | 246 | 221 | 266 |
| js/cookie-many | 401 | 2339 | 2304 |
| js/crypto | 187 | 444 | 444 |
| js/deltablue | 181 | 1186 | 1190 |
| js/fib | 338 | 192 | 192 |
| js/gcd | 543 | 324 | 338 |
| js/loop | 451 | 173 | 172 |
| js/mandel | 18.1 | 15.1 | 14.6 |
| js/navier-stokes | 170 | 383 | 514 |
| js/nbody | 299 | 1745 | 1743 |
| js/numstr | 782 | 844 | 927 |
| js/picomatch-many | 453 | 10606 | 10588 |
| js/primes | 1005 | 1017 | 1016 |
| js/props | 283 | 545 | 3766 |
| js/react-ssr | 343 | 2846 | 2766 |
| js/richards | 150 | 372 | 365 |
| js/sched | 263 | 794 | 774 |
| js/semver-many | 638 | 9325 | 9317 |
| js/series | 24.6 | 20.1 | 19.9 |
| js/splay | 533 | 998 | 938 |
| js/strbuild | 90.4 | 394 | 394 |
| js/strsearch | 278 | 513 | 510 |
| js/trycatch | 1751 | 41.9 | 40.2 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo | ours-pgo-no-osr |
|---|---:|---:|
| js/arrays | 2.60 | 2.49 |
| js/closures | 3.66 | 3.20 |
| js/collatz | 0.90 | 1.08 |
| js/fib | 0.57 | 0.57 |
| js/gcd | 0.60 | 0.62 |
| js/loop | 0.38 | 0.38 |
| js/mandel | 0.83 | 0.80 |
| js/nbody | 5.84 | 5.83 |
| js/numstr | 1.08 | 1.19 |
| js/primes | 1.01 | 1.01 |
| js/props | 1.93 | 13.30 |
| js/sched | 3.02 | 2.94 |
| js/series | 0.82 | 0.81 |
| js/strbuild | 4.36 | 4.35 |
| js/strsearch | 1.84 | 1.83 |
| js/trycatch | 0.02 | 0.02 |
| **geometric mean (kernels)** | **1.110** | **1.255** |
| js/acorn-parse | 7.42 | 7.35 |
| js/cookie-many | 5.83 | 5.74 |
| js/crypto | 2.38 | 2.38 |
| js/deltablue | 6.54 | 6.57 |
| js/navier-stokes | 2.25 | 3.02 |
| js/picomatch-many | 23.41 | 23.37 |
| js/react-ssr | 8.31 | 8.07 |
| js/richards | 2.48 | 2.43 |
| js/semver-many | 14.61 | 14.59 |
| js/splay | 1.87 | 1.76 |
| **geometric mean (programs)** | **5.371** | **5.458** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 6152 | 4287 | 158 | 159 | 337 | 338 | 59 | 2762 | 2569 | 697 | 307 | 17933 | 501712 |
| js/startup | ours-pgo-no-osr | 5290 | 3736 | 217 | 132 | 353 | 315 | 76 | 2909 | 2474 | 707 | 349 | 16655 | 501712 |
| js/acorn-parse | ours-pgo | 40243 | 40732 | 3451 | 1241 | 2782 | 2509 | 143 | 16320 | 61316 | 4656 | 3405 | 177929 | 6739376 |
| js/acorn-parse | ours-pgo-no-osr | 23332 | 23301 | 1954 | 625 | 1723 | 1667 | 95 | 16939 | 47523 | 3867 | 3144 | 124837 | 6739376 |
| js/arrays | ours-pgo | 5746 | 4325 | 268 | 132 | 394 | 308 | 60 | 2974 | 3043 | 812 | 819 | 18999 | 552120 |
| js/arrays | ours-pgo-no-osr | 6685 | 3320 | 184 | 174 | 292 | 304 | 47 | 2509 | 2353 | 675 | 283 | 16939 | 527296 |
| js/closures | ours-pgo | 5583 | 4437 | 181 | 130 | 382 | 361 | 61 | 2822 | 2815 | 804 | 312 | 18005 | 523000 |
| js/closures | ours-pgo-no-osr | 4954 | 3825 | 199 | 160 | 344 | 332 | 46 | 2421 | 1905 | 550 | 304 | 15135 | 518872 |
| js/collatz | ours-pgo | 3315 | 2533 | 166 | 102 | 424 | 133 | 55 | 1631 | 1635 | 406 | 221 | 10681 | 518272 |
| js/collatz | ours-pgo-no-osr | 3102 | 2667 | 149 | 92 | 257 | 205 | 50 | 1865 | 1547 | 402 | 238 | 10638 | 514136 |
| js/cookie-many | ours-pgo | 4785 | 5313 | 271 | 165 | 421 | 399 | 66 | 3575 | 3249 | 726 | 382 | 19514 | 956536 |
| js/cookie-many | ours-pgo-no-osr | 3216 | 3446 | 242 | 139 | 358 | 325 | 44 | 3386 | 2572 | 564 | 440 | 14842 | 956536 |
| js/crypto | ours-pgo | 18990 | 17922 | 1589 | 587 | 1178 | 1227 | 100 | 13565 | 33829 | 3197 | 2302 | 94973 | 2834256 |
| js/crypto | ours-pgo-no-osr | 15003 | 14832 | 1297 | 411 | 940 | 874 | 86 | 9291 | 26733 | 2211 | 1777 | 73815 | 2834256 |
| js/deltablue | ours-pgo | 17170 | 16949 | 2762 | 577 | 1430 | 1291 | 152 | 13169 | 25569 | 3836 | 2002 | 85382 | 1937824 |
| js/deltablue | ours-pgo-no-osr | 16107 | 19025 | 1210 | 583 | 1331 | 1336 | 131 | 12694 | 29718 | 3820 | 2454 | 88898 | 1937824 |
| js/fib | ours-pgo | 4171 | 3322 | 114 | 88 | 216 | 169 | 22 | 1285 | 1544 | 434 | 205 | 11634 | 501640 |
| js/fib | ours-pgo-no-osr | 2755 | 2208 | 112 | 86 | 191 | 210 | 38 | 1525 | 1476 | 432 | 204 | 9299 | 501640 |
| js/gcd | ours-pgo | 3861 | 2551 | 121 | 142 | 533 | 222 | 39 | 1751 | 1726 | 457 | 232 | 11713 | 509936 |
| js/gcd | ours-pgo-no-osr | 3378 | 2103 | 94 | 97 | 161 | 152 | 23 | 1601 | 1254 | 379 | 204 | 9502 | 505808 |
| js/loop | ours-pgo | 3501 | 2571 | 211 | 108 | 389 | 219 | 40 | 1608 | 1335 | 363 | 215 | 10633 | 501376 |
| js/loop | ours-pgo-no-osr | 2906 | 2504 | 114 | 104 | 163 | 193 | 32 | 1684 | 1232 | 382 | 237 | 9612 | 501376 |
| js/mandel | ours-pgo | 3885 | 3090 | 169 | 85 | 225 | 209 | 30 | 1935 | 1467 | 401 | 207 | 11775 | 505840 |
| js/mandel | ours-pgo-no-osr | 3285 | 2775 | 133 | 118 | 284 | 224 | 50 | 2024 | 1434 | 396 | 229 | 11023 | 505808 |
| js/navier-stokes | ours-pgo | 10678 | 12366 | 858 | 398 | 862 | 937 | 132 | 8591 | 14127 | 2405 | 1274 | 52985 | 1236848 |
| js/navier-stokes | ours-pgo-no-osr | 7507 | 9494 | 379 | 222 | 583 | 548 | 68 | 5293 | 5631 | 1138 | 871 | 31964 | 1101320 |
| js/nbody | ours-pgo | 7367 | 6034 | 395 | 225 | 535 | 546 | 63 | 5592 | 6210 | 1105 | 532 | 28808 | 712584 |
| js/nbody | ours-pgo-no-osr | 5782 | 5368 | 285 | 126 | 362 | 353 | 66 | 3580 | 4741 | 887 | 469 | 22135 | 659296 |
| js/numstr | ours-pgo | 6113 | 3960 | 853 | 103 | 314 | 258 | 50 | 2965 | 3305 | 771 | 300 | 19123 | 547936 |
| js/numstr | ours-pgo-no-osr | 6052 | 3731 | 209 | 154 | 438 | 434 | 43 | 2742 | 2337 | 714 | 306 | 17258 | 531512 |
| js/picomatch-many | ours-pgo | 10558 | 10648 | 1133 | 310 | 887 | 806 | 79 | 7371 | 18827 | 1885 | 1253 | 54032 | 2390264 |
| js/picomatch-many | ours-pgo-no-osr | 10592 | 10474 | 871 | 378 | 975 | 937 | 72 | 7764 | 22852 | 1997 | 1505 | 58734 | 2390264 |
| js/primes | ours-pgo | 3782 | 2869 | 206 | 132 | 671 | 236 | 38 | 2289 | 1911 | 524 | 232 | 12981 | 514176 |
| js/primes | ours-pgo-no-osr | 4706 | 2859 | 192 | 99 | 181 | 184 | 25 | 1699 | 1550 | 427 | 217 | 12206 | 510040 |
| js/props | ours-pgo | 6208 | 5093 | 277 | 116 | 523 | 384 | 48 | 2843 | 4091 | 1085 | 335 | 21124 | 568552 |
| js/props | ours-pgo-no-osr | 5222 | 4325 | 197 | 142 | 307 | 259 | 43 | 2543 | 2817 | 713 | 261 | 16914 | 552128 |
| js/react-ssr | ours-pgo | 9445 | 7904 | 967 | 226 | 562 | 847 | 81 | 8611 | 26062 | 2244 | 1486 | 58727 | 2851848 |
| js/react-ssr | ours-pgo-no-osr | 10967 | 9827 | 1204 | 272 | 686 | 764 | 57 | 9583 | 21230 | 1803 | 1554 | 58239 | 2720600 |
| js/richards | ours-pgo | 10885 | 12793 | 596 | 343 | 945 | 1013 | 139 | 9463 | 10354 | 2230 | 1180 | 50346 | 1261904 |
| js/richards | ours-pgo-no-osr | 9614 | 12199 | 709 | 591 | 1004 | 778 | 119 | 7157 | 8099 | 1772 | 1157 | 43552 | 1208616 |
| js/sched | ours-pgo | 8572 | 9610 | 491 | 261 | 669 | 572 | 72 | 6742 | 7259 | 1459 | 917 | 36840 | 1016488 |
| js/sched | ours-pgo-no-osr | 6986 | 9477 | 395 | 302 | 774 | 807 | 120 | 5717 | 5222 | 1390 | 914 | 32320 | 963208 |
| js/semver-many | ours-pgo | 14471 | 9145 | 1408 | 352 | 863 | 826 | 86 | 9521 | 32210 | 2787 | 1793 | 73843 | 3705584 |
| js/semver-many | ours-pgo-no-osr | 15951 | 8838 | 1304 | 251 | 706 | 648 | 68 | 7077 | 29449 | 2097 | 2092 | 68854 | 3705584 |
| js/series | ours-pgo | 5412 | 3638 | 195 | 96 | 281 | 241 | 41 | 2962 | 2136 | 542 | 227 | 15852 | 505616 |
| js/series | ours-pgo-no-osr | 4283 | 3071 | 220 | 131 | 284 | 278 | 45 | 2268 | 2126 | 649 | 305 | 13749 | 505616 |
| js/splay | ours-pgo | 10613 | 9640 | 804 | 269 | 830 | 810 | 57 | 6229 | 23961 | 1863 | 1013 | 56431 | 1760728 |
| js/splay | ours-pgo-no-osr | 7808 | 7642 | 521 | 159 | 433 | 471 | 30 | 5341 | 15276 | 1272 | 843 | 40000 | 1572240 |
| js/strbuild | ours-pgo | 6057 | 4002 | 802 | 120 | 333 | 283 | 52 | 2900 | 2910 | 740 | 467 | 18764 | 531552 |
| js/strbuild | ours-pgo-no-osr | 4882 | 3994 | 224 | 128 | 291 | 304 | 42 | 2572 | 2317 | 677 | 302 | 15821 | 531552 |
| js/strsearch | ours-pgo | 5281 | 4557 | 262 | 125 | 1063 | 351 | 71 | 3008 | 3121 | 834 | 294 | 19083 | 557408 |
| js/strsearch | ours-pgo-no-osr | 4763 | 4998 | 253 | 164 | 332 | 306 | 42 | 2876 | 2529 | 717 | 325 | 17403 | 540952 |
| js/trycatch | ours-pgo | 5269 | 4238 | 156 | 148 | 288 | 325 | 38 | 2766 | 2626 | 667 | 283 | 16920 | 514768 |
| js/trycatch | ours-pgo-no-osr | 5408 | 3770 | 200 | 119 | 320 | 279 | 52 | 2678 | 2031 | 585 | 300 | 15837 | 514768 |
