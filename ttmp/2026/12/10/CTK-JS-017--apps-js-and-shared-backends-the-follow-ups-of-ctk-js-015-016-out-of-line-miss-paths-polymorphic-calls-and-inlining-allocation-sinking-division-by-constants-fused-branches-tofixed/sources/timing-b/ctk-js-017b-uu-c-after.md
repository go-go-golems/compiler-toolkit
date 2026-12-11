# Benchmarks: ctk-js-017b-uu-c-after

- **Run:** 2026-12-11 00:44 UTC, commit 8bfb12c; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.95 10.64 9.42 → 6.3 7.4 8.77.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3786–3794 MHz over the rounds; other reserved CPUs at most 6.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 705 | 769 | 871 |
| kernel/sieve | 273~ | 380 | 260 |
| kernel/matmul | 475 | 505 | 511 |
| kernel/nbody | 825 | 1066 | 995 |
| kernel/mandelbrot | 649 | 645 | 685 |
| kernel/fannkuch | 485 | 464 | 510 |
| kernel/sha256 | 488 | 573 | 552 |
| kernel/chacha20 | 563 | 712 | 732 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 577 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 506 | 593 | 576 |
| kernel/binary_trees | 746~ | 596 | 594~ |
| coremark/coremark-2k-performance | 4429~ | 4270 | 5471 |
| embench/aha-mont64 | 685 | 703 | 381 |
| embench/crc32 | 1115 | 1106 | 738 |
| embench/cubic | 38.8 | 311 | 53.4 |
| embench/edn | 484 | 413 | 709 |
| embench/huffbench | 398 | 466 | 483 |
| embench/matmult-int | 214 | 125 | 641 |
| embench/minver | 84.8~ | 81.8 | 110 |
| embench/nbody | 14.5~ | 14.2 | 18.7 |
| embench/nettle-aes | 391 | 540 | 573 |
| embench/nettle-sha256 | 409~ | 509 | 535 |
| embench/nsichneu | 364 | 709 | 674 |
| embench/picojpeg | 353 | 706 | 726 |
| embench/qrduino | 863 | 1061 | 1070 |
| embench/sglib-combined | 588 | 717 | 869 |
| embench/slre | 458 | 554 | 515 |
| embench/st | 34.1 | 33.1 | 40.1 |
| embench/statemate | 271 | 269 | 339 |
| embench/ud | 432 | 454 | 474 |
| embench/wikisort | 59.3 | 72.3 | 214~ |
| zlib/zbench | 1566 | 1902 | 1903 |
| chibicc/chibicc | 582~ | 520~ | 537~ |
| micropython/micropython | 1988 | 6213 | 4084 |
| micropython/micropython-nothrow | 722 | 861 | 913 |
| xz/xzbench | 843 | 1043 | 1909 |
| zstd/zbench | 571 | 801 | 3549 |
| doom/doom | 885 | 1093 | 1014 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.09 | 1.24 |
| kernel/sieve | 1.39 | 0.95 |
| kernel/matmul | 1.06 | 1.08 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.05 |
| kernel/fannkuch | 0.96 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.17 | 1.14 |
| kernel/binary_trees | 0.80 | 0.80 |
| coremark/coremark-2k-performance | 0.96 | 1.24 |
| embench/aha-mont64 | 1.03 | 0.56 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 8.03 | 1.38 |
| embench/edn | 0.85 | 1.46 |
| embench/huffbench | 1.17 | 1.21 |
| embench/matmult-int | 0.59 | 2.99 |
| embench/minver | 0.96 | 1.29 |
| embench/nbody | 0.98 | 1.29 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.24 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 2.00 | 2.05 |
| embench/qrduino | 1.23 | 1.24 |
| embench/sglib-combined | 1.22 | 1.48 |
| embench/slre | 1.21 | 1.12 |
| embench/st | 0.97 | 1.18 |
| embench/statemate | 0.99 | 1.25 |
| embench/ud | 1.05 | 1.10 |
| embench/wikisort | 1.22 | 3.61 |
| zlib/zbench | 1.22 | 1.22 |
| chibicc/chibicc | 0.89 | 0.92 |
| micropython/micropython | 3.13 | 2.05 |
| micropython/micropython-nothrow | 1.19 | 1.26 |
| xz/xzbench | 1.24 | 2.26 |
| zstd/zbench | 1.40 | 6.21 |
| doom/doom | 1.23 | 1.15 |
| **geometric mean** | **1.200** | **1.313** |
