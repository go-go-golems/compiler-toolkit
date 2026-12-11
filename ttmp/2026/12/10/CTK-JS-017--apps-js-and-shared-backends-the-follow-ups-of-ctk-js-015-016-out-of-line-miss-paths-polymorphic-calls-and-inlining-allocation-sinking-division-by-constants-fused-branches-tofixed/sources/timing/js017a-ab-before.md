# Benchmarks: js017a-ab-before

- **Run:** 2026-12-11 16:22 UTC, commit 3b0b671+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.22 10.04 10.16 → 8.64 9.66 10.02.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3793–3796 MHz over the rounds; other reserved CPUs at most 14.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 30.6~ | 3.27~ |
| js/acorn-parse | 441 | 2009 |
| js/semver-many | 675 | 9959 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/acorn-parse | 400 | 2006 |
| js/semver-many | 641 | 9956 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/acorn-parse | 5.01 |
| js/semver-many | 15.53 |
| **geometric mean (programs)** | **8.823** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1815 | 1453 | 99 | 37 | 106 | 87 | 13 | 832 | 756 | 189 | 172 | 5556 | 542592 |
| js/acorn-parse | ours-pgo | 8165 | 10534 | 1266 | 264 | 604 | 618 | 43 | 7435 | 17897 | 1876 | 2282 | 50983 | 5137504 |
| js/semver-many | ours-pgo | 6856 | 9145 | 1147 | 185 | 446 | 457 | 33 | 5017 | 30330 | 1947 | 2350 | 57911 | 5577128 |
