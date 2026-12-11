# Benchmarks: js017a-ab-after2

- **Run:** 2026-12-11 17:07 UTC, commit 4b15a13; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 9.82 9.77 9.9 → 10.87 10.03 9.98.
- **Timing:** tools/uu/timed.sh, CPU 11; clock 3787–3795 MHz over the rounds; other reserved CPUs at most 18.2 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 31.6 | 3.59~ |
| js/acorn-parse | 466 | 2199 |
| js/semver-many | 679 | 9989 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/acorn-parse | 424 | 2195 |
| js/semver-many | 643 | 9986 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/acorn-parse | 5.18 |
| js/semver-many | 15.54 |
| **geometric mean (programs)** | **8.974** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1945 | 2230 | 91 | 41 | 127 | 96 | 16 | 915 | 896 | 235 | 160 | 6753 | 509824 |
| js/acorn-parse | ours-pgo | 9601 | 10351 | 906 | 269 | 586 | 666 | 50 | 7007 | 20864 | 2269 | 1916 | 54486 | 4420704 |
| js/semver-many | ours-pgo | 8665 | 9340 | 1101 | 193 | 507 | 472 | 40 | 5433 | 36311 | 1988 | 2004 | 66054 | 4823464 |
