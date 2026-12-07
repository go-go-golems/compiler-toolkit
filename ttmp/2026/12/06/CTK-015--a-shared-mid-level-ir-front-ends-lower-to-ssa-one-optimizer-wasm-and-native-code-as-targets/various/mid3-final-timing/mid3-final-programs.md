# Benchmarks: mid3-final-programs

- **Run:** 2026-12-07 04:30 UTC, commit 2150868; 2 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 4.38 4.29 9.62 → 7.51 5.34 9.57.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3791–3793 MHz over the rounds; other reserved CPUs at most 2.0 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ctkc |
|---|---:|---:|
| coremark/coremark-2k-performance | 4298 | 7796 |
| embench/aha-mont64 | 680 | 437 |
| embench/crc32 | 1113 | 1146 |
| embench/cubic | 35.0 | 200 |
| embench/edn | 482 | 909 |
| embench/huffbench | 392 | 767 |
| embench/matmult-int | 211 | 1208 |
| embench/minver | 79.1 | 133 |
| embench/nbody | 11.0 | 17.5 |
| embench/nettle-aes | 387 | 714 |
| embench/nettle-sha256 | 405 | 906 |
| embench/nsichneu | 361 | 699 |
| embench/picojpeg | 350 | 949 |
| embench/qrduino | 827~ | 1389 |
| embench/sglib-combined | 586 | 1080 |
| embench/slre | 456 | 840 |
| embench/st | 30.9 | 73.7 |
| embench/statemate | 269 | 409 |
| embench/ud | 427 | 606 |
| embench/wikisort | 56.7 | 659 |
| zlib/zbench | 1576 | 1951 |

## host: time relative to clang (lower is faster)

| workload | ctkc |
|---|---:|
| coremark/coremark-2k-performance | 1.81 |
| embench/aha-mont64 | 0.64 |
| embench/crc32 | 1.03 |
| embench/cubic | 5.71 |
| embench/edn | 1.89 |
| embench/huffbench | 1.96 |
| embench/matmult-int | 5.74 |
| embench/minver | 1.69 |
| embench/nbody | 1.59 |
| embench/nettle-aes | 1.85 |
| embench/nettle-sha256 | 2.24 |
| embench/nsichneu | 1.93 |
| embench/picojpeg | 2.71 |
| embench/qrduino | 1.68 |
| embench/sglib-combined | 1.84 |
| embench/slre | 1.84 |
| embench/st | 2.38 |
| embench/statemate | 1.52 |
| embench/ud | 1.42 |
| embench/wikisort | 11.62 |
| zlib/zbench | 1.24 |
| **geometric mean** | **2.051** |
