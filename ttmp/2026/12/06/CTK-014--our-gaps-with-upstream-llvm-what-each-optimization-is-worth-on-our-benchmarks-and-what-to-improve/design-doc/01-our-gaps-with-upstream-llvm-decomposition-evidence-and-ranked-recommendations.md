---
Title: 'Our gaps with upstream LLVM: decomposition, evidence and ranked recommendations'
Ticket: CTK-014
Status: active
Topics:
    - compilers
    - performance
    - llvm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T16:51:38.992536867-05:00
WhatFor: ""
WhenToUse: ""
---

# Our gaps with upstream LLVM: decomposition, evidence and ranked recommendations

CTK-014 asks two questions: where our compilers lose time against upstream LLVM, and which optimizations would close
the gap. The comparison runs over all our benchmarks and real programs.

There are three compiler pairs, measured apart:

| gap | what is compared | what it measures |
|---|---|---|
| 1 | ctk-c's Wasm against clang -O2's Wasm, both through our backend | ctk-c's front and middle end |
| 2 | clang's Wasm through our backend against clang -O2 native | our Wasm backend and Wasm itself |
| 3 | our RV32 code against clang -O2 `--target=riscv32 -march=rv32imafc`, on the P4 cycle model | the RV32 backend |

The data are in `various/`, and every number comes from a numbered script in `scripts/`. The diaries are
`log/01-diary-gaps.md` (this work) and `log/02-diary-rv32.md` (gap 3).

## 1. The answer

**Gap 1 is the largest, and most of it comes from three things ctk-c does differently from clang.**

On the real programs, ctk-c's code takes 1.26–1.93× the time of clang's Wasm on the same backend (geomean 1.52; uu,
reserved core, wall time). Embench wikisort takes 9.7×. The causes, in order of size:

1. **The goto dispatch.** ctk-c compiles every function that contains a `goto` into one loop around a `br_table`.
   That dispatch merges the liveness of every block it enters. At its head, and around the opcode loop inside it:
   - luaV_execute keeps 73 and 69 values live; clang keeps 4.
   - sqlite3VdbeExec keeps 102 and 98; clang keeps 10 and 8.

   The extra live values become spills: 806 spills and 4,410 reloads against 116 and 261 in luaV_execute on RV32.
   On x86-64, luaV_execute executes 1.63–1.89× the reference's instructions. This is 57–76% of ctk-c's excess on
   Lua's fib and spectral.
2. **Struct and union copies.** Every struct or union copy, and every `memcpy`, becomes `memory.copy`. Our backends
   turn that into a call into the runtime, which then calls glibc.
   - These calls are 66% of ctk-c's instructions on wikisort and 12% on lua-fib.
   - The prototype (below) cuts wikisort from 7.0× to 2.2× the reference's instructions and Lua's time by 6–25%;
     gap 1 on the 8 real programs falls from 1.52× to 1.39×. It passes every gate.
3. **Inlining.** clang inlines functions that ctk-c calls:
   - CoreMark's crcu8, core_list_find and matrix functions;
   - QuickJS's JS_FreeValue and JS_DupValue;
   - Lua's prepCallInfo and index2value;
   - wikisort's comparator and InsertionSort.

   Knocking LLVM's inliner out costs clang's own Wasm 1.088× on the real programs (QuickJS 1.30) and 1.167× on the
   kernels.

On the interpreters, jump threading with correlated-value propagation is worth the most after inlining:
knocked out, clang's Wasm runs 1.046× the instructions (lua-fib 1.162, lua-spectral 1.093, QuickJS 1.083). ctk-c has
no such pass.

Loop optimizations matter on the kernels and hardly at all on the real programs:
- kernels: LLVM's loop passes together are worth 1.217× in instructions and 1.089× in time; ctk-c is 1.80× on
  jacobi2d and 1.63× on matmul;
- real programs: all loop passes 1.009×, unrolling 1.011× (CoreMark 1.07–1.09).

SROA is worth nothing measurable on these programs once mem2reg runs.

**Gap 2 is smaller.**
- On the kernels, clang's Wasm on our backend takes 1.21× native time (1.06× with SIMD). Most of the rest is
  vectorization: knocking LLVM's vectorizers out costs native clang 1.116×.
- On the real programs it is 0.92–1.31× in time (geomean 1.13) and 1.28× in instructions.
- The clearest case is zlib's `longest_match` (1.84× clang's instructions). Our backend cannot fold `i32.add x, k`
  into an addressing mode, because wasm32 arithmetic wraps. It keeps a redundant `and $0xff` after `movzbl`, does not
  fuse a load into `cmp`, and spills loop invariants. Each byte compare takes 6 instructions against clang's 3.

