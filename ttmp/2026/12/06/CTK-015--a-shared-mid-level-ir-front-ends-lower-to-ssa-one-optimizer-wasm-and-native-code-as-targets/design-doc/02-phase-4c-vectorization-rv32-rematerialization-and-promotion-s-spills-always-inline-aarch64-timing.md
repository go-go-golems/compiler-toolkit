---
Title: 'Phase 4c: vectorization, RV32 rematerialization and promotion''s spills, always_inline, AArch64 timing'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - packages/mid/src/opt/vectorize.ts
    - packages/mid/src/opt/inline.ts
    - packages/mid/src/opt/promote.ts
    - packages/mid/src/opt/pipeline.ts
    - packages/backend/src/common/regalloc.ts
    - packages/backend/src/rv32/emit.ts
    - packages/backend/src/compile.ts
    - tools/bench/kernels.ts
ExternalSources: []
Summary: "The rest of CTK-015's performance work after phase 4b (PR #18): vectorization for ctk-c's loop shapes and reductions (matmul, jacobi2d, sieve), RV32 rematerialization of the static-data base and promotion's spills (Doom), honouring always_inline (zstd 6.66x), and timing AArch64"
LastUpdated: 2026-12-07T12:57:17.836469806-05:00
WhatFor: ""
WhenToUse: ""
---

# Phase 4c: vectorization, RV32 rematerialization and promotion's spills, always_inline, AArch64 timing

## Executive Summary

Phase 4b (PR #18) brought ctk-c's kernels to 1.120× clang on x86-64, its real-world programs to 1.423×, and Doom's game
code on the ESP32-P4 to 1.30× gcc. Phase 4c is the rest of that work, the items phase 4b listed as not done, plus one
the ladder found since:

1. **Vectorization for ctk-c's code:** reductions and ctk-c's loop shapes. This is the remaining gap on matmul,
   jacobi2d and sieve.
2. **RV32: rematerialize the static-data base, and relieve promotion's spills** (Doom's `R_RenderSegLoop`).
3. **Honour `always_inline`** in mid's inliner. zstd runs 6.66× clang because of it.
4. **Time AArch64:** phase 4b's loop alignment and selects were never timed on bling.

The user asked on 2026-12-07 to write this up, listing phase 4b's open items: "vectorization, which is the rest of
the gap on sieve, matmul and jacobi2d; the spills after promotion; AArch64 timing". Item 3 comes from CTK-023's
timing, the same day.

Targets are reported, not gated, as for phase 4b: a kernel geometric mean near 1.07 × clang on x86-64, zstd under 2×,
and Doom's game time on the P4 closer to gcc's 9.57 ms. Correctness is gated as always.

## Where things stand (records)

Kernels, uu's reserved CPU, phase 4b's run p4b-k5 (`various/mid4b-timing/p4b-k5.md`), ctk-c's time over clang's
(clang native, `-O2`, which vectorizes):

| kernel | ctk-c / clang | why |
|---|--:|---|
| matmul | 1.54 | the inner loop is a dot product (a reduction); the vectorizer refuses reductions |
| jacobi2d | 1.37 | a stencil; the vectorizer handles clang's wasm32 shape (a first-order recurrence, `palignr`), probably not ctk-c's |
| chacha20 | 1.31 | not a vector problem (rotates, adds; register pressure) |
| sieve | 1.26 | `memory.fill` took it from 1.51; the rest is the marking loop with a stride |
| fib, nbody | 1.21 | calls and float code; not vectorization |
| geometric mean, 13 kernels | 1.120 | phase 4b's target was ≤1.12 |

Real-world, from the ladder (CTK-023 and CTK-024, uu, `tools/bench/uu.sh`):

