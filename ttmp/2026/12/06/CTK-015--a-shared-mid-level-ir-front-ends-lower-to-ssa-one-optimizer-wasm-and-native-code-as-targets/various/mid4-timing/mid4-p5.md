# Benchmarks: mid4-p5

- **Run:** 2026-12-07 07:24 UTC, commit e3ab251; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 17.9 21.56 20.63 → 20.67 21.47 20.65.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3793 MHz over the rounds; other reserved CPUs at most 3.8 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4351 | 6935 |
| embench/aha-mont64 | 685 | 413 |
| embench/crc32 | 1113 | 1110 |
| embench/cubic | 35.8 | 98.9 |
| embench/edn | 481 | 714 |
| embench/huffbench | 391 | 582 |
| embench/matmult-int | 211 | 622 |
| embench/minver | 79.2 | 103 |
| embench/nbody | 11.7 | 15.5 |
| embench/nettle-aes | 387 | 572 |
| embench/nettle-sha256 | 405 | 472 |
| embench/nsichneu | 362 | 673 |
| embench/picojpeg | 352 | 741 |
| embench/qrduino | 869 | 1307 |
| embench/sglib-combined | 581 | 888 |
| embench/slre | 449 | 566 |
| embench/st | 32.6 | 57.5 |
| embench/statemate | 269 | 351 |
| embench/ud | 429 | 493 |
| embench/wikisort | 56.8 | 226 |
| zlib/zbench | 1630 | 1898 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.59 |
| embench/aha-mont64 | 0.60 |
| embench/crc32 | 1.00 |
| embench/cubic | 2.76 |
| embench/edn | 1.49 |
| embench/huffbench | 1.49 |
| embench/matmult-int | 2.94 |
| embench/minver | 1.30 |
| embench/nbody | 1.33 |
| embench/nettle-aes | 1.48 |
| embench/nettle-sha256 | 1.17 |
| embench/nsichneu | 1.86 |
| embench/picojpeg | 2.11 |
| embench/qrduino | 1.50 |
| embench/sglib-combined | 1.53 |
| embench/slre | 1.26 |
| embench/st | 1.77 |
| embench/statemate | 1.30 |
| embench/ud | 1.15 |
| embench/wikisort | 3.98 |
| zlib/zbench | 1.16 |
| **geometric mean** | **1.526** |
