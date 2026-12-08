# Benchmarks: p4c-p0

- **Run:** 2026-12-07 18:31 UTC, commit cd43b1d; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.77 5.53 6.37 → 7.11 6.17 6.5.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3794 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4232 | 5430 |
| embench/aha-mont64 | 691 | 387 |
| embench/crc32 | 1122 | 742 |
| embench/cubic | 42.7 | 56.7 |
| embench/edn | 485 | 720 |
| embench/huffbench | 401 | 500 |
| embench/matmult-int | 221 | 644 |
| embench/minver | 87.4 | 120 |
| embench/nbody | 16.0 | 20.5 |
| embench/nettle-aes | 392 | 580 |
| embench/nettle-sha256 | 410 | 543 |
| embench/nsichneu | 370 | 676 |
| embench/picojpeg | 358 | 730 |
| embench/qrduino | 887 | 1081 |
| embench/sglib-combined | 589 | 875 |
| embench/slre | 463 | 566 |
| embench/st | 37.2 | 41.6 |
| embench/statemate | 275 | 344 |
| embench/ud | 431 | 483 |
| embench/wikisort | 61.8 | 214 |
| zlib/zbench | 1571 | 1884 |
| chibicc/chibicc | 683 | 587 |
| micropython/micropython | 1990 | 3937 |
| micropython/micropython-nothrow | 733 | 1032 |
| xz/xzbench | 863 | 1935 |
| zstd/zbench | 581 | 3731 |
| doom/doom | 892 | 1027 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.28 |
| embench/aha-mont64 | 0.56 |
| embench/crc32 | 0.66 |
| embench/cubic | 1.33 |
| embench/edn | 1.48 |
| embench/huffbench | 1.25 |
| embench/matmult-int | 2.91 |
| embench/minver | 1.37 |
| embench/nbody | 1.28 |
| embench/nettle-aes | 1.48 |
| embench/nettle-sha256 | 1.32 |
| embench/nsichneu | 1.83 |
| embench/picojpeg | 2.04 |
| embench/qrduino | 1.22 |
| embench/sglib-combined | 1.49 |
| embench/slre | 1.22 |
| embench/st | 1.12 |
| embench/statemate | 1.25 |
| embench/ud | 1.12 |
| embench/wikisort | 3.46 |
| zlib/zbench | 1.20 |
| chibicc/chibicc | 0.86 |
| micropython/micropython | 1.98 |
| micropython/micropython-nothrow | 1.41 |
| xz/xzbench | 2.24 |
| zstd/zbench | 6.43 |
| doom/doom | 1.15 |
| **geometric mean** | **1.455** |
