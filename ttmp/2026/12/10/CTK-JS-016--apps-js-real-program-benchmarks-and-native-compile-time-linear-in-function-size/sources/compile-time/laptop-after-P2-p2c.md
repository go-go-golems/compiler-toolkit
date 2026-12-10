# Compile time: compile-time

2026-12-10T13:11:42.116Z, f (linux-x64), commit 60098f0, node v24.18.0; slopes over functions of at least 1000 values

## The synthetic function big (inline caches on): ms per pass on it, and each pass's slope over k

| k | values | opt:simplify | opt:tre | opt:gvn | opt:licm | opt:unswitch | legalize-mid | hoist-v128-constants | vectorize-loops | unroll-loops | fold-loads | dce | allocate | emit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 10048 | 56 | 1 | 15 | 8 | 3 | 7 | 6 | 15 | 8 | 3 | 3 | 159 | 17 |
| 128 | 20080 | 77 | 2 | 25 | 10 | 8 | 9 | 7 | 16 | 17 | 4 | 7 | 431 | 31 |
| 256 | 40144 | 154 | 4 | 51 | 24 | 13 | 19 | 19 | 31 | 32 | 17 | 13 | 1393 | 88 |
| 512 | 80272 | 300 | 7 | 102 | 61 | 36 | 38 | 38 | 79 | 82 | 14 | 26 | 5098 | 206 |
| slope |  | 0.83 | 1.01 | 0.92 | 1.01 | 1.12 | 0.85 | 0.96 | 0.81 | 1.08 | 0.81 | 0.99 | 1.67 | 1.24 |