**Gap 3 is closed on speed and wide open on size.**
- Speed: on the cycle model, our RV32 code from clang's Wasm takes 0.918× the cycles of clang's own riscv32 -O2
  (0.986× against clang tuned for in-order cores). quicksort is the one loss (1.26–1.43×): one bounds check and one
  base add per element.
- Size: clang's Wasm through our RV32 backend is 2.5–3.4× the bytes of clang's riscv32 code, and about half of those
  bytes are bounds-check code (fast tests plus out-of-line slow paths). For sqlite3VdbeExec, ctk-c's 205 KB break down
  as 39 KB (clang riscv32) × 3.40 (the backend) × 1.55 (ctk-c). 59% of ctk-c's extra bytes are spill traffic from the
  dispatch above.

## 2. How it was measured

- **Instruction counts** come from callgrind (valgrind 3.22.0, built on uu by `01-uu-valgrind.sh`); uu has no `perf`.
  - Kernels: `bench_run(n/10)` inside a toggle function (`15-count-driver.c`).
  - Real programs: the whole run of the small inputs (`20-rw.sh prof`).
  - Our backend's functions are renamed and given sizes (`21-prof-so.py`) so that callgrind can attribute them.
- **Times**: uu's reserved CPU 15 through CTK-011's `19-uu-timed.sh`, median of at least 3 runs, spread recorded.
- **Knockouts**: LLVM 18's `default<O2>` pipeline text (`12-o2-pipeline.txt`) with passes removed
  (`11-ko-pipeline.py`, 42 knockouts), run through a clang wrapper (`10-ko-cc.py`: front end without passes, `opt-18
  -passes=…`, back end without passes). The unedited pipeline reproduces clang -O2's instruction counts on 12 of 13
  kernels. quicksort's checksum loop is unrolled differently, so knockouts are compared with that base.
- **Correctness gates**: the kernels' checksums (1,170 knockout runs, none differ); the real programs' outputs
  against gcc's (`20-rw.sh check`); Embench's own verify; ctk-c's test suite.
- **Code size**: our RV32 backend's emitted lines are classified one by one (`41-size-breakdown.ts`); the sizes come
  from the assembler's own encoding.
- **LLVM's view**: trace-repl captures of the hot functions (`25-captures.sh`, `29-pass-summary.py`) and the
  coordinator's captures (`~/trace-repl-work/big`).

## 3. Inventory

`02-inventory.py` builds the full table from the existing runs: `various/inventory.md`, `.json`. The geomeans, lower
is better for us:

| set | measure | value |
|---|---|---:|
| 13 kernels, x86-64 (uu, CTK-013 runs) | clang Wasm on ours / native | 1.210 |
| | ctk-c on ours / clang Wasm on ours (gap 1) | 1.049 |
| | native without vectorizers / native | 1.142 |
| | the best of our variants (SIMD) / native | 1.058 |
| 13 kernels, x86-64 (uu, CTK-014 run, `16-ko-time.sh`) | clang Wasm on ours / native | 1.164 |
| | ctk-c on ours / clang Wasm on ours | 1.093 (1.075 without the memory-bound sieve and binary_trees) |
| 13 kernels, aarch64 (GB10, CTK-012) | ours / native | 1.149 |
| 13 kernels, ESP32-P4 board (CTK-008) | clang Wasm on ours / gcc native | 1.089 |
| | ctk-c / clang Wasm, both on ours | 1.027 |
| 13 kernels, P4 cycle model (gap 3) | clang Wasm on ours / clang riscv32 | 0.918 |
| | ctk-c on ours / clang riscv32 | 0.981 |
| 8 real workloads, x86-64 time (`20-rw.sh time`) | ctk-c / clang Wasm (gap 1) | 1.52 |
| | clang Wasm / clang native (gap 2) | 1.13 |
| 19 Embench + CoreMark + zlib (harness 43e9fe5) | ctk-c / gcc | 1.71 (Embench) |
| | clang Wasm / gcc | 1.02 (Embench) |

Per workload, wall time on uu (median of 3, the large inputs, `various/rw/ctk014-rw-base.json`):

