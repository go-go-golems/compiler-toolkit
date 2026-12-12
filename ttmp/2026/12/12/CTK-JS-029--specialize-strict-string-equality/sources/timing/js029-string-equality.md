# Benchmarks: js029-string-equality

- **Run:** 2026-12-12 18:08 UTC, commit 7a4b46f; 3 round(s).
- **Machine:** uu, AMD Ryzen 9 3950X 16-Core Processor (x64), 32 threads, 63 GiB; Ubuntu 22.04.4 LTS, kernel 6.5.0-41-generic; governor schedutil; load 1.27 0.35 0.18 → 1.24 0.36 0.19.
- **Timing:** tools/uu/timed.sh, CPU 15; clock 3795–3796 MHz over the rounds; other reserved CPUs at most 0.0 % busy.
- **Tools:** node22 v22.23.5 (V8 12.4.254.21).
- **Checks:** every cell's result equals its expected one.

`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.

## JS: wall time of a process, median ms (startup included)

| workload | node | ours-pgo |
|---|---:|---:|
| js/startup | 27.7 | 3.02 |
| js/react-ssr | 355 | 1426 |

## JS: run time, median ms (the time inside the process, or the native build's wall time, less the same of the build's js/startup; `*` scaled from a smaller n)

| workload | node | ours-pgo |
|---|---:|---:|
| js/react-ssr | 320 | 1423 |

## JS: run time relative to node (lower is faster)

| workload | ours-pgo |
|---|---:|
| js/react-ssr | 4.45 |
| **geometric mean (programs)** | **4.452** |

## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)

| workload | build | compileWhole | optimizeMid | legalize | hoist | vectorize | unroll | retdup | select | allocate | emit | cc | total | bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| js/startup | ours-pgo | 1527 | 1186 | 55 | 38 | 89 | 74 | 12 | 615 | 666 | 185 | 150 | 4620 | 501712 |
| js/react-ssr | ours-pgo | 6318 | 5584 | 609 | 173 | 392 | 408 | 40 | 3927 | 13480 | 1048 | 1222 | 33368 | 2896904 |