| program | ctk-c / clang | cause |
|---|--:|---|
| zstd zbench | 6.66 | callgrind: 3.3× clang's instructions. `ZSTD_RowFindBestMatch` is `FORCE_INLINE_TEMPLATE` (always_inline), specialized by constant `mls`/`rowLog` from wrappers; `ZSTD_count`, `ZSTD_hashPtrSalted` and `ZSTD_row_getMatchMask` are `MEM_STATIC` helpers. mid's inliner decides by size only and never sees `always_inline` (ctk-c's preprocessor only answers `__has_attribute(always_inline)`) |
| xz xzbench | 2.28 | not analysed yet |
| micropython-nothrow | 1.42 (clang→wasm32→ours 1.29) | not analysed yet |

Doom on the P4 (freedoom2 DEMO1 timedemo, panel off): ctk-c 12.47 ms per frame of game code, gcc -O2 9.57 ms. Without
scalar promotion it was 12.71 ms.

## 1. Vectorization

**What exists.** `packages/mid/src/opt/vectorize.ts` (CTK-013) runs in packages/backend's x86-64 compile for every
module, ctk-c's included. It takes counted innermost loops of one block and emits 128-bit SIMD. Its rules (each with a
test in `test/vectorize.test.ts`):
- affine accesses stepping by the element size, one stride for all;
- no dependence within a vector, or a runtime overlap test;
- one bounds test before the vector loop, so traps stay precise;
- **no reassociation of floats**, so a float reduction stays scalar. "Integer reductions could vectorize; not done
  (no benchmark loop has one)";
- SSE4.1-friendly operations only (no i64 multiply, no division, no min/max, no conversions, no narrow accesses);
- no live-outs, calls or global effects.

RV32 never runs it: the P4's PIE has no float lanes, and CTK-009 measured too little in its integer lanes.

**Work:**
1. **Measure first which loops are refused, and why.** Log the vectorizer's verdict for every innermost loop of the
   13 kernels, built by ctk-c and by clang→wasm32. clang's wasm32 modules are the shape the pass was built for. Also
   add a `clang-novec` column to the kernel table (`tools/bench` has the build): ctk-c against clang without
   vectorization shows how much of each gap is vectorization at all.
2. **Integer reductions** (sum, xor, min/max where lowerable): lane-wise partial results, combined after the loop.
   This is exact for integers.
3. **Float reductions:** matmul's dot product is `double`. Reassociating changes rounding, so either:
   - keep them scalar but interleave several accumulators (unroll and jam). This is the same problem, so it isn't
     allowed either without `-ffast-math`;
   - or add a `-ffast-math`-style option (`-fassociative-math`) that permits reassociation, which clang also needs
     to vectorize this loop.

   **First check what clang does at -O2:** whether clang's native matmul vectorizes the reduction (it doesn't without
   fast-math), or whether its speed comes from vectorizing across the `j` dimension instead (loop interchange, or the
   outer loop). That decides the design. The kernel source is in `apps/wasm/bench/`.
4. **ctk-c's loop shapes:** ctk-c's counted loops may be two blocks (a guard, a body), index with `i << 3` instead of
   bytes, or carry bounds checks that clang's don't. Make the pass accept them, or canonicalize the loop first
   (rotation, so one block does the work). jacobi2d is the test case.
5. **sieve's marking loop** (stride `i`, a store of a constant): it's scatter, not vectorizable on SSE4.1. The rest of
   its gap may be loop overhead or bounds checks. Profile before deciding.

**Checks:**
- vectorized and scalar output equal: the existing differential tests;
- the spec suites and C corpora;
- Csmith with the vectorizer on;
- the kernel and real-world timing, reported.

## 2. RV32: the static-data base and promotion's spills

