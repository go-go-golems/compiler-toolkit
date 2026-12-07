---
Title: 'Diary: phase 3, C to mid'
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
Summary: "The phase 3 agent's diary for CTK-015: ctk-c lowers its typed AST to mid through the SSA builder (lower.ts), replacing codegen.ts and the tree passes; native code from mid without a Wasm binary; the gates."
LastUpdated: 2026-12-06T19:47:21.821478135-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 3, C to mid

## Step 1: The brief, the code to replace, and the plan

The coordinator gave me phase 3 of CTK-015 in the worktree `compiler-toolkit-wt/mid-p3`, branch `ctk-015/p3-c-to-mid`
from `ctk-015/mid` at c4bf28f (phase 1, packages/mid). ctk-c is to lower C to mid through phase 1's `SsaBuilder`
instead of to its tree IR `wtree`, so that `goto` becomes a CFG edge; codegen.ts and the tree passes go, with no flag
keeping them. I read the brief's sections of the design document (§1, §3, §4, §6, §7.1, §8, §10), index.md, phase 1's
diary, AGENTS.md and tools/uu/README.md, and then the code that is replaced and the code around it.

docmgr named the diary `03-diary-phase-3-c-to-mid.md`; I renamed it to the brief's `04-diary-phase3-c-to-mid.md`
(phase 2's agent will presumably take 03).

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief; the parts that set scope) "You are implementing **phase 3 of
CTK-015** in the compiler-toolkit monorepo: **ctk-c lowers C to mid**, the shared SSA IR, instead of to its tree IR
`wtree`. The point is that `goto` becomes an ordinary CFG edge, not ctk-c's dispatch loop. You **replace** ctk-c's
`codegen.ts` (2,176 lines) and its tree passes; you do not run beside them." … "**The lowering:** `apps/c/src/lower.ts`,
typed AST → mid through `SsaBuilder`. Scalars whose address is never taken become SSA values; address-taken locals,
structs and arrays become `stack.slot`s. `goto` is a jump. setjmp and longjmp follow §4.6. C's facts per §4.3: `nsw` on
signed arithmetic, unless `-fwrapv`; `inbounds` on pointer arithmetic; `volatile`; `restrict` → `noalias`. The ABI
stays in the front end (§4.7)." … "**sema** keeps `volatile` and `restrict` on types" … "**`-fwrapv`:** an option, off by
default … QuickJS's real-world manifest must compile with it" … "**Delete, with no `--mid` flag** (the user's
decision): `codegen.ts`, with the basic-block scheme and `--goto-all`/`gotoAll`; the tree passes: `opt.ts`, `cse.ts`,
`licm.ts`, `sr.ts`, `tre.ts` and `inline.ts` … `wir.ts`/`emit.ts`/`encode.ts` only if phase 2 takes them over as the
structurizer's emitter." … "**Native, already in phase 3:** mid → legalize → the x64/rv32/a64 backends directly, with
no Wasm binary in between (design §6). **Wasm output:** mid → phase 2's structurizer." … "**Gates (final tree; correct
output, not identical bytes)**: apps/c's tests in both modes; c-testsuite and GCC torture on interp (mid's own eval),
native and rv32emu, at today's counts or better: 216/217/217 and 1,455 ×3; the setjmp tests; the sjlj and libc
programs; Csmith with `UBError` … at least 500 programs on uu … 0 differences against gcc; the real-world ladder …; the
full gates on uu …; AArch64 on bling …; Timing (reported, not gated)" … "The end-results rule (user, 2026-12-06): \"we
care about end results, not correctness or performance at each step. you can even break correctness temporarily if it
makes easier for you to refactor / cleanup / produce high quality simple composable code.\""
**Assistant interpretation:** Write a new C lowering to mid with Braun SSA, stack slots, facts and setjmp as ordinary
branches; make the native backends take mid directly; delete the tree path; and get every C gate green on the final
tree, with Wasm output coming from phase 2's structurizer once it lands.
**Inferred user intent:** One SSA IR under ctk-c so that `goto`-heavy C (SQLite, Lua, QuickJS) gets real loops and the
optimizer work of phase 4 serves every front end.
**Commit (code):** N/A (reading)

