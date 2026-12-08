---
Title: 'Diary: rv32 quality'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phase R4 of CTK-007: the RV32 backend's code quality on the ESP32-P4, each change measured with the P4 cycle model and confirmed on the board: phase 3's IR passes in the RV32 pipeline, offset folding, i64 multiply, and the model's f64 helper costs."
LastUpdated: 2026-12-06T01:34:56.016031707-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32 quality

The diary of phase R4 of CTK-007: faster code from the RV32 backend on the PicoCalc's ESP32-P4. R3 measured our code
at 1.25x native (geometric mean over 13 benchmarks) against WAMR AOT's 1.60x. Kept by the R4 agent in the worktree
`compiler-toolkit-wt/rv32-r4`, branch `ctk-007/rv32-r4` (from `ctk-007/rv32-board` at `b7e566e`). Steps are
chronological (oldest first), as in diaries 04-06.

## Step 1: The brief, what R2 and R3 left, and the merge of phase 3

I read the brief and the documents it names, then merged `ctk-006/wasm` (phase 3 of the x86-64 work: the IR
optimizer in `apps/wasm/src/opt/`, main's newer toolkit and other fixes) into the R4 branch. One conflict, in
`apps/wasm/src/spec/main.ts`, where both sides added command-line flags; I kept both.

### Prompt Context
**User prompts (verbatim), as relayed by the coordinator:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"

**Assistant interpretation:** Phase R4 of the design doc: make the RV32 backend's code faster on the P4, measuring
every change with the P4 cycle model and confirming kept changes on the board. First merge phase 3 and validate it on
every engine; then, by expected gain, phase 3's check passes in the RV32 pipeline, constant offsets folded into the
load/store immediate, xorshift64's i64 multiply, the largest gaps to native, Zcmp prologues and hardware loops if they
measure no slower, the cycle model's f64 helper costs from the board; a final board table native / WAMR AOT / R3 /
R4. Overnight, the board shared and nobody able to power-cycle it: lease, app-flash only, no `--force`.
**Inferred user intent:** A Wasm-to-RV32 compiler that beats the reference AOT compiler on the target by a clear
margin, validated on the real chip, ready for review in the morning.
**Commit (code):** see Step 2 (the merge commit).

### What I did
- Read the design doc (section 4, the phase table), `reference/02-the-rv32-runtime-abi.md`,
  `reference/03-esp32-p4-hp-core-instruction-set-probe.md`, diaries 05 (R2) and 06 (R3, Step 9's open problems), the
  coordinator's diary Steps 3-4 (on `ctk-006/wasm`, where they are; this branch's copy of `01-diary.md` stops at
  Step 2 until the merge), `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours.md`, `packages/rv32/README.md`, the
  root `AGENTS.md`.
- Read the code R4 changes: `backend/rv32/{compile,select,emit,ir}.ts`, `rv32/legalize.ts`, `opt/{checks,ranges}.ts`,
  `backend/compile.ts` (the x86-64 pipeline's use of the passes), `backend/legalize.ts`, the `mem.check`,
  `mem.checks` and `mem.inbounds` ops in `ir.ts`, scripts 61 and 71.
- `git merge --no-ff ctk-006/wasm`: 69 commits; `CONFLICT (content): Merge conflict in apps/wasm/src/spec/main.ts`.
  The other files merged cleanly (`package-lock.json` auto-merged).

### Why
- Phase 3's check passes (merge, dominance, loop versioning) are R4's first candidate: RV32 checks every access.

### What worked
- The conflict was three hunks, each "both sides added something": the usage comment (`--no-opt`/`--no-verify` from
  phase 3, `--rv32-emu`/`--rv32-board` from R2/R3), the flag parsing, and the engine dispatch, where the native call
  now passes `verify, opt` and the RV32 engines keep their calls.

### What didn't work
- N/A so far.

### What I learned
- The RV32 selector refuses an access without a covering `mem.check` in the same block (`select.ts`, `access`): a
  safety net that the check passes break by design (a dominated check is in another block, a versioned loop has
  none). With the passes it has to go; the interpreter's strict mode (`meta.boundsChecked`: an uncovered access out of
  bounds is an error, not a trap) and the emulator's spec run are what check the passes instead.
- On RV32 the address `s11 + u32(x + c)` equals `s11 + x + c` modulo 2^32, so a constant folded into the load's
  immediate needs no no-wrap proof for the access itself (design section 4.2); the proof matters only for the check,
  and `mem.checks` already tests `u32(base) + max(c + end) <= memsize` exactly.
- Each access emits its own `add t6, s11, i`: accesses of one base do not share the address.

### What was tricky to build
- N/A (reading and the merge).

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git show --cc` of the merge commit for `apps/wasm/src/spec/main.ts`.

### Technical details
- Board facts that steer R4 (diary 06): the board is deterministic (medians vary by under 0.1 %); the model agrees
  with it to 2.8 % on the nine integer benchmarks and overestimates the four f64 ones 1.6-2.0x (the toolchain's
  libgcc in the model, the ROM's on the board).

## Step 2: The merge validated on every engine; tools for measuring; the merge's own effect on RV32

The merge (`1b42854`) passes every gate: root `npm test` and the six spec engines, each with the interpreter's counts.
Before changing anything I wrote two scripts: `80-gates.sh` runs the gates one after the other, each after the
machine-sharing wait, and `81-model-bench.ts` runs the 13 benchmarks on the P4 cycle model at an eighth of the P4 n,
in three worker processes, against a saved baseline. The merge alone already changes our RV32 code (phase 3 changed
the shared allocator's spill slots and edge-copy placement): 0.992x R3's cycles on the model.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Step 1 of the brief: validate the merge on every engine before going on.
**Inferred user intent:** Start R4 from a base that is known to be correct.
**Commit (code):** 1b42854 — "Merge ctk-006/wasm (phase 3: the wasm IR optimizer, main's toolkit) into the R4 branch"

### What I did
- `npm ci` (waited from 01:41 until the coordinator's timing lock `01:34:42 coordinator: full x86-64 table` was gone
  at about 01:44): "added 10 packages, and audited 17 packages".
- `scripts/80-gates.sh` (all gates, 01:44-01:47).
- `p4.ts wasm-build`: the 13 P4-sized modules; each is byte-identical to R3's (`cmp` against the `rv32-board`
  worktree's `build/wasm`, read only).
- Copied R3's 13 images (`rv32-board/apps/wasm/p4/build/ours/*.img`, the bytes the board ran in R3) to
  `apps/wasm/out/r3-images/` (ignored), and snapshot the merge's images with `81-model-bench.ts --emit-img
  out/merge-images`; ran both on the model (`various/r4-model/00-r3.json`, `01-merge.json`).

### Why
- The model is deterministic and needs no quiet host, so every change gets a number before the board sees it. An
  eighth of the P4 n keeps a whole run near 85 s (binary_trees and sieve run at n = 1 anyway and dominate).

### What worked
- Gates (`80-gates.sh`): `test` rc=0 (rv32 28/28; toolkit 36/36 three times; 4, 31, 35; wasm 163/163 twice); `spec`,
  `native`, `native-checked`, `rv32`, `rv32-emu`: each "v1: 18830 passed, 0 failed, 430 skipped; v2: 27343 passed, 0
  failed, 602 skipped".
- The merge against R3 on the model (n = P4 n / 8), cycles: fannkuch 0.960, sha256 0.977, quicksort 0.975, chacha20
  0.995, jacobi2d 0.995, mandelbrot 0.999, the other seven 1.000 (their images are identical: fib, sieve, crc32,
  xorshift64 byte for byte; matmul, nbody, binary_trees differ but not in cycles). Geomean 0.9923, instret 0.9948. All
  checksums equal.

### What didn't work
- My test summary in `80-gates.sh` first grepped TAP's `# pass`; node's runner prints `ℹ pass`. Fixed.

### What I learned
- The spec gates are fast here (6-28 s per engine for both suites), so they can run after every change.
- R3's model numbers at the P4 n are not comparable with runs at n / 8; the R3 images re-run at n / 8 are the R3
  baseline (`00-r3.json`).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `scripts/80-gates.sh`, `scripts/81-model-bench.ts`; `various/r4-model/*.json`.

### Technical details
- Model baseline at n = P4 n / 8 (`00-r3.json`), Mcycles: fib 62.07, sieve 1416.14, matmul 333.79, nbody 80.71,
  mandelbrot 186.89, fannkuch 159.81, sha256 58.11, chacha20 48.11, crc32 74.20, quicksort 56.80, xorshift64 51.25,
  jacobi2d 92.75, binary_trees 886.59.

## Step 3: Phase 3's passes in the RV32 pipeline, address folding, and clang's negative-index loops

The RV32 pipeline now runs phase 3's passes on the wasm IR before legalization (unrolling, bounds checks, merging,
dominated checks, loop versioning), selects `mem.checks` and `mem.inbounds`, and folds a constant address offset into
the 12-bit immediate of loads and stores. The first version made crc32 1.6x slower on the model; two causes, both
fixed: checks whose folded constant made the fast test long, and clang's loops that count a negative index up to 0,
whose addresses wrap uniformly and which the range analysis refused. Result on the model: 0.955x the merge's cycles
(crc32 0.868, sha256 0.787, fannkuch 0.935, chacha20 0.952). Two commits, the second in shared `src/opt/`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief item 1 (phase 3's passes in the RV32 pipeline) and item 2 (fold constant offsets).
**Inferred user intent:** Fewer bounds checks and address instructions in RV32's hot loops.
**Commit (code):** 17c7381 — "apps/wasm rv32: phase 3's IR passes in the RV32 pipeline; checks with items, inbounds,
address folding (CTK-007 R4)"; 5549b85 — "apps/wasm opt: ranges and loop versioning accept sums that all wrap
(clang's negative-index loops) (CTK-007 R4)"

### What I did
- `src/rv32/prepare.ts` (new): `prepareRv32(ir, {opt, unroll, checkOpt, verify})`, called by `compileRv32Image` and
  by the legalization engine (`engine.ts`, now `rv32Engine(prepare)`), so `spec:rv32` runs in strict mode on exactly
  the IR selection starts from. `--no-opt` reaches all three RV32 engines.
- `rv32/legalize.ts`: `mem.checks` and `mem.inbounds` legal (`CHECK_OPT_OPS`).
- `backend/rv32/ir.ts`: `memcheck(x) {items, min}` (was `{off, bytes, min}`), new `inbounds(x) {end}`.
- `select.ts`: `splitLowered` (a lowered address as base + constant), `accessAddr` (fold into the access),
  `memcheck` (fold into the items), `foldable` (only when every use of the add takes it as an address, so the add
  dies), `quick` (only when the folded check's fast test stays one or two instructions); the coverage safety net only
  without the check optimization; `fold` option for A/B runs.
- `emit.ts`: memcheck's fast tests (bgeu with s10; addi + bgeu with s10 - (K - 8); li + sub + bgeu for larger K up
  to the declared minimum), `exactItem` for the out-of-line per-item test; `inbounds`.
- `opt/ranges.ts`, `opt/checks.ts` (shared): sums that all wrap are exact intervals (see below); test case `neg` in
  `test/checks.test.ts`.
- Model runs: `various/r4-model/02-c1.json` (first version) and its switches `02b` (no unroll), `02c` (no check
  optimization), `02d` (no fold); `03-c1b.json` (fold rules), `04-wrap.json`, `05-wrap2.json` (range changes),
  `05b-nounroll.json`.

### Why
- The passes are target-independent and exact; RV32 checks every access, so they matter more here than on x86-64.
- On RV32 the fold of a constant into the access needs no proof: `s11 + u32(x + c) + off` and `s11 + x + c + off`
  are the same 32-bit address, because RV32 address arithmetic wraps modulo 2^32 as `i32.add` does (design doc 4.2).
  The x86-64 backend needs the range analysis' no-wrap proof only because it computes addresses in 64 bits. The proof
  RV32 does need is for the check, and `memcheck`'s items carry it: the fast test is `u32(x) + max(c + end) <= memsize`,
  which implies every item without wrapping, and a failed fast test tests the items exactly, with wrapping.

### What worked
- Model, n = P4 n / 8, cycles against the merge (`82-model-compare.ts`):

  | benchmark | 02-c1 | no unroll | no check opt | no fold | 03-c1b (fold rules) | 05-wrap2 (final) |
  |---|--:|--:|--:|--:|--:|--:|
  | sieve | 0.989 | 0.989 | 0.995 | 0.999 | 0.989 | 0.989 |
  | matmul | 0.984 | 0.989 | 1.018 | 0.988 | 0.984 | 0.984 |
  | fannkuch | 0.935 | 0.935 | 1.000 | 0.935 | 0.935 | 0.935 |
  | sha256 | 0.793 | 0.911 | 0.882 | 0.827 | 0.788 | 0.787 |
  | chacha20 | 0.991 | 0.990 | 1.023 | 0.984 | 0.977 | 0.952 |
  | crc32 | 1.612 | 1.515 | 2.232 | 1.608 | 1.554 | 0.868 |
  | quicksort | 1.098 | 1.082 | 1.144 | 1.000 | 0.976 | 0.971 |
  | jacobi2d | 0.987 | 0.990 | 1.019 | 0.990 | 0.987 | 0.987 |
  | binary_trees | 1.043 | 1.042 | 1.043 | 0.975 | 0.975 | 0.975 |
  | **geomean (13)** | 1.0203 | 1.0257 | 1.0724 | 1.0117 | 1.0014 | **0.9552** |

  fib, mandelbrot, xorshift64 1.000 and nbody 0.997 throughout. Every checksum equals the merge's.
- Unrolling stays on: without it (05b, against 05-wrap2) sha256 1.152, crc32 1.027, geomean 1.0138.
- Gates after the last change: `test` (rv32 28/28, toolkit 36/36 x3, wasm 163/163 x2), `spec`, `native`,
  `native-checked`, `rv32`, `rv32-emu`: v1 18830 / v2 27343 passed, 0 failed. x86-64 checks for the shared change:
  `node apps/wasm/bench/build.ts`, `npm run bench:build -w apps/wasm`, CTK-006 `scripts/06-quick-checksums.sh`: all 13
  "ok" in `ours` and `ours-checked`.
- A strict-mode sanity check (scratch script): dropping every `mem.check*` after the passes makes `memory_trap` fail
  with `out-of-bounds access at 65533 (4 bytes) that no mem.check covered`, so `spec:rv32` would catch a wrong removal.

### What didn't work
- The first version (02-c1): crc32 1.612x, quicksort 1.098x, binary_trees 1.043x. Listings (`scripts/60`) showed two
  causes. (1) Folding `x + 0x4400` into a check's items made K = 0x4401, beyond the two-instruction fast test, so the
  check became the inline exact test (`lw t6, memsize(s9); lui; addi; bltu; sub; bltu`) instead of `bgeu t, s10` on
  the address the access computes anyway. (2) In binary_trees the add `s2 + 1040` is also the function's result, so
  folding it into two stores' checks left it alive and added an `addi t6, s10, -k` per check. Fixed by `foldable` and
  `quick`, and by a cheaper large-K test (li/sub/bgeu, no load).
- crc32 stayed at 1.554 after those fixes: its hot loop was versioned, but the buffer checks remained in the copy.
  The IR (`out/scratch/ir.ts`, a scratch printer) showed why: clang counts `i` from -16384 to 0 and addresses
  `i + 17408` and `i + 17409`; `i`'s range is [0xffffc000, 0xfffffffe], every sum wraps, and `ranges.ts` returned no
  range for a wrapping add. After fixing `ranges.ts` and `decompose` (04-wrap.json) crc32 was still 1.554: merging runs
  before versioning, so the two buffer checks were already `mem.checks %101, [17408+1 17409+1]` on the bare index,
  and `versionOne` added `max(c + end)` to the index's top without the wrap. Fixed per item (05-wrap2.json).

### What I learned
- clang's negative-index loop form is common in these benchmarks (crc32, quicksort's fill, the xorshift fills), and
  it is exactly the case a u32 range analysis refuses unless it knows that a wrap of every value is still exact.
- Folding is only a gain when the add dies; folding into a check is only a gain when the fast test stays short.
- Running the model from images (`--emit-img`, then `--img-dir`) frees the source tree for the next edit while a
  model run is going.

### What was tricky to build
- `memcheck`'s fast test against `s10 = memsize - 7`: `i < s10 - (K - 8)` is exactly `i + K <= memsize`, and
  `s10 - (K - 8)` cannot wrap only when K is at most the declared minimum (then memsize >= K >= 9 and s10 = memsize
  - 7). Larger K, or memories smaller than K, take the inline exact test with a load of memsize.
- `inbounds` writes its result last: the result register may be the operand's, so the sequence works in t5/t6.

### What warrants a second pair of eyes
- The uniform-wrap rule in `decompose` for a non-constant base: the address is `b + part` modulo 2^32 with `part` the
  wrapped sum, and the preheader's `mem.inbounds(b, max part + end)` tests `u32(b) + part + end <= memsize` without
  wrapping, which is what makes the unchecked copy exact.
- `foldable`'s test that a store's value operand is not the address itself.

### What should be done in the future
- Large constants are rematerialized inside loops (`lui; addi` per use per iteration): hoist them (next step).
- Constant addresses (`i32.load offset=1024 (i32.const 0)`) still compute `add t6, s11, zero-register`.

### Code review instructions
- `apps/wasm/src/rv32/prepare.ts`, `backend/rv32/select.ts` (memory section), `emit.ts` (`memcheck`, `inbounds`,
  `exactItem`), `opt/ranges.ts` (i32.add), `opt/checks.ts` (`decompose`, `versionOne`), `test/checks.test.ts` (`neg`).
- `scripts/80-gates.sh`; `node --conditions=ctk-source scripts/81-model-bench.ts --base various/r4-model/01-merge.json`
  from `apps/wasm`.

### Technical details
- The rule: for ranges x, y of u32 values, if x.lo + y.lo >= 2^32 then every sum wraps and the sum's range is
  [x.lo + y.lo - 2^32, x.hi + y.hi - 2^32]; if x.hi + y.hi < 2^32 none wraps; otherwise some do and the range is
  unknown.

## Step 4: Constants out of loops (and the coordinator's xorshift64 finding)

Large constants were materialized inside loops on every iteration (`lui; addi` per use). A pass on the legalized IR
now moves them to the preheader of the outermost loop without calls. The coordinator relayed, mid-step, the phase 4
writer's finding that xorshift64's loss to WAMR is not the i64 multiply (six instructions in both) but the 64-bit
multiplier rebuilt every step plus two mul-use stalls; my own listing of the current image agrees (two `lui; addi`
pairs per half step in the loop body, `mul a6, ...; add t2, a7, a6` back to back). This step fixes the first part;
Step 6 the stalls. Model: crc32 0.751, xorshift64 0.902, geomean 0.968.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator, mid-task (relayed, summarized): xorshift64's step is 38
instructions against gcc's 34 because the multiplier constant is rebuilt with lui/addi every step, plus two
back-to-back mul-use stalls (their inference: 3 instructions + 2 stalls = the measured 5.02 cycles a step); tick R0 and
R1 in tasks.md; "within 2.8 %" is a mean error, not a bound (sieve is 11 % off).
**Assistant interpretation:** Brief items 3 and 4 (xorshift64; hot loops); the coordinator's corrections to tasks.md.
**Inferred user intent:** Close the xorshift64 gap to WAMR, and keep the ticket's wording honest.
**Commit (code):** 437cb38 — "apps/wasm rv32: constants that need lui out of call-free loops (CTK-007 R4)"

### What I did
- `src/rv32/hoist.ts`: for each loop without calls (call, call_indirect, helpers, the memory and table runtime
  calls), i32 constants outside [-2048, 2047] and nonzero f32 constants move to the preheader of the outermost such
  loop (`ensurePreheader` from `opt/clone.ts`), one value per distinct constant.
- `prepare.ts`: `afterLegalize(legal, opts)` runs it (`hoist`, default: opt); called by `compileRv32Image` and by the
  legalization engine (`engine.ts`), so `spec:rv32` runs the hoisted IR on the interpreter.
- Test in `rv32-legalize.test.ts`: the multiplier leaves the loop, the 7 stays.
- tasks.md: R0 and R1 ticked; the model's accuracy line now says "a mean |error| of 2.8 % (geomean 0.999; sieve 11 %
  low)".
- Read the phase 4 writer's `12-rv32-image-disasm.py` (CTK-006, on `ctk-006/wasm`, read only) and used it with
  objdump on my own images (`out/img-05-nounroll/xorshift64.img`, then later ones).

### Why
- A constant has no operands and no effect: moving it is always exact. Only loops without calls, because across a
  call the hoisted value needs a callee-saved register or a spill slot.

### What worked
- Model (`various/r4-model/06-hoist.json` against `05-wrap2.json`): crc32 0.751, xorshift64 0.902, quicksort 0.983,
  sha256 0.987, chacha20 0.994, others 1.000; geomean 0.9678. Checksums equal.
- Gates: `rv32`, `rv32-emu` (v1 18830 / v2 27343, 0 failed), `test` (all pass).

### What didn't work
- The first gates run waited for the coordinator's x86-64 timing session (`~/.cache/ctk-timing.active`: "coordinator:
  x86-64 table, third run", from 02:10); I stopped it (task b6eusb1ol) and snapshotted the images with
  `81-model-bench.ts --emit-img out/img-06-hoist` once the machine was quiet (02:20), so the source tree was free again.
- First version of the test called `compileRv32(...).ir.fns[0]`: `TypeError: Cannot read properties of undefined
  (reading '0')` (the engine's `ir` is a `LegalModule` wrapper without `fns`); the test now runs prepare, legalize and
  afterLegalize itself.

### What I learned
- The writer's diagnosis matched: in the listing, the loop body (2 steps after clang's unrolling) had 8 constant
  instructions and the products' `add` right after the `mul` that feeds it.

### What was tricky to build
- Nothing beyond `ensurePreheader`'s use on the legalized IR (wasm-rv32): it works because split sets the typed params.

### What warrants a second pair of eyes
- The list of call-like ops in `hoist.ts` (`CALLS`): a missing one only costs a spill, never correctness.

### What should be done in the future
- Hoisting out of loops with calls when a callee-saved register is free anyway.

### Code review instructions
- `apps/wasm/src/rv32/hoist.ts`, `prepare.ts` (`afterLegalize`), `engine.ts`, `backend/rv32/compile.ts`.

### Technical details
- N/A

## Step 5: Accesses at constant addresses

clang addresses globals in linear memory with a constant address (`i32.load offset=1024 (i32.const 0)`): binary_trees'
arena pointer on every node, fannkuch's arrays. Selection made `li a1, 0; add t6, s11, a1; lw a2, 1024(t6)`; now
`lw a2, 1024(s11)`. Model: fannkuch 0.847, binary_trees 0.930, geomean 0.982.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part of brief item 2 (constant offsets into the immediate) for the no-base case.
**Inferred user intent:** Fewer instructions per access.
**Commit (code):** 9127789 — "apps/wasm rv32: accesses at constant addresses as off(s11) (CTK-007 R4)"

### What I did
- `ir.ts`: `loadk {ty, off}` and `storek(value) {ty, off}`; `emit.ts`: `constRef(off)` (off(s11), or lui + add + the
  low 12 bits); `select.ts`: `accessAddr` returns no register for a constant address; loads, stores and the pair
  forms take it.

### Why
- The same modulo-2^32 argument as the fold of x + c (Step 3): `s11 + c + offset` is the address.

### What worked
- Model (`07-loadk.json` against `06-hoist.json`): fannkuch 0.847 (instret 0.835), binary_trees 0.930, nbody 0.998;
  geomean 0.9818. Gates `rv32-emu`, `test`: pass.

### What didn't work
- N/A

### What I learned
- fannkuch's permutation arrays are globals at fixed addresses: its inner loops were a constant-address access each.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `constRef` for an address that does not fit 12 bits: `lo = (off << 20) >> 20`, `hi = off - lo`, `li t6, hi` (a
  single lui since the low 12 bits are 0).

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/select.ts` (`accessAddr`, `load`, `store`), `emit.ts` (`constRef`, `loadk`, `storek`).

### Technical details
- N/A

## Step 6: A local list scheduler before allocation

The P4 stalls a cycle when an instruction uses the result of the load or multiply right before it (the model's
`cpu.loadUse = cpu.mulUse = 1`, from the board calibration). `backend/rv32/sched.ts` reorders, inside each block, runs
of effect-free values without fixed registers, so that an independent instruction fills the slot. Model: xorshift64
0.946, sha256 0.956, crc32 0.959; instret unchanged; geomean 0.988.

### Prompt Context
**User prompt (verbatim):** see Step 1 (and the coordinator's note in Step 4).
**Assistant interpretation:** The second half of the xorshift64 finding; brief item 4 (hot loops).
**Inferred user intent:** Fewer stall cycles without more instructions.
**Commit (code):** 968d28e — "apps/wasm rv32: a local list scheduler before allocation (loads and multiplies apart
from their uses) (CTK-007 R4)"

### What I did
- `sched.ts`: runs of movable values (li, fli, alu, alui, un, rot, roti, setcc, setcci, float ops, conversions,
  fmv, load, loadk, ctxaddr; no fixed register); any other value ends a run. Greedy list scheduling over a simulated
  clock (load and mul latency 2, sizes from the emitted sequences), ties in program order.
- `compile.ts`: `mir.apply(schedule)` after selection (`sched`, default: opt).
- Test in `rv32-emu.test.ts`: the load's use moves away from it; results equal with and without.
- `81-model-bench.ts` now records the model's cycles per event kind (`cyc`) in each row.

### Why
- Inside a run nothing writes memory or traps, so every order that respects operands is exact; the barriers keep
  loads after their checks and before stores.

### What worked
- Model (`08-sched.json` against `07-loadk.json`): xorshift64 0.946, sha256 0.956, crc32 0.959, sieve 0.996,
  quicksort 0.997, others 1.000; instret 1.000 everywhere; geomean 0.9884. Gates `rv32-emu`, `test`: pass.
- xorshift64's step after Steps 4 and 6 (listing of `out/img-08-sched/xorshift64.img`): no constant in the loop, the
  multiplies interleaved (`mul; mul; mul; add; mulhu; mul; add; ...`), 0 hz.mul cycles in the model (CPI 1.00).

### What didn't work
- N/A

### What I learned
- After this step the model's stall cycles are small almost everywhere (`cyc`): crc32 and xorshift64 are at CPI
  1.00; what remains is branches (quicksort br.mis 12 %, matmul/mandelbrot br.nobtb 10-11 %), PSRAM (sieve 84 % store
  misses, binary_trees 12 %) and loads in pointer chasing (binary_trees and quicksort hz.load 4.7 %).

### What was tricky to build
- A multi-instruction value's result comes from its last instruction: the clock counts sizes, so a `li` of a large
  constant before a load is not taken as filling the load's slot.

### What warrants a second pair of eyes
- `movable`: no value with a fixed register (`tk.regs` set by selection) is moved. The scheduler raised register
  pressure slightly in xorshift64 (s0 is used now, saved once outside the loop).

### What should be done in the future
- A barrier's use of the last value of a run (e.g. a branch on a just-loaded value) is not modelled.

### Code review instructions
- `apps/wasm/src/backend/rv32/sched.ts`; `compile.ts`.

### Technical details
- Model breakdown after this step (fraction of cycles, >= 0.5 %), from `08-sched.json`:
  fib retire 0.92, ret.miss 0.024, br.mis 0.023; sieve s.psram 0.84; matmul br.nobtb 0.111; nbody br.nobtb 0.072;
  mandelbrot br.nobtb 0.099; fannkuch br.mis 0.080; quicksort br.mis 0.121, hz.load 0.047; jacobi2d br.nobtb 0.055;
  binary_trees s.psram 0.063, d.psram 0.060, hz.load 0.047, br.mis 0.044.

## Step 7: Board session 1 — Steps 3-6 on the board, and the f64 helpers measured

First board session of R4: the engines firmware built from 968d28e and app-flashed, our 13 images built by
`p4.ts ours-build` from the same tree, `ours-suite` (5 runs, 1 warm-up each), then the f64 microbenchmarks of
script 83. Board against R3's board run: geomean 0.887 (the model predicted 0.890); against native 1.113x (R3:
1.254x). Every checksum agrees with the host and with R3.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Confirm every kept change on the board"; brief item 6 (measure the ROM's f64 helpers).
**Inferred user intent:** Board numbers, not only the model's.
**Commit (code):** N/A (results and scripts are committed with this diary step)

### What I did
- 02:29 `72-r3-firmware.sh engines` (build only; it waits for quiet and runs `p4.ts wasm-build`): rc 0,
  `p4wasm.bin binary size 0xc6170 bytes`.
- 02:31:15 `board-lock.sh acquire rv32-r4` ("acquired by rv32-r4"); app-flash with the script's idf.py arguments
  (`... -p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00 app-flash`, no --force): "Wrote 811376 bytes
  ... Hash of data verified."; `p4.ts info`: firmware `v0.2.0-141-g968d28e-dirty`, chip revision 103, 360 MHz.
- `p4.ts ours-build`, then `p4.ts ours-suite` (02:31:44-02:33:46, rc 0).
- `83-f64-microbench.ts build`, then `p4.ts ours f64-K 200000 1 5` for the nine kernels.
- 02:34:14 `board-lock.sh release rv32-r4` ("released by rv32-r4"). About 3 minutes on the board.
- `84-board-vs-model.py` (new): the session's rows against R3's board rows, native and the model.

### Why
- One session confirms four commits at once; each commit's own effect is the model's (which agreed per benchmark).

### What worked
- `various/r4-board/s1-968d28e-ours-runs.json`, through script 84:

  | benchmark | R3 Mcyc | now Mcyc | now / R3 (board) | now / R3 (model) | R3 / native | now / native |
  |---|--:|--:|--:|--:|--:|--:|
  | fib | 451.4 | 451.3 | 1.000 | 1.000 | 1.23 | 1.23 |
  | sieve | 1592.8 | 1573.2 | 0.988 | 0.984 | 1.03 | 1.02 |
  | matmul | 351.8 | 315.1 | 0.896 | 0.984 | 1.11 | 0.99 |
  | nbody | 365.8 | 357.7 | 0.978 | 0.995 | 1.04 | 1.02 |
  | mandelbrot | 373.1 | 375.2 | 1.006 | 0.999 | 0.95 | 0.96 |
  | fannkuch | 629.4 | 489.5 | 0.778 | 0.761 | 1.60 | 1.25 |
  | sha256 | 458.5 | 335.6 | 0.732 | 0.726 | 1.29 | 0.95 |
  | chacha20 | 384.4 | 362.7 | 0.943 | 0.941 | 1.08 | 1.01 |
  | crc32 | 593.4 | 371.0 | 0.625 | 0.625 | 1.68 | 1.05 |
  | quicksort | 464.7 | 450.3 | 0.969 | 0.927 | 1.29 | 1.25 |
  | xorshift64 | 411.5 | 351.3 | 0.854 | 0.854 | 1.14 | 0.97 |
  | jacobi2d | 380.0 | 366.8 | 0.965 | 0.983 | 1.05 | 1.01 |
  | binary_trees | 853.4 | 771.5 | 0.904 | 0.907 | 2.34 | 2.11 |
  | **geomean** | | | **0.887** | 0.890 | 1.254 | **1.113** |

- xorshift64 is now faster than native (0.97x) and than WAMR AOT (1.01x): the coordinator's finding, fixed.
- f64 helpers, cycles per call on the board (kernel minus the base loop, n = 200000) against the model's emulated
  libgcc (n = 20000): add 83.7 vs 119.2 (model/board 1.42), sub 88.3 vs 123.6 (1.40), mul 91.3 vs 228.7 (2.50),
  div 284.5 vs 237.2 (0.83), sqrt 726.0 vs 752.2 (1.04), lt 34.1 vs 44.6 (1.31), from-i32 71.8 vs 60.2 (0.84),
  to-i32 113.1 vs 166.1 (1.47). The ROM's multiply is the big difference (73 instructions against libgcc's 217).

### What didn't work
- `ours-suite` writes `apps/wasm/bench/results/<today>-picocalc-p4-ours-runs.json`, and today is R3's date
  (2026-12-06): it overwrote R3's committed file. Copied the new one to `various/r4-board/s1-968d28e-ours-runs.json`
  and restored R3's with `git checkout`. Later sessions do the same (or pass --no-write and keep the log).
- `83-f64-microbench.ts board` first failed with `TypeError: xs is not iterable`: each block has two `#JSON` lines
  (`w info`'s and `w bench`'s); it now takes the one with `"bench"`.

### What I learned
- The model's ratios matched the board per integer benchmark within a few percent (quicksort -4.3 %); the f64
  benchmarks gained more on the board than on the model (matmul 0.896 vs 0.984) because the model's emulated
  `__muldf3` is 2.5x the ROM's and dilutes the integer savings.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The board session used idf.py's app-flash directly with the arguments of `72-r3-firmware.sh engines --flash`
  after the script's build (the build had to wait for the coordinator's timing run and finished before I took the
  lease): same firmware, same command, partition table untouched.

### What should be done in the future
- `ours-suite --out FILE` instead of the fixed results name.

### Code review instructions
- `scripts/83-f64-microbench.ts`, `scripts/84-board-vs-model.py`; `various/r4-board/`.

### Technical details
- Board f64 log: kept as `various/r4-board/s1-f64.log`.

## Step 8: The cycle model's f64 costs, calibrated on the board

The model ran the toolchain's libgcc for f64 (helpers-lib.ts), the board the ROM's: the f64 benchmarks were 1.7-2.1x
high. `backend/rv32/rom-f64.ts` replaces the helpers in the model with host functions (JavaScript doubles: the same
IEEE results) that cost the cycles measured on the board in Step 7, less the call around them. At the full P4 n, the
f64 benchmarks' mean |error| against board session 1 goes from 87.9 % to 5.4 %; over all 13, 3.8 %.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief item 6: calibrate the model's f64 costs with the ROM's helpers measured on the
board, cycles per call.
**Inferred user intent:** A model that predicts the board for f64 code too, so later work can be measured off-board.
**Commit (code):** see the commit of this diary step (`rom-f64.ts`, scripts 81 and 83).

### What I did
- `rom-f64.ts`: hooks for __adddf3, __subdf3, __muldf3, __divdf3, sqrt, __floatsidf, __floatunsidf and the
  comparisons (libgcc's results for unordered operands); `stubF64Helpers(cm, cycles)` installs them with
  `CycleModel.stub`. Not used by any spec engine.
- `83-f64-microbench.ts calibrate`: the model with zero-cost hooks gives the cycles around each call (5.7-11.7); the
  hook costs are board minus those: __adddf3 74.0, __subdf3 78.6, __muldf3 82.6, __divdf3 275.8, sqrt 720.3,
  __floatsidf 64.1, comparisons 22.4 (lt's, for all six) → `various/r4-model/rom-f64-cycles.json`. By construction the
  kernels then match the board.
- `81-model-bench.ts --rom-f64 FILE`; runs at `--div 1` (the board's n) of session 1's images with and without hooks:
  `08-sched-div1-romf64.json`, `08-sched-div1-f64-libgcc.json`; comparison in `calibration-s1.json`.

### Why
- A per-call constant is the simplest model that the board can calibrate; the helpers' costs vary with operands
  (normalisation, cancellation), which a constant cannot follow.

### What worked
- Model against board session 1 at the board's n (Mcycles; error in parentheses):

  | benchmark | board | model, libgcc | model, ROM hooks |
  |---|--:|--:|--:|
  | matmul | 315.1 | 645.9 (+105.0 %) | 334.9 (+6.3 %) |
  | nbody | 357.7 | 641.9 (+79.5 %) | 308.9 (-13.6 %) |
  | mandelbrot | 375.2 | 753.1 (+100.7 %) | 376.4 (+0.3 %) |
  | jacobi2d | 366.8 | 610.7 (+66.5 %) | 362.2 (-1.3 %) |
  | fib | 451.3 | 477.1 (+5.7 %) | same |
  | sieve | 1573.2 | 1394.1 (-11.4 %) | same |
  | fannkuch, sha256, chacha20, crc32, xorshift64 | | within 0.7 % | same |
  | quicksort | 450.3 | 434.2 (-3.6 %) | same |
  | binary_trees | 771.5 | 804.3 (+4.2 %) | same |

  f64 mean |error| 87.9 % → 5.4 %; integer mean |error| 3.0 % (a mean, not a bound: sieve -11.4 %); all 13 3.8 %.

### What didn't work
- nbody stays 13.6 % low: its operands make the ROM's add/sub/mul slower than the microbenchmarks' (1.25 + 1e-7 and
  the like); a per-call constant does not capture that.

### What I learned
- The ROM's __muldf3 is 73 instructions and 91 cycles a call with the call; libgcc's 217 instructions. __divdf3 goes
  the other way (ROM 284 cycles, model 237).

### What was tricky to build
- Charging the hook its own cycles only: the calibration measures the call sequence with zero-cost hooks on the same
  model and subtracts it, so the model's call/return costs (ret.hit, moves) are not counted twice.

### What warrants a second pair of eyes
- The comparison helpers all take __ltdf2's measured cost; the conversions to integers (to-i32: 113 cycles on the
  board, compares plus __fixdfsi) are not hooked.

### What should be done in the future
- Operand-dependent costs (a few classes per helper) if f64 code becomes a target; for now 5 % is enough to rank changes.

### Code review instructions
- `apps/wasm/src/backend/rv32/rom-f64.ts`; `scripts/83-f64-microbench.ts` (calibrate), `scripts/81-model-bench.ts`
  (--rom-f64); `various/r4-model/rom-f64-cycles.json`, `calibration-s1.json`.

### Technical details
- N/A

## Step 9: Inlining small calls and one level of direct recursion

gcc -O2 inlines fib and binary_trees' recursions into themselves; we paid a full call per node. `rv32/inline.ts`
(first among prepareRv32's passes): small non-recursive callees (<= 30 values) are inlined at every call site, and a
self-recursive function (<= 80 values) gets a copy of its translated body at each call to itself. Model: fib 0.758,
binary_trees 0.921, the other images byte-identical; geomean 0.973.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief item 4: the largest gaps to native (binary_trees 2.34x, fib 1.23x), compared with
gcc -O2's code.
**Inferred user intent:** Close the call-heavy gaps.
**Commit (code):** d6e5397 — "apps/wasm rv32: inlining of small calls and of one level of direct recursion (CTK-007 R4)"

### What I did
- Read gcc's `bench_binary_trees.o` and `bench_fib.o` (objdump of the R3 firmware build, read only): check() is
  inlined nine levels deep, fib's recursion several levels with 13 callee-saved registers in play.
- `inline.ts`: phase 1 makes every copy from intact bodies (a function copied into itself must be copied before its
  own calls are rewritten); phase 2 splits each call's block (the values after the call move to a block whose
  parameters are the results; `ret` in the copy jumps there), maps the callee's `param` values to the arguments.
- Test in `rv32-legalize.test.ts`: a two-result callee, a trapping callee inlined twice, two-way recursion; same
  outcomes on the interpreter, `{ calls: 3, self: 2 }`.

### Why
- On the wasm IR, before unrolling and the bounds checks: the copies then get checks, merging and versioning like
  any code. In `rv32/`, not `opt/`: x86-64 untouched.

### What worked
- Model (`09-inline-part.json`, `09-inline.json`): fib 0.758, binary_trees 0.921. Gates: `rv32` (strict
  interpreter), `rv32-emu`, `test` pass.

### What didn't work
- First version mapped `param` values only when it met them in the entry block's values; they are not there
  (`f.params`), so the copy of fib compared the outer `n` (`%25 = i32.lt_u %0, %24`); found by printing the IR
  (`out/scratch/inl.ts`) before any test ran. Fixed by mapping `callee.params`.
- quicksort's recursion (144 values) inlined with MAX_SELF 160: 0.999 on the model for +1.1 KB; left at 80.

### What I learned
- After inlining, the remaining cost in fib was the frame of its base case (Step 10).

### What was tricky to build
- Self-inlining while the function is being changed: the snapshot holds the original values, and an erased call in
  it would be copied as garbage, hence the two phases.

### What warrants a second pair of eyes
- Stack exhaustion now happens later (fewer frames); spec's runaway recursions still trap (spec:rv32, rv32-emu).

### What should be done in the future
- Inlining bigger callees called once (sha256's compress, memset/memcpy) showed no profile reason here.

### Code review instructions
- `apps/wasm/src/rv32/inline.ts`, `prepare.ts`.

### Technical details
- N/A

## Step 10: Shrink-wrapping base cases

fib(1) paid the stack check and five saves and restores to return its argument. Return blocks small enough are now
copied per incoming edge (so a call-free path has its own parameters), entry-block constants used in one other block
move there, and the emitter leaves the frame out of blocks reached from the entry without passing a block that
needs it. fib's base case is 5 instructions. Model: fib 0.870 (on top of Step 9).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief item 4 (fib, binary_trees: call overhead).
**Inferred user intent:** Cheaper calls where the callee returns at once.
**Commit (code):** 9223b7d — "apps/wasm rv32: shrink-wrapping, with return blocks copied per path (CTK-007 R4)"

### What I did
- `rv32/retdup.ts` (prepare, after inline): copies of return blocks of at most 6 pure values; constant sinking out
  of the entry block.
- `emit.ts`: `needsFrame` per block (calls, stack words, spills, callee-saved registers read or written, edges into
  callee-saved parameters), `framed` = their closure over successors; when the entry is frameless and some
  frameless block returns: no prologue at the start, `ret` without epilogue in frameless blocks, edges into framed
  blocks through the prologue (in line before a framed block whose predecessors are all frameless, else a cold copy
  that jumps on); never through a jump table.
- Test in `rv32-emu.test.ts`: clang's fib shape; f(20) = 6765 both ways; f(1) under 8 instructions with retdup and
  more without.

### Why
- The allocator (shared `backend/common/regalloc.ts`) is untouched: the IR is shaped so that it gives the base case
  no callee-saved register.

### What worked
- Model (`10-wrap.json` against `09-inline.json`): fib 0.870, others 1.000; geomean 0.989. Gates: `rv32`,
  `rv32-emu`, `test` pass.

### What didn't work
- The first test used `n < 2 ? n : f(n-1) + f(n-2)`: f(1) still ran 17, then 18 instructions. Listings showed why:
  the entry block copied n into s0 (live across both calls) and, in the second shape, Wasm's zero-initialised local
  sat in the entry block in s0 (`c.li s0,0`). The constant sinking fixes the second; the first needs live-range
  splitting at the entry's branch (not done). binary_trees' base case writes the new node through a callee-saved
  register, so it keeps its frame (1.000 on the model).

### What I learned
- The shape clang gives fib (the accumulator loop) is the one that benefits; whether a function gets a frameless path
  depends on where the allocator puts values defined in the entry block.

### What was tricky to build
- Fall-through: a frameless block whose layout successor is framed must jump to the prologue (or fall into the
  in-line one): `startLab(next)` compares against the prologue's label.

### What warrants a second pair of eyes
- `needsFrame`'s list of frame-using ops (`call`, `calli`, `callr`, `outarg`, `resload`, `resreg`, `retstore`,
  `spill`, `reload`, `ldarg`), and the rule that an `inreg` of an argument register is frameless.

### What should be done in the future
- Split live ranges of entry-block values at the entry's branch (binary_trees, the general recursion shape).

### Code review instructions
- `apps/wasm/src/backend/rv32/emit.ts` (shrink-wrapping block, `dest`, `startLab`, the prologue copies),
  `apps/wasm/src/rv32/retdup.ts`.

### Technical details
- N/A

## Step 11: Board session 2 — the R4 build; the final table

The final build (9223b7d) on the board: geomean 0.856 of R3's cycles, 1.07x native (R3 1.25x, WAMR AOT 1.60x), every
checksum equal to native's, WAMR's and R3's. The model predicted 0.857. A spec subset on the board passes (v2: 9077
passed, 0 failed).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The final table `apps/wasm/bench/results/<date>-picocalc-p4-ours-r4.{json,md}` and a
spec subset on the board for the final build.
**Inferred user intent:** Board-confirmed R4 numbers.
**Commit (code):** see the commit of this diary step.

### What I did
- 02:51 `72-r3-firmware.sh engines` (rc 0, `p4wasm.bin binary size 0xc6170 bytes`).
- 02:53:34 `board-lock.sh acquire rv32-r4`; app-flash (same arguments as Step 7, no --force): "Hash of data
  verified."; `p4.ts info`: `v0.2.0-143-g9223b7d-dirty`; `p4.ts ours-build`; `p4.ts ours-suite` (to 02:55:58);
  `npm run spec:rv32-board -- v2 address memory_trap call fac loop br_table i64 f64 conversions memory memory_copy
  memory_fill float_memory left_to_right` (to 02:58:04): "v2: 9077 passed, 0 failed, 26 skipped ... scripts failing:
  none"; 02:58:08 `board-lock.sh release rv32-r4`. About 5 minutes on the board. No incident.
- Results copied to `various/r4-board/s2-9223b7d-ours-runs.json` and R3's file restored (as in Step 7); logs
  `board-s2.log`, `board-spec2.log`.
- `85-r4-table.py`: the table (native, WAMR AOT, R3 ours, R4 ours) → `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.{json,md}`.

### Why
- One table with the four columns the brief asks for, from the measured files only.

### What worked
- R4 / R3 per benchmark on the board (script 84 against the model's 10-wrap): fib 0.680 (model 0.660), sieve 0.987,
  matmul 0.896, nbody 0.976, mandelbrot 1.001, fannkuch 0.785, sha256 0.732, chacha20 0.943, crc32 0.625, quicksort
  0.969, xorshift64 0.854, jacobi2d 0.965, binary_trees 0.839; geomean 0.856 (model 0.857).
- Against native: fib 0.84x, sieve 1.02x, matmul 0.99x, nbody 1.02x, mandelbrot 0.96x, fannkuch 1.26x, sha256 0.95x,
  chacha20 1.01x, crc32 1.05x, quicksort 1.25x, xorshift64 0.97x, jacobi2d 1.01x, binary_trees 1.96x; geomean 1.07x.
  Against WAMR AOT 0.67 (every benchmark at or below WAMR; sieve 1.00).

### What didn't work
- N/A

### What I learned
- The model tracks the board's ratios within 4.3 % per benchmark for integer code (quicksort -4.3 %, fannkuch -3.1 %,
  fib -2.9 %); f64 benchmarks gain more on the board than on the uncalibrated model (Step 8).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The R3 columns are R3's measurements (same date, same firmware sources, not re-measured in this session).

### What should be done in the future
Ranked by expected gain on the board:
1. binary_trees (1.96x): split entry-block live ranges so the base cases go frameless; store x0 for zero stores
   (two `li a0, 0` per leaf); the two checks of a new node's stores (a call between them, so not merged).
2. quicksort (1.25x): branch mispredictions (12 % of the model's cycles) and load-use stalls (4.7 %) in the
   partition loop; compare with gcc's listing.
3. fannkuch (1.26x): branch mispredictions (8 %); its permutation loops after the constant-address change.
4. Zcmp push/pop (fewer prologue instructions) and hardware loops, once the ESP-IDF HWLOOP state across preemption is
   checked (brief item 5; not tried).
5. f64: the helpers dominate (matmul, nbody, mandelbrot, jacobi2d at 0.96-1.02x native); inline fast paths would be
   the next step.

### Code review instructions
- `scripts/85-r4-table.py`; `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.md`.

### Technical details
- N/A

## Step 12: Stores of 0 from x0; board session 3; what remains

The remaining gaps are instruction counts: on the board our instret over native's is 2.23 for binary_trees, 1.24 for
fannkuch and quicksort, and IPC matches native's (0.76/0.67, 0.89/0.91, 0.79/0.80). binary_trees' leaves stored two
nulls as `c.li a0, 0; ...; sw a0`; an integer store of the constant 0 now stores x0. Model: binary_trees 0.980, sieve
0.986. Board session 3 (366bce6): binary_trees 0.986, sieve 0.997, fannkuch 0.991 of session 2; geomean 0.998. The
final table is now this build's: 1.07x native, R4/R3 0.855, R4/WAMR 0.67, every checksum equal.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief item 4 (the largest gaps to native), the item ranked first in Step 11.
**Inferred user intent:** Fewer instructions where we trail native.
**Commit (code):** 366bce6 — "apps/wasm rv32: stores of the constant 0 store x0 (CTK-007 R4)"

### What I did
- Board instret against native per benchmark (from session 2's and R3's native results files) to see where the gap
  is: instructions, not stalls.
- MIR ops `storez` and `storekz` (ir.ts); select.ts's `store` picks them for an integer store of `li 0`; emit.ts
  stores `zero`. Test in rv32-emu.test.ts: the image holds `sw zero, 0(t6)` and `sb zero, 5(t6)`, and the memory
  afterwards is right.
- Gates `rv32`, `rv32-emu`, `test` (03:03-03:05) pass; model `11-x0-part.json` (the 4 changed images), `11-x0.json`.
- Board session 3: 03:08:08 `board-lock.sh acquire rv32-r4` (after `72-r3-firmware.sh engines`, rc 0); app-flash
  "Hash of data verified."; `p4.ts info` `v0.2.0-146-g366bce6`; `ours-build`; `ours-suite` (to 03:10:26);
  `npm run spec:rv32-board -- v2 address memory_trap call fac i32 i64 traps linking memory memory_fill left_to_right`:
  "v2: 1744 passed, 0 failed, 11 skipped ... scripts failing: none"; 03:10:53 release. No incident. Results in
  `various/r4-board/s3-366bce6-ours-runs.json` (R3's file restored), logs `board-s3.log`, `board-spec3.log`.
- `85-r4-table.py` rerun on session 3: `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.{json,md}` now at 366bce6.

### Why
- The cheapest instruction saving left in binary_trees' leaves (two per leaf).

### What worked
- Board, session 3 over session 2: binary_trees 0.986 (716.0 → 705.9 Mcycles, 1.93x native), sieve 0.997, fannkuch
  0.991, others within ±0.1 %; all checksums equal.

### What didn't work
- N/A

### What I learned
- Read from the listings (`out/img-11-x0`), what the remaining instructions are:
  - quicksort's partition scans are 6 instructions per element against gcc's 3: `addi i; addi addr; bgeu addr, s10;
    add t6, s11, addr; lw; bltu`. The check needs no versioning trip count we have (a sentinel loop), and comparing
    addresses instead of i and j (dropping i) is not exact for i32 indices without ranges for them.
  - fannkuch's flip loop is 16 instructions per swap against gcc's 7: two checks, four `add t6, s11, r` (the load
    and the store to the same address each add), three counter updates and a copy. Its i and j converge, which
    loop versioning (opt/checks.ts) does not handle; the swap's addresses could be shared between the load and the
    store if the native address were an IR value instead of the emitter's t6.
  - binary_trees: per node a check and an add before each access, plus the call; the second store to the same node
    (`sw ..., 4`) re-checks what the first check's fast test already proved, but the first check's cold path is exact
    for 4 bytes, so dropping the second needs the cold path to continue in a copy of the code in between.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `storez` is under `fold` (as the other address foldings), so `fold: false` keeps the old code.

### What should be done in the future
This replaces Step 11's list (its first item's x0 part is done). Ranked by expected gain on the board:
1. The native address as an IR value (`add s11, r` selected, not emitted): a load and a store to one address share
   it (fannkuch's swap, read-modify-writes), and in modules without memory.grow s11 never changes, so it could also
   be shared across calls and hoisted. Expected: fannkuch's flip loop 16 → 14, more with the counters.
2. Loop versioning for converging induction variables (`for (i = 0, j = k; i < j; i++, j--)`): one check of
   [base, base + 4k] before the loop (shared opt/checks.ts; x86-64 gains too).
3. binary_trees (1.93x): the entry-block live ranges split so base cases go frameless; the second check of a node
   dropped with a cold-path continuation.
4. quicksort (1.25x): nothing exact at hand for the sentinel scans; mispredicted branches are as native's.
5. Zcmp push/pop and hardware loops (brief item 5; not tried, the ESP-IDF HWLOOP state across preemption unchecked).
6. f64 inline fast paths (the helpers dominate matmul, nbody, mandelbrot, jacobi2d, already 0.96-1.02x native).

### Code review instructions
- `apps/wasm/src/backend/rv32/{ir,select,emit}.ts` (storez, storekz); the test at the end of `test/rv32-emu.test.ts`.

### Technical details
- Board instret ours/native (session 2): fib 0.83, sieve 1.47, matmul 0.99, nbody 1.02, mandelbrot 0.97, fannkuch
  1.24, sha256 0.93, chacha20 1.00, crc32 1.16, quicksort 1.24, xorshift64 0.97, jacobi2d 1.01, binary_trees 2.23.
