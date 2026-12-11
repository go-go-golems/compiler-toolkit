# Benchmarks: js017a-c-after

- **Run:** 2026-12-11 16:08 UTC, commit caa030a+; 3 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.99 10.57 10.08 → 8.35 9.58 10.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3793–3796 MHz over the rounds; other reserved CPUs at most 2.8 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 688 | 766 | 855 |
| kernel/sieve | 262~ | 381 | 270 |
| kernel/matmul | 469 | 498 | 538 |
| kernel/nbody | 825 | 1066 | 994 |
| kernel/mandelbrot | 649 | 645 | 685 |
| kernel/fannkuch | 485 | 462 | 509 |
| kernel/sha256 | 488 | 573 | 552 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 558 | 542 | 575 |
| kernel/xorshift64 | 370 | 357 | 370 |
| kernel/jacobi2d | 507 | 591 | 578 |
| kernel/binary_trees | 742 | 580~ | 596~ |
| coremark/coremark-2k-performance | 4391~ | 4557 | 5768 |
| embench/aha-mont64 | 685 | 702 | 380 |
| embench/crc32 | 1117 | 1106 | 739 |
| embench/cubic | 39.0 | 306 | 54.7 |
| embench/edn | 484 | 414 | 710 |
| embench/huffbench | 399 | 471 | 486 |
| embench/matmult-int | 215 | 127 | 644 |
| embench/minver | 85.0 | 82.8 | 113 |
| embench/nbody | 15.6 | 15.5 | 19.6 |
| embench/nettle-aes | 391 | 541 | 575 |
| embench/nettle-sha256 | 410 | 510 | 535 |
| embench/nsichneu | 366 | 711 | 676 |
| embench/picojpeg | 357~ | 705 | 728 |
| embench/qrduino | 878 | 1063 | 1079 |
| embench/sglib-combined | 591 | 718 | 842 |
| embench/slre | 458 | 572 | 564 |
| embench/st | 36.6 | 34.1~ | 37.8 |
| embench/statemate | 275 | 270 | 342 |
| embench/ud | 431 | 458 | 475 |
| embench/wikisort | 61.0 | 72.1 | 216 |
| zlib/zbench | 1583 | 1911 | 1870 |
| chibicc/chibicc | 542~ | 507~ | 499~ |
| micropython/micropython | 1981 | 6348 | 4103 |
| micropython/micropython-nothrow | 719 | 932 | 922 |
| xz/xzbench | 834 | 1035 | 1900 |
| zstd/zbench | 562 | 789 | 3551 |
| doom/doom | 883 | 1100 | 1016 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.11 | 1.24 |
| kernel/sieve | 1.45 | 1.03 |
| kernel/matmul | 1.06 | 1.15 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.05 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.26 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.17 | 1.14 |
| kernel/binary_trees | 0.78 | 0.80 |
| coremark/coremark-2k-performance | 1.04 | 1.31 |
| embench/aha-mont64 | 1.02 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 7.86 | 1.40 |
| embench/edn | 0.85 | 1.47 |
| embench/huffbench | 1.18 | 1.22 |
| embench/matmult-int | 0.59 | 2.99 |
| embench/minver | 0.97 | 1.33 |
| embench/nbody | 1.00 | 1.26 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.24 | 1.30 |
| embench/nsichneu | 1.94 | 1.85 |
| embench/picojpeg | 1.98 | 2.04 |
| embench/qrduino | 1.21 | 1.23 |
| embench/sglib-combined | 1.21 | 1.42 |
| embench/slre | 1.25 | 1.23 |
| embench/st | 0.93 | 1.03 |
| embench/statemate | 0.98 | 1.24 |
| embench/ud | 1.06 | 1.10 |
| embench/wikisort | 1.18 | 3.54 |
| zlib/zbench | 1.21 | 1.18 |
| chibicc/chibicc | 0.94 | 0.92 |
| micropython/micropython | 3.20 | 2.07 |
| micropython/micropython-nothrow | 1.30 | 1.28 |
| xz/xzbench | 1.24 | 2.28 |
| zstd/zbench | 1.41 | 6.32 |
| doom/doom | 1.25 | 1.15 |
| **geometric mean** | **1.206** | **1.317** |
