# Benchmarks: ctk039-x-main

- **Run:** 2026-12-08 23:19 UTC, commit 7f56903+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.67 2 1.69 → 1.21 1.76 1.63.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.5 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours |
|---|---:|---:|
| coremark/coremark-2k-performance | 4219 | 4422 |
| embench/huffbench | 395 | 490 |
| embench/picojpeg | 349 | 780 |
| embench/wikisort | 56.0 | 90.0 |
| zlib/zbench | 1585 | 1929 |
| chibicc/chibicc | 470 | 546 |
| micropython/micropython-nothrow | 701 | 1469 |

## host: time relative to clang (lower is faster)

| workload | ours |
|---|---:|
| coremark/coremark-2k-performance | 1.05 |
| embench/huffbench | 1.24 |
| embench/picojpeg | 2.24 |
| embench/wikisort | 1.61 |
| zlib/zbench | 1.22 |
| chibicc/chibicc | 1.16 |
| micropython/micropython-nothrow | 2.10 |
| **geometric mean** | **1.456** |
