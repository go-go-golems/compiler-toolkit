# Benchmarks: p4cr-p0

- **Run:** 2026-12-07 20:22 UTC, commit cd43b1d; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.26 1.67 3.36 → 2.08 1.78 3.23.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3796 MHz over the rounds; other reserved CPUs at most 0.6 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4230 | 5426 |
| embench/aha-mont64 | 688 | 382 |
| embench/crc32 | 1118 | 740 |
| embench/cubic | 41.7 | 56.3 |
| embench/edn | 485 | 719 |
| embench/huffbench | 401 | 494 |
| embench/matmult-int | 216 | 642 |
| embench/minver | 84.6 | 121 |
| embench/nbody | 16.4 | 20.7 |
| embench/nettle-aes | 392 | 576 |
| embench/nettle-sha256 | 410 | 536 |
| embench/nsichneu | 366 | 675 |
| embench/picojpeg | 359 | 730 |
| embench/qrduino | 838~ | 1080 |
| embench/sglib-combined | 588 | 865 |
| embench/slre | 455 | 568 |
| embench/st | 36.9 | 41.7 |
| embench/statemate | 275 | 343 |
| embench/ud | 432 | 480 |
| embench/wikisort | 61.5 | 214 |
| zlib/zbench | 1573 | 1885 |
| chibicc/chibicc | 487 | 443 |
| micropython/micropython | 1995 | 3929 |
| micropython/micropython-nothrow | 704 | 1024 |
| xz/xzbench | 832 | 1906 |
| zstd/zbench | 559 | 3692 |
| doom/doom | 881 | 1013 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.28 |
| embench/aha-mont64 | 0.56 |
| embench/crc32 | 0.66 |
| embench/cubic | 1.35 |
| embench/edn | 1.48 |
| embench/huffbench | 1.23 |
| embench/matmult-int | 2.98 |
| embench/minver | 1.43 |
| embench/nbody | 1.27 |
| embench/nettle-aes | 1.47 |
| embench/nettle-sha256 | 1.31 |
| embench/nsichneu | 1.85 |
| embench/picojpeg | 2.03 |
| embench/qrduino | 1.29 |
| embench/sglib-combined | 1.47 |
| embench/slre | 1.25 |
| embench/st | 1.13 |
| embench/statemate | 1.25 |
| embench/ud | 1.11 |
| embench/wikisort | 3.48 |
| zlib/zbench | 1.20 |
| chibicc/chibicc | 0.91 |
| micropython/micropython | 1.97 |
| micropython/micropython-nothrow | 1.45 |
| xz/xzbench | 2.29 |
| zstd/zbench | 6.61 |
| doom/doom | 1.15 |
| **geometric mean** | **1.468** |
