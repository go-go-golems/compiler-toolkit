---
Title: 'Diary: phase 4b, backend and optimizer'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T05:46:47.014564202-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 4b, backend and optimizer

## Step 1: The brief, the reading, and a baseline kernel run of 0e7a9fa

The coordinator gave me phase 4b of CTK-015 in the worktree `compiler-toolkit-wt/p4b`, branch `ctk-015/p4b-backend`,
from origin/main 0e7a9fa (phase 4a merged as PR #16): the backend and optimizer items phase 4a's diary left (Step 8,
"For phase 4b"), plus three optimizer items from an analysis of doomgeneric's `cmap_to_fb`, and Doom's renderer on
RV32. Targets are reported, not gated: kernels below 1.181 (aim 1.12), programs no worse than 1.526, Doom's game ms on
the P4 closer to gcc's 9.6. I started a baseline kernel run of the unchanged tree on uu before touching code, so later
runs have an in-run baseline (`--extra ctkc-base=…`).

### Prompt Context
**User prompt (verbatim):** "phase 4b?" (the user, right after PR #16 merged, as relayed by the coordinator)
**Assistant interpretation:** the coordinator's brief, abridged: "You are implementing **CTK-015 phase 4b** in the
compiler-toolkit monorepo: the backend and optimizer work left after phase 4a. … ## Scope, in order of expected value
(measure before and after each) 1. **Loop header alignment** in the x86-64 emitter, and AArch64 where it pays. … 2.
**Selects:** materialize conditions with cmp+cmov instead of setcc/movzx/test. - Revisit the loop-carried select
heuristic … 3. **Spills in large inlined functions.** … 4. **Shrink-wrapping:** fib's leaf path … 5. **Attributes:**
`noinline` and `noipa` must reach the mid inliner. 6. **Optimizer items** from an analysis of doomgeneric's
`cmap_to_fb` … non-escaping global alias rule … Speculative LICM … Loop unswitching … 7. **RV32: Doom's game code on
the P4** (1.59× gcc). … ## Targets … **Kernels:** a geometric mean clearly below 1.181. Aim for 1.12 or better. …
**Programs:** no regression from 1.526 … ## Gates (native only by default …) … **At the end:** **one** `npm run gate --
full` … **Csmith:** at least 300 programs on the final tree … Don't push, open PRs or merge into main."
**Inferred user intent:** ctk-c's native code closer to clang and gcc, on x86-64 and on the P4, with the shared
optimizer improved where Doom shows it is weak.
**Commit (code):** N/A

### What I did
- Read AGENTS.md ("How much to run", "Refactors"), the design doc §6-§7, log/06 (Step 8's list for phase 4b, the
  sieve layout experiment of Step 6), packages/mid/src/opt/pipeline.ts, the x86-64 emitter
  (apps/wasm/src/backend/x64/emit.ts) and the common block layout (common/layout.ts), tools/bench and tools/uu's
  READMEs and script 16.
- docmgr named this diary `07-diary-phase-4b-backend-and-optimizer.md`; renamed to the brief's
  `08-diary-phase4b-backend.md` (07 is taken on another branch).
- Baseline kernel timing of the unchanged tree (0e7a9fa), detached on uu:
  `scripts/16-uu-bench-detached.sh start . p4b p4b-k0 --builds clang,ours,ctkc --rounds 3 --work
  /home/manuel/ctk-uu/results/p4b-k0-work` (pid 765020). Its ctkc and ours objects stay in that work directory for
  later runs' `--extra`.

### Why
- Every later number is compared in the same run against the base tree's objects, not against a run of another day.

### What worked
- N/A yet.

### What didn't work
- N/A

### What I learned
- The emitter aligns functions (`.p2align 4`), never a block. layoutBlocks may put a loop's latch block before its
  header (one branch per iteration), so the block to align is the loop's first block in the layout, not always its
  header.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- uu was shared with `libcdoom`'s Csmith run (4 jobs) at the start.

## Step 2: Loop alignment, cmp + cmov, the carried step, the select heuristic, frame slots (items 1-3)

Five changes, each committed on its own so that one timed run can compare them (script 21 builds the kernel objects
of each state of the tree on uu; the timed run takes them as `--extra` builds). The backend got loop-top alignment
(x86-64 and AArch64) and integer compares fused into every select and branch that uses them; the optimizer stopped
folding `(j - 1) + 1` back to the previous j round a loop (quicksort's copy on the back edge) and keeps a loop-carried
select a branch only when its condition reads the carried value (huffbench); legalizeMid puts a frame slot's offset
into the accesses at it instead of keeping one address per slot live through the function.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** items 1, 2 and the quicksort and frame-slot parts of 3, measured per change.
**Inferred user intent:** the kernels' geometric mean well below 1.181 without losing the programs.
**Commit (code):** 8a3213f — "x86-64 and AArch64 emitters align each loop's first block to 16 bytes"; 6ce63cb —
"x86-64: a select or branch on an integer compare does the compare again, wherever the compare is"; a1fc5c0 —
"simplify: (x + a) + b is not folded when x + a is x's next value round a loop"; 9ce9f18 — "simplify: a select round a
loop stays a branch only when its condition reads the carried value"; 9727981 — "legalizeMid: accesses at a frame slot
read fp with the slot's offset; other uses of its address are made per block"

### What I did
- common/layout.ts `loopTops(fn, order)`: per loop, the first of its blocks in the emitted order; x64/emit.ts and
  a64/emit.ts put `.p2align 4` before it.
- x64/select.ts: `br` fuses a setcc/setcci/settest also when its value has other uses or is in another block (REDO);
  `select` always becomes cmovc/cmovci for those three (settest as `cmp x, 0`). quicksort's median of three is now
  `cmp; cmovb` five times.
- simplify.ts `carriedStep(x, next)`: `(x + a) + b` is left alone when x is a block parameter and `x + a` its argument
  on an edge into x's block. quicksort's partition loops lost `mov r14, rbp` on both back edges.
- simplify.ts `carried(J, which, c)`: a join's would-be selects stay a branch only when the branch condition reads
  (through operands, at most 64 values) the header parameter that J's back edge feeds.
- legalize.ts layoutFrame: an access with the slot as its address reads fp with the slot's offset added to its own;
  other uses get `fp + off` at the start of their block (in the frame's own block after fp), once per block.
- Script 21 (`21-uu-kernel-variant.sh WORKTREE NAME VARIANT`): the tree as it is to ~/ctk-uu/p4b, kernel objects of
  ours and ctkc into `~/ctk-uu/results/VARIANT-work`. Variants: v1 = 8a3213f, v2 = 6ce63cb, v3 = a1fc5c0, v4 = 9727981
  (with 9ce9f18). Timed run p4b-k1 started with clang, ours-base, ours-v2, ctkc-base, ctkc-v1 … ctkc-v4.
- Tests: apps/wasm layout.test.ts "the loop's first block is aligned", "select: cmp + cmov on a compare used twice, and
  on eqz" (+ native outcomes); packages/mid opt.test.ts "`(j - 1) + 1` after a `do j--; while (…)` loop is not
  folded", "a select round a loop stays a branch only when its condition reads the carried value"; frames.test.ts
  "legalizeMid: an access at a slot reads the frame pointer with the slot's offset". Each was run against the code
  before its change and failed there (the select heuristic's also with no rule at all).

### Why
- Alignment: log/06 Step 6's experiment (sieve 590 against 412 ms from position alone).
- The carried-select rule: LLVM's x86 cmov conversion is about the critical path through the cmov; a condition that
  does not depend on the carried value adds only the cmov's latency to the chain.

### What worked
- packages/mid 46, apps/wasm 267, apps/c 175 (all `fail 0`); `bench.ts check --builds clang,ours,ctkc`: `check: 39 of
  39 cells equal clang's results`; real-world natively on the laptop (CoreMark 5/5, Embench 19/19, cJSON 22/22, zlib
  7/7, SQLite 4/4, Lua 8/8, QuickJS 8/8).

