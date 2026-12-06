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
