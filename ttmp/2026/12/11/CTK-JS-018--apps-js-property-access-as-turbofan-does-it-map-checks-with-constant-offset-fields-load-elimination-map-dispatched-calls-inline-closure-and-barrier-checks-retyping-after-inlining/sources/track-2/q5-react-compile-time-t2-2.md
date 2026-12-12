# Compile time: compile-time

2026-12-11T20:44:22.007Z, f (linux-x64), commit 423c0a6, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 460031 → 426647 | 396697 | 765 | 910 | 13428 | 12637 | 54840 | 2734 | 1220 | 399 | 735 | 1117 | 150 | 378 | 10967 | 2975 | 36869 | 15567189 | 3017792 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.56 | 36864 |
| opt:simplify | 123 | 0.91 | 7538 |
| emit | 37 | 1.11 | 2711 |
| opt:gvn | 62 | 0.93 | 1860 |
| legalize-mid | 48 | 1.26 | 1190 |
| unroll-loops | 48 | 0.94 | 1081 |
| opt:licm | 49 | 0.97 | 781 |
| vectorize-loops | 48 | 0.94 | 709 |
| opt:sr | 48 | 1.36 | 510 |
| dce | 58 | 1.00 | 395 |
| hoist-v128-constants | 48 | 0.98 | 367 |
| split-branches | 48 | 0.96 | 344 |
| opt:unswitch | 48 | 1.03 | 330 |
| fold-loads | 59 | 0.86 | 224 |
| opt:tre | 54 | 1.03 | 121 |
| opt:idiom | 48 | -0.00 | 1 |

