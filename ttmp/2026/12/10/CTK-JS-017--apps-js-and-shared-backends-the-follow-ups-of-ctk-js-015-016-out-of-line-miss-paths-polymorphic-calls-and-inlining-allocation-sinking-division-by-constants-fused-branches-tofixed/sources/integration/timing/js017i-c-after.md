# Benchmarks: js017i-c-after

- **Run:** 2026-12-11 21:59 UTC, commit d302197+; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10 10.25 11.33 → 10.73 10.03 10.38.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3795 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 707 | 832~ | 858 |
| kernel/sieve | 259 | 386 | 253 |
| kernel/matmul | 469 | 493 | 518 |
| kernel/nbody | 825 | 1065 | 995 |
| kernel/mandelbrot | 649 | 645 | 685 |
| kernel/fannkuch | 487 | 464 | 511 |
| kernel/sha256 | 488 | 573 | 552 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 575 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 505 | 596 | 603 |
| kernel/binary_trees | 743 | 596 | 594~ |
| coremark/coremark-2k-performance | 4445~ | 4270 | 5785 |
| embench/aha-mont64 | 683 | 701 | 379 |
| embench/crc32 | 1115 | 1105 | 738 |
| embench/cubic | 37.8 | 313 | 53.0 |
| embench/edn | 484 | 411 | 707 |
| embench/huffbench | 395 | 463 | 483 |
| embench/matmult-int | 213 | 125 | 641 |
| embench/minver | 82.0 | 81.2 | 112 |
| embench/nbody | 13.9 | 14.0 | 18.4 |
| embench/nettle-aes | 390 | 539 | 573 |
| embench/nettle-sha256 | 407 | 508 | 535 |
| embench/nsichneu | 363 | 708 | 674 |
| embench/picojpeg | 352 | 701 | 724 |
| embench/qrduino | 879 | 1052 | 1072 |
| embench/sglib-combined | 589 | 717 | 838 |
| embench/slre | 460 | 555 | 514 |
| embench/st | 33.6 | 32.6 | 35.0 |
| embench/statemate | 273 | 268 | 338 |
| embench/ud | 430 | 452 | 474 |
| embench/wikisort | 59.7 | 69.7 | 212 |
| zlib/zbench | 1572 | 1895 | 1865 |
| chibicc/chibicc | 564~ | 504~ | 474~ |
| micropython/micropython | 1984 | 6247 | 4090 |
| micropython/micropython-nothrow | 725 | 871 | 902 |
| xz/xzbench | 843 | 1045 | 1897 |
| zstd/zbench | 566 | 788 | 3551 |
| doom/doom | 882 | 1086 | 1012 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.18 | 1.21 |
| kernel/sieve | 1.49 | 0.98 |
| kernel/matmul | 1.05 | 1.10 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.05 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.26 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.18 | 1.19 |
| kernel/binary_trees | 0.80 | 0.80 |
| coremark/coremark-2k-performance | 0.96 | 1.30 |
| embench/aha-mont64 | 1.03 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 8.27 | 1.40 |
| embench/edn | 0.85 | 1.46 |
| embench/huffbench | 1.17 | 1.22 |
| embench/matmult-int | 0.59 | 3.00 |
| embench/minver | 0.99 | 1.36 |
| embench/nbody | 1.01 | 1.32 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.25 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 1.99 | 2.05 |
| embench/qrduino | 1.20 | 1.22 |
| embench/sglib-combined | 1.22 | 1.42 |
| embench/slre | 1.21 | 1.12 |
| embench/st | 0.97 | 1.04 |
| embench/statemate | 0.98 | 1.24 |
| embench/ud | 1.05 | 1.10 |
| embench/wikisort | 1.17 | 3.55 |
| zlib/zbench | 1.21 | 1.19 |
| chibicc/chibicc | 0.89 | 0.84 |
| micropython/micropython | 3.15 | 2.06 |
| micropython/micropython-nothrow | 1.20 | 1.24 |
| xz/xzbench | 1.24 | 2.25 |
| zstd/zbench | 1.39 | 6.28 |
| doom/doom | 1.23 | 1.15 |
| **geometric mean** | **1.204** | **1.310** |