### What didn't work
- My first select test used `I['i32.shr_u']`, which test/asm.ts does not have: `TypeError: I.i32.shr_u is not
  iterable`; rewritten with `i32.rotl`.
- The first slot test compared a slot-address difference before and after legalization: `actual: [ [ 12 ], [ 8 ] ],
  expected: [ [ 12 ], [ -4 ] ]` (the interpreter and legalizeMid lay slots out differently); rewritten so its result
  does not depend on the layout.

### What I learned
- The baseline run p4b-k0 (0e7a9fa, 3 rounds, 3792–3794 MHz) gave ctkc 1.162 and ours 1.136; binary_trees moved to
  0.82 from phase 4a's 0.99 with no change of code, so single kernels move by layout and allocation luck.

### What was tricky to build
- Rematerializing slot addresses: a use's block may hold several uses in any order of `s.uses`, so the add goes at
  the block's start, not before the first use found.

### What warrants a second pair of eyes
- The select fusion lengthens the live ranges of a compare's operands to every select and branch that uses it.

### What should be done in the future
- N/A

### Code review instructions
- `git show 8a3213f 6ce63cb a1fc5c0 9ce9f18 9727981`.

### Technical details
- `scripts/16-uu-bench-detached.sh start . p4b p4b-k1 --builds clang --rounds 3 --work …/p4b-k1-work --extra
  ours-base=…/p4b-k0-work/ours --extra ours-v2=…/p4b-v2-work/ours --extra ctkc-base=…/p4b-k0-work/ctkc --extra
  ctkc-v1=… --extra ctkc-v2=… --extra ctkc-v3=… --extra ctkc-v4=…`.

