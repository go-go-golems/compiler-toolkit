# Benchmarks: mid4-p1

- **Run:** 2026-12-07 06:14 UTC, commit 1f2ac98; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.94 9.03 6.54 → 12.43 9.74 6.96.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3794 MHz over the rounds; other reserved CPUs at most 1.4 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4333 | 6257 |
| embench/aha-mont64 | 683 | 840 |
| embench/crc32 | 1114 | 1111 |
| embench/cubic | 35.5 | 160 |
| embench/edn | 480 | 722 |
| embench/huffbench | 394 | 488 |
| embench/matmult-int | 211 | 625 |
| embench/minver | 79.2 | 111 |
| embench/nbody | 11.0 | 16.3~ |
| embench/nettle-aes | 387 | 573 |
| embench/nettle-sha256 | 405 | 448 |
| embench/nsichneu | 362 | 580 |
| embench/picojpeg | 350 | 763 |
| embench/qrduino | 858 | 1282 |
| embench/sglib-combined | 584 | 897 |
| embench/slre | 450 | 600 |
| embench/st | 31.2 | 56.6 |
| embench/statemate | 270 | 546 |
| embench/ud | 429 | 507 |
| embench/wikisort | 56.2 | 656 |
| zlib/zbench | 1565 | 1868 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.44 |
| embench/aha-mont64 | 1.23 |
| embench/crc32 | 1.00 |
| embench/cubic | 4.52 |
| embench/edn | 1.50 |
| embench/huffbench | 1.24 |
| embench/matmult-int | 2.97 |
| embench/minver | 1.40 |
| embench/nbody | 1.48 |
| embench/nettle-aes | 1.48 |
| embench/nettle-sha256 | 1.11 |
| embench/nsichneu | 1.60 |
| embench/picojpeg | 2.18 |
| embench/qrduino | 1.50 |
| embench/sglib-combined | 1.54 |
| embench/slre | 1.33 |
| embench/st | 1.81 |
| embench/statemate | 2.02 |
| embench/ud | 1.18 |
| embench/wikisort | 11.68 |
| zlib/zbench | 1.19 |
| **geometric mean** | **1.728** |
