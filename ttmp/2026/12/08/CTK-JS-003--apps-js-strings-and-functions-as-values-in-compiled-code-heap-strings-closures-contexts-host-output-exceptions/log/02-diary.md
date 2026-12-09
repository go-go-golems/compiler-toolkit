---
Title: Diary
Ticket: CTK-JS-003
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
LastUpdated: 2026-12-08T21:33:37.675275833-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-003 (design-doc/01 is the contract; log/01-diary-design.md is how it was designed).
Steps are chronological.

## Step 1: The brief, the reading, and the plan of the build

I read the brief, AGENTS.md, apps/js/README.md, this ticket's design-doc/01 in full, CTK-JS-002's design-doc/02 (the
calling convention, §4.4 to §4.9) and its diary, CTK-JS-005's root stack (§5.3), the rtq handoff document's phases, and
the code the design builds on: `src/rtq/{heap,lib,check,lower,types,ast,externs}.ts`, `runtime/*.rtq`, `src/{lower,
tjs,speculate,runtime,tier,ir}.ts`, apps/c's WASI runners (`src/run/{interp,native,wasi-host}.ts`) and mid's
`call_indirect`, imports and `removeDeadFunctions`. No code was written in this step.

### Prompt Context
**User prompt (verbatim, 2026-12-08, as the coordinator's brief quotes it):** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", then for the tickets: "ok, create the tickets and their design
docs, and then send off agents to build them (and have them keep diaries and all)." And: "we don't care about timing for
any of this work, only once significantly bigger packages start working".

**The coordinator's brief (summary, not verbatim):** build CTK-JS-003 alone in worktree js-041, branch
`ctk-js-003/strings-functions` (CTK-JS-002's b83eb66 with the CTK-JS-003..045 designs merged at acf9d63; gate base acf9d63);
follow design-doc/01 as the contract (changes written into it first, shared ones also into CTK-JS-002 design-doc/01);
renumber the globals through `GLOBAL` once (`pending_exception` 2, `gc_interval` 3, CTK-JS-005's 4 and 5, `abort` moved);
do strings, number to string, functions as values, contexts, the uniform call (argv on the root stack), WASI output and
whole programs first; build the compiled side of exceptions against a small separated interface for ign's handler
regions and test it with `throw` without try; do not implement handler tables in the translator (CTK-JS-001's area:
capture, listing, program, decode, translate, runtime.ts, ir.ts); avoid depending on non-integral constants; keep
apps/c changes minimal and tested. Done when the 12 corpus programs plus 4 new ones print node's output on mid's
interpreter, Wasm, native x86-64 and AArch64 through the gate. Gates: own tests, `npm run gate -- test --base acf9d63`,
once at the end `checkpoint`; native engines only; no timing at all; diary; commit, push, no PR; report coverage before
and after, gate ids, commits, what remains for try/catch, open questions, the interfaces CTK-JS-004 builds on.

**Assistant interpretation:** the whole of design-doc/01 phases A to G, with exceptions' compiled side built against
CTK-JS-001's (known, not merged) ign form, and try/catch connected when CTK-JS-001 lands.
**Inferred user intent:** compiled programs with no JavaScript engine in the process, as the next step toward compiling
real packages.

### What I did
- Read the documents and code listed above.
- Looked (read-only) at CTK-JS-001's branch `origin/ctk-js-001/packages` to learn the ign form of handlers it chose, so that
  the compiled side matches it: an op inside a try carries the attribute `eh` and is followed by the terminator
  `catch_branch` with edges `[handler, continuation]`; `caught` takes the pending exception at the handler; `raise v`
  is a throw inside a try; `swap_message` is SetPendingMessage. This is the design's preferred form (§5.7.3, "ign itself
  ends the block after such an op with a terminator that has two successors"), so no side-table conversion is needed.
- Baseline `npm test` in apps/js started (result recorded in Step 2).

### What I learned
- rtq phase 3 (classes with maps, field stores, indexed fields, `new`, casts) is not built: CTK-JS-002 brought forward
  only map tests for fixed maps and `Abort`. Phase A of design-doc/01 therefore includes rtq phase 3.
- The existing native engine of apps/js (apps/wasm's spec host) links imports only against spectest; whole programs
  with WASI imports run on apps/c's `ctkc-wasi` host instead (`buildWasiHost`, `compileNative`, `runNative`), which
  apps/c does not export yet (only `./wasi-host` is).
- mid's `removeDeadFunctions` keeps every function named by an element segment, so the function table keeps its
  entries alive and table indices (the SFI's `code`) are stable.
- `logic.js` uses `**` (`powers`), which CTK-JS-002 refused because V8's pow (fdlibm's) is not ported; it is in this
  ticket's done-when, so fdlibm's `pow` must be ported here (moved forward from CTK-JS-006).

### What should be done in the future
- The build plan (Step 2 onward): rtq phase 3 and the heap; the image; functions, contexts and the uniform call; WASI
  output and whole programs (first gate: the number programs); strings; number and string conversions; dictionary
  objects and the library; exceptions; the new corpus programs.

## Step 2: Two merges of CTK-JS-001, the rename to CTK-JS-…, and rtq phase 3 (classes, the throws effect)

The coordinator asked twice for CTK-JS-001 (then CTK-039) to be merged, and once for the tickets to be renamed; both
were done at clean points. Between them, phase A of the design was built: rtq phase 3 (instance types with contiguous
subclass ranges, indexed fields, `new`, field and element stores, `UnsafeCast`/`Cast`/`Is`, the `throws` effect and
`try … catch`), the roots, the renumbered globals, the image, the string core and dictionary objects in rtq.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Coordinator's messages (summaries):** (1) CTK-039 is finished (f952e03, checkpoint r1807): merge it, resolve
conflicts, record the merge; try/catch is then this ticket's to connect (ign's form: `eh` ops ending their block with
`catch_branch handler, continuation`, `caught`, `raise` then `jump`, `throw`, `swap_message`). (2) The tickets are
renamed (the user, 2026-12-08: "call yours CTK-JS-XXX to differentiate"): CTK-039 → CTK-JS-001, CTK-040 → CTK-JS-002,
CTK-041 → CTK-JS-003 (this ticket), CTK-042 → CTK-JS-004, CTK-043 → CTK-JS-005, CTK-044 → CTK-JS-006, CTK-045 →
CTK-JS-007; commit, run the rename script, rename the branch to `ctk-js-003/strings-functions`, push with an explicit
refspec, merge `origin/ctk-js-001/packages`.
**Commits:** 9372932 (merge of ctk-039/packages), dec0449 (rtq phase 3), 9574136 (WIP), a533a29
(rename), 5165e29 (merge of ctk-js-001/packages), 4b99dd9 (string tests, native directory).

### What I did
- First merge: conflicts in apps/js/src/index.ts (both export lists kept), test/interp.test.ts (CTK-JS-002 had moved
  `interpret` to test/interpret.ts; it now takes `{ int32, source }`), .gate.d (apps/js expects 222, fetches node
  22.23.5). The coverage test counts CTK-JS-001's two new corpus programs: 203 functions, 65 int32, 88 generic.
- Rename: the coordinator's script (`03-rename-to-ctk-js.py .`): 7 directories moved, 71 files edited; branch renamed
  and pushed to `origin/ctk-js-003/strings-functions` (the old name had never been pushed, so nothing to delete).
  Second merge: only ticket `tasks.md`/`changelog.md` files conflicted (both sides added them at the new paths); I kept
  the longer side of each, and dropped the old paths.
- rtq: `types.ts` (uint8, uint16 as field types; indexed layouts; instance-type ranges), `ast.ts`/`syntax.ts` (`@abstract`,
  string constants, `new C{…}`, `s.chars[i]`, assignment to fields and elements, `catch (e: T) {…}`), `check.ts`
  (numbering in preorder, range tests, stores, `new` (every field given, the root map unless `map:` is given),
  intrinsics, the `throws` fixpoint), `lower.ts` (the same, and propagation: after a call of a throwing callee, a
  tagged result is compared with the `exception` root, any other result tests `pending_exception`; a builtin propagates
  by returning the sentinel, or 0 for a machine result).
- `heap.ts`: the roots at fixed addresses (18 maps in 32-byte slots from 16, then 6 oddballs, the empty string and fixed
  array; host space moved from 1024 to 2048); their contents from the classes (`classes.ts`).
- `lib.ts`: `GLOBAL` = top 0, limit 1, pending_exception 2, gc_interval 3, root_sp 4, root_limit 5, abort 6 (moved from
  2); imports, the function table and its element segment, a growable memory (`allocate` grows by at least 1 MiB).
- `image.ts`, `builtins.ts` (the built-in table), `runtime/strings.rtq`, `runtime/objects.rtq`.

### What worked
- `npm run js -- rtq check`: `ok: base.rtq, generic.rtq, number.rtq, objects.rtq, strings.rtq: 23 classes, 64
  builtins, 30 macros, 51 extern macros` the first time the two new files were checked.
- `node --conditions=ctk-source --test test/strings-builtins.test.ts`: `ℹ pass 10 / ℹ fail 0` (interpreter and Wasm:
  StringAdd with cons strings and a 1000-deep rope, SubString's narrowing, the hash against classes.ts's, StringEqual,
  StringCompare, Internalize against the image's table).
- After both merges: `npm test` checks-off `ℹ tests 237 / ℹ pass 237`.

### What didn't work
- `git merge` with a dirty tree would have failed; I stashed, merged, popped.
- Typeswitch tests on CTK-JS-002's map-test messages broke by design (a class without a fixed map is now a range test);
  the two tests now check the range test and the new "more than one test" message.
- rtq lowering of a string constant in a module without an image (the probes): first an abort followed by code in a
  block with no predecessors, which `verify-ssa` rejected (`GetProperty: 20 problems … does not dominate it`); now a
  branch on a constant to a cold abort block, so the code after it stays reachable.
- `test/rtq-classes.test.ts` first failed with `Throw is declared twice` (the test declared an extern the runtime now
  declares).
- checks-on `npm test`: `Error: the host did not load the module: error module ABI version 3, runtime 4` in the two
  native tests of generic.test.ts. Cause: `nativeInstance` built the runtime in the shared `/tmp/ctk-js-native`, which a
  worktree of a newer revision rebuilt. Fixed: one directory per checkout (`NATIVE_DIR`, a hash of the source path);
  `TK_CHECKS=1 node --test test/generic.test.ts` then `ℹ pass 7`.

### What I learned
- CTK-JS-001's corpus already has an `exceptions.js` (with arrays, `JSON.stringify`, `instanceof`): the design's array-free
  exceptions program needs another name (`trycatch.js`), recorded in the design.

### What warrants a second pair of eyes
- `withoutImage`: modules without an image (the probes, CTK-JS-002's mixed mode) lower string constants to a trap.
- The `throws` inference is conservative: a call inside an rtq `try … catch` still makes its caller `throws`.

## Step 3: The image, the string core, dictionary objects, the built-ins, and calls of function values

Phases B, F and G of the design, up to what a whole program needs: the image (src/image.ts: roots, internalized strings
with their hash fields, the string table, dictionaries, maps, shared function infos, function objects, contexts), the
built-in table (src/builtins.ts: the global object, console, Object/Function/String/Number/Boolean and the error
constructors with their prototypes), the string core (runtime/strings.rtq), dictionary-mode objects
(runtime/objects.rtq), the value conversions that may run JavaScript (runtime/values.rtq: CallFunction, ToPrimitive,
ToString, Typeof), console.log with node's format rules and the built-in methods (runtime/builtins.rtq,
runtime/strmethods.rtq), and the uniform call with the root stack (lib.ts `callJS`, `argument`).

### Prompt Context
**User prompt (verbatim):** see Step 1. **Coordinator's notes (summaries):** CTK-JS-005 and CTK-JS-006 build on this
branch: push at clean points; say where the heap is allocated outside rtq's allocation path; keep case mapping in one
table CTK-JS-006 can use. `npm run gate -- affected` does not exist: `test` while working, `checkpoint` at the end.
**Commits:** 4b99dd9, 9a…(see `git log`), 35f5a8e, 011c921 and the ones before them on the branch.

### What I did
- A number-conversion helper agent got design §5.4 (Ryu, Eisel-Lemire with Go's fallback, parseInt/parseFloat) and
  V8's pow, in its own worktree (`js-041-num`, branch `ctk-js-003/numbers`), with its own diary
  (log/03-diary-numbers.md). Until it landed, runtime/temporary-numbers.rtq held integer-only stand-ins.
- runtime/generic.rtq: strings and objects in the generic operations (`+` concatenates after ToPrimitive, comparisons
  of two strings by code units, `==` across kinds, ToBoolean of strings and objects, TypeofKind 5 function and 6
  string), and `GenericExponentiate`.
- lib.ts: `typeIndex` shared by `finish` and `call_indirect`; `reserveRoots`/`releaseRoots`, `callWithArguments`,
  `callJS`, `argument`; externs `CallCode` (call_indirect; an abort in a module without an image), `GetArgument`,
  `FdWrite`, `ByteArrayStart`, the function maps.

### What worked
- `node --conditions=ctk-source --test test/strings-builtins.test.ts`: `ℹ pass 10`.
- The built-in table is made lazily: the first image object any builtin names installs all of them.

### What didn't work
- After merging origin/main: 25 failures in checks-off, all `CompileError: WebAssembly.Module(): Compiling function
  #24:"CallFunction" failed: table index 0 exceeds number of tables (0)`: CTK-JS-002's mixed-mode modules lower the
  whole runtime, CallFunction included, and have no table. `CallCode` now lowers to an abort without an image.
- `npm run js -- rtq check` → `builtins.rtq:426:1: extern macro Float64Floor has no binding in externs.ts`, then
  `builtins.rtq:172:33: unknown macro or builtin ParseInt` (stand-ins added until the helper's work merged).

### Where the heap is allocated outside rtq's allocation path (for CTK-JS-005)
- Nowhere at run time: every run-time object comes from rtq's `new` (Rt.allocate). The image (src/image.ts) is made at
  build time and is static data; the root stack is a region of its own between the image and the heap (globals 4, 5),
  holding only tagged argument words during a call. Two in-place stores of note: `Flatten` overwrites a cons string's
  `first`/`second` (a store into an existing object), and `DictionaryAdd` replaces `properties` on image objects (the
  global object, `err.name = …` on an error): the image is mutable.

## Step 4: Whole programs: whole.ts, engines.ts, exceptions, the new corpus programs, the ladder's columns

A whole program is one mid module: every function through tjs (speculate-nothing) with the uniform signature, the rtq
runtime, the image, the function table, and `_start`. It runs as a WASI command on apps/c's runners: mid's interpreter
(`runWasi`), node's WebAssembly (`wasiHost` + `jsImports`), and native code (`compileNative`, `ctkc-wasi`).

### What I did
- src/whole.ts (`speculateWhole`, `compileWhole`, the lowering with the exception guards), src/engines.ts
  (`runWhole`), tjs ops of design §13 change 4, CLI `run --whole`, test/whole.test.ts, the ladder's columns.
- try/catch connected to CTK-JS-001's form: `catch_branch` blocks, `caught` → take_exception, `raise`, `throw`,
  `switch` (finally), `swap_message`.
- Four corpus programs, captured with node 22.23.5: trycatch.js, numtext.js, strmethods.js, format.js; the 30
  listings whose only change was heap addresses restored (`git checkout`).

### What worked
- The first run: fib on mid's interpreter (`ok`), then 11 of the 12 existing done-when programs on all three engines
  at once (logic.js waited for pow).
- trycatch.js (throw across functions, rethrow, the six finally shapes, catch contexts in closures, runtime errors
  caught with their messages, an uncaught throw at the end) and strmethods.js printed node's output on mid, Wasm and
  native at the first run after `Object` was added to the global object.
- After merging `ctk-js-003/numbers` (NumberToString by Ryu, Float64Pow): logic.js on every engine.
- Ladder, all seven rungs: interp `pass`; compiled columns fail with the ops, e.g. `semver: not compiled whole: 14 of
  58 functions refused (instance_of 7, regexp 5, array_literal 2)`, `acorn: 21 of 130 (new_array 8, array_literal 6,
  regexp 5, to_object 1, instance_of 1)`.

### What didn't work
- `TypeError: catch_branch takes 0 args, got 1`: edge arguments count as a terminator's operands in the toolkit; tjs's
  `throw` and `catch_branch` take `'*'`.
- logic.js: `wasm trap: unreachable` with nothing on stderr: rtq's `Abort` extern did not report (only rt.abort did);
  both call `ReportAbort` now.
- The ign interpreter test of trycatch.js: `verify-ssa: returning: 1 problem / jump (jump) in b11 uses %7, which does
  not dominate it`: `try { return 'from try' } finally {…}` has nothing that can throw in its range, so the handler
  block b11 has no predecessor. translate.ts now removes blocks unreachable from the entry (a CTK-JS-001 file; a
  three-line fix, recorded here).
- format.js on the interpreter: `[Function (anonymous)]` for `const anonymous = function () {}`: a never-compiled
  function is named `anonymous (never compiled)` by the translator, and runtime.ts maps `anonymous` to ''. Renamed
  the variable in format.js (design §13 change 15); the front-end bug is an open question.
- The generic tests failed with `TypeError: ref.get(...) is not a function`: test/reference.ts imported without the
  source, so format.js's top level (a non-integral constant) was not translated. Every test now imports with the
  source; coverage counts: 240 functions, 65 int32, 90 generic (was 203/65/88 before the four programs).
- Node prints a function under `%s` by its source text, and `x is not a function` with the callee's source text:
  neither is reproducible (open questions 3 and 8); format.js and trycatch.js avoid them. Node uppercases `ß` to `SS`
  and maps accented Greek: strmethods.js avoids them (§13 change 13).

### What warrants a second pair of eyes
- The exception guard of an op inside a `catch_branch` block goes to the handler edge with that edge's arguments: they
  are values from before the throwing op (CTK-JS-001's translator writes the op's result after the split), which I
  rely on.
- `ConvertReceiver` aborts on a primitive receiver of a sloppy function (wrappers: CTK-JS-004).

## Step 5: The number conversions merged, the first gate, and main merged

The helper's branch `ctk-js-003/numbers` landed in two merges (27ee54c: NumberToString by Ryu, Float64Pow; 1c4d125:
StringToNumber, ParseFloat, ParseInt), and runtime/temporary-numbers.rtq went. All 16 done-when programs then print
node's output on mid's interpreter, Wasm and native x86-64; doubles.js, mixed.js and oddballs.js compile whole too
(Object.is was the only thing doubles.js lacked). The helper's report is in log/03-diary-numbers.md; its checks against
node 22.23.5: tables identical to Ryu's and Go's, pow bit-identical on 201,140 pairs, 0 failures over 10^6 random
doubles to string and back, 200,000 random strings, 100,000 parseInt cases.

### What I did
- Fixed the helper's finding 1: an identity extern (`Signed(x)`) on a builtin's own parameter crashed the lowering
  (`v.fn.meta.params[...]` read before RuntimeModule.define sets it): the result-type check takes a parameter's type
  as the declared one. Test in rtq-classes.test.ts. Finding 8: test/rtq-harness.ts builds natively in the checkout's
  own directory (NATIVE_DIR), as src/native.ts already did.
- `npm run gate -- test --base acf9d63 --detach` → **r2129** (tree 99f3503e, before the second numbers merge): 811 of
  813 required items passed; 2 failed:
  - `test/apps/js @arm64`: `checks-off 277 passed, expected at least 280; 3 failed`: the three numtext.js tests (ign
    interpreter, fresh capture, compiled tier): node 22.23.5 on AArch64 prints `parseInt('123456789012345678901234567890',
    36)` as `1.436287679432363e+45`, on x86-64 `1.4362876794323633e+45` (V8 accumulates in doubles). numtext.js no
    longer prints radix-36 parses of more than 20 digits; recaptured.
  - `test/tools/gate @x64`: `✖ scenario no-class-starves: The lowest rank still gets its turn`: the load-sensitive test
    the coordinator named (tools/gate is untouched by this branch).
- Merged origin/main (CTK-JS-001, CTK-JS-002 and the designs, with their review fixes). Conflicts resolved with this
  branch's side in apps/js and main's side in CTK-JS-005/007's designs and in this ticket's design (its §13 appended
  again). whole.ts sets `fn.meta.result = 'tagged'` (main's resultRep reads it).
- Ticket script 04-whole-coverage.ts (the helper's 03 took that number).

### Coverage before and after (scripts/04-whole-coverage.ts; COVERAGE in test/generic.test.ts)
- Before (CTK-JS-002, mixed mode, the corpus of 34 programs): 90 of 240 functions have a generic version, 65 an int32
  one; no program runs without the interpreter (the top level is always interpreted).
- After: 195 of 240 functions compile in whole programs; 19 programs compile whole and print node's output on every
  engine. Refused: new_array 24, array_literal 4, to_object 4, argv 4, array_from 3, clone_object 2, regexp 2,
  instance_of 1, define_own_keyed 1 (all CTK-JS-004's or CTK-JS-006's).
- The ladder: every rung runs on the interpreter; none compiles whole (ms: regexp 1; fast-deep-equal: array_literal 1;
  cookie: regexp, clone_object; semver: instance_of 7, regexp 5, array_literal 2; picomatch: clone_object 5, regexp 2,
  array_literal 1; acorn: new_array 8, array_literal 6, regexp 5, to_object 1, instance_of 1; react: new_array 4,
  array_literal 5, to_object 3, regexp 1, define_own_keyed 1).

## Step 6: The final tree: tests, the checkpoint, and what remains

After the second merge of origin/main (a6f8edc, PR #42: package versions only), apps/js's suite: `ℹ tests 296 / ℹ
pass 296 / ℹ fail 0` with TK_CHECKS off and on (the run before it, on the first main merge, gave the same). The gate
expects 296. `npm run gate -- checkpoint --base acf9d63 --detach` → r2254 (3366 items).

### What remains (none of it blocks this ticket's done-when)
- try/catch is connected and runs on every engine (trycatch.js: the six finally shapes, rethrow, catch contexts,
  runtime errors). Not done: `x is not a function` with the callee's source text (open question 8), stack overflow as
  a RangeError (open question 9), printing an error object with node's stack (open question 11).
- The ladder's compiled columns report; no rung compiles whole before CTK-JS-004 (arrays, `instanceof`, ToObject,
  CloneObject, rest parameters) and CTK-JS-006 (regular expressions). When a column first passes, its key goes into
  the suite's `expect` and the ladder's take in .gate.d/90-events.ts moves from `own` to `reached` (the coordinator's
  note on the gate jobs, PR #44).
- Case mapping is code for Latin-1, Greek and Cyrillic; CTK-JS-006's generated table replaces it (§13 change 13).

### Open questions (new)
- The front end names a never-compiled function `anonymous (never compiled)` when it has no name, and runtime.ts and
  whole.ts map `anonymous` back to '': a function really named `anonymous` loses its name (format.js renamed its
  variable).
- Node 22's `parseInt` of long digit strings in radixes other than 10 and powers of two differs between x86-64 and
  AArch64 (V8 accumulates in doubles; FMA): the corpus avoids it; compiled code gives the x86-64 answer everywhere.
- The whole-program tests take about 4 minutes on the laptop under load (19 programs × 3 engines, the runtime lowered
  for each): if the gate's apps/js job needs less, the mid-interpreter runs can be cut to a subset.

## Step 7: Checkpoints r2254, r2290 and r2325

### What happened
- **r2254** (checkpoint on b5e96d4), cancelled once its failures were known: `ladder/js` on both machines failed every
  rung's compiled columns with `read outside its inputs: apps/js/runtime` (`ENOENT … scandir …/enforce/apps/js/runtime/`):
  the suite declared `src/**` but not `runtime/**`. It now declares `runtime/**` and the native tools. `test/apps/js
  @arm64`: 5 failures, numtext.js ×3 (node 22.23.5 on AArch64 prints `parseInt('9007199254740993', 36)` as
  `1.9896986116031812e+24`, on x86-64 `…807e+24`) and the conversions test's `ParseInt` ×2 (the host's parseInt as the
  oracle on bling). The port gives x86-64's answer on every engine of both machines (Wasm and mid's interpreter have no
  fused multiply-add; the native tests passed on AArch64): the difference is V8's own, its C++ accumulating in doubles
  with the AArch64 compiler's contraction. numtext.js keeps radix 36 to 10 digits (below 2^53, exact); the ParseInt
  test does not take a non-x86-64 host's parseInt as the oracle past 2^53 in radixes other than 10 and powers of two.
- **r2290** (checkpoint on 9ffaf0a): 3366 required items, 3238 passed, 127 known failures (allowed suites), 1 fail:
  `test/tools/gate @x64`, plan test #26: `+ 'bench t:apps/c tc:apps/js tc:apps/workbench tc:tools/bench'` against `-
  'bench t:apps/c tc:apps/workbench tc:tools/bench'`: apps/js now depends on apps/c (its WASI runners), so a change to
  apps/c reaches apps/js's type-check and tests. The expectation is updated (test and checkpoint); `npm test -w
  tools/gate` alone: `ℹ tests 258 / ℹ pass 258`. apps/js passed on both machines (296, both modes); the ladder's
  interp 7 on both.
- CTK-JS-006's findings, fixed here: an rtq macro of result `never` called as a statement left its inlined return
  block without a terminator (`verify-ssa: UsesRefuse: 1 problem / Refuse_return5 has no terminator`); and
  package-lock.json lacked apps/js's `@go-go-golems/ctk-c` (`npm install` adds it). Tests: rtq-classes.test.ts. Its
  case table (runtime/regexp-case.rtq, generated from node 22.23.5) is the one to keep: at its merge strmethods.rtq's
  `ToLowerUnit`/`ToUpperUnit` should read it.
- **r2325**: the checkpoint on the final tree (after these fixes).

## Step 8: The coordinator's notes from CTK-JS-005 and CTK-JS-006

### What I did
- **AArch64 parseInt (numtext)**: the coordinator read it as compiled code giving a different double on AArch64. The
  failing tests were the three that compare with node's captured output through the ign interpreter, whose `parseInt`
  is the host's, and a fresh capture (node on bling), plus the conversions test, whose oracle is the host's
  `parseInt`. The compiled programs (whole.test.ts, numtext on mid, Wasm and native AArch64) passed on bling in r2254:
  the port gives x86-64 node's answer on every engine. ECMA-262's parseInt lets the result be "an
  implementation-approximated integer" for radixes other than 2, 4, 8, 10, 16 and 32 past 2^53; V8's C++ accumulates
  in doubles and the AArch64 build contracts to fused multiply-adds. Fixed in 9ffaf0a (Step 7); r2290 passed apps/js
  on bling (296, both modes).
- **plan test #26**: fixed in e2c07a6 (Step 7), the same fix CTK-JS-005 made in cf55265.
- **the ladder's take**: `checkpoint` takes `ladder/*` when the change reaches it (was `own`), in .gate.d/90-events.ts;
  the planner's expectations for #21, #22, #24, #25, #26 and #27 (four cases) gain `ladder/js` in their checkpoint.
  The `test` event does not take the ladder on this branch; PR #44 (`when: 'own'` in TEST_TAKES) is not on main yet:
  at its merge, its TEST_TAKES row for the ladder becomes `reached` too. The compiled columns are not in `expect`
  (no rung compiles whole yet; `at(0)` is refused).
- **an abort path that allocates nothing**: `WriteRaw(fd, s: SeqOneByteString)` copies the string into the image's
  `AbortScratch` (256 bytes: the iovec, then up to 244 characters) and calls `fd_write`; `ReportAbort` writes its
  three pieces with it. whole.test.ts checks the message on mid and Wasm.
- **`VerifyString` and `VerifyDictionary`** (design §13 change 18): builtins returning bool, one object, one level
  deep, no allocation. The string hash is computed by a new macro `ComputeHashField` (StringHashField stores it).
  Tests in strings-builtins.test.ts on the interpreter and Wasm: every builtin result holds; a two-byte string of
  narrow code units, a cons with a wrong length, a wrong stored hash, a wrong count and two swapped keys are found.
- **ign `verifySSA` on trycatch** (`jump (jump) in b11 uses %7, which does not dominate it`): fixed in f201435
  (translate.ts drops handler blocks nothing reaches, before fn.meta is set); CTK-JS-005 saw it on an older head. On
  this tree every corpus program's translation passes `tk.std.verifySSA` (a one-off script over corpus/*.js: no
  failures).
- CTK-JS-006's findings (Step 7): the never-macro terminator, package-lock.json.
- **r2325** (checkpoint on the tree before this step, de13bb31): **PASS**, 3366 items, all run; apps/js 297 on x64
  and arm64 in both modes, tools/gate 253, ladder/js interp 7 on both.
- After this step: `npm test` in apps/js: `ℹ tests 301 / ℹ pass 301 / ℹ fail 0`, both modes; the gate expects 301.
- **r2358** (checkpoint on the final tree, 4d905e0, tree da4663c3): **PASS**, 3366 items (1881 run, 1485 already
  proven); apps/js 301 on x64 and arm64 in both modes, tools/gate 253, ladder/js interp 7 on both.

## Step 9: PR #46's review (the coordinator, 2026-12-09)

The user: "Address code review comments: https://github.com/go-go-golems/compiler-toolkit/pull/46". Codex's review
had three findings, all real; node 22.23.5 gave the expected outputs.

1. **`++x` concatenated** (`runtime/generic.rtq`): `GenericIncrement` was `GenericAdd(a, 1)`, so `let x = '1'; ++x`
   gave `'11'` (node: `2`), and an object took ToPrimitive's default hint. Now `GenericAdd(ToNumber(a), 1)`.
   `GenericDecrement` (`GenericSubtract`) and `GenericNegate` (`GenericMultiply`) already convert.
2. **`'abc'['4294967294']` read out of bounds** (`runtime/objects.rtq`): `ArrayIndexOf` accumulated in an int32, so
   an index past 2^31 - 1 wrapped (`4294967294` to `-2`) and passed `i < s.length`; `hasOwnProperty` said `true`.
   `ArrayIndexOf` now returns -1 past 2^31 - 1, and both callers (`GetProperty`, `ObjectPrototypeHasOwnProperty`
   in builtins.rtq) check `i >= 0`.
3. **`repeat` checked the count before ToIntegerOrInfinity** (`runtime/strmethods.rtq`): `'x'.repeat()`,
   `repeat(NaN)` and `repeat(-0.5)` threw; node returns `''`. The check is now `d <= -1.0` or an infinity
   (`d == d && d - d != 0`); NaN counts 0, (-1, 0) truncates to -0. The message still names the count as given
   (`Invalid count value: -1.5`, as node).

A new corpus program, `corpus/coercions.js`, holds the cases (`++`/`--` on strings, an object, booleans, undefined,
null; seven index keys from `'2'` to `'99999999999'`; repeat's counts) and compiles whole (it is in `WHOLE`). On the
unfixed runtime its whole run on Wasm ends `wasm trap: out of bounds memory access`; fixed, it prints node's output
on mid, Wasm and native.

### What went wrong
- `npm run corpus -- coercions` recaptures **every** corpus program (it takes no argument) and ran under the
  laptop's node 24: the 34 committed listings were rewritten (headers `node v24.18.0`, new addresses). I restored them
  from HEAD (`git restore --source=HEAD` on the 34 paths) and captured `coercions` alone under node 22.23.5 with
  `capture`/`programListing` (header `node v22.23.5 (V8 12.4.254.21-node.57)`).
- The first `coercions.js` used two array literals (`for (const k of [...])`); whole compilation refused `main`
  (`array_literal is not compiled yet`, CTK-JS-004). Rewritten with calls.
- The corpus's counts moved with the new program's 10 functions: `COVERAGE` 240/65/90 → 250/69/94
  (generic.test.ts), the random-arguments count 65 → 69 (tjs.test.ts).

### Results
- `npm test` in apps/js before the count fix: `ℹ tests 306 / pass 303 / fail 3` (the three counts); after it,
  generic.test.ts and tjs.test.ts pass (13). `.gate.d/`: apps/js expects 306.
