# Compile time: compile-time

2026-12-11T20:41:12.164Z, f (linux-x64), commit 423c0a6, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 460031 → 426647 | 396697 | 1320 | 1803 | 21091 | 18026 | 67128 | 3067 | 2082 | 484 | 1589 | 1376 | 109 | 553 | 11251 | 3572 | 46075 | 15567189 | 3017792 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.51 | 46066 |
| opt:simplify | 123 | 0.93 | 10614 |
| emit | 37 | 1.07 | 3263 |
| opt:gvn | 62 | 0.89 | 2828 |
| legalize-mid | 48 | 1.23 | 2039 |
| vectorize-loops | 48 | 0.98 | 1513 |
| unroll-loops | 48 | 0.93 | 1331 |
| opt:licm | 49 | 0.91 | 1090 |
| opt:sr | 48 | 1.28 | 672 |
| opt:unswitch | 48 | 0.96 | 519 |
| dce | 58 | 0.96 | 507 |
| split-branches | 48 | 0.90 | 499 |
| fold-loads | 59 | 0.81 | 483 |
| hoist-v128-constants | 48 | 0.96 | 442 |
| opt:tre | 54 | 1.13 | 170 |
| opt:idiom | 48 | -0.00 | 1 |