## Step 3: Shrink-wrapping on x86-64, noinline, and the cmap_to_fb items (items 4-6)

fib's leaf path now returns without touching the frame: the entry block's values get a copy (a `split`, which the
allocator does not coalesce) at the first block of the path that calls, and the prologue moves there. noinline and
noipa reach mid's inliner. For the doomgeneric loop, the optimizer gained a whole-program alias rule for static
objects whose address never escapes, mod sets for calls, speculative LICM of loads inside static objects, loop
unswitching, and forwarding of a word store's parts to narrow loads (with removal of slots that are then only
written). The reduced cmap_to_fb now loads its settings once, before three copies of the pixel loop.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** items 4, 5 and 6, with a test per rule that fails when the rule is broken.
**Inferred user intent:** fib at clang's shape; the optimizer's weak points that Doom's game code shows, fixed in the
shared optimizer.
**Commit (code):** 27ea738 — "x86-64 shrink-wrapping: an early exit from the entry returns without saving registers or
making the frame"; afdb82f — "noinline and noipa reach mid's inliner (meta.noinline)"; 0334780 — "mid optimizer:
non-escaping static objects, call mod sets, speculative LICM, loop unswitching, word-store parts"

### What I did
- x64/shrink.ts: `splitEntry` before allocation (the entry ends in a two-way branch to an exit region of at most 4
  blocks without calls that only the entry reaches, and to P whose only predecessor is the entry; P's region calls;
  each entry value read beyond the entry and the exit gets `split` at P's start); `prologueBlock` after allocation
  (P when nothing outside P's region needs the frame: a callee-saved register, a spill, a call, a stack argument; and
  the rest never enters P's region). The emitter emits the prologue at P (before P's edge copies, which may write
  callee-saved registers), never forwards P, and returns outside P's region without the epilogue. compileMid runs
  RV32's duplicateReturns on x86-64 too, so a join that returns is per path (a Wasm `if` with a result). I found
  afterwards that RV32 already has the same scheme (rv32/wrapsplit.ts and its emitter); the x86-64 one is separate code.
- fib's code is now clang's: `cmp edi, 2; jb .Lleaf; push rbx; push rbp; …` and the leaf `mov rax, rdi; ret`.
- noinline/noipa: FnAttrs.noinline in sema, `meta.noinline` in lower.ts, skipped in inlineCalls.
- Item 6 (see the commit message for the full list): alias.ts globalEscapes/GlobalEscapes/modSets and the rule in
  mayAlias; licm.ts inObject and calls as writes with mod sets; unswitch.ts; gvn.ts PARTS; util.ts deadSlots; ctk-c's
  Lowered.addressedInData (lower.ts addrOf) passed as `wholeProgram`.
- The reduced cmap_to_fb (/tmp, then as an apps/c test): before, the loop re-read bits_per_pixel up to three times per
  pixel and copied each color through a stack slot; after, five loads before the loop, three loop copies, no slot,
  and no frame on the empty path. gcc -O2, ctk-c native and ctk-c on the interpreter all exit 64.

### Why
- A load of a global across a call blocked LICM entirely (`calls` flag); Doom's I_Error is not noreturn, so the
  else-arm's call kept every setting in the loop until calls carried mod sets.

### What worked
- Each new test fails with its rule broken (checked by editing the rule out, one at a time): rule off → both
  whole-program tests; escapes ignored → the whole-program test and the random-function test; empty mod sets → the call
  test; no speculation → the LICM test; no unswitching → the unswitch test; no parts → the GVN test; lower.ts not
  recording data addresses → the cmap_to_fb test.
- packages/mid 51, apps/wasm 267, apps/c 176; real-world natively: CoreMark 5/5, Embench 19/19, cJSON 22/22, zlib 7/7,
  SQLite 4/4, Lua 8/8, QuickJS 8/8.

### What didn't work
- First shrink-wrap test (a Wasm `if` with a result): the exit was a join of both paths, so no early exit; fixed by
  running duplicateReturns on x86-64.
- First whole-program test put the escaping and the non-escaping function in one module: `f: the load of G[1]
  leaves … actual: 1, expected: 0`. Correct behaviour (escape is per program); split into two modules.
- First cmap_to_fb C test: `Error [UBError]: i32.store: operand 0 is poison` — my output buffer was too small for
  fb_scaling 4; and with `fbp = &s_Fb` unused, fbp was never emitted, so s_Fb's address was in no data (correctly
  so); the test now uses fbp.