### What I did
- `git log`/`status` in the worktree: c4bf28f, clean. `git log ctk-015/p2-structurizer`: no `mid 2a:` commit yet
  (phase 2's worktree is clean at c4bf28f too).
- Read apps/c/src/codegen.ts in full (ModuleGen: reachability, function indices, the table, the data layout, the
  may-unwind analysis; FuncGen: lvalues, loads and stores, bitfields, conversions, expressions, calls with the wasm32
  ABI, varargs, builtins, initializers, the structured statements, the basic-block scheme and setjmp), emit.ts,
  wir.ts, index.ts, cli.ts, native.ts, rv32emu.ts, host.ts, wasi.ts's `runWasi`, tast.ts, types.ts' head.
- Read packages/mid's ir.ts and ssa.ts (the builder's contract: blocks from `newBlock`, `edgesOut()` after each
  terminator with edges, `seal`, `resolve`), apps/wasm's runtime.ts (`instantiate`, `Instance`), backend/compile.ts,
  backend/rv32/compile.ts, backend/abi.ts and what the three `module.ts` emitters read of a WasmModule.
- Listed every importer of apps/c outside it: tools/bench (kernels.ts, programs.ts), CTK-008's corpus scripts 11-13
  (which `gates.sh corpora` runs), apps/c/realworld, and many ticket scripts of CTK-006/008/011/013.

### Why
The lowering replaces codegen.ts feature for feature; the engines and harnesses all start from `r.bytes` today, and
there will be no bytes until phase 2's structurizer lands.

### What worked
N/A (reading)

### What didn't work
N/A

### What I learned
- **apps/wasm's interpreter already is "mid's own eval".** `instantiate({ module, ir, features })` builds an Instance
  (MidRuntime) from a WasmModule description and a mid module, and `invoke` runs `ir.run(fnName, args, instance)`. The
  decoder is only needed to get the module; so a C program lowered to mid plus a WasmModule description *without code*
  instantiates and runs as it is. The interp engine of ctk-c becomes that.
- **The backends read the WasmModule for its description only**: `layout(m)` (counts), the emitters' data section
  (types, imports, globals, tables, exports, elements, data, start), and `m.codes.forEach((_, j) …)` purely to count
  the defined functions (`m.funcs` has the same length). `compileWasm` and `compileRv32Image` are decode + validate +
  translate followed by a pipeline on `(m, ir)`; splitting them there gives the native path for C.
- codegen.ts' module-level half (ModuleGen) is not tree-specific: reachability, indices, the table, the data layout
  (smallest objects first), the may-unwind analysis and the exports carry over to the new lowering unchanged in
  substance.
- `TFunc.needsCfg` exists only for the basic-block scheme.

### What was tricky to build
N/A (plan only)

### What warrants a second pair of eyes
The plan's decisions below, where the design or the brief is silent.

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
The plan, in order (intermediate commits may fail gates, per the end-results rule):

1. **apps/wasm takes a mid module.** `compileModule(c, opts)` (x64/a64) and an RV32 image from `(m, ir)`; `compileWasm`
   and `compileRv32Image(bytes)` become decode/translate in front of them. The emitters count `m.funcs`, not `m.codes`.
2. **lower.ts**: the program half of ModuleGen as is; a function lowering on `SsaBuilder`: C scalars not address-taken
   are SSA variables (one variable per symbol, plus temporaries the lowering needs across blocks), everything else is
   in the frame. Until phase 2a lands, pointers are `i32` and the frame is `__stack_pointer` arithmetic, behind small
   helpers (`ptrAdd`, `globalAddr`, `slot`, `frameEnter`/`frameLeave`) so that switching to 2a's ops is local.
   Control flow is blocks: `if`/loops/`switch`/`goto` are jumps, `&&`/`||`/`?:` are blocks with a parameter.
3. **The output** is apps/wasm's `Compiled` shape, `{ module (no code), ir, features }`, plus the bytes when phase 2's
   emitter exists.
