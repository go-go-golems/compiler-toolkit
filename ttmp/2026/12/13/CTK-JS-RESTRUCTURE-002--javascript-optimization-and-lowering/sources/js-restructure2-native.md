# Benchmarks: js-restructure2-native

- **Run:** 2026-12-13 20:37 UTC, commit 694604c+; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 24.11 23.16 22.05 → 22.47 22.84 21.97.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3781–3794 MHz over the rounds; other reserved CPUs at most 91.9 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 42.7~ | 4.48~ |
| js/acorn-parse | 565 | 938 |
| js/react-ssr | 492~ | 1479~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/acorn-parse | 502 | 934 |
| js/react-ssr | 448 | 1474 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/acorn-parse | 1.86 |
| js/react-ssr | 3.29 |
| **geometric mean (programs)** | **2.475** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes | process peak KiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 5221 | 4126 | 240 | 91 | 805 | 248 | 51 | 2589 | 2183 | 696 | 483 | 16850 | 579064 | 820324 |
| js/acorn-parse | ours-pgo | 53482 | 58843 | 4510 | 1359 | 4609 | 6200 | 235 | 43111 | 127123 | 11880 | 5941 | 319108 | 6747808 | 7429048 |
| js/react-ssr | ours-pgo | 28063 | 28172 | 2128 | 897 | 2786 | 1825 | 112 | 19963 | 61493 | 5448 | 2423 | 153834 | 2979104 | 3837316 |
