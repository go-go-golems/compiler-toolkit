# Benchmarks: eh-base-9f3b7f5

- **Run:** 2026-12-08 19:37 UTC, commit 9f3b7f5; 5 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.3 2.04 2.94 → 1.1 1.12 1.51.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 678 | 808~ | 869 |
| kernel/sieve | 270 | 391 | 261 |
| kernel/matmul | 470 | 493 | 494 |
| kernel/nbody | 824 | 1065 | 995 |
| kernel/mandelbrot | 649 | 644 | 689 |
| kernel/fannkuch | 484 | 464 | 510 |
| kernel/sha256 | 488 | 573 | 551 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 556 | 538 | 575 |
| kernel/xorshift64 | 370 | 356 | 370 |
| kernel/jacobi2d | 503 | 592 | 575 |
| kernel/binary_trees | 740~ | 595~ | 595 |
| coremark/coremark-2k-performance | 4221~ | 4550 | 5431 |
| embench/aha-mont64 | 681 | 702 | 381 |
| embench/crc32 | 1114 | 1103 | 736 |
| embench/cubic | 36.3 | 307 | 52.9 |
| embench/edn | 482 | 411 | 707 |
| embench/huffbench | 393 | 467 | 485 |
| embench/matmult-int | 212 | 124 | 639 |
| embench/minver | 80.6 | 80.7 | 108 |
| embench/nbody | 12.7~ | 13.1~ | 17.3 |
| embench/nettle-aes | 389 | 538 | 572 |
| embench/nettle-sha256 | 405 | 480 | 530 |
| embench/nsichneu | 363 | 707 | 672 |
| embench/picojpeg | 350 | 702 | 724 |
| embench/qrduino | 874 | 1070 | 1077 |
| embench/sglib-combined | 583 | 715 | 869 |
| embench/slre | 469 | 567 | 564 |
| embench/st | 32.5 | 31.6 | 38.5 |
| embench/statemate | 272 | 268 | 338 |
| embench/ud | 428 | 456 | 480 |
| embench/wikisort | 57.7 | 69.0 | 211 |
| zlib/zbench | 1582 | 1915 | 1912 |
| chibicc/chibicc | 476 | 459 | 436 |
| micropython/micropython | 1985 | failed | 4054 |
| micropython/micropython-nothrow | 701 | 880 | 1026 |
| xz/xzbench | 836 | 1020 | 1880 |
| zstd/zbench | 554 | 783 | 3553 |
| doom/doom | 877 | 1084 | 1011 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.19 | 1.28 |
| kernel/sieve | 1.45 | 0.96 |
| kernel/matmul | 1.05 | 1.05 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 |
| kernel/fannkuch | 0.96 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.27 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.18 | 1.14 |
| kernel/binary_trees | 0.80 | 0.81 |
| coremark/coremark-2k-performance | 1.08 | 1.29 |
| embench/aha-mont64 | 1.03 | 0.56 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 8.47 | 1.46 |
| embench/edn | 0.85 | 1.47 |
| embench/huffbench | 1.19 | 1.23 |
| embench/matmult-int | 0.59 | 3.01 |
| embench/minver | 1.00 | 1.34 |
| embench/nbody | 1.03 | 1.36 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.18 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 2.00 | 2.07 |
| embench/qrduino | 1.22 | 1.23 |
| embench/sglib-combined | 1.23 | 1.49 |
| embench/slre | 1.21 | 1.20 |
| embench/st | 0.97 | 1.19 |
| embench/statemate | 0.99 | 1.24 |
| embench/ud | 1.06 | 1.12 |
| embench/wikisort | 1.19 | 3.65 |
| zlib/zbench | 1.21 | 1.21 |
| chibicc/chibicc | 0.96 | 0.92 |
| micropython/micropython |  | 2.04 |
| micropython/micropython-nothrow | 1.26 | 1.46 |
| xz/xzbench | 1.22 | 2.25 |
| zstd/zbench | 1.41 | 6.42 |
| doom/doom | 1.24 | 1.15 |
| **geometric mean** | **1.184** | **1.330** |
