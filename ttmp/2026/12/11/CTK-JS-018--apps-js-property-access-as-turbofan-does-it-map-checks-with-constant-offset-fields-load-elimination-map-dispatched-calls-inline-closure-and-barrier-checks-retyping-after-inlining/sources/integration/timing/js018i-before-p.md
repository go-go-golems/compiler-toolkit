# Benchmarks: js018i-before-p

- **Run:** 2026-12-12 01:16 UTC, commit c028429; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.95 13.38 12.78 → 11.22 11.89 12.27.
- **Timing:** tools/uu/timed.sh, CPUs 15, 11 (each workload on one; its cells' `cpu` in the JSON); clock 3789–3794 MHz over the rounds; other reserved CPUs at most 3.5 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 30.9~ | 3.30~ | 2.63~ | 37.8~ | 38.6~ |
| js/acorn-parse | 455 | 8436 | 4683 | 12628 | 11324 |
| js/cookie-many | 431 | 2463 | 2282 | 3055 | 2880 |
| js/crypto | 221 | 1428 | 559 | 1843 | 2270 |
| js/deltablue | 216 | 3236 | 2339 | 4022 | 3469 |
| js/navier-stokes | 204 | 1394 | 378 | 1767 | 790 |
| js/picomatch-many | 495 | 24333 | 10270 | 39409 | 13005 |
| js/react-ssr | 385 | 7965 | 2858 | 14604 | 4819 |
| js/richards | 183 | 1712 | 1162 | 1717 | 1283 |
| js/semver-many | 676 | 17169 | 12843 | 22456 | 18298 |
| js/splay | 571 | 1136~ | 1068 | 1266 | 1838~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/acorn-parse | 411 | 8432 | 4681 | 12573 | 11248 |
| js/cookie-many | 398 | 2460 | 2280 | 3011 | 2836 |
| js/crypto | 188 | 1425 | 557 | 1795 | 2215 |
| js/deltablue | 182 | 3233 | 2337 | 3978 | 3418 |
| js/navier-stokes | 171 | 1391 | 375 | 1722 | 743 |
| js/picomatch-many | 457 | 24329 | 10268 | 39350 | 12955 |
| js/react-ssr | 346 | 7962 | 2856 | 14547 | 4762 |
| js/richards | 151 | 1709 | 1159 | 1674 | 1238 |
| js/semver-many | 642 | 17166 | 12841 | 22408 | 18253 |
| js/splay | 490 | 1132 | 1065 | 1146 | 1717 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/acorn-parse | 20.54 | 11.40 | 30.63 | 27.40 |
| js/cookie-many | 6.17 | 5.72 | 7.56 | 7.12 |
| js/crypto | 7.59 | 2.96 | 9.56 | 11.79 |
| js/deltablue | 17.79 | 12.86 | 21.89 | 18.81 |
| js/navier-stokes | 8.16 | 2.20 | 10.10 | 4.36 |
| js/picomatch-many | 53.28 | 22.49 | 86.18 | 28.37 |
| js/react-ssr | 23.04 | 8.26 | 42.10 | 13.78 |
| js/richards | 11.34 | 7.70 | 11.12 | 8.22 |
| js/semver-many | 26.75 | 20.01 | 34.91 | 28.44 |
| js/splay | 2.31 | 2.18 | 2.34 | 3.51 |
| **geometric mean (programs)** | **12.824** | **7.132** | **16.624** | **11.971** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 4478 | 2959 | 198 | 99 | 275 | 197 | 56 | 2016 | 1823 | 490 | 231 | 12934 | 501632 |
| js/startup | ours-pgo | 4063 | 2950 | 147 | 80 | 209 | 217 | 37 | 1945 | 1458 | 407 | 206 | 11795 | 501632 |
| js/startup | ours-wasm | 4478 | 2959 |  |  |  |  |  |  |  | 3120 |  | 10557 | 405553 |
| js/startup | ours-pgo-wasm | 3467 | 2542 |  |  |  |  |  |  |  | 2752 |  | 8761 | 405553 |
| js/acorn-parse | ours | 7474 | 6659 | 665 | 246 | 587 | 497 | 58 | 7141 | 13546 | 1817 | 1510 | 40459 | 3920776 |
| js/acorn-parse | ours-pgo | 24846 | 22661 | 2383 | 593 | 1426 | 1454 | 74 | 18923 | 92757 | 5921 | 3880 | 175500 | 8451168 |
| js/acorn-parse | ours-wasm | 7474 | 6659 |  |  |  |  |  |  |  | 10820 |  | 24953 | 3209344 |
| js/acorn-parse | ours-pgo-wasm | 30789 | 33579 |  |  |  |  |  |  |  | 73300 |  | 137668 | 6684533 |
| js/cookie-many | ours | 2168 | 2685 | 183 | 88 | 284 | 260 | 35 | 1731 | 2540 | 541 | 355 | 10943 | 882504 |
| js/cookie-many | ours-pgo | 2806 | 3090 | 254 | 101 | 277 | 185 | 31 | 2027 | 2450 | 590 | 419 | 12304 | 939920 |
| js/cookie-many | ours-wasm | 2168 | 2685 |  |  |  |  |  |  |  | 3295 |  | 8148 | 672762 |
| js/cookie-many | ours-pgo-wasm | 2736 | 2856 |  |  |  |  |  |  |  | 4198 |  | 9790 | 719583 |
| js/crypto | ours | 7479 | 4136 | 621 | 167 | 374 | 325 | 42 | 4563 | 15097 | 1195 | 1193 | 35316 | 2420104 |
| js/crypto | ours-pgo | 10486 | 8767 | 769 | 239 | 756 | 760 | 68 | 6091 | 21320 | 1622 | 1400 | 52564 | 2694752 |
| js/crypto | ours-wasm | 7479 | 4136 |  |  |  |  |  |  |  | 8214 |  | 19828 | 1423137 |
| js/crypto | ours-pgo-wasm | 7586 | 7345 |  |  |  |  |  |  |  | 14123 |  | 29053 | 1927178 |
| js/deltablue | ours | 3880 | 4695 | 267 | 138 | 403 | 378 | 52 | 3093 | 2935 | 737 | 573 | 17296 | 1122264 |
| js/deltablue | ours-pgo | 8983 | 9566 | 1120 | 300 | 1013 | 952 | 95 | 7010 | 16253 | 2172 | 1381 | 49209 | 2220208 |
| js/deltablue | ours-wasm | 3880 | 4695 |  |  |  |  |  |  |  | 5507 |  | 14081 | 857323 |
| js/deltablue | ours-pgo-wasm | 8757 | 10003 |  |  |  |  |  |  |  | 12256 |  | 31017 | 1669910 |
| js/navier-stokes | ours | 2582 | 2377 | 244 | 91 | 318 | 211 | 42 | 1846 | 1885 | 471 | 378 | 10519 | 953408 |
| js/navier-stokes | ours-pgo | 2279 | 2996 | 289 | 122 | 259 | 246 | 36 | 2095 | 2287 | 489 | 437 | 11624 | 1076504 |
| js/navier-stokes | ours-wasm | 2582 | 2377 |  |  |  |  |  |  |  | 3080 |  | 8038 | 730369 |
| js/navier-stokes | ours-pgo-wasm | 2388 | 3312 |  |  |  |  |  |  |  | 5521 |  | 11221 | 941647 |
| js/picomatch-many | ours | 9084 | 9590 | 851 | 300 | 769 | 817 | 91 | 6835 | 18489 | 2042 | 1265 | 50435 | 2037464 |
| js/picomatch-many | ours-pgo | 10953 | 10124 | 1030 | 307 | 722 | 637 | 78 | 7510 | 22012 | 2128 | 1457 | 57217 | 2181040 |
| js/picomatch-many | ours-wasm | 9084 | 9590 |  |  |  |  |  |  |  | 12739 |  | 31414 | 1315019 |
| js/picomatch-many | ours-pgo-wasm | 10734 | 9012 |  |  |  |  |  |  |  | 8865 |  | 28610 | 1410196 |
| js/react-ssr | ours | 12383 | 9901 | 1424 | 369 | 785 | 690 | 84 | 6851 | 25335 | 2208 | 1534 | 61863 | 3060024 |
| js/react-ssr | ours-pgo | 10025 | 8216 | 994 | 324 | 574 | 597 | 55 | 6833 | 18691 | 1720 | 1507 | 49794 | 2458128 |
| js/react-ssr | ours-wasm | 12383 | 9901 |  |  |  |  |  |  |  | 14083 |  | 36367 | 2042264 |
| js/react-ssr | ours-pgo-wasm | 10722 | 8914 |  |  |  |  |  |  |  | 14311 |  | 33947 | 1861212 |
| js/richards | ours | 5081 | 4800 | 258 | 191 | 433 | 305 | 33 | 3024 | 2447 | 636 | 416 | 17765 | 974696 |
| js/richards | ours-pgo | 3915 | 4684 | 311 | 157 | 376 | 345 | 54 | 3088 | 3582 | 746 | 662 | 18042 | 1265728 |
| js/richards | ours-wasm | 5081 | 4800 |  |  |  |  |  |  |  | 4253 |  | 14133 | 747760 |
| js/richards | ours-pgo-wasm | 3350 | 3849 |  |  |  |  |  |  |  | 4951 |  | 12150 | 911629 |
| js/semver-many | ours | 8572 | 6486 | 772 | 201 | 534 | 528 | 66 | 5219 | 16186 | 1769 | 1156 | 41659 | 1968336 |
| js/semver-many | ours-pgo | 18089 | 14763 | 2373 | 505 | 1203 | 1308 | 104 | 14967 | 61620 | 4609 | 3026 | 123086 | 4676008 |
| js/semver-many | ours-wasm | 8572 | 6486 |  |  |  |  |  |  |  | 11370 |  | 26428 | 1153646 |
| js/semver-many | ours-pgo-wasm | 19196 | 15936 |  |  |  |  |  |  |  | 29598 |  | 64729 | 2253366 |
| js/splay | ours | 1986 | 1325 | 108 | 58 | 142 | 107 | 19 | 1189 | 1259 | 274 | 208 | 6718 | 654288 |
| js/splay | ours-pgo | 5009 | 4904 | 399 | 128 | 286 | 303 | 21 | 5006 | 19126 | 1415 | 983 | 37712 | 1911968 |
| js/splay | ours-wasm | 1986 | 1325 |  |  |  |  |  |  |  | 2086 |  | 5397 | 516403 |
| js/splay | ours-pgo-wasm | 5300 | 4690 |  |  |  |  |  |  |  | 6840 |  | 16830 | 1129727 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 12573 |
| js/acorn-parse | ours-pgo-wasm | 68 | 11248 |
| js/cookie-many | ours-wasm | 989 | 3011 |
| js/cookie-many | ours-pgo-wasm | 989 | 2836 |
| js/crypto | ours-wasm | 0 | 1795 |
| js/crypto | ours-pgo-wasm | 0 | 2215 |
| js/deltablue | ours-wasm | 72 | 3978 |
| js/deltablue | ours-pgo-wasm | 72 | 3418 |
| js/navier-stokes | ours-wasm | 1142 | 1722 |
| js/navier-stokes | ours-pgo-wasm | 1 | 743 |
| js/picomatch-many | ours-wasm | 3574 | 39350 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 12955 |
| js/react-ssr | ours-wasm | 482 | 14547 |
| js/react-ssr | ours-pgo-wasm | 482 | 4762 |
| js/richards | ours-wasm | 0 | 1674 |
| js/richards | ours-pgo-wasm | 0 | 1238 |
| js/semver-many | ours-wasm | 6068 | 22408 |
| js/semver-many | ours-pgo-wasm | 6068 | 18253 |
| js/splay | ours-wasm | 12 | 1146 |
| js/splay | ours-pgo-wasm | 12 | 1717 |