| workload | clang / gcc | clang Wasm on ours / gcc | ctk-c / gcc | **ctk-c / clang Wasm** | **clang Wasm / clang** |
|---|---:|---:|---:|---:|---:|
| CoreMark | 1.229 | 1.281 | 1.991 | 1.554 | 1.042 |
| Lua fib | 1.053 | 1.307 | 2.201 | 1.684 | 1.241 |
| Lua spectral | 1.230 | 1.432 | 2.769 | 1.934 | 1.164 |
| Lua tables | 0.944 | 0.872 | 1.272 | 1.459 | 0.924 |
| Lua strings | 0.948 | 0.986 | 1.364 | 1.383 | 1.040 |
| SQLite speedtest1 | 1.018 | 1.265 | 1.627 | 1.286 | 1.242 |
| QuickJS (toolkit bundles) | 0.979 | 1.280 | 2.215 | 1.730 | 1.308 |
| zlib round trip | 0.994 | 1.100 | 1.391 | 1.264 | 1.107 |

## 4. Gap 1: ctk-c against clang's Wasm

### 4.1 Where the instructions go

`22-prof-compare.py` (`various/rw/prof-compare.md`) lists, per workload, ctk-c's hottest functions with their
instructions in the four builds. ctk-c / reference, whole run:
- CoreMark 1.42;
- Lua: fib 1.90, spectral 2.10, tables 1.46, strings 1.28;
- QuickJS 1.51, speedtest1 1.33, zlib 1.55.

| function | ctk-c / ref | share of ctk-c's excess | why (section 4.2) |
|---|---:|---:|---|
| luaV_execute (fib, spectral) | 1.63, 1.89 | 57%, 76% | dispatch liveness |
| luaD_precall | 1.36 | 7.5% | dispatch (in the scheme) |
| zlib inflate, inflate_fast | 2.15, 2.64 | 25%, 10% | dispatch (both in the scheme) |
| sqlite3VdbeExec | 1.24 | 19% | dispatch |
| JS_CallInternal | 1.31 | 12% | dispatch |
| ctkw_memory_copy + glibc memcpy (lua-fib) | – | 25% | struct copies |
| ctkw_memory_copy (lua-tables, zlib) | 7.6×, 9.8× | 17%, 5% | struct copies |
| crcu8, core_list_find, matrix_* (CoreMark) | not in ref | 63%, 38%, 34% | not inlined |
| JS_FreeValue, JS_DupValue | 37× | 7%, 6% | not inlined |
| speedtest1's strchr | 17× | 9% | no library-call simplification |
| zlib longest_match | 1.37 | 32% | loop code |

In Embench (`43-embench.sh`, `various/embench/`), ctk-c / reference instructions are:
- crc32 1.06, edn 1.17, huffbench 1.05, matmult-int 1.59, minver 1.29, nbody 1.25, nettle-aes 0.90,
  nettle-sha256 1.11;
- nsichneu 1.26, picojpeg 1.10, qrduino 1.36, sglib-combined 1.56, slre 1.50, st 1.21, statemate 1.36, ud 0.91;
- wikisort **7.02**.

Every run passes Embench's verify. wikisort is 66% `memory.copy`. matmult-int's Multiply, qrduino's badcheck and
slre's match_set are inlined by clang and called by ctk-c.

### 4.2 Causes

**The basic-block dispatch.**
- **Which functions.** ctk-c's sema marks a function `needsCfg` when it contains a goto or a case label below the top
  level of its switch. Functions with setjmp join them. Codegen then lays the function out as blocks in one
  dispatch loop: forward jumps are direct branches, backward jumps go through a `br_table` at the loop's head.
  `28-cfg-funcs.ts` lists the functions in this scheme:
  - Lua: luaV_execute, luaD_precall, luaD_pretailcall, luaD_rawrunprotected, match, str_format;
  - zlib: inflate, inflate_fast (none in deflate.c, trees.c or CoreMark);
  - SQLite: 112 of 2,482 functions, among them sqlite3VdbeExec, sqlite3_str_vappendf (1.69),
    sqlite3BtreeIndexMoveto (1.31) and balance_nonroot (not inlined by ctk-c);
  - QuickJS: 323 of 1,627, among them JS_CallInternal.

  These are the functions with the largest ratios above.
- **Cost on the kernels.** Forcing the scheme on every function of the kernels (`gotoAll`) costs 1.89× in
  instructions.
- **The microbenchmark.** `26-*` is an interpreter loop that copies a struct per instruction. With one goto added,
  ctk-c's instructions grow from 466M to 506M. With copies inlined, they grow from 170M to 210M (+23.5%), against
  clang's 138M either way.
- **The mechanism.** The dispatch head is a predecessor of every block it enters. So every value live into any of
  those blocks is live at the head, and therefore at every jump back to the head. In luaV_execute those jumps come
  from inside the opcode loop (`goto startfunc`, `goto ret`), so the merged set is live throughout the loop. ctk-c's
  own codegen.ts comment names this effect for a `br_table` over all blocks; restricting the dispatch to the blocks
  that need it shrank the problem but did not remove it.
