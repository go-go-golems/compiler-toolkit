# Benchmarks: p4b-p2

- **Run:** 2026-12-07 13:17 UTC, commit 28efdc4; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 0.76 1.08 2.31 → 0.91 1.06 2.22.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3794–3797 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4211 | 5512 |
| embench/aha-mont64 | 679 | 399 |
| embench/crc32 | 1112 | 734 |
| embench/cubic | 34.4 | 97.5 |
| embench/edn | 481 | 715 |
| embench/huffbench | 391 | 484 |
| embench/matmult-int | 210 | 636 |
| embench/minver | 78.5 | 106 |
| embench/nbody | 10.8 | 15.4 |
| embench/nettle-aes | 387 | 572 |
| embench/nettle-sha256 | 404 | 457 |
| embench/nsichneu | 361 | 670 |
| embench/picojpeg | 348 | 732 |
| embench/qrduino | 883 | 1095 |
| embench/sglib-combined | 587 | 893 |
| embench/slre | 455 | 541 |
| embench/st | 30.7 | 36.4 |
| embench/statemate | 269 | 333 |
| embench/ud | 427 | 473 |
| embench/wikisort | 55.9 | 210 |
| zlib/zbench | 1579 | 1903 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.31 |
| embench/aha-mont64 | 0.59 |
| embench/crc32 | 0.66 |
| embench/cubic | 2.83 |
| embench/edn | 1.48 |
| embench/huffbench | 1.24 |
| embench/matmult-int | 3.03 |
| embench/minver | 1.35 |
| embench/nbody | 1.42 |
| embench/nettle-aes | 1.48 |
| embench/nettle-sha256 | 1.13 |
| embench/nsichneu | 1.86 |
| embench/picojpeg | 2.10 |
| embench/qrduino | 1.24 |
| embench/sglib-combined | 1.52 |
| embench/slre | 1.19 |
| embench/st | 1.19 |
| embench/statemate | 1.24 |
| embench/ud | 1.11 |
| embench/wikisort | 3.75 |
| zlib/zbench | 1.20 |
| **geometric mean** | **1.423** |
