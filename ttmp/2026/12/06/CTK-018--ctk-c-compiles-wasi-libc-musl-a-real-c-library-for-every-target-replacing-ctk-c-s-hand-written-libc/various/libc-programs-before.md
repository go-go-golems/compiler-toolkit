# Benchmarks: libc-programs-before

- **Run:** 2026-12-07 07:47 UTC, commit b6ffacb; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 5.79 2.65 6.42 → 6.95 5.38 6.56.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3794 MHz over the rounds; other reserved CPUs at most 0.2 % busy.
- **Tools:** .
- **Checks:** **2 cell(s) failed**: embench/aha-mont64 ours host (build: lld: error: /home/manuel/ctk-uu/libc-before/tools/bench/out/programs/embench/aha-mont64/ref-obj/0-mont64.o: undefined symbol: __multi3); embench/cubic ours host (build: lld: error: /home/manuel/ctk-uu/libc-before/tools/bench/out/programs/embench/cubic/ref-obj/1-libcubic.o: undefined symbol: __extenddftf2).

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | gcc | ours | ctkc |
|---|---:|---:|---:|---:|
| coremark/coremark-2k-performance | 4224 | 3403 | 4432 | 6251 |
| embench/aha-mont64 | 680 | 395 | failed | 841 |
| embench/crc32 | 1112 | 1111 | 1102 | 1109 |
| embench/cubic | 34.5 | 35.0 | failed | 159 |
| embench/edn | 481 | 680~ | 568 | 721 |
| embench/huffbench | 393 | 498 | 481 | 485 |
| embench/matmult-int | 210 | 428 | 122 | 625 |
| embench/minver | 78.8 | 80.0 | 78.1 | 110 |
| embench/nbody | 10.6 | 10.4~ | 10.8 | 14.8 |
| embench/nettle-aes | 387 | 417 | 537 | 573 |
| embench/nettle-sha256 | 404 | 405 | 477 | 442 |
| embench/nsichneu | 361 | 672~ | 709 | 580 |
| embench/picojpeg | 350 | 545 | 708 | 764 |
| embench/qrduino | 868~ | 1028 | 1096 | 1279 |
| embench/sglib-combined | 583 | 644 | 710 | 895 |
| embench/slre | 449 | 396 | 588 | 596 |
| embench/st | 30.4 | 29.3 | 29.4 | 56.1 |
| embench/statemate | 270 | 299 | 266 | 546 |
| embench/ud | 427 | 399 | 454 | 507 |
| embench/wikisort | 55.3 | 102 | 64.9 | 655 |
| zlib/zbench | 1557 | 1564 | 1929 | 1861 |

## host: time relative to clang (lower is faster)

| workload | gcc | ours | ctkc |
|---|---:|---:|---:|
| coremark/coremark-2k-performance | 0.81 | 1.05 | 1.48 |
| embench/aha-mont64 | 0.58 |  | 1.24 |
| embench/crc32 | 1.00 | 0.99 | 1.00 |
| embench/cubic | 1.01 |  | 4.61 |
| embench/edn | 1.41 | 1.18 | 1.50 |
| embench/huffbench | 1.27 | 1.23 | 1.24 |
| embench/matmult-int | 2.03 | 0.58 | 2.97 |
| embench/minver | 1.02 | 0.99 | 1.39 |
| embench/nbody | 0.98 | 1.02 | 1.39 |
| embench/nettle-aes | 1.08 | 1.39 | 1.48 |
| embench/nettle-sha256 | 1.00 | 1.18 | 1.09 |
| embench/nsichneu | 1.86 | 1.97 | 1.61 |
| embench/picojpeg | 1.56 | 2.02 | 2.18 |
| embench/qrduino | 1.18 | 1.26 | 1.47 |
| embench/sglib-combined | 1.10 | 1.22 | 1.53 |
| embench/slre | 0.88 | 1.31 | 1.33 |
| embench/st | 0.96 | 0.97 | 1.85 |
| embench/statemate | 1.11 | 0.99 | 2.02 |
| embench/ud | 0.93 | 1.06 | 1.19 |
| embench/wikisort | 1.84 | 1.17 | 11.84 |
| zlib/zbench | 1.00 | 1.24 | 1.20 |
| **geometric mean** | **1.123** | **1.161** | **1.726** |
