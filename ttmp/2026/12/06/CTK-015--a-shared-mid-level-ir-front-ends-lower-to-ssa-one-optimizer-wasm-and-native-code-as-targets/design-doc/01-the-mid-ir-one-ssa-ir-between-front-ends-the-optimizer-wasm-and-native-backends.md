---
Title: 'The mid IR: one SSA IR between front ends, the optimizer, Wasm and native backends'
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
    - Path: apps/wasm/src/ir.ts
      Note: the wasm IR, which becomes the core of mid in phase 1
    - Path: apps/wasm/src/translate.ts
      Note: Wasm to SSA (Braun et al.); its SSA builder is shared with the front ends
    - Path: apps/c/src/codegen.ts
      Note: today's C to wasm trees, with the basic-block (goto) scheme and setjmp (on ctk-011/realworld)
    - Path: apps/c/src/wir.ts
      Note: the wasm tree IR; kept as the structurizer's output form
    - Path: apps/wasm/src/backend/compile.ts
      Note: the x86-64 pipeline the native path feeds
    - Path: apps/wasm/src/rv32/legalize.ts
      Note: RV32 legalization (wasm-rv32), which stays per target
    - Path: ttmp/2026/12/06/CTK-015--a-shared-mid-level-ir-front-ends-lower-to-ssa-one-optimizer-wasm-and-native-code-as-targets/scripts/01-wasm-ir-stats.ts
      Note: spike, translation cost and loop structure of a module in the wasm IR
    - Path: ttmp/2026/12/06/CTK-015--a-shared-mid-level-ir-front-ends-lower-to-ssa-one-optimizer-wasm-and-native-code-as-targets/scripts/03-ll-cfg-stats.ts
      Note: spike, reducibility of real C control flow
    - Path: ttmp/2026/12/06/CTK-015--a-shared-mid-level-ir-front-ends-lower-to-ssa-one-optimizer-wasm-and-native-code-as-targets/scripts/04-example.c
      Note: the running example
ExternalSources: []
Summary: "Design of `mid`, a shared typed SSA IR (CFG with block parameters) that C, Wasm and later Typed lower into, one optimizer runs on, and a structurizer (to Wasm) and the x86-64, RV32 and AArch64 backends consume; decisions, the running example, measurements, and a six-phase migration."
LastUpdated: 2026-12-06T16:39:22.75361547-05:00
WhatFor: "Deciding and planning the mid IR before any code is written; the reference for phases 1-6."
WhenToUse: "Read before working on packages/mid, the structurizer, the C to mid lowering, the native path or Typed's port."
---

# The mid IR: one SSA IR between front ends, the optimizer, Wasm and native backends

## Executive summary

The toolkit has two real compilers that meet only through a Wasm binary. ctk-c lowers C's typed AST to Wasm written as
trees (`wtree`), optimizes those trees, and encodes Wasm. apps/wasm decodes Wasm, builds an SSA IR (`wasm`) with an
exact `eval` for every op, optimizes it, and selects x86-64, RV32 or AArch64 code from it. A third compiler, apps/typed,
has its own IR and its own RV32 backend.

This document proposes **mid**: one SSA IR, typed, on blocks with parameters, that

- **front ends lower into**: C first, Typed later, new languages after;
- **Wasm translates into**: the existing path, unchanged in substance;
- **one optimizer runs on**: the passes of ctk-c, apps/wasm and apps/typed, merged;
- **two kinds of consumers read**: a structurizer that emits Wasm, and the native backends, which then compile C
  without a Wasm binary in between.

mid is not invented from scratch. It is apps/wasm's `wasm` IR, extracted into its own package and extended with what
a front end knows and Wasm cannot say: a pointer type, stack slots, symbolic data addresses, and facts on ops (`nsw`,
`nuw`, `exact`, `inbounds`, `volatile`). A front-end fact has an exact meaning in the interpreter: a violated fact
produces *poison*, and poison that reaches a branch, a store, a call or a return is an error. That turns the
interpreter, which today checks every stage of the Wasm pipeline, into the oracle for front-end facts and for every
pass that uses them.

What changes for C:

- `goto` becomes an ordinary edge. Today a C function that contains `goto` is lowered to a dispatch loop, and so are all
  of its loops (§1.2).
- Structuring happens once, in the Wasm emitter. A function with irreducible control flow gets node splitting, or a
  dispatch over its irreducible region only. In SQLite, Lua and QuickJS, 3 of 5,281 functions are irreducible, and
  node splitting makes each of them reducible by copying 7 to 14 blocks, by a lower-bound estimate (§5.3).
- The native backends receive C's facts and C's loops.

The hypothesis that the dispatch is *the* cause of ctk-c's slowness is only half right. The measurements in §1.2 say:

- The dispatch is the largest single cost in the functions that have it: luaV_execute alone is 57–76 % of the excess
  of Lua's fib and spectral benchmarks.
- Struct copies through `memory.copy` and missing inlining are the next costs, and mid addresses both through SROA and
  one inliner.
- RV32's code-size blow-up was mostly spill addressing. Slot coalescing took sqlite3VdbeExec from 1.1 MB to 200 KB;
  clang's is 39 KB.
- One new measurement from this design: in ctk-c's SQLite module every large function is **one loop**. In the `wasm`
  IR, sqlite3VdbeExec has one natural loop holding 2,405 of its 2,411 blocks, and 3.3× the block parameters of clang's,
  which has 75 loops. Before the dispatch fix 05c4489, translating that module took 228 s and 1.7 GB; today it takes
  6.3 s, against 4.2 s for clang's module.

The migration has six phases (§10). Phase 1 moves apps/wasm's IR and passes into `packages/mid` with no behaviour
change. Phases 2 (structurizer) and 3 (C → mid) then run in parallel, by two agents. Phase 4 is the native path, phase
5 retires `wtree` as an optimization IR, and phase 6 moves Typed onto mid.

## 1. Where we are

### 1.1 The pipelines today

```
 C source ──ctk-c──► typed AST ──codegen──► wtree (Wasm as trees) ──fold, peep, cse, licm, sr, tre, inline──►
          ──emit, encode──► Wasm binary
                               │
     clang's Wasm ─────────────┤
                               ▼
                      apps/wasm: decode, validate, translate (Braun SSA)
                               ▼
                      `wasm` IR (SSA, blocks with parameters, exact eval)
                      ── unroll, vectorize (x64), bounds, checks ──►
                ┌──────────────┼───────────────────────┐
                ▼              ▼                        ▼
          x64 select     a64 select       rv32: inline, retdup, … , legalize → `wasm-rv32` → select
                └──────── common: regalloc (IRC), slots, edges, layout ─────────┘

 Typed source ──apps/typed──► tape ──lift──► `typed` IR (locals, trees) ──passes──► own rv32 IR, own regalloc,
                                                                                    own encoder ──► RV32 image
```

Two things in this picture matter for the design.

