# Compile time: nozeros

2026-12-10T23:36:53.202Z, f (linux-x64), commit 80a7cd2+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 479351 → 433094 | 416502 | 284 | 322 | 4889 | 4605 | 18671 | 1140 | 605 | 142 | 349 | 320 | 33 | 3218 | 1058 | 12933 | 16559317 | 3206208 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 42 | 1.36 | 12932 |
| opt:simplify | 127 | 0.92 | 2891 |
| emit | 42 | 0.99 | 953 |
| opt:gvn | 63 | 0.87 | 715 |
| legalize-mid | 50 | 1.24 | 588 |
| vectorize-loops | 50 | 0.85 | 333 |
| unroll-loops | 50 | 0.90 | 306 |
| opt:licm | 51 | 0.80 | 260 |
| dce | 61 | 0.99 | 199 |
| opt:sr | 50 | 1.12 | 143 |
| fold-loads | 61 | 0.99 | 132 |
| hoist-v128-constants | 50 | 0.93 | 129 |
| opt:unswitch | 50 | 0.91 | 119 |
| opt:tre | 53 | 0.90 | 37 |

