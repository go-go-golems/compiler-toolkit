# Phase 4c vectorization: before and after

The run labels:

| label | commit | what it is |
|---|---|---|
| v0, p0 | cd43b1d | the branch base, before any vectorizer change (baseline) |
| v1 (ctkc-il) | 3345cc7 | + stream bases, a byte counter, interleaved copies (objects only; its run was cancelled) |
| v3 | 8bf155a | + reductions, run-time counts, byte sums (a loaded machine: rough) |
| v4, p1 | 5f8aebb | + a run-time count tests its length first (the fannkuch fix) |
| v5, p2 | 9a08beb | + the vector loop counts bytes (the final tree) |
| a64-k1 | cd43b1d | bling (AArch64), the inline-a64 agent's run (baseline) |
| vec-k1 | 9a08beb | bling (AArch64), the final tree |

v* are kernel runs, p* are programs runs; all on uu under tools/uu/timed.sh except the bling ones. A ratio is time
over clang -O2 in the same run (lower is faster). In v5, `ctkc-base` is cd43b1d's objects timed in the same run.

## Kernels, x86-64 (uu)

| kernel | clang-novec (v0) | ctkc v0 | ctkc-base (v5) | ctkc v5 | ours v0 | ours v5 |
|---|--:|--:|--:|--:|--:|--:|
| sieve | 1.29 | 1.26 | 1.28 | **0.98** | 1.42 | 1.44 |
| matmul | 1.89 | 1.51 | 1.50 | **1.04** | 1.37 | 1.05 |
| jacobi2d | 1.74 | 1.41 | 1.38 | **1.14** | 1.31 | 1.18 |
| fannkuch | 0.99 | 1.04 | 1.04 | 1.05 | 0.95 | 0.95 |
| geometric mean (13) | 1.146 | 1.135 | 1.136 | **1.068** | 1.113 | 1.078 |

v5 medians: matmul clang 470 / ctkc 488 / ctkc-base 707 ms; jacobi2d 504 / 574 / 695; sieve 270 / 264 / 345.

## Kernels, AArch64 (bling, Cortex-X925, not a timed run)

| kernel | clang ms | ctkc a64-k1 | ctkc vec-k1 | ours a64-k1 | ours vec-k1 |
|---|--:|--:|--:|--:|--:|
| matmul | 219 | 575 (2.63) | **256 (1.17)** | 305 (1.40) | 242 (1.11) |
| sieve | 328 | 393 (1.20) | **326 (1.00)** | 421 (1.28) | 422 (1.29) |
| jacobi2d | 253 | 308 (1.22) | **276 (1.10)** | 281 (1.11) | 260 (1.04) |
| geometric mean (13) | | 1.149 | **1.058** | 1.072 | 1.049 |

## Programs, x86-64 (uu), ctk-c over clang

Geometric mean over 27 programs: p0 1.455, p1 1.474, p2 1.469. Most rows move within run-to-run noise, much of it
on the clang side (chibicc's clang went 683 → 483 ms). One row moved in both later runs while clang held still:

| program | clang ms p0/p1/p2 | ctkc ms p0 | p1 | p2 |
|---|--:|--:|--:|--:|
| micropython | 1990/1980/1994 | 3937 | 4091 | 4087 (+3.8 %) |
| micropython-nothrow | 733/707/705 | 1032 | 1068 | 1043 |
| statemate | 275/275/275 | 344 | 363 | 340 |
| doom | 892/881/879 | 1027 | 981 | 1043 |

The full tables: p4c-p0.md, p4c-p1.md, p4c-p2.md.
