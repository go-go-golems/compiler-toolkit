# Benchmarks: p4c-ia-b0

- **Run:** 2026-12-07 18:43 UTC, commit cd43b1d; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 37.5 25.46 15.44 → 31.75 33.58 27.59.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3794 MHz over the rounds; other reserved CPUs at most 3.9 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 688 | 757 | 865 |
| kernel/sieve | 291~ | 437 | 562~ |
| kernel/matmul | 550~ | 688 | 725 |
| kernel/nbody | 825 | 1066 | 994 |
| kernel/mandelbrot | 649 | 645 | 689 |
| kernel/fannkuch | 489 | 462 | 507 |
| kernel/sha256 | 488 | 572 | 552 |
| kernel/chacha20 | 563 | 717 | 737 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 559 | 539 | 576 |
| kernel/xorshift64 | 370 | 357 | 371 |
| kernel/jacobi2d | 812~ | 709~ | 778 |
| kernel/binary_trees | 745 | 597 | 496~ |
| coremark/coremark-2k-performance | 4687~ | 4595 | 5427 |
| embench/aha-mont64 | 687 | 702 | 380 |
| embench/crc32 | 1115 | 1105 | 739 |
| embench/cubic | 39.9~ | 310 | 53.4~ |
| embench/edn | 483 | 571 | 717 |
| embench/huffbench | 395 | 469 | 486 |
| embench/matmult-int | 213 | 125 | 640 |
| embench/minver | 81.8~ | 81.1~ | 117 |
| embench/nbody | 14.2~ | 13.7 | 17.7 |
| embench/nettle-aes | 390 | 539 | 574 |
| embench/nettle-sha256 | 407 | 488 | 533 |
| embench/nsichneu | 364 | 709 | 674 |
| embench/picojpeg | 356 | 702 | 724 |
| embench/qrduino | 868 | 1072 | 1079 |
| embench/sglib-combined | 592 | 722 | 870 |
| embench/slre | 454 | 568 | 567 |
| embench/st | 33.4 | 32.4 | 40.0 |
| embench/statemate | 273 | 271 | 341 |
| embench/ud | 431 | 458 | 479 |
| embench/wikisort | 59.9 | 69.3 | 223 |
| zlib/zbench | 1659 | 1994 | 2007 |
| chibicc/chibicc | 1238 | 1094 | 1033 |
| micropython/micropython | 1997 | failed | 3945 |
| micropython/micropython-nothrow | 864 | 1033 | 1131 |
| xz/xzbench | 912 | 1141 | 1985 |
| zstd/zbench | 702 | 910 | 3787 |
| doom/doom | 931 | 1101 | 1053 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.10 | 1.26 |
| kernel/sieve | 1.50 | 1.93 |
| kernel/matmul | 1.25 | 1.32 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 |
| kernel/fannkuch | 0.94 | 1.04 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.96 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 0.87 | 0.96 |
| kernel/binary_trees | 0.80 | 0.67 |
| coremark/coremark-2k-performance | 0.98 | 1.16 |
| embench/aha-mont64 | 1.02 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 7.77 | 1.34 |
| embench/edn | 1.18 | 1.48 |
| embench/huffbench | 1.19 | 1.23 |
| embench/matmult-int | 0.59 | 3.00 |
| embench/minver | 0.99 | 1.43 |
| embench/nbody | 0.97 | 1.25 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.20 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 1.97 | 2.03 |
| embench/qrduino | 1.24 | 1.24 |
| embench/sglib-combined | 1.22 | 1.47 |
| embench/slre | 1.25 | 1.25 |
| embench/st | 0.97 | 1.20 |
| embench/statemate | 0.99 | 1.25 |
| embench/ud | 1.06 | 1.11 |
| embench/wikisort | 1.16 | 3.72 |
| zlib/zbench | 1.20 | 1.21 |
| chibicc/chibicc | 0.88 | 0.83 |
| micropython/micropython |  | 1.98 |
| micropython/micropython-nothrow | 1.20 | 1.31 |
| xz/xzbench | 1.25 | 2.18 |
| zstd/zbench | 1.30 | 5.39 |
| doom/doom | 1.18 | 1.13 |
| **geometric mean** | **1.173** | **1.327** |
