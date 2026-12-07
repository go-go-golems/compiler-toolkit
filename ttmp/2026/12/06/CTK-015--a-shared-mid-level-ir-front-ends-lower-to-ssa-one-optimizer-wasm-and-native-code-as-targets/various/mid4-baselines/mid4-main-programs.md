# Benchmarks: mid4-main-programs

- **Run:** 2026-12-07 05:09 UTC, commit 6ebc821; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 12.14 12.6 10.28 → 11.84 12.44 10.4.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3795 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4227 | 6849 |
| embench/aha-mont64 | 681 | 498 |
| embench/crc32 | 1113 | 1141 |
| embench/cubic | 34.6 | 191 |
| embench/edn | 482 | 818 |
| embench/huffbench | 391 | 732 |
| embench/matmult-int | 211 | 612 |
| embench/minver | 78.8 | 104 |
| embench/nbody | 11.1 | 15.5 |
| embench/nettle-aes | 387 | 611 |
| embench/nettle-sha256 | 404 | 549 |
| embench/nsichneu | 361 | 1749 |
| embench/picojpeg | 348 | 920 |
| embench/qrduino | 857 | 1587 |
| embench/sglib-combined | 583 | 1091 |
| embench/slre | 462 | 759 |
| embench/st | 31.2 | 57.6 |
| embench/statemate | 270 | 427 |
| embench/ud | 427 | 468 |
| embench/wikisort | 55.4 | 665 |
| zlib/zbench | 1608 | 2157 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.62 |
| embench/aha-mont64 | 0.73 |
| embench/crc32 | 1.03 |
| embench/cubic | 5.51 |
| embench/edn | 1.70 |
| embench/huffbench | 1.87 |
| embench/matmult-int | 2.91 |
| embench/minver | 1.32 |
| embench/nbody | 1.39 |
| embench/nettle-aes | 1.58 |
| embench/nettle-sha256 | 1.36 |
| embench/nsichneu | 4.84 |
| embench/picojpeg | 2.64 |
| embench/qrduino | 1.85 |
| embench/sglib-combined | 1.87 |
| embench/slre | 1.65 |
| embench/st | 1.85 |
| embench/statemate | 1.58 |
| embench/ud | 1.10 |
| embench/wikisort | 12.01 |
| zlib/zbench | 1.34 |
| **geometric mean** | **1.922** |
