# Benchmarks: js025-regexp

- **Run:** 2026-12-12 04:34 UTC, commit c37616b; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 20.34 21.65 21.51 → 19.77 21.41 21.44.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3790–3794 MHz over the rounds; other reserved CPUs at most 27.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 40.6~ | 4.21~ |
| js/picomatch-many | 532 | 10511 |
| js/semver-many | 689 | 6695~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/picomatch-many | 489 | 10507 |
| js/semver-many | 652 | 6691 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/picomatch-many | 21.48 |
| js/semver-many | 10.26 |
| **geometric mean (programs)** | **14.847** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 4397 | 3018 | 142 | 117 | 269 | 192 | 39 | 2182 | 2011 | 490 | 224 | 13166 | 501712 |
| js/picomatch-many | ours-pgo | 21061 | 15130 | 1292 | 430 | 1169 | 1066 | 121 | 11130 | 29144 | 4586 | 1605 | 87137 | 2403152 |
| js/semver-many | ours-pgo | 22145 | 16458 | 1514 | 433 | 1229 | 1104 | 130 | 13218 | 43249 | 4864 | 2549 | 107390 | 3705888 |