### What I learned
- ctk-c emits only the static data reachable from code, so an unused initializer cannot make an object escape.

### What was tricky to build
- GlobalEscapes: strength reduction makes new block parameters of object addresses after the escapes were computed;
  each pass therefore recomputes the escapes of the function it changes, while the other functions' sets stay valid.
- Mod sets: computed once after inlining; they only shrink as the optimizer runs.

### What warrants a second pair of eyes
- The whole-program rule trusts that no pointer into a static object is made from an integer (linker symbols such as
  `__data_end`, or a conservative scan of the data section, would break it).
- Unswitching doubles a loop (at most 160 values, 3 per function).

### What should be done in the future
- A dead-loop deletion (the 16-bpp copy with fb_scaling ≤ 0 still counts its pixels).

### Code review instructions
- `git show 27ea738 afdb82f 0334780`; tests in packages/mid/test/opt.test.ts (whole program, licm, unswitch, gvn),
  apps/wasm/test/layout.test.ts (shrink-wrapping), apps/c/test/compile.test.ts (noinline, cmap_to_fb).

### Technical details
- `node … scripts/17-ctkc-asm.ts /tmp/p4b/cmap.c cmap_to_fb` prints the function.

## Step 4: The variant kernel run, Doom's RV32 code against gcc, t6 reuse and scalar promotion (item 7)

