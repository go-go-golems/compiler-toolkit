## CTK-JS-018 integration: verdict and timing on main

**Verdict:** r4168 (`integrate`, base c028429, parts 1d168b1, 85cf4a5, f7ffe63; native; uu x86-64 and bling AArch64): **all 940 required items pass**, no item failed. The header reads `FAIL … 2168 run, 30 already proven, 4990 deferred (budget)` only because 56 recommended suites (other packages, C corpora, real-world C, gb) were deferred by the 30-minute budget; none is reached by this change (apps/js and tools/gate only). Required: test/apps/js 551 checks-on / 680 checks-off on both, ladder/js 7×4 tiers on both, bench-js 17 per build, bench-js-programs 11 per build, stress/js-gc 126 on both, test/tools/gate 279, type-checks. No fix PR.

GitHub Actions on main after this merge (run 48906161253): `test` success, `gb-firmware` success.

### Instructions per unit (laptop, callgrind, ours-pgo)

| kernel, unit | before | integrated | design estimate | node |
|---|---:|---:|---:|---:|
| sched, step | 1,619 | **362.9** | 450–650 | 150.3 |
| props, iteration | 865 | **222.0** | 450–600 | 84.1 |
| nbody, advance | 15,120 | **8,599.7** | 10,000–11,000 | 1,063.5 |
| closures, unit | 712.6 | 700.6 | unchanged | 148.1 |

R5 after R2 gives props more than either track alone (Track 1 381, Track 2 716).

### Kernels, before c028429 → after 16787a1 (after ÷ before)

| | uu ours | uu ours-pgo | uu ours-wasm | uu ours-pgo-wasm | bling ours-pgo | bling ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| sched | 0.99 | **0.19** (4130 → 789 ms) | 1.02 | 0.32 | **0.21** | 0.37 |
| nbody | 0.99 | **0.56** | 0.99 | 0.91 | 0.57 | 0.81 |
| props | 0.91 | **0.74** | 1.01 | 0.91 | 0.73 | 0.92 |
| closures | 1.00 | 0.99 | 1.06 | 0.89 | 0.97 | 0.99 |
| geomean (16) | 0.997 | **0.875** | 1.022 | 0.919 | **0.844** | 0.913 |

uu ours-pgo ÷ node: 1.20 → 1.03 (geomean). The uu rises Track 1 saw repeat (collatz 1.27, fib 1.08, strsearch 1.10, numstr 1.05) but execute the same instructions (fib 1,970.63 M both; collatz −0.7 %; every fib listing difference is an image address shifted by 8–40 bytes or a runtime function renumbered) and do not appear on bling (fib 1.00, collatz 0.95): placement on Zen 2.

### Real programs, uu (after ÷ before)

| program | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| richards | 0.95 | **0.31** | 0.99 | 0.52 |
| deltablue | 1.01 | **0.50** | 1.00 | 0.61 |
| acorn-parse | 1.00 | **0.66** (4683 → 3103 ms) | 0.93 | 0.75 (11324 → 8501) |
| semver-many | 0.96 | 0.73 | 1.13~ | 0.57 |
| crypto | 1.01 | 0.80 | 1.00 | 0.95 |
| splay | 0.95 | 0.97 | 0.94 | 0.97 |
| react-ssr | 0.96 | 0.98 | 0.92 | 1.01 |
| picomatch-many | 0.97 | 1.03 | 1.00 | 1.03 |
| cookie-many | 0.99 | 1.02 | 1.00 | 1.02 |
| **navier-stokes** | 1.00 | **1.37** | 1.04 | **2.07** |
| geomean (10) | 0.979 | **0.780** | 0.994 | 0.880 |

bling (AArch64), ours-pgo / ours-pgo-wasm: richards 0.25 / 0.52, deltablue 0.41 / 0.59, acorn-parse 0.66 / 0.75, semver-many 0.66 / 0.61, crypto 0.79 / 1.00, splay 0.98 / 1.02, **navier-stokes 1.18 / 1.97**; geomean 0.727 / 0.886 (unprofiled 1.005 / 0.995).

- **acorn-parse** (CTK-JS-017's 2.4× profiled regression from Track C): this ticket recovers part of it, 0.66 native and 0.75 Wasm; against CTK-JS-017's pre-Track-C runs it is still about 1.45× / 1.8×. splay's and crypto's profiled Wasm builds: 0.97 and 0.95 (CTK-JS-017's rises remain).
- **navier-stokes regresses**: +22 % instructions (laptop: 6.65 G → 8.11 G; `project` 588 M → 1,438 M, `addFields` 215 M → 426 M, a new 317 M in `memset`). Its profiled Wasm build collects 74 times where it collected once, and **nbody's profiled Wasm 858 times where it collected never** (no other workload's count changed): the profiled code of these two allocates in hot loops again. Which item does it is not established; no bisection, as asked.

### React's native compile (uu, caches on)

mid values 415,433 → 426,849 (1.03), machine values 1.01, `.so` 2,985,048 → 3,017,896 (1.01); compileMid 31.3 → 26.9 s, allocate 17.4 → 17.0 s, allocate slope 1.54 → 1.58 (37 functions). Size grows 1–3 % (R4's always-inline barrier, as Q5 measured); compile time within noise.

Details: `ttmp/2026/12/11/CTK-JS-018--…/log/04-integration-diary.md` and `sources/integration/` on `ctk-js-018/integration-report`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
