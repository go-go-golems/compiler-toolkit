# Benchmarks: js017a-c-before

- **Run:** 2026-12-11 00:06 UTC, commit 3b0b671; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 3.93 3.36 2.21 → 10.54 8.37 5.37.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3795 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 715 | 766~ | 864 |
| kernel/sieve | 268 | 387 | 260 |
| kernel/matmul | 474 | 492 | 480 |
| kernel/nbody | 825 | 1065 | 995 |
| kernel/mandelbrot | 649 | 644 | 684 |
| kernel/fannkuch | 484 | 462 | 509 |
| kernel/sha256 | 489 | 573 | 552 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 556 | 542 | 575 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 519 | 595 | 577 |
| kernel/binary_trees | 745 | 595 | 592~ |
| coremark/coremark-2k-performance | 4428~ | 4558 | 5455 |
| embench/aha-mont64 | 686 | 704 | 378 |
| embench/crc32 | 1115 | 1105 | 738 |
| embench/cubic | 38.7 | 306 | 53.3 |
| embench/edn | 482 | 412 | 709 |
| embench/huffbench | 395 | 467 | 485 |
| embench/matmult-int | 214 | 126 | 641 |
| embench/minver | 83.2 | 81.5 | 111 |
| embench/nbody | 14.1 | 14.2 | 18.7 |
| embench/nettle-aes | 391 | 539 | 574 |
| embench/nettle-sha256 | 407 | 509 | 537 |
| embench/nsichneu | 364 | 709 | 674 |
| embench/picojpeg | 355 | 703 | 729 |
| embench/qrduino | 879 | 1064 | 1076 |
| embench/sglib-combined | 592 | 724 | 872 |
| embench/slre | 447 | 567 | 564 |
| embench/st | 34.0 | 32.9 | 39.8 |
| embench/statemate | 274 | 269 | 338 |
| embench/ud | 430 | 458 | 470 |
| embench/wikisort | 60.5~ | 72.0 | 212 |
| zlib/zbench | 1567 | 1908 | 1898 |
| chibicc/chibicc | 579~ | 526~ | 472 |
| micropython/micropython | 1981 | 6341 | 4066 |
| micropython/micropython-nothrow | 721 | 916 | 921 |
| xz/xzbench | 855 | 1052 | 1901 |
| zstd/zbench | 570 | 790 | 3560 |
| doom/doom | 884 | 1094 | 1013 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.07 | 1.21 |
| kernel/sieve | 1.45 | 0.97 |
| kernel/matmul | 1.04 | 1.01 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.05 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.26 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.98 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.15 | 1.11 |
| kernel/binary_trees | 0.80 | 0.79 |
| coremark/coremark-2k-performance | 1.03 | 1.23 |
| embench/aha-mont64 | 1.03 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 7.90 | 1.38 |
| embench/edn | 0.85 | 1.47 |
| embench/huffbench | 1.18 | 1.23 |
| embench/matmult-int | 0.59 | 3.00 |
| embench/minver | 0.98 | 1.33 |
| embench/nbody | 1.01 | 1.32 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.25 | 1.32 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 1.98 | 2.05 |
| embench/qrduino | 1.21 | 1.22 |
| embench/sglib-combined | 1.22 | 1.47 |
| embench/slre | 1.27 | 1.26 |
| embench/st | 0.97 | 1.17 |
| embench/statemate | 0.98 | 1.24 |
| embench/ud | 1.06 | 1.09 |
| embench/wikisort | 1.19 | 3.50 |
| zlib/zbench | 1.22 | 1.21 |
| chibicc/chibicc | 0.91 | 0.81 |
| micropython/micropython | 3.20 | 2.05 |
| micropython/micropython-nothrow | 1.27 | 1.28 |
| xz/xzbench | 1.23 | 2.22 |
| zstd/zbench | 1.39 | 6.25 |
| doom/doom | 1.24 | 1.15 |
| **geometric mean** | **1.205** | **1.309** |
