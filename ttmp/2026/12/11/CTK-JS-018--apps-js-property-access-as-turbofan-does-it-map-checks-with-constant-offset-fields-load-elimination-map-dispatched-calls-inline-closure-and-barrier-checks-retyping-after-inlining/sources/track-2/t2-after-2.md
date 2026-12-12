# Benchmarks: t2-after-2

- **Run:** 2026-12-11 21:01 UTC, commit 8c2a878; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 12.26 12.11 12.47 → 13.26 12.46 12.57.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3789–3793 MHz over the rounds; other reserved CPUs at most 0.7 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 74.8 | 138 |
| js/props | 316 | 6010 |
| js/sched | 294 | 3701 |
| js/nbody | 334 | 2745 |
| js/startup | 33.1~ | 3.50~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 42.1 | 134 |
| js/props | 284 | 6007 |
| js/sched | 262 | 3697 |
| js/nbody | 298 | 2742 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/closures | 3.19 |
| js/props | 21.18 |
| js/sched | 14.10 |
| js/nbody | 9.19 |
| **geometric mean (kernels)** | **9.675** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/closures | ours-pgo | 2753 | 2112 | 96 | 65 | 133 | 127 | 26 | 1374 | 1156 | 286 | 180 | 8351 | 518560 |
| js/props | ours-pgo | 2423 | 2243 | 138 | 72 | 171 | 95 | 17 | 986 | 1192 | 279 | 196 | 7845 | 560168 |
| js/sched | ours-pgo | 2647 | 3247 | 214 | 127 | 244 | 228 | 43 | 2237 | 2385 | 555 | 388 | 12405 | 991728 |
| js/nbody | ours-pgo | 4123 | 2580 | 167 | 96 | 216 | 154 | 30 | 1431 | 2212 | 475 | 332 | 11889 | 695856 |
| js/startup | ours-pgo | 3199 | 1803 | 178 | 197 | 143 | 122 | 31 | 1273 | 1115 | 304 | 188 | 8599 | 501632 |
