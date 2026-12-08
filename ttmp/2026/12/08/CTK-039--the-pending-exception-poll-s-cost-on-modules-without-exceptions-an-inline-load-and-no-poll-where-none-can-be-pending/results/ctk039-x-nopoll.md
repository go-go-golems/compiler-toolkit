# Benchmarks: ctk039-x-nopoll

- **Run:** 2026-12-08 23:23 UTC, commit 7f56903+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 3.89 2.19 1.78 → 2.07 2.07 1.78.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3792–3797 MHz over the rounds; other reserved CPUs at most 1.7 % busy.
- **Tools:** .
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## host: median ms

| workload | clang | ours |
|---|---:|---:|
| coremark/coremark-2k-performance | 4224 | 4572 |
| embench/huffbench | 395 | 467 |
| embench/picojpeg | 350 | 701 |
| embench/wikisort | 56.0 | 69.2 |
| zlib/zbench | 1576 | 1914 |
| chibicc/chibicc | 479 | 462 |
| micropython/micropython-nothrow | 699 | 978 |

## host: time relative to clang (lower is faster)

| workload | ours |
|---|---:|
| coremark/coremark-2k-performance | 1.08 |
| embench/huffbench | 1.18 |
| embench/picojpeg | 2.00 |
| embench/wikisort | 1.24 |
| zlib/zbench | 1.21 |
| chibicc/chibicc | 0.97 |
| micropython/micropython-nothrow | 1.40 |
| **geometric mean** | **1.265** |
