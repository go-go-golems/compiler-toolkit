# Benchmarks: p4c-p2

- **Run:** 2026-12-07 21:53 UTC, commit 9a08beb; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.54 7.81 8.43 → 1.14 5.97 7.7.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3796 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4222 | 5446 |
| embench/aha-mont64 | 685 | 381 |
| embench/crc32 | 1117 | 740 |
| embench/cubic | 40.7 | 55.5 |
| embench/edn | 485 | 706 |
| embench/huffbench | 397 | 493 |
| embench/matmult-int | 216 | 641 |
| embench/minver | 83.1 | 118 |
| embench/nbody | 15.7 | 20.0 |
| embench/nettle-aes | 391 | 575 |
| embench/nettle-sha256 | 440 | 532 |
| embench/nsichneu | 366 | 675 |
| embench/picojpeg | 355 | 727 |
| embench/qrduino | 872 | 1083 |
| embench/sglib-combined | 587 | 868 |
| embench/slre | 450 | 567 |
| embench/st | 35.6 | 40.9 |
| embench/statemate | 275 | 340 |
| embench/ud | 431 | 482 |
| embench/wikisort | 59.9 | 213 |
| zlib/zbench | 1582 | 1889 |
| chibicc/chibicc | 477 | 436 |
| micropython/micropython | 1994 | 4087 |
| micropython/micropython-nothrow | 705 | 1043 |
| xz/xzbench | 842 | 1882 |
| zstd/zbench | 557 | 3709 |
| doom/doom | 879 | 1043~ |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.29 |
| embench/aha-mont64 | 0.56 |
| embench/crc32 | 0.66 |
| embench/cubic | 1.37 |
| embench/edn | 1.46 |
| embench/huffbench | 1.24 |
| embench/matmult-int | 2.97 |
| embench/minver | 1.42 |
| embench/nbody | 1.27 |
| embench/nettle-aes | 1.47 |
| embench/nettle-sha256 | 1.21 |
| embench/nsichneu | 1.84 |
| embench/picojpeg | 2.05 |
| embench/qrduino | 1.24 |
| embench/sglib-combined | 1.48 |
| embench/slre | 1.26 |
| embench/st | 1.15 |
| embench/statemate | 1.24 |
| embench/ud | 1.12 |
| embench/wikisort | 3.56 |
| zlib/zbench | 1.19 |
| chibicc/chibicc | 0.91 |
| micropython/micropython | 2.05 |
| micropython/micropython-nothrow | 1.48 |
| xz/xzbench | 2.23 |
| zstd/zbench | 6.66 |
| doom/doom | 1.19 |
| **geometric mean** | **1.469** |