**The C to Wasm path discards facts.** C knows that `p + i` stays inside the array `p` points into and that `int`
arithmetic does not overflow. Wasm has no way to say either, so apps/wasm has to *prove* these facts again. Its
vectorizer proves trip counts, non-overlap (with a runtime extent test), bounds (with a runtime `mem.inbounds`) and the
absence of signed wrap (signed ranges: "LLVM's nsw derived instead of declared", CTK-013's reference doc). The x86-64
selector folds `i32.add x, c` into an address only where ranges prove that it cannot wrap.

**C's control flow is flattened twice.** ctk-c structures C into Wasm's `block`/`loop`/`if`, and apps/wasm then turns
that structure back into a CFG. For a function with `goto`, the first step is the *basic-block scheme*
(codegen.ts `cfgBody`):

- Every statement of the function is lowered to basic blocks, including its `for` and `while` loops (codegen.ts
  `lower_`).
- The blocks are laid out in source order inside one `loop $L`.
- A forward jump is a `br`.
- A backward jump is `local.set $state k; br $L`, which re-enters through a `br_table` on `$state`.

### 1.2 What the measurements say

The brief's hypothesis: the goto dispatch is the main cause of ctk-c being 1.3–1.9× slower than clang→wasm32 on the
same backend on interpreters, and of sqlite3VdbeExec's 1.1 MB of RV32 code against clang's 39 KB.

The evidence, from CTK-011's and CTK-014's diaries and from this ticket's spikes:

| Evidence | Source | What it says |
|---|---|---|
| ctk-c / clang wasm32, both on apps/wasm x86-64: speedtest1 1.30×; QuickJS 1.74×; Lua fib/spectral 1.7–2.0×, tables/strings ≈1.35× | CTK-011 diary 05 Step 9, diary 06 Step 11 | the gap of the compiler alone |
| kernels without goto: ctk-c 1.129× clang; with `--goto-all` 2.131× | CTK-014 diary Step 3 | the basic-block scheme multiplies instructions by 1.89 on loop code: loops become dispatch back edges, and the loop passes "see no loop" |
| luaV_execute 1.63–1.89× clang's, 57–76 % of fib/spectral's excess; luaD_precall 1.36, sqlite3VdbeExec 1.24, JS_CallInternal 1.31, inflate 2.15, inflate_fast 2.64 | CTK-014 Step 6 | the functions in the basic-block scheme carry the excess |
| `memory.copy` runtime calls: 11.7 % of lua-fib's run, 25 % of its excess; `ins i = *pc++` 3.4× from a struct copy | CTK-014 Steps 5, 6 | no SROA: struct copies are calls |
| clang inlines crcu8, core_list_*, JS_FreeValue/DupValue; ctk-c does not | CTK-014 Step 6 | missing inlining |
| sqlite3VdbeExec RV32 1,136,684 B → 200,184 B after spill-slot coalescing (clang rv32 -O2: 39,006 B, 5.1×); yy_reduce 4.3×, sqlite3Select 2.6× | CTK-011 diary 05 Step 10 | the 1.1 MB was spill addressing beyond 12-bit offsets; the rest is spread over many functions |
| goto microbenchmark: one goto costs 8.6 % | CTK-014 Step 5 | a goto alone is cheap; it is what the scheme does to the *rest* of the function that costs |
| ctk-c's sqlite3VdbeExec in the `wasm` IR: 1 natural loop holding 2,405 of 2,411 blocks, 1,713 block parameters; clang's: 75 loops, 527 parameters. Every large function of ctk-c's SQLite module has exactly one loop; clang's have 23–83 | spike 01 (§9) | in goto functions the loop passes have nothing to work on, and the dispatch's merges triple the phis |

So the dispatch is the largest single cost where it applies, through three mechanisms:

1. Every loop of the function becomes one loop: LICM, strength reduction, unrolling, range analysis and check
   versioning (ctk-c's and apps/wasm's) find nothing to work on.
2. Every value that crosses any back edge crosses the dispatch: register pressure and spills.
3. Each back edge pays `local.set`, `br` and a `br_table`.

It is not the only cause. Without SROA, small struct copies become runtime calls, and ctk-c inlines only leaf functions
without branches. The design addresses all three causes. The dispatch goes because mid has a real CFG. SROA and
mem2reg come because mid has stack slots. Inlining comes as one inliner on mid, merged from ctk-c's and RV32's. CTK-014
will decompose the remaining gap further: §7 orders the passes by its knockouts, and the order should be revisited when
CTK-014 ranks its list.

## 2. The proposal in one picture

```
   C ──► typed AST ──lower (Braun SSA, facts)──┐
   Typed ──► tape ──lower──────────────────────┤
   Wasm binary ──decode, validate, translate───┤
   (a new language) ──lower────────────────────┤
                                               ▼
                         ┌─────────────── mid ───────────────┐
                         │ typed SSA, blocks with parameters  │
                         │ exact eval per op, poison for facts│
                         │ one optimizer (§7)                 │
                         └──────┬──────────────────────┬─────┘
                                │                      │
              structurize, out of SSA,          legalize for the target
              stackify ──► wtree ──►            (ptr → i32, frames, bounds;
              emit.ts, encode.ts                 RV32: i64 pairs, f64 helpers, v128 words)
                                │                      │
                                ▼                      ▼
                           Wasm binary          select ──► x64 / rv32 / a64 machine IR
                      (outside engines,         ──► regalloc ──► emit
                       apps/wasm itself)
```

Read it top to bottom:

1. Every input becomes mid.
2. The optimizer runs once.
3. Then one of two things happens:
   - the Wasm emitter structures the CFG and writes a binary, which any engine runs, apps/wasm included;
   - or a target legalizes mid and selects machine code from it, which is the native path.

The `wasm` IR does not disappear. It becomes mid's subset that the backends already select from, and the Wasm
translator produces mid in that subset, without facts.

## 3. The running example

One small interpreter, used throughout. `run` executes a byte-coded program on an accumulator and a stack. It has:

- a backward `goto` (`goto next`, the interpreter loop);
- a forward `goto` (`goto error`);
- a `switch`;
- a `setjmp` that a failed check `longjmp`s to.

The file is `scripts/04-example.c`; it prints `8 -1 -2` with gcc and with ctk-c.

```c
static jmp_buf fail;

static void check(int v) {
  if (v > 9) longjmp(fail, 1); /* "overflow" */
}

int run(const unsigned char *code, int n, int *stack) {
  int pc = 0, sp = 0, acc = 0;
  if (setjmp(fail)) return -1; /* a failed check lands here */
next:
  if (pc >= n) return acc;
  switch (code[pc++]) {
  case 0: acc += stack[--sp]; goto next; /* pop and add */
  case 1: stack[sp++] = acc; goto next;  /* push */
  case 2: acc += 4; goto next;
  case 3: check(acc); goto next;         /* may longjmp */
  default: goto error;                   /* forward goto */
  }
error:
  return -2;
}
```

### 3.1 Today: the basic-block scheme

This is ctk-c's output (realworld branch, `cli.ts --wir`), abridged: the nest of fifteen `blk`s is cut to the parts
that matter. Local 14 is `$state`, label 1 is the dispatch loop, and labels 2 to 15 are the blocks.

```lisp
(local.set 14 (i32.const 0))
(loop 1                                        ;; the dispatch loop
  (blk 0                                       ;; the unwinding pad's label
    (blk 15 (blk 14 … (blk 3 (blk 2
        (br_table [2 3 6] dflt=2 (local.get 14)))    ;; enter: the entry, `next`, the setjmp landing
      ;; block 2: pc = sp = acc = 0; the jmp_buf gets the token, site 1, the stack pointer; sjv = 0
      …)
      (br_if 4 (local.get 7)) (br 5))          ;; if (setjmp(...)) …
      (return (i32.const -1)))
      …
      (br_table [9 10 11 12] dflt=13 (local.get 9))  ;; the C switch
      …                                        ;; case 0: pop and add
      (seq (local.set 14 (i32.const 2)) (br 1))      ;; goto next: through the dispatch
      …                                        ;; case 1, case 2: the same
      (call func=4 unwind=0 (local.get 5))     ;; check(acc): emit adds `global.get $jtok; br_if 0`
      (seq (local.set 14 (i32.const 2)) (br 1)))
    (return (i32.const -2)))                   ;; error:
  ;; the pad: a longjmp to this activation lands at its site, any other one returns
  (if (i32.eq (global.get $jtok) (local.get 6))
    (seq (local.set 7 (global.get $jval)) (global.set $sp (global.get $jsp))
         (global.set $jtok (i32.const 0)) (local.set 14 (global.get $jsite)) (br 1)))
  (return (i32.const 0)))
```

Each opcode costs a `local.set` of `$state`, a `br` to the loop, and the `br_table` over three entries, before the C
`switch`'s own `br_table`. apps/wasm's translation sees one loop, headed by the dispatch, whose parameters are every
local that any entry reads.

## 4. The mid IR, concept by concept

The concepts are in the order they depend on each other: what a module and a value are, then types, ops and facts, then
what facts mean when they are wrong, memory, control flow, and the ABI. The running example in mid closes the section
(§4.8).

### 4.1 Modules, functions, blocks and values

mid is a toolkit IR, `tk.ir('mid').use(tk.frag.edges, …)`, as `wasm` is today:

- A **function** is a CFG of blocks. A block has **parameters** in place of phis, and every terminator passes
  arguments to its targets (`block.to(args…)`). This is MLIR's and Cranelift's form, and the toolkit's `tk.frag.edges`.
- A **value** is an instance of an op. It has a **type** (`v.type`, as in `wasm` today) and attributes.
- An op may have an **effect**: `read`, `write`, `trap` or `call`. An op without an effect is pure: `dce` may erase it,
  `fold` may evaluate it, and code motion may move it.
- Every op has an **`eval`** lambda with exact semantics. `module.run(fn, args, ctx)` therefore interprets any stage.
  This is the property the whole Wasm pipeline is tested with today, and mid keeps it.

A **module** is a toolkit module of mid functions plus a description of everything around the code: types, imports,
functions, tables, memory, globals, exports, start, element and data segments. That description is a WasmModule without
its code section. It has this shape because both producers already have one:

- the translator reads it from the binary;
- ctk-c's codegen already computes it (`ModuleOut`: types, imports, table, data, stack top, pages, exports).

It is also what the backends already read today (`compileWasm` passes the WasmModule to `layout` and `emitModule`). One
field is new, the **data layout**: `{ ptr: 32 }` for every target today, which fixes the width of a pointer (§4.2).

**The interpreter context** (`ctx` in the evals) is an interface in packages/mid, `MidRuntime`. It provides memory 0,
globals, tables, calls, traps, and the stack pointer. apps/wasm's `Instance` implements it, so instantiation, linking
and the spec runner are reused unchanged.

**The SSA builder** is also in packages/mid. It is extracted from translate.ts: Braun et al.'s on-the-fly construction,
with sealed blocks, incomplete parameters and trivial-parameter removal. A front end writes `def(var, value)` and
`use(var)` per block and gets SSA with block parameters. Wasm locals, C scalars and Typed's locals all go through it.
This is the piece that makes a new front end cheap, and the reason a front end never builds phis by hand.

### 4.2 Types (decision 1)

**Decision.** The value types are `i32`, `i64`, `f32`, `f64`, `v128` and `ptr`. `funcref`, `externref` and `tuple`
(several call results, taken apart by `proj`) are kept as they are in `wasm`. Narrow integers exist only as access
widths of loads and stores (`i32.load8_u`, `i64.store16`). There is no `i1`: comparisons produce an `i32` 0 or 1, as in
Wasm.

**Why no i8, i16 or i1.**

- Every target the toolkit has keeps 32-bit and 64-bit values in registers: Wasm, x86-64, RV32 and AArch64.
- C promotes narrow integers to `int` before any arithmetic, so a narrow value exists in C only in memory and at a
  conversion. ctk-c's codegen already writes both as Wasm ops: `extend8_s`, or `and` with a mask.
- With LLVM's `iN`, every backend would need a type legalizer, and every `eval` would need arbitrary widths.
- An `i1` would need a zero-extension wherever a truth value is stored or added. That 0-or-1 knowledge belongs in the
  range analysis, which `opt/ranges.ts` already has.
- The vectorizer's narrow lanes (`i8x16`) live in `v128` shapes and do not need narrow scalars.

**Why a pointer type.** `ptr` is a value whose width is the data layout's (32 bits for wasm32, and for RV32 and the
sandboxed x86-64 and AArch64 code). Address arithmetic is `ptr.add`; `ptr.fromint` and `ptr.toint` convert. Loads and
stores take a `ptr`. Three things need the distinction between pointers and integers:

- **Alias analysis and escape analysis.** They find an address's root object by walking `ptr.add` chains back to a
  `global.addr`, a `stack.slot`, a parameter, a load or a call. With plain `i32.add`, the base of a sum cannot be told
  from its offset. A stack slot whose address only feeds `ptr.add`, loads and stores has not escaped, so SROA and
  mem2reg may promote it (§4.5). With integers, every use would count as an escape.