- **The measurements** (`41-size-breakdown.ts`, MIR block parameters, `various/size/*params*.json`):

| function | parameters, ctk-c / ref | at the dispatch head | at the opcode loop's head | spill / reload values (RV32), ctk-c / ref |
|---|---:|---:|---:|---:|
| luaV_execute | 1,336 / 470 | 73 (9-way switch) | 69 (78 preds) / ref 4 | 806 / 4,410 against 116 / 261 |
| sqlite3VdbeExec | 3,838 / 586 | 102 (39-way switch, 92 preds) | 98 (156 preds) / ref 8 (274 preds) | 2,503 / 9,201 against 110 / 3,852 |

- **What was ruled out** (`42-ctkc-pass-size.ts` on lvm.c). Turning off any one of ctk-c's passes changes
  luaV_execute's spill and reload counts by less than 2%: reassoc, TRE, LICM, SR, CSE, load CSE, and LICM with CSE
  together. So do inlining its copies, and turning off the backend's inliner.

**Struct copies through the runtime.**
- `codegen.ts` `copy()` emits `memory.copy` for every struct or union assignment, every struct argument and result,
  and every `memcpy` or `memmove`, whatever the size. apps/wasm's selectors lower `memory.copy` to a call
  (`select.ts`: x86-64 `ctkw_memory_copy`, RV32 `RT.memoryCopy`), which bounds-checks and calls memmove.
- Lua's `setobj` copies a 16-byte TValue in every instruction that moves a value. clang's Wasm does the same copies
  with two i64 loads and stores.

**Inlining.**
- ctk-c's `inline` pass inlines small leaf functions only. Every `static inline` helper above is called.
- LLVM's knockouts measure what inlining is worth:

| measure | inline knocked out / full pipeline |
|---|---|
| clang's Wasm, real programs (instructions) | 1.088 (CoreMark 1.110, Lua tables 1.103, QuickJS 1.297) |
| clang native, real programs | 1.113 |
| clang's Wasm, kernels | 1.167 (chacha20 2.36, sha256 2.05, nbody 1.32) |

**Jump threading.** LLVM's knockouts on the real programs, clang's Wasm on our backend (`40-rw-ko.sh`,
`various/rw/rw-ko.md`, instructions / full pipeline, geomean of 8):

| knockout | geomean | largest effects |
|---|---|---|
| inline | 1.088 | QuickJS 1.297, CoreMark 1.110 |
| jump threading + CVP | 1.046 | lua-fib 1.162, lua-spectral 1.093, QuickJS 1.083, speedtest1 1.049 |
| instcombine | 1.017 | CoreMark 1.070, lua-fib 1.057 |
| unroll | 1.011 | |
| all loop passes | 1.009 | |
| CSE (early-cse, GVN) | 1.002 | |
| tailcallelim, SCCP | 1.000 | |
| loop-rotate, SROA | 0.998 | |
| LICM | 0.994 | |
| SimplifyCFG | 0.974 | fewer instructions without it: its selects and speculation execute more instructions |

Jump threading pays on the interpreters: their dispatch `switch` is reached through chains of tests whose outcomes
are known on some incoming edges. ctk-c has no such pass.

**Loops.** These are the knockouts on the kernels, measured on our backend (`various/ko-kernels-counts.md`):

| knockout | instructions / full pipeline | largest effects |
|---|---|---|
| all loop passes | 1.217 | |
| loop-rotate | 1.139 | jacobi2d 1.80, sieve 1.34, matmul 1.32 |
| unroll | 1.107 | fannkuch 1.36, mandelbrot 1.34, matmul 1.30 |
| indvars | 1.030 | matmul 1.33 |
| jump threading | 1.021 | mandelbrot 1.29 |

The timed kernel knockouts (`16-ko-time.sh`, `various/kernels/ctk014-kernels.json`) measure the time each pass is
worth on our backend. They are uu CPU 15, median of 3 repetitions of the driver's median of 5. sieve and binary_trees
are memory-bound, and their spreads reach 97% and 38%, so the geomeans below leave them out (11 kernels):

| knockout | time / full pipeline (ours) | the same on native |
|---|---:|---:|
| inline | 1.224 (chacha20 3.36, sha256 2.49) | 1.050 |
| all loop passes | 1.089 (matmul 1.42, jacobi2d 1.44) | 0.927 |
| unroll | 1.068 | 0.847 (unrolling costs native time here) |
| loop-rotate | 1.057 | |
| tailcallelim | 1.054 (fib 1.82) | |
| instcombine | 1.013 | |
| indvars | 1.012 | |
| jump threading | 0.995 | |

