# Benchmarks: p4c-ia-a1

- **Run:** 2026-12-07 19:59 UTC, commit fbc69d4; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.87 3.87 10.33 → 1.1 1.2 3.78.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc | ctkc-base |
|---|---:|---:|---:|---:|
| kernel/fib | 677 | 790 | 854 | 863 |
| kernel/sieve | 273 | 393 | 344 | 343 |
| kernel/matmul | 469 | 644 | 703 | 704 |
| kernel/nbody | 824 | 1065 | 995 | 994 |
| kernel/mandelbrot | 649 | 644 | 688 | 688 |
| kernel/fannkuch | 484 | 463 | 503 | 508 |
| kernel/sha256 | 488 | 572 | 551 | 551 |
| kernel/chacha20 | 563 | 715 | 736 | 736 |
| kernel/crc32 | 587 | 587 | 587 | 587 |
| kernel/quicksort | 557 | 542 | 576 | 576 |
| kernel/xorshift64 | 370 | 356 | 370 | 370 |
| kernel/jacobi2d | 500 | 656 | 690 | 688 |
| kernel/binary_trees | 739~ | 596 | 594 | 501~ |
| coremark/coremark-2k-performance | 4358~ | 4560 | 5398 |  |
| embench/aha-mont64 | 682 | 700 | 382 |  |
| embench/crc32 | 1114 | 1103 | 736 |  |
| embench/cubic | 36.6 | 310 | 53.0 |  |
| embench/edn | 481 | 569 | 715 |  |
| embench/huffbench | 395 | 465 | 496 |  |
| embench/matmult-int | 213 | 124 | 639 |  |
| embench/minver | 82.1 | 80.6 | 115 |  |
| embench/nbody | 13.1 | 13.2 | 17.5 |  |
| embench/nettle-aes | 389 | 538 | 572 |  |
| embench/nettle-sha256 | 406 | 480 | 533 |  |
| embench/nsichneu | 363 | 707 | 672 |  |
| embench/picojpeg | 351 | 703 | 725 |  |
| embench/qrduino | 864 | 1065 | 1075 |  |
| embench/sglib-combined | 593 | 714 | 865 |  |
| embench/slre | 447 | 570 | 564 |  |
| embench/st | 33.0 | 32.1 | 38.8 |  |
| embench/statemate | 272 | 268 | 337 |  |
| embench/ud | 429 | 456 | 478 |  |
| embench/wikisort | 58.5 | 68.6 | 211 |  |
| zlib/zbench | 1578 | 1921 | 1885 |  |
| chibicc/chibicc | 482 | 469 | 439 |  |
| micropython/micropython | 1988 | failed | 3929 |  |
| micropython/micropython-nothrow | 701 | 907 | 1013 |  |
| xz/xzbench | 828 | 1039 | 1880 |  |
| zstd/zbench | 554 | 783 | 3552 |  |
| doom/doom | 877 | 1051 | 1006 |  |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc | ctkc-base |
|---|---:|---:|---:|
| kernel/fib | 1.17 | 1.26 | 1.27 |
| kernel/sieve | 1.44 | 1.26 | 1.26 |
| kernel/matmul | 1.37 | 1.50 | 1.50 |
| kernel/nbody | 1.29 | 1.21 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 | 1.06 |
| kernel/fannkuch | 0.96 | 1.04 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 | 1.13 |
| kernel/chacha20 | 1.27 | 1.31 | 1.31 |
| kernel/crc32 | 1.00 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 | 1.00 |
| kernel/jacobi2d | 1.31 | 1.38 | 1.38 |
| kernel/binary_trees | 0.81 | 0.80 | 0.68 |
| coremark/coremark-2k-performance | 1.05 | 1.24 |  |
| embench/aha-mont64 | 1.03 | 0.56 |  |
| embench/crc32 | 0.99 | 0.66 |  |
| embench/cubic | 8.46 | 1.45 |  |
| embench/edn | 1.18 | 1.48 |  |
| embench/huffbench | 1.18 | 1.26 |  |
| embench/matmult-int | 0.59 | 3.00 |  |
| embench/minver | 0.98 | 1.40 |  |
| embench/nbody | 1.00 | 1.34 |  |
| embench/nettle-aes | 1.38 | 1.47 |  |
| embench/nettle-sha256 | 1.18 | 1.31 |  |
| embench/nsichneu | 1.95 | 1.85 |  |
| embench/picojpeg | 2.00 | 2.06 |  |
| embench/qrduino | 1.23 | 1.24 |  |
| embench/sglib-combined | 1.20 | 1.46 |  |
| embench/slre | 1.27 | 1.26 |  |
| embench/st | 0.97 | 1.18 |  |
| embench/statemate | 0.99 | 1.24 |  |
| embench/ud | 1.06 | 1.11 |  |
| embench/wikisort | 1.17 | 3.61 |  |
| zlib/zbench | 1.22 | 1.19 |  |
| chibicc/chibicc | 0.97 | 0.91 |  |
| micropython/micropython |  | 1.98 |  |
| micropython/micropython-nothrow | 1.29 | 1.45 |  |
| xz/xzbench | 1.25 | 2.27 |  |
| zstd/zbench | 1.41 | 6.41 |  |
| doom/doom | 1.20 | 1.15 |  |
| **geometric mean** | **1.205** | **1.356** | **1.125** |
