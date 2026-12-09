# Benchmarks: eh-final-9fb10f8

- **Run:** 2026-12-08 20:50 UTC, commit 9fb10f8; 5 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.46 1.34 1.64 → 1.04 1.1 1.19.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (trap: wasm trap: unreachable).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 700 | 851~ | 848 |
| kernel/sieve | 274 | 393 | 268 |
| kernel/matmul | 471 | 513 | 489 |
| kernel/nbody | 824 | 1065 | 994 |
| kernel/mandelbrot | 649 | 644 | 689 |
| kernel/fannkuch | 488 | 462 | 510 |
| kernel/sha256 | 488 | 573 | 551 |
| kernel/chacha20 | 563 | 713 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 576 |
| kernel/xorshift64 | 370 | 356 | 370 |
| kernel/jacobi2d | 523 | 605 | 602 |
| kernel/binary_trees | 745 | 595 | 595~ |
| coremark/coremark-2k-performance | 4224~ | 4427 | 5458 |
| embench/aha-mont64 | 683 | 707 | 377 |
| embench/crc32 | 1115 | 1105 | 737 |
| embench/cubic | 37.5 | 308 | 53.3 |
| embench/edn | 484 | 412 | 708 |
| embench/huffbench | 395 | 496 | 487 |
| embench/matmult-int | 213 | 125 | 639 |
| embench/minver | 82.1 | 81.2 | 112 |
| embench/nbody | 14.0 | 14.1~ | 18.4 |
| embench/nettle-aes | 390 | 541 | 573 |
| embench/nettle-sha256 | 407 | 482 | 532 |
| embench/nsichneu | 364 | 708 | 673 |
| embench/picojpeg | 352 | 783 | 726 |
| embench/qrduino | 861 | 1054 | 1078 |
| embench/sglib-combined | 588 | 744 | 868 |
| embench/slre | 462 | 589 | 565 |
| embench/st | 33.6 | 32.7 | 39.6 |
| embench/statemate | 273 | 267 | 338 |
| embench/ud | 430 | 460 | 480 |
| embench/wikisort | 59.6 | 92.6 | 212 |
| zlib/zbench | 1583 | 1934 | 1916 |
| chibicc/chibicc | 478 | 546 | 438 |
| micropython/micropython | 1978 | failed | 4051 |
| micropython/micropython-nothrow | 710 | 1350 | 1046 |
| xz/xzbench | 841 | 1036 | 1886 |
| zstd/zbench | 555 | 797 | 3555 |
| doom/doom | 878 | 1131 | 1012 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.21 | 1.21 |
| kernel/sieve | 1.44 | 0.98 |
| kernel/matmul | 1.09 | 1.04 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.16 | 1.15 |
| kernel/binary_trees | 0.80 | 0.80 |
| coremark/coremark-2k-performance | 1.05 | 1.29 |
| embench/aha-mont64 | 1.04 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 8.22 | 1.42 |
| embench/edn | 0.85 | 1.46 |
| embench/huffbench | 1.26 | 1.23 |
| embench/matmult-int | 0.59 | 3.00 |
| embench/minver | 0.99 | 1.36 |
| embench/nbody | 1.01 | 1.32 |
| embench/nettle-aes | 1.39 | 1.47 |
| embench/nettle-sha256 | 1.18 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 2.23 | 2.07 |
| embench/qrduino | 1.22 | 1.25 |
| embench/sglib-combined | 1.27 | 1.48 |
| embench/slre | 1.28 | 1.22 |
| embench/st | 0.97 | 1.18 |
| embench/statemate | 0.98 | 1.24 |
| embench/ud | 1.07 | 1.12 |
| embench/wikisort | 1.55 | 3.56 |
| zlib/zbench | 1.22 | 1.21 |
| chibicc/chibicc | 1.14 | 0.92 |
| micropython/micropython |  | 2.05 |
| micropython/micropython-nothrow | 1.90 | 1.47 |
| xz/xzbench | 1.23 | 2.24 |
| zstd/zbench | 1.44 | 6.40 |
| doom/doom | 1.29 | 1.15 |
| **geometric mean** | **1.218** | **1.326** |
