# Benchmarks: js021-after

- **Run:** 2026-12-12 03:37 UTC, commit cc492ba; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 15.83 15.55 16.3 → 13.53 14.6 15.67.
- **Timing:** tools/uu/timed.sh, CPUs 15, 11 (each workload on one; its cells' `cpu` in the JSON); clock 3760–3793 MHz over the rounds; other reserved CPUs at most 81.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/startup | 37.1~ | 3.88~ | 2.78~ | 43.3~ | 44.7~ |
| js/acorn-parse | 538 | 8738 | 3491 | 12980 | 10319 |
| js/arrays | 365 | 2046 | 838 | 2203 | 751 |
| js/closures | 80.0~ | 232 | 141~ | 444 | 256 |
| js/collatz | 296 | 578 | 286 | 756 | 270 |
| js/cookie-many | 433~ | 2693~ | 2349 | 3054 | 2921 |
| js/crypto | 232 | 1440 | 518 | 1862 | 2862 |
| js/deltablue | 236 | 3237 | 1105 | 4096 | 2463~ |
| js/fib | 427~ | 201~ | 205~ | 350 | 343 |
| js/gcd | 581 | 518 | 339 | 606 | 447 |
| js/loop | 507 | 179 | 179 | 321~ | 305 |
| js/mandel | 54.7~ | 18.9~ | 18.5~ | 72.5~ | 69.6 |
| js/navier-stokes | 211 | 1394 | 342 | 1813 | 863 |
| js/nbody | 339 | 9011 | 996 | 9417 | 896 |
| js/numstr | 850 | 1114 | 1016~ | 1423 | 1237 |
| js/picomatch-many | 494 | 23542 | 10726 | 33886~ | 14349 |
| js/primes | 1044 | 1050 | 1020 | 1102 | 1086 |
| js/props | 323 | 7199 | 3782 | 8000 | 6388 |
| js/react-ssr | 414 | 7670 | 2786~ | 12912~ | 4972 |
| js/richards | 191 | 1622 | 371 | 1716 | 677 |
| js/sched | 301 | 6346 | 795 | 6929 | 1330~ |
| js/semver-many | 677 | 16708 | 9583 | 23486 | 10255 |
| js/series | 60.7 | 23.8 | 23.1~ | 72.5~ | 67.4 |
| js/splay | 770~ | 1606~ | 1653~ | 1968~ | 2544~ |
| js/strbuild | 128 | 546 | 396 | 770~ | 569~ |
| js/strsearch | 312 | 494 | 515 | 391 | 392 |
| js/trycatch | 1792 | 44.4 | 44.5~ | 109 | 101 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| js/acorn-parse | 479 | 8734 | 3488 | 12915 | 10246 |
| js/arrays | 329 | 2042 | 835 | 2155 | 703 |
| js/closures | 43.6 | 228 | 138 | 389 | 207 |
| js/collatz | 256 | 574 | 283 | 711 | 225 |
| js/cookie-many | 396 | 2689 | 2346 | 3010 | 2875 |
| js/crypto | 192 | 1436 | 515 | 1812 | 2790 |
| js/deltablue | 190 | 3233 | 1102 | 4043 | 2406 |
| js/fib | 382 | 197 | 202 | 293 | 294 |
| js/gcd | 545 | 514 | 336 | 564 | 405 |
| js/loop | 457 | 176 | 176 | 256 | 254 |
| js/mandel | 19.6 | 15.0 | 15.7 | 23.1 | 24.0 |
| js/navier-stokes | 175 | 1390 | 339 | 1766 | 806 |
| js/nbody | 303 | 9007 | 993 | 9372 | 849 |
| js/numstr | 800 | 1110 | 1013 | 1372 | 1183 |
| js/picomatch-many | 456 | 23538 | 10723 | 33822 | 14301 |
| js/primes | 1007 | 1046 | 1017 | 1051 | 1039 |
| js/props | 287 | 7195 | 3779 | 7948 | 6334 |
| js/react-ssr | 370 | 7666 | 2783 | 12853 | 4915 |
| js/richards | 153 | 1618 | 368 | 1668 | 625 |
| js/sched | 265 | 6342 | 793 | 6873 | 1280 |
| js/semver-many | 642 | 16704 | 9580 | 23439 | 10206 |
| js/series | 25.6 | 19.9 | 20.3 | 22.2 | 23.9 |
| js/splay | 666 | 1602 | 1650 | 1855 | 2422 |
| js/strbuild | 91.2 | 542 | 394 | 720 | 517 |
| js/strsearch | 278 | 490 | 512 | 340 | 341 |
| js/trycatch | 1757 | 40.5 | 41.7 | 60.9 | 57.6 |

## JS: run time relative to node (lower is faster)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| js/arrays | 6.21 | 2.54 | 6.55 | 2.14 |
| js/closures | 5.23 | 3.17 | 8.93 | 4.75 |
| js/collatz | 2.25 | 1.11 | 2.78 | 0.88 |
| js/fib | 0.52 | 0.53 | 0.77 | 0.77 |
| js/gcd | 0.94 | 0.62 | 1.03 | 0.74 |
| js/loop | 0.38 | 0.39 | 0.56 | 0.56 |
| js/mandel | 0.77 | 0.80 | 1.18 | 1.23 |
| js/nbody | 29.76 | 3.28 | 30.97 | 2.81 |
| js/numstr | 1.39 | 1.27 | 1.72 | 1.48 |
| js/primes | 1.04 | 1.01 | 1.04 | 1.03 |
| js/props | 25.11 | 13.19 | 27.74 | 22.11 |
| js/sched | 23.96 | 2.99 | 25.97 | 4.84 |
| js/series | 0.78 | 0.79 | 0.87 | 0.93 |
| js/strbuild | 5.94 | 4.32 | 7.90 | 5.66 |
| js/strsearch | 1.77 | 1.84 | 1.23 | 1.23 |
| js/trycatch | 0.02 | 0.02 | 0.03 | 0.03 |
| **geometric mean (kernels)** | **1.969** | **1.214** | **2.370** | **1.439** |
| js/acorn-parse | 18.23 | 7.28 | 26.96 | 21.39 |
| js/cookie-many | 6.79 | 5.92 | 7.60 | 7.26 |
| js/crypto | 7.49 | 2.69 | 9.45 | 14.55 |
| js/deltablue | 16.99 | 5.79 | 21.25 | 12.65 |
| js/navier-stokes | 7.96 | 1.94 | 10.11 | 4.62 |
| js/picomatch-many | 51.58 | 23.50 | 74.12 | 31.34 |
| js/react-ssr | 20.74 | 7.53 | 34.78 | 13.30 |
| js/richards | 10.59 | 2.41 | 10.92 | 4.09 |
| js/semver-many | 26.02 | 14.92 | 36.51 | 15.90 |
| js/splay | 2.41 | 2.48 | 2.79 | 3.64 |
| **geometric mean (programs)** | **12.442** | **5.387** | **16.128** | **10.265** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours | 4075 | 3026 | 136 | 216 | 512 | 186 | 44 | 1948 | 1665 | 442 | 185 | 12506 | 501712 |
| js/startup | ours-pgo | 3339 | 2924 | 145 | 99 | 224 | 173 | 48 | 1947 | 1830 | 496 | 273 | 11558 | 501712 |
| js/startup | ours-wasm | 4075 | 3026 |  |  |  |  |  |  |  | 3007 |  | 10108 | 406014 |
| js/startup | ours-pgo-wasm | 3637 | 3363 |  |  |  |  |  |  |  | 4909 |  | 11909 | 406014 |
| js/acorn-parse | ours | 12067 | 11367 | 1039 | 384 | 995 | 991 | 113 | 11285 | 32144 | 4149 | 2555 | 77431 | 3924952 |
| js/acorn-parse | ours-pgo | 46396 | 42455 | 2729 | 964 | 2919 | 2582 | 125 | 22914 | 84756 | 7618 | 4239 | 218613 | 6649264 |
| js/acorn-parse | ours-wasm | 12067 | 11367 |  |  |  |  |  |  |  | 27667 |  | 51101 | 3224742 |
| js/acorn-parse | ours-pgo-wasm | 32051 | 24586 |  |  |  |  |  |  |  | 39123 |  | 95760 | 5826728 |
| js/arrays | ours | 3535 | 2691 | 230 | 408 | 251 | 162 | 39 | 2001 | 1842 | 527 | 228 | 11976 | 523352 |
| js/arrays | ours-pgo | 3467 | 2743 | 158 | 74 | 220 | 179 | 35 | 2037 | 2043 | 544 | 285 | 11844 | 527296 |
| js/arrays | ours-wasm | 3535 | 2691 |  |  |  |  |  |  |  | 3032 |  | 9257 | 416729 |
| js/arrays | ours-pgo-wasm | 4335 | 2763 |  |  |  |  |  |  |  | 3475 |  | 10573 | 423670 |
| js/closures | ours | 4304 | 3784 | 167 | 90 | 289 | 208 | 46 | 2062 | 1987 | 467 | 262 | 13749 | 515216 |
| js/closures | ours-pgo | 3786 | 2898 | 130 | 128 | 258 | 201 | 57 | 2428 | 1964 | 527 | 267 | 12727 | 518872 |
| js/closures | ours-wasm | 4304 | 3784 |  |  |  |  |  |  |  | 3290 |  | 11377 | 411745 |
| js/closures | ours-pgo-wasm | 4860 | 3489 |  |  |  |  |  |  |  | 3069 |  | 11417 | 411147 |
| js/collatz | ours | 4556 | 3052 | 263 | 124 | 671 | 255 | 43 | 2059 | 2229 | 658 | 225 | 14211 | 514576 |
| js/collatz | ours-pgo | 4475 | 3242 | 111 | 106 | 274 | 275 | 45 | 1953 | 1822 | 489 | 283 | 13182 | 514136 |
| js/collatz | ours-wasm | 4556 | 3052 |  |  |  |  |  |  |  | 3504 |  | 11111 | 409690 |
| js/collatz | ours-pgo-wasm | 3673 | 2883 |  |  |  |  |  |  |  | 3242 |  | 9799 | 409087 |
| js/cookie-many | ours | 3626 | 4812 | 244 | 132 | 355 | 303 | 64 | 3220 | 3113 | 761 | 395 | 17152 | 882584 |
| js/cookie-many | ours-pgo | 3743 | 4695 | 263 | 185 | 375 | 354 | 52 | 3029 | 3116 | 723 | 469 | 17141 | 960632 |
| js/cookie-many | ours-wasm | 3626 | 4812 |  |  |  |  |  |  |  | 5605 |  | 14043 | 674124 |
| js/cookie-many | ours-pgo-wasm | 3734 | 3623 |  |  |  |  |  |  |  | 4767 |  | 12123 | 740919 |
| js/crypto | ours | 13811 | 7954 | 1671 | 214 | 543 | 506 | 50 | 5486 | 19525 | 1521 | 1321 | 52807 | 2420184 |
| js/crypto | ours-pgo | 13239 | 13877 | 1254 | 367 | 1012 | 1050 | 67 | 8904 | 27361 | 2305 | 1720 | 71484 | 2899792 |
| js/crypto | ours-wasm | 13811 | 7954 |  |  |  |  |  |  |  | 13133 |  | 34898 | 1425100 |
| js/crypto | ours-pgo-wasm | 10642 | 9420 |  |  |  |  |  |  |  | 24246 |  | 44308 | 2265405 |
| js/deltablue | ours | 7604 | 9106 | 492 | 329 | 929 | 744 | 95 | 6423 | 7776 | 2006 | 787 | 36536 | 1122344 |
| js/deltablue | ours-pgo | 17788 | 19383 | 3089 | 586 | 1307 | 1178 | 125 | 14009 | 21743 | 3297 | 1924 | 85120 | 1937824 |
| js/deltablue | ours-wasm | 7604 | 9106 |  |  |  |  |  |  |  | 10994 |  | 27704 | 862719 |
| js/deltablue | ours-pgo-wasm | 18190 | 15105 |  |  |  |  |  |  |  | 31952 |  | 65248 | 1554226 |
| js/fib | ours | 6847 | 4697 | 193 | 153 | 321 | 244 | 46 | 2487 | 2361 | 655 | 329 | 18417 | 510272 |
| js/fib | ours-pgo | 4750 | 3433 | 133 | 121 | 178 | 190 | 31 | 1614 | 1289 | 395 | 241 | 12441 | 501640 |
| js/fib | ours-wasm | 6847 | 4697 |  |  |  |  |  |  |  | 4207 |  | 15751 | 407226 |
| js/fib | ours-pgo-wasm | 3658 | 2007 |  |  |  |  |  |  |  | 2031 |  | 7696 | 404035 |
| js/gcd | ours | 4293 | 3168 | 187 | 102 | 336 | 221 | 44 | 2223 | 2001 | 562 | 251 | 13467 | 510344 |
| js/gcd | ours-pgo | 3712 | 2804 | 112 | 137 | 246 | 208 | 33 | 1993 | 1542 | 409 | 201 | 11481 | 505808 |
| js/gcd | ours-wasm | 4293 | 3168 |  |  |  |  |  |  |  | 4303 |  | 11763 | 408005 |
| js/gcd | ours-pgo-wasm | 3491 | 2973 |  |  |  |  |  |  |  | 3159 |  | 9623 | 406133 |
| js/loop | ours | 3507 | 2776 | 215 | 381 | 224 | 168 | 34 | 2109 | 1871 | 492 | 295 | 12145 | 510008 |
| js/loop | ours-pgo | 3936 | 3156 | 178 | 79 | 291 | 194 | 38 | 1818 | 1607 | 459 | 239 | 12072 | 501376 |
| js/loop | ours-wasm | 3507 | 2776 |  |  |  |  |  |  |  | 3320 |  | 9603 | 406399 |
| js/loop | ours-pgo-wasm | 3682 | 2547 |  |  |  |  |  |  |  | 2552 |  | 8781 | 403193 |
| js/mandel | ours | 5156 | 3362 | 196 | 95 | 335 | 258 | 32 | 2644 | 2067 | 546 | 236 | 15023 | 510344 |
| js/mandel | ours-pgo | 4009 | 3334 | 183 | 87 | 278 | 222 | 36 | 1972 | 1694 | 484 | 311 | 12685 | 505808 |
| js/mandel | ours-wasm | 5156 | 3362 |  |  |  |  |  |  |  | 3798 |  | 12316 | 408059 |
| js/mandel | ours-pgo-wasm | 3695 | 2856 |  |  |  |  |  |  |  | 3484 |  | 10035 | 405178 |
| js/navier-stokes | ours | 7573 | 8890 | 550 | 287 | 737 | 719 | 197 | 5568 | 5551 | 1337 | 930 | 32525 | 953488 |
| js/navier-stokes | ours-pgo | 11834 | 10942 | 521 | 246 | 775 | 839 | 105 | 6765 | 9092 | 1967 | 1189 | 44576 | 1105416 |
| js/navier-stokes | ours-wasm | 7573 | 8890 |  |  |  |  |  |  |  | 10447 |  | 26909 | 731416 |
| js/navier-stokes | ours-pgo-wasm | 8179 | 9919 |  |  |  |  |  |  |  | 32844 |  | 50941 | 1040121 |
| js/nbody | ours | 4035 | 2887 | 180 | 121 | 684 | 257 | 47 | 2249 | 2112 | 506 | 253 | 13410 | 573056 |
| js/nbody | ours-pgo | 3951 | 3331 | 228 | 97 | 258 | 271 | 36 | 2173 | 2138 | 524 | 305 | 13409 | 651104 |
| js/nbody | ours-wasm | 4035 | 2887 |  |  |  |  |  |  |  | 3482 |  | 10403 | 460494 |
| js/nbody | ours-pgo-wasm | 3347 | 3085 |  |  |  |  |  |  |  | 3659 |  | 10091 | 529605 |
| js/numstr | ours | 3928 | 3162 | 154 | 103 | 256 | 186 | 41 | 1935 | 1836 | 498 | 251 | 12440 | 519144 |
| js/numstr | ours-pgo | 3784 | 3032 | 126 | 133 | 249 | 173 | 33 | 2052 | 2052 | 554 | 298 | 12554 | 531512 |
| js/numstr | ours-wasm | 3928 | 3162 |  |  |  |  |  |  |  | 3693 |  | 10783 | 414702 |
| js/numstr | ours-pgo-wasm | 4283 | 3079 |  |  |  |  |  |  |  | 3708 |  | 11070 | 422412 |
| js/picomatch-many | ours | 6564 | 7979 | 790 | 271 | 601 | 525 | 77 | 6203 | 12766 | 1540 | 1087 | 38615 | 2041640 |
| js/picomatch-many | ours-pgo | 9434 | 9409 | 2446 | 300 | 710 | 691 | 36 | 4683 | 17230 | 1794 | 1438 | 48323 | 2410744 |
| js/picomatch-many | ours-wasm | 6564 | 7979 |  |  |  |  |  |  |  | 9299 |  | 23842 | 1325011 |
| js/picomatch-many | ours-pgo-wasm | 9169 | 8244 |  |  |  |  |  |  |  | 13072 |  | 30484 | 1617800 |
| js/primes | ours | 4807 | 3629 | 160 | 147 | 267 | 239 | 43 | 3314 | 2210 | 636 | 730 | 16253 | 514576 |
| js/primes | ours-pgo | 4570 | 3331 | 165 | 138 | 267 | 240 | 43 | 2106 | 1877 | 532 | 325 | 13669 | 510040 |
| js/primes | ours-wasm | 4807 | 3629 |  |  |  |  |  |  |  | 4703 |  | 13139 | 409429 |
| js/primes | ours-pgo-wasm | 3821 | 2946 |  |  |  |  |  |  |  | 3174 |  | 9941 | 407868 |
| js/props | ours | 4220 | 3522 | 176 | 93 | 293 | 243 | 54 | 2268 | 2495 | 700 | 262 | 14400 | 527488 |
| js/props | ours-pgo | 3931 | 3293 | 231 | 171 | 309 | 292 | 42 | 3148 | 2356 | 529 | 225 | 14610 | 552128 |
| js/props | ours-wasm | 4220 | 3522 |  |  |  |  |  |  |  | 3503 |  | 11244 | 424305 |
| js/props | ours-pgo-wasm | 3478 | 3170 |  |  |  |  |  |  |  | 2915 |  | 9563 | 434334 |
| js/react-ssr | ours | 7802 | 6397 | 922 | 231 | 512 | 537 | 72 | 6593 | 18227 | 1701 | 1385 | 44605 | 3096968 |
| js/react-ssr | ours-pgo | 9334 | 6774 | 764 | 223 | 551 | 506 | 42 | 6312 | 16135 | 1386 | 1280 | 43509 | 2704216 |
| js/react-ssr | ours-wasm | 7802 | 6397 |  |  |  |  |  |  |  | 10586 |  | 24785 | 2073673 |
| js/react-ssr | ours-pgo-wasm | 7398 | 6752 |  |  |  |  |  |  |  | 12530 |  | 26679 | 2126002 |
| js/richards | ours | 7147 | 8202 | 383 | 273 | 608 | 554 | 99 | 5425 | 6027 | 1702 | 729 | 31321 | 978872 |
| js/richards | ours-pgo | 8472 | 10670 | 517 | 321 | 811 | 723 | 83 | 7599 | 7951 | 1756 | 1103 | 40286 | 1204520 |
| js/richards | ours-wasm | 7147 | 8202 |  |  |  |  |  |  |  | 8790 |  | 24139 | 750660 |
| js/richards | ours-pgo-wasm | 7594 | 9466 |  |  |  |  |  |  |  | 13228 |  | 30289 | 896459 |
| js/sched | ours | 4582 | 4904 | 308 | 196 | 477 | 360 | 87 | 3654 | 2834 | 748 | 387 | 18694 | 860816 |
| js/sched | ours-pgo | 4377 | 5102 | 283 | 102 | 246 | 302 | 57 | 3502 | 3207 | 783 | 471 | 18585 | 963208 |
| js/sched | ours-wasm | 4582 | 4904 |  |  |  |  |  |  |  | 5346 |  | 14832 | 657803 |
| js/sched | ours-pgo-wasm | 3631 | 3838 |  |  |  |  |  |  |  | 5002 |  | 12471 | 702285 |
| js/semver-many | ours | 5189 | 4329 | 474 | 119 | 330 | 294 | 37 | 2916 | 10319 | 1221 | 922 | 26255 | 1968416 |
| js/semver-many | ours-pgo | 15821 | 9606 | 1317 | 292 | 894 | 843 | 52 | 7228 | 32560 | 2486 | 1936 | 73321 | 3939056 |
| js/semver-many | ours-wasm | 5189 | 4329 |  |  |  |  |  |  |  | 7845 |  | 17363 | 1155150 |
| js/semver-many | ours-pgo-wasm | 13605 | 8569 |  |  |  |  |  |  |  | 19281 |  | 41455 | 2057071 |
| js/series | ours | 4879 | 3331 | 188 | 132 | 441 | 679 | 49 | 1966 | 2183 | 608 | 243 | 14804 | 510152 |
| js/series | ours-pgo | 4179 | 3142 | 153 | 68 | 222 | 211 | 48 | 1984 | 1769 | 455 | 262 | 12577 | 505616 |
| js/series | ours-wasm | 4879 | 3331 |  |  |  |  |  |  |  | 3124 |  | 11334 | 408194 |
| js/series | ours-pgo-wasm | 3429 | 2695 |  |  |  |  |  |  |  | 2782 |  | 8906 | 407309 |
| js/splay | ours | 6072 | 4998 | 331 | 208 | 561 | 362 | 63 | 5641 | 4064 | 931 | 362 | 23723 | 654368 |
| js/splay | ours-pgo | 13349 | 14634 | 1096 | 463 | 979 | 1088 | 93 | 14208 | 32978 | 3161 | 1500 | 83923 | 1572240 |
| js/splay | ours-wasm | 6072 | 4998 |  |  |  |  |  |  |  | 5421 |  | 16491 | 518545 |
| js/splay | ours-pgo-wasm | 11084 | 11442 |  |  |  |  |  |  |  | 22745 |  | 45271 | 1508976 |
| js/strbuild | ours | 4021 | 3343 | 193 | 82 | 269 | 184 | 30 | 2389 | 1460 | 455 | 216 | 12725 | 519104 |
| js/strbuild | ours-pgo | 3436 | 2714 | 155 | 81 | 244 | 223 | 46 | 1902 | 1917 | 545 | 220 | 11552 | 531552 |
| js/strbuild | ours-wasm | 4021 | 3343 |  |  |  |  |  |  |  | 2893 |  | 10257 | 413337 |
| js/strbuild | ours-pgo-wasm | 3100 | 2526 |  |  |  |  |  |  |  | 2465 |  | 8091 | 418912 |
| js/strsearch | ours | 3267 | 2369 | 98 | 89 | 162 | 148 | 23 | 1574 | 1757 | 454 | 244 | 10253 | 532912 |
| js/strsearch | ours-pgo | 3466 | 3210 | 151 | 69 | 223 | 172 | 31 | 1872 | 1597 | 433 | 282 | 11596 | 540952 |
| js/strsearch | ours-wasm | 3267 | 2369 |  |  |  |  |  |  |  | 2968 |  | 8603 | 424997 |
| js/strsearch | ours-pgo-wasm | 3477 | 2922 |  |  |  |  |  |  |  | 4332 |  | 10732 | 436199 |
| js/trycatch | ours | 3957 | 2353 | 434 | 63 | 201 | 164 | 25 | 1904 | 1710 | 466 | 194 | 11530 | 514768 |
| js/trycatch | ours-pgo | 2841 | 2557 | 145 | 76 | 221 | 184 | 26 | 1439 | 1200 | 371 | 196 | 9301 | 514768 |
| js/trycatch | ours-wasm | 3957 | 2353 |  |  |  |  |  |  |  | 2757 |  | 9067 | 412128 |
| js/trycatch | ours-pgo-wasm | 2709 | 2144 |  |  |  |  |  |  |  | 2190 |  | 7044 | 412036 |

## JS: collections per run of a program (the Wasm build: the same program and heap as native)

| workload | build | collections (median) | run time ms |
|---|---:|---:|---:|
| js/acorn-parse | ours-wasm | 68 | 12915 |
| js/acorn-parse | ours-pgo-wasm | 68 | 10246 |
| js/cookie-many | ours-wasm | 989 | 3010 |
| js/cookie-many | ours-pgo-wasm | 989 | 2875 |
| js/crypto | ours-wasm | 0 | 1812 |
| js/crypto | ours-pgo-wasm | 0 | 2790 |
| js/deltablue | ours-wasm | 72 | 4043 |
| js/deltablue | ours-pgo-wasm | 72 | 2406 |
| js/navier-stokes | ours-wasm | 1142 | 1766 |
| js/navier-stokes | ours-pgo-wasm | 1 | 806 |
| js/picomatch-many | ours-wasm | 3574 | 33822 |
| js/picomatch-many | ours-pgo-wasm | 3574 | 14301 |
| js/react-ssr | ours-wasm | 482 | 12853 |
| js/react-ssr | ours-pgo-wasm | 482 | 4915 |
| js/richards | ours-wasm | 0 | 1668 |
| js/richards | ours-pgo-wasm | 0 | 625 |
| js/semver-many | ours-wasm | 6068 | 23439 |
| js/semver-many | ours-pgo-wasm | 6068 | 10206 |
| js/splay | ours-wasm | 12 | 1855 |
| js/splay | ours-pgo-wasm | 12 | 2422 |
