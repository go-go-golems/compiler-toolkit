# Compile time: compile-time

2026-12-10T13:13:09.161Z, f (linux-x64), commit 60098f0+, node v24.18.0; slopes over functions of at least 1000 values

## Compile time per stage (ms)

| program | ics | mid values (whole → optimized) | machine values | capture | translate | compileWhole | optimizeMid | compileMid | cc | compileMid.legalize | compileMid.hoist | compileMid.vectorize | compileMid.unroll | compileMid.retdup | compileMid.select | compileMid.emit | compileMid.allocate | asm bytes | .so bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rung/react | on | 458529 → 420956 | 403120 | 294 | 318 | 7978 | 3717 | 45037 | 978 | 616 | 129 | 310 | 280 | 25 | 3684 | 896 | 39083 | 15371056 | 3098176 |
| rung/react | off | 303344 → 297537 | 294896 | 302 | 229 | 3183 | 2685 | 11032 | 938 | 508 | 85 | 176 | 175 | 24 | 1878 | 535 | 7643 | 10203820 | 1979368 |

## rung/react (inline caches on): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 43 | 1.76 | 39082 |
| opt:simplify | 121 | 0.88 | 2166 |
| emit | 43 | 0.99 | 791 |
| opt:gvn | 64 | 0.88 | 661 |
| legalize-mid | 50 | 1.29 | 595 |
| vectorize-loops | 50 | 0.85 | 295 |
| unroll-loops | 50 | 0.87 | 267 |
| opt:licm | 51 | 0.79 | 224 |
| dce | 55 | 0.99 | 163 |
| hoist-v128-constants | 50 | 0.91 | 117 |
| fold-loads | 55 | 0.90 | 115 |
| opt:sr | 50 | 1.03 | 111 |
| opt:unswitch | 50 | 0.85 | 98 |
| opt:tre | 52 | 0.92 | 34 |

## rung/react (inline caches off): slope of log(ms) on log(values) per pass, functions of at least 1000 values

| pass | functions | slope | total ms (all functions) |
|---|---:|---:|---:|
| allocate | 39 | 1.51 | 7642 |
| opt:simplify | 108 | 0.65 | 1518 |
| legalize-mid | 45 | 1.52 | 500 |
| emit | 39 | 0.86 | 445 |
| opt:gvn | 60 | 0.80 | 434 |
| vectorize-loops | 45 | 0.66 | 167 |
| unroll-loops | 45 | 0.68 | 166 |
| opt:licm | 46 | 0.58 | 137 |
| dce | 47 | 1.01 | 106 |
| hoist-v128-constants | 45 | 0.77 | 77 |
| fold-loads | 47 | 1.00 | 74 |
| opt:unswitch | 45 | 0.55 | 60 |
| opt:sr | 45 | 0.54 | 56 |
| opt:tre | 47 | 0.76 | 37 |

