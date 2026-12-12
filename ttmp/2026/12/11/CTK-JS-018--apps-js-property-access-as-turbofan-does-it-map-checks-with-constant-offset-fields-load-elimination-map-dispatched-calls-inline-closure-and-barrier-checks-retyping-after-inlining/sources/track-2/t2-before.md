# Benchmarks: t2-before

- **Run:** 2026-12-11 20:22 UTC, commit 874cfa6+; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 20.77 17.15 12.66 → 15.79 16.44 12.75.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3736–3791 MHz over the rounds; other reserved CPUs at most 14.6 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 79.6 | 131 |
| js/props | 327 | 5042~ |
| js/sched | 298 | 4136 |
| js/nbody | 337 | 3129 |
| js/startup | 31.1~ | 4.03~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 43.3 | 127 |
| js/props | 285 | 5038 |
| js/sched | 263 | 4132 |
| js/nbody | 300 | 3125 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/closures | 2.92 |
| js/props | 17.68 |
| js/sched | 15.73 |
| js/nbody | 10.42 |
| **geometric mean (kernels)** | **9.592** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/closures | ours-pgo | 4317 | 3627 | 167 | 68 | 228 | 210 | 52 | 2080 | 2071 | 518 | 234 | 13648 | 518632 |
| js/props | ours-pgo | 4906 | 3214 | 232 | 102 | 307 | 259 | 35 | 1954 | 2000 | 512 | 276 | 13883 | 560240 |
| js/sched | ours-pgo | 5406 | 6867 | 442 | 273 | 660 | 499 | 86 | 4530 | 5112 | 1202 | 755 | 26028 | 991800 |
| js/nbody | ours-pgo | 5683 | 4868 | 313 | 142 | 395 | 324 | 43 | 3193 | 3920 | 856 | 427 | 20288 | 700024 |
| js/startup | ours-pgo | 3969 | 2666 | 120 | 129 | 555 | 211 | 41 | 2278 | 1998 | 567 | 249 | 12891 | 501632 |