- **`inbounds`** (§4.3) is a fact about a base and an offset. It needs an op that says which operand is the base.
- **A native representation.** A sandboxed native target may later keep a `ptr` as a machine address (linear memory's
  base plus the offset) instead of an offset. That is what RV32's `natbase`, `nativ` and `nataddr` reconstruct today,
  per loop, at the machine level. The type keeps that choice open per target, and keeps 64-bit pointers open for a
  native unsandboxed C ABI later.

The cost is small. The Wasm translator writes `ptr.fromint` at each access, which every lowering folds away. The
passes that look at addresses (ranges, checks, vectorize) learn to see through it.

**Rejected.**
- **Wasm's types only**, with addresses as `i32`: this loses the base of a sum, and with it `inbounds` and escape
  analysis.
- **LLVM's typed `getelementptr`**: indexing structures by type is the front end's business, and a byte offset is
  enough. LLVM itself is moving to `ptradd`.

**v128.** It stays a type of its own, as in `wasm` today. The ops keep their 18 kinds with `shape` and `operation`
attributes. Three consumers already depend on this representation:

- x86-64 (SSE4.1) and AArch64 (NEON) select it rule by rule, keyed by the Wasm name;
- RV32 splits it into four words (`rv32/v128.ts`);
- the vectorizer emits it.

**Rejected:** LLVM's `<N x T>` of any width. No target of the toolkit has vectors wider than 128 bits, and the P4's PIE
was measured and not adopted (CTK-009 reference 02). AVX would be a question for later.

### 4.3 Ops and their facts (decision 2)

**Decision: Wasm's names for Wasm's operations.**

Every operation Wasm has keeps its Wasm name and its eval from `numeric.ts`: `i32.add`, `f64.convert_i32_s`,
`i64.load32_u`, `v128.binop {shape, operation}`, `memory.copy` and the rest. mid adds ops only for what Wasm cannot say:

| Op | Meaning | Lowered by the Wasm emitter to |
|---|---|---|
| `ptr.add(p, off) {inbounds?, nuw?}` | address arithmetic, `off` an `i32` (an `i64` with 64-bit pointers) | `i32.add` |
| `ptr.fromint(x)`, `ptr.toint(p)` | conversions | nothing |
| `global.addr {sym, addr}` | the address of a static object: its symbol (its identity, for alias analysis) and the address the front end's data layout gave it | `i32.const addr` |
| `func.addr {func}` | a function pointer: its table index in the wasm32 ABI | `i32.const index` |
| `frame.enter {}`, `frame.leave(fp)` | the function's frame on the shadow stack: take it on entry, give it back before each return | `__stack_pointer` arithmetic |
| `stack.slot(fp) {size, align}` | an addressable local: a slot of the frame, at an offset that a late layout pass assigns from the slots that remain | `i32.add fp, offset` |

**Facts are optional attributes on existing ops.** With no facts, a translated Wasm module is exactly what it is
today.

| Fact | On | Meaning (§4.4 says what "violated" does) |
|---|---|---|
| `nsw`, `nuw` | `i32.add/sub/mul/shl`, `i64.*` | no signed / unsigned wrap |
| `exact` | `div_s/div_u`, `shr_s/shr_u` | no remainder; no 1 bit shifted out |
| `inbounds` | `ptr.add` | the result points into the same object as `p`, or one past its end |
| `volatile` | loads, stores | neither removed, merged, nor reordered with another volatile access |
| `nontrap` | loads | the address is dereferenceable, so the load may be executed speculatively (hoisted) |
| `noalias`, `nonnull`, `deref(n)` | function parameters (`fn.meta`) | C's `restrict`; `sret` and `byval` pointers (§4.7) |

**Why Wasm's names.**

- The vocabulary is complete for C and well specified.
- Its eval tables exist and are tested by the spec suites (v1: 18,830 commands; v2: 52,811 on the arm64 branch).
- Every pass and selector of apps/wasm matches these names, and so do ctk-c's rules (`opt.ts`). Renaming to a generic
  `add` with a type would rewrite all of them for nothing a pass gains: the type is already in the name, and `v.type`
  gives it to code that wants it.

