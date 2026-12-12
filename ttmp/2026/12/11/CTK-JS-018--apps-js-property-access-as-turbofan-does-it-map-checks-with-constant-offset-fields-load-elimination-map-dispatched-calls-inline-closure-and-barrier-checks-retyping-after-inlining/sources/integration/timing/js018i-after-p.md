# Benchmarks: js018i-after-p

- **Run:** 2026-12-12 01:10 UTC, commit ff1540c+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 13 15.67 12.79 → 13.05 14.12 12.93.
- **Timing:** tools/uu/timed.sh, CPUs 11, 15 (each workload on one; its cells' `cpu` in the JSON); clock 3782–3794 MHz over the rounds; other reserved CPUs at most 28.6 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 31.6~ | 3.48~ | 2.80~ | 38.8~ | 39.8~ |
| js/acorn-parse | 502~ | 8414 | 3103 | 11789 | 8501 |
| js/cookie-many | 436 | 2444 | 2319 | 3055 | 2924 |
| js/crypto | 224 | 1435 | 447 | 1835 | 2157 |
| js/deltablue | 218 | 3256 | 1172 | 4034 | 2109 |
| js/navier-stokes | 206 | 1398 | 518 | 1845 | 1637 |
| js/picomatch-many | 499 | 23588 | 10591 | 39452~ | 13438 |
| js/react-ssr | 388 | 7627 | 2805 | 13391~ | 4889 |
| js/richards | 183 | 1621 | 365 | 1706 | 670 |
| js/semver-many | 733 | 16555 | 9393 | 25375~ | 10489 |
| js/splay | 539~ | 1080 | 1032~ | 1194~ | 1791~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/acorn-parse | 454 | 8410 | 3100 | 11736 | 8426 |
| js/cookie-many | 403 | 2441 | 2316 | 3010 | 2882 |
| js/crypto | 188 | 1432 | 444 | 1788 | 2092 |
| js/deltablue | 182 | 3252 | 1169 | 3991 | 2062 |
| js/navier-stokes | 171 | 1394 | 515 | 1802 | 1590 |
| js/picomatch-many | 460 | 23584 | 10589 | 39388 | 13379 |
| js/react-ssr | 349 | 7623 | 2802 | 13331 | 4829 |
| js/richards | 151 | 1618 | 362 | 1665 | 626 |
| js/semver-many | 695 | 16552 | 9390 | 25329 | 10441 |
| js/splay | 461 | 1077 | 1030 | 1078 | 1672 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 18.54 | 6.83 | 25.88 | 18.58 |
| js/cookie-many | 6.05 | 5.74 | 7.46 | 7.14 |
| js/crypto | 7.63 | 2.37 | 9.53 | 11.15 |
| js/deltablue | 17.90 | 6.43 | 21.96 | 11.35 |
| js/navier-stokes | 8.16 | 3.01 | 10.55 | 9.30 |
| js/picomatch-many | 51.29 | 23.03 | 85.66 | 29.10 |
| js/react-ssr | 21.82 | 8.02 | 38.15 | 13.82 |
| js/richards | 10.74 | 2.40 | 11.05 | 4.16 |
| js/semver-many | 23.81 | 13.51 | 36.44 | 15.02 |
| js/splay | 2.33 | 2.23 | 2.34 | 3.62 |
| **geometric mean (programs)** | **12.364** | **5.473** | **16.283** | **10.358** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 4338 | 3104 | 123 | 105 | 258 | 230 | 33 | 2156 | 1669 | 462 | 199 | 12750 | 501712 |
| js/startup | ours-pgo | 3782 | 2536 | 103 | 70 | 160 | 152 | 39 | 1563 | 1340 | 343 | 207 | 10343 | 501712 |
| js/startup | ours-wasm | 4338 | 3104 |  |  |  |  |  |  |  | 3103 |  | 10545 | 406014 |
| js/startup | ours-pgo-wasm | 2306 | 1754 |  |  |  |  |  |  |  | 1920 |  | 5981 | 406014 |
| js/acorn-parse | ours | 8465 | 7787 | 759 | 251 | 630 | 552 | 49 | 7131 | 13971 | 1703 | 1440 | 42964 | 3924952 |
| js/acorn-parse | ours-pgo | 20919 | 19882 | 1693 | 528 | 1266 | 1292 | 60 | 16492 | 46359 | 7038 | 3090 | 119154 | 6739376 |
| js/acorn-parse | ours-wasm | 8465 | 7787 |  |  |  |  |  |  |  | 11052 |  | 27305 | 3224742 |
| js/acorn-parse | ours-pgo-wasm | 23248 | 19244 |  |  |  |  |  |  |  | 40490 |  | 82982 | 6029787 |
| js/cookie-many | ours | 4364 | 5425 | 370 | 184 | 548 | 399 | 75 | 3378 | 3099 | 785 | 378 | 19168 | 882584 |
| js/cookie-many | ours-pgo | 4240 | 5834 | 887 | 216 | 416 | 392 | 195 | 3903 | 4140 | 919 | 436 | 21757 | 956536 |
| js/cookie-many | ours-wasm | 4364 | 5425 |  |  |  |  |  |  |  | 5713 |  | 15501 | 674124 |
| js/cookie-many | ours-pgo-wasm | 4171 | 4661 |  |  |  |  |  |  |  | 5909 |  | 14741 | 740006 |
| js/crypto | ours | 8262 | 4983 | 669 | 169 | 370 | 350 | 42 | 4947 | 14858 | 1212 | 1095 | 37108 | 2420184 |
| js/crypto | ours-pgo | 9909 | 8835 | 837 | 215 | 586 | 664 | 46 | 5813 | 18586 | 1793 | 1529 | 49069 | 2834256 |
| js/crypto | ours-wasm | 8262 | 4983 |  |  |  |  |  |  |  | 8192 |  | 21438 | 1425100 |
| js/crypto | ours-pgo-wasm | 7612 | 6730 |  |  |  |  |  |  |  | 16488 |  | 30830 | 2154444 |
| js/deltablue | ours | 3682 | 3890 | 315 | 131 | 433 | 327 | 53 | 3770 | 4395 | 1059 | 599 | 18753 | 1122344 |
| js/deltablue | ours-pgo | 9187 | 11340 | 677 | 292 | 706 | 598 | 44 | 6207 | 11375 | 1539 | 1037 | 43244 | 1937824 |
| js/deltablue | ours-wasm | 3682 | 3890 |  |  |  |  |  |  |  | 5011 |  | 12583 | 862719 |
| js/deltablue | ours-pgo-wasm | 6443 | 6845 |  |  |  |  |  |  |  | 9153 |  | 22440 | 1550314 |
| js/navier-stokes | ours | 2571 | 3039 | 217 | 87 | 228 | 177 | 30 | 1718 | 1736 | 426 | 354 | 10647 | 953488 |
| js/navier-stokes | ours-pgo | 2754 | 3281 | 209 | 101 | 223 | 235 | 42 | 2169 | 2682 | 501 | 518 | 12806 | 1101320 |
| js/navier-stokes | ours-wasm | 2571 | 3039 |  |  |  |  |  |  |  | 3331 |  | 8941 | 731416 |
| js/navier-stokes | ours-pgo-wasm | 2561 | 2691 |  |  |  |  |  |  |  | 5574 |  | 10826 | 1037031 |
| js/picomatch-many | ours | 12269 | 10177 | 854 | 314 | 838 | 790 | 87 | 7064 | 20111 | 2251 | 1292 | 56302 | 2041640 |
| js/picomatch-many | ours-pgo | 13105 | 12712 | 1122 | 382 | 798 | 811 | 84 | 7961 | 27182 | 2487 | 1660 | 68586 | 2390264 |
| js/picomatch-many | ours-wasm | 12269 | 10177 |  |  |  |  |  |  |  | 12419 |  | 34865 | 1325011 |
| js/picomatch-many | ours-pgo-wasm | 12374 | 12233 |  |  |  |  |  |  |  | 16283 |  | 40890 | 1607756 |
| js/react-ssr | ours | 14442 | 11765 | 1138 | 343 | 890 | 767 | 65 | 9580 | 27361 | 2544 | 1748 | 70933 | 3096968 |
| js/react-ssr | ours-pgo | 14561 | 12010 | 1163 | 340 | 755 | 689 | 56 | 10718 | 24569 | 2221 | 1742 | 69085 | 2720600 |
| js/react-ssr | ours-wasm | 14442 | 11765 |  |  |  |  |  |  |  | 16870 |  | 43077 | 2073673 |
| js/react-ssr | ours-pgo-wasm | 11983 | 9447 |  |  |  |  |  |  |  | 17774 |  | 39204 | 2131150 |
| js/richards | ours | 3090 | 3154 | 237 | 107 | 285 | 264 | 48 | 2377 | 2162 | 629 | 449 | 12904 | 978872 |
| js/richards | ours-pgo | 3700 | 4338 | 303 | 141 | 309 | 294 | 33 | 3245 | 3700 | 841 | 631 | 17697 | 1208616 |
| js/richards | ours-wasm | 3090 | 3154 |  |  |  |  |  |  |  | 3958 |  | 10202 | 750660 |
| js/richards | ours-pgo-wasm | 4049 | 4830 |  |  |  |  |  |  |  | 6013 |  | 14892 | 899598 |
| js/semver-many | ours | 7624 | 5628 | 672 | 191 | 446 | 392 | 69 | 4254 | 13080 | 1284 | 933 | 34745 | 1968416 |
| js/semver-many | ours-pgo | 16279 | 11809 | 1623 | 380 | 944 | 821 | 69 | 8758 | 41794 | 3024 | 2103 | 87959 | 3705584 |
| js/semver-many | ours-wasm | 7624 | 5628 |  |  |  |  |  |  |  | 11835 |  | 25087 | 1155150 |
| js/semver-many | ours-pgo-wasm | 21278 | 13707 |  |  |  |  |  |  |  | 23633 |  | 58618 | 1966317 |
| js/splay | ours | 2524 | 2791 | 129 | 60 | 166 | 135 | 28 | 2440 | 1594 | 357 | 239 | 10523 | 654368 |
| js/splay | ours-pgo | 5340 | 6072 | 433 | 155 | 388 | 398 | 28 | 4413 | 12910 | 1165 | 724 | 32200 | 1572240 |
| js/splay | ours-wasm | 2524 | 2791 |  |  |  |  |  |  |  | 2580 |  | 7894 | 518545 |
| js/splay | ours-pgo-wasm | 4268 | 4051 |  |  |  |  |  |  |  | 7277 |  | 15596 | 1507960 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 11736 |
| js/acorn-parse | ours-pgo-wasm | 68 | 8426 |
| js/cookie-many | ours-wasm | 989 | 3010 |
| js/cookie-many | ours-pgo-wasm | 989 | 2882 |
| js/crypto | ours-wasm | 0 | 1788 |
| js/crypto | ours-pgo-wasm | 0 | 2092 |
| js/deltablue | ours-wasm | 72 | 3991 |
| js/deltablue | ours-pgo-wasm | 72 | 2062 |
| js/navier-stokes | ours-wasm | 1142 | 1802 |
| js/navier-stokes | ours-pgo-wasm | 74 | 1590 |
| js/picomatch-many | ours-wasm | 3574 | 39388 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 13379 |
| js/react-ssr | ours-wasm | 482 | 13331 |
| js/react-ssr | ours-pgo-wasm | 482 | 4829 |
| js/richards | ours-wasm | 0 | 1665 |
| js/richards | ours-pgo-wasm | 0 | 626 |
| js/semver-many | ours-wasm | 6068 | 25329 |
| js/semver-many | ours-pgo-wasm | 6068 | 10441 |
| js/splay | ours-wasm | 12 | 1078 |
| js/splay | ours-pgo-wasm | 12 | 1672 |
