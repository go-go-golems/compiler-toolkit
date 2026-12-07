---
Title: 'Diary: phase 2, mid ops and the structurizer'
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
Summary: "The phase 2 agent's diary for CTK-015: mid's own ops and facts (2a: ptr, frames, symbols, facts with poison, the verifier, the legalization to the Wasm subset) and the structurizer (2b: reducibility, out of SSA, stackify, Ramsey's structuring, the Wasm emitter), with the round-trip gates."
LastUpdated: 2026-12-06T19:55:14.485336886-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 2, mid ops and the structurizer

## Step 1: The brief, the design, and the plan

The coordinator gave me phase 2 of CTK-015 in the worktree `compiler-toolkit-wt/mid-p2`, branch
`ctk-015/p2-structurizer` from `ctk-015/mid` at c4bf28f (phase 1, PR #14). Two parts: 2a, mid's own ops and facts,
which phase 3 (C → mid, another agent in `mid-p3`) waits for and merges; then 2b, the structurizer that turns mid's CFG
back into structured Wasm. I read the design document (§2, §4 including §4.9, §5, §6, §8, §10), index.md (the user's
decision on question 2), phase 1's diary, AGENTS.md, tools/uu/README.md and gates.expected, and the code the work
touches: packages/mid (ir.ts, ssa.ts, legalize.ts, runtime.ts, module.ts, opcodes.ts), apps/wasm's translate.ts,
runtime.ts, spec runner and backend/compile.ts, backend/common/regalloc.ts, and ctk-c's wir.ts, emit.ts and encode.ts.

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief, quoted in the parts that set scope) "You are implementing
**phase 2 of CTK-015** in the compiler-toolkit monorepo. It has two parts: - **2a:** mid's own ops and facts, which
phase 3 needs. - **2b:** the **structurizer**, which turns mid's CFG back into structured Wasm with real loops, so no
`goto` dispatch loop is needed." … "**2a, first and quickly.** Phase 3 is waiting on it. - Add the mid-only ops of the
design's §4.3 table: the `ptr` type; `ptr.add {inbounds?, nuw?}`, `ptr.fromint`/`ptr.toint`; `global.addr {sym,
addr}`, `func.addr {func}`; `frame.enter`/`frame.leave`, `stack.slot {size, align}`. - Add §4.3's facts as optional
attributes: `nsw`, `nuw`, `exact`, `inbounds`, `volatile`, `nontrap`, and `noalias`/`nonnull`/`deref(n)` in `fn.meta`.
- Each op gets: eval semantics, with §4.4's poison: a violated fact gives POISON, and POISON reaching a branch, address,
store, call or return throws `UBError`; verifier rules; the target legalization the backends need: `ptr` → i32, frames
on the shadow stack (`__stack_pointer`), `stack.slot` layout. … the Wasm emitter's lowering for 2b. - `MidRuntime`
gains what `frame.enter` needs: a stack pointer. - **Renaming** `Wasm`/`WasmIR` and the toolkit IR name `wasm` to mid:
if you do it at all, do it inside 2a, so phase 3 starts from the final names. - **Commit 2a as one or a few clean
commits.** The commit message must start with `mid 2a:` …" … "**2b, the structurizer** (design §5). Its pipeline: 1. a
reducibility check, then node splitting or regional dispatch for irreducible flow and setjmp sites (§5.3); 2. out of
SSA, with coalescing; 3. stackify; 4. Ramsey's "Beyond Relooper" structuring; 5. emit Wasm." … "**Emitter:** reuse
ctk-c's `wir.ts`, `emit.ts` and `encode.ts` (in apps/c/src) as the emitter if the design says so. If they must move
into mid, move them with `git mv`." … "**The end-results rule** (user, 2026-12-06): \"we care about end results, not
correctness or performance at each step. you can even break correctness temporarily if it makes easier for you to
refactor / cleanup / produce high quality simple composable code.\"" … Gates: round trips (spec v1/v2, clang's and
ctk-c's benchmark modules, random CFGs) built into the tests or a `--roundtrip` mode; a report on goto-heavy code
(luaV_execute or sqlite3VdbeExec: loops, live values at the dispatch head, RV32 spills, code size); the full gates on
uu as `mid2`; the AArch64 suite on bling; timing with tools/bench/uu.sh where speed or size can change.
**Assistant interpretation:** Extend packages/mid with the front-end ops, types and facts (with exact eval semantics,
verification and a legalization back to the Wasm subset), commit that early for phase 3; then build the Wasm emitter
for mid (reducible CFG, out of SSA, stackify, structuring, encoding) and gate it by round trips of every Wasm module we
have.
**Inferred user intent:** One IR between front ends and targets, so that C's `goto` becomes an edge and the Wasm output
gets real loops (the dispatch is the main cost CTK-014 measured), with facts the optimizer can trust because the
interpreter checks them.
**Commit (code):** N/A (reading)

### What I did
- `git status`, `git log`: branch `ctk-015/p2-structurizer` at c4bf28f, clean.
- Read the documents and code listed above; `grep` for the identifiers a rename touches (`Wasm`, `WasmIR`,
  `WasmValue`: 24 files outside comments, mostly import lines; `tk.lower(Wasm, X64)`, `tk.lower(Wasm, A64)`, and
  rv32/ir.ts, which copies every op and fragment of `Wasm` into `wasm-rv32`).
- `docmgr doc add --ticket CTK-015 --doc-type log --title "Diary: phase 2, mid ops and the structurizer"`, then renamed
  the file to the brief's `03-diary-phase2-structurizer.md`.

### Why
2a is what phase 3 builds on, so its names and semantics have to be settled before any code is written; 2b's placement
depends on what it reuses (regalloc.ts, emit.ts, encode.ts).

### What worked
N/A (reading)

### What didn't work
N/A

### What I learned
- The toolkit's interpreter (`Module.run`) calls `eval(args, attrs, ctx)`: an eval sees the argument values and the
  attributes, never the IR value. Anything an op's meaning needs at run time (an object's size, the stack pointer) is
  an attribute or comes from the context.
- Edge arguments are plain uses; the interpreter copies them into the target's parameters without an eval, so POISON
  can flow along edges into block parameters, as it must (they are phis).
- `wasm-rv32` (apps/wasm/src/rv32/ir.ts) is built from `Wasm.ops` and `Wasm.fragments`: every op mid gains appears there
  too, with its eval.
- apps/c depends on `@go-go-golems/ctk-wasm` already; ctk-c's emit.ts imports codegen.ts (`G_JTOK`, `SJLJ_GLOBALS`,
  `FuncOut`, `ModuleOut`): its call-unwinding branch and frame epilogue are ctk-c's tree scheme, not Wasm.
- backend/common/regalloc.ts is target-independent: any tk IR on `tk.frag.edges`, given a `Target` (classes, a class
  per value, constraints). The design (§5.1) reuses it for coalescing Wasm locals.
- ctk-c's encode.ts writes only what ctk-c emits: active funcref element segments of function indices, active data in
  memory 0, no SIMD prefix. Round trips of the spec suites need the whole of Wasm 2.0.

### What was tricky to build
N/A (plan only)

### What warrants a second pair of eyes
The decisions below, where the design is silent or says two things.

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Decisions before the work (revisited in later steps if they change):

- **The rename is done in 2a:** `Wasm` → `Mid`, `WasmIR` → `MidIR`, `WasmValue` → `MidValue`, `tk.ir('wasm')` →
  `tk.ir('mid')`, fragment and side-table names `wasm-…` → `mid-…`. `WasmModule` (the decoded module) keeps its name:
  it is a Wasm module, not mid.
- **The translator keeps producing the Wasm subset**, with addresses as `i32`. The design says both "the Wasm
  translator produces mid in that subset, without facts" (§2) and "the Wasm translator writes `ptr.fromint` at each
  access" (§4.2); the first is what keeps every backend and pass unchanged, so loads, stores and the bulk memory ops
  take an address of type `i32` or `ptr`.
- **A `ptr` is an i32 at run time** (the same JS number), so `ptr.fromint` and `ptr.toint` are the identity in eval
  and nothing that reads memory changes. `ptr` exists for the type checker, alias analysis and `inbounds`.
- **Poison.** POISON is a unique symbol. Pure ops propagate it (`select` only from the operand it selects, or from its
  condition); an op with an effect (loads, stores, calls, `global.set`, trapping division, …), a branch or switch
  condition and a returned value throw `UBError` on it; edge arguments carry it into block parameters, as phis do.
- **`inbounds` is checked against the objects the program has made known:** the run-time context keeps the objects
  of `global.addr` (which therefore carries the object's `size`) and of `stack.slot`; `ptr.add {inbounds}` whose base
  lies in a known object must stay in it (one past the end allowed), else POISON. A base in no known object (the heap,
  memory from outside) is unchecked, as §4.4 allows.
- **Frames in eval are `alloca`s:** `frame.enter` takes the stack pointer as the frame's handle, each `stack.slot`
  evaluation takes its bytes below the stack pointer, and `frame.leave` gives everything back. The legalization lays
  the frame out once (the slots of each `frame.enter`, by alignment) and writes `__stack_pointer` arithmetic. Both are
  correct for programs without UB; addresses may differ.
- **Parameter facts** (`fn.meta.paramFacts`): `nonnull` and `deref(n)` are checked when a function is entered (the
  runtime calls mid's check); `noalias` is not checked in eval (it needs access tracking; the alias analysis that
  reads it is phase 4's).
- **2b's placement (tentative):** the Wasm emitter is a target of mid like x64, a64 and rv32, and it reuses
  backend/common/regalloc.ts, so it goes into apps/wasm/src/backend/wasm/ (and to packages/backend with the other
  targets in phase 4); encode.ts goes beside the decoder (apps/wasm/src/encode.ts).

## Step 2: 2a — mid's own ops, facts, poison, the verifier and the legalization

2a as one commit: the IR is renamed to mid, gains `ptr` and the ops of the design's §4.3 table, facts as optional
attributes with exact eval semantics (POISON, `UBError`), a verifier, and `legalizeMid`, the legalization back to the
Wasm subset that every target reads. The backends' pipelines are split so a front end can hand them a mid module
(`compileMid`, `compileRv32Mid`), which is what phase 3 needs to run C → mid → x64/rv32/a64 before the structurizer
exists. Everything translated from Wasm behaves as before: the spec suites pass on the interpreter with mid's verifier
run on every module, also through `--legalize mid` and the RV32 engine.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Do 2a first and commit it under a `mid 2a:` message for phase 3 to merge.
**Inferred user intent:** Unblock phase 3 with final names and semantics.
**Commit (code):** see Step 3 (the commit hash is recorded there)

### What I did
- **Rename:** `Wasm` → `Mid`, `WasmIR` → `MidIR`, `WasmValue` → `MidValue`, `tk.ir('mid')`, fragments `mid-type`,
  `mid-numeric`, `mid-memory`, `mid-simd`, `mid-tables`, `mid-ptr`, side table `mid.arg-type`; "the wasm IR" → "mid" in
  comments and READMEs (42 places, sed with a few phrasings, reviewed in the diff). `WasmModule` and `wasm-rv32` keep
  their names (a Wasm module; RV32's legalized IR).
- **packages/mid/src/facts.ts (new):** `POISON` (a unique symbol), `UBError`, the fact checks of `nsw`/`nuw` (i32 and
  i64 add, sub, mul, shl) and `exact` (div_s, div_u, shr_s, shr_u), `withFacts` (a numeric op's eval with its facts),
  `propagating`/`strict` (POISON through pure ops; UBError at effects), the known objects for `inbounds`
  (`staticObject`, `stackObject`, `ptrAdd`), `ParamFacts` and `checkParamFacts`, and `nontrapViolated`.
- **ir.ts:** `MidType = ValType | 'ptr'`; fact attributes on the numeric ops (`nsw?`, `nuw?` / `exact?`) and on loads
  (`volatile?`, `nontrap?`) and stores (`volatile?`); the fragment `mid-ptr` with `ptr.add {inbounds?, nuw?}`,
  `ptr.fromint`, `ptr.toint`, `global.addr {sym, addr, size}`, `func.addr {func, index}`, `frame.enter`,
  `stack.slot(fp) {size, align}`, `frame.leave(fp)`; `MID_ONLY_OPS`; `ModuleMeta.stackPointer?`. After the IR is
  defined, one loop wraps every op's eval (pure: propagate POISON; effect: UBError) and every terminator's control
  (UBError on its own operands: a branch condition, a switch value, returned values). `select` has its own eval.
- **runtime.ts:** `MidRuntime.stackPointer: MidGlobal | null`. apps/wasm's `Instance` implements it from
  `ir.meta.stackPointer`; `FuncInst` keeps a function's `paramFacts` and `invoke` checks them on entry. The RV32 engine's
  `LegalModule` gains `fn(name)` for that (the runtime's contract with a compiled module's `ir` is now `run`, `meta` and
  `fn(name).meta`).
- **verify.ts (new):** `verifyMid` / `midProblems`: operand types of numeric ops (from `SIGS`), loads and stores (an
  address is i32 or ptr), the bulk memory ops, `select`, globals, calls (ptr and i32 interchangeable at a call), the
  frame ops (operand a `frame.enter`, a size, a power-of-two alignment), `global.addr` (one place per symbol in a
  function), `func.addr`, branch conditions, returns against `meta.results`, edge arguments against parameter types,
  untyped values, and `meta.paramFacts` (only on ptr parameters, known keys, `deref` a positive integer).
- **legalize.ts:** `legalizeMid` (also `--legalize mid`): frames laid out per `frame.enter` (slots by falling
  alignment, unused ones dropped, size rounded to 16, fp realigned for a slot aligned above 16), `ptr.add` → `i32.add`,
  `ptr.fromint`/`ptr.toint` → their operand, `global.addr`/`func.addr` → `i32.const`, ops with facts rebuilt without,
  `ptr` → `i32` in block parameters, `call`/`call_indirect`/`proj` result types and `fn.meta.params/results`;
  `paramFacts` deleted.
- **ssa.ts:** variable types are `MidType`s; the zero of a ptr variable is `ptr.fromint(i32.const 0)`.
- **apps/wasm:** `compileMid(m, ir, opts)` (x64/a64) and `compileRv32Mid(m, ir, opts)` split out of `compileWasm` and
  `compileRv32Image`; both start with `legalizeMid`; exported from the package. The spec runner runs `verifyMid` on
  every module of mid it loads (beside `tk.std.verifySSA`). rv32-legalize.test.ts counts `MID_ONLY_OPS` among the ops
  removed before RV32 legalization.
- **Tests (packages/mid/test/mid.test.ts, 12):** ptr arithmetic and conversions; `global.addr`/`func.addr`; 34 cases
  of `nsw`/`nuw`/`exact` against the same op without facts; POISON through pure ops, `select` and edges, and UBError at
  a branch, a store, a call and a return; `inbounds` on a static object (inside, one past the end, outside, a base
  inside the object) and on an unknown base; `nuw` on `ptr.add`; frames (slots, `inbounds` per slot, the stack pointer
  given back); `nontrap`; parameter facts; the verifier (a clean function, six kinds of problems); `legalizeMid` on a
  function with every mid-only op and fact (same result, no mid-only op or ptr left, facts dropped, frame given back,
  the over-aligned frame realigned); the SSA builder's ptr zero.

### Why
- Wrapping evals in one loop after the IR is defined, instead of op by op, makes the poison rule impossible to forget
  for an op added later, and keeps the op definitions as they were.
- An object's size on `global.addr` (the design's `{sym, addr}` plus `size`): an eval sees only its attributes, so the
  size has to be one for `inbounds` to be checked; alias analysis wants it too.
- `func.addr {func, index}`: `func` is the identity (for devirtualization later), `index` the value (the table slot,
  which the front end's table layout decides).
- `compileMid`/`compileRv32Mid`: the backends needed an entry that takes a module of mid and its description instead of
  bytes; the legalization runs there, so every caller gets it.

### What worked
- `npx tsc` clean in packages/mid (both configs), apps/wasm, apps/c, tools/bench.
- packages/mid `npm test`: "ℹ pass 21 ℹ fail 0" in both modes.
- Spec suites on the interpreter (`node --conditions=ctk-source --stack-size=4000 src/spec/main.ts`, with
  `verifyMid` on every module): "v1: 18830 passed, 0 failed" and "v2: 52811 passed, 0 failed", in 5 s. The same with
  `--legalize mid` and with `--rv32`.
- apps/wasm tests: 256 pass, 1 fail in both modes before the rv32-legalize fix (below); that file alone afterwards:
  "ℹ pass 10 ℹ fail 0".
- The spike script 01 runs on apps/wasm/out/test-slots/slots.wasm with the renamed import.

### What didn't work
- First test run of mid.test.ts: `AssertionError [ERR_ASSERTION]: a[2] is past the 8-byte slot … actual: Trap: out of
  bounds memory access`: my test was wrong (a[2] is one past the end, which `inbounds` allows, and the stack pointer
  started at the top of memory, so the store trapped). The test's runtime now starts the stack at 32768 and checks
  a[2] (allowed) and a[3] (UBError).
- Same run: `verify-mid: f: 6 problems … operand 0 is untyped`: block parameters made with `b.params` have no type;
  the tests use `typedParams`, as front ends must (the verifier reports it, which is what it is for).
- `zsh` does not split `$files` unquoted: my first rename command passed the whole list as one file name ("sed: can't
  read apps/wasm/src/translate.ts …"); redone with `xargs`.
- apps/wasm `test/rv32-legalize.test.ts` "every op of wasm-rv32 is legal, or legalized by a pass" failed with the
  eight mid-only ops: wasm-rv32 copies every op of mid. They are removed by `legalizeMid` before RV32's pipeline, so
  the test lists them among the replaced ops.
- The type checker: `is(kind)` narrows a value's type, so `else if (u.is('frame.leave'))` after `u.is('stack.slot')`
  made `u` `never`; compared `kind` instead. i64 fact checks needed `bigint` parameter types.

### What I learned
- The toolkit's `extend(name, { eval })` replaces spec fields in place (`Object.assign(op.spec, x)`), which is what
  lets one loop wrap every eval after the IR is built; `wasm-rv32`, built from `Mid.ops` afterwards, inherits the
  wrapped evals.
- The interpreter's spec run is 5 s for both suites: cheap enough to gate the structurizer's round trips on.

### What was tricky to build
- `inbounds` without boxing pointers: the interpreter keeps the objects it knows per runtime (a WeakMap on the context):
  static objects sorted by address, stack objects in allocation order (falling addresses), pruned below the stack
  pointer, so a `setjmp` landing that resets the stack pointer needs no bookkeeping. A base in a known object (or one
  past its end) must give a result in the same object; when the base is the end of one object and the start of the
  next, either may hold it.
- POISON at a terminator: the toolkit's `br` treats any truthy value as true, so a symbol would silently branch; the
  wrapper on every terminator's control catches it before.

### What warrants a second pair of eyes
- The poison rule for effect ops is stricter than LLVM's for trapping division: a POISON dividend is UBError here (LLVM:
  poison). Effects are never speculated, so a program reaching one with POISON already used a violated fact.
- `noalias` is not checked by the interpreter.
- Frames in eval are `alloca`s, so a `stack.slot` in a loop allocates on each iteration in eval but has one address
  after `legalizeMid`. Front ends put slots right after `frame.enter` (as clang puts allocas in the entry block).

### What should be done in the future
- A `readonly` fact and `align(n)` (§4.9) can use the same known-object table.

### Code review instructions
- `packages/mid/src/facts.ts`, then ir.ts's `mid-ptr` fragment and the wrapping loop after `Mid`, verify.ts,
  legalize.ts's `legalizeMid`; `packages/mid/test/mid.test.ts`.
- `npm test -w packages/mid`; in apps/wasm, `node --conditions=ctk-source --stack-size=4000 src/spec/main.ts` (and
  `--legalize mid`).

### Technical details
The semantics in one table (POISON: P; UB: throws `UBError`):

| Where | What happens |
|---|---|
| `i32/i64.add/sub/mul/shl {nsw}` | P if the signed result is not representable (shl: shifted-out bits differ from the sign) |
| `… {nuw}` | P if the unsigned result is not representable |
| `div_s/div_u/shr_s/shr_u {exact}` | P if a remainder is left or a 1 bit is shifted out (after the op's own trap) |
| `ptr.add {inbounds}` | P if the base is in a known object (static or a live slot) and the result is not in it or one past its end |
| `ptr.add {nuw}` | P if u32(p) + u32(off) ≥ 2^32 |
| load `{nontrap}` | UB where the load would trap |
| pure op (incl. ptr ops, SIMD, conversions) | P in → P out |
| `select(a, b, c)` | P if c is P, else the selected operand (P or not) |
| op with an effect | UB on a P operand |
| `br`, `switch`, `ret` | UB on a P condition, value or returned value |
| edge argument | passed into the block parameter |
| function entry | UB if a `nonnull` parameter is 0 or a `deref(n)` one does not have n bytes in memory |

## Step 3: 2a committed — the commit phase 3 merges

2a is one commit on `ctk-015/p2-structurizer`: **fb54f9c** ("mid 2a: mid's own ops and facts — ptr, symbols, frames,
facts with poison, a verifier, the legalization to the Wasm subset"). Phase 3 should merge fb54f9c (or the branch at
it). Before committing, apps/c's tests ran once on the laptop: "ℹ pass 248 ℹ fail 0".

### Evidence and commits
- `git log --oneline -1` → `fb54f9c mid 2a: …`.
- apps/c: `node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=4 test/*.test.ts` → 248 pass, 0
  fail. packages/mid 21/21 both modes; apps/wasm 256/257 both modes before the one-line test fix of Step 2, its file
  10/10 after; spec v1/v2 on the interpreter as in Step 2.

### Noteworthy decisions or failures
What phase 3 should know, in short:
- Build ops by name: `b['ptr.add'](p, off, { inbounds: true })`, `b['global.addr']({ sym, addr, size })`,
  `b['func.addr']({ func, index })`, `b['frame.enter']()`, `b['stack.slot'](fp, { size, align })`,
  `b['frame.leave'](fp)`, facts as attributes (`b['i32.add'](x, y, { nsw: true })`, `b['i32.load'](p, { offset,
  align, volatile: true })`).
- Block parameters need types: `typedParams(b, block, types)` or `SsaBuilder.newBlock(name, types)`; the SSA builder
  takes `MidType`s (`'ptr'` included).
- `fn.meta`: `index`, `params`, `results` (MidTypes), optional `paramFacts`; `module.meta`: a `ModuleMeta` with
  `stackPointer` (the global index of `__stack_pointer`) when any function has a frame.
- i32 operands take no ptr: `ptr.toint` first (comparisons of pointers, pointer differences); addresses (loads,
  stores, `memory.*`, `call_indirect`'s index) take either. At calls, i32 and ptr pass each other.
- Run `verifyMid` (and `tk.std.verifySSA`) after lowering; run on the interpreter with apps/wasm's `instantiate`
  on `{ module, ir, features }`; compile natively with `compileMid(m, ir, opts)` / `compileRv32Mid(m, ir, opts)`
  (they call `legalizeMid`).

### Remaining requirements and next action
2b: the structurizer.

## Step 4: 2b, the structurizer — placement, the emitter's files, and the first round trips

The structurizer is built as the design's §5.1 pipeline, one file per stage, in `apps/wasm/src/backend/wasm/`: Wasm
is a target of mid beside x64, a64 and rv32, and it reuses `backend/common/regalloc.ts` for its locals as the
design says. ctk-c's `wir.ts` (now `wtree.ts`) and `emit.ts` moved there with `git mv`, `encode.ts` to
`apps/wasm/src/encode.ts` beside the decoder; ctk-c keeps only what is its own (the unwinding branch after calls,
the frame epilogue, its module assembly) in a new `apps/c/src/emit.ts` on top of the generic tree emitter. On the
first full run, the spec suites round-tripped through mid on the interpreter passed everything but 47 v1
assertions; one fix later, all of them pass (v1 18,830, v2 52,811, 15 s for both).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** 2b: build the structurizer pipeline (reducibility, out of SSA with coalescing,
stackify, Ramsey structuring, Wasm emission) and make the round trip a lasting gate.
**Inferred user intent:** mid can be compiled back to Wasm, so Wasm becomes one more target of the shared IR and
ctk-c can later go C → mid → Wasm.
**Commit (code):** bc33419 — "CTK-015 phase 2b: move ctk-c's wir.ts, emit.ts and encode.ts into apps/wasm (renames
only; …)"; 76d146e — "CTK-015 phase 2b: wasm trees, the tree emitter and the encoder are apps/wasm's; the encoder
writes all of Wasm 2.0"; the pipeline's commit follows this entry.

### What I did
- Moves (bc33419, renames only so history follows): `apps/c/src/wir.ts` → `apps/wasm/src/backend/wasm/wtree.ts`,
  `apps/c/src/emit.ts` → `apps/wasm/src/backend/wasm/emit.ts`, `apps/c/src/encode.ts` → `apps/wasm/src/encode.ts`.
- 76d146e: `wtree` gains `instr` (any instruction as an `Instr` immediate, its operands as children), so the
  structurizer needs no op per SIMD/table/reference instruction; `emitTree(name, root, hooks)` is the generic tree
  emitter (hooks: `afterCall`, `beforeReturn`, which ctk-c's `emitFunc` uses for its unwinding branch and frame
  epilogue); `instrText` moved from ctk-c's wat.ts into wtree.ts and is shared. `encode.ts` now writes 0xfd SIMD
  (v128, shuffle, lane, memarg_lane immediates) and every element/data segment form. `test/encode.test.ts`:
  decode(encode(m)) = m for all 877 v1 and 1,758 v2 spec modules the validator accepts.
- The pipeline (`pipeline.ts`): `legalizeMid` → `prepare` (remove unreachable blocks; an entry without predecessors;
  `proj`s right after their call) → `makeReducible` (reducible.ts) → `splitCriticalEdges` (common/edges.ts) →
  `stackify` → `assignLocals` (locals.ts) → `structure` (structure.ts) → `emitTree` → `encode`. Entry points:
  `emitFunction(fn)`, `emitModule(shell, ir)`, `roundTrip(bytes, features)`.
- `reducible.ts`: irreducible regions by nested SCCs (an SCC with >1 entry; a 1-entry SCC is a loop whose back edges
  are removed before recursing). Node splitting copies, for one non-kept entry, the region blocks it reaches before
  the kept entry, and sends the outside edges into it to the copy; the kept entry minimizes the copy. Dispatch: a new
  header with parameters (label, every entry's parameters), every edge into an entry rerouted to it, a `switch`. Both
  repair SSA with mid's `SsaBuilder` as an updater (new `SsaBuilder.updater(fn)` + `addVar`): every value the change
  defines twice (splitting) or that no longer dominates a use (dispatch) is read again at its uses. Budget 64 blocks /
  2,000 values per split (`mode: 'auto' | 'split' | 'dispatch'`).
- `stackify.ts`: LLVM RegStackify's walk — per block from the last value up, a root's operands right to left; a
  one-use operand in the block (not an edge argument, not a `proj`) joins the tree if it can move down to the tree's
  start: pure values past anything, values with an effect only past pure values. The block is reordered as it goes,
  so the allocator's liveness is that of the emitted code. Constants (and `ref.func`) are rematerialized at each use
  and never get a local.
- `locals.ts`: out of SSA with regalloc's IRC, one class per Wasm type, unlimited (see Why). Parameters are
  precolored to locals 0…n−1; made colors become the locals after them, grouped by type.
- `regalloc.ts`/`target.ts`: `RegClass.unlimited` (K = ∞, colors made as `<class>.<n>`, biased to a move partner,
  then a precolored register no neighbor has, then the smallest made one); the function's read parameters (`fn.params`)
  are defined at the start of the entry like block parameters; edge arguments without a class (rematerialized
  constants) are no coalescing candidates. For the machine backends nothing changes: their `fn.params` have no uses
  (selection replaces them), and an edge argument always has a class there (else `node()` threw before).
- `structure.ts`: Ramsey's doTree/nodeWithin/doBranch. Labeled blocks: ≥ 2 forward in-edges (counted per edge) or a
  forward switch target; children sorted by RPO number, highest first. Edge copies: at a jump's end, or at the start
  of the target of a multi-target terminator (one source after splitting); one parallel copy through the stack. `br`:
  `br_if` to the target that needs a branch (negated condition for the second; `eqz(eqz x)` folds), else `if` around
  the first tree. `switch`: br_table when the cases are dense (≤ 4n+8 slots), else a br_if chain. A `br` to its own
  block's end, last in it, is dropped; a body with results ends in `unreachable` unless it ends in a transfer.
- Spec runner: `--roundtrip` (any engine): `spec/modules.ts readModule` round-trips every module the decoder and
  validator accept (malformed/invalid ones stay as they are, so their assertions still test the decoder).

### Why
- **Placement.** The design (§5.1) keeps wtree as the structurizer's output and names ctk-c's emit.ts/encode.ts as
  the last two stages; the structurizer is a target of mid, and the other targets live in `apps/wasm/src/backend/`.
  `apps/wasm` cannot import from `apps/c` (ctk-c depends on ctk-wasm), so the files move into apps/wasm and ctk-c
  imports them by package name. The encoder sits beside the decoder (its inverse, tested against it).
- **Coalescing through regalloc.** The design says regalloc does this "when given one register class per Wasm type
  and an unlimited number of colors". As it was, a class's colors were its precolored register nodes (one node per
  physical register) and `assignColors` built `new Set(cls.regs)` per node: unusable for unlimited colors. The
  smallest change that makes it true: K = ∞ (no spills; Briggs' and George's tests always pass, so every
  non-interfering move is coalesced) and colors made on demand. The alternative, a separate coalescer, is the second
  coalescer the design wanted to avoid.
- **Function parameters in regalloc.** mid's `param` values are `fn.params`, in no block, so regalloc had no node
  for them; a function's parameters are defined at its start, exactly like the entry block's parameters. Hence the
  entry must have no predecessors (`prepare`), or a parameter would look redefined on each iteration of a loop
  through the entry while its local held something else.
- **Parallel copies through the stack.** Pushing every source and setting every destination last-first needs no
  scratch local and no sequentialization, and costs the same two instructions per copy.
- **Constants rematerialized.** A constant is about as short as `local.get` and needs no local; keeping SsaBuilder's
  hoisted zeros in locals would make long live ranges from the entry.
- **One-target switches.** A `switch` with only a default edge (br_table with no labels) passes its arguments like a
  jump; its operand may have effects, so it is read and dropped before the copies (copies before it could overwrite
  the local the operand is read from, since the allocator lets them share).

### What worked
- `node --conditions=ctk-source --stack-size=4000 src/spec/main.ts --roundtrip` (apps/wasm):
  `v1: 18830 passed, 0 failed, 430 skipped …, 0 refused with another message`;
  `v2: 52811 passed, 0 failed, 1112 skipped …, 1 refused with another message` (the plain run has the same 1, the
  known select:324). 15 s wall for both suites.

### What didn't work
- First full `--roundtrip` run: `v1: 18783 passed, 47 failed` in br_if, br_table and unwind, e.g.
  `br_table:1264 assert_return: empty-value(0) = [0], expected [33]` and
  `unwind:218 assert_return: func-unwind-by-br_table-value() = [0], expected [9]`. Cause: a `switch` with a single
  target edge (Wasm `br_table` with no labels, passing a value) had copies at "the end" in the allocator's model, but
  the structurer emitted copies only for jumps and at the start of multi-target terminators' targets. Fixed as in Why.
- `node --conditions=ctk-source <scratch>.ts` from the scratchpad: `ERR_MODULE_NOT_FOUND` (package imports resolve
  from the workspace only); tests and scripts run from inside the repository instead.

### What I learned
- After `translate`, a single-use operand is almost always right before its user (Wasm's postorder), so stackify
  rarely moves anything; the moves are for code after optimization and for other front ends.

### What was tricky to build
- Keeping the allocator's liveness equal to the emitted code: stack values are moved in the mid block before
  allocation, `proj`s sit right after their call, function parameters are defined at the entry's start, and copies
  sit where the allocator assumes (a jump's end, a one-source target's start).

### What warrants a second pair of eyes
- `regalloc.ts`'s two behavior changes for machine IRs (edge arguments without a class skipped; read `fn.params`
  included): the claim is that neither occurs there.
- `structure.ts`'s labeled set (forward switch targets are labeled even with one in-edge).

### What should be done in the future
- See the next steps: random CFGs (both irreducible fixes), the eval oracle, benchmark modules, native engines.

### Code review instructions
- `apps/wasm/src/backend/wasm/pipeline.ts` first, then reducible.ts, stackify.ts, locals.ts, structure.ts; the
  regalloc diff; `apps/wasm/src/spec/modules.ts` and the `--roundtrip` flag.
- `node --conditions=ctk-source --stack-size=4000 src/spec/main.ts --roundtrip` in apps/wasm.

### Technical details
- `roundTrip(bytes, features)` = decode → validate → translate → `emitModule(m, ir)` (legalizeMid, then
  `emitFunction` per function, codes replaced) → encode.

## Step 5: The gates around the round trip — random CFGs, the benchmarks, real programs — and two shape fixes

With the spec suites passing round-tripped, this step builds the other gates the brief names and makes them last:
a random-CFG test with mid's interpreter as the oracle, round-trip builds in tools/bench (so `bench check` covers
them), a `--roundtrip` option in ctk-c's real-world campaign, three round-trip spec engines in the uu gate, and a
bling suite script with a copy name of its own. Looking at what the round trip did to a benchmark kernel found two
shape problems, both fixed: loop back edges through split critical-edge blocks, and loads that stackify would not
reorder.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the gates: "structurizer round trips … behaving identically: spec suites v1 and v2;
clang's benchmark modules and ctk-c's modules (tools/bench check-style checksums); random CFGs (reducible and
irreducible, run before/after through mid's eval). Build the round trip into tests or a --roundtrip spec-runner mode
so it stays a gate."
**Inferred user intent:** the structurizer cannot regress silently.
**Commit (code):** the next commit after this entry.

### What I did
- `apps/wasm/test/structurize.test.ts`: `randomFunction(seed)` builds f(a, b, fuel) with 3–10 blocks of
  computation, each followed by a fuel check (exit on ≤ 0) and a decision block that jumps, branches or switches to
  any block (so ~1/3 of the CFGs are irreducible); values of dominating blocks are used across blocks (the SSA repair
  must work), with an i64 detour (a second class of locals) and switches whose cases are dense from 0, dense from 10
  (br_table after a subtraction) or 1,000 apart (a br_if chain). Test 1: for every irreducible graph, makeReducible
  in `split`, `dispatch` and `auto` mode must leave a reducible function that passes verifySSA and verifyMid and
  computes the same on 7 inputs. Test 2: every graph emitted, encoded, decoded, validated, translated and run on the
  interpreter must compute what mid computed (every third irreducible one forced through a dispatch). Test 3: a
  hand-made two-entry loop is split (1 block copied) within budget and dispatched with `maxBlocks: 0`.
  `CTK_RANDOM_CFGS` sets the count (default 300).
- `tools/bench`: builds `ours-rt`, `ours-rt+simd`, `ctkc-rt` (the module round-tripped before our backend; host
  and p4model). Not in the default timed set; `check` runs every build, so the gate's bench stage covers them.
- `apps/c/realworld/realworld.ts --roundtrip`: ctk-c's module of each program round-tripped (`ctkc.rt.wasm`) and
  run on every engine; the reference stays clang's.
- `tools/uu/gates.sh`: after the five spec engines, a second wave of three: `rt-interp`, `rt-native`,
  `rt-rv32-emu` (`--roundtrip`); `gates.expected` gains their six keys at the full counts.
- `scripts/09-a64-suite-copy.sh`: 06-a64-suite.sh's steps in bling:~/ctk-arm64/NAME (default mid2), since
  CTK-012's 01-bling.sh always syncs to the shared `~/ctk-arm64/ct`; adds `spec:a64 --roundtrip`.
- `encode.ts` exports `codeSize(func)`; apps/wasm's index exports the emitter (`roundTrip`, `emitWasmFunction`,
  `emitWasmModule`, `makeReducible`, `isReducible`, `irreducibleRegion`) for phase 3 and the scripts.
- Fixes in the emitter (see What didn't work): trampolines in structure.ts; read/read reordering in stackify.ts.

### Why
- Random CFGs cover what the spec suites cannot: irreducible flow (Wasm itself is always reducible, so the spec
  round trip never runs makeReducible) and SSA repair across copied regions.
- Build entries rather than a separate script for the benchmarks: the gate already runs `bench check` over every
  build, and the same entries let `tools/bench/uu.sh` time `ours` against `ours-rt`.

### What worked
- `CTK_RANDOM_CFGS=5000 node --conditions=ctk-source --stack-size=4000 --test test/structurize.test.ts`: both pass,
  `{"reducible":3369,"split":1062,"dispatch":569}`, 19 s. 300 graphs with `TK_CHECKS=1`: pass, 4.8 s.
- `node --conditions=ctk-source --stack-size=4000 tools/bench/bench.ts check --builds ours,ours-rt,ours-rt+simd,ctkc,ctkc-rt`
  (laptop, one call per cell, not timing): `check: 78 of 78 cells equal clang's results (13 workloads × 6 builds)`.
- After the fixes: spec `--roundtrip` on the interpreter v1 18,830 / v2 52,811 passed, 0 failed; the random-CFG
  tests pass.

### What didn't work
- First version of the random test: `AssertionError [ERR_ASSERTION]: only 67 of 300 graphs are irreducible` (I had
  asked for 1/4; with 3–10 blocks it is ~1/3 of 300 = 96 after enlarging the graphs; the threshold is now 1/5), and
  `seed 1` failing because I compared mid's `[63]` against the Wasm call's `63` (my test's `[0]`), not a bug.
- `jacobi2d`'s single laptop call was 1,435 ms for `ours-rt` against 644 for `ours` (not a timing, but a hint).
  Its round-tripped bench_run showed every loop's back edge as `if (cond) { br 1 } end`: the latch's edge to the
  header passes loop-carried values, so splitCriticalEdges gave it a block of its own; coalescing removed its copies,
  but Ramsey's algorithm still wrote the one-predecessor block in place, inside an `if`. Translated again, the loop's
  latch is that extra block, and the loop passes (the vectorizer) no longer see their shape. Fix: a *trampoline*
  (a block holding only a jump whose copies all coalesced away; not a loop header, not its target's immediate
  dominator) is never written; a branch to it is a branch to its target's label. The back edge is `br_if 0` again.
- The same function's stencil loads came out in locals (`f64.load … local.set 12`) instead of in the tree: stackify
  moved a value with an effect only past pure values, so a load could not move past another load. Now values that
  only read move past each other when their traps are alike (two memory loads; `global.get` never traps), so the
  expression tree of the original comes back.

### What I learned
- The round trip of ctk-c's lua-nothrow module: 216,475 → 224,565 bytes, 802 ms (realworld log).
- Ramsey's structure puts the code after a loop inside the `loop` construct when the exit has one predecessor; for
  a re-translation that is invisible (the CFG is the same), so no attempt to hoist it.

### What was tricky to build
- The trampoline conditions: skipping a block is only right if nothing would have been opened inside it (its target
  is not its dominator-tree child) and if it is not a loop header; chains of trampolines are cut to one level.

### What warrants a second pair of eyes
- stackify's `commute` (read/read reordering) for v128 lane loads and `table.get` against loads.

### What should be done in the future
- Timing of ours vs ours-rt and ctkc vs ctkc-rt on uu (next steps).

### Code review instructions
- `apps/wasm/test/structurize.test.ts`; `tools/bench/kernels.ts` (`roundtrip`, `asBuilt`); `apps/c/realworld/realworld.ts`
  (`--roundtrip`); `tools/uu/gates.sh` (second wave); structure.ts `tramp`/`dest`; stackify.ts `commute`.

### Technical details
- Random graph sizes: 3 + rand(8) computation blocks, each with its decision block, plus entry and exit.

## Step 6: First full gates, timings that showed slowdowns, QuickJS breaking the allocator, and the fixes

The gates at fd0cd2a all passed on uu and on bling, and the Lua programs ran round-tripped. But the timed run showed the
round trip costing speed (jacobi2d 1.23 → 2.22 of clang, fib 1.20 → 1.36), and the size script found that QuickJS's
module could not be round-tripped at all: the interference graph of JS_CallInternal overflowed a JS Set. This step
fixes the allocator's scaling for unlimited classes and makes the structurizer write what a C compiler writes for
the two patterns behind the slowdowns: a value carried around a loop and a counter copied on the back edge.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the gates and the reported measurements; a slowdown is a finding to explain.
**Inferred user intent:** a structurizer whose output is as good as what it was given, so that C → mid → Wasm
(phase 3) loses nothing.
**Commit (code):** the commit after this entry.

### What I did
- Gates at fd0cd2a: `tools/uu/sync.sh mid2 bash tools/uu/gates.sh` — "all gates passed": test 1283/0; spec v1
  18,830 and v2 52,811, 0 failed, on interp, native, native-checked, rv32, rv32-emu and the new rt-interp, rt-native,
  rt-rv32-emu; c-testsuite 216/217/217; torture 1,455 ×3; `check: 169 of 169 cells equal clang's results (13
  workloads × 13 builds)`.
- bling, `scripts/09-a64-suite-copy.sh mid2 …` (copy ~/ctk-arm64/mid2, taskset 0-3): npm test 262/0 twice; spec:a64
  plain, `--checked` and `--roundtrip` each v1 18,830 / v2 52,811, 0 failed; bench check `169 of 169 cells`.
- Lua with `realworld.ts all lua --engines native,interp --roundtrip` (laptop, -j4): native 8/8, interp 33/33 (the
  test suite's "final OK !!!" for lua and lua-T natively, on ctk-c's module round-tripped); the reference column's 30
  failures are the known `__builtin_setjmp is not supported for the current target` of clang --target=wasm32.
- `scripts/10-run-wasi.ts` (run a WASI module natively with ctk-c's host): 08's `thread` variant of lua-nothrow prints
  the same as ctk-c's module for fib.lua 20, spectral.lua 50, tables.lua 5000, strings.lua 2000.
- `scripts/11-roundtrip-sizes.ts` (code bytes, locals, instructions, loops before and after): crashed on QuickJS —
  `RangeError: Set maximum size exceeded` at `Round.addEdge` ← `combine` ← `coalesce` (regalloc.ts:536).
- regalloc.ts: (1) `combine` drops the merged node's adjSet entries, removes it from its neighbours' adjacency (those
  not yet on the select stack) and clears its own; (2) for an unlimited class the Briggs/George tests are skipped
  (always true) and the node with more neighbours is kept, so a merge moves the smaller adjacency. After (1) alone
  JS_CallInternal took 93 s and 4 GB; after (2) 9.4 s.
- timing at fd0cd2a: `tools/bench/uu.sh mid2t mid2-rt-kernels --builds clang,ours,ours-rt,ours+simd,ours-rt+simd,ctkc,ctkc-rt --rounds 3`.
- fib: the round trip wrote `if (n < 2) { l1 = 0; br } l1 = 0; loop …` where clang had `l1 = 0; br_if`, and ended
  with a `return`. structure.ts now hoists a copy every way out of a branch makes; a final `return` is the body's end;
  a forward `br` to the code that follows is left out (the fall-through block is passed down the recursion).
- jacobi2d: the stencil's carried load was `local.set 10` at the top of the body (a value with two uses was a
  statement, so it was defined before the old value's last read: they interfered, and the back edge needed
  `if (c) { l11 = l10; br 1 }`). stackify.ts now does LLVM's tee stackification; with it the inner loop is clang's,
  `local.tee` and `br_if 0`. The middle loops' back edges copied the next counter (`if (i != 511) { l3 = l4; br 2 }`):
  a two-way branch now makes a jump-only way's copies before the branch when their locals are dead on the other way
  (a liveness of locals over the code as written), so it is `br_if` as in clang's.
- Ticket scripts 12 (one function before and after the round trip) and 13 (the random-CFG hunt without the test runner,
  smallest failing graph first). The random graphs moved to `apps/wasm/test/random-cfg.ts`, so scripts can import them.
- `packages/mid/test/ssa.test.ts`: a test of `SsaBuilder.updater` (a second definition, read where the old was).

### Why
- The allocator's fix is in the shared code because nothing else would do: the Wasm locals are its unlimited classes,
  where every non-interfering move coalesces, and IRC's combine keeps the merged node's edges; with tens of thousands
  of merges the set grows with every one. The cleanup is correct for every class (adjSet is only asked about
  representatives); the union-by-size choice is limited to unlimited classes so the native backends' coalescing order
  is unchanged.
- Tee stackification and the copy hoisting are what LLVM's WebAssembly backend and clang's output do; without them the
  round trip turns rotated loops into loops whose latch is a separate block, and the native backends' loop passes
  (unrolling, the bounds-check work, the vectorizer) see a different loop.

### What worked
- `node 13-random-cfg-hunt.ts 5000`: 0 failing after the fixes; structurize tests both modes pass; spec `--roundtrip`
  on the interpreter v1 18,830 / v2 52,811, 0 failed; apps/wasm tests 262/262 both modes (laptop, concurrency 4).
- jacobi2d's bench_run: 375 instructions against clang's 373, no `if`, every back edge a `br_if`; fib's function 27
  instructions against 29.

### What didn't work
- First tee version: random test `AssertionError [ERR_ASSERTION]: seed 1` — every use of a tee value was written as
  `local.tee(tree)`, recomputing it (`i32.const 12; local.get 8; i32.sub; local.tee 4` again in d1). Fixed: the tee
  records its user and operand; only that operand writes the tree.
- Second: `seed 679` (and 2323, 1448 of 3000): `local.get 7 … local.tee 7` — the value's other use was an earlier
  operand of an ancestor in the tree (shr_u's first operand, read before the tee in its second). Fixed: the walk passes
  the path from the tree's root, and a use in an earlier operand of any ancestor rules the tee out.
- The first hoisting version keyed its maps by `Edge` objects, which `t.edges` makes afresh on every call: nothing
  was ever found. Keyed by block now.
- The speculative hoist first never fired on jacobi2d: `computes` called the counter "computed in the condition"
  because it walked into operands read from locals; then the exit way, a block with code, was not a "way". Both fixed.

### What I learned
- Translation, not the structurizer, dominates QuickJS's round trip: `translate 77574 ms`, `emit total 14038 ms over
  2026` functions (JS_CallInternal 9.8 s of it). Phase 4 should look at the SSA builder on functions of 30,000 values.
- The measurements of the goto-heavy functions are in Step 7 (rerun with this code).

### What was tricky to build
- The order of evaluation inside a tree is not the block order: a use "after" the tee in the block can still be read
  before it, when it is an earlier operand of an ancestor.
- Hoisting before the condition: the condition's tree may read the destination, set it (a tee), or compute the copy's
  source; all three rule a copy out.

### What warrants a second pair of eyes
- `liveAt` in structure.ts is computed on the code before hoisting; hoisting only adds earlier writes of dead locals
  and earlier reads of sources, which I argue cannot make a dead local live, but it is the subtle part.
- regalloc.ts's `combine` cleanup runs for the native backends too (gated by the uu run in Step 7).

### What should be done in the future
- The SSA builder's time on huge functions (above).

### Code review instructions
- structure.ts: `moves`, `liveAt`, the hoisting loop (`early`, `common`, the speculative part), `inTree`, `use`,
  `branch` with `next`; stackify.ts: `candidate` and `walk`'s path; regalloc.ts: `coalesce` and `combine`.
- Validate: `node 13-random-cfg-hunt.ts 5000`, `npm run spec -- --roundtrip` in apps/wasm, `npm test`.

### Technical details
- Sizes (laptop; code bytes are the code section's function bodies with their local declarations):

| modules | code bytes before | after | ratio |
|---|--:|--:|--:|
| clang's 13 kernels, Lua, SQLite speedtest1 | 1,278,202 | 1,311,652 | 1.026 |
| ctk-c's QuickJS, SQLite speedtest1, Lua | 1,413,903 | 1,470,239 | 1.040 |

  (before the fixes of this step; Step 7 has the final numbers).

## Step 7: The coordinator's session crashed; recovery

While the gates, a timed run and the goto-heavy measurements of b4378dd were running on uu, the coordinator's Claude
session crashed and stopped this agent; the ssh connections that streamed the three jobs' output to the laptop died
with it. The coordinator's message on resuming: "Resume where you left off, using the state checked at 22:08 (uu's
clock)", with the worktree at b4378dd plus uncommitted work (pipeline.ts, script 12, apps/wasm/test/_sz.ts), and the
caveat that uu's load is about 32 (phase 3's gates and a Csmith campaign) so timed runs must have their interference
record checked.

### Evidence and commits
- `ps -u manuel -o pid,etimes,args` on uu at 22:08: the jobs survived — `tools/uu/gates.sh` in ~/ctk-uu/mid2 (spec
  stage done: all 16 spec keys at 18,830 / 52,811, 0 failed; test 1285/0; corpora running), `timed.sh … mid2-rt-kernels-2`
  in ~/ctk-uu/mid2t (bench.ts run, round 1), and 08-goto-heavy.ts in ~/ctk-uu/mid2 (Lua table written to
  ~/ctk-uu/results/mid2-gh/lua2.md, SQLite running). No duplicates started; results are read from ~/ctk-uu/gates/mid2
  and ~/ctk-uu/results/.
- The uncommitted work at the crash: `prepare` in pipeline.ts folds a branch or switch on a constant into a jump
  (QuickJS's js_strict_eq2 grew 876 → 1459 bytes in the round trip: ctk-c's dispatch starts with `i32.const 0;
  br_table` over 60 arms, and every arm's edge got a block of copies); script 12 finds functions by name-section
  name; _sz.ts is a scratch file (per-function size growth), to be deleted.

### Noteworthy decisions or failures
- The timed run started at 21:52 at load 18.9 and is running under phase 3's load: its interference record decides
  whether it is kept (Step 8).

### Remaining requirements and next action
- Validate the constant fold (random CFGs, spec round trip, tests), commit it, then the final gates and timing.

## Step 8: Measurements — every real-world program round-tripped, sizes, the goto-heavy functions, timing

With the structurizer's fixes in (b4378dd, then db903c9's constant fold), this step collects what the brief asks to
report: the real-world programs run round-tripped, what the round trip does to size, the structurizer's output on
goto-heavy code against ctk-c's dispatch, and timing on uu's reserved CPU.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Report the structurizer's output on goto-heavy code (ctk-c's sqlite3VdbeExec or
luaV_execute: translated, round-tripped, compiled natively): loops, live values at the dispatch head or RV32 spills
(CTK-014: 73 against clang's 4), code size"; timing "reported, not gated".
**Inferred user intent:** know what C → mid → Wasm (phase 3) will buy before building it.
**Commit (code):** db903c9 (measured code), script fixes in the next commit.

### What I did
- uu, copy mid2rw at db903c9: `realworld.ts all --engines native --roundtrip --offline --jobs 8` (ctk-c's module of every
  program round-tripped, then run natively): CoreMark 5/5, Embench 19/19, cJSON 22/22, zlib 7/7, SQLite 4/4, Lua 8/8
  (the test suite included), QuickJS 8/8. The reference column's failures are the known ones (clang --target=wasm32:
  `undefined symbol: __multi3`, `__extenddftf2`, `__builtin_setjmp is not supported`). Whole modules, all 57
  programs: 4,315,993 → 4,265,304 bytes (0.988); round trip per module on the loaded uu: QuickJS 8.0 s, SQLite
  speedtest1 23.6 s, lua-T 7.3 s.
- `11-roundtrip-sizes.ts` on uu (code section only; db903c9):

| modules | code bytes | after | ratio | locals | after |
|---|--:|--:|--:|--:|--:|
| clang's 13 kernels | 10,858 | 10,768 | 0.992 | | |
| clang's Lua (nothrow), SQLite speedtest1, QuickJS | 2,161,561 | 2,165,743 | 1.002 | 17,243 | 16,224 |
| ctk-c's 13 kernels | 8,897 | 8,141 | 0.915 | | |
| ctk-c's Lua (nothrow) | 179,779 | 179,531 | 0.999 | 4,997 | 2,296 |
| ctk-c's Lua | 195,799 | 197,218 | 1.007 | 5,004 | 2,400 |
| ctk-c's SQLite speedtest1 | 649,955 | 642,302 | 0.988 | 16,048 | 6,649 |
| ctk-c's QuickJS | 543,778 | 496,653 | 0.913 | 13,199 | 5,384 |

  Loops are kept one for one in clang's modules; in ctk-c's, `loop`s without a back edge disappear (QuickJS 1013 → 869).
- `08-goto-heavy.ts` on uu at b4378dd (the constant fold does not touch these functions' loops; ~/ctk-uu/results/
  mid2-gh/{lua2,sqlite2}.md). Variants: ctkc = ctk-c's module; rt = it round-tripped (the dispatch is in the CFG, so it
  stays); thread = the round trip after threading every edge that sets the state to a constant straight to its case
  (what C → mid gives: gotos as edges); ref = clang -O2. "State dispatch" = ctk-c's block of only parameters switching
  on one: cases / parameters / values live into it / predecessors.

| function | variant | wasm bytes | locals | loops | state dispatch | live at a loop header (max) | RV32 bytes | RV32 spilled / slots / frame | x64 spilled / slots | split / dispatched |
|---|---|--:|--:|--:|---|--:|--:|---|---|---|
| luaV_execute | ctkc | 15,531 | 433 | 1 | 8 / 44 / 53 / 9 | 53 | 80,836 | 908 / 308 / 1280 | 196 / 116 | |
| luaV_execute | rt | 14,589 | 53 | 1 | 7 / 44 / 47 / 9 | 47 | 80,832 | 929 / 339 / 1408 | 212 / 128 | 0 / 0 |
| luaV_execute | thread | 14,420 | 46 | 7 | none | 42 | 34,244 | 433 / 216 / 912 | 247 / 124 | 0 / 0 |
| luaV_execute | ref | 20,326 | 19 | 10 | none | 14 | 41,812 | 88 / 88 / 400 | 61 / 57 | |
| sqlite3VdbeExec | ctkc | 34,113 | 499 | 1 | 38 / 95 / 106 / 92 | 106 | 200,228 | 3447 / 509 / 2080 | 1754 / 266 | |
| sqlite3VdbeExec | rt | 28,663 | 106 | 1 | 38 / 95 / 98 / 92 | 98 | 199,704 | 3439 / 516 / 2112 | 1757 / 273 | 0 / 0 |
| sqlite3VdbeExec | thread | 28,244 | 31 | 33 | none | 26 | 83,144 | 321 / 283 / 1184 | 198 / 159 | 2 / 0 |
| sqlite3VdbeExec | ref | 47,035 | 47 | 75 | 2 / 3 / 9 / 3 | 36 | 129,780 | 79 / 79 / 368 | 152 / 140 | |

- `tools/bench/uu.sh mid2t mid2-rt-kernels-2 --builds clang,ours,ours-rt,ours+simd,ours-rt+simd,ctkc,ctkc-rt --rounds 3`
  (b4378dd; started 21:52, finished 22:21 through the crash; bench.ts's record: "clock 3793–3794 MHz over the rounds;
  other reserved CPUs at most 3.7 % busy", so kept; timed.sh's own "after" line was lost with the ssh connection).
  Geometric means against clang: ours 1.142, ours-rt 1.131, ours+simd 1.137, ours-rt+simd 1.115, ctkc 1.182, ctkc-rt
  1.187. At fd0cd2a (before Step 6's fixes) ours-rt was 1.206 and jacobi2d 2.22; now jacobi2d ours 658 ms, ours-rt 652.

### Why
- The thread variant stands in for phase 3's output: the same C, the dispatch's state machine replaced by edges.

### What worked
- Node splitting on real code: threading sqlite3VdbeExec makes two irreducible regions, split within budget, and the
  module still computes right (Step 6's runs of the threaded Lua print the same results).

### What didn't work
- The 14-lua-variants-timed.sh first run: `bash: /home/manuel/ctk-uu/mid2rw/ttmp/tools/uu/timed.sh: No such file or
  directory` (the repository is six levels above a ticket's scripts/, not five); fixed and restarted.

### What I learned
- The dispatch, not the structurizer, is what costs ctk-c's interpreters: the round trip alone keeps luaV_execute's
  spills (908 → 929) and frame; threading it away halves RV32 spills and code (luaV_execute 80,836 → 34,244 bytes,
  sqlite3VdbeExec 200,228 → 83,144) and leaves 26–42 values live at a loop header instead of 53–106.
- What remains against clang (sqlite3VdbeExec 321 spills against 79, luaV_execute 433 against 88) is the native
  backends' business (phase 4): the live values at the heads are 26 against 36 already.

### What was tricky to build
N/A (measurements).

### What warrants a second pair of eyes
- ctkc-rt's fib is 7 % slower than ctkc's (876 against 821 ms) while ours-rt's is 13 % faster than ours (703 against
  805): fib's two loops are the same CFG either way; I read this as layout, not as the structurizer.

### What should be done in the future
- Phase 3: emit gotos as edges (no dispatch); phase 4: jump threading for modules that still have one.

### Code review instructions
- ~/ctk-uu/results/mid2-gh/*.md, mid2-rt-kernels-2.md, mid2-sizes-*.md, ~/ctk-uu/mid2rw-work/report.md on uu.

### Technical details
- Timing table (median ms, host): fib clang 682 / ours 805 / ours-rt 703 / ctkc 821 / ctkc-rt 876; jacobi2d 511 /
  658 / 652 / 789 / 813; sha256 489 / 572 / 594 / 553 / 563; quicksort 558 / 539 / 560 / 548 / 550.

## Step 9: Final gates on uu and bling, the Lua variants timed, and the state at the end

The final tree's code is db903c9 (3e15d24 adds only the diary and ticket scripts). Its gates passed on uu and on
bling; the Lua variants of Step 8 were timed on uu's reserved CPU. After the crash every uu job was started detached
(`setsid nohup …`, output to files under ~/ctk-uu/results) so a lost connection cannot stop it.

### Evidence and commits
- uu, copy mid2, db903c9 (+ ticket scripts): `bash tools/uu/gates.sh` → ~/ctk-uu/results/mid2-gates-final.log: "all gates
  passed". npm test exit 0, 1285 passed, 0 failed (both modes); spec v1 18,830 / v2 52,811, 0 failed, on interp,
  native, native-checked, rv32, rv32-emu, rt-interp, rt-native, rt-rv32-emu; c-testsuite interp 216, native 217,
  rv32emu 217; torture 1,455 on each; `check: 169 of 169 cells equal clang's results (13 workloads × 13 builds)` (the
  brief's 130 plus the three round-trip builds' 39).
- bling, ~/ctk-arm64/mid2 (09-a64-suite-copy.sh, taskset 0-3): npm test 262/0 twice; spec:a64 plain, --checked and
  --roundtrip each v1 18,830 / v2 52,811, 0 failed; bench check 169 of 169.
- uu: `14-lua-variants-timed.sh ~/ctk-uu/results/mid2-gh/lua2 ~/ctk-uu/results/mid2-lua-variants 3` (variants of
  b4378dd; timed.sh record: other reserved CPUs at most 2.1 % busy, clock 3795 → 3792 MHz; kept). Seconds, median of 3,
  every output equal across variants:

| script | ctkc | rt | thread | ref (clang) |
|---|--:|--:|--:|--:|
| fib.lua 32 | 0.379 | 0.399 | 0.347 | 0.216 |
| spectral.lua 300 | 0.501 | 0.566 | 0.472 | 0.264 |
| tables.lua 200000 | 0.453 | 0.449 | 0.455 | 0.297 |
| strings.lua 100000 | 0.249 | 0.239 | 0.226 | 0.177 |

### Noteworthy decisions or failures
- rt is slower than ctkc on spectral (+13 %) and fib (+5 %): the dispatch stays (it is in the CFG), and the
  re-translated luaV_execute allocates a little worse on x86-64 (spilled 196 → 212, Step 8's table). thread — the
  dispatch replaced by edges, phase 3's shape — is faster than ctkc on three of four scripts and equal on tables.
- The bench gate's binary_trees lines (575.6 / 709.4 / 515.6 ms) are throughput-CPU numbers, not timings.

### Remaining requirements and next action
- None in phase 2's scope. Handed back to the coordinator (no push, no PR). Notes for phases 3 and 4 are in the
  report: emit gotos as edges; jump threading; the SSA builder's time on very large functions; the native backends'
  allocation of re-translated code.
