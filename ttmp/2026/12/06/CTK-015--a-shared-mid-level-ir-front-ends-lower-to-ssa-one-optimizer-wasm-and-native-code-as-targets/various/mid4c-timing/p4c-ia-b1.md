# Benchmarks: p4c-ia-b1

- **Run:** 2026-12-07 21:09 UTC, commit cd43b1d; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.16 2.91 5.36 → 1.32 2.07 4.54.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** .
- **Checks:** **1 cell(s) failed**: micropython/micropython ours host (malformed section id).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours | ctkc |
|---|---:|---:|---:|
| coremark/coremark-2k-performance | 4223 | 4585 | 5387 |
| embench/aha-mont64 | 687 | 702 | 380 |
| embench/crc32 | 1116 | 1106 | 739 |
| embench/cubic | 39.6 | 312 | 55.4 |
| embench/edn | 485 | 572 | 717 |
| embench/huffbench | 395 | 465 | 491 |
| embench/matmult-int | 215 | 127 | 641 |
| embench/minver | 83.8 | 82.7 | 116 |
| embench/nbody | 15.6~ | 15.7~ | 20.0~ |
| embench/nettle-aes | 391 | 541 | 574 |
| embench/nettle-sha256 | 409 | 484 | 535 |
| embench/nsichneu | 365 | 710 | 675 |
| embench/picojpeg | 355 | 705 | 727~ |
| embench/qrduino | 878 | 1071 | 1084 |
| embench/sglib-combined | 588 | 716 | 876 |
| embench/slre | 453 | 571 | 568 |
| embench/st | 33.2 | 34.5~ | 39.0 |
| embench/statemate | 272 | 268 | 341 |
| embench/ud | 429 | 460 | 479 |
| embench/wikisort | 57.6 | 69.6 | 214 |
| zlib/zbench | 1582 | 1921 | 1892 |
| chibicc/chibicc | 481 | 470 | 438 |
| micropython/micropython | 1982 | failed | 3923 |
| micropython/micropython-nothrow | 703 | 910 | 1010 |
| xz/xzbench | 834 | 1037 | 1881 |
| zstd/zbench | 554 | 785 | 3694 |
| doom/doom | 876 | 1050 | 1006 |

## host: time relative to clang (lower is faster)

| workload | ours | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 1.09 | 1.28 |
| embench/aha-mont64 | 1.02 | 0.55 |
| embench/crc32 | 0.99 | 0.66 |
| embench/cubic | 7.90 | 1.40 |
| embench/edn | 1.18 | 1.48 |
| embench/huffbench | 1.18 | 1.24 |
| embench/matmult-int | 0.59 | 2.98 |
| embench/minver | 0.99 | 1.39 |
| embench/nbody | 1.01 | 1.29 |
| embench/nettle-aes | 1.38 | 1.47 |
| embench/nettle-sha256 | 1.18 | 1.31 |
| embench/nsichneu | 1.95 | 1.85 |
| embench/picojpeg | 1.98 | 2.05 |
| embench/qrduino | 1.22 | 1.23 |
| embench/sglib-combined | 1.22 | 1.49 |
| embench/slre | 1.26 | 1.25 |
| embench/st | 1.04 | 1.18 |
| embench/statemate | 0.98 | 1.25 |
| embench/ud | 1.07 | 1.12 |
| embench/wikisort | 1.21 | 3.71 |
| zlib/zbench | 1.21 | 1.20 |
| chibicc/chibicc | 0.98 | 0.91 |
| micropython/micropython |  | 1.98 |
| micropython/micropython-nothrow | 1.29 | 1.44 |
| xz/xzbench | 1.24 | 2.26 |
| zstd/zbench | 1.42 | 6.67 |
| doom/doom | 1.20 | 1.15 |
| **geometric mean** | **1.254** | **1.473** |