4. **Engines:** interp = `instantiate` on the lowered module; native = `compileModule` → asm → shared object;
   rv32emu = an image from `(m, ir)`.
5. sema keeps `volatile`/`restrict`; facts and `-fwrapv` after 2a merges.
6. Delete codegen.ts and the tree passes; rewrite the tests that need them; adapt the corpus harness, tools/bench,
   realworld and CTK-011's fuzz scripts to the new output.

## Step 2: lower.ts, the engines on mid, and the tree path deleted

I wrote `apps/c/src/lower.ts` (typed AST → mid through `SsaBuilder`), split apps/wasm's two compile entry points so the
backends take a mid module directly, moved every engine of ctk-c (interp, native, rv32emu) from Wasm bytes to the
lowered program, gave packages/mid a text format so the real-world harness can still interpret in child processes, and
deleted codegen.ts, the six tree passes and the rule checker. apps/c's 167 tests passed on the first full run, in
both modes.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Plan items 1, 2, 4 and the deletion of 6.
**Inferred user intent:** see Step 1
**Commit (code):** c8e22b1 — "CTK-015 phase 3: ctk-c lowers C to mid (lower.ts); codegen.ts and the tree passes are gone"

### What I did
- apps/wasm: `compileModule({ module, ir }, opts)` (x64/a64) and `compileRv32Module` are the pipelines after
  translation; `compileWasm`/`compileRv32Image` decode, validate, translate and call them. The three `module.ts`
  emitters count `m.funcs` (they used `m.codes` only to count). `compileToSo` takes bytes or `{ module, ir }`.
- lower.ts (about 1,500 lines): `ProgramLower` (codegen's module half: reachability, indices, `fnNames`, table, data
  smallest-first, may-unwind analysis, globals, exports; a `WasmModule` with `codes: []`), and `FuncLower` per function:
  SSA variables for scalars whose address is not taken, frame slots for the rest, blocks for every control construct,
  the setjmp scheme of design §4.6 (token in the entry, a site block with an `i32` parameter, `br $jtok` after
  may-unwind calls, one pad per function), `removeUnreachable`, and the frame size patched at the end (or the frame
  erased when no slot was used).
- index.ts: `CompileResult.program: Lowered` replaces `out/module/funcs/bytes`; `check: true` runs `tk.std.verifySSA`;
  `opt`, `passes`, `gotoAll` are gone. `MidProgram` (`{ module, ir, features }`) is what the engines take.
