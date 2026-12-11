# Compile time: base

2026-12-10T23:36:05.801Z, f (linux-x64), commit 80a7cd2, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 534750 → 487173 | 463406 | 295 | 341 | 4779 | 5020 | 23236 | 1615 | 876 | 187 | 653 | 661 | 45 | 3813 | 1249 | 15738 | 19253799 | 3886144 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 48 | 1.40 | 15737 |
| opt:simplify | 139 | 0.85 | 3066 |
| emit | 48 | 1.06 | 1100 |
| legalize-mid | 55 | 1.33 | 861 |
| opt:gvn | 70 | 0.89 | 723 |
| unroll-loops | 55 | 0.81 | 634 |
| vectorize-loops | 55 | 0.94 | 629 |
| opt:licm | 56 | 0.84 | 256 |
| dce | 62 | 1.00 | 171 |
| hoist-v128-constants | 55 | 0.88 | 170 |
| opt:sr | 55 | 1.09 | 147 |
| fold-loads | 62 | 0.88 | 128 |
| opt:unswitch | 55 | 0.86 | 110 |
| opt:tre | 59 | 0.87 | 48 |

