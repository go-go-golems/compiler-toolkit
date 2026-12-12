# Benchmarks: js025-stack

- **Run:** 2026-12-12 04:58 UTC, commit 0821e16; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 16.67 15.57 16.81 → 15.66 15.41 16.73.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3770–3794 MHz over the rounds; other reserved CPUs at most 62.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 35.5~ | 3.71~ |
| js/picomatch-many | 497 | 5460 |
| js/semver-many | 686~ | 4820~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/picomatch-many | 457 | 5457 |
| js/semver-many | 650 | 4817 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/picomatch-many | 11.93 |
| js/semver-many | 7.41 |
| **geometric mean (programs)** | **9.401** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 3342 | 1984 | 88 | 82 | 161 | 151 | 35 | 1511 | 1253 | 353 | 191 | 9211 | 501712 |
| js/picomatch-many | ours-pgo | 10424 | 9860 | 835 | 274 | 773 | 559 | 69 | 7513 | 17252 | 1746 | 1360 | 50911 | 2390264 |
| js/semver-many | ours-pgo | 15151 | 12408 | 1290 | 358 | 779 | 761 | 57 | 7412 | 33165 | 2673 | 2170 | 76540 | 3705584 |