- Engines: `run`/`runWasi` instantiate `{ module, ir, features }` (mid's eval); `compileNative` and `runRv32Emu` hand
  the backends `prog.ir.clone()` (they optimize and legalize in place, and a test runs one program on all three).
- cli.ts: `--wir`/`--wat` → `--mid` (each function as the toolkit prints it) and `--trace` (each value with its C line);
  `-O0/-O1/-O2` accepted and ignored; `-o` reports that Wasm output waits for phase 2.
- packages/mid `serial.ts`: `writeMid(module, ir)` / `readMid(text)`, format `ctk-mid/1` (JSON; BigInt, v128,
  Uint8Array and Map tagged). apps/c `midfile.ts`: `writeProgram`/`readProgram`. The real-world build writes
  `ctkc.mid`; its child processes read it; `nativeModule` takes a `.mid` (ctk-c) or a `.wasm` (the clang reference).
- Tests: programs.test (once, with `check: true`, no `--goto-all` twin), compile.test (verifySSA on every program;
  provenance from mid values; goto is a loop of blocks with no dispatch; a dense switch is one mid `switch` over
  0..10), sjlj.test (one configuration; the cost tests read mid: `br` on `global.get $jtok`), the others `.program`
  instead of `.bytes`. New packages/mid/test/serial.test.ts.
- `git rm` codegen.ts, opt.ts, cse.ts, licm.ts, sr.ts, tre.ts, inline.ts, test/rules.test.ts, test/rulecheck.ts.
  emit.ts got codegen's `FuncOut`/`ModuleOut` types and imports `G_JTOK` from lower.ts so that it still compiles.

### Why
- One process lowering and another running needed either a recompile in the child (the C library is re-analyzed per
  child) or a serialized module; the text format costs 6 ms to write and 20 ms to read for a hosted program with the
  C library (127 KB), against 226 ms to compile it.

### What worked
- `node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=4 test/*.test.ts` in apps/c: `tests 167,
  pass 167, fail 0` (32 s); with `TK_CHECKS=1`: `tests 167, pass 167` (84 s). This includes libc on interp, rv32emu
  and native, the sjlj programs on all three engines, neg-index, wasi-fs and the bench checksums.
- apps/wasm `--test-concurrency=4`: `tests 257, pass 257`. packages/mid: `tests 11, pass 11` (with TK_CHECKS=1).
- The first program (`gcd` in a loop with printf) ran identically on interp, native and rv32emu.

### What didn't work
- The first `readMid` threw `readMid: exact_digits: value 156 is used before it is defined`: I computed the reverse
  postorder on the *new* blocks before their terminators existed, so they had no successors and the order was the
  text's. Fixed by taking the successors from the text's edges.
- Before that, `writeMid` numbered `arg` values twice (once as block parameters, once as values of the block); fixed by
  skipping `arg` in the value pass.

### What I learned
- The toolkit's `fn.blocks` order is creation order, not dominance order: anything that rebuilds a function must
  walk in RPO.
- apps/c's tests did not need a single change in expectations: the C library, the setjmp programs and the native
  and RV32 paths all agree with gcc/glibc's expected output through mid.

### What was tricky to build
- `open`/`ensureOpen` in lower.ts: after a `return` or `goto` the current block is terminated, and following code
  that has no label is unreachable; statements are skipped unless they contain a label (`hasLabels`), and when code
  must be emitted anyway a sealed `dead` block takes it and `removeUnreachable` deletes it later.
- `address(p)` folds `p + c` into a load's offset only for non-negative constants (the CTK-011 neg-index lesson: a
  load's offset is added without wrapping).

### What warrants a second pair of eyes
- `lower.ts`' setjmp pad and the may-unwind tests after calls; `removeUnreachable` plus `lateSeal` (labels are sealed
  only after the whole body).
- Keeping wir.ts/emit.ts/encode.ts (dead in apps/c now) until phase 2 decides; wat.ts goes with them.

### What should be done in the future
- sema qualifiers (`volatile`, `restrict`), `-fwrapv`, then phase 2a's ops and facts.
- The corpus scripts (CTK-008 11/12/13), tools/bench and CTK-011's Csmith scripts on the new API.
- README.md of apps/c still describes codegen.ts and the passes.

### Code review instructions
- Start at `apps/c/src/lower.ts` (header comment, then `FuncLower.body`, `stmt`, `switch_`/`dispatch`, `lowerPad`),
  then `apps/wasm/src/backend/compile.ts` and `rv32/compile.ts` for the split, `packages/mid/src/serial.ts`.
- `cd apps/c && npm test` (or the two `node --test` lines above with `--test-concurrency=4`).

### Technical details
- The serialized function: `{ name, meta, params, blocks: [{ name, params: [types], values: [[kind, attrs, args]] }] }`;
  numbering: function parameters, then every block's parameters (block order), then every block's non-terminator values.
  Terminator args are own operands (numbers) followed by edges `[block, [args]]`.

## Step 3: volatile and restrict on types, -fwrapv, and the harnesses on mid

sema now keeps `volatile` and `restrict` on `CType`, the compiler has `-fwrapv`, and every harness the gates run
(tools/bench, CTK-008's corpus runner, CTK-011's Csmith campaign, the real-world ladder) builds ctk-c's programs as mid
files instead of Wasm binaries. The facts themselves (`volatile`, `noalias`, `nsw`) wait for phase 2a's ops; phase 2
has no `mid 2a:` commit yet (`git log ctk-015/p2-structurizer` still ends at c4bf28f).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The brief's sema and `-fwrapv` items, and the harness adaptation of plan item 6.
**Inferred user intent:** see Step 1
**Commit (code):** afd3d7e — "CTK-015 phase 3: volatile and restrict on C types, -fwrapv, tools/bench on mid"