**Rejected:**
- **Generic ops with a type attribute** (MLIR's `arith.addi`): a rewrite of every pass and selector, for no gain.
- **Fast-math flags**: ctk-c compiles strict IEEE.
- **Atomics**: there are no threads in any target. `_Atomic` objects stay plain accesses, as ctk-c does since cdb0b4e.
  Atomics come when threads come.

**Why `volatile` now.** ctk-c ignores `volatile` today: `CType` keeps no qualifiers, as `cse.ts` says. That is harmless in
Wasm. On the native path
the P4's peripherals are memory-mapped, so `volatile` has to survive into the optimizer. Every pass that removes,
merges or moves accesses must respect it.

**Address folding becomes a fact, not a gamble.** The miscompile 8b7d3e7 (`buf[i+1]` with `i = -1`) folded `x + c` into
a load's offset where the address could wrap. A load's `offset` is added without wrapping, but `i32.add` wraps. In mid,
the fold `load(ptr.add(p, c) {inbounds})` → `load(p) {offset c}` is valid by definition when `c ≥ 0`. Without
`inbounds`, a pass must prove that the sum does not wrap, as x64's selector does today with ranges.

**Aliasing facts.** The first alias analysis is basic and needs no new front-end facts:

- distinct roots do not alias: two `global.addr`s, a `stack.slot` that has not escaped against anything else, and
  `noalias` parameters;
- the same root at disjoint constant offsets does not alias.

C's type-based aliasing (TBAA) is deferred: real code breaks strict aliasing, its gain has not been measured, and the
basic analysis comes first. `-fno-strict-aliasing` becomes meaningful only when TBAA arrives.

The C front end gets `-fwrapv` as an option, which drops `nsw`. QuickJS's manifest compiles the reference build with
`-fwrapv` (its Makefile's flag), so ctk-c must compile QuickJS with it too, once it emits `nsw`.

### 4.4 When a fact is wrong: poison in the interpreter

A fact the front end asserts is undefined behaviour when it does not hold. The optimizer may rely on it. Hoisting
`i + 1 {nsw}` out of a guard is fine, and so is reasoning that `i + 1 > i`. mid's eval makes this precise in the style
of LLVM's poison, simplified:

- An op whose fact is violated (an `nsw` add that overflows, an `exact` shift that drops a 1 bit) evaluates to the
  sentinel **POISON** instead of a number.
- Pure ops propagate POISON. `select` propagates it only from the operand it selects.
- POISON reaching a branch condition, a switch, an address, a stored value, a call argument or a return value throws
  `UBError`. This is not a trap; it is how the interpreter reports that the program, or a pass, broke a fact.
- `inbounds` is checked when the base's object is known: a `global.addr` (its symbol's size) or a `stack.slot` (its
  size). Any other base is unchecked.

This gives three things:

- **Passes may speculate.** A hoisted `nsw` add that overflows on a path where nothing uses it is not an error.
- **Front-end bugs show up.** A C program without undefined behaviour (Csmith's are, by construction) that raises
  `UBError` in the interpreter has a wrong fact in its lowering: a front-end bug.
- **Pass bugs show up.** A pass that keeps `nsw` on an add it made able to overflow, or makes a poisoned value reach a
  branch, fails the differential test of that pass.

Lowering to Wasm or to a machine drops the facts. Wasm's wrapping add is a refinement of an `nsw` add: it gives a value
wherever the `nsw` add gives one.

### 4.5 Memory, the stack and the sandbox (decision 3)

**Decision.** mid has one flat linear memory per module, addressed by `ptr`, plus Wasm's globals and tables. A
function's addressable locals live in a **frame** that `frame.enter` takes from the shadow stack (the
`__stack_pointer` global, as ctk-c does today), and that `stack.slot`s divide. **Memory safety is the target's job and
never relies on front-end facts.**

Spelled out:

- **Scalars whose address is never taken are SSA values from the start.** The SSA builder handles them, as ctk-c turns
  them into Wasm locals today. Everything else (address-taken locals, structs, arrays) is a `stack.slot`.
- **SROA and mem2reg promote slots** whose address does not escape. A struct copy between such slots becomes scalar
  copies, or nothing. The `memory.copy` of a known small size between any two addresses becomes loads and stores. This
  is the 25 % of lua-fib's excess that CTK-014 measured.
- **The sandbox.** In Wasm, an access outside linear memory traps. A native target keeps that property as it does now:
  a guard region on x86-64 and AArch64, explicit `mem.check`s on RV32 and in `--checked` builds. The bounds
  legalization (`backend/legalize.ts`) inserts the checks **after** the optimizer. The check optimization
  (`opt/checks.ts`) removes them only on proofs: ranges, dominating checks, versioned loops.

  `inbounds` and `nsw` never remove a check. A C program with undefined behaviour may compute any address, and the
  sandbox must hold anyway. The facts do help indirectly: they make ranges exact. `i + 1 {nsw}` does not wrap, so the
  range analysis need not widen it to "unknown", and more checks are *proved* redundant.
- **What C's UB buys the optimizer, and what Wasm requires.**

| | C front end may assume | the target must still guarantee |
|---|---|---|
| signed overflow | does not happen (`nsw`) | a defined result (wrapping) |
| out-of-object pointer | does not happen (`inbounds`) | an out-of-memory access traps or is caught |
| division by zero, `INT_MIN / -1` | does not happen | a trap (Wasm's `div_s`); C lowers to the trapping op, so the trap is an effect and the division is not hoisted |
| float → int out of range | does not happen | a defined result: C lowers to `trunc_sat`, which is pure |
| uninitialized local | anything | some value (the SSA builder gives 0, as Wasm's locals are) |

**Rejected:**
- **Facts that remove bounds checks** (trust `inbounds`): this breaks the sandbox on any C bug.
- **Frames in the machine stack for the sandboxed targets**: pointers to frame objects are stored in linear memory as
  32-bit offsets, so the frame must be in linear memory.
- **An unsandboxed native mode** (raw 32-bit pointers on the P4, for firmware that needs memory-mapped I/O) is a later
  option. The `ptr` type makes it a target lowering, not a new IR; it is an open question (§13).

### 4.6 Control flow and its exits (decision 4)

**Terminators.** These are `tk.frag.edges`' `jump`, `br` (with its `hint`, for `__builtin_expect`), `switch`, `ret` and
`trap` (Wasm's `unreachable`).

`switch` takes a value, `[case, edge]` pairs and a default edge. The structurizer emits a dense switch as `br_table`, and
the backends emit it as a jump table, as both do today for a translated `br_table`. A sparse switch can be split by a
pass into a compare tree. ctk-c's `switchTable` heuristic (at least 4 cases, density) moves into that pass, without its
rule that a target before the block keeps the compare chain. That rule exists only because of the dispatch: SQLite's
and Lua's opcode switches sit in goto functions, and until 8f13515 they paid one compare per case.

**`goto`** is a `jump` to the label's block. Nothing more.

**Computed goto** (`&&label`, `goto *p`, GNU C) needs no new terminator:

- `&&L` is the `i32` constant k_L, L's index among the function's address-taken labels;
- `goto *p` is `switch p [0 → L0, 1 → L1, …]`.

Every `goto *` site is its own switch, so the native backends emit one jump table per site. That is exactly the
threaded-dispatch code computed goto is written for. In Wasm it is a `br_table` per site. ctk-c refuses computed goto
today, so QuickJS and Lua are compiled without it (DIRECT_DISPATCH 0, no LUA_USE_JUMPTABLE). With this lowering they
could take it.

**Rejected:** an `indirectbr` with `blockaddress` as in LLVM. It needs label addresses as machine addresses, which Wasm
does not have, and a switch over label indices is what Wasm needs anyway.

**Calls.** The call ops stay as in `wasm`:

- `call {func}`;
- `call_indirect {sig, table}`, through the table: a C function pointer is a table index in the wasm32 ABI, and
  `func.addr` gives it;
- `proj`, for several results.

`return_call` (tail calls) comes when a front end needs it; TRE handles self-recursion first.

**Traps** are effects (`effect: 'trap'`) on the ops that may trap (division, trapping truncation, loads and stores in
a sandbox, `call_indirect`), plus the `trap` terminator.

**setjmp and longjmp: the current scheme, made explicit.** ctk-c's scheme (9020325) is already made of ordinary Wasm
operations, and that stays true in mid. The C front end lowers it with no new op:

- **The activation's token:** `++$jctr` in the entry block, into an SSA value.
- **The setjmp site:** stores of the token, the site number and the stack pointer into the `jmp_buf`, then a `jump` to
  the site's continuation block. That block has one more parameter, the setjmp's value, and the setjmp edge passes 0.
- **After a call that may unwind**, as `unwindAnalysis` decides: `t = global.get $jtok; br t, pad(…), cont(…)`.
- **The pad:** `br (i32.eq $jtok, tok), land(…), leave()`. `leave` returns, and the caller's own test unwinds further.
  `land` restores the stack pointer, clears `$jtok`, and does `switch $jsite [k → site_k(vars…, $jval)]`.

What C requires of the variables after a longjmp holds by construction. The landing edge passes the values that reach
the pad, which are the current values of the variables. C11 7.13.2.1 allows less (non-volatile locals modified since
setjmp are indeterminate), so this is a refinement.

Inlining works without special cases. An inlined callee's pad returns into the caller's code, whose test after the call
takes the caller's own pad. Wasm exception handling would replace the test after each call with a `try_table` around
it, which changes only the emitter. A native longjmp that saves registers could replace it too. Both are open (§13).

**Why not LLVM's `invoke` and landing pads now.** Nothing in mid needs to know that a call may unwind: the test after the
call is an ordinary branch, so every pass already handles it. A language with exceptions, or Wasm EH, is the moment to
add an unwind edge to `call`. The explicit test lowers to it.

**The CFG this makes can be irreducible.** A landing edge `pad → site` enters the site's continuation from the pad. If a
call that may unwind comes *before* the setjmp site in the function, the cycle has two entries. The structurizer
handles that (§5.3), and it costs nothing that matters: in SQLite, Lua and QuickJS one function calls setjmp,
`luaD_rawrunprotected`, and it has 3 blocks (spike 03).

### 4.7 The ABI boundary (decision 5)

**Decision.** mid has scalar types only, and the C front end lowers C's ABI, as clang does for LLVM:

- structs are passed by pointer to a caller-made copy, and returned through an `sret` pointer;
- varargs go in a buffer whose pointer is the last argument;
- function pointers are table indices.

ctk-c's wasm32 ABI (CTK-008 design, "ABI and memory layout") is unchanged. mid carries `sret`, `byval`, `noalias` and
`deref(n)` as parameter facts (§4.3), for the optimizer only. A shared helper, `packages/mid/abi`, holds the
target C ABIs the front ends need:

- **wasm32**: today's;
- **ilp32f**: for calls from native C code to the P4 firmware's C functions, which take small structs in registers.

It is used only at the edges of a program: imports and exports with a C name. Calls between functions compiled by the
toolkit use the simple convention on every target.

**Why the front end, and not a mid-level aggregate type with an ABI lowering pass:**

- A C ABI is about C's types (bit-fields, unions, alignment, homogeneous float aggregates), and the front end has them.
- LLVM's experience is that aggregates in the IR do not save backends from knowing the C ABI.
- Our backends then never see an aggregate. Every pass deals with scalars, slots and copies, which SROA understands.

### 4.8 The running example in mid

`run`, as the C front end would lower it, before optimization, written in the toolkit's printing style. Block
parameters carry the C variables `pc`, `sp` and `acc` and the setjmp value `v`. `{…}` are attributes and facts. Global
names stand for the indices ctk-c uses.

```
fn run(%code: ptr, %n: i32, %stack: ptr) -> i32 {
  entry:
    %c     = global.get $jctr
    %tok   = i32.add %c, 1                       ; this activation's token
    global.set $jctr, %tok
    %env   = global.addr {sym fail, addr 1132}
    i32.store %env, %tok {offset 0}              ; setjmp(fail): token, site 1, stack pointer
    i32.store %env, 1 {offset 4}
    %sp0   = global.get $__stack_pointer
    i32.store %env, %sp0 {offset 8}
    jump site1(0, 0, 0, 0)                       ; pc, sp, acc, and setjmp's value 0
  site1(%pc0: i32, %sp1: i32, %acc0: i32, %v: i32):
    br %v, ret_m1(), next(%pc0, %sp1, %acc0)     ; if (setjmp(fail)) return -1
  ret_m1:
    ret -1
  next(%pc: i32, %sp: i32, %acc: i32):            ; next:
    %done  = i32.ge_s %pc, %n
    br %done, ret_acc(), body()
  ret_acc:
    ret %acc
  body:
    %pa    = ptr.add %code, %pc {inbounds}
    %op    = i32.load8_u %pa
    %pc1   = i32.add %pc, 1 {nsw}
    switch %op [0 → pop(), 1 → push(), 2 → add4(), 3 → chk()], error()
  pop:
    %sp2   = i32.sub %sp, 1 {nsw}
    %o     = i32.shl %sp2, 2 {nsw}
    %px    = ptr.add %stack, %o {inbounds}
    %x     = i32.load %px
    %acc1  = i32.add %acc, %x {nsw}
    jump next(%pc1, %sp2, %acc1)                  ; goto next
  push:
    %o2    = i32.shl %sp, 2 {nsw}
    %py    = ptr.add %stack, %o2 {inbounds}
    i32.store %py, %acc
    %sp3   = i32.add %sp, 1 {nsw}
    jump next(%pc1, %sp3, %acc)
  add4:
    %acc2  = i32.add %acc, 4 {nsw}
    jump next(%pc1, %sp, %acc2)
  chk:
    call check(%acc)                             ; may unwind (unwindAnalysis)
    %u     = global.get $jtok
    br %u, pad(%pc1, %sp, %acc), next(%pc1, %sp, %acc)
  error:                                         ; goto error: a jump, nothing more
    ret -2
  pad(%pp: i32, %ps: i32, %pa2: i32):
    %t     = global.get $jtok
    %mine  = i32.eq %t, %tok
    br %mine, land(), leave()
  leave:
    ret 0                                        ; the caller tests $jtok and unwinds further
  land:
    %jv    = global.get $jval
    %jsp   = global.get $jsp
    global.set $__stack_pointer, %jsp
    global.set $jtok, 0
    %site  = global.get $jsite
    switch %site [1 → site1(%pp, %ps, %pa2, %jv)], trap()
  trap:
    trap
}
```

Three things to notice:

1. **The `goto`s are edges.** `next` is a loop header with four latches, and `site1` is the header of the outer loop
   that the landing closes. Both are natural loops: `site1` dominates `land`, and `next` dominates its latches. This
   CFG is reducible, because no call that may unwind comes before the setjmp.
2. **The facts are where C put them.** `pc + 1` is `nsw`, and `code + pc` is `inbounds`. A range analysis on `next`
   sees `pc` as an induction variable with step 1, bounded by `n`.
3. **`check` is a call that may unwind**, so the test after it is a branch the optimizer can see. If the inliner
   inlines `check`, the `longjmp` inside it becomes a jump to `pad` with the globals set. A pass that knows `$jtok`
   was just set non-zero can fold the test.

### 4.9 What each front end can tell mid, and the facts still to add

§4.3's facts are the ones C needs first. This section lists what each front end knows that could help the optimizer
and the backends, and the facts not decided above. Every new fact follows the rules of §4.3–§4.5:

- it is optional, and dropping it is always correct, only slower;
- eval checks it: a violated fact gives POISON or throws `UBError`, so a wrong fact is a front-end bug the tests catch;
- it never removes a sandbox check.

Each is added in phase 4 only when it pays, measured on uu.

**Why the Wasm path cannot have them.** clang knows every fact below while it compiles C, but Wasm has no way to
write them down. The translator therefore produces mid without facts, and the range analysis has to prove again what
the source stated. This is part of gap 2 on real code: clang→Wasm→our backend is about 1.13× native clang. zlib's
longest_match takes 6 instructions per byte compare against clang's 3, because a wrapping `i32.add` cannot be folded
into the address. C → mid keeps the facts, which is how ctk-c's native path can beat clang's Wasm.

**By front end.**

| Front end | What it knows | What it gives mid |
|---|---|---|
| C | signed overflow and out-of-object pointers are undefined; `restrict`; `volatile`; struct sizes and alignment; the standard library's functions; `_Bool`; `noreturn` and `__builtin_expect`; `const` objects; `static` linkage | §4.3's facts and the table below |
| Wasm binary | only the module (§1.1) | nothing; ranges and checks prove what they can |
| Typed | frame arrays (distinct `stack.slot`s, so distinct roots in §4.3's alias analysis for free); array lengths; its own value ranges | `range`, and `inbounds` on its array indexing |
| a Game Boy recompiler (gb-riscv32's ROM translator, should it move onto mid) | ROM is read-only; the I/O registers are memory-mapped; which CPU flags are dead | `readonly` for ROM, `volatile` for I/O. Flags are SSA values, so DCE removes dead ones without a fact |
| a garbage-collected language (none yet) | which values are pointers | stack maps at safepoints. These are required, not hints, and would be a new concept in mid; out of scope until such a language exists |

**Facts to add.** These are not in §4.3. They are listed in the order expected to pay, following CTK-014's ranking.

| Fact | On | Meaning; when violated | Pays for | From |
|---|---|---|---|---|
| `align(n)` | loads, stores, `memory.copy` | the address is a multiple of n (Wasm's own `align` is only a hint); otherwise `UBError` | copy expansion into word-sized pieces on RV32 (§4.5). With byte-safe pieces, CTK-014's `inlineCopy` made luaV_execute 2 % larger on RV32 | C's types; `stack.slot {align}` and `global.addr` already know theirs |
| `cold`, `noreturn` | functions (`fn.meta`), and the calls to them | rarely called, or never returns; a `noreturn` call that returns throws `UBError` | block layout; slow paths out of line; register priorities. RV32's bounds-check slow paths are 37–41 % of the big functions' bytes (CTK-014 #4) | `_Noreturn`, `abort`, `exit`, `longjmp`; error paths such as Lua's `luaG_runerror` |
| branch weights | `br` (today only a `hint` for `__builtin_expect`, §4.6), `switch` edges | probabilities; a hint, never violated | which side falls through; layout | `__builtin_expect`; derived from edges into `noreturn` calls |
| `builtin(name)` | calls | the callee is the standard function `name`, with C's semantics (not under `-fno-builtin`) | §7.2's item 8: simplifying and expanding `strchr`, `strlen`, `memcpy`. speedtest1's `strchr` runs 99.6 M instructions against clang's 5.8 M | the C front end, for declared standard functions |
| `readonly` | `global.addr` symbols | nothing stores to the object; a store throws `UBError` | loads at constant offsets fold to the initializer's bytes; no store aliases it | C `const` objects and string literals; ROM |
| `range(lo, hi)` | loads, call results, parameters | the value lies in [lo, hi]; otherwise POISON | the range analysis starts narrower: more bounds checks proved, smaller switch tables | C `_Bool` (0..1); Typed's ranges. Not C's `enum`, which may hold any `int` |
| `pure`, `readmem` | functions | no effect, or only reads memory; a store inside throws `UBError` | GVN and LICM across calls; removing dead calls | `__attribute__((const))` / `((pure))`, or inferred |
| internal | functions | no caller outside the module | the inliner may delete a function or change its convention; interprocedural constants | C `static`. ctk-c compiles whole programs, so this is mostly inferred |

**Still not added:** TBAA, fast-math and atomics (§4.3), and facts that remove checks (§4.5).

## 5. Out of mid: the structurizer and the Wasm emitter (decision 6)

### 5.1 The pipeline

```
mid (optimized) ──► make reducible (§5.3) ──► out of SSA: block parameters → Wasm locals,
    parallel copies on edges, locals coalesced ──► stackify: single-use values in order become operands
    ──► structure (§5.2) ──► wtree ──► emit.ts (labels → depths) ──► encode.ts ──► Wasm binary
```

The last two stages exist: ctk-c's `emit.ts` and `encode.ts` take `wtree`. **`wtree` is kept as the structurizer's
output form and retired only as an optimization IR.**

- **Out of SSA.** Every block parameter becomes a Wasm local, and every edge with arguments becomes a parallel copy,
  sequentialized with a temporary on a cycle. Critical edges with arguments get a block of their own. The copies are
  then coalesced: a parameter and its arguments share a local when they do not interfere. The allocator in
  `backend/common/regalloc.ts` (iterated register coalescing) does exactly this when given one register class per Wasm
  type and an unlimited number of colors. Its colors are the locals, so the emitter reuses it instead of writing a
  second coalescer.
- **Stackify.** A value with one use, defined in the same block before the use, with nothing in between that could
  change what it reads, is emitted as an operand of its use instead of `local.set` plus `local.get`. These are the
  trees ctk-c builds today (LLVM's `WebAssemblyRegStackify` does the same).

### 5.2 Structuring a reducible CFG

The algorithm is Norman Ramsey's "Beyond Relooper: recursive translation of unstructured control flow to structured
control flow" (ICFP 2022). It produces the kind of nesting LLVM's `CFGStackify` produces, from a short recursive
formulation, and it needs only the dominator tree and a reverse postorder, both in `tk.std`.

- **A loop header** (the target of a back edge) is emitted as `loop`, and its back edges are `br` to it.
- **A merge node** (a block with two or more forward predecessors) is emitted after a `block` that closes just before
  it. A branch to it is a `br` out of that block. A node `x`'s merge children in the dominator tree are taken by
  reverse-postorder number, highest first: the latest merge node follows the outermost `block`, and the earliest
  follows the innermost. Every forward branch is then a `br` outward.
- **Any other block** has one predecessor. It is emitted inline, at its branch.

```
doTree(x)       = if x is a loop header: loop { nodeWithin(x, mergeChildren(x)) }
                  else nodeWithin(x, mergeChildren(x))
nodeWithin(x, [])      = code(x); for each edge x → y: doBranch(x, y)
nodeWithin(x, y :: ys) = block { nodeWithin(x, ys) }; doTree(y)
doBranch(x, y)  = br to y's label   if x → y is a back edge, or y is a merge node
                  doTree(y)         otherwise (y is x's only-predecessor child)
```

On a reducible CFG it copies no code and needs no label variable. A C `switch` becomes one `br_table` whose targets are
the labels of the enclosing blocks.

**`run`, structured.** The two loops of §4.8 become two Wasm `loop`s, and `pad`/`land` are inline in `chk`'s code
because each has one predecessor. Locals: `pc`, `sp` and `acc` are each one local after coalescing. Hand-derived from
the algorithm:

```wasm
(local.set $tok (i32.add (global.get $jctr) (i32.const 1)))
(global.set $jctr (local.get $tok))
(i32.store offset=0 (i32.const 1132) (local.get $tok))
(i32.store offset=4 (i32.const 1132) (i32.const 1))
(i32.store offset=8 (i32.const 1132) (global.get $__stack_pointer))
(loop $site1                                         ;; entered from the entry and from the landing
  (if (local.get $v) (then (return (i32.const -1))))
  (loop $next                                        ;; goto next
    (if (i32.ge_s (local.get $pc) (local.get $n)) (then (return (local.get $acc))))
    (local.set $op (i32.load8_u (i32.add (local.get $code) (local.get $pc))))
    (local.set $pc (i32.add (local.get $pc) (i32.const 1)))
    (block $error
      (block $chk (block $add4 (block $push (block $pop
        (br_table $pop $push $add4 $chk $error (local.get $op)))
        ;; pop
        (local.set $sp (i32.sub (local.get $sp) (i32.const 1)))
        (local.set $acc (i32.add (local.get $acc)
          (i32.load (i32.add (local.get $stack) (i32.shl (local.get $sp) (i32.const 2))))))
        (br $next))
        ;; push
        (i32.store (i32.add (local.get $stack) (i32.shl (local.get $sp) (i32.const 2))) (local.get $acc))
        (local.set $sp (i32.add (local.get $sp) (i32.const 1)))
        (br $next))
        ;; add4
        (local.set $acc (i32.add (local.get $acc) (i32.const 4)))
        (br $next))
      ;; chk
      (call $check (local.get $acc))
      (br_if $next (i32.eqz (global.get $jtok)))
      ;; pad
      (if (i32.ne (global.get $jtok) (local.get $tok)) (then (return (i32.const 0))))
      ;; land: one site, so the switch over $jsite is a jump
      (local.set $v (global.get $jval))
      (global.set $__stack_pointer (global.get $jsp))
      (global.set $jtok (i32.const 0))
      (br $site1))
    ;; error
    (return (i32.const -2))))
(unreachable)
```

The interpreter loop is now a `loop` with four `br $next`. There is no `$state`, no dispatch `br_table`, and only the C
`switch`'s `br_table` remains. apps/wasm translates this back to the CFG of §4.8, with two natural loops, and its loop
passes see them.

### 5.3 Irreducible control flow and setjmp sites

A CFG is irreducible when a cycle has more than one entry. Spike 03 compiled SQLite 3.54.1, Lua 5.4.9 and QuickJS
2026-06-04 to LLVM IR at -O0, whose CFG is the source's, and measured every function:

| | functions | irreducible | their multi-entry regions [blocks, entries] | blocks node splitting copies |
|---|--:|--:|---|--:|
| SQLite (sqlite3.c) | 2,482 | 1: sqlite3VdbeExec | [25, 2] at `abort_due_to_error` | 7 |
| Lua (src/*.c) | 1,054 | 0 | | |
| QuickJS (quickjs.c with its wasm32 configuration, libregexp, cutils, dtoa) | 1,745 | 2: JS_SetPropertyInternal, JS_CallInternal | [38, 3] at `prototype_lookup`; [1,083, 2] at `exception` | 14; 11 |
| all | 5,281 | 3 (0.06 %) | | |

So:

- **Node splitting first.** For each irreducible region, keep the entry that reaches the most of the region and copy
  the part of the region that each other entry reaches before it meets an entry. The copies then lead into the kept
  entry, and the region has one entry. Splitting is done when the copy stays below a budget (say 64 blocks or 2,000
  values), so code size stays bounded.

  JS_CallInternal is the case that matters. Its 1,083-block region is the interpreter loop plus `exception:`, which is
  entered both from the loop and from the prologue. Copying the 11 blocks of the exception path keeps the whole
  interpreter a natural loop.
- **A dispatch for the rest.** A region over budget gets LLVM's `FixIrreducibleControlFlow` treatment: a new header
  block with a label parameter, every edge into any entry of the region routed through it, and a `switch` there. In
  mid the label is a block parameter; in Wasm it is a local and a `br_table`. Only that region pays, never the whole
  function, and none of the three programs needs it.
- **setjmp sites** are not a special case. When a landing edge makes a region irreducible, splitting or the dispatch
  handles it like any other region.

### 5.4 How the structurizer is shown correct

- **The validator.** apps/wasm's validator checks every function the emitter writes, so a wrong label depth or stack
  shape fails at once.
- **Round trips.** Every module of the spec suites (v1, and v2 with SIMD), every clang-compiled module of the
  benchmarks and the real-world ladder, and every module ctk-c compiles is translated Wasm → mid → Wasm. The result is
  re-run on the reference interpreter, on apps/wasm's native backends and on outside engines. The gate is the same
  observable results: spec assertions, program output, exit codes and checksums, not the same bytes.
- **The eval oracle.** Given the same inputs, a mid function and its re-translated Wasm run on the interpreter must
  agree.
- **Random CFGs.** A generator of reducible and irreducible CFGs, with arithmetic and a step counter, checks the
  structurizer alone: the emitted Wasm against the mid interpreter, thousands of graphs per run, both splitting and the
  dispatch.

## 6. Out of mid: the backends (decision 7)

**Decision.** The backends keep selecting from the subset of mid that is today's `wasm` IR. A target-independent
legalization, `mid → wasm subset`, runs first and removes what they do not know:

- `ptr` becomes `i32` (`ptr.add` is `i32.add`; `ptr.fromint` and `ptr.toint` vanish);
- `global.addr` and `func.addr` become constants;
- `frame.enter`, `frame.leave` and `stack.slot` become `__stack_pointer` arithmetic, with the frame laid out from the
  slots that remain;
- facts are dropped.

After that, each target's pipeline is exactly what it is today:

| Target | Today | With mid |
|---|---|---|
| x86-64 | translate → unroll → vectorize → (bounds, checks) → `tk.lower(Wasm, X64)` → regalloc → emit | mid → optimizer → legalize → unroll → vectorize → (bounds, checks) → `tk.lower(Mid, X64)` → … |
| AArch64 | the same with `tk.lower(Wasm, A64)`; guard region, x28 base | the same as x86-64 |
| RV32 | translate → inline → retdup → unroll → bounds → checks → v128/i64/f64/f32/div/bits legalization (`wasm-rv32`) → hoist → select → natbase, nativ, nataddr, sink, sched, wrapsplit → regalloc → emit | mid → optimizer (inline and retdup are mid passes now) → legalize → unroll → bounds → checks → `wasm-rv32` → … unchanged |

**Why the subset first.**

- It makes the native path for C (phase 4) a change to the front of the pipeline only.
- Three backends, the spec suites on five engines and the P4's runtime keep working as they are, and their gates prove
  the new path.
- Native-specific improvements then come one at a time, each measured. The first candidate is keeping a `ptr` as a
  native address on RV32, which would make `natbase`, `nativ` and `nataddr` unnecessary for C code (they stay for
  Wasm input). Others are selection of `ptr.add {inbounds}` into addressing modes without a range proof, and frame
  slots at `sp` offsets.

**Where legalization lives.**

- The target-independent part (`mid → wasm subset`, bounds) is in packages/mid.
- The per-target part stays with each backend: RV32's `wasm-rv32` (pairs, helpers, words) and its `hoist`.

**The backends' home.** In phase 4 they move from apps/wasm/src/backend to `packages/backend`
(`@go-go-golems/ctk-backend`, private), because apps/c then calls them directly. The runtime ABI (context, function
objects, tables, traps) moves with them. A C program compiled natively is still an *instance*, with a linear memory,
globals and a table, and the existing runtimes (runtime.c, the RV32 emulator runtime, the P4 firmware loader)
instantiate it from the same descriptor.

**`run`'s interpreter loop on RV32, native path.** This is hand-written to show the shape the backend's conventions
give; it is not compiler output. s11 is linear memory's base and s10 the bounds limit, as in backend/rv32. `pc`, `sp`
and `acc` are in s1, s2 and s3, and the native bases of `code` and `stack` are hoisted.

```asm
.Lnext:                         # loop header: pc s1, sp s2, acc s3; s4 = s11+code, s5 = s11+stack
    bge   s1, s0, .Lret_acc     # pc >= n   (n in s0)
    add   t0, s4, s1
    lbu   t1, 0(t0)             # code[pc]  (its bounds check: versioned out of the loop, or `bgeu` + slow path)
    addi  s1, s1, 1
    li    t2, 3
    bgtu  t1, t2, .Lerror
    slli  t1, t1, 2             # jump table: one indirect jump per opcode, as clang's
    add   t1, t1, a5            # a5: the table's address
    lw    t1, 0(t1)
    jr    t1
.Lpop:
    addi  s2, s2, -1
    slli  t0, s2, 2
    add   t0, s5, t0
    lw    t0, 0(t0)             # stack[sp]
    add   s3, s3, t0
    j     .Lnext
.Ladd4:
    addi  s3, s3, 4
    j     .Lnext
.Lchk:
    mv    a0, s3
    call  check
    lw    t0, JTOK(s9)          # the unwinding test: lw + bnez, as today
    beqz  t0, .Lnext
    ...                         # pad, land
```

Today the same loop runs through the dispatch: `li t, 2; j .Ldispatch` and a second jump table on `$state` before the
opcode's.

## 7. The passes (decision 8)

### 7.1 What each existing pass becomes

| Pass | Today on | Becomes | Why |
|---|---|---|---|
| ctk-c `fold` | wtree | **merged** into mid's fold (eval-based, as `tk.std.fold`, with Wasm's four typed constants) | the same idea twice |
| ctk-c `peep` (opt.ts rules) | wtree | **ported** as a `tk.rules` set on mid; the op names already match | identities, inverted compares, powers of two; the offset fold becomes the `inbounds` rule (§4.3) |
| ctk-c `cse` | wtree, regions | **dropped**, replaced by GVN | SSA makes it a hash of value numbers; loads need alias analysis, which cse.ts lacks |
| ctk-c `licm` | wtree loops | **rewritten** as LICM on SSA (natural loops, preheaders); the regrouping of sums kept as a reassociation step | 176 lines become a short pass; with loop rotation (below) it also hoists out of `while` loops |
| ctk-c `sr` | wtree loops | **ported** as strength reduction of induction variables on SSA, with its rule kept: do not replace an index that a check's range depends on | the same transformation, on any front end's loops |
| ctk-c `tre` | wtree | **ported** to SSA (a back edge to a new loop header with the accumulator as a block parameter) | CTK-014: tailcallelim 1.042, fib 1.49 |
| ctk-c `inline` | wtree, leaf functions only | **merged** with rv32/inline.ts into one mid inliner with a cost model per target | CTK-014: inline 1.167 geomean, the second-largest knockout |
| wasm `ranges` | wasm | **moved** to mid as an analysis; reads `nsw`/`nuw` facts (an `nsw` add of ranges does not wrap) | used by checks, unroll, vectorize, selectors |
| wasm `unroll` | wasm | **moved** | unchanged |
| wasm `checks` | wasm, after bounds | **moved**; still runs after the bounds legalization, per target | the sandbox's own optimization |
| wasm `clone` | wasm | **moved**, a utility | loop versioning |
| wasm `vectorize` (CTK-013) | wasm, x64 | **moved**; uses `inbounds`, `nsw`, `noalias` to skip runtime tests when the front end gives them | it proves today what C states |
| rv32 `inline`, `retdup` | wasm, RV32 only | `inline` merged (above); `retdup` **moved** as tail duplication, enabled per target | shrink-wrapping benefits every target |
| rv32 `hoist`, natbase, nativ, nataddr, sink, sched, wrapsplit | wasm-rv32, RV32 machine IR | **stay** in the RV32 backend | target-specific |
| typed: cfg, fold, simplify, constprop, dce, licm, lvn, strength, inline, thread, rotate, sccp, specialize, dfe, promote | typed | **replaced** by mid's (SCCP, GVN, jump threading, loop rotation, mem2reg) when Typed moves (phase 6); `specialize`/`pe` stay Typed's | typed's are written for locals and trees |
| typed: bcm, caddr, guards | typed | **stay** in Typed's lowering | language-specific |

### 7.2 The first new passes, by expected value

The order follows CTK-014's knockouts and decomposition.

> **Update 2026-12-06, CTK-014's final ranking.** Source: `ctk-014/gaps`,
> `design-doc/01-our-gaps-with-upstream-llvm-…md`. It confirms the order below, with three changes.
>
> - **In step 2, the copy expansion is the valuable half; SROA is not.** Expanding constant-size `memory.copy` and
>   `memory.fill` into loads and stores is CTK-014's top item. Its `inlineCopy` prototype, off by default in ctk-c,
>   takes gap 1 from 1.52 to 1.39, makes Lua 6–25 % faster, and cuts wikisort's Ir ratio from 7.0 to 2.2. SROA after
>   mem2reg knocks out at 0.998, so it comes later, if at all.
>   - On RV32, expand into 4-byte pieces, or let the backend inline small copies: each inlined access has its own bounds
>     check, and luaV_execute grew 85,532 → 87,308 bytes with 8-byte pieces.
> - **Jump threading with CVP** moves up to right after the inliner. In LLVM it is worth 1.046 overall, lua-fib 1.162
>   and QuickJS 1.083.
> - **LICM** knocks out at 0.994 on the real programs; it stays only as part of loop rotation for the kernels. Loop
>   rotation, unrolling, LFTR and strength reduction are worth 1.089 on the kernels but 1.009 on the real programs.
>
> **The dispatch is confirmed as the main cause.** luaV_execute keeps 73 values live at the dispatch head and
> sqlite3VdbeExec 102, against clang's 4 and 10. That gives 806 spills and 4,410 reloads on RV32 against 116 and 261.
> Turning off ctk-c's passes or the backend's inliner changes the spill counts by less than 2 %. Step 1 therefore stays
> first.
>
> **Backend items outside mid,** to schedule after phase 1:
> - RV32's out-of-line bounds-check slow paths, shared (37–41 % of big functions' bytes);
> - x86-64 address folding and peepholes (zlib's longest_match: 6 instructions per byte compare against clang's 3);
> - RV32 nativ.ts accepting non-constant loop starts (quicksort −7 to −11 %).

1. **The C → mid lowering itself.** It removes the basic-block scheme: 1.89× on goto-all kernels, and 57–76 % of Lua's
   excess. Not a pass, but first.
2. **mem2reg and SROA** on stack slots, with small `memory.copy`/`memory.fill` of constant size expanded to loads and
   stores (25 % of lua-fib's excess; the 3.4× of `ins i = *pc++`).
3. **The inliner**, with a cost model, `static inline` hints and call-site counts (1.167). JS_FreeValue/DupValue and
   crcu8 are the named cases.
4. **Loop rotation and LICM on SSA** (loop-rotate 1.139; loop-all 1.217 together with unroll).
5. **Instcombine-like rules and IV simplification** (1.032, 1.030), **TRE** (1.042), **jump threading** (1.021).
6. **GVN with load forwarding** on the basic alias analysis. Its knockout is about 1.00 in LLVM because early-cse and
   instcombine overlap it, but ours replaces a weak cse.ts, so its value is higher here than LLVM's knockout suggests.
7. **SCCP.** Typed has one; it becomes mid's when Typed moves, or earlier if it pays.
8. **Library recognition** (strchr is 99.6M against 5.8M Ir): mostly the C library's quality, plus builtins the front
   end marks.

## 8. Testing (decision 9)

Correctness is decided by program output, never by bytes. The tests, by layer:

- **The verifier.** It runs after construction and after each pass with `--verify`: SSA dominance and block-parameter
  arity (`tk.std.verifySSA`), types, and well-formed facts (`inbounds` only on `ptr.add`).
- **The eval oracle, per pass.** Every pass is tested alone: run the function before and after it on the interpreter,
  with the program's tests or generated inputs; results, traps and `UBError`s must agree. Typed does this today
  (`programAgrees`, test/passes.test.ts), and so does the spec runner on the `wasm` IR (`--legalize bounds,checks`). A
  deliberately broken pipeline proves that the harness catches a wrong pass, as Typed's `broken` pipeline does.
- **Wasm in.** The spec suites v1 (18,830 commands) and v2 on the interpreter, native, native `--checked`, rv32 and
  rv32-emu, through mid, as they run through `wasm` today.
- **Wasm out.** The round trips of §5.4.
- **C.**
  - c-testsuite (217) and GCC torture (1,455) on interp, native and rv32emu;
  - Csmith (CTK-011 scripts 40–43). These programs are free of undefined behaviour by construction, so on the mid
    interpreter any `UBError` is a front-end bug;
  - the targeted generators (45 rule check, 46 narrow ops, 47 negative index);
  - the setjmp tests (emscripten's 20, torture's 6).
- **The real-world ladder.** CoreMark, Embench, cJSON, zlib, SQLite (speedtest1 `--verify`, known.sql), Lua (its test
  suite) and QuickJS (its tests), each against its reference build. The ladder runs with the mid path behind a flag
  until it passes at parity, then by default.
- **Timing.** Only on uu's reserved cores (CTK-011 script 19), against clang→wasm32 on the same backend and against
  gcc.

## 9. Budgets (decision 10)

Spike 01 translated SQLite's speedtest1 module, as ctk-c builds it and as clang -O2 builds it (CTK-011's
rw-sqlite-lua outputs), into the `wasm` IR:

| module | functions | body bytes | translate | IR values | heap after | sqlite3VdbeExec: Wasm loops / IR natural loops / largest loop |
|---|--:|--:|--:|--:|--:|---|
| ctk-c, today (realworld 1ebc820) | 2,280 | 649,631 | 6.3 s (sqlite3VdbeExec 1.9 s) | 214,787 | +557 MiB | 1 / 1 / 2,405 of 2,411 blocks; 1,713 block parameters |
| ctk-c before 05c4489 (every block a dispatch entry) | 2,279 | 665,782 | 228 s (sqlite3VdbeExec 182.6 s) | 327,191 | +1,700 MiB | 1 / 1 / 2,668 of 2,674 blocks; 30,718 block parameters |
| clang -O2 | 1,407 | 1,093,402 | 4.2 s (sqlite3VdbeExec 0.44 s) | 304,432 | +571 MiB | 75 / 75 / 2,155 of 2,396 blocks; 527 block parameters |

What the rows say:

- **Translation cost follows block parameters.** Braun's construction is fast on clang's structured code. It is not
  fast on a dispatch, where every local becomes a parameter of every merge. The fix 05c4489 cut the parameters from
  30,718 to 1,713 and the time from 182.6 s to 1.9 s. The same arithmetic applies to C → mid: lowering `goto` to edges
  gives the SSA builder a source-shaped CFG.
- **The memory is per value.** The heap is about 2–3 KB per IR value, including the decoded module.

**Budgets for mid:**

- **Compile time.** C → mid → native for SQLite must take no longer than today's C → Wasm → native, and no pass may be
  worse than linear-times-log in a function's values. The danger is pairs over 1,700 blocks and 550 variables. Liveness
  over the dispatch already blew up the allocator once (05c4489), and loops' depth computation in `tk.std.loops` is
  quadratic in the number of loops.
- **Memory.** Compile one function at a time: build, optimize, select, emit, then drop it. Only summaries (call graph,
  inlining candidates, `unwindAnalysis`) live across functions. At the 2–3 KB per value above, sqlite3VdbeExec's
  10,000–14,000 values take 20–40 MB. That is fine on the laptop.
- **QuickJS compiling C on the P4** (32 MB of PSRAM) needs both function-at-a-time compilation and a leaner value
  representation in the toolkit. It is a later goal, and nothing in mid's design prevents it.

## 10. Migration (decision 11)

### 10.1 Before phase 1

Phase 1 moves files that every open branch touches: apps/wasm/src/{ir,translate,opt,rv32,backend}. It must start when
those branches have merged, in this order:

1. PR #5 (ctk-006/wasm, review fixes);
2. PR #9 (ctk-009/simd);
3. ctk-013/vec (the vectorizer, signed ranges);
4. ctk-012/arm64 (a64, which also imports x64/module.ts);
5. ctk-011/realworld, with its split branches: setjmp, slot coalescing, dense switch, the offset-fold fix and the
   fuzzing fixes.

CTK-014 (gaps) is measurement and can continue. Its `inlineCopy` prototype in codegen.ts should not merge, because
phase 2 supersedes it. Otherwise phase 1 becomes a long rebase for everyone.

### 10.2 The phases

| Phase | What | Deletes | Gate (correct output, not bytes) | Who, in parallel with |
|---|---|---|---|---|
| **1** packages/mid | Move ir.ts (as `mid`, its eval tables numeric.ts and simd.ts), the SSA builder out of translate.ts, opt/{ranges, unroll, checks, clone, vectorize}, rv32/{inline, retdup}, backend/legalize.ts's bounds into `packages/mid` (`@go-go-golems/ctk-mid`, private). `MidRuntime` interface; apps/wasm's Instance implements it. apps/wasm imports mid. No new ops yet. | nothing (moves) | apps/wasm `npm test` in both checks modes; spec v1/v2 on the 5 engines; benchmark checksums; ctk-c's tests unchanged | one agent, alone (it touches everything) |
| **2** structurizer | `ptr` and the mid-only ops of §4.3 (needed by 2 and 3; done first, by agent 2, in a few days); reducibility (§5.3); out of SSA + coalescing; stackify; Ramsey structuring to `wtree`; emit.ts/encode.ts reused | nothing | round trips (§5.4) of the spec suites, clang's modules and ctk-c's modules; random CFGs | agent 2, parallel with 3 |
| **3** C → mid | A new lowering from the typed AST (`apps/c/src/lower.ts`) with the SSA builder, stack slots, facts, setjmp as §4.6, **replacing** `codegen.ts` and the tree passes. There is no `--mid` flag: per the user's decision (index.md, 2026-12-06), the old path goes as soon as the new one passes; sema keeps `volatile` and `restrict` on types (it drops qualifiers today); `-fwrapv`; native gates via mid → legalize → the backends before phase 2 lands | codegen.ts and the tree passes (phase 5's list), on the work branch. It lands on main with or after phase 2, because ctk-c's Wasm output needs the structurizer | c-testsuite, torture, Csmith (+ `UBError`), setjmp tests, the ladder, on the mid path, on interp (mid's own eval), native, rv32emu | agent 3, parallel with 2 |
| **4** native path and passes | C → mid → backends by default (no Wasm binary); backends move to packages/backend; the passes of §7.2 in order, each measured on uu | the C path's dependency on decode/translate | the ladder; timing ≤ today's on uu, per program | one or two agents, pass by pass |
| **5** retire wtree's optimizer | **folded into phase 3** by the user's decision; this row lists what phase 3 deletes | codegen.ts (2,159 lines, replaced by phase 3's lowering) with the basic-block scheme; the tree passes opt.ts, cse.ts, licm.ts, sr.ts, tre.ts, inline.ts (1,388 lines, replaced by their mid versions) | all C gates on the mid path only, Wasm output checked by outside engines | one agent |
| **6** Typed onto mid | Typed's tape → mid through the SSA builder (frame arrays as stack slots; `caddr` expanded; f32 min/max and saturating conversions as mid ops with RISC-V's semantics, or entering after legalization); images from the RV32 backend | apps/typed/src/backend except image packaging: select, regalloc, liveness, emit, encode, rv32, rv32-interp, ilp32f (about 2,000 of its 2,244 lines); typed's generic passes | Typed's `programAgrees`/`imageAgrees` on the emulator; its benchmarks | one agent, any time after 4 |

### 10.3 What runs in parallel

```
merges (PR #5, #9, vec, arm64, realworld) ──► phase 1 ──┬──► phase 2 (agent A) ──┐
                                                        │                        ├──► phase 5 ──► (done)
                                                        └──► phase 3 (agent B) ──┤
                                                                                 └──► phase 4 ──► phase 6
```

- Phases 2 and 3 meet only in their last gate: C → mid → Wasm on outside engines. Until then each has its own gates.
  Phase 3 tests on the interpreter and the native backends; phase 2 tests round trips of existing Wasm.
- The new ops of §4.3 are the only shared work, and they land first, in packages/mid.
- CTK-014's measurements continue throughout and reorder §7.2.

### 10.4 Risks

| Risk | Mitigation |
|---|---|
| Phase 1 conflicts with branches still open | wait for the merges (§10.1); make the move mechanical, in one PR, quickly |
| The structurizer's Wasm is worse than ctk-c's trees for structured code (more locals, fewer trees) | compare instruction and local counts per function against today's ctk-c output and clang's, as spike 01 does; stackify is the lever |
| SSA construction or analyses blow up on huge functions (sqlite3VdbeExec, JS_CallInternal) | measure them first in phase 3; linear-time budgets (§9); spike 01 is the baseline |
| A wrong fact miscompiles | poison in eval plus Csmith (§4.4); `-fwrapv` for projects that need it |
| The interpreter is too slow for whole programs (speedtest1 `--size 1` takes 8 minutes) | small sizes on the interpreter; full sizes native; per-pass differential tests on functions, not programs |
| Provenance lost on the way | `b.loc` on the C lowering, as codegen.ts does; the toolkit's `trace()` then reaches C from machine code |

## 11. What this lets us delete or simplify

This answers the user's second question for the compiler code; branch and PR hygiene is §10.1.

- **The basic-block scheme and its workarounds**: the dispatch, `switchTable`'s rule for backward targets, the
  entry-only `br_table` of 05c4489, `gotoAll`, `--goto-all`. The trees' passes go too: `cse` (no alias analysis),
  `licm` (regrouping on trees), `sr`, `tre`, `inline` (leaf-only), and the offset-fold rule with its wrap caveat.
- **Two inliners become one** (ctk-c's and RV32's), and **three range analyses become one**. Typed's `ranges` and
  apps/wasm's unsigned and signed ranges merge into mid's.
- **Typed's RV32 backend**: linear scan, encoder, relaxation, emulator and float semantics, all duplicating apps/wasm's
  backend and packages/rv32. riscv.ts already says its semantics should come from packages/rv32.
- **For C, the Wasm round trip in the native path**: decode, validate and translate (6.3 s for ctk-c's SQLite module
  today; 228 s before 05c4489).
- **RV32's `natbase`/`nativ`/`nataddr`** become unnecessary for C code once `ptr` is a native address on RV32. They stay
  for Wasm input.
- **Optional, unrelated to mid**: the wazero engine and runner (`apps/c/src/wazero.ts`, `tools/wazero-run`, bench's
  wazero engines). Under the "no more wazero" rule they may stay, but nothing needs them.

## 12. Decisions at a glance

| # | Decision | Chosen | Rejected (why) |
|---|---|---|---|
| 1a | integer types | i32, i64; narrow widths only on memory access | LLVM `iN` (a legalizer per backend, eval of any width); i1 (a range fact suffices) |
| 1b | pointers | `ptr`, width from the data layout, `ptr.add` | plain i32 (no base, no `inbounds`, no escape analysis); typed GEP (front end's business) |
| 1c | vectors | `v128` with shapes, Wasm's 18 op kinds | `<N x T>` (no wider target; PIE not adopted) |
| 2 | ops and facts | Wasm's names + mid ops for ptr, data, frames; facts as optional attributes: nsw, nuw, exact, inbounds, volatile, nontrap, param noalias/deref | generic typed ops (a rewrite for nothing); fast-math; atomics (no threads); TBAA (unmeasured, risky) |
| 2b | wrong facts | poison in eval, `UBError` at a branch, store, call, return or address | no semantics (facts untestable); trapping at the op (forbids speculation) |
| 3 | memory | one linear memory; frames in it via `frame.enter`/`stack.slot`; sandbox checks inserted after the optimizer, removed only on proofs | facts removing checks (breaks the sandbox on any C bug); machine-stack frames (pointers to them live in memory) |
| 4a | goto, switch, computed goto | edges; `switch`; computed goto as a switch over label indices | `indirectbr` + `blockaddress` (no label addresses in Wasm) |
| 4b | setjmp/longjmp | ctk-c's return-unwinding, as ordinary ops and branches; the landing as a switch to the site's continuation | `invoke`/landing pads (nothing needs them yet); Wasm EH (no engine of ours has it) |
| 5 | ABI | front end lowers; mid is scalar-only; `packages/mid/abi` for the target C ABIs at program edges | aggregates in mid + an ABI pass (backends would still need C's ABI) |
| 6 | Wasm out | node splitting / regional dispatch → out of SSA (IRC coalescing) → stackify → Ramsey's structuring → wtree → emit.ts | a dispatch per goto function (today's: 1.89×); the Relooper (label variables even on reducible graphs) |
| 7 | backends | select from mid's Wasm subset after a target-independent legalization; per-target legalization stays; backends move to packages/backend | a new machine-level path per target now (three backends to redo before any gain) |
| 8 | passes | §7: move apps/wasm's, port ctk-c's to SSA, merge inliners and ranges, add mem2reg/SROA, inliner, rotation, GVN | keep both optimizers (the point is to have one) |
| 9 | testing | eval per pass, verifier, spec through mid, round trips, C suites + Csmith with poison, the ladder | byte identity (the gate is correct output) |
| 10 | budgets | ≤ today's compile time for SQLite; linear-ish passes; function-at-a-time memory | — |
| 11 | migration | 6 phases; 2 and 3 in parallel after 1; merges first | big bang (no gates in between); C → mid before the extraction (two IRs to keep in step) |

## 13. Open questions for the user

1. **The order of phases 2 and 3.** Both run in parallel after phase 1. If only one agent is available, which first?
   The native path (3, then 4) is where the speed is; the structurizer (2) is what keeps ctk-c producing Wasm for
   outside engines.
2. **Wasm output from ctk-c during the migration.** Must ctk-c's Wasm stay at least as good as today at every step, or
   may phase 3 ship native-only gains first, with Wasm output catching up in phase 2?
3. **`-fwrapv` by default?** C says signed overflow is undefined, and `nsw` pays in loops. QuickJS needs `-fwrapv`.
   Default to the standard and set `-fwrapv` per project (proposed), or the other way round?
4. **An unsandboxed native mode** for P4 firmware (raw pointers, memory-mapped I/O, calling ESP-IDF directly): wanted,
   and when? It decides how soon `ptr` needs a native representation.
5. **packages/mid's API.** Private to the repository (proposed) or published with the toolkit later? Publishing fixes
   its op set as an API.
6. **Computed goto.** Accept `&&label`/`goto *p` in ctk-c (§4.6) so that QuickJS and Lua build with their threaded
   dispatch, or keep refusing it?

## 14. References

- Braun, Buchwald, Hack, Leißa, Mallon, Zwinkau: "Simple and Efficient Construction of Static Single Assignment
  Form", CC 2013 (translate.ts's SSA construction).
- Norman Ramsey: "Beyond Relooper: Recursive Translation of Unstructured Control Flow to Structured Control Flow",
  ICFP 2022 (functional pearl).
- LLVM: `WebAssemblyCFGStackify`, `WebAssemblyFixIrreducibleControlFlow`, `WebAssemblyRegStackify`,
  `WebAssemblyRegColoring`; the LangRef on poison and `nsw`/`nuw`/`inbounds`; the `ptradd` migration.
- Janssen, Corporaal: "Making Graphs Reducible with Controlled Node Splitting", TOPLAS 1997.
- George, Appel: "Iterated Register Coalescing", TOPLAS 1996 (backend/common/regalloc.ts, reused for Wasm locals).
- This repository: CTK-006/007 design docs (apps/wasm, RV32), CTK-008 design doc (apps/c), CTK-009 references
  (SIMD, PIE), CTK-011 diaries and the setjmp reference, CTK-012 reference (AArch64), CTK-013 reference
  (vectorizer), CTK-014 diaries (gaps).
- This ticket's spikes: scripts/01-wasm-ir-stats.ts, 02-c-to-ll.sh, 03-ll-cfg-stats.ts, 04-example.c.
