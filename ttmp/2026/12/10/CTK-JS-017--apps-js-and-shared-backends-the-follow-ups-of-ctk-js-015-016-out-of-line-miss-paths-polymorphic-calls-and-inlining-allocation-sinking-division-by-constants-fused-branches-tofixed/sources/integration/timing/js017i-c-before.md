# Benchmarks: js017i-c-before

- **Run:** 2026-12-11 21:59 UTC, commit 80a7cd2; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10 10.25 11.33 → 10.73 10.03 10.38.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3796 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 705 | 821 | 868 |
| kernel/sieve | 262~ | 379 | 256 |
| kernel/matmul | 469 | 503 | 489 |
| kernel/nbody | 825 | 1065 | 993 |
| kernel/mandelbrot | 649 | 645 | 684 |
| kernel/fannkuch | 485 | 462 | 509 |
| kernel/sha256 | 488 | 573 | 552 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 575 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 510 | 599 | 584 |
| kernel/binary_trees | 741 | 597~ | 594 |
| coremark/coremark-2k-performance | 4447~ | 4580 | 5452 |
| embench/aha-mont64 | 687 | 703 | 383 |
| embench/crc32 | 1117 | 1106 | 740 |
| embench/cubic | 39.8 | 307 | 54.4 |
| embench/edn | 485 | 413 | 710 |
| embench/huffbench | 394 | 469 | 487 |
| embench/matmult-int | 215 | 127 | 643 |
| embench/minver | 83.8 | 83.0 | 112 |
| embench/nbody | 15.1 | 15.3 | 19.6 |
| embench/nettle-aes | 392 | 541 | 575 |
| embench/nettle-sha256 | 409 | 509 | 539 |
| embench/nsichneu | 366 | 710 | 675 |
| embench/picojpeg | 354 | 703 | 725 |
| embench/qrduino | 884 | 1070 | 1077 |
| embench/sglib-combined | 588 | 720 | 873 |
| embench/slre | 459 | 566 | 561 |
| embench/st | 35.1 | 33.9 | 41.2 |
| embench/statemate | 274 | 273 | 341 |
| embench/ud | 432 | 459 | 475 |
| embench/wikisort | 60.8 | 73.2 | 213 |
| zlib/zbench | 1566 | 1902 | 1898 |
| chibicc/chibicc | 561~ | 520~ | 481~ |
| micropython/micropython | 1976 | 6372 | 4059 |
| micropython/micropython-nothrow | 719 | 918 | 909 |
| xz/xzbench | 856 | 1056 | 1898 |
| zstd/zbench | 565 | 789 | 3559 |
| doom/doom | 885 | 1094 | 1016 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.16 | 1.23 |
| kernel/sieve | 1.45 | 0.98 |
| kernel/matmul | 1.07 | 1.04 |
| kernel/nbody | 1.29 | 1.20 |
| kernel/mandelbrot | 0.99 | 1.05 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.26 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.17 | 1.14 |
| kernel/binary_trees | 0.81 | 0.80 |
| coremark/coremark-2k-performance | 1.03 | 1.23 |
| embench/aha-mont64 | 1.02 | 0.56 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 7.70 | 1.37 |
| embench/edn | 0.85 | 1.46 |
| embench/huffbench | 1.19 | 1.23 |
| embench/matmult-int | 0.59 | 2.99 |
| embench/minver | 0.99 | 1.34 |
| embench/nbody | 1.02 | 1.30 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.25 | 1.32 |
| embench/nsichneu | 1.94 | 1.85 |
| embench/picojpeg | 1.99 | 2.05 |
| embench/qrduino | 1.21 | 1.22 |
| embench/sglib-combined | 1.22 | 1.48 |
| embench/slre | 1.23 | 1.22 |
| embench/st | 0.97 | 1.18 |
| embench/statemate | 1.00 | 1.24 |
| embench/ud | 1.06 | 1.10 |
| embench/wikisort | 1.20 | 3.50 |
| zlib/zbench | 1.21 | 1.21 |
| chibicc/chibicc | 0.93 | 0.86 |
| micropython/micropython | 3.22 | 2.05 |
| micropython/micropython-nothrow | 1.28 | 1.26 |
| xz/xzbench | 1.23 | 2.22 |
| zstd/zbench | 1.40 | 6.30 |
| doom/doom | 1.24 | 1.15 |
| **geometric mean** | **1.211** | **1.313** |
