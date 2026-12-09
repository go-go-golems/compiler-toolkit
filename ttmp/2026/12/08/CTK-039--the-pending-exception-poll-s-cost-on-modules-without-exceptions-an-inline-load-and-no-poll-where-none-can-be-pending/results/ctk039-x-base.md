# Benchmarks: ctk039-x-base

- **Run:** 2026-12-08 23:15 UTC, commit 9f3b7f5; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 2.54 2.82 1.81 → 1.37 2.36 1.74.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3796–3797 MHz over the rounds; other reserved CPUs at most 0.8 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours |
|---|---:|---:|
| coremark/coremark-2k-performance | 4218 | 4539 |
| embench/huffbench | 394 | 466 |
| embench/picojpeg | 350 | 698 |
| embench/wikisort | 55.7 | 67.1 |
| zlib/zbench | 1578 | 1914 |
| chibicc/chibicc | 469 | 453 |
| micropython/micropython-nothrow | 696 | 878 |

## host: time relative to clang (lower is faster)

| workload | ours |
|---|---:|
| coremark/coremark-2k-performance | 1.08 |
| embench/huffbench | 1.18 |
| embench/picojpeg | 1.99 |
| embench/wikisort | 1.21 |
| zlib/zbench | 1.21 |
| chibicc/chibicc | 0.97 |
| micropython/micropython-nothrow | 1.26 |
| **geometric mean** | **1.240** |
