# Compile time: compile-time

2026-12-11T20:39:08.062Z, f (linux-x64), commit 874cfa6, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 460031 → 415433 | 392884 | 1006 | 1847 | 18428 | 16082 | 65753 | 3592 | 1854 | 459 | 1110 | 1132 | 117 | 395 | 11592 | 3660 | 45388 | 15379860 | 2985024 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.54 | 45385 |
| opt:simplify | 123 | 0.84 | 9895 |
| emit | 37 | 1.11 | 3279 |
| opt:gvn | 62 | 0.84 | 2256 |
| legalize-mid | 48 | 1.24 | 1811 |
| unroll-loops | 48 | 0.88 | 1079 |
| vectorize-loops | 48 | 0.86 | 1074 |
| opt:licm | 49 | 0.90 | 793 |
| dce | 58 | 1.05 | 555 |
| opt:sr | 48 | 1.32 | 541 |
| hoist-v128-constants | 48 | 0.93 | 386 |
| opt:unswitch | 48 | 0.93 | 366 |
| split-branches | 48 | 0.98 | 359 |
| fold-loads | 59 | 0.99 | 357 |
| opt:tre | 54 | 0.86 | 176 |
| opt:idiom | 48 | -0.00 | 5 |

