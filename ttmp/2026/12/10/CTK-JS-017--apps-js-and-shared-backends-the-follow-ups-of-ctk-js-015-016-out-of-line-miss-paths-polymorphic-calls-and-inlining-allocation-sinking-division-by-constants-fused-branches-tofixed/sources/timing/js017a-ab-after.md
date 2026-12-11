# Benchmarks: js017a-ab-after

- **Run:** 2026-12-11 16:25 UTC, commit b4b92b2+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 10.2 9.59 9.91 → 11.33 10.19 10.1.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3792–3795 MHz over the rounds; other reserved CPUs at most 23.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 31.1~ | 3.42~ |
| js/acorn-parse | 456~ | 2308 |
| js/semver-many | 674 | 11151 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/acorn-parse | 414 | 2304 |
| js/semver-many | 639 | 11148 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/acorn-parse | 5.57 |
| js/semver-many | 17.44 |
| **geometric mean (programs)** | **9.856** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 2121 | 1473 | 78 | 35 | 115 | 73 | 15 | 784 | 751 | 205 | 171 | 5820 | 509824 |
| js/acorn-parse | ours-pgo | 9396 | 10256 | 923 | 329 | 795 | 668 | 57 | 6740 | 16086 | 1825 | 1851 | 48926 | 4494432 |
| js/semver-many | ours-pgo | 7670 | 10446 | 1130 | 215 | 512 | 637 | 44 | 6743 | 29906 | 1880 | 2086 | 61268 | 4831656 |
