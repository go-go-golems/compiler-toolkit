# Benchmarks: libc-programs-after

- **Run:** 2026-12-07 07:56 UTC, commit 03b571e; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.75 8.14 7.35 → 5.31 7.92 7.6.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3795 MHz over the rounds; other reserved CPUs at most 1.5 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| coremark/coremark-2k-performance | 4223 | 3432 | 4656 | 6217 |
| embench/aha-mont64 | 681 | 394~ | 859 | 858 |
| embench/crc32 | 1113~ | 1111 | 1101 | 1109 |
| embench/cubic | 34.2 | 34.8 | 310 | 50.1 |
| embench/edn | 480 | 679 | 568 | 721 |
| embench/huffbench | 393 | 497 | 469 | 511 |
| embench/matmult-int | 210 | 427 | 122 | 626 |
| embench/minver | 78.6 | 79.8 | 77.9 | 110 |
| embench/nbody | 10.5~ | 10.4 | 10.8 | 15.2 |
| embench/nettle-aes | 387 | 417 | 537 | 571 |
| embench/nettle-sha256 | 404 | 403 | 478 | 511~ |
| embench/nsichneu | 360 | 731~ | 709 | 586 |
| embench/picojpeg | 351 | 547 | 700 | 752 |
| embench/qrduino | 862 | 1018 | 1082 | 1269 |
| embench/sglib-combined | 584 | 645 | 722 | 888 |
| embench/slre | 457 | 396 | 591 | 568 |
| embench/st | 30.3 | 29.4 | 29.4 | 56.4 |
| embench/statemate | 270 | 299 | 265 | 569 |
| embench/ud | 427 | 399 | 455 | 516 |
| embench/wikisort | 55.4 | 101 | 66.3 | 657 |
| zlib/zbench | 1563 | 1556 | 1926 | 1883 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| coremark/coremark-2k-performance | 0.81 | 1.10 | 1.47 |
| embench/aha-mont64 | 0.58 | 1.26 | 1.26 |
| embench/crc32 | 1.00 | 0.99 | 1.00 |
| embench/cubic | 1.02 | 9.08 | 1.46 |
| embench/edn | 1.42 | 1.18 | 1.50 |
| embench/huffbench | 1.26 | 1.19 | 1.30 |
| embench/matmult-int | 2.03 | 0.58 | 2.98 |
| embench/minver | 1.01 | 0.99 | 1.40 |
| embench/nbody | 0.99 | 1.03 | 1.45 |
| embench/nettle-aes | 1.08 | 1.39 | 1.48 |
| embench/nettle-sha256 | 1.00 | 1.18 | 1.26 |
| embench/nsichneu | 2.03 | 1.97 | 1.63 |
| embench/picojpeg | 1.56 | 2.00 | 2.14 |
| embench/qrduino | 1.18 | 1.26 | 1.47 |
| embench/sglib-combined | 1.10 | 1.24 | 1.52 |
| embench/slre | 0.87 | 1.29 | 1.24 |
| embench/st | 0.97 | 0.97 | 1.86 |
| embench/statemate | 1.11 | 0.98 | 2.11 |
| embench/ud | 0.93 | 1.07 | 1.21 |
| embench/wikisort | 1.82 | 1.20 | 11.86 |
| zlib/zbench | 1.00 | 1.23 | 1.20 |
| **geometric mean** | **1.126** | **1.287** | **1.655** |