ctk-c on our backend takes 1.075× the time of clang's Wasm on these 11 kernels, and 1.074× with inlineCopy (no
struct copies here).

On the same kernels, ctk-c is 1.80× on jacobi2d, 1.63× on matmul, 1.36× on fannkuch and crc32. In jacobi2d's inner
loop:
- ctk-c recomputes the invariant `i<<12` and `j<<3`.
- Its strength reduction declines because the loop's condition reads the induction variable, and it has no LFTR.
- clang does one add per iteration and compares a byte offset with `!=`.

**Library calls.** clang's InstCombine simplifies `strchr` on a constant string at the call site; ctk-c calls it.
On speedtest1 that is 99.6M instructions against 5.8M.

**What does not matter here.**
- SROA: with mem2reg still in the pipeline, knocking it out gives 0.998× (Wasm) and 1.010× (native) on the real
  programs. trace-repl shows SROA removing 4,307 instructions from sqlite3VdbeExec's IR, but mem2reg would do most of
  that. ctk-c keeps scalars in Wasm locals already.
- ctk-c's passes, for the dispatch functions (above).

## 5. Gap 2: clang's Wasm on our backend against native

**Kernels.** clang's Wasm on our x86-64 backend takes 1.210× native time; clang native without its vectorizers
takes 1.142×.
- Knocking out the vectorizers costs native clang 1.116× in instructions: matmul 2.00, jacobi2d 1.66, sieve 1.17,
  nbody 1.17.
- Our backend's instructions / native-novec's: 1.066 (geomean).
- The best SIMD variants of CTK-013 reach 1.058× native.
- On aarch64 (CTK-012) ours is 1.149× native.

**Real programs.** In time, 0.92–1.31× (geomean 1.13); in instructions, 1.28× (zlib 1.54, speedtest1 1.48). QuickJS
compares the switch build (Wasm) with computed goto (native), so part of its 1.31 is the dispatch, not the backend.
zlib's longest_match is 5.92G instructions against clang's 3.22G (1.84×). Its inner loop compares bytes:

| | clang native | our backend |
|---|---|---|
| per byte | `movzbl 0x3(%rdx,%r12,1),%r11d; cmp -0x7(%r9,%r12,1),%r11b; jne` | `lea 0x3(%r12),%r9d; movzbl (%r15,%r9,1),%r13d; lea 0x3(%rbx),%r14d; movzbl (%r15,%r14,1),%r14d; cmp %r14d,%r13d; jne` |

The causes in our backend:
1. Wasm's `i32.add x, 3` wraps at 2^32, so it is a 32-bit `lea` and cannot become part of the address.
2. It keeps an `and $0xff` after `movzbl` (four times in this function).
3. It never compares with a memory operand.
4. It spills loop invariants (`0x18(%rsp)`, `(%rsp)`, `0x20`, `0x28`, `0x10`) and reloads them each iteration.

## 6. Gap 3: our RV32 backend against clang riscv32

The full report is `various/rv32-gap3.md`, from the gap-3 agent. The kernels run on packages/rv32's P4 cycle model
with the same placement and f64 helper costs; every checksum is equal.

| engine | cycles / clang riscv32 -O2 | cycles / clang tuned for in-order cores |
|---|---:|---:|
| (b) clang's Wasm on ours | 0.918 | 0.986 (fastest of five clang flag sets per kernel: 0.996) |
| (c) ctk-c on ours | 0.981 | |

- **Where we win.** Our own recursive self-inlining (fib 0.635, binary_trees 0.87), our load-use scheduler (clang's
  generic riscv32 has no scheduling model), and clang's wasm32 target unrolling small loops where its riscv32 target
  does not.
- **Where we lose.** quicksort (1.26–1.43): a bounds-check branch and an add of the memory base per element, more than
  the whole instruction gap. `nativ.ts` carries an offset as a native address only when its start is a constant.
  fannkuch against tuned clang (1.152): no unrolling, two checks and a base add per swap.

### 6.1 Code size (the coordinator's sqlite3VdbeExec question)

`27-code-size.sh`, `41-size-breakdown.ts`, `44-size-table.py`; `various/size/size-table.md`:

