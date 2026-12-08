# Benchmarks: p4c-p1

- **Run:** 2026-12-07 21:02 UTC, commit 5f8aebb; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.06 8.26 7.78 → 1.29 6.31 7.13.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.1 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4229 | 5501 |
| embench/aha-mont64 | 688 | 386 |
| embench/crc32 | 1117 | 739 |
| embench/cubic | 41.0 | 55.9 |
| embench/edn | 486 | 709 |
| embench/huffbench | 399 | 498 |
| embench/matmult-int | 216 | 642 |
| embench/minver | 83.4 | 118 |
| embench/nbody | 16.0 | 20.6 |
| embench/nettle-aes | 392 | 575 |
| embench/nettle-sha256 | 409 | 535 |
| embench/nsichneu | 367 | 675 |
| embench/picojpeg | 355 | 727 |
| embench/qrduino | 887 | 1085 |
| embench/sglib-combined | 596 | 870 |
| embench/slre | 451 | 566 |
| embench/st | 36.1 | 41.4 |
| embench/statemate | 275 | 363~ |
| embench/ud | 432 | 481 |
| embench/wikisort | 60.8 | 213 |
| zlib/zbench | 1583 | 1891 |
| chibicc/chibicc | 483 | 440 |
| micropython/micropython | 1980 | 4091 |
| micropython/micropython-nothrow | 707 | 1068 |
| xz/xzbench | 835 | 1883 |
| zstd/zbench | 558 | 3696 |
| doom/doom | 881 | 981 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.30 |
| embench/aha-mont64 | 0.56 |
| embench/crc32 | 0.66 |
| embench/cubic | 1.36 |
| embench/edn | 1.46 |
| embench/huffbench | 1.25 |
| embench/matmult-int | 2.97 |
| embench/minver | 1.42 |
| embench/nbody | 1.29 |
| embench/nettle-aes | 1.47 |
| embench/nettle-sha256 | 1.31 |
| embench/nsichneu | 1.84 |
| embench/picojpeg | 2.05 |
| embench/qrduino | 1.22 |
| embench/sglib-combined | 1.46 |
| embench/slre | 1.26 |
| embench/st | 1.15 |
| embench/statemate | 1.32 |
| embench/ud | 1.11 |
| embench/wikisort | 3.51 |
| zlib/zbench | 1.19 |
| chibicc/chibicc | 0.91 |
| micropython/micropython | 2.07 |
| micropython/micropython-nothrow | 1.51 |
| xz/xzbench | 2.26 |
| zstd/zbench | 6.63 |
| doom/doom | 1.11 |
| **geometric mean** | **1.474** |
