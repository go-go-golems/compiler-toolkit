# Compile time: compile-time

2026-12-11T20:42:49.683Z, f (linux-x64), commit 874cfa6, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.branches | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 460031 → 415433 | 392884 | 865 | 1229 | 16861 | 13421 | 54288 | 2781 | 1564 | 436 | 1117 | 1051 | 99 | 398 | 10913 | 3053 | 35617 | 15379860 | 2985024 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 37 | 1.48 | 35614 |
| opt:simplify | 123 | 0.87 | 7935 |
| emit | 37 | 1.08 | 2761 |
| opt:gvn | 62 | 0.82 | 2126 |
| legalize-mid | 48 | 1.30 | 1528 |
| vectorize-loops | 48 | 0.80 | 1079 |
| unroll-loops | 48 | 0.96 | 1013 |
| opt:licm | 49 | 0.80 | 808 |
| opt:sr | 48 | 1.28 | 541 |
| dce | 58 | 1.01 | 513 |
| hoist-v128-constants | 48 | 0.99 | 398 |
| fold-loads | 59 | 0.94 | 387 |
| opt:unswitch | 48 | 0.88 | 375 |
| split-branches | 48 | 0.98 | 357 |
| opt:tre | 54 | 0.96 | 148 |
| opt:idiom | 48 | -0.00 | 2 |

