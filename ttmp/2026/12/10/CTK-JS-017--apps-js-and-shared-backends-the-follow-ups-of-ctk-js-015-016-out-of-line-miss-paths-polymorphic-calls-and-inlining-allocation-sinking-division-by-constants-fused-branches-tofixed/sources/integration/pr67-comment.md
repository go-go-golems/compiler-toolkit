## Integration verdict and timing (CTK-JS-017, main 874cfa6)

### Verdict: **r3883 PASS** (full `integrate`, native only)

`npm run gate -- integrate --base 80a7cd2 --parts e990cb2,f3f2a6d,cf50f6d,58956e6` on tree e95d07da (874cfa6):

> PASS integrate ctk-js-017/integrate (r3883) on tree e95d07dac8c47fcd after 107:25: 7186 items, 7120 run, 0 shared, 66 already proven
> ledger: 7117 required items: 6972 passed, 145 known failures (suites that allow them); 69 recommended or diagnostic

All 81 demands passed on x86-64 and AArch64: the package tests (apps/js 541 + 648 on both architectures), the type-checks, ladder/js, spec/native, spec/native-checked and spec/rt-native, the C corpora, libc-test, bench, bench-js, bench-js-programs (11 per build on both), and stress/js-gc. The twelve real-world C programs passed natively, plain and with the runtime: chibicc, cjson, coremark, doom, embench, lua, micropython, quickjs, sqlite, xz, zlib and zstd. The 145 known failures are torture 126, c-testsuite 1, and 9 micropython `extmod_vfs_posix_*` tests in each of its two suites (they fail in the reference clang build too). **No new failure.** The csmith campaign was not submitted ("no runner in the configuration").

Follow-up PR #68: the Q4 cleanup (mid's `HOT_CALL`/`maxHotCallee`, unused since Track C); its `test` r3971 passed.

### Timing (reported, not gated): before 80a7cd2 → after 874cfa6

uu: `tools/bench-js/uu.sh` and `tools/bench/uu.sh`, one timing CPU each run. bling: one Cortex-X925, CTK-JS-008's protocol. Medians of wall time; `~` marks a noisy cell. Per-workload tables are in `ttmp/2026/12/10/CTK-JS-017--…/sources/integration/timing/` on branch `ctk-js-017/integration-report`.

**JS kernels**, geometric mean of after ÷ before over 16 kernels (node itself: uu 0.993, bling 0.994):

| host | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| uu (5 rounds) | 0.966 | **0.901** | 0.975 | 0.940 |
| bling (3 rounds) | 0.969 | 0.958 | 0.990 | 0.935 |

On uu, ours-pgo: props 7672 → 4982 ms (0.65), closures 0.71, strsearch 0.78, numstr 0.81, nbody 0.85, sched 0.85. ours-pgo ÷ node went from 1.29 to 1.17 (geometric mean). On bling, strsearch's two Wasm builds are 1.12–1.13 and gcd's ours-pgo-wasm 1.16.

**Real programs**, uu, 3 rounds (semver-many has no "before": main's emitter overflowed the stack on it, fixed by #64/#65):

| program | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| acorn-parse | 7867 → 8774 (1.12) | **2142 → 5093 (2.38)** | 12949 → 12296 (0.95) | **4611 → 11453 (2.48)** |
| splay | 1048 → 1255 (1.20) | 1067 → 1164 (1.09) | 1220 → 1446 (1.19) | 1226 → 2171 (1.77) |
| crypto | 1573 → 1430 (0.91) | 610 → 560 (0.92) | 1906 → 1841 (0.97) | 1395 → 2436 (1.75) |
| deltablue | 3709 → 3241 (0.87) | 3002 → 2301 (0.77) | 4176 → 4017 (0.96) | 2915 → 3799 (1.30) |
| richards | 1777 → 1590 (0.89) | 1402 → 1161 (0.83) | 1770 → 1781 (1.01) | 1231 → 1267 (1.03) |
| react-ssr | 0.95 | 0.96 | 1.01 | 1.06 |
| navier-stokes, picomatch-many, cookie-many | 0.95–0.98 | 0.95–0.99 | 1.00–1.10 | 1.00–1.15 |
| geometric mean (9) | 0.979 | 1.031 | 1.020 | 1.332 |

**Unexplained slowdowns** (the bisection that was to place them was dropped, as the user asked). acorn-parse's profiled builds are 2.4–2.5× slower, splay's unprofiled native and Wasm builds about 1.2× slower, and the profiled Wasm builds of splay, crypto and deltablue 1.30–1.77× slower. Three bisection points along the integration branch kept acorn-parse ours-pgo at 2036, 2071 and 2032 ms, and splay's ours at 1013, 956 and 1061 ms: after #65, after #62, and after #64. So both moves arrive with #66's merge. The profiled binaries grew where tjs inlining applies: acorn-parse 5.14 → 8.45 MB (compile 76 → 187 s), splay 2.18×, deltablue 1.60×. For the Wasm builds, that is Track C's finding (V8 compiles the larger module inside the timed process). For acorn-parse natively and for splay's unprofiled builds, the cause is not established. bling (Octane five): ours-pgo-wasm splay 1.45, deltablue 1.12.

**C benchmarks**, uu, 40 workloads, after ÷ before: ours 0.988, ctkc 0.991 (clang itself 0.994). The ratio to clang is unchanged (ours 1.21 → 1.20, ctkc 1.31 → 1.31).

**Compile time** (`bench.ts compile-time --rungs react --ics both --workloads programs`):

The counts are deterministic and the same in both formats. The milliseconds come from one pair in CTK-043's new timing format, both on CPU 15 at load 10–11: before = main's tools with 80a7cd2's compiler, r4098; after = main, r4101.

| | before → after |
|---|---:|
| rung/react, caches on: mid values (optimized) | 487,173 → 415,433 (0.85) |
| machine values | 463,406 → 392,884 (0.85) |
| `.so` bytes | 3,886,168 → 2,985,048 (0.77) |
| compileMid ms | 31,211 → 31,497 (1.01) |
| compileMid.allocate ms | 21,051 → 22,119 (1.05) |
| allocate slope (functions ≥ 1000 values) | 1.45 (48 functions) → 1.65 (37 functions) |
| rung/react, caches off: values / `.so` / compileMid | 0.72 / 0.65 / 10,656 → 9,912 ms (0.93) |

The nine programs (unprofiled): optimized values 0.70–0.94 and `.so` 0.45–0.92 with caches on or off. compileMid ms moved 0.53–1.64 per program at that load, so React's per-program milliseconds are not a finding. The profiled native builds, which this command does not measure, grew where inlining applies (acorn-parse 1.64× bytes and 2.46× compile time, splay 2.18×/2.65×, deltablue 1.60×/2.28×; from the program runs' compile records).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
