# Benchmarks: libcdoom-programs-main

- **Run:** 2026-12-07 10:41 UTC, commit 0e7a9fa; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 11.88 6.14 3.01 → 5.92 6.83 4.29.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3796 MHz over the rounds; other reserved CPUs at most 0.7 % busy.
- **Tools:** .
- **Checks:** **2 cell(s) failed**: embench/aha-mont64 ours host (build: lld: error: /home/manuel/ctk-uu/libcdoom-main/tools/bench/out/programs/embench/aha-mont64/ref-obj/0-mont64.o: undefined symbol: __multi3); embench/cubic ours host (build: lld: error: /home/manuel/ctk-uu/libcdoom-main/tools/bench/out/programs/embench/cubic/ref-obj/1-libcubic.o: undefined symbol: __extenddftf2).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| coremark/coremark-2k-performance | 4218 | 3398 | 4400 | 6931 |
| embench/aha-mont64 | 681 | 394 | failed | 415 |
| embench/crc32 | 1112 | 1111 | 1102 | 1109 |
| embench/cubic | 34.4 | 35.1 | failed | 98.2 |
| embench/edn | 480 | 679 | 568 | 712 |
| embench/huffbench | 393 | 500 | 485 | 586 |
| embench/matmult-int | 211 | 428 | 122 | 621 |
| embench/minver | 78.7 | 79.7 | 78.3 | 109 |
| embench/nbody | 10.7~ | 10.7 | 11.0 | 14.9 |
| embench/nettle-aes | 387 | 417 | 537~ | 572 |
| embench/nettle-sha256 | 404 | 404 | 477 | 472 |
| embench/nsichneu | 361 | 665~ | 710 | 672 |
| embench/picojpeg | 350 | 548 | 709 | 741 |
| embench/qrduino | 857 | 1024 | 1100 | 1308 |
| embench/sglib-combined | 583 | 639 | 723~ | 889 |
| embench/slre | 446 | 397 | 595 | 567 |
| embench/st | 30.5 | 29.4 | 29.5 | 56.3 |
| embench/statemate | 270 | 299 | 265 | 349 |
| embench/ud | 427 | 398 | 454 | 492 |
| embench/wikisort | 56.1 | 102 | 64.7 | 226 |
| zlib/zbench | 1575 | 1559 | 1937 | 1863 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| coremark/coremark-2k-performance | 0.81 | 1.04 | 1.64 |
| embench/aha-mont64 | 0.58 |  | 0.61 |
| embench/crc32 | 1.00 | 0.99 | 1.00 |
| embench/cubic | 1.02 |  | 2.86 |
| embench/edn | 1.41 | 1.18 | 1.48 |
| embench/huffbench | 1.27 | 1.24 | 1.49 |
| embench/matmult-int | 2.03 | 0.58 | 2.95 |
| embench/minver | 1.01 | 0.99 | 1.39 |
| embench/nbody | 1.00 | 1.03 | 1.39 |
| embench/nettle-aes | 1.08 | 1.39 | 1.48 |
| embench/nettle-sha256 | 1.00 | 1.18 | 1.17 |
| embench/nsichneu | 1.84 | 1.97 | 1.86 |
| embench/picojpeg | 1.57 | 2.03 | 2.12 |
| embench/qrduino | 1.19 | 1.28 | 1.53 |
| embench/sglib-combined | 1.10 | 1.24 | 1.52 |
| embench/slre | 0.89 | 1.33 | 1.27 |
| embench/st | 0.96 | 0.97 | 1.85 |
| embench/statemate | 1.11 | 0.98 | 1.29 |
| embench/ud | 0.93 | 1.06 | 1.15 |
| embench/wikisort | 1.81 | 1.15 | 4.03 |
| zlib/zbench | 0.99 | 1.23 | 1.18 |
| **geometric mean** | **1.123** | **1.164** | **1.547** |