The variant run (p4b-k1) times the tree at each commit of Steps 2-3 against the base: the x86-64 backend items move
`ours` (clang's Wasm through our backend) from 1.135 to 1.100, while ctk-c's kernels move only from 1.165 to 1.151
(the optimizer items of Step 3 target Doom, not the kernels). For item 7 I compared ctk-c's RV32 code for Doom's
renderer with `riscv32-esp-elf-gcc -O2`'s, function by function: ctk-c's code is 3-6 times gcc's instruction count,
mostly from the sandbox (bounds checks, `s11 +` on every address) and from static data addressed with three
instructions per access. Two fixes so far: the RV32 emitter reuses t6 = s11 + hi across constant addresses
(3ce3622), and a scalar-promotion pass keeps Doom's per-column globals in registers through loops (4dcc361).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** item 7: compare R_DrawColumn, R_DrawSpan and the other hot functions with gcc -O2
statically, fix what the backend or optimizer gets wrong, measure on the board once at the end.
**Inferred user intent:** Doom's game ms on the P4 closer to gcc's 9.6 ms.
**Commit (code):** 3ce3622 — "RV32 emitter: constant addresses with the same upper part share t6 = s11 + hi";
4dcc361 — "mid optimizer: scalar promotion of static words in loops; calls carry read sets, indirect calls the table's"

### What I did
- Fetched p4b-k1 (`scripts/16-uu-bench-detached.sh fetch p4b-k1 various/mid4b-timing`): 3 rounds, CPU 15, 3791-3797 MHz.

  | build | geomean | notes |
  |---|---:|---|
  | ours-base (0e7a9fa) | 1.135 | |
  | ours-v2 (6ce63cb: alignment, cmov) | 1.100 | binary_trees 1.01 → 0.67, fib 1.17 → 1.13 |
  | ctkc-base (0e7a9fa) | 1.165 | |
  | ctkc-v1 (8a3213f, alignment) | 1.149 | jacobi2d 1.45 → 1.37 |
  | ctkc-v2 (6ce63cb, cmov) | 1.152 | |
  | ctkc-v3 (a1fc5c0, carried step) | 1.147 | quicksort 1.04 → 1.03 |
  | ctkc-v4 (9727981, select heuristic + frame slots) | 1.151 | |

- A scratch worktree `../p4b-doom` (detached at ctk-018/libc-doom e952f1d, with this branch merged in, uncommitted;
  conflicts in apps/c/src/sema.ts, apps/c/src/tast.ts and packages/mid/test/frames.test.ts, resolved by keeping both
  sides) builds Doom's mid with this branch's compiler: `node … apps/c/realworld/doom/build.ts --out /tmp/p4b/doom-new`.
- `scripts/22-rv32-asm.ts TREE FILE.mid NAMES [--stats]` prints functions of a .mid program as the RV32 backend of TREE
  compiles them (instructions, spill slots, frame, code bytes).
- gcc: `riscv32-esp-elf-gcc -O2 -w -march=rv32imafc_zicsr_zifencei -mabi=ilp32f -DCMAP256=1 -DNORMALUNIX -DLINUX
  -D_DEFAULT_SOURCE -DDOOMGENERIC_RESX=320 -DDOOMGENERIC_RESY=200 -I$D -S $D/r_draw.c` (and r_segs, r_plane, r_main,
  r_bsp, r_things, p_map) into /tmp/p4b/gcc, the flags of CTK-019's gccdoom component.
- Static instruction counts (whole function, cold paths included):

  | function | gcc -O2 | libc-doom e952f1d | + Steps 2-3 | + t6 reuse | + promotion |
  |---|---:|---:|---:|---:|---:|
  | R_DrawColumn | 65 | 225 | 214 | 200 | 200 |
  | R_DrawSpan | 83 | 240 | 228 | 210 | 210 |
  | R_RenderSegLoop | 302 | 1657 | 1633 | 1463 | 1322 (27 spill slots) |
  | R_StoreWallRange | 678 | 2321 | 2148 | 1954 | 1954 |
  | R_MapPlane | 145 | 414 | 414 | 400 | 400 |
  | R_DrawMaskedColumn | 89 | 396 | 396 | 352 | 289 |
  | R_PointToAngle | 113 | 235 | 235 | 233 | 233 |
  | code bytes (whole image) | | 604,044 | 597,332 | 589,068 | 594,464 |

- R_DrawColumn's inner loop: gcc's is 13 instructions and reloads dc_source and dc_colormap every pixel (they are
  globals and the store through `dest` may alias them in C). Ours before Step 3 reloaded them too; with the
  whole-program rule they leave the loop, and the natBase copy of the loop has 11 instructions with one check
  (`bgeu a1, s10` for the store). The per-call overhead is the rest: the shadow-stack frame for I_Error's varargs
  slot, made on entry even on the fast path, and every global at `li t6, 4096; add t6, t6, s11; lw x, -NNNN(t6)`.
- t6 reuse (rv32/emit.ts constRef): the emitter remembers that t6 = s11 + hi until an instruction writes t6, a call,
  or a label; out-of-line code restores the fast path's state.
- Scalar promotion (opt/promote.ts): see the commit message. alias.ts's mod sets became read and write sets
  (`effectSets`), and an indirect call reaches the table's functions of its type when ctk-c passes its table
  (`wholeProgram.tableFunctions`, Lowered.tableFunctions), instead of everything (R_RenderSegLoop calls colfunc).

### Why
- R_RenderSegLoop is the per-column loop of wall drawing; it loaded and stored rw_x, rw_scale, topfrac, bottomfrac and
  others several times per column, and each access cost three instructions plus a bounds check where not natBase.

### What worked
- Doom's frame hashes with promotion: `realworld.ts run doom --engines native` 17/17 runs pass ("reference": "same").
- Real-world natively with promotion: CoreMark 5/5, Embench 19/19, cJSON 22/22, zlib 7/7, SQLite 4/4, Lua 8/8,
  QuickJS 8/8; packages/mid 52, apps/c 176, apps/wasm 267.
- The promotion test fails with the pass off (`f: G's accesses in the loop … actual: 2, expected: 0`) and with callee
  reads ignored (`actual: 0, expected: 2` for h).

### What didn't work
- First promotion test put the escaping case in the same module: G then escapes program-wide and nothing is promoted
  (`f: G's accesses in the loop actual: 2, expected: 0`); the escaping function is now a program of its own.
- First call of script 22 with a quoted `"TREE FILE"` pair: zsh passes it as one argument
  (`Cannot find module '…/libc-doom /tmp/p4b/doom-base/doom.mid/apps/c/src/midfile.ts'`).
- Script 22 looked up names with `prog.ir.fn(n)`: `TypeError: module has no function 'FixedMul'` (inlined away); it
  now skips names that are not there.
- Computing the indirect-call reach sets for every query made Doom's compile 14.8 s (from 6.6 s); cached by type, 6.6 s.

### What I learned
- gcc -O2 reloads dc_source/dc_colormap in R_DrawColumn's loop (C aliasing of `byte *` stores); the whole-program
  rule does better than gcc there. The gap is the sandbox and the address materialization, not the loop body.

### What was tricky to build
- Promotion uses the SSA updater with blocks sealed as their predecessors are filled (the header waits for its
  latches); exits shared with outside paths get blocks of their own first, so the exit store runs only from the loop.

### What warrants a second pair of eyes
- R_RenderSegLoop went from 0 to 27 spill slots after promotion (more values live across the colfunc calls than RV32 has
  callee-saved registers outside s9-s11). Whether that wins is for the board to say: the A/B image without promotion
  (`CTK_OPT_SKIP=promote`) is part of the board session.

### What should be done in the future
- The shadow-stack frame on R_DrawColumn's fast path (shrink-wrapping of the shadow stack, not just of registers).

### Code review instructions
- `git show 3ce3622 4dcc361`; test: packages/mid/test/opt.test.ts 'promote: …'.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/22-rv32-asm.ts ../p4b-doom /tmp/p4b/doom-new2/doom.mid R_RenderSegLoop`

## Step 5: memset idiom, lea scales, t6 across fallthrough, trace-repl, and Doom on the board

Three more code changes, then the board. The sieve kernel's fill loop becomes memory.fill (the runtime's memset), the
x86-64 selector folds a shared `j << 3` into each lea (matmul's inner loop: 8 instructions per two elements instead of
10), and the RV32 emitter keeps t6 = s11 + hi across a label that only the previous block reaches. On the coordinator's
request I captured clang 18's pipeline for Doom's renderer with trace-repl. On the board, Doom's game code went from
15.02 ms a frame (libc-doom e952f1d's compiler) to 12.47 ms against gcc's 9.57 ms: 1.57× gcc to 1.30×.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator relayed mid-task: "The user asked whether we're using
**trace-repl**, their "LLVM debug JS API". Please use it for item 7 and for the per-call-overhead work." (with the
suggested captures of r_draw.c, r_segs.c and r_plane.c for riscv32 and wasm32 at -O2 and the timelines of
R_DrawColumn, R_DrawSpan, R_RenderSegLoop and R_StoreWallRange).
**Assistant interpretation:** finish item 7 with the trace-repl evidence, measure Doom on the board once.
**Inferred user intent:** know which of LLVM's passes cover the cost that ctk-c's RV32 code still pays.
**Commit (code):** e892f19 — "mid optimizer: a loop that stores one value at consecutive addresses becomes
memory.fill"; f7f1635 — "x86-64: a shift by 1-3 that only adds read is each add's lea scale, also when several adds
share it" (reverted in 28efdc4, Step 6); 3b54c20 — "RV32 emitter: t6 = s11 + hi survives a label that only the block just emitted reaches";
72b826c — "gate: minimums for phase 4b's tests (packages/mid 53, apps/c 176, apps/wasm 260/262)"

### What I did
- Looked at the kernels furthest from clang (sieve 1.54, matmul 1.51, jacobi2d 1.37): ctk-c's sieve loops are already
  tight; clang's advantage is memset for the fill and a vectorized count. matmul and jacobi2d are vectorized by our
  backend already; matmul's loop paid a `mov, shl` for j*8 shared by two row addresses.
- opt/idiom.ts (see the commit message); x64/select.ts `scaled()`: a shift whose users are all adds of its width.
- rv32/emit.ts: a block label keeps t6Base when the block's one incoming edge is from the block emitted just before it
  (not after a `.pro` prologue label).
- trace-repl: `scripts/23-trace-doom-render.sh DOOMGENERIC_DIR` captures r_draw.c, r_segs.c and r_plane.c (linked) for
  riscv32 and wasm32 at -O2 with gccdoom's defines (headers: ESP-IDF's newlib) and prints each hot function's
  middle- and back-end pass timeline; output in `various/mid4b-trace/doom-render-passes.md` (the 4.4 MB capture stays in
  /tmp/p4b/trace/doom-render, reproducible).
- Board (lease p4b 07:01-07:09; firmware ../p4b-doom's p4wasm, `idf.py -B build-doom … app-flash`, chip v1.3, no
  --force): images on the card through `p4.ts put` (doom = 3b54c20's compiler; slot doom-noopt = the base, then the
  no-promotion image), `p4.ts timedemo --no-lcd --image …` and `p4.ts gcc-timedemo --no-lcd`. Record:
  `various/mid4b-timing/p4b-board-doom.txt`.

  | image | fps | game ms/frame | × gcc |
  |---|---:|---:|---:|
  | base (libc-doom e952f1d's compiler) | 66.60 | 15.02 | 1.57 |
  | phase 4b without promotion (CTK_OPT_SKIP=promote) | 78.68 | 12.71 | 1.33 |
  | phase 4b (3b54c20) | 80.17 | 12.47 | 1.30 |
  | gcc -O2 (gccdoom) | 104.53 | 9.57 | 1.00 |

  (2664 gametics, freedoom2 DEMO1, LCD off: ms/frame = 1000/fps is all game code; the base agrees with CTK-019's
  15.2 ms.)

### Why
- The board result decides the open question of Step 4: promotion is worth 0.24 ms a frame (2%) despite its spills.

### What worked
- Real-world natively with idiom and lea: CoreMark 5/5, Embench 19/19, cJSON 22/22, zlib 7/7, SQLite 4/4, Lua 8/8,
  QuickJS 8/8; Doom natively 8/8 frame-hash runs. With the t6 change on the RV32 emulator: CoreMark 5/5, Embench
  19/19, cJSON 22/22, zlib 6/6. packages/mid 53, apps/wasm 267.
- The idiom test fails three ways: pass off, end = n instead of the do-while count, non-splat constants accepted.

### What didn't work
- First capture without a sysroot: `doomdef.h:23:10: fatal error: 'stdio.h' file not found`; with newlib's headers the
  wasm32 variant failed with `machine/ieeefp.h:522:2: error: Endianess not declared!!` (fixed with
  -D__IEEE_LITTLE_ENDIAN). The script's first version passed `--format markdown`, which `passes` refuses (it printed
  its help); it now prints the default tables.
- The idiom test first passed `skip: new Set([...])`; tsc: `Type 'Set<string>' is missing the following properties
  from type 'readonly string[]'`.

### What I learned (trace-repl)
- R_RenderSegLoop: LLVM does not promote rw_x and the others either (the colfunc call may write any global in C);
  SimplifyCFG sinks 4 stores. Its back end hoists 33 `lui` (global address high parts) out of the loop in
  early-machinelicm and the greedy allocator rematerializes 14 of them under pressure, with 2 spills; prologepilog saves
  13 callee-saved registers. That is our t6 reuse made loop-wide: an item for the RV32 backend (a static-data base as a
  value the allocator can hoist and rematerialize, instead of the emitter's t6 cache).
- R_DrawColumn: no shrink-wrapping in LLVM either (prologepilog adds 4 saves at the entry). I_Error's varargs cost no
  frame in LLVM: RV32 passes them in a0-a7; ours go through a shadow-stack buffer made at entry. SROA removes 5 allocas.
  The buffer costs 5 instructions per call; R_DrawColumn runs about once per drawn column, so that is well under 1% of
  a frame: listed, not done.

### What was tricky to build
- The t6 state at a label: a block's one incoming edge from the previous block can be its fallthrough or its own
  branch; both leave t6 as the block's end does, since constRef is not used in terminators after a branch.

### What warrants a second pair of eyes
- idiom.ts's count for signed loops with a start near INT_MAX (the wrap arithmetic matches the loop's, by the same
  modulo-2^32 argument as unsigned; tested only with small values).

### What should be done in the future
- Per item: R_RenderSegLoop's spills after promotion (RV32 has 9 allocatable callee-saved registers, s0-s8); the
  shadow-stack buffer for varargs made only on the path that calls; static-data bases hoisted per loop.

### Code review instructions
- `git show e892f19 f7f1635 3b54c20 72b826c`; tests: opt.test.ts 'idiom: …'.

### Technical details
- Board commands (from ../p4b-doom): `node … apps/c/realworld/doom/p4.ts put`, `… timedemo --no-lcd --image doom`,
  `… timedemo --no-lcd --image doom-noopt`, `… gcc-timedemo --no-lcd`.

## Step 6: Validation of the final tree, a revert, and the final numbers

The full gate, Csmith and the kernel and program timing ran on the tree of Step 5 first; the timing showed jacobi2d
slower with the lea change of f7f1635 (1.61 against 1.38 without it, in a quiet three-kernel run), so I reverted it
(28efdc4) and ran the full gate, Csmith and the timing again on that final tree.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** the end-of-phase checks: one full gate and Csmith on the final tree, timing reported.
**Inferred user intent:** a branch ready for the coordinator to integrate, with its numbers.
**Commit (code):** 28efdc4 — "Revert "x86-64: a shift by 1-3 that only adds read is each add's lea scale, …" (f7f1635)"

### What I did
- Gate on 72b826c: `npm run gate -- full`: PASS, 35 jobs on uu and bling, 85 records, 433919 passed, 9314 skipped,
  7 min 12 s. Csmith on 72b826c (`scripts/18-uu-csmith-detached.sh start . p4b-cs p4b-cs1 4400000 320 1`, then p4b-cs2
  4400320 100): 339 agreed, 0 differed, 0 UBError, 0 crashed.
- Timing on 72b826c: p4b-k2 (kernels; ran beside the gate and Csmith: load up to 11, reserved CPUs up to 6% busy),
  p4b-p1 (programs, quiet: geometric mean 1.418), p4b-k3 (kernels again, quiet, k2's objects: ctkc 1.140, ours 1.119
  against the base's 1.165 and 1.137 in the same run). jacobi2d was 1.61 against the base's 1.46.
- p4b-k4: jacobi2d, matmul and sieve for ctkc at HEAD, without f7f1635 (a worktree with it reverted, script 21), at
  27ea738, at 9727981 and at the base: jacobi2d 1.61 / 1.38 / 1.37 / 1.38 / 1.46; matmul 1.49 / 1.52 / 1.51 / 1.51 /
  1.53; sieve 1.28 / 1.28 / 1.53 / 1.53 / 1.53. The generated code of 27ea738 and of HEAD without f7f1635 is the same
  for jacobi2d (diffed), so the lea change alone costs it.
- Reverted f7f1635 (28efdc4). Final gate: PASS, 35 jobs, 85 records, 433919 passed, 9314 skipped, 6 min 45 s, tree
  49346fcd8a3a (HEAD 28efdc4 + the uncommitted diary); record `various/mid4b-timing/gate-full-28efdc4.md`. Csmith
  p4b-cs3 (seeds 4401000…, 420 programs): 344 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out.
- Final timing (28efdc4, quiet uu, CPU 15 at 3797 MHz, other reserved CPUs at most 0.1% busy):
  kernels p4b-k5 (3 rounds), geometric mean against clang: **ctkc 1.120** (the base 0e7a9fa in the same run: 1.160),
  **ours 1.114** (base 1.130); ctkc per kernel: fib 1.21 (1.20), sieve 1.26 (1.51), matmul 1.54 (1.53), nbody 1.21,
  mandelbrot 1.06, fannkuch 1.03 (1.04), sha256 1.13, chacha20 1.31, crc32 1.00, quicksort 1.03 (1.07), xorshift64
  1.00, jacobi2d 1.37 (1.45), binary_trees 0.67 (0.81). Programs p4b-p2 (2 rounds): **1.423** (phase 4a: 1.526);
  huffbench 1.24, wikisort 3.75.

### Why
- A change that removes instructions is not a win until timed: the five scaled leas of jacobi2d's loop run slower on
  Zen 2 than one shift and five plain leas.

### What worked
- Everything above; the board numbers of Step 5 stand (the reverted change is x86-64 only).

### What didn't work
- f7f1635, as above.

### What I learned
- Timing beside a gate on uu moves memory-bound kernels: k2 had jacobi2d 1.55 and the base's 1.41; quiet, 1.61 and 1.46.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The merge with ctk-018/libc-doom conflicts in apps/c/src/sema.ts, apps/c/src/tast.ts and
  packages/mid/test/frames.test.ts (both sides add; I kept both in the scratch merge for the board images).

### What should be done in the future
- See Steps 4 and 5; also the kernel gap that remains is vectorization (sieve's count, matmul, jacobi2d) and jacobi2d's
  per-row address leas (one base and displacements would do).
- AArch64: the loop alignment is in the a64 emitter too and passes the gate on bling; I did not time it there.

### Code review instructions
- `git log --oneline 0e7a9fa..HEAD`; the gate record and timing in `various/mid4b-timing/`.

### Technical details
- Final timing commands: `scripts/16-uu-bench-detached.sh start . p4b p4b-k5 --builds clang,ours,ctkc --rounds 3 --work
  ~/ctk-uu/results/p4b-k5-work --extra ours-base=…/p4b-k0-work/ours --extra ctkc-base=…/p4b-k0-work/ctkc`;
  `… start . p4b-pr p4b-p2 --workloads programs --builds clang,ctkc --rounds 2`.