| function | Wasm ctk-c / clang | RV32 ctk-c | RV32 clang's Wasm | clang riscv32 | ctk-c / ref | ref / clang |
|---|---:|---:|---:|---:|---:|---:|
| sqlite3VdbeExec | 34,394 / 49,135 | 205,028 | 132,524 | 39,006 | 1.55 | 3.40 |
| luaV_execute | 15,525 / 20,866 | 82,348 | 45,196 | 18,392 | 1.82 | 2.46 |
| JS_CallInternal | 24,241 / 44,752 | 66,648 | 113,216 | 33,250 | 0.59 | 3.40 |

The decomposition of sqlite3VdbeExec (bytes; RVC on; jump tables included):
- **clang riscv32 → clang's Wasm on our RV32 backend (×3.40).**
  - 63,198 bytes (48%) are bounds checks: fast tests 14,340, out-of-line slow paths 48,858. They exist because the
    P4 has no guard pages; clang's native code has none.
  - 8,880 bytes are frame traffic.
  - Without the checks the function is 69,326 bytes, 1.78× clang's.
  - The backend averages 4.0–4.2 bytes per emitted line, against RVC's 2–4.
- **clang's Wasm → ctk-c's Wasm, both on our backend (×1.55).** ctk-c's Wasm is smaller (34 KB against 49 KB; clang
  inlined more), but it has 547 locals against 47, and it emits to 205,028 bytes. Of the 72,504 extra bytes:
  - spill traffic: +42,930 (59%), of which +31,650 near and +11,280 far (`li; add` for slots past sp + 2047);
  - bounds checks: +18,270 (25%);
  - the rest: +11,304.

  The dispatch's own code is small (1,992 bytes of jump tables against 1,084). Its cost is the liveness in section
  4.2.
- **Before slot coalescing (949378e): 3,446 slots and a 13,824-byte frame.** Spill traffic alone was 986 KB: 802,704
  bytes far plus 183,680 near. That is the 1.1 MB, and why it did not assemble. The coordinator's hypothesis holds.

Spills and the dispatch are therefore not separate causes. The dispatch makes 98–102 values live across the whole
function, and the spills are those values. Bounds checks are the backend's own large share, the same in both builds.

The trace-repl captures (`~/trace-repl-work/big`, `trace-repl compare --left x86_64-o2 --right wasm32-o2`) show two
things:
- LoopVectorize, LoopLoadElimination and SLPVectorizer change sqlite3VdbeExec only on x86-64 (+165 IR
  instructions).
- JS_CallInternal ends at 9,873 IR instructions on wasm32 and 6,478 on x86-64, but it starts at 10,356 and 13,607:
  QuickJS NaN-boxes its values on 32-bit targets, so the two are different programs before the first pass.

## 7. What LLVM's passes did to the hot functions

`29-pass-summary.py` on the captures (`various/pass-summary.md`), the largest changes:

- **sqlite3VdbeExec:** the inliner +4,967 instructions; SROA −4,307; InstCombine −4,168; SimplifyCFG −2,184; GVN
  −1,582; LoopUnroll +1,209.
- **inflate_fast:** LoopUnroll +391; SROA −367; InstCombine −171.
- **longest_match:** SROA −147; InstCombine −60; EarlyCSE −24; JumpThreading −8 blocks.
- **core_state_transition:** SROA −69; SimplifyCFG −57 (−19 blocks); the inliner removed 6 calls.
- **crcu8:** full unrolling of its 8-iteration loop. The pass is credited to GVN, because trace-repl does not
  attribute loop-scoped prints (section 10).

## 8. Ranked recommendations

Expected gains are from the measurements above. "Instructions" means callgrind counts, and they translate into time
roughly as the inventory shows.

