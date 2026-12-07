# Benchmarks: libcdoom-programs-after

- **Run:** 2026-12-07 11:01 UTC, commit 2ac88e4; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 7.35 7.22 6.09 → 9.7 7.29 6.23.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3796 MHz over the rounds; other reserved CPUs at most 0.6 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| coremark/coremark-2k-performance | 4217 | 3425 | 4654 | 6590 |
| embench/aha-mont64 | 680 | 395 | 861 | 411 |
| embench/crc32 | 1113 | 1111 | 1102 | 1109 |
| embench/cubic | 35.2 | 35.5 | 311 | 50.3 |
| embench/edn | 480 | 681 | 569 | 713 |
| embench/huffbench | 392 | 501 | 469 | 578 |
| embench/matmult-int | 211 | 429 | 122 | 622 |
| embench/minver | 79.3 | 80.5 | 78.3 | 113 |
| embench/nbody | 11.1~ | 11.3 | 11.3 | 15.3 |
| embench/nettle-aes | 388 | 417 | 537 | 571 |
| embench/nettle-sha256 | 405 | 404 | 478 | 524 |
| embench/nsichneu | 361 | 667~ | 710 | 672 |
| embench/picojpeg | 351 | 546 | 699 | 746~ |
| embench/qrduino | 860 | 1025 | 1082 | 1305 |
| embench/sglib-combined | 589 | 647 | 721 | 896 |
| embench/slre | 451 | 397 | 590 | 563 |
| embench/st | 31.0 | 29.9 | 30.1 | 56.9 |
| embench/statemate | 270 | 300 | 265 | 362 |
| embench/ud | 427 | 398 | 454 | 503 |
| embench/wikisort | 56.9 | 102 | 67.7~ | 225 |
| zlib/zbench | 1577 | 1563 | 1928 | 1950 |
| doom/doom | 877 | 840 | 1050 | 1052 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| coremark/coremark-2k-performance | 0.81 | 1.10 | 1.56 |
| embench/aha-mont64 | 0.58 | 1.27 | 0.60 |
| embench/crc32 | 1.00 | 0.99 | 1.00 |
| embench/cubic | 1.01 | 8.82 | 1.43 |
| embench/edn | 1.42 | 1.19 | 1.49 |
| embench/huffbench | 1.28 | 1.20 | 1.47 |
| embench/matmult-int | 2.03 | 0.58 | 2.95 |
| embench/minver | 1.01 | 0.99 | 1.43 |
| embench/nbody | 1.02 | 1.02 | 1.38 |
| embench/nettle-aes | 1.08 | 1.39 | 1.47 |
| embench/nettle-sha256 | 1.00 | 1.18 | 1.29 |
| embench/nsichneu | 1.85 | 1.96 | 1.86 |
| embench/picojpeg | 1.55 | 1.99 | 2.12 |
| embench/qrduino | 1.19 | 1.26 | 1.52 |
| embench/sglib-combined | 1.10 | 1.22 | 1.52 |
| embench/slre | 0.88 | 1.31 | 1.25 |
| embench/st | 0.96 | 0.97 | 1.84 |
| embench/statemate | 1.11 | 0.98 | 1.34 |
| embench/ud | 0.93 | 1.06 | 1.18 |
| embench/wikisort | 1.79 | 1.19 | 3.96 |
| zlib/zbench | 0.99 | 1.22 | 1.24 |
| doom/doom | 0.96 | 1.20 | 1.20 |
| **geometric mean** | **1.114** | **1.280** | **1.489** |
