# Benchmarks: p4cr-p1

- **Run:** 2026-12-07 20:28 UTC, commit d028039; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.39 1.65 2.86 → 1.14 1.49 2.68.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3797 MHz over the rounds; other reserved CPUs at most 1.3 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4221 | 5511 |
| embench/aha-mont64 | 683 | 383 |
| embench/crc32 | 1115 | 737 |
| embench/cubic | 38.9 | 53.7 |
| embench/edn | 484 | 715 |
| embench/huffbench | 395 | 488 |
| embench/matmult-int | 214 | 639 |
| embench/minver | 82.4 | 120~ |
| embench/nbody | 14.1 | 19.0 |
| embench/nettle-aes | 390 | 573 |
| embench/nettle-sha256 | 407 | 531 |
| embench/nsichneu | 364 | 673 |
| embench/picojpeg | 355 | 733 |
| embench/qrduino | 874 | 1080 |
| embench/sglib-combined | 588 | 872 |
| embench/slre | 473 | 563 |
| embench/st | 34.3 | 39.7 |
| embench/statemate | 273 | 340 |
| embench/ud | 429 | 480 |
| embench/wikisort | 58.8 | 212 |
| zlib/zbench | 1578 | 1906 |
| chibicc/chibicc | 483 | 442 |
| micropython/micropython | 1978 | 4065 |
| micropython/micropython-nothrow | 703 | 1052 |
| xz/xzbench | 839 | 1903 |
| zstd/zbench | 556 | 3735 |
| doom/doom | 878 | 1005 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.31 |
| embench/aha-mont64 | 0.56 |
| embench/crc32 | 0.66 |
| embench/cubic | 1.38 |
| embench/edn | 1.48 |
| embench/huffbench | 1.24 |
| embench/matmult-int | 2.99 |
| embench/minver | 1.46 |
| embench/nbody | 1.34 |
| embench/nettle-aes | 1.47 |
| embench/nettle-sha256 | 1.30 |
| embench/nsichneu | 1.85 |
| embench/picojpeg | 2.07 |
| embench/qrduino | 1.24 |
| embench/sglib-combined | 1.48 |
| embench/slre | 1.19 |
| embench/st | 1.16 |
| embench/statemate | 1.24 |
| embench/ud | 1.12 |
| embench/wikisort | 3.62 |
| zlib/zbench | 1.21 |
| chibicc/chibicc | 0.92 |
| micropython/micropython | 2.06 |
| micropython/micropython-nothrow | 1.50 |
| xz/xzbench | 2.27 |
| zstd/zbench | 6.72 |
| doom/doom | 1.15 |
| **geometric mean** | **1.480** |