**Records:**
- **trace-repl** (`various/mid4b-trace/`, clang 18 on doomgeneric's `r_segs.c`): LLVM's back end hoists 33 `lui`
  (the high parts of global addresses) out of `R_RenderSegLoop` and rematerializes 14 under register pressure.
- **Ours:**
  - every global is `s11 + offset`, built as `li t6, hi; add t6, t6, s11; lw x, lo(t6)`;
  - phase 4b's `t6` reuse shares one `t6` among neighbouring addresses inside a block (3ce3622);
  - scalar promotion (4dcc361) keeps globals in registers across `R_RenderSegLoop`'s loop but leaves 27 spill slots.
    It still wins about 2% on the board (12.71 → 12.47 ms).

**Work:**
1. **Constants and addresses as rematerializable values** in the register allocator (`packages/backend/src/common/
   regalloc.ts`): a value that is a constant, or `s11 + constant`, is recomputed at its use instead of spilled and
   reloaded. LLVM does this, and it turns promotion's spills of addresses into one or two instructions.
2. **Hoisting** the static-data address high parts out of loops when registers allow, the inverse of point 1, with the
   allocator deciding.
3. **Re-measure promotion's spills** after 1 and 2. If spills remain, limit promotion to as many values as there are
   free callee-saved registers across the loop's calls (s0–s8 minus what's live).
4. **Verify on the board:** Doom's timedemo A/B, the same protocol as phase 4b (`p4b` board session; the lease, `idf.py
   app-flash` only, never `--force`).

**Checks:**
- Doom's frame hashes natively, which checks the shared mid changes;
- the RV32 backend's own tests (packages/backend);
- Doom's timedemo on the board, which is the check that counts for RV32 code.

The rv32emu suites run only if the user asks for them.

## 3. `always_inline`

**Work:**
1. **ctk-c records `__attribute__((always_inline))`** (and `__forceinline`-style macros resolve to it) in the function
   attributes, as phase 4b did for `noinline` (afdb82f, `meta.noinline`), as `meta.alwaysInline`.
2. **mid's inliner** (`packages/mid/src/opt/inline.ts`) inlines an always_inline callee regardless of size, as clang
   does. Constant arguments then fold through the inlined body, which is what specializes `ZSTD_RowFindBestMatch` per
   `mls`/`rowLog`.
3. **Guard against blow-up:** recursion through always_inline is refused (clang errors). Set a total-growth limit and
   log when it's hit.

**Checks:**
- an inliner test that an always_inline callee above the size limit is inlined, and a recursive one isn't;
- zstd's round trips and test suite;
- callgrind's instruction count on `zbench 1024 1` against 1,999,726,344 before (CTK-023 Step 7);
- zstd's timing on uu, expected well under 6.66×.

## 4. AArch64 timing

Phase 4b's loop alignment (8a3213f) and the cmp/select changes apply to AArch64 too, but were timed only on x86-64.

**Work:** run the kernel suite on bling (`~/ctk-arm64`, at most 4 cores; see the bling memory/protocol), ctk-c and
clang→wasm32→ours against clang native. Record a table like p4b-k5's. Investigate any kernel where AArch64's ratio is
far from x86-64's.

## Order

1. **AArch64 timing:** an hour, and a baseline for everything after.
2. **`always_inline`:** small, and the biggest single win measured (zstd).
3. **Vectorization:** measure refusals and the `clang-novec` gap first, then reductions and ctk-c's loop shapes.
4. **RV32 rematerialization and promotion's spills,** with one board session at the end.

Items 2–4 touch different files (inline.ts; vectorize.ts; backend regalloc/rv32), so they can be parallel agents.
They all touch the timing records; keep each one's runs separate in `various/mid4c-timing/`.

## Gates and rules

- **Native only by default.** Run interp and rv32emu suites only when the user asks; the P4 board is real hardware,
  not the emulator.
- **While working,** run each agent's own tests, then `npm run gate -- affected --base <start>`. One full gate per PR.
  If `affected` selects nearly everything (mid changes do), that run is the PR's gate.
- **Timing only on uu** (`tools/bench/uu.sh`, the reserved CPU), and bling for AArch64; laptop numbers are never
  quoted as results.
- **Csmith** on the final tree, natively against gcc.
- **Use trace-repl** (`~/go/bin/trace-repl` on the laptop, `~/ctk-uu/bin/trace-repl` on uu) to see which LLVM pass
  removes a cost before reimplementing it.
- **Profiling:** CTK-028's `-fprofile` and native symbols, when they land, help locate hot loops (xz, MicroPython).
