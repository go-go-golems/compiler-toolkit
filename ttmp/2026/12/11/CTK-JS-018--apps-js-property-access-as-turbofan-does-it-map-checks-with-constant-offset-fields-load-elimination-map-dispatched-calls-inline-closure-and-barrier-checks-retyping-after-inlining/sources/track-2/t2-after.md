# Benchmarks: t2-after

- **Run:** 2026-12-11 20:26 UTC, commit 423c0a6; 5 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 16.9 17.19 13.9 → 14.91 16.5 13.91.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3785–3791 MHz over the rounds; other reserved CPUs at most 1.3 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 79.7 | 139 |
| js/props | 318 | 6020 |
| js/sched | 299 | 4298 |
| js/nbody | 335 | 2764 |
| js/startup | 35.9~ | 3.54~ |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/closures | 43.1 | 136 |
| js/props | 284 | 6016 |
| js/sched | 263 | 4295 |
| js/nbody | 300 | 2761 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/closures | 3.15 |
| js/props | 21.16 |
| js/sched | 16.30 |
| js/nbody | 9.21 |
| **geometric mean (kernels)** | **10.001** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/closures | ours-pgo | 3847 | 3130 | 170 | 71 | 274 | 212 | 45 | 1904 | 1922 | 466 | 213 | 12339 | 518560 |
| js/props | ours-pgo | 4373 | 3687 | 177 | 110 | 253 | 179 | 38 | 1966 | 2023 | 497 | 235 | 13635 | 560168 |
| js/sched | ours-pgo | 5291 | 6670 | 349 | 194 | 480 | 458 | 65 | 4238 | 4184 | 1084 | 619 | 23813 | 991728 |
| js/nbody | ours-pgo | 5387 | 4586 | 287 | 147 | 360 | 284 | 45 | 2819 | 3776 | 768 | 325 | 18898 | 695856 |
| js/startup | ours-pgo | 3920 | 3108 | 183 | 110 | 480 | 207 | 47 | 1824 | 1788 | 467 | 254 | 12473 | 501632 |
