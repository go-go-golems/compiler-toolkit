# Benchmarks: p4b-p1

- **Run:** 2026-12-07 12:19 UTC, commit 72b826c; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 4.05 9.05 6.97 → 2.81 7.78 6.66.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3795 MHz over the rounds; other reserved CPUs at most 0.3 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4215 | 5786 |
| embench/aha-mont64 | 680 | 394 |
| embench/crc32 | 1112 | 734 |
| embench/cubic | 34.8 | 97.4 |
| embench/edn | 480 | 712 |
| embench/huffbench | 390 | 505 |
| embench/matmult-int | 210 | 630 |
| embench/minver | 78.7 | 102 |
| embench/nbody | 10.9 | 14.8 |
| embench/nettle-aes | 387 | 572 |
| embench/nettle-sha256 | 404 | 457 |
| embench/nsichneu | 361 | 671 |
| embench/picojpeg | 350 | 739 |
| embench/qrduino | 874 | 1087 |
| embench/sglib-combined | 586 | 853 |
| embench/slre | 454 | 536 |
| embench/st | 30.8 | 36.3 |
| embench/statemate | 270 | 333 |
| embench/ud | 427 | 477 |
| embench/wikisort | 55.7 | 209 |
| zlib/zbench | 1579 | 1896 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.37 |
| embench/aha-mont64 | 0.58 |
| embench/crc32 | 0.66 |
| embench/cubic | 2.80 |
| embench/edn | 1.48 |
| embench/huffbench | 1.30 |
| embench/matmult-int | 2.99 |
| embench/minver | 1.29 |
| embench/nbody | 1.36 |
| embench/nettle-aes | 1.48 |
| embench/nettle-sha256 | 1.13 |
| embench/nsichneu | 1.86 |
| embench/picojpeg | 2.11 |
| embench/qrduino | 1.24 |
| embench/sglib-combined | 1.46 |
| embench/slre | 1.18 |
| embench/st | 1.18 |
| embench/statemate | 1.24 |
| embench/ud | 1.12 |
| embench/wikisort | 3.76 |
| zlib/zbench | 1.20 |
| **geometric mean** | **1.418** |