| # | optimization | compiler | evidence | expected gain | cost | risk |
|---|---|---|---|---|---|---|
| 1 | **Inline constant-size copies** (struct/union assignment, arguments, results, `memcpy`/`memmove` with a constant size ≤ 32 bytes) as loads and stores | ctk-c (prototype done) | `memory.copy` is 66% of wikisort, 12% of lua-fib, 5–6% of lua-tables and zlib; prototype results in section 9 | measured: ctk-c / clang Wasm time 1.521 → 1.388 (8 programs); Lua −6 to −25% time; zlib −4.8%; wikisort 3.1× fewer instructions | done: 60 lines | low; gates pass (section 9) |
| 2 | **Structured lowering of reducible backward gotos**: a `loop` per back-edge target that dominates its gotos (a stackifier), the dispatch only for irreducible flow and setjmp landings | ctk-c | dispatch heads carry 73–102 live values against 4–10 (section 4.2); luaV_execute 1.63–1.89×, inflate 2.15×, inflate_fast 2.64× the reference's instructions; RV32 spill traffic 59% of sqlite3VdbeExec's extra bytes; `gotoAll` 1.89× | Lua 1.7–1.9× toward ≈1.2×; zlib inflate halved; sqlite3VdbeExec on RV32 −40 KB | medium–high (codegen.ts cfgBody, ≈500 lines) | medium: c-testsuite, torture, real programs, sjlj tests |
| 3 | **A real inliner**: `static inline` always, small non-leaf functions by size, single-call-site statics; then the C passes again | ctk-c | LLVM's inliner is worth 1.088 (real, instructions), 1.167 (kernels, instructions) and 1.224 (kernels, time) on our backend; crcu8 + core_list_find are 30% of ctk-c's CoreMark; JS_FreeValue/DupValue 37× | CoreMark 1.42 → ≈1.15; QuickJS −10%; wikisort 2.24 → ≈1.3 (with #1) | medium | code growth; needs a size budget |
| 4 | **Bounds-check code size on RV32**: one shared slow path per (register, K) or a per-function exact-check helper instead of per-site out-of-line copies | apps/wasm RV32 | cold slow paths are 37–41% of the bytes of clang's sqlite3VdbeExec and JS_CallInternal on our RV32; checks plus slow paths 48–51% | −25–35% of RV32 code size for big functions | medium | the trap must stay precise |
| 5 | **Jump threading with correlated-value propagation** (thread a branch whose condition is known on an incoming edge; at least for `switch` and the tests in front of it) | ctk-c | LLVM's JT+CVP knocked out: real programs 1.046 (lua-fib 1.162, lua-spectral 1.093, QuickJS 1.083) | interpreters −5 to −14% | medium | low–medium (code growth) |
| 6 | **Loop rotation, unrolling, LFTR and SR where the condition reads the IV** | ctk-c | LLVM knockouts on the kernels: all loop passes 1.089 in time (1.217 instructions), rotate 1.057, unroll 1.068; ctk-c jacobi2d 1.80, matmul 1.63, fannkuch 1.36; real programs only 1.009 | kernels 1.075 → ≈1.0 in time (ctk-c / clang Wasm) | medium | low |
| 7 | **Address folding and peepholes in the x86-64 backend**: `i32.add x, k` + load as `[base + x + k]` when no wrap is possible (range facts, or the 4 GiB + guard layout), drop `and $0xff` after `movzbl`, `cmp` with a memory operand | apps/wasm x86-64 | longest_match 1.84× clang (6 instructions per byte against 3) | zlib −20 to −30% of its gap 2; broadly 3–8% | small–medium | wrap semantics must hold |
| 8 | **`nativ.ts`: non-constant starts** (check once on the loop's entry edge), and scheduling across bounds-check branches | apps/wasm RV32 | quicksort 1.32× clang riscv32: 5.29M checks and 5.28M base adds | quicksort −7 to −11% | small | low |
| 9 | **Library-call simplification**: strchr/strlen/memcmp/memcpy on constants | ctk-c | speedtest1's strchr 99.6M against 5.8M instructions | speedtest1 −2% | small | low |
| 10 | **Vectorization** (CTK-013 continues) | apps/wasm | LLVM's vectorizers are worth 1.116 natively in instructions (matmul 2.00, jacobi2d 1.66); native-novec / native 1.151 in time (11 kernels) | kernels gap 2: 1.20 → ≈1.06 | in progress | — |

Second-tier (measured, small): hot spill slots first so that fewer need `li; add` (11,280 far-frame bytes in
sqlite3VdbeExec on RV32); tail-call elimination (fib 1.82 in time; ctk-c has TRE); loop idiom (fannkuch 1.16). SROA
of local aggregates is worth less than 1% on these programs.

## 9. Prototype: inlineCopy

`apps/c` `CompileOptions.inlineCopy` (bytes; default 0 = off; the environment variable `CTK_C_INLINE_COPY` sets it
for experiments). A copy of a constant size up to N bytes becomes 8-, 4-, 2- and 1-byte loads into locals, then the
stores (memmove semantics), with alignment hints from the type. This covers struct and union assignment, struct
arguments and results, and `memcpy`/`memmove` with a constant size. Commits 4917b2f, a54b1bb.

| gate | result |
|---|---|
| ctk-c's test suite with `CTK_C_INLINE_COPY=32` | 241 pass, 0 fail, 3 skipped (wazero not built); with `TK_CHECKS=1` too, after a fix to the new test's baseline (91a09be) |
| c-testsuite, interp / native / rv32emu (uu, CTK-008's 12) | 216 / 217 / 217, the baseline's numbers |
| GCC torture, interp / native (uu, CTK-008's 13) | 1455 / 1455, the baseline's numbers |
| new test (compile.test.ts) | same results with and without; no `memory.copy` left |
| real programs (`20-rw.sh check ~/ctk-uu/rw-ic`) | all 32 outputs equal gcc's |
| Embench (19 programs, verify) | all exit 0 |
| kernels (13, checksums) | equal; instruction counts identical to ctk-c's (no struct copies) |

Instructions, ctk-c / reference, whole run (`various/rw/prof-compare-inlinecopy.md`, `various/embench/`):

| workload | without | with inlineCopy | ctk-c's instructions |
|---|---:|---:|---:|
| Lua fib | 1.896 | 1.679 | −11.5% |
| Lua spectral | 2.095 | 1.915 | −8.6% |
| Lua tables | 1.460 | 1.284 | −12.1% |
| Lua strings | 1.284 | 1.216 | −5.3% |
| zlib | 1.547 | 1.463 | −5.5% |
| QuickJS, speedtest1, CoreMark | 1.508, 1.331, 1.42 | 1.499, 1.327, 1.42 | −0.6%, −0.3%, 0 |
| Embench wikisort | 7.023 | 2.240 | −68% |

Wall time on uu (CPU 15, median of 3, the large inputs; `various/rw/ctk014-rw-ic.json` against `ctk014-rw-base.json`),
ctk-c / clang's Wasm on the same backend:

| workload | without | with inlineCopy | ctk-c's time |
|---|---:|---:|---:|
| Lua fib | 1.684 | 1.386 | −17.4% |
| Lua spectral | 1.934 | 1.425 | −24.6% |
| Lua tables | 1.459 | 1.261 | −18.0% |
| Lua strings | 1.383 | 1.352 | −5.8% |
| zlib | 1.264 | 1.207 | −4.8% |
| QuickJS, speedtest1, CoreMark | 1.730, 1.286, 1.554 | 1.692, 1.291, 1.552 | −2.1%, −1.0%, −0.2% |
| **geomean (8)** | **1.521** | **1.388** | |

Time falls more than instruction counts do (Lua −17 to −25% against −5 to −12%): each runtime call also costs a
bounds check, a call into glibc and memmove's size dispatch, which callgrind counts but does not weigh. Spreads are
under 4% except lua-strings (6.7% / 4.0%).

On RV32, luaV_execute's code grows (85,532 → 87,308 bytes, standalone lvm.c), because every inlined access is
bounds-checked. On RV32 the chunks should be 4 bytes (i64 is legalized into pairs), or the backend should inline small
`memory.copy` itself with one check for the whole range: one check instead of one per piece.

## 10. What could not be measured, and why

- **Hardware counters.** `perf` is not installed on uu, and `perf_event_paranoid` is 4 on both machines. Instruction
  counts come from callgrind, times from wall clock.
- **The stackifier (#2) was not prototyped.** It is a rewrite of codegen.ts's cfgBody. The evidence is the liveness
  measurement and the controlled experiments (section 4.2), not a before/after.
- **Real programs on the RV32 cycle model or the board.** Not run: SQLite and Lua on the P4 model take hours on the
  emulator, and the board was not needed. Gap 3 covers the kernels only; RV32 code size covers the real functions.
- **trace-repl.** `passes`/`compare` do not attribute prints of loop-scoped passes (LICM, LoopRotate, IndVars,
  LoopIdiom, LoopDeletion, LoopFullUnroll) to their function; their changes appear under the next function pass
  (crcu8's unrolling shows as GVN). Recorded in the diary as a gap.
- **Embench aha-mont64 and cubic references** do not link with ctk-c's library (`__multi3`, `__extenddftf2`), so they
  have no gap-1 ratio. cubic's 5.62× gcc is partly ctk-c's libm and `long double` = `double`.

## 11. Reproduction

On uu, from a synced worktree, after `. ~/ctk-uu/env`:

| what | script |
|---|---|
| kernel knockouts | `13-ko-kernels.py build|count|report WORK` |
| real programs | `20-rw.sh build|check|prof|time WORK`; `22-prof-compare.py WORK` |
| real-world knockouts | `40-rw-ko.sh PIPES WORK KO…`, `--report` |
| Embench | `43-embench.sh WORK` |
| code size | `27-code-size.sh`, `41-size-breakdown.ts`, `44-size-table.py` |
| ctk-c's passes against RV32 size | `42-ctkc-pass-size.ts` |
| inventory | `02-inventory.py INPUTS OUT` |
| gap 3 | `30-rv32-gap3.ts`, `31-rv32-gap3-table.py` |
