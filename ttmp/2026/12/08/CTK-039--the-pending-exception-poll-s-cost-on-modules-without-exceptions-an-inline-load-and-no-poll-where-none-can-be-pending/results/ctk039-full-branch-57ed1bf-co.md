# Benchmarks: ctk039-full-branch-57ed1bf-co

- **Run:** 2026-12-09 01:21 UTC, commit c8cef7d; 5 round(s), a kernel's sample being the median of 9 timed calls after 1 untimed.
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.75 1.81 1.77 → 1.52 1.3 1.45.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** clang Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); rust-lld Ubuntu LLD 18.1.8; node 24.18.0.
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours |
|---|---:|---:|
| kernel/fib | 679 | 773~ |
| kernel/sieve | 271 | 388 |
| kernel/matmul | 469 | 496 |
| kernel/nbody | 824 | 1065 |
| kernel/mandelbrot | 649 | 645 |
| kernel/fannkuch | 488 | 464 |
| kernel/sha256 | 488 | 573 |
| kernel/chacha20 | 563 | 711 |
| kernel/crc32 | 587 | 587 |
| kernel/quicksort | 557 | 538 |
| kernel/xorshift64 | 370 | 356 |
| kernel/jacobi2d | 501 | 592 |
| kernel/binary_trees | 745~ | 596 |
| coremark/coremark-2k-performance | 4227 | 4544 |
| embench/aha-mont64 | 683 | 699 |
| embench/crc32 | 1114 | 1103 |
| embench/cubic | 37.1 | 305 |
| embench/edn | 482 | 410 |
| embench/huffbench | 394 | 466 |
| embench/matmult-int | 212 | 124 |
| embench/minver | 80.9 | 80.7 |
| embench/nbody | 12.9 | 13.2 |
| embench/nettle-aes | 389 | 538 |
| embench/nettle-sha256 | 406 | 508 |
| embench/nsichneu | 363 | 707 |
| embench/picojpeg | 351 | 700 |
| embench/qrduino | 869 | 1066 |
| embench/sglib-combined | 591 | 715 |
| embench/slre | 448 | 568 |
| embench/st | 32.6 | 31.8 |
| embench/statemate | 272 | 269 |
| embench/ud | 429 | 455 |
| embench/wikisort | 57.7 | 68.8 |
| zlib/zbench | 1577 | 1916 |
| chibicc/chibicc | 483 | 469 |
| micropython/micropython | 1972 | 6350 |
| micropython/micropython-nothrow | 702 | 883 |
| xz/xzbench | 835 | 1025 |
| zstd/zbench | 588 | 785 |
| doom/doom | 877 | 1084 |

## host: time relative to clang (lower is faster)

| workload | ours |
|---|---:|
| kernel/fib | 1.14 |
| kernel/sieve | 1.43 |
| kernel/matmul | 1.06 |
| kernel/nbody | 1.29 |
| kernel/mandelbrot | 0.99 |
| kernel/fannkuch | 0.95 |
| kernel/sha256 | 1.17 |
| kernel/chacha20 | 1.26 |
| kernel/crc32 | 1.00 |
| kernel/quicksort | 0.96 |
| kernel/xorshift64 | 0.96 |
| kernel/jacobi2d | 1.18 |
| kernel/binary_trees | 0.80 |
| coremark/coremark-2k-performance | 1.08 |
| embench/aha-mont64 | 1.02 |
| embench/crc32 | 0.99 |
| embench/cubic | 8.23 |
| embench/edn | 0.85 |
| embench/huffbench | 1.18 |
| embench/matmult-int | 0.59 |
| embench/minver | 1.00 |
| embench/nbody | 1.02 |
| embench/nettle-aes | 1.38 |
| embench/nettle-sha256 | 1.25 |
| embench/nsichneu | 1.95 |
| embench/picojpeg | 1.99 |
| embench/qrduino | 1.23 |
| embench/sglib-combined | 1.21 |
| embench/slre | 1.27 |
| embench/st | 0.97 |
| embench/statemate | 0.99 |
| embench/ud | 1.06 |
| embench/wikisort | 1.19 |
| zlib/zbench | 1.21 |
| chibicc/chibicc | 0.97 |
| micropython/micropython | 3.22 |
| micropython/micropython-nothrow | 1.26 |
| xz/xzbench | 1.23 |
| zstd/zbench | 1.34 |
| doom/doom | 1.24 |
| **geometric mean** | **1.212** |
