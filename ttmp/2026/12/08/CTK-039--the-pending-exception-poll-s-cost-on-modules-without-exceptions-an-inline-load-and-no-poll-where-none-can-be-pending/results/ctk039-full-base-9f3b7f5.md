# Benchmarks: ctk039-full-base-9f3b7f5

- **Run:** 2026-12-09 00:30 UTC, commit 9f3b7f5; 5 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.83 1.58 2.5 → 2.24 2.45 1.97.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| kernel/fib | 682 | 773~ | 854 |
| kernel/sieve | 272 | 391 | 265 |
| kernel/matmul | 469 | 498 | 481 |
| kernel/nbody | 824 | 1065 | 995 |
| kernel/mandelbrot | 649 | 644 | 689 |
| kernel/fannkuch | 485 | 462 | 509 |
| kernel/sha256 | 489 | 573 | 551 |
| kernel/chacha20 | 563 | 712 | 731 |
| kernel/crc32 | 587 | 587 | 587 |
| kernel/quicksort | 557 | 541 | 575 |
| kernel/xorshift64 | 370 | 356 | 370 |
| kernel/jacobi2d | 501 | 594 | 573 |
| kernel/binary_trees | 740 | 595~ | 593~ |
| coremark/coremark-2k-performance | 4234~ | 4567 | 5502 |
| embench/aha-mont64 | 682 | 701 | 380 |
| embench/crc32 | 1115 | 1104 | 737 |
| embench/cubic | 37.2 | 307 | 53.0 |
| embench/edn | 483 | 412 | 708 |
| embench/huffbench | 393 | 465 | 486 |
| embench/matmult-int | 214 | 125 | 639 |
| embench/minver | 81.6 | 81.6 | 111 |
| embench/nbody | 13.6 | 13.8 | 18.2 |
| embench/nettle-aes | 390 | 539 | 573 |
| embench/nettle-sha256 | 407 | 481 | 533 |
| embench/nsichneu | 363 | 708 | 673 |
| embench/picojpeg | 353 | 703 | 726 |
| embench/qrduino | 880 | 1067 | 1076 |
| embench/sglib-combined | 591 | 717 | 873 |
| embench/slre | 450 | 565 | 564 |
| embench/st | 33.4 | 32.5 | 39.4 |
| embench/statemate | 273 | 268 | 339 |
| embench/ud | 430 | 456 | 480 |
| embench/wikisort | 58.6 | 70.5 | 213 |
| zlib/zbench | 1579 | 1913 | 1912 |
| chibicc/chibicc | 482 | 463 | 438 |
| micropython/micropython | 1985 | failed | 4050 |
| micropython/micropython-nothrow | 707 | 894 | 1031 |
| xz/xzbench | 821 | 1025 | 1885 |
| zstd/zbench | 555 | 786 | 3551 |
| doom/doom | 878 | 1086 | 1011 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| kernel/fib | 1.13 | 1.25 |
| kernel/sieve | 1.44 | 0.97 |
| kernel/matmul | 1.06 | 1.03 |
| kernel/nbody | 1.29 | 1.21 |
| kernel/mandelbrot | 0.99 | 1.06 |
| kernel/fannkuch | 0.95 | 1.05 |
| kernel/sha256 | 1.17 | 1.13 |
| kernel/chacha20 | 1.26 | 1.30 |
| kernel/crc32 | 1.00 | 1.00 |
| kernel/quicksort | 0.97 | 1.03 |
| kernel/xorshift64 | 0.96 | 1.00 |
| kernel/jacobi2d | 1.18 | 1.14 |
| kernel/binary_trees | 0.80 | 0.80 |
| coremark/coremark-2k-performance | 1.08 | 1.30 |
| embench/aha-mont64 | 1.03 | 0.56 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 8.25 | 1.43 |
| embench/edn | 0.85 | 1.46 |
| embench/huffbench | 1.18 | 1.24 |
| embench/matmult-int | 0.59 | 2.99 |
| embench/minver | 1.00 | 1.35 |
| embench/nbody | 1.02 | 1.34 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.18 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 1.99 | 2.05 |
| embench/qrduino | 1.21 | 1.22 |
| embench/sglib-combined | 1.21 | 1.48 |
| embench/slre | 1.25 | 1.25 |
| embench/st | 0.97 | 1.18 |
| embench/statemate | 0.98 | 1.24 |
| embench/ud | 1.06 | 1.12 |
| embench/wikisort | 1.20 | 3.63 |
| zlib/zbench | 1.21 | 1.21 |
| chibicc/chibicc | 0.96 | 0.91 |
| micropython/micropython |  | 2.04 |
| micropython/micropython-nothrow | 1.26 | 1.46 |
| xz/xzbench | 1.25 | 2.30 |
| zstd/zbench | 1.42 | 6.40 |
| doom/doom | 1.24 | 1.15 |
| **geometric mean** | **1.183** | **1.328** |
