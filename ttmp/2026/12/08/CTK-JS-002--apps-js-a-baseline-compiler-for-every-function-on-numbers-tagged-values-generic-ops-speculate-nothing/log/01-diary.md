---
Title: Diary
Ticket: CTK-JS-002
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T20:47:09.777786715-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## Step 1: the brief, the evidence, and the design written before code

I read the shared architecture (design-doc/01), the tjs and rtq handoff documents, CTK-038's diary Steps 10–14 and its
packages design, and the code of apps/js (speculate, tjs, checks, lower, tier, native, runtime, src/rtq, runtime/*.rtq,
the harness and the tests). An inventory of the corpus (scripts/01-inventory.ts) gave the evidence the design starts
from. The design document (design-doc/02) is written and committed before any code; one decision of design-doc/01 (the
abort import) changed and is recorded there.

### Prompt Context
**User prompt (verbatim):** "can we compile ign tough?", then "exactly, lower ign into mid and then generate native
code / wasm", then for the tickets: "ok, create the tickets and their design docs, and then send off agents to build
them (and have them keep diaries and all)." And: "we don't care about timing for any of this work, only once
significantly bigger packages start working".
**Brief (summary, from the coordinator):** build CTK-JS-002 alone in worktree js-040 on branch `ctk-js-002/baseline` (from
fdea7d4): design first (design-doc/02); the baseline on numbers (tagged values in tjs, generic ops lowered to rtq
builtins with cold slow paths, the speculate-nothing policy beside the int32 one, the calling convention, mixed
execution with the interpreter for numbers, booleans, undefined, null); engines mid's interpreter, Wasm, native x86-64
(AArch64 through the gate); tests against node and the ign interpreter, random-argument differential tests; done when
every function of every numbers-only corpus program compiles natively and to Wasm with node's output; report coverage
per policy before and after. Rules: AGENTS.md; no timing; gate `test --base fdea7d4` while working, `checkpoint` once at
the end; native engines only; own speculate/tjs/checks/lower/tier/native/src/rtq/runtime/*.rtq, a small separated change
in runtime.ts; diary; commit and push, no PR.
**Assistant interpretation:** A second speculation policy over tjs plus the runtime, module and boundary it needs.
**Inferred user intent:** The first step from "integer functions compile" to "ign compiles", with every layer CTK-JS-003
to CTK-JS-007 build on fixed now.

### What I did
- Baseline: `npm test` in apps/js on node 24.18.0: `ℹ tests 181 / ℹ pass 156 / ℹ fail 0 / ℹ skipped 25`, each mode.
- `scripts/01-inventory.ts`: the ign ops of each function of the 24 corpus programs, with the int32 ones marked.
- design-doc/02: problem, evidence (§2), principles, interfaces (tjs ops, `numberFunctions`, the builtins, the program
  module, three entries of the calling convention, aborts, the boundary, native mixed execution), invariants, tests,
  phases, done-when, the three new corpus programs, alternatives, open questions.
- design-doc/01 §3.4: a marked change note (abort through an exported global and a trap, not an import).

### Why
- **Two versions per function** (generic always, int32 in addition): a generic caller must be able to call any
  number-world callee with any number; one policy per function would leave int32-only callees unreachable.
- **Machine values at the boundary** (kind, f64 pairs, as rtq's probes): the native engine runs in another process and
  cannot have host values written into its heap; the same calls then serve all three engines.
- **Reset of the arena at every boundary entry**: in this ticket no heap value outlives a boundary call, so this is a
  sound memory manager until CTK-JS-003 compiles whole programs.
- **Abort as global + trap**: the native host links imports only against spectest (apps/wasm/src/native/host.c).

### What worked
- The inventory: seven programs are numbers-only outside their top level (sum, fib, gcd, nested, overflow, bailouts,
  coverage), all already int32; number-world functions elsewhere are in bits, logic, longjumps, conversions.

### What didn't work
- `node --conditions=ctk-source ../../$T/scripts/01-inventory.ts` first failed with `Error [ERR_MODULE_NOT_FOUND]:
  Cannot find module '…/js-040/ttmp/apps/js/src/index.ts'`: the ticket directory is six levels below the root, not
  five. Fixed the relative paths.

### What I learned
- TestTypeOf arrives in ign as `ref_eq(typeof x, str literal)`; TestReferenceEqual as `ref_eq`; JumpIfToBoolean… as
  `to_boolean` then `br`, and `br` tests truthiness (toolkit frag.ts: `c ? 0 : 1`).
- Oddballs keep their ToNumber at the HeapNumber's value offset (heap.ts), so ToNumber of either is one load.
- The native backends write data segments and exported globals into the module descriptor (backend x64/module.ts,
  shared by a64); the host has a `get` command for globals.

### What warrants a second pair of eyes
- design-doc/02 §4.5: the direct entry carries `closure` and `receiver` now, unused in this ticket, so CTK-JS-003 needs no
  signature change; the uniform entry is fixed in the document but not built here.

### What should be done in the future
- Phases 2–6 of design-doc/02 §7.

### Code review instructions
- design-doc/02 whole; design-doc/01 §3.4's note.

## Step 2: rtq — generic builtins on the number world, map tests, aborts

The runtime part came first, because everything compiled calls it. `runtime/generic.rtq` holds one builtin per generic
operation (ToNumber, ToBoolean, TypeofKind, GenericAdd … GenericStrictEqual, Float64Mod), each with a Smi case first
and a `deferred` slow path. Two pieces of rtq phase 3/4 came forward in their smallest form: map tests for classes with
a fixed map, and an abort that records its reason in a new exported global. Every builtin agreed with the host on all
three engines on the first run; planted faults showed the tests have teeth, and one of them first slipped through.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** design-doc/02 §7 phase 2.
**Inferred user intent:** the runtime compiled code calls, checked against the host before any compiled code uses it.
**Commit (code):** 6449846 — "apps/js rtq: generic builtins on the number world, map tests for fixed maps, aborts"

### What I did
- `src/rtq/heap.ts`: `CLASS_MAPS` (Map, HeapNumber, Oddball → their fixed maps).
- `src/rtq/check.ts`: `CaseTest` gains `{ map, smi }`; a case whose only match is a class with a fixed map, and no
  class extends it, is a map test (`smi`: the tag is tested first when a Smi can reach it). The phase-3 message stays
  for other classes, with "for classes without a fixed map" added.
- `src/rtq/lower.ts`: the map test (`Rt.hasMap`). `src/rtq/lib.ts`: `GLOBAL.abort`, `ABORT`, `ABORT_REASONS`,
  `Rt.abort`; `allocateRaw` records `heapExhausted` and its full block is cold; `RuntimeModule` takes a memory size
  (`{ pages, start }`), data segments and an export filter; `interpreterContext` writes the data and has the third
  global; `PAGE`.
- `src/rtq/externs.ts`: `Abort` (result `never`: the checker and the lowering already end a path at a `never` call),
  `SmiMod`, `ChangeInt32ToNumber`, `NumberToInt32`, `ChangeUint32ToFloat64`, `Float64ToBits`, `BitsToFloat64`,
  `Signed`/`Unsigned` (no-ops between int64 and uint64), `ChangeInt32ToInt64`, `ChangeUint32ToUint64`,
  `TruncateInt64ToInt32`.
- `runtime/generic.rtq` (the builtins; Float64Mod is musl's fmod on the bits).
- `test/rtq-harness.ts`: operands may be oddballs (the probe's flag is a kind: 0 number, 1 boxed, 2… oddballs),
  results may be `bool`; `GENERIC_SPECS`. `test/generic-builtins.test.ts`: every generic builtin against the host on
  mid's interpreter, Wasm and native, both taggings, the grid, random values and an fmod grid; the map test; an abort
  with its reason. `test/rtq-compiler.test.ts`: number.rtq's comparison filtered to its nine builtins; mistake 16 now
  uses a class without a fixed map.

### Why
- **Map tests only for fixed maps**: those are the classes that exist (heap.ts); a class with subclasses or a map of
  its own waits for phase 3's generated heap constants.
- **Abort as `never` extern**: the rtq language already ends a path at a `never` call, so the rtq source reads
  `case (HeapObject): Abort(2);` with no dummy value.

### What worked
- `npm run js -- rtq check`: `ok: base.rtq, generic.rtq, number.rtq: 4 classes, 34 builtins, 4 macros, 28 extern
  macros` on the first try.
- `node --conditions=ctk-source --test test/generic-builtins.test.ts`: all six engine × tagging runs passed at once.
- Planted `==` fault (`IsNullish(a) && a == b`): `WebAssembly, i32 tagging: GenericEqual(undefined, null): false, want
  true`.
- `node --conditions=ctk-source --test test/rtq*.test.ts`: `ℹ pass 50 / ℹ fail 0`.

### What didn't work
- Planted fmod fault (`mx << Unsigned(2 - ex)` in the subnormal normalization): **no test failed**. The grid's only
  subnormal is `Number.MIN_VALUE`, which never reaches the normalization (|x| ≤ |y| returns early). Added
  `FMOD_PAIRS` (subnormal dividends and divisors, results that come out subnormal, exact multiples); then
  `GenericModulus(3.5e-323, 1e-323): heapNumber 4e-323, want 5e-324`, and the second planted fault (the result's
  subnormal shift) `smi 0, want 5e-324`.
- `npx tsc`: `test/rtq-harness.ts(74,63): error TS2345: Argument of type 'number | Oddball' is not assignable to
  parameter of type 'number'.` — the operand's value widened; cast where only numbers reach.

### What I learned
- A clean first run proves little (CTK-038 Step 12 said the same); the fmod fault would have survived without the
  dedicated grid.

### What warrants a second pair of eyes
- `TypeofKind` and `IsNumber` abort on an unknown heap object rather than answering: right while only numbers and
  oddballs exist; CTK-JS-003/042 must extend them (strings, objects, functions), not inherit a wrong `false`.
- `Signed`/`Unsigned` are identity bindings: the checker's types are the only difference.

### Code review instructions
- `apps/js/runtime/generic.rtq`, `apps/js/src/rtq/check.ts` (`fixedMap`, the typeswitch), `apps/js/src/rtq/lib.ts`
  (globals, `abort`), `apps/js/test/generic-builtins.test.ts`.

## Step 3: tjs's generic ops and the speculate-nothing policy

`src/tjs.ts` gained the generic ops of design-doc/02 §4.1 with evals over host values; `src/speculate.ts` gained
`numberFunctions` (which functions are in the number world, to a fixed point) and `speculateGeneric` (the generic
versions). The first tjs printouts (fib, sawTwo, hash) read as the design said they would.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Commit (code):** in the commit of Step 5 (phases 3 to 5 were committed together).

### What I did
- tjs: `tagged_constant`, `oddball_constant`, `generic_binary {operator}`, `generic_unary`, `generic_compare`,
  `generic_to_boolean`, `generic_is`, `generic_typeof_is`, `bit_to_tagged`, `call_tagged`; `Abort`, `isNumberWorld`,
  `GENERIC_BINARY` (ign's BINARY without `exp`), `GENERIC_UNARY`, `GENERIC_IS`.
- speculate: `numberFunctions`, `speculateGeneric`; `typeof x === 'lit'` (ref_eq of typeof and str) fused into
  `generic_typeof_is`; a comparison's bit and its boolean both recorded, the boolean dropped by dce when unused.

### What didn't work
- `npx tsc`: `src/tjs.ts(224,5): error TS2322: Type '{ op: string; }' is not assignable to type 'undefined'.` — `op`
  is a reserved attribute name (toolkit types.ts `ReservedAttr`: an attribute becomes a field of the value). Renamed
  to `operator`, and design-doc/02 with it.

### What I learned
- `conversions.js` `kind` is refused for the right reason: it returns the strings it tests for.
- `logic.js` `powers` is the corpus's only `**` in a function of the number world.

### Code review instructions
- `apps/js/src/tjs.ts` (the `generic` fragment), `apps/js/src/speculate.ts` (from "the speculate-nothing policy").
- `npm run js -- tjs corpus/logic.listing --generic`.

## Step 4: one module per program — builtins, heap data, the versions, the boundary entries

`lowerProgram` builds one mid module per program with rtq's `RuntimeModule`: the builtins compiled from
runtime/*.rtq, the int32 versions (`f#int32`), the generic versions (`f`, the direct entry), a boundary entry each
(`f#entry`), the fixed objects and the program's HeapNumber constants as data, and the global `abort`. The first
smoke runs on mid's interpreter matched node on fib, hash (HeapNumber constant 2166136261), sawTwo and gcd(48.5, 18).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Commit (code):** in the commit of Step 5.

### What I did
- `src/lower.ts`: `defineTjs(m, tjs, name, pool)` lowers any tjs module into a RuntimeModule (block parameters and
  signatures by representation: tagged is i64); the generic ops become builtin calls (`BINARY_BUILTIN`, …), `is` tests
  word compares, `typeof` tests `TypeofKind` codes; `lowerTjs` (int32 alone, as before) is `defineTjs` into a fresh
  module; `lowerProgram`, `HEAP_PAGES` (256), `int32Name`, `entryName`, `CompiledProgram`, `ProgramFunction`.
- `src/boundary.ts`: `KIND`, `toBoundary`, `fromBoundary`, `defineEntry` (resets `top` and `abort`, makes the
  arguments from (kind, double) pairs, calls the direct entry with an undefined closure and receiver, returns the result
  as a pair; anything else aborts with reason 3).

### What didn't work
- `src/index.ts(15,43): error TS2300: Duplicate identifier 'Program'.` — program.ts (CTK-JS-001's side) already exports a
  `Program`; mine is `CompiledProgram`.
- A `sed` meant to add exports to index.ts matched nothing (quotes); the smoke script then failed with `SyntaxError:
  The requested module './src/index.ts' does not provide an export named 'fromBoundary'`. Edited with Python instead.
- Running smoke cases in a zsh `for a in "fib fib 20" …` loop: `ENOENT … 'corpus/bits hash 100.listing'` — zsh does not
  split words; ran them one by one.

### What I learned
- After `optimizeMid`, GenericDivide's Smi path is inlined into `half` (`GenericDivide.a_Smi2.i18`), the slow path
  stays a call: the cold-block design of CTK-038 working as intended.

### Code review instructions
- `apps/js/src/lower.ts` (`lowerProgram`, `defineTjs`, `lowerBody`), `apps/js/src/boundary.ts`.
- `npm run js -- mid corpus/doubles.listing half -O`.

## Step 5: engines, the interpreter boundary, three corpus programs, the tests

`tier.ts` runs a program's module on an engine (Wasm in this process, native through a persistent host, mid's
interpreter) and hands the interpreter one `CompiledCode` per function: the int32 version first, then the generic one.
`runtime.ts` changed in one place. Three corpus programs were captured with node 22.23.5. Every numbers-only program
prints node's output with every function but its top level compiled, on Wasm and natively; the differential tests
pass on every engine; planted faults in the lowering fail them.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Commit (code):** see the commit after this step.

### What I did
- `src/runtime.ts` (**the one change on CTK-JS-001's side, for the coordinator's merge**): `CompiledCode = (args) =>
  unknown`, `DECLINE`; `HostRuntime.compiled` is a `Map<string, CompiledCode>`; the closure passes the declared
  arguments (undefined for missing ones) and counts a call compiled unless the code returns `DECLINE`; the int32 test
  moved to tier.ts. Nothing else in the file changed.
- `src/tier.ts`: `engineFor(program, 'wasm' | 'native' | 'mid')`, `CompiledTrap` (with the abort reason),
  `compileProgram(module, { engine, optimize })` → `Tier` (`compiled`, `stats`, `maxInt32Bailouts` = 3, `close`).
- `src/native.ts`: `nativeInstance(module)`: the host on two FIFOs, `invoke(name, args, sig)`, `NativeTrap`,
  `NO_NATIVE`; instances closed at exit. design-doc/02 §4.8 records the change from a process per call.
- `src/cli.ts`: `run --compiled --engine`, `coverage`, `tjs --generic`, `mid` prints a function's versions, `call`
  takes JSON values and runs the tier on every engine.
- corpus: `doubles.js`, `mixed.js`, `oddballs.js` (+ .listing, .stdout) from `PATH=~/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH npm run corpus`;
  every other listing changed only in heap addresses and was restored (`diff` with `0x…` masked).
- tests: `test/generic.test.ts` (tjs against ign; mid unoptimized and optimized, Wasm, native against tjs; the
  numbers-only programs on Wasm and native; coverage pinned); `test/interpret.ts` and `test/reference.ts` (helpers
  moved out of interp.test.ts and tjs.test.ts; the reference's skip is a `SKIP` symbol, since `null` is a value now);
  `test/rng.ts` `numberWorldArgument`; interp.test.ts's tier tests rewritten for the int32 → generic order;
  lower.test.ts's native test on `nativeInstance`.
- `.gate.d/10-suites-packages.ts`: apps/js's count and `minutes`.
- README: the stages and commands.

### Why
- **int32 first, then generic, in tier.ts**: the runtime should not know about policies; it only needs "a result,
  DECLINE, or a trap".
- **The persistent host**: see design-doc/02 §4.8 (the host flushes after each command, so blocking FIFO reads work).

### What worked
- `npm run js -- run corpus/<p>.listing --compiled --stats --check` (Wasm) and `--engine native`: "same output as node"
  for doubles, mixed, oddballs, sum, fib, bailouts; e.g. oddballs: `interpreted calls: main 1; compiled calls: 76;
  bailouts to the interpreter: 0`, `wasm: int32 calls 6, generic calls 70, int32 bailouts to the generic version
  quotient 3, declined 0`.
- `npm run js -- call corpus/gcd.listing gcd 48.5 18`: 0.5 on the ign interpreter, mid, Wasm and native x64.
- `CTK_JS_COVERAGE=1 node --conditions=ctk-source --test test/generic.test.ts`: `tjs against ign: 88 generic
  versions, 7297 inputs`, `ℹ pass 9 / ℹ fail 0` (before the restructuring below).
- Planted lowering faults: `le` lowered to GenericLessThan → `doubles.js mean(true) on WebAssembly: 0, tjs 0.25`;
  `typeof … === 'object'` without null's code → `oddballs.js kind(null) on native code: 6, tjs 4`, and the program
  test failed on oddballs.js.
- `npm test`: `ℹ tests 210 / ℹ pass 182 / ℹ fail 0 / ℹ skipped 28`, each mode.

### What didn't work
- First corpus capture: mixed.js and oddballs.js tops were not translated: `not translated: main @376: LdaConstant [13]:
  the constant is a number that is not integral (V8 prints six digits)`. V8's parser folds `0 / 0` into a NaN
  constant. They call `quotient(0, 0)` now.
- The tjs-against-ign test first threw `'too big: 3'`: the reference ran throw.js's top level, which throws by design;
  the reference now ignores the top level's exception (the closures exist by then).
- First full `npm test`: `65 !== 34` in tjs.test.ts's random test (the number of integer functions; the three new
  programs add 31). Pinned at 65 with a note.
- Importing `interpret` from interp.test.ts into generic.test.ts ran all of interp.test.ts's tests again in that file;
  moved the helper to test/interpret.ts.
- The checks-on mode of `npm test` went from 33 s (baseline, `ℹ duration_ms 32801`) to 211 s. Not a timing measurement
  (the user asked for none), but gate cost on shared hosts: every program module carried all 34 builtins through
  `optimizeMid`, the runtime's rtq was parsed and checked for each program, and the engine tests lowered and optimized
  each program once per engine. Fixed: `removeDeadFunctions` (mid) after `finish`, the checked runtime cached, one
  lowering and one optimization per program shared by the engines.

### What warrants a second pair of eyes
- runtime.ts's change (above), for the merge with CTK-JS-001.
- `nativeInstance` relies on apps/wasm's host flushing after each answer (host.c's main loop: `fflush(stdout)`).
- The arena reset at each boundary entry (boundary.ts) is sound only while no heap value outlives a boundary call.

### Code review instructions
- `apps/js/src/tier.ts`, `apps/js/src/native.ts`, `apps/js/src/runtime.ts` (the `compiled` path), `apps/js/test/generic.test.ts`.
- `npm run js -- run corpus/oddballs.listing --compiled --engine native --stats --check`.
- After the fix: `npm test`: `ℹ tests 207 / ℹ pass 179 / ℹ fail 0 / ℹ skipped 28` in each mode (three engine tests
  became two), the checks-on mode `ℹ duration_ms 90188`. The gate's expectation is 179.

## Step 6: what CTK-JS-003 and CTK-JS-005 ask of the calling convention

While the first gate request ran, the coordinator relayed three requests from the finished designs of CTK-JS-003 and
CTK-JS-005. All three are accepted and written into design-doc/02 as a new §4.9 before any code; only the third
changes code (an option), since this ticket builds neither the uniform entry nor a collector.

### Prompt Context
**Coordinator's message (verbatim):** "Coordinator note for CTK-JS-002: the designs of CTK-JS-003 to CTK-JS-007 are finished
(branch ctk-js/plan, `git show ctk-js/plan:ttmp/2026/12/08/CTK-JS-003--…/design-doc/01-…`, likewise CTK-JS-005). They ask
three things of your calling convention and policies; please take them into your design document (design first)
unless you find a reason not to, and record the decision either way:
1. CTK-JS-005 (a copying collector, Cheney, precise roots on a root stack of tagged words kept by a new precise mode of
mid's gcroots): the uniform call's argument area must live on that root stack (or be a region the collector scans),
because a callee may read its arguments after a collection moves objects. No raw pointer may stay live across an
allocation.
2. CTK-JS-003 (exceptions as a returned `exception` sentinel with the value in a `pending_exception` global, not mid's
exn ops, since the mid→Wasm emitter has no exn emission): the uniform signature must return a tagged value, so that
the sentinel can pass through every call.
3. CTK-JS-003 (whole programs compiled, no interpreter beside them): a function compiled under the int32 policy needs a
bailout target that is not the interpreter — falling back to its own generic compiled version — or else compile
everything generically in whole-program mode. Leave a clean hook for that.
These are not timing questions; no timing still holds."
**Assistant interpretation:** record decisions in design-doc/02 first; change code only where a hook is needed.

### What I did
- Read CTK-JS-003 design-doc/01 §2 (what it assumes from CTK-JS-002), §5.1 (globals), §5.6.4, §5.7.1, §12 (its proposed
  changes, number 3 being the bailout target) and CTK-JS-005 design-doc/01 §5.3 (root stack, "Arguments") on
  `ctk-js/plan`.
- design-doc/02: §4.9 with the three decisions, their alternatives and the invariant "no raw address into the
  movable heap is live across a call that may allocate"; §4.5 item 2's "caller's mid frame (`stack.slot`)" struck
  and pointed at §4.9; two open questions (int32 versions in whole programs; the globals' numbering).
- `lowerProgram(module, { int32: false })` and `compileProgram(…, { int32 })`: generic versions only.
  `test/generic.test.ts`: the ten numbers-only programs run on Wasm with int32 versions off, with node's output, no
  `#int32` function in the module, no int32 call, no bailout.

### Why
- Decision 1: `argv` pointing into the root stack (which never moves) keeps the uniform entry's signature; a frame
  slot would need a frame walk the rtq collector cannot do.
- Decision 2 needed nothing: both the uniform and direct entries already return `tagged`.
- Decision 3: generic-only is the hook that works today with no new lowering; the int32 → generic bail block
  (CTK-JS-003's proposal) needs int32 versions to return tagged and is sound only before the first effect; recorded as
  the path when int32 versions earn their place.

### What warrants a second pair of eyes
- **The globals conflict**: this ticket put `abort` at global 2; CTK-JS-003 §5.1 puts `pending_exception` at 2 and
  `gc_interval` at 3, CTK-JS-005 `root_sp` and its limit at 4 and 5. All uses go through `GLOBAL` in
  `apps/js/src/rtq/lib.ts`, so it is one table to renumber when CTK-JS-003 lands; recorded as an open question.

### Code review instructions
- design-doc/02 §4.9; `apps/js/src/lower.ts` (`LowerOptions.int32`), `apps/js/test/generic.test.ts` (the new test).

### What worked
- `npm run gate -- test --base fdea7d4` on 4c6c61e (before this step): **r1769 PASS** after 4:30, 16 items (6 run, 10
  already proven): `test/apps/js @x64 uu checks-off 179 (28 skipped), checks-on 179 (28 skipped)`, the same on
  `@arm64 bling`, and the 14 typechecks. (My client's `timeout 120` cut its wait; `npm run gate -- wait r1769` gave
  the verdict.)
- After this step: `npm test` in apps/js: `ℹ tests 208 / ℹ pass 180 / ℹ fail 0 / ℹ skipped 28`, each mode. The
  gate's expectation is 180.

## Step 7: coverage before and after

The coverage report is `scripts/02-coverage.ts` (run from apps/js: `node --conditions=ctk-source
../../ttmp/2026/12/08/CTK-JS-002--*/scripts/02-coverage.ts`). Before this ticket, the int32 policy compiled 34 of the
141 functions of the 25 programs the corpus had (tjs.test.ts's random test pinned 34), and nothing else. After it, on
those same 25 programs, 34 have an int32 version and 46 a generic one (12 more functions compiled, all from bits,
conversions, logic, longjumps and nullish); with doubles.js, mixed.js and oddballs.js, 186 functions: 65 int32, 88
generic, 98 refused. Every function but the top level of the ten numbers-only programs (bailouts, coverage, doubles,
fib, gcd, mixed, nested, oddballs, overflow, sum) is compiled, which is the done-when; `main` of each is refused
(it makes closures), and runs on the interpreter.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("Report coverage: … before and after").

### What worked
`node --conditions=ctk-source ../../$T/scripts/02-coverage.ts` (output kept as below):

| program | functions | int32 | generic | refused |
|---|---:|---:|---:|---:|
| arrays.js | 5 | 0 | 0 | 5 |
| bailouts.js | 3 | 2 | 2 | 1 |
| bits.js | 5 | 2 | 3 | 2 |
| closures.js | 5 | 0 | 0 | 5 |
| construct.js | 6 | 2 | 2 | 4 |
| conversions.js | 11 | 0 | 3 | 8 |
| counter.js | 3 | 0 | 0 | 3 |
| coverage.js | 3 | 2 | 2 | 1 |
| doubles.js | 12 | 10 | 11 | 1 |
| fib.js | 2 | 1 | 1 | 1 |
| forin.js | 4 | 0 | 0 | 4 |
| gcd.js | 3 | 2 | 2 | 1 |
| literals.js | 11 | 0 | 0 | 11 |
| logic.js | 11 | 5 | 8 | 3 |
| longjumps.js | 12 | 6 | 10 | 2 |
| machine.js | 6 | 0 | 0 | 6 |
| mixed.js | 13 | 12 | 12 | 1 |
| nested.js | 4 | 3 | 3 | 1 |
| nullish.js | 5 | 0 | 1 | 4 |
| objects.js | 3 | 0 | 0 | 3 |
| oddballs.js | 20 | 9 | 19 | 1 |
| overflow.js | 9 | 8 | 8 | 1 |
| shapes.js | 8 | 0 | 0 | 8 |
| strict.js | 7 | 0 | 0 | 7 |
| strings.js | 4 | 0 | 0 | 4 |
| sum.js | 2 | 1 | 1 | 1 |
| text.js | 7 | 0 | 0 | 7 |
| throw.js | 2 | 0 | 0 | 2 |
| **all** | 186 | 65 | 88 | 98 |

| refused because | functions |
|---|---:|
| closure is outside the number world | 25 |
| a string (strings: CTK-JS-003) | 16 |
| new_array is outside the number world | 8 |
| get_named is outside the number world | 7 |
| new_object is outside the number world | 7 |
| ctx_new is outside the number world | 6 |
| uses `this` | 6 |
| reads its arguments (a rest parameter or `arguments`) | 4 |
| reads a variable of an outer function (contexts: CTK-JS-003) | 3 |
| array_from is outside the number world | 3 |
| global_get is outside the number world | 2 |
| clone_object is outside the number world | 2 |
| delete is outside the number world | 2 |
| get_keyed is outside the number world | 1 |
| has is outside the number world | 1 |
| to_string is outside the number world | 1 |
| to_object is outside the number world | 1 |
| regexp is outside the number world | 1 |
| ** (V8's pow is not ported yet: CTK-JS-006) | 1 |
| calls a function which is not in the number world | 1 |

### What I learned
- The largest refusal is `closure` (25): every top level, and functions that make closures; then strings (16), then
  objects and arrays. CTK-JS-003 (closures, strings) and CTK-JS-004 (objects, arrays) remove most of them.

## Step 8: the checkpoint

`npm run gate -- checkpoint --base fdea7d4` on 38c511d (tree 04a271e2989fd2db), native engines only: **r1801 PASS**
after 4:38, 17 items (3 run, 14 already proven). apps/js: `checks-off 180 (28 skipped), checks-on 180 (28 skipped)`
on uu (x64) and on bling (arm64); every other workspace's tests passed (toolkit 52, mid 67, backend 13, apps/c 223,
apps/wasm 272 on x64 and 274 on arm64, tools/gate 211, …). The client printed `gate: the connection closed` after
submitting; `npm run gate -- wait r1801` gave the verdict. Earlier: r1769 (`test`, on 4c6c61e) PASS.

Commits of the ticket: e934e08 (design), 6449846 (rtq), 4c6c61e (the baseline), 96d1870 (§4.9 and generic-only
mode), 38c511d (coverage, tasks, changelog), and this diary entry.

## Step 9: Review of PR #40: a function with no return (the coordinator)

PR #40 opened (2026-12-08, stacked on #39); Codex's review raised one finding: `resultRep` in `apps/js/src/lower.ts`
chose a function's result representation from its `ret` values, so a generic function with none (one that loops
forever, or, once CTK-JS-003 compiles `throw`, one that always throws) was declared as returning i32, while its
boundary entry passes the result on as a tagged i64.

### What I did
- Reproduced it: `function spin(x) { for (;;) { x = x + 1; } }`, compiled by node only when asked
  (`%PrepareFunctionForOptimization(spin)`, the capture runs with `--allow-natives-syntax`); lowered, `spin` had 0
  `ret` values and the mid signature `"results":["i32"]`. With mid's optimizer (the default) the module instantiated:
  the inliner put spin's loop into `spin#entry` and the ill-typed rest became unreachable. With `optimize: false`:
  `WebAssembly.Module(): Compiling function #9:"spin#entry" failed: i64.and[0] expected type i64, found local.tee of
  type i32 @+1175`.
- Fixed it at the source of the decision: each policy records its result representation in `fn.meta.result` beside
  `fn.meta.reps` (`int32` for the integer policy, `tagged` for speculate-nothing), and `resultRep` reads it (an error if
  missing) instead of inferring it. New test in `test/generic.test.ts` (capturing, skipped without node 22): spin's
  signature returns the tagged type, and the unoptimized module instantiates and runs `scale`. Without the fix it fails
  (`actual: [ 'i32' ], expected: [ 'i64' ]`).

## Step 10: The gate's scenarios on a frozen configuration (the coordinator, 2026-12-09)

CTK-JS-005's collector stress suite (`stress/js-gc`) made two of tools/gate's scheduler scenarios fail: merge-day ("four
of five pull requests earlier under gated" held for three) and no-class-starves (the campaign's first batch at 38:53, not
between 30 and 37 minutes; 250 seeds, not 500). Neither was about the scheduler: the scenarios built their workloads from
the live `.gate.d/`, and apps/js's suites, which apps/c and mid changes now reach (apps/js runs its whole programs through
apps/c's WASI runners), made the simulated requests longer. The user first: "just delete that test" (merge-day); then,
on the explanation that these are the scheduler's tests, not gates compiler work should pass: "go ahead, do it, PR";
and "does that mean we can restore merge-day config?" — yes: on a frozen configuration it holds again, so it stays.

### What I did
- `tools/gate/sim/freeze-config.ts` writes `sim/config.json`: the loaded configuration of main at ba858da (123 suites,
  7 events, 3 hosts, 15 workspaces with their dependencies; `origin` as entries, without `root`). `sim/model.ts` reads it
  in place of `loadConfig` on the live repository. The configuration's own tests (test/repo.ts's live `CONFIG`:
  plan.test.ts, same-plans.test.ts, the catalogue's) still read `.gate.d/` live.
- `docs/scheduler.md` says so. No npm script for the freeze: `tools/gate/package.json` counts as gate code
  (src/code.ts skips only node_modules, out, test, docs, examples, sim and Markdown), and `pr` refuses a change to it
  while the server runs other code.

### What worked
- `npm test -w tools/gate`: 258 pass.
- With CTK-JS-005's `.gate.d/37-suites-js-gc.ts` copied in (the live configuration then has 124 suites, `stress/js-gc`
  among them): `node --test test/scenarios.test.ts` — 29 pass, 0 fail, merge-day and no-class-starves included.

### PR #45's review (the coordinator, 2026-12-09)
Codex: `test/catalogue.test.ts` still compared the simulation's catalogue (`CAT`, now the frozen configuration's) with
`catalogue()` (the live `.gate.d/`'s), so a branch that adds a suite still failed tools/gate's tests. The report agent
for #44/#45 confirmed it (127 !== 128 with CTK-JS-005's `.gate.d/37-suites-js-gc.ts` added). My check before opening
#45 ran only `test/scenarios.test.ts` with the suite added, not the whole suite; that is how it slipped through.
The test now compares `CAT` with `catalogueOf(CONFIG)` of `sim/model.ts` (the snapshot).

With `.gate.d/37-suites-js-gc.ts` copied in, `npm test -w tools/gate`: 247 pass, 11 fail. All 11 are the
live configuration's own tests, which should see a new suite (the planner's recorded pull requests #21–#27,
`same-plans`'s "the differences the move meant", config-api §11's list of loaded scripts); the branch that adds the
suite updates them, as CTK-JS-003 did for the ladder. catalogue.test.ts and scenarios.test.ts pass (35). Without the
file: 258 pass.