### What I did
- types.ts: `CType` is the old union `& { volatile?: true; restrict?: true }`; `qualify(t, q)` returns an interned
  copy (a WeakMap per unqualified type, one slot per qualifier set), `unqual(t)` the original, `isVolatile(t)` looks
  through arrays. `compatible` unqualifies first (it compared `int`s by identity).
- sema: `baseType` qualifies with the specifier's qualifiers, a pointer declarator part with its own; a member of a
  volatile struct is volatile; `rval`, `convert`, assignments, `op=` and `++/--` give unqualified types (6.3.2.1p2,
  6.5.16p3); the bit-field promotion compares `unqual(t.type)`. `const` stays where it was (`Sym.readonly`).
- lower.ts: a volatile local or parameter lives in the frame (`inFrame`), so each access is a load or a store.
- `CompileOptions.wrapv` / CLI `-fwrapv` / `LowerOptions.wrapv` (no effect until facts exist).
- Real-world manifests get `flags` (the project's own build flags both compilers take; only `-fwrapv` is accepted);
  QuickJS's `-fwrapv` moved there from `refFlags`, so the clang reference keeps it and ctk-c gets it. tools/bench's
  native gcc/clang baselines keep the flags they were timed with.
- tools/bench kernels.ts/programs.ts: ctk-c builds are `.mid` files; `compileToSo` and `compileRv32Module` take them.
- CTK-008 `11-corpus.ts`: programs are `.mid` files; the interp/rv32emu children `readProgram`; native goes through
  `compileModule`.
- CTK-011 `40-csmith.ts`: one ctk-c build (`ctk.mid`, runs named `ctk-interp`, `ctk-native`, `ctk-rv32emu`; `--opts`
  and `--passes` are gone), a new verdict `ub` when a run's stderr has `UBError` (checked before the output is
  compared, since a UBError can come after some output), and `--run-interp` takes clang's `.wasm` (translated by
  apps/wasm's `compile`) or a `.mid`.

### Why
- Qualified types as interned copies keep every `t.k`/`t.kind` test and the singletons' identity working; the only
  identity comparisons on types were in `compatible` and the bit-field promotion.
- Volatile locals in the frame: C makes every access to a volatile object observable, and benchmarks use volatile
  locals precisely to keep loops; as SSA values phase 4's passes could delete them.

### What worked
- apps/c `node --test --test-concurrency=4 test/*.test.ts`: `tests 167, pass 167` before the new test, 168 after it
  (the new compile test checks `i32.load` ×3 and `i32.store` ×2 for `volatile int i = 0; i++; return i + *p;`, the
  restrict flag on the parameter's type, and that `int g(volatile int *); int g(int *)` still compiles).
- tools/bench `--test`: `tests 4, pass 4`.
- `40-csmith.ts --one a.c --engine interp|rv32emu|native` prints `s=90` on all three.

### What didn't work
- The first corpora run on uu failed in a second: `tools/uu/sync.sh mid3 bash tools/uu/gates.sh corpora` →
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@go-go-golems/ctk-mid' imported from
  /home/manuel/ctk-uu/mid3/apps/c/src/lower.ts`: a fresh copy has no node_modules until the `ci` stage runs. Rerun as
  `gates.sh ci corpora`.

### What I learned
- uu's `~/ctk-uu/mid3` is a new copy; every first run there needs the `ci` stage.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- `qualify` on arrays builds a new array type each time (array types were never interned); nothing compares them
  by identity.

### What should be done in the future
- The facts (`volatile` on accesses through volatile lvalues, `noalias` for restrict parameters, `nsw` unless wrapv)
  once 2a defines them.

### Code review instructions
- `apps/c/src/types.ts` (`qualify`, `unqual`, `compatible`), the sema diff (`git show afd3d7e -- apps/c/src/sema.ts`).

### Technical details
N/A
