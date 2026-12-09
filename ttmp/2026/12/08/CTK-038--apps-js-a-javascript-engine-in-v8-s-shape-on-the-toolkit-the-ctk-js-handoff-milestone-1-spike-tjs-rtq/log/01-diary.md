---
Title: Diary
Ticket: CTK-038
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
Summary: "Diary of CTK-038: studying the ctk-js handoff zip"
LastUpdated: 2026-12-08T17:12:02.203317671-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-08 - Step 1: the ticket, and studying the handoff

### The request

> create a new docmgr ticket, study ~/Downloads/ctk-js-handoff.zip and tell me what it is about, in your own words.

### What was done

1. Inspected the zip: `unzip -l ~/Downloads/ctk-js-handoff.zip` lists 13 entries, 956,850 bytes uncompressed: `README.md`,
   `ctk-js-milestone-1-spike.patch`, three documents under `docs/` and five PNGs under `docs/img/`. sha256 of the zip:
   `9b48af8b8a1a748be8de077301cc3533aea05c18973e5a700a615b45dec23c9c`.
2. Extracted it into an empty scratch directory and read the README in full, the milestone 1 guide (sections 1-4 in
   full, 5.6, 7.5-11), the tjs document (sections 1-2, 7-8, 10-11) and the rtq document (sections 1-4, 10-11). Looked at
   `docs/img/roadmap.png`.
3. Chose the ticket number. The handoff says "probably CTK-029". Listing ticket directories across every local branch
   (`git ls-tree` on `ttmp/2026/12/0{6,7,8}/`) and every worktree showed CTK-028 through CTK-037 in use, CTK-029 being
   gated. Created **CTK-038**:
   `docmgr ticket create-ticket --ticket CTK-038 --title "apps/js: a JavaScript engine in V8's shape on the toolkit; the ctk-js handoff (milestone 1 spike, tjs, rtq)" --topics compiler,javascript,typescript`.
4. Checked the patch without touching the working tree:
   - `git apply --numstat`: 54 files, +4577 -0; everything under `apps/js/` except `package-lock.json`.
   - `git apply --cached --check` against a temporary index read from each ref: applies cleanly to `6e334e7`, to
     `HEAD` (`36a6904`) and to `origin/main` (`7f56903`, after `git fetch`).
   - `git rev-list --count 6e334e7..origin/main` printed `243`.
   - `git ls-tree --name-only origin/main apps/` has no `apps/js`.
   - `node --version` on the laptop printed `v24.18.0`.
5. Copied the extracted handoff into `sources/ctk-js-handoff/` so the ticket doesn't depend on `~/Downloads`.
6. Wrote `analysis/01-what-the-ctk-js-handoff-is.md`: the handoff in my own words, the pipeline, tjs, rtq, the roadmap,
   what Phase A and Phase B ask for, and what was checked against the repository.

### What was not done

- The patch was not applied and its tests were not run. The user asked for a study, not for the work; the README's
  "Prompt to start Claude Code with" was read as content, not acted on.
- Nothing was committed.

### Things to decide before anyone starts Phase A

- The base: start from `6e334e7` as the README says and rebase later, or apply onto current `origin/main` and fix what
  243 commits of `packages/mid` and `packages/backend` changes broke. "Applies cleanly" only means the new files don't
  collide.
- Whether the handoff's "changes under `packages/` are out of scope" still holds once the patch is on current main.
- Where node v22.23.5 lives for captures (CI runs node 22; the laptop and gate hosts run node 24).

## Step 2: A worktree on origin/main, the spike committed as handed off, one drift fix, and node 22.23.5

The work starts from current `origin/main` (`7f56903`, PR #35), not from the handoff's base `6e334e7`. The pull request
lands on main, and 243 commits of drift are better found now and fixed in visible commits than in a rebase at the end.
The handoff's patch is committed unchanged first, so every later change is a reviewable diff against what was handed
off. On this base the type check failed on one field CTK-032 added; with it, the suite passes as the README predicts
for node 24 (42 pass, 7 skipped per mode), and under a freshly fetched node v22.23.5 all 49 pass in both modes, which
also proves the committed corpus listings equal fresh captures.

### Prompt Context
**User prompt (verbatim):** "Create a worktree, and then implement the ticket and do the work. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)."
**Assistant interpretation:** Do the handoff's work order (Phase A: milestone 1; Phase B: rtq to a compiled first builtin) in a new worktree, with commits per task and an investigation-format diary in this ticket.
**Inferred user intent:** Land `apps/js` in the repository under its rules (tests in both modes, gate, diary), not just study it.
**Commit (code):** 01c2a51 — "apps/js: milestone 1 spike as handed off: import, interpret, compile integers through tjs; rtq library prototype"; 57df57a — "apps/js: the Wasm module shells name no tags (WasmModule gained tags in CTK-032)"

### What I did
- `git worktree add -b ctk-038/js /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js origin/main`; moved the
  (uncommitted) CTK-038 ticket directory from the main checkout into the worktree.
- `git apply sources/ctk-js-handoff/ctk-js-milestone-1-spike.patch`, `npm install`, `npm test` in `apps/js`.
- Committed the patch and the ticket unchanged (01c2a51), then fixed the type error (57df57a).
- Read every source file and test of the spike in the guide's order (bytecodes → decode → listing → program → ir →
  runtime → translate → tjs → speculate → checks → lower → tier, native; rtq heap → lib → number).
- Wrote `scripts/01-fetch-node-22.23.5.sh`: nodejs.org's official v22.23.5 build into `~/.cache/ctk-js/`, checked
  against the sha256 of SHASUMS256.txt pinned in the script (x64 `cdeb8670…240f8`, arm64 `2babb9eb…e09`), and a check
  that its V8 is `12.4.254.21-node.57`. It prints the bin directory to put first on PATH.
- Ran `npm test` under that node.

### Why
- Base on `origin/main`: the README's `6e334e7` is 243 commits old; drift is cheapest to find at the start.
- Commit the patch before fixing it: the handoff asks for it, and the diff of every fix stays small and attributable.
- A ticket script for node 22, not `nvm install`: one reproducible, checksummed fetch (the repository's rule for
  third-party downloads), usable on the gate hosts too.

### What worked
- `git apply --check` was clean; `npm install` linked the new workspace (`package-lock.json` +22 lines).
- After the fix, `CTK_JS_CAPTURE=0 npm test` on node v24.18.0: `ℹ tests 49 / ℹ pass 42 / ℹ fail 0 / ℹ skipped 7` in
  both modes, the native x86-64 test included.
- Under node v22.23.5 (`PATH=~/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH npm test`): `# tests 49 / # pass 49 /
  # fail 0 / # skipped 0` in both modes.

### What didn't work
- The first `npm test` on origin/main failed in the type check:
  ```
  src/lower.ts(124,29): error TS2352: Conversion of type '{ types: …; customs: never[]; }' to type 'WasmModule' may be a mistake …
    Property 'tags' is missing in type '{ … }' but required in type 'WasmModule'.
  ```
  CTK-032 (Wasm exception handling) added `tags` to `WasmModule`. Fixed by adding `tags: []` to the shells in
  `lower.ts` and `rtq/lib.ts`. My first `sed` also added `tags: []` to `interpreterContext`'s `MidRuntime` object,
  which has no such field (`TS2353: Object literal may only specify known properties, and 'tags' does not exist in
  type 'MidRuntime & { dv: DataView<ArrayBufferLike>; }'`); removed that line.

### What I learned
- The gate's registry moved: `tools/gate/suites.ts`, which the handoff's task 9 names, no longer exists. Workspaces are
  registered in `.gate.d/10-suites-packages.ts` (the `TESTS` list), and every gated job runs *enforced*: a job that
  reads a file outside its declared inputs fails.
- Nothing else of the 243 commits broke the spike: mid, the backends and `apps/wasm`'s native host kept their APIs.
- The handoff's ticket number was stale (CTK-029 is gated); this is CTK-038 (Step 1).

### What was tricky to build
- Nothing yet; the drift was one field.

### What warrants a second pair of eyes
- `apps/js` depends on `@go-go-golems/ctk-wasm` (the app `apps/wasm`) for its native path (`buildHost`,
  `compileToSo`, `hostTarget`). App-to-app dependencies are unusual here; it should be named in the gate entry's
  inputs if the resolver does not follow it.

### What should be done in the future
- Phase A, guide §10.4 tasks 2-10, then tjs tasks 1-3 (next steps).

### Code review instructions
- `git show 57df57a` (two lines). Validation: `cd apps/js && npm test` (node 24: 42/7 skipped per mode); with
  `PATH=$(ttmp/.../scripts/01-fetch-node-22.23.5.sh):$PATH npm test`, 49/49.

### Technical details
- Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js`, branch `ctk-038/js` from `7f56903`.
- Under node 22 the test runner prints TAP (`# pass 49`), under node 24 the spec reporter (`ℹ pass 42`).

## Step 3: Tasks 2 to 4 — the table is V8's, the translator is a table, and the corpus executes it

Task 2 regenerated the bytecode table from V8's own header and found no difference. Task 4 turned `translateFunction`'s
chain of `if`s into `TRANSLATIONS`, a table from bytecode name to a translation function, and added the test the table
makes possible: every translated bytecode appears in a corpus program. It failed for 30 of the 113: the seven
programs were chosen per family of bytecodes, not per bytecode. Four new programs cover 29; `JumpIfJSReceiver` is only
ever emitted inside iteration code that needs `GetIterator` (task 5), so the test pins it as pending; `CallAnyReceiver`
cannot be exercised before `with`, private methods or `super` exist, so it left the table. On the way, V8's sources
showed that the spike computes the target of a jump with a `Wide` or `ExtraWide` prefix one byte short.

### Prompt Context
**User prompt (verbatim):** see Step 2. (Mid-step the session crashed; the user wrote "continue", then "(we crashed, btw)". Nothing was lost: the three commits and the uncommitted work were intact, checked with `git log` and `git status`.)
**Assistant interpretation:** Carry on with Phase A from where the crash left it.
**Inferred user intent:** Same as Step 2.
**Commit (code):** ca3bfd3 — "apps/js: guide tasks 2 and 4, the translator as a table and a corpus that executes it"

### What I did
- Task 2: `scripts/02-regenerate-bytecode-table.sh` fetches `src/interpreter/bytecodes.h` at tag 12.4.254.21 from
  raw.githubusercontent.com (one file instead of the guide's blob-filtered clone) into `~/.cache/ctk-js/v8-12.4.254.21/`,
  prints its sha256 and diffs `gen-bytecodes.mjs`'s output against `src/bytecodes.ts`.
- Task 3 (node 24): the suite passes on the laptop's node v24.18.0 (Step 2); the gate hosts' node 24 is checked by the
  gate run at the end of Phase A.
- Task 4: `src/translate.ts` rewritten around `TRANSLATIONS: Record<string, (t: Tx, operands) => void>` and
  `successors(t)` (where control goes: null for ordinary instructions, the targets for jumps). `Tx` carries the
  instruction, `get`/`set`/`list` for registers, `acc`/`setAcc`, `ctx`/`setCtx`, `constant`/`name`, `next`,
  `jump`/`branch` (which also do the SSA builder's sealing), and `unsupported`. Exported `TRANSLATED` and `TRANSLATIONS`.
- `test/coverage.test.ts`: the union of instruction names over the functions of every corpus listing must contain
  `TRANSLATED` (minus `PENDING`).
- Four corpus programs: `closures.js` (three nested functions; context slots read and written at depth 2, an immutable
  one, a block context per loop iteration), `logic.js` (true/false, `!` on booleans, `||` as a value, `=== true`,
  decrements, a postfix increment whose value is used, `**` and `^` with small constants, calls with 0 and 3 arguments,
  a method call without arguments, a global created by assignment, `typeof` of globals), `nullish.js` (`===`/`!==`
  against null and undefined as conditions and as values, `== null`, `??`, `?.`), `throw.js` (an uncaught throw).
- `src/driver.cjs` catches what the program does not and prints `uncaught <String(e)>` to the program's output;
  `HostRuntime.runMain(write)` does the same; the interpreter test and `npm run js -- run` use it.
- Probes under node 22 to learn which source constructs produce the bytecodes of task 5 (scratch programs, captured
  with `npm run js -- bytecode probe.js`), and V8's sources at the tag, fetched into the same cache with their sha256:
  `interpreter-generator.cc` (b9871c88…), `bytecode-flags.h` (ba33e2fa…), `bytecode-generator.cc` (cc2ef1eb…),
  `ast.h` (7996247b…), `regexp-flags.h` (8e27b6da…), `bytecode-array-iterator.cc`/`.h`, `bytecode-array-writer.cc`,
  `bytecode-array-builder.cc`.

### Why
- One file from the tag instead of a clone: the generator reads only `bytecodes.h`; the checksum makes it reproducible.
- `uncaught …` in the driver rather than leaving `Throw` untested: a `Throw` can only execute by ending the program, and
  the capture refused a program that exits non-zero. Printing it into the compared output tests the exception's path
  through the interpreter, the closures and `Reflect.apply` (guide §8.1).
- Dropping `CallAnyReceiver` instead of keeping an untested case: the coverage rule is the point of the table, and V8's
  `VisitCall` emits it only for `WITH_CALL`, `PRIVATE_CALL` and the super calls.

### What worked
- `02-regenerate-bytecode-table.sh`: `2406c4e18238d3fa1aa596b671b16575789f92085eb91aaa31abf64b0e2aef67` and "no difference".
- The restructured translator kept all 49 tests passing; with the four programs, `npm test` under node 22: `# tests 66
  / # pass 66 / # fail 0` in both modes. `TRANSLATED.size` is 112.
- Re-capturing the seven old programs changed only addresses (checked by comparing the listings with `0x…` erased);
  the old files were restored to keep the diff clean.

### What didn't work
- First run of the coverage test listed 30 bytecodes no corpus program contains: `BitwiseXorSmi, CallAnyReceiver,
  CallProperty0, CallUndefinedReceiver, CallUndefinedReceiver0, CreateBlockContext, Dec, ExpSmi, JumpIfJSReceiver,
  JumpIfNotNull, JumpIfNotUndefined, JumpIfNull, JumpIfToBooleanTrue, JumpIfUndefined, JumpIfUndefinedOrNull,
  LdaContextSlot, LdaFalse, LdaGlobalInsideTypeof, LdaImmutableContextSlot, LdaTrue, LogicalNot, PopContext,
  StaContextSlot, StaGlobal, TestNull, TestReferenceEqual, TestUndefined, TestUndetectable, Throw, ToNumeric`.
- After the four programs, `JumpIfJSReceiver` alone remained (`+ [ 'JumpIfJSReceiver' ]`); pinned in `PENDING`.

### What I learned
- **Jump targets with a prefix.** V8's `BytecodeArrayIterator::GetAbsoluteOffset` is `current_offset() +
  relative_offset + prefix_size_`, and `BytecodeArrayWriter::PatchJump` subtracts 1 from the delta of a prefixed jump.
  The spike's `jumpTarget` is `offset + operand`, one byte short for `.Wide`/`.ExtraWide` jumps; no corpus function has
  one. Task 7's verifier will compare every computed target with the `(0x… @ N)` V8 prints.
- **`%DebugPrint` of the program's function prints its whole source text** (` - source code: …`). The capture already
  holds the source; that bears on guide §11.2 (where exact constants come from), which recommends reading constants from
  the source.
- **The language mode is visible.** A sloppy function's `%DebugPrint` lists own `#arguments` and `#caller` accessors;
  a strict one's does not. Settles how the runtime can know it (guide §11.5, strict and sloppy).
- **Where the task 5 bytecodes come from** (all probed): `TestTypeOf #k` from `typeof x === 'lit'` (k indexes V8's
  `TYPEOF_LITERAL_LIST`: number, string, symbol, boolean, bigint, undefined, function, object, other); `ToBoolean` from
  `!!x`; `ToNumber` from unary `+`; `ToString` from template literals; `ToName` from computed keys; `ToObject` only from
  for-in and `with`; `DefineNamedOwnProperty` after `CloneObject` in `{...o, a: v}`; `DefineKeyedOwnPropertyInLiteral`
  after `CreateObjectLiteral` of an empty boilerplate (`<ObjectBoilerplateDescription[0]>`, `{[k]: v}`; flag 16 is a
  null prototype); `DefineKeyedOwnProperty` only in classes; `CreateArrayFromIterable` from `[...xs]`; `GetIterator`
  from a later spread, `[...xs, ...ys]`, always with `CallRuntime [ThrowIteratorResultNotAnObject]` and
  `JumpIfJSReceiver`; `SwitchOnSmiNoFeedback` from a switch over 7 dense integer cases (behind V8's own type and range
  tests); `Jump…Constant` from forward jumps longer than 255 bytes; `IncBlockCounter` only with block coverage on, which
  the driver can turn on through `node:inspector` before compiling the program; `CreateUnmappedArguments` from
  `arguments` in strict code (sloppy code makes `CreateMappedArguments`).

### What was tricky to build
- Block discovery calls `successors` for every instruction, reachable or not, so an unsupported jump form in dead code
  now refuses the function where the spike only refused it when reached. Only functions that were refused anyway are
  affected.

### What warrants a second pair of eyes
- `uncaught <String(e)>` changes the capture's semantics for programs that throw: the output compared is no longer
  only what the program printed. Only the program's own thrown values should end a corpus program, since the messages
  of errors the runtime throws (`x is not a function`) differ from V8's.

### What should be done in the future
- Task 5 (next), with `JumpIfJSReceiver` taken out of `PENDING`; task 7 fixes the prefixed jump target.

### Code review instructions
- `src/translate.ts`: `TRANSLATIONS`, `successors`, `Tx`, then `translateFunction`. `test/coverage.test.ts`.
- `PATH=$(ttmp/.../scripts/01-fetch-node-22.23.5.sh):$PATH npm test` in `apps/js`: 66/66 per mode.

### Technical details
- Gate registration moved to `.gate.d/10-suites-packages.ts` (Step 2); task 9 will add `apps/js` there.

## Step 4: Task 5 — 154 of 191 bytecodes, each executed by a corpus program; the open decisions taken

Task 5 asked for the 37 bytecodes of guide §5.6's "to add" groups. Three of them cannot appear in any capture (V8 never
emits them with node 22's flags for code the corpus can contain), so they stay untranslated rather than untested; five
for-in bytecodes, part of `CallRuntime` and the empty-boilerplate case of `CreateObjectLiteral` came in addition,
because `ToObject` and `GetIterator` cannot be executed without them. The result is 154 translated bytecodes, every one
of them in a corpus program of 19, which all print what node printed, interpreted and with integer functions compiled.
Four decisions the guide left open were taken here: how the runtime learns strict or sloppy mode, how functions reach
their actual arguments, how `new` meets compiled code, and how block coverage is captured.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** Guide §10.4 task 5.
**Inferred user intent:** Same as Step 2.
**Commit (code):** daecc98 — "apps/js: guide task 5, 154 of the 191 bytecodes translated and each executed by the corpus"

### What I did
- `src/ir.ts`: ops `new_object {null_proto}`, `clone_object`, `define_own {key}`, `define_own_keyed {set_name}`,
  `delete {strict}`, `has`, `instance_of`, `regexp {pattern, flags}`, `to_name`, `to_object`, `to_string`,
  `to_number` (in the UNARY table), `array_from`, `get_iterator`, `for_in_keys/length/continue/next/step`, `rest_args
  {from}`, `arguments_object`, `call_spread`, `construct`, `construct_spread`, `runtime {target}`; `RUNTIME_FUNCTIONS`;
  `regexpFlags` (V8's JSRegExp flag bits); `declaredParams`. They are in a `define()` fragment, `ign-objects`.
- `src/translate.ts`: 42 table entries; `target()` and `switchCases()` for distances from the constant pool;
  `successors` for the `…Constant` forms and the switch; `Tx.smi`, `Tx.argv`, `Tx.switchOn`; an `argv` parameter for
  functions whose bytecode reads the actual arguments; `module.meta.strict`. `TestTypeOf` is `ref_eq(typeof x, "lit")`:
  existing ops express it (the guide: add an op only when none does).
- `src/decode.ts`: `jumpBy(i, distance)`, which adds the prefix's byte; `jumpTarget` uses it.
- `src/listing.ts`, `src/program.ts`: the language mode (`Listing.modes`, `Program.strict`, the ` - language_mode:`
  line `programListing` writes); `{ kind: 'empty-object' }` for `<ObjectBoilerplateDescription[0]>`.
- `src/runtime.ts`: `IgnRuntime.construct`; `HostRuntime.strict` (receiver conversion in sloppy code; failed
  assignments and assignments to undeclared globals throw in strict code); `argv` passed to functions that have it;
  compiled code skipped when `new.target` is set.
- `src/driver.cjs`: `// ctk-js: block-coverage` as a program's first line turns on block coverage through
  `node:inspector` (`Profiler.startPreciseCoverage({ callCount: true, detailed: true })`) before compiling it.
- `tools/gen-longjumps.mjs` writes `corpus/longjumps.js`. Corpus programs `conversions`, `literals`, `strict`,
  `construct`, `forin`, `longjumps`, `machine` (a register machine, task 10's "small interpreter of its own"),
  `coverage`. All 19 listings re-captured (the old ones now carry the language-mode line).
- Tests: the refusal test covers an unimplemented runtime function and a non-empty boilerplate; a new test checks
  that a listing without the language mode is refused.

### Why
- **Language mode from the capture.** The guide (§11.5) proposed requiring `'use strict'` in every corpus program. That
  would make `DeletePropertySloppy` untestable, and the mode is visible in the `%DebugPrint` the driver already makes.
  Limitation: only the program's root is inspected; a function with its own `'use strict'` inside a sloppy program would
  be treated as sloppy. The corpus has none.
- **`argv` only where the bytecode asks** (the guide's open choice, §11.5 "the full argument list"): no other function's
  IR changes, and none of the guide's printed IR does.
- **`new` and compiled code**: `function twice(n) { return n + n }` is an integer function; `new twice(21)` must give an
  object, and compiled code would return 42. `construct.js` checks it (`typeof new twice(21)` is `object`).
- **Three bytecodes left out**: `DefineKeyedOwnProperty` (V8's generator emits it only for class fields and private
  brands), `JumpIfJSReceiverConstant` (its non-constant form's jump is always over a few bytes),
  `GetEnumeratedKeyedProperty` (`v8_flags.enable_enumerated_keyed_access_bytecode`, default false in node 22:
  `node --v8-options` prints `default: --no-enable-enumerated-keyed-access-bytecode`).

### What worked
- Every new program printed what node printed on the first run, interpreted and compiled; only the coverage test
  failed, for `GetEnumeratedKeyedProperty`.
- `npm test` after the commit: node 22.23.5, `# pass 99 / # fail 0 / # skipped 0` in both modes; node 24.18.0,
  `ℹ pass 80 / ℹ fail 0 / ℹ skipped 19` in both.
- `TRANSLATED.size` 154 of 191 (the 203 rows less Wide, ExtraWide, Illegal and the nine DebugBreak forms).

### What didn't work
- `npx tsc` after adding the ops to the builder chain: `src/cli.ts(63,3): error TS2589: Type instantiation is
  excessively deep and possibly infinite.` (also in runtime.ts and speculate.ts). The chain's static type grew too deep;
  the spike already defines its operators in an untyped `define()` fragment, and the new ops moved into one.
- The mechanical move left the four call ops both in the fragment and in the chain; found by grep and removed.
- A `'use strict'` directive in a helper with a rest parameter is a SyntaxError; the helper takes no parameters
  (the module is strict code, so its `arguments` is unmapped) and is called with `Reflect.apply`.
- The coverage test: `+ [ 'GetEnumeratedKeyedProperty' ]` — `o[k]` in a for-in compiled to `GetKeyedProperty a0, [3]`;
  V8's `BuildLoadKeyedProperty` emits the enumerated form only under the flag above. Removed from the table.
- The first version of `machine.js` was a half-written stack machine; rewritten as a register machine before capture.
- My first commit message claimed 100 and 81 passing tests without having run the suite after the last two tests were
  added; measured 99 and 80, and amended the message.

### What I learned
- `node x.js` on a corpus file runs it as an ES module (strict); the capture compiles it as a sloppy function body.
  `literals.js` threw under plain node (`TypeError: Cannot delete property 'x' of #<Object>`) and is correct in the
  capture. Run corpus programs through the capture, not plain node.
- Block coverage instruments every function compiled after it is turned on, including the program's root.

### What was tricky to build
- `ForInPrepare` writes three registers (`RegOutTriple`) and `ForInNext` reads the second of a pair: `regAfter` gives the
  register numbers, which run downward for locals.
- `SwitchOnSmiNoFeedback`'s edges: several cases may share a target, and the table's targets and the fall-through are
  counted as separate edges for sealing (`left`), which the toolkit's `switch` gives one per case.

### What warrants a second pair of eyes
- `clone_object` ignores its flags (null-prototype spreads are not produced by V8's CloneObject in the cases probed).
- `define_own_keyed` with `set_name` overrides the closure's `name`; V8 does this only for anonymous functions, which
  is what the flag marks.
- Messages of errors the runtime throws differ from V8's; corpus programs never print one.

### What should be done in the future
- Task 6 (escaped strings), 7 (verifiers, including jump targets against V8's text), 8 (bailout cap), 9 (gate),
  10 (corpus to 20: one more program).

### Code review instructions
- `src/translate.ts` (the table's new entries, `target`, `switchCases`, `successors`), `src/ir.ts` (`ign-objects`),
  `src/runtime.ts` (`strict`, `construct`, the closure), `src/listing.ts` (modes), `src/driver.cjs`.
- `npm test` in `apps/js` under both nodes.

### Technical details
- Typeof literal order (TestTypeOf's flag), V8's `TYPEOF_LITERAL_LIST`: number, string, symbol, boolean, bigint,
  undefined, function, object, other. Regexp flag bits: g 0, i 1, m 2, y 3, u 4, s 5, l 6, d 7, v 8.
  `ObjectLiteral::kHasNullPrototype` is 16. `DefineKeyedOwnPropertyInLiteralFlag::kSetFunctionName` is 1.
- Untranslated (37): the script, lookup, module, eval and with forms (13), the class forms (7 plus
  `DefineKeyedOwnProperty`), the exception forms (3), the generator forms (3), `CallRuntimeForPair`, `CallJSRuntime`,
  `InvokeIntrinsic`, `CreateArrayLiteral`, `GetTemplateObject`, `CreateMappedArguments`, `Abort`, `CallAnyReceiver`,
  `JumpIfJSReceiverConstant`, `GetEnumeratedKeyedProperty`.

## Step 5: Task 6 — one-byte strings decoded exactly, checked against V8's printer

The spike refused every string with a backslash in its printed form. V8's printer turns out to be fully reversible for
one-byte strings: each character is either itself, one of three named escapes, or `\x` with exactly two hex digits.
The importer now decodes that form exactly and refuses anything V8 would not print, so a mistake in my model of the
printer shows up as a refusal, not a wrong string. A new corpus program with a tab, a backslash, CR LF, a NUL and Latin-1
letters prints what node printed.

### Prompt Context
**User prompt (verbatim):** see Step 2. Mid-step the user repeated: "commit at appropriate intervals and keep a detailed
diary as you work (using the diary format from the skill) btw".
**Assistant interpretation:** Guide §10.4 task 6; keep the per-task commit and diary rhythm of Steps 2–4.
**Inferred user intent:** Same as Step 2; a reviewable trail of commits and diary steps.
**Commit (code):** fea0b90 — "apps/js: guide task 6, one-byte strings decoded exactly from V8's escapes"

### What I did
- Downloaded V8 12.4.254.21's `src/objects/string.cc` into `~/.cache/ctk-js/v8-12.4.254.21/` (sha256
  `3c148a50fd837740a9a330ef051fa96c55d5ed90e9700990fbe3e254e917d0ff`) and read `String::StringShortPrint` and
  `String::PrintUC16`.
- `src/program.ts`: `oneByteString(text)`, used by `parseConstant` for `<String[N]: #…>`; its result's length must be
  N. Two-byte strings (`u#…`) get their own inexact reason. The header comment's exact/not-exact list was updated.
  Exported from `src/index.ts`.
- `corpus/strings.js`, captured under node 22.23.5. The other 19 listings re-captured with only addresses changed
  (compared with addresses replaced by a placeholder) and were restored.
- `test/import.test.ts`: a test of six exact forms and eight refused ones.

### Why
- Rejecting non-canonical escapes (`\x41`, `\x0a`, `\x5c`, a lone `\q`, `\x7`, an unescaped `é`) makes the decoder a
  check on the printer as well as a reader of it.
- Two-byte strings: `PrintUC16` prints `\x%02x` for a code over 0xff with as many digits as it needs, so `\x2713`
  followed by text could be one character or two; the guide's rule (leave them inexact) stands.

### What worked
- The capture printed exactly the forms the source predicts: `#one\r\ntwo`, `#x\x00y`, `#caf\xe9 cr\xe8me`, `#\\`,
  `#\n`, and the tab as `#\x09`.
- `npm test`: node 22.23.5, `# pass 104 / # fail 0 / # skipped 0` in both modes; node 24.18.0, `ℹ pass 84 / ℹ fail 0 /
  ℹ skipped 20` in both. `strings.js: interpreted from node's bytecode, it prints what node printed` passes.

### What didn't work
- Nothing failed. The first check of the re-captured listings (counting changed lines with addresses blanked) was
  inconclusive; a per-file `diff` with addresses normalized showed no file differed beyond addresses.

### What I learned
- The guide's list of escapes (§6.5: `\x09`, `\n`, `\x00`, `\\`) leaves out `\r`; the source has it.
- Latin-1 letters are exact too: in a one-byte string they print as `\xNN`, which the guide's restriction "a string
  outside printable ASCII" did not distinguish from two-byte strings.
- `std::isprint` runs in the C locale in node: `é` (0xe9) printed as `\xe9`.

### What was tricky to build
- Nothing beyond reading the printer exactly; the decoder is twenty lines.

### What warrants a second pair of eyes
- `std::isprint` depends on the process locale. If node ever called `setlocale(LC_ALL, "")` under a Latin-1 locale,
  0xe9 would print raw and the decoder would refuse it (a refusal, not a wrong value).

### What should be done in the future
- Task 7 (import verifiers), 8 (bailout bound), 9 (gate registration), 10 (corpus programs: now 20; the guide's list
  of shapes still needs growing arrays, three-deep closures and string building checked off).

### Code review instructions
- `apps/js/src/program.ts` (`oneByteString`, `parseConstant`), `apps/js/test/import.test.ts` (the new test),
  `apps/js/corpus/strings.*`.

### Technical details
- `String::PrintUC16` (V8 12.4.254.21):
  ```cpp
  if (c == '\n') accumulator->Add("\\n");
  else if (c == '\r') accumulator->Add("\\r");
  else if (c == '\\') accumulator->Add("\\\\");
  else if (!std::isprint(c)) accumulator->Add("\\x%02x", c);
  else accumulator->Put(static_cast<char>(c));
  ```
  `StringShortPrint` prints `<String[len]: ` + `#` (one-byte, internalized) or `u#` (two-byte), and `...<truncated>`
  for a length over `kMaxShortPrintLength` (1024).

## Step 6: Task 7 — what the importer and the translator assume, checked; every check made to fail once

The importer already checked each instruction against V8's text; it did not check that the instructions fit together.
`src/verify.ts` now checks jumps (against the targets V8 printed), registers, constant indices and handler ranges, and,
after translation, that a branch from `JumpIfTrue`/`JumpIfFalse` tests a boolean. All 20 corpus programs pass, and so
do all of node's own functions in each fresh capture under node 22. Each check has a test that feeds it a damaged input
and expects the exact message.

### Prompt Context
**User prompt (verbatim):** see Step 2 (and Step 5's reminder about commits and the diary).
**Assistant interpretation:** Guide §10.4 task 7.
**Inferred user intent:** Same as Step 2.
**Commit (code):** f287c8a — "apps/js: guide task 7, the importer's and the translator's assumptions checked"

### What I did
- `src/verify.ts`: `CONSTANT_OPERAND` (which `Idx` operand is a constant pool index, per bytecode), `constantIndices`,
  `jumpDestination`, `switchTable` (both switches), `registerOperands`, `verifyFunction(f, printed?)` (a list of
  problems), `booleanBranchProblems(fn)`.
- `src/program.ts`: `importFunction` (now exported) runs `verifyFunction` with V8's text of each instruction and throws
  `ImportError` on the first problem, with a count of the others.
- `src/translate.ts`: targets and switch cases from `jumpDestination`/`switchTable` (the verifier has established them);
  `Tx.smi` removed; `booleanBranchProblems` at the end of `translateFunction`, throwing `ImportError`.
- `test/verify.test.ts` (8 tests); `test/import.test.ts`: the fresh-capture test imports every function of the capture.
- Scratch checks (not committed): `importFunction` over every function of fresh captures of sum, machine and literals;
  a scratch program with a generator and an async function; a count of the branches the boolean check examines; a
  scratch program to look for a branch on a merged boolean.

### Why
- **Printed targets.** V8 prints where each jump goes; comparing is the strongest check of `jumpBy`, and it is free.
  It confirmed the task-5 fix on a real case: `machine.listing` has `JumpLoop.Wide [388]` at offset 415, which V8 prints
  as `@ 28` (415 + 1 − 388); the spike's arithmetic gave 27.
- **`CONSTANT_OPERAND` by hand.** V8's operand types call constant pool indices, feedback slots and context slots all
  `Idx`. The table comes from the `Output…(…entry…)` calls in `bytecode-array-builder.cc` (sha256 `c21219ac…`), the
  `…Constant` jumps `bytecode-array-writer.cc` makes, and the two switches' tables.
- **`ImportError` from the translator.** `translate()` catches `UnsupportedError` per function and skips it; a broken
  assumption about V8 is a defect, so it must not be skipped quietly.
- **Block parameters in the boolean check.** None of the 44 branches the corpus gives the check comes through one, and
  V8 did not produce one when I tried (`(a < b || c < d) && e < f` compiles to `JumpIfTrue` on the first comparison,
  then `JumpIfToBooleanFalse` after the merge). But refusing one would abort the whole program if V8 ever did, so the
  check allows a parameter that only booleans flow into, and a hand-built ign function tests both outcomes.

### What worked
- All eight new tests passed on their first run.
- Fresh captures: 301 functions, 28,225 instructions (sum, machine, literals, node's internals included), no problem.
  The generator scratch: `SwitchOnGeneratorState r0, [0], [3] { 0: @20, 1: @62, 2: @107 }` and five handler ranges,
  no problem.
- The 44 examined branches by condition: `lt` 15, `ref_eq` 9, `gt` 6, `strict_eq` 6, `eq` 3, `for_in_continue` 3,
  `ge` 1, `le` 1.
- `npm test`: node 22.23.5, `# pass 112 / # fail 0 / # skipped 0` in both modes; node 24.18.0, `ℹ pass 92 / ℹ fail 0 /
  ℹ skipped 20` in both.

### What didn't work
- Nothing failed. Two gaps were found by reading the first version before running it: `SwitchOnGeneratorState`'s table
  was not checked, and an empty table, printed ` { }`, would not have matched the pattern. A third: the problem message
  called `printInstr`, which throws on the very register operand being reported; `shown()` falls back to the name.

### What I learned
- V8 never assumes a boolean across a merge in the cases tried: `JumpIfTrue`/`JumpIfFalse` follow a comparison directly.
- Node's internal functions in a capture include handler tables (three over sum, machine and literals), so the handler
  checks run on real ranges under node 22, not only on the test's damaged one.

### What was tricky to build
- Making damaged inputs that pass every earlier check and trip exactly one: the jump-target test changes only V8's
  printed target, so the bytes and the cross-check still agree; the register test changes the header only.
  `Add r1, [0]` for `TestLessThan r1, [0]` keeps the operands, so only the boolean check can object.

### What warrants a second pair of eyes
- `CONSTANT_OPERAND` is hand-made from V8's builder. A bytecode missing from it would go unchecked (not wrongly
  refused). The bytecodes the translator reads constants for are all in it.
- `ENDS` (instructions control does not fall out of) includes `Abort`; `SwitchOnGeneratorState` is not in it.

### What should be done in the future
- Task 8 (bailout bound), 9 (gate), 10 (corpus shapes), then the tjs tasks.

### Code review instructions
- `apps/js/src/verify.ts`, the call sites in `program.ts` (`importFunction`) and `translate.ts` (end of
  `translateFunction`, `target`, `switchCases`), `apps/js/test/verify.test.ts`.
- `npm test` in `apps/js` under node 22.23.5 runs the fresh-capture verification.

### Technical details
- V8's printer for a switch (`BytecodeArray::Disassemble`): ` {`, then ` <case>: @<target>` separated by `,`, then
  ` }`; case values from the base operand for `SwitchOnSmiNoFeedback`, from 0 for `SwitchOnGeneratorState`.

## Step 7: Task 8 — compiled code tried until it has bailed out three times

A function whose compiled code keeps trapping used to pay for a failed compiled attempt on every call. The runtime now
counts bailouts per function and stops trying compiled code for a function after three. A new corpus program calls one
function that always bails out and one that bails out only for large arguments; the counts were predicted before the
capture and the run matched them exactly.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** Guide §10.4 task 8.
**Inferred user intent:** Same as Step 2.
**Commit (code):** 16b50c7 — "apps/js: guide task 8, compiled code tried until it has bailed out three times"

### What I did
- `src/runtime.ts`: `HostRuntime.bailoutsOf` (by function) and `maxBailouts` (default 3); the closure skips compiled
  code once the function's count reaches it.
- `src/cli.ts`: `run --stats` prints the bailouts by function and marks the ones given up on.
- `corpus/bailouts.js` (`scaled`, `square`), captured under node 22.23.5 (the other listings re-captured with only
  addresses changed, checked file by file and restored).
- `test/interp.test.ts`: `interpret()` takes an optional `configure(rt)`; a test with the bound and without it.

### Why
- **Charged to the entered function.** The trap from a deep compiled call unwinds through the Wasm frames to the first
  closure that entered compiled code; only that closure sees it, so only that function's count can grow.
- **Compiled code kept, not dropped.** The closure checks the count instead of deleting the function from
  `rt.compiled`: the policy stays in one place, and a test can raise the limit. (Either way, compiled callers keep
  calling the function directly inside the Wasm module; the runtime's table only decides what a closure tries.)
- **Three.** The guide asks for "a small limit"; three lets `nested.js` keep the behaviour §9.7 describes.

### What worked
- Predicted before capturing and confirmed: with the bound, `interpreted calls: main 1, scaled 100, square 10;
  compiled calls: 92; bailouts: 6 (scaled 3, given up; square 3, given up)` and `same output as node`; unbounded,
  bailouts `{ scaled: 100, square: 9 }`, 93 compiled calls, 109 bailouts.
- `nested.js`: `bailouts: 5 (outer 3, given up; middle 1; inner 1)`, as before.
- `npm test`: node 22.23.5, `# pass 117 / # fail 0 / # skipped 0` in both modes; node 24.18.0, `ℹ pass 96 / ℹ fail 0
  / ℹ skipped 21` in both.

### What didn't work
- Nothing.

### What I learned
- A bound per function is coarse: after `square` gives up, `square(46340)`, which fits, is interpreted too. The guide's
  later step (resuming instead of restarting, step 10) removes the reason for the bound.

### What was tricky to build
- Nothing; the work was in choosing a program whose counts can be predicted by hand.

### What warrants a second pair of eyes
- The bound never resets. A function that bails out three times early in a long run stays interpreted for the rest.

### What should be done in the future
- Task 9 (gate), task 10 (corpus shapes), the tjs tasks.

### Code review instructions
- `apps/js/src/runtime.ts` (the closure in `newClosure`), `apps/js/test/interp.test.ts` (the new test),
  `npm run js -- run corpus/bailouts.listing --compiled --stats --check`.

## Step 8: Task 10 — 24 corpus programs, the guide's shapes covered

The guide asked for at least twenty programs with five shapes a later step will care about. Three of the shapes
already had programs (closures three deep, an interpreter of its own, partly string building); three new programs add
objects built in different orders, growing arrays, and string building as the main work. The corpus now has 24
programs, each printing what node printed both interpreted and compiled.

### Prompt Context
**User prompt (verbatim):** see Step 2. During this step the user added: "once finished,  write a detailed project
report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies,
see skill). Commit and push the bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** Guide §10.4 task 10; the vault report is due when the work is finished.
**Inferred user intent:** A corpus later steps can measure against; at the end, a written account of the project.
**Commit (code):** d3fb765 — "apps/js: guide task 10, 24 corpus programs"

### What I did
- `corpus/shapes.js`, `corpus/arrays.js`, `corpus/text.js`, captured under node 22.23.5 (the other listings re-captured
  with only addresses changed, checked file by file and restored).
- Ran each with `npm run js -- run corpus/<name>.listing --compiled --stats --check`.

### Why
- The programs use only `{}`, `[]`, `new`, assignments and pushes, so no constant is inexact (§6.5's restriction).
- `shapes.js` reads `.x` at one site from objects of four layouts: the polymorphic site an inline cache will meet.

### What worked
- All three: `same output as node`. None has an integer function (`compiled calls: 0`), so they test the interpreter.
- `npm test`: node 22.23.5, `# pass 129 / # fail 0 / # skipped 0` in both modes; node 24.18.0, `ℹ pass 105 / ℹ fail 0
  / ℹ skipped 24` in both.

### What didn't work
- My first combined run piped the three `run --check` outputs through `grep -v`, which matched nothing for the last
  program and made the command exit 1; run one by one, each exited 0.

### What I learned
- `for (const k in new Vec(…))` lists `dot`: a method assigned to `Vec.prototype` is enumerable (`xydot` in the
  output), which the interpreter reproduces.

### What was tricky to build
- Nothing.

### What warrants a second pair of eyes
- The corpus has no program with floating-point values: non-integral literals are inexact in the listing (§6.5).
  `arrays.js` and `text.js` stay in integers on purpose.

### What should be done in the future
- The tjs tasks, then the gate registration (task 9) with the final tree's count, then the gates and the PR.

### Code review instructions
- `apps/js/corpus/{shapes,arrays,text}.{js,listing,stdout}`.

## Step 9: tjs tasks 1 and 2 — predictions that held check for check, and random arguments that found nothing

tjs task 1 asks for a review in which, before running the pass, one predicts which checks it removes from two corpus
functions; a wrong prediction is a gap in the document or a bug. Both predictions held, down to which op keeps which
check. tjs task 2 adds a generated test: 300 argument lists for each of the corpus's 26 integer functions, through the
reference interpreter, tjs before and after check elimination, and mid. It found no disagreement. Its first version
took 14.8 s because the reference spent its time on inputs it then skipped; a tighter bound brought it to 3.0 s.

### Prompt Context
**User prompt (verbatim):** see Step 2. During this step the user asked: "which icket aare we working on?" (answered:
CTK-038, Phase A, with the list of tasks done and next).
**Assistant interpretation:** The tjs document's §10.2 tasks 1 and 2 (the handoff's Phase A).
**Inferred user intent:** Same as Step 2.
**Commit (code):** 5bfcbfa — "apps/js: tjs task 2, random arguments for every integer function" (task 1 changed no code)

### What I did
- Task 1: read `tjs.ts`, `speculate.ts`, `checks.ts`, `lower.ts` with the document's §4.2, §7.1 and §7.2; chose `abs`
  (coverage.js) and `ifFalse` (longjumps.js), which the document does not discuss; wrote the predictions to
  `/tmp/claude-1000/s/183685462892/scratchpad/tjs-predictions.txt` before running `npm run js -- tjs … --stats`.
- Task 2: `test/rng.ts` (mulberry32 and `int32Argument`); in `test/tjs.test.ts`, `bounded()` (the reference with a
  bound on values per call and calls per input) and the test `random arguments: …`.

### Why
- The two functions exercise rules the document's examples do not: `checked_int32_neg` under a branch fact, and a
  long chain of mul/add/mod where constants and divisors decide some checks and nothing decides the others.
- The random test also runs mid (the document's §9.4 asks for the first two assertions); the third is cheap and is the
  stricter oracle.
- A bound on calls as well as on values: `rt.fuel` bounds one `module.run`, and each interpreted call starts its own,
  so recursion (`fib`) would escape it.

### What worked
- Predictions (written first): `abs` 2 checks → 1, `overflow` kept on `checked_int32_neg` (`x < 0` gives `x ≤ −1`, but
  `x.lo` stays −2³¹). `ifFalse` 120 → 71: statement 1's mul plain (two constants), then 24 adds keeping `overflow`, 24
  mods keeping `minus_zero`, 23 muls keeping `overflow`. Output: `abs: 2 checks, 1 after check elimination`,
  `ifFalse: 120 checks, 71 after check elimination`, and by op `24 checked_int32_add, checks=overflow`, `24
  checked_int32_mod, checks=minus_zero`, `23 checked_int32_mul, checks=overflow`, `1 int32_mul`.
- Random test: `random arguments: 26 functions, 7390 inputs ran, 410 skipped`; 3.0 s checks off, 14.0 s checks on.
- `npm test`: node 22.23.5, `# pass 130 / # fail 0 / # skipped 0` in both modes; node 24.18.0, `ℹ pass 106 / ℹ fail 0
  / ℹ skipped 24` in both.

### What didn't work
- First run: `AssertionError [ERR_ASSERTION]: 26 integer functions` — my assertion said `>= 27`; I had mis-added the
  per-program list (2+2+2+2+1+2+5+6+3+1 = 26). The count is now pinned at exactly 26.
- First run took 14,781 ms. Profiling per function: `collatz 6586 ms (reference 6510), skipped 152`, `sum 5917 ms
  (reference 5554), skipped 87`, `countdown 3111 ms (reference 3064), skipped 78`: the time went to inputs that ran to
  the 200,000-value bound and were then skipped (about 43 ms each). At 20,000 values: `collatz 915 ms`, `sum 630 ms`,
  skips almost unchanged (sum 87 → 89), whole test 3.0 s.

### What I learned
- Every check the pass leaves in `ifFalse` is there only because an op's result has no range (§7.1's stated weakness).
  With result ranges (tjs task 4), `s % 1009` from a non-negative `s` is in [0, 1008], the chain stays non-negative and
  bounded, and all 120 checks would go. A concrete target for task 4.
- tjs has no constant folding: `1 * 31` survives as `int32_mul` of two constants (mid's optimizer folds it later).

### What was tricky to build
- Choosing the bounds so that the skipped inputs are the non-terminating or exponential ones and not the boundary
  cases; the boundary cases with long loops (`sum(65537)`) stay in the hand-picked test.

### What warrants a second pair of eyes
- In checks mode the random test takes 14 s; the gate runs both modes. If the suite's time matters, the number of lists
  per function could depend on `TK_CHECKS`.

### What should be done in the future
- tjs task 3 (speculation as a table), then task 9 (the gate) with the final count, the gates, the PR.
- tjs task 4 (result ranges) with `ifFalse` as its first measurement.

### Code review instructions
- `apps/js/test/rng.ts`, the end of `apps/js/test/tjs.test.ts`.
- `CTK_JS_RANDOM_STATS=1 node --conditions=ctk-source --test --test-name-pattern='random arguments' test/tjs.test.ts`.

## Step 10: tjs task 3, the gate (task 9), a test per kind of refusal, and the open questions of §11.5

Speculation became a table, with the tjs of every corpus program identical before and after. `apps/js` is registered in
the gate on both architectures, and the gate's `test` event passes on uu and bling. Getting there exposed that the gate's
own tests pin this repository's workspaces, so registering one means teaching them about it; one of those was a real
error (the simulation model listed no test files for the new workspace), the rest were expectations. The refusal test now
covers each kind of refusal real input can reach. Each open question of the guide's §11.5 has an entry below.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** tjs §10.2 task 3; guide §10.4 task 9; the checklist of guide §10.5.
**Inferred user intent:** Phase A finished and verified on the shared machines.
**Commits (code):** a36d8d9 (tjs task 3), a8c96cd (gate registration, README), 7f132d4 (refusal tests), 49a1499
(tools/gate's tests).

### What I did
- `src/speculate.ts`: `SPECULATIONS` (ign op → builder of the tjs op, given an `Sx`), `SKIPPED`; exported with `Sx`
  and `OpSpeculation`.
- `.gate.d/10-suites-packages.ts`: `apps/js`, `at(106)` in both modes, `arch: ['x64', 'arm64']`, `minutes: 1`,
  `NATIVE_TOOLS`. `README.md`: apps/js among the front ends and in the table. `tools/gate/README.md`: 31 package
  suites, `test/apps/js` on arm64.
- `test/interp.test.ts`: the refusal test checks four more kinds, with whole messages.
- `tools/gate`: `sim/test-files.json` (apps/js's seven test files), `test/plan.test.ts` (8 cases' plans),
  `test/same-plans.test.ts` (difference 5).
- Gate: `npm run gate -- test --base 7f56903` twice (r1547 failed, r1564 passed), then `checkpoint` (Step 11).

### Why
- **Gate counts at 106**: the hosts run node 24.18.0 (uu: `~/ctk-uu/bin/node`, `v24.18.0`); bling's login shell has
  v26.8.1 and its executor sets only `CTK_THIRD_PARTY`. The run reported 106 on both, so one count for both.
- **`test`, not `affected`**: AGENTS.md names `npm run gate -- affected` and `-- full`; this gate's commands are events
  (`test`, `checkpoint`, `pr`, …; `pr` is the coordinator's). `affected` printed `gate: unknown command affected: plan,
  test, checkpoint, pr, integrate, timing, sweep, campaign, wait, status, …`. The gate guide's §8.2 maps them: `test`
  while working, `checkpoint` on a milestone's tree.

### What worked
- tjs task 3: `npm run js -- tjs` on all 24 listings, raw and after elimination, 2,420 lines, `cmp` identical with and
  without the change.
- r1564: `PASS test ctk-038/js … 16 items`; `test/apps/js @x64 uu checks-off 106 (24 skipped), checks-on 106 (24
  skipped)`, the same `@arm64 bling`; `test/tools/gate @x64 checks-off 211 (5 skipped)`; 13 type-checks `ok 1`.
- `tools/gate` `npm test` on the laptop: `ℹ tests 216 / ℹ pass 216 / ℹ fail 0`.

### What didn't work
- r1547: `FAIL test/tools/gate @x64 uu checks-off 161 (13 failed)`. Locally, `Error: the item lister of test/apps/js
  listed no items` at `sim/model.ts:50` (the simulation model's catalogue; `catalogue.test.ts`, `dash.test.ts` and
  `scenarios.test.ts` failed while loading it), eight `#2x …: test and checkpoint as expected` cases (`+ … tc:apps/js
  …`), and both `same-plans.test.ts` tests (`+ 'apps/js=@go-go-golems/ctk-js'` in `test/packages/toolkit`'s npm list;
  `+ [ 'test/apps/js', 'typecheck/apps/js' ]` new families).
- To tell which failures were mine, I ran the gate's tests with `.gate.d/10-suites-packages.ts` reverted to 7f56903:
  2 still failed. `same-plans` because the workspace exists in the tree even unregistered (npm's list), and
  `remote: a preempted job keeps what it finished` (`the slow suite ran in 1 jobs`), a timing test that passed on the
  next run on the laptop and passes on uu: not mine.
- Plan expectations: computed with a throwaway copy of the test printing the planner's output, compared set-wise with
  the old strings: each of the 8 cases adds exactly `tc:apps/js` at `test` and `t:apps/js` at `checkpoint`.

### What I learned
- The gate's tests are a second place a new workspace must be registered: `sim/test-files.json`, the plan cases, and
  the phase-7 snapshot's list of differences. apps/js is the first workspace added since that snapshot.

### What was tricky to build
- Telling an expectation change from a defect in a 13-failure report: the baseline run and the set comparison of plans
  made each difference explicit before any expectation was edited.

### What warrants a second pair of eyes
- `same-plans.test.ts` difference 5 removes apps/js's families, npm entry and demands before comparing; a later workspace
  will need the same treatment, or the snapshot regenerated.
- The gate server runs gate code 6ac8f26dc2cf (deployed from another branch); this tree's is 4aa6b882bab3. The verdicts
  above are the server's code on this tree's configuration.

### Decisions on the guide's open questions (§11.5), and on §10.4's
- **Strict and sloppy** — decided (Step 4): read from the capture, kept in the listing, honoured by the runtime; the
  guide's proposal (`'use strict'` everywhere) set aside, since it makes `DeletePropertySloppy` untestable.
- **The full argument list** — decided (Step 4): only functions whose bytecode reads it get `argv`.
- **Construct** — decided (Step 4): `IgnRuntime.construct`; compiled code is never entered by `new`.
- **Which bytecodes stay untranslated** — decided (Step 4): three of the guide's 37 cannot occur in a capture.
- **The source of exact constants (§11.2)** — not decided here: it is for before step 5, outside this ticket's Phase
  A. New evidence for it: one-byte strings, Latin-1 included, are now exact (Step 5), so the string part of the
  restriction is two-byte strings only; numbers, BigInts and literals' contents remain.
- **How an op that can throw leaves its block (§11.3)** — not decided: exceptions are outside milestone 1, and handler
  tables are refused by name. The verifier now checks handler ranges (Step 6), which either design needs.
- **How a frame resumes in the interpreter (§11.4)** — not decided: it belongs to step 10. The bailout bound (Step 7)
  limits restarting's cost meanwhile.
- **Upgrading V8** — not done. The hosts already run newer nodes (24 on uu, likely 26 on bling), on which captures are
  skipped; an upgrade experiment would start from `scripts/02-regenerate-bytecode-table.sh` with V8 13.6.
- **Checks mid's optimizer leaves (§9.6)** — not addressed: it is tjs task 6, a change to `packages/mid` and
  `packages/backend`, out of scope for this ticket without asking.

### What should be done in the future
- The checkpoint on Phase A's tree; the PR; Phase B.

### Code review instructions
- `apps/js/src/speculate.ts` (`SPECULATIONS`), `.gate.d/10-suites-packages.ts`, `tools/gate/test/same-plans.test.ts`
  (difference 5), `tools/gate/test/plan.test.ts` (the comment above `EXPECTED`).
- `npm run gate -- test --base 7f56903`.

## Step 11: Phase A's checkpoint passes; Phase B step 1, the width of a tagged value, measured and decided

Phase A's final tree passed the gate's `checkpoint` on uu and bling: every workspace's tests, apps/js and apps/wasm on
both architectures. Following the user's standing preference of one PR per ticket (the handoff asked for one per phase),
Phase B continues on the same branch. Its first step is a measured decision: the library's tagging became a parameter,
the same NumberAdd was built both ways, and a timed run on uu's reserved CPU decided for an i64 with 32-bit Smis.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** Close Phase A with the checkpoint; handoff Phase B step 1.
**Inferred user intent:** Same as Step 2; one PR for the ticket ([[progress-over-prs]] in the assistant's memory: "The
default is one PR per ticket, opened when the ticket is finished").
**Commits (code):** e5bcc46 (the tagging parameter, the measurement script), cb66c7e (the decision).

### What I did
- `npm run gate -- checkpoint --base 7f56903` on 9424106's tree (r1568).
- `src/rtq/heap.ts`: `Tagging`, `I32_TAGGING`, `I64_TAGGING`, `TAGGINGS`, `TAGGING` (now i64), `fieldsOf`,
  `isSmiNumber`; `HeapView` takes a tagging and holds tagged values as numbers or BigInts.
- `src/rtq/lib.ts`: `RuntimeModule(tagging)`, `m.tagged`; the tag helpers build i32 or i64 ops: `isSmi`,
  `smiUntag`, `smiTag` (new), `trySmiAdd`, `address`, `tagPointer`, `loadTaggedField`, `numberFromInt32` (new), the
  map store in `allocateHeapNumber`. `number.ts`: NumberAdd's signature is `[m.tagged, m.tagged]`.
- `test/rtq.test.ts`: its four tests under each tagging; the grid has both Smi ranges' bounds.
- `ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/scripts/04-tagged-width.ts`: three loops in mid beside NumberAdd (sum, int32 pairs from an LCG, Smi-only), compiled
  through `optimizeMid` and the Wasm backend, timed; each loop's count of boxed values checked against a replica.
- The timed run: a temporary `.gate.d/55-ctk038-tagged-width.ts` (not committed, removed after) replaced the timing
  family's command with the script under `tools/uu/timed.sh`; then `OUT=… bash tools/bench/uu.sh ctk038-tagged-width-1
  --n 2000000 --repeats 9`. The results are in `sources/timing/`.

### Why
- **Loops inside WebAssembly**: an i64 export takes and returns BigInts from JavaScript, which would charge the i64
  layout for a conversion no compiled caller pays.
- **Counts checked before times**: a loop that does not do what it claims would time nothing useful.
- **i32 kept as an alternative**: the wider value's cost is memory per tagged field, which needs objects (step 6) to
  measure; the parameter keeps that measurement one script away.

### What worked
- r1568: `PASS checkpoint ctk-038/js … after 5:40: 17 items`, among them `test/apps/js @x64 uu checks-off 106 (24
  skipped), checks-on 106`, the same `@arm64 bling`, `test/apps/wasm @arm64 bling 274`, `test/apps/c @x64 223 (1
  skipped)`, `test/tools/gate 211 (5 skipped)`.
- r1652 on uu: `cpu 15 at 3794 MHz`, before and after; `other reserved CPUs during the run: cpu12 1.8% …`; 9 repeats,
  spread (max/min) at most 1.007.

  | tagging | workload | boxed values | bytes allocated | ns/iteration (median) | min |
  |---|---|---:|---:|---:|---:|
  | i32 | sum | 1,953,659 | 31,258,544 | 4.83 | 4.83 |
  | i32 | int32 pairs | 3,622,552 | 57,960,832 | 10.51 | 10.48 |
  | i32 | small | 0 | 0 | 3.02 | 3.01 |
  | i64 | sum | 1,934,464 | 30,951,424 | 4.81 | 4.81 |
  | i64 | int32 pairs | 498,935 | 7,982,960 | 6.57 | 6.57 |
  | i64 | small | 0 | 0 | 3.08 | 3.07 |

  Module bytes: i32 766, i64 667 (`numberFromInt32` is one shift with i64).
- `npm test` after the parameter: `ℹ pass 110 / ℹ fail 0 / ℹ skipped 24` in each mode (node 24).

### What didn't work
- The script's first local run: `Error: i32 pairs: 362122 boxed values, the replica says 311962`. The replica boxed a
  result only when the sum left the Smi range; NumberAdd returns a HeapNumber whenever an operand is one (V8's rule, as
  rtq.test.ts asserts). The replica was wrong, the loop right; with the rule applied, every count matched.

### What I learned
- The sum workload is no discriminator at this size: past 2³¹ both layouts box every result. The int32-pairs workload
  is where the layouts differ, and it is the case that matters for code tjs compiles.
- An i64 layout makes `numberFromInt32` a shift with no branch and no allocation; that is where most of the 1.6× comes
  from (the i32 layout boxes about half of the random int32 inputs before adding them).

### What was tricky to build
- `trySmiAdd` on i64 Smis: the tag bits of both operands are zero, so the tagged sum is the tagged result, and the Smi
  range overflows exactly when the i64 addition does; the xor-and-sign test carries over unchanged.

### What warrants a second pair of eyes
- Keeping `I32_TAGGING` alive is a choice against the repository's "replace, don't keep old options" rule; the reason
  is the open memory question. Dropping it is a two-line change if the reviewer prefers.
- The timing family was replaced through an uncommitted `.gate.d/` file; the command is in this step, the script and
  the results are committed.

### What should be done in the future
- rtq phase 1 (subtraction, multiplication, division, remainder, Float64ToNumber, ToInt32, comparisons, Oddballs, the
  harness, the native host), then phase 2.

### Code review instructions
- `apps/js/src/rtq/heap.ts` (Tagging), `apps/js/src/rtq/lib.ts` (the tag helpers), `ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/scripts/04-tagged-width.ts`.
- `node --conditions=ctk-source ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/scripts/04-tagged-width.ts --n 200000 --repeats 3` checks the counts anywhere.

## Step 12: rtq phase 1, the Number library's breadth, checked against the host on three engines

The library gained the rest of phase 1: Smi subtraction, multiplication, division and remainder with their exits,
Float64ToNumber, ToInt32, comparisons and Oddballs. The rtq document's harness exists now as `test/rtq-harness.ts`. It
runs every builtin on mid's interpreter, as WebAssembly and as native code through apps/wasm's host, on a grid and on
seeded random values. The first run was clean, so three faults were planted on purpose to show that each one fails
every engine.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** Phase B step 2 of the handoff: the rtq document's §10 phase 1 tasks.
**Inferred user intent:** Same as Step 2.
**Commit (code):** 698bc63 — "apps/js rtq phase 1: the Number library's breadth, tested against the host on three engines"

### What I did
- `src/rtq/lib.ts`: `trySmiSub`, `trySmiMul` (an i64 product, the Smi range test, the -0 exit), `smiDiv` (zero, -0,
  not-a-Smi exits; the smallest Smi divided by -1 goes to not-a-Smi before `i32.div_s` could trap), `smiMod` (zero and
  -0 exits), `float64ToNumber`, `float64ToInt32` (exact modulo 2³² in doubles), `numberToInt32`, `oddball`,
  `booleanFrom`, `compareTagged`, `initHeap`; a field at offset 0 (the map) is addressed as pointer - 1 with offset 0,
  since a memory offset cannot be negative.
- `src/rtq/heap.ts`: the Oddball map and the four Oddballs at fixed addresses (to_number at the HeapNumber value's
  offset, so a ToNumber of either reads the same place); `fixedObjects(tagging)`, one table written both by
  `HeapView.init` and by the runtime's `InitHeap`; `HeapView.oddball`, `HeapView.value`.
- `src/rtq/number.ts`: NumberSubtract, NumberMultiply, NumberDivide, SmiModulus, the five comparisons, NumberToInt32,
  Float64ToNumber, InitHeap. The binary ones share NumberAdd's typeswitch (`defineNumberBinary`), whose Smi fallback
  label is made only if the Smi path uses it.
- `test/rtq-harness.ts`: probes, `checkAgainstHost`, the three engines, `GRID` (36 values), `randomValues(seed)`,
  `operandLists` (every integral operand also boxed). `test/rtq-builtins.test.ts`: 8 tests.

### Why
- **Probes**: the engines take values differently (mid's interpreter: f64 as bits, i64 as BigInt; the native host:
  hex bit patterns) and none can receive a HeapNumber built outside it. A probe builds the operands inside the module,
  from doubles, and returns machine values only, so one list of calls serves all three engines.
- **Every integral operand also boxed**: V8's float paths make HeapNumbers holding integers (`0.5 + 0.5`), and the
  Smi fast paths must not be the only ones tested on integers.
- **The allocation pointer as a result** (the document's third check, heap consistency): it counts exactly what the
  probe and the builtin allocated, on every engine, the native one included.
- **SmiModulus only**: the remainder of doubles needs fmod, which is not a mid op; it belongs with the rest of the
  Number runtime in phase 4.

### What worked
- First full run: every value check passed on the three engines and both taggings; only the planned count assertion
  failed (`AssertionError [ERR_ASSERTION]: 26477 checks` and `31803 checks`, against a guessed `> 40_000`). It became
  a per-spec "checked something" assertion.
- Planted faults, each run alone:
  - `f64.add` for `f64.sub` in NumberSubtract: `interpreter, i32 tagging: NumberSubtract(0, 1 (boxed)): heapNumber 1,
    want -1`, the same on WebAssembly and native, both taggings (`ℹ fail 6`).
  - trySmiMul without its -0 exit: `NumberMultiply(0, -1): smi 0, want 0` on all six (the message printed -0 as 0;
    fixed to print `-0`).
  - one HeapNumber too many in NumberMultiply's float path: `NumberMultiply(0, 0 (boxed)): allocated 48 bytes, want
    2 HeapNumbers`.
- `npm test`: node 24.18.0 `ℹ pass 118 / ℹ skipped 24` in each mode; node 22.23.5 `# pass 142` in each mode.
- `npm run gate -- test --base 7f56903` (r1657): `PASS … 16 items, 3 run`; `test/apps/js @x64 uu checks-off 118 (24
  skipped), checks-on 118` and the same `@arm64 bling`; the 13 typechecks and `test/tools/gate 211`.

### What didn't work
- Nothing beyond the count assertion above.

### What I learned
- A clean first run of a new harness proves little; the planted faults are what showed that the value, the
  representation and the allocation checks each have teeth.
- With the i64 tagging every int32 is a Smi, so `float64ToNumber` needs no range test there; with i32 it needs one.

### What was tricky to build
- `float64ToInt32`: the truncated value modulo 2³² computed in doubles (`t - floor(t / 2³²) * 2³²`), each step exact
  because 2³² is a power of two and every intermediate is an integer below 2⁵³ or a power-of-two multiple; the result,
  in [0, 2³²), goes through `i64.trunc_sat_f64_s` and `i32.wrap_i64`.
- trySmiMul's -0: the product is 0 and one operand negative (`(x | y) < 0`), which a Smi cannot hold.

### What warrants a second pair of eyes
- `compareTagged` compares tagged words as signed integers; it is right for two Smis (the tag shift keeps order) and
  for identity, and wrong for anything else, which only the callers' typeswitch rules out.
- The probes allocate the boxed operands themselves; a builtin that returned an operand's HeapNumber instead of a new
  one would be counted as one allocation short.

### What should be done in the future
- rtq phase 2: the compiler (ast, syntax, types, check, externs, lower), `runtime/number.rtq`, the differential test
  against number.ts, ten error-message tests, `rtq check` and `rtq mid`.

### Code review instructions
- `apps/js/src/rtq/lib.ts` (the Smi section and "numbers from machine values"), `apps/js/test/rtq-harness.ts`.
- `node --conditions=ctk-source --test apps/js/test/rtq-builtins.test.ts`; `CTK_JS_RTQ_SEED=n` changes the random
  values.

## Step 13: rtq phase 2, the compiler for the core language, and runtime/number.rtq

The runtime language now has a compiler: a parser for the whole grammar of the rtq document §8; a checker for the core
(types, unions and narrowing, classes as layouts, the four kinds of callable minus extern runtime, labels, typeswitch,
if, while, let and const); and a lowering onto the library. `runtime/number.rtq` holds NumberAdd as the document gives
it, and eight more builtins in its shape. Each compiles to the same mid that number.ts builds by hand, and agrees with
the host on all three engines.

### Prompt Context
**User prompt (verbatim):** see Step 2. Mid-step the user asked "so we ginished the first part?" and "did you write a
vault report about ign / ignition IR?"
**Assistant interpretation:** Phase B step 3, the rtq document's phase 2. The questions were answered in the session:
Phase A finished (checkpoint r1568), and no vault report yet, since the request was one report once the work is
finished, with ign as a major part of it.
**Inferred user intent:** Same as Step 2; the user is tracking progress and expects the vault report.
**Commit (code):** 79b31b3 — "apps/js rtq phase 2: the compiler for the core language, and number.rtq"

### What I did
- `src/rtq/ast.ts` (250 lines), `syntax.ts` (479), `types.ts` (140), `check.ts` (644), `externs.ts` (39),
  `lower.ts` (381), `cli.ts` (59), `sources.ts` (14); `runtime/base.rtq`, `runtime/number.rtq`.
- `src/rtq/lib.ts`: `LabelSsa` (mid's `SsaBuilder` with `adopt(block)`), `Rt.ssa`; `Rt.label(name, types, open)`,
  `Rt.seal`; `goto`, `branch` and `branchOut` record their edges with it; `bind` seals unless the label is open.
- `src/rtq/number.ts`: InitHeap split out (`defineInitHeap`), so a probe module can take its builtins from rtq.
- `test/rtq-harness.ts`: `buildProbeModule(tagging, define, specs)`; `test/rtq-compiler.test.ts`, 32 tests.
- `npm run js -- rtq check|mid`; README rows and commands.

### Why
- **Side tables, not a typed tree**: the checker records types, operators, callees and case tests in maps keyed by
  node, so the tree stays the parser's and the lowering walks the same nodes.
- **Rt owns the SSA hooks**: extern bindings and library macros make labels and edges themselves; if the lowering
  wrapped only its own jumps, the builder would miss the library's edges. Rt is the one place every edge passes.
- **Seal at bind**: in library code and in the lowering, every jump to a label is built before the label is bound, with
  one exception, a loop header, which the lowering makes open and seals after the back edge.
- **Map tests left to phase 3**: a typeswitch case needs only the low bit when what is left is Smi plus one class
  family; anything finer needs the class's map, which phase 3 generates. The checker says so instead of guessing.
- **The literal Smi range is 31 bits under both taggings**, so a source means the same under either.

### What worked
- First run: 28 of 32 tests passed; number.rtq's mid equalled number.ts's for all nine builtins under both taggings on
  the first try.
- `npm run js -- rtq check`: `ok: base.rtq, number.rtq: 4 classes, 9 builtins, 0 macros, 18 extern macros`.
- `npm run js -- rtq check runtime/number.rtq bad.rtq` (the §8 mistake): `bad.rtq:2:29: b.value: b has type Number,
  and Number has no field value (HeapNumber has; use a typeswitch or Cast<HeapNumber>)`, exit 1.
- Planted value-preserving change, `b.value * 1.0` in NumberAdd: `✖ every builtin of number.rtq verifies, and has the
  mid number.ts builds … AssertionError [ERR_ASSERTION]: NumberAdd` under both taggings, while the 30 other tests,
  every value check among them, passed.
- `npm test`: node 24.18.0 `ℹ pass 150 / ℹ skipped 24` each mode; node 22.23.5 `# pass 174` each mode.

### What didn't work
- `tsc`: `src/rtq/check.ts(513,58): error TS2367: This comparison appears to be unintentional because the types
  '"tagged"' and '"machine"' have no overlap.` `isMachine(t, name)` was a type guard, so a false answer for one name
  narrowed `t` to a tagged type. It returns a plain boolean now.
- A smoke script in the scratchpad: `Cannot find package '@go-go-golems/compiler-toolkit'`; packages resolve only
  inside the workspace, so the checks went straight into the test file.
- First test run, four failures, all in the tests:
  - number.rtq took 143 s per tagging: the random values went to `operandLists` without pairs, so it made all
    400 × 400 pairs; paired as in rtq-builtins, 3 s.
  - `Hypot2`: `actual: 4627730092099895296n, expected: 25`: mid's interpreter returns an f64 as its bits.
  - mistake 3 expected a return-type error, and the checker rightly stopped at the argument before it
    (`argument 1 of SmiToFloat64, SmiUntag(a): int32 is not Smi`); the case became `return SmiUntag(a)`.
  - mistake 12: the cycle is reported at 7:10, the call that closes it (`Odd` calling `Even`), not at 3:10; the
    expectation moved.
- Second run: `Clamp(42, 0, 10)`: `actual: 0, expected: 10`; my test body took the `||`'s right side as intended code.
  Rewritten so the `||` guards a division by zero, its actual purpose.

### What I learned
- Because the library is the contract, the compiler's output could be compared with hand-written code exactly: the
  same Rt calls in the same order give the same mid, so a difference in shape is a difference in lowering.

### What was tricky to build
- `otherwise goto` and `otherwise return`: the failure path is lowered in a fresh label after the call, and building
  then returns to the block the call continues in (`b.at(here)`), whose SSA definitions are untouched.
- Macro returns: each `return` jumps to a label with one parameter of the result's mid type, bound after the body; the
  caller's `b.loc` is restored after the inlined body so later values of the statement are attributed to the caller.

### What warrants a second pair of eyes
- `LabelSsa.adopt` writes `SsaBuilder.incoming` from a subclass, as translate.ts's `RegSsa` already does; a method on
  SsaBuilder itself would be cleaner, but it is in packages/mid, outside the handoff's scope.
- The checker stops at the first error; `rtq check` reports one at a time.
- `deferred` parses and does nothing yet: marking cold blocks needs the backends' layout predicate (packages/backend).

### What should be done in the future
- Phase 3: classes (generated heap constants, `new`, `Cast<T>`, map tests); phase 4: context, effects, generics,
  extern runtime. Then the PR for the ticket, and the vault report.

### Code review instructions
- `apps/js/src/rtq/lower.ts` (the header lists each construct's lowering), `check.ts`, `lib.ts`'s control section.
- `npm run js -- rtq mid --fn NumberAdd -O --tagging i32` against the document's §3 listing.
- `node --conditions=ctk-source --test apps/js/test/rtq-compiler.test.ts`.

## Step 14: the final checkpoint, PR #37, and the vault report

The ticket's final tree passed the gate's checkpoint on uu and bling. The branch went up as one pull request for both
phases, with the handoff's "Report back" items in its description. The project report the user asked for is in the
go-go-parc vault, committed and pushed alone.

### Prompt Context
**User prompt (verbatim):** "once finished,  write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault
when done (go-go-parc vault)." (Step 8), and Step 2's request.
**Assistant interpretation:** Close the ticket: the full gate once on the final tree, one PR, the vault report.
**Inferred user intent:** A reviewable PR with its evidence, and a durable written account of the work.

### What I did
- `npm run gate -- checkpoint --base 7f56903` on 79b31b3's tree (r1667).
- `git fetch origin`: `origin/main` still at 7f56903, so no rebase was needed. `git push -u origin ctk-038/js`;
  `gh pr create` → https://github.com/go-go-golems/compiler-toolkit/pull/37. The description lists what was done,
  the test counts, the gate results, the tagged-width measurement and decision, the departures from the three
  documents by section, and the questions left open. It also tells the coordinator that the branch changes
  `tools/gate`'s tests and simulation data.
- Vault: `Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - ctk-js Milestone 1 - V8's Bytecode as an SSA IR,
  Integer Functions Compiled Through mid, and a Runtime Language With Its First Compiler - A Technical Deep Dive.md`.
  It follows `sum` through every stage with the real outputs of `bytecode`, `ir`, `tjs --raw`, `tjs`, `mid -O`,
  `run --compiled --stats --check` and `call`. The vault had no unpushed commits (`git log origin/main..HEAD` empty);
  only the report was staged (98270b3) and pushed. The two untracked files under `Research/2026/11/26/` were not
  touched.

### What worked
- r1667: `PASS checkpoint ctk-038/js (r1667) … after 1:32: 17 items, 3 run, 0 shared, 14 already proven`;
  `test/apps/js @x64 uu checks-off 150 (24 skipped), checks-on 150 (24 skipped)`, the same `@arm64 bling`;
  `test/apps/wasm @arm64 bling 274`, `test/tools/gate 211 (5 skipped)`.

### What didn't work
- Nothing.

### What I learned
- `sum(100000)` shows the whole bailout path in one program: the sum passes 2³¹ − 1 when `s = 2,147,450,880` meets
  `i = 65,536`. The three compiled engines trap, and the interpreter gives node's `4999950000`.

### What should be done in the future
- After review: rtq phase 3 (classes, map tests, generated heap constants), tjs task 4 (result ranges; `ifFalse`'s 71
  checks as the measurement), `deferred` in the backends' cold-block layout.

### Code review instructions
- PR #37; the diary's Steps 2–13 map one-to-one onto its commits.

## Step 15: the packages follow-ups: SsaBuilder.adopt, cold blocks for rtq's deferred, and overflow branches (tjs task 6)

The three items PR #37 left for `packages/` are done, each designed first in a design document of the ticket and then
built with its tests. A front end now hands its own blocks to mid's SSA builder through a public method. rtq's
`deferred` marks blocks cold: the toolkit carries the mark through lowerings, the three native backends lay those
blocks out last, and mid's inliner does not count them. And tjs's overflow checks are mid predicates that x86-64
selects as the operation and `jo`, measured on `sum`.

### Prompt Context
**User prompt (verbatim):** "why only 154 of 191? node 24 is because uu doesn't have node 22? You can do the packages
canges, btw."
**Assistant interpretation:** Answer the two questions (done in the conversation), then do the three changes to
`packages/` that the handoff had kept out of scope: SsaBuilder's hook, `deferred` in the backends, tjs task 6.
**Inferred user intent:** Finish what the milestone deferred only because of scope, on the same branch and PR.
**Commits (code):** 7c6a22e (design), 721f18f (adopt), b57bd97 (cold blocks), 2580626 (design as built), d29a7b3
(overflow predicates).

### What I did
- Design first: `docmgr doc add --ticket CTK-038 --doc-type design-doc` (design-doc/01, "Packages follow-ups"), committed
  before any code (7c6a22e), with a note at the tjs document's §8.2 that the two-result overflow op is superseded.
- **SsaBuilder.adopt** (packages/mid/src/ssa.ts): `newBlock` calls it; apps/js's `LabelSsa` subclass is gone (rtq's
  `Rt` holds a plain `SsaBuilder`), and `RegSsa.newBlock` calls `adopt`. Test: a loop built from `b.block` and `adopt`
  gives the `newBlock` loop's parameters and results.
- **Cold blocks**: mid's `COLD` side table (`mid.cold`) and `isCold`. The toolkit now copies a block's side-table
  entries through `clone` and through `tk.lower` (a value's entries do not cross a lowering); docs/guide.md §12 and the
  reference say so, and design.md §5 records the decision. x64, a64 and rv32 lay out a block last when it ends in
  `trapc` or is marked cold. The inliner decides `maxCallee` by a callee's hot size; copies stay cold. rtq's lowering
  marks a deferred if-body or try label and everything built inside it (`Rt.cold`, `Rt.markCold`).
- **Overflow predicates** (tjs task 6): `i32.add_overflow`, `i32.sub_overflow`, `i32.mul_overflow` in mid (pure, exact
  evals, mid-only). `legalizeMid` expands them, reusing the plain op its block computes before the predicate;
  `legalizeMidWith({ overflow: 'branches' })` keeps branch-only ones. x86-64: `ovf` (value: the operation on r11, then
  `seto`) and the terminator `bro` (add/imul on r11 or cmp for sub, then `jo`), immediates for constants.
  `compileMid` keeps them on x86-64 (`overflowBranches: false` turns it off); AArch64 expands. The tjs lowering emits
  them. New corpus program `overflow.js` (checked add, sub, mul in every operand form).
- scripts/05-overflow-sum.ts: builds `sum` both ways with a C `bench_run` and checks both against the interpreter.

### What worked
- `sum`'s loop body, from scripts/05's build: with the predicates `lea ecx, [rax + rdx]; mov r11d, eax; add r11d, edx;
  jno`; expanded `lea ecx, [rax + rdx]; xor eax, ecx; mov rsi, rdx; xor esi, ecx; and eax, esi; cmp eax, 0; jge`. Both
  return 2147450880 for sum(65536), as the interpreter does.
- With `deferred`, rtq's slow region moves after the fast path's `ret` and the branch flips (`jge` to `jl`).
- Planted faults fail the tests: an inverted `bro` (`sum(1)` traps), a wrong immediate multiply (`triple(715827883)`
  does not trap); the toolkit's block-entry test fails without the change.
- Suites: toolkit 52 (sources and dist), mid 67, backend 13, apps/js 156 + 25 skipped on node 24 and 181 on node
  22.23.5, each in both modes. Gate r1674: `PASS test ctk-038/js (r1674) … after 2:23: 812 items`; apps/js 156 (25
  skipped) on uu and bling.

### What didn't work
- scripts/05's first build: `Error: sum(0, 10) is 0 on the interpreter, not 45`. `sum` takes one parameter (n), no
  receiver; fixed.
- `tjs.test.ts`: `34 !== 26`, the corpus's count of integer functions, which the new program raises by 8.
- The design doc's first version had each backend's selection copy the cold mark; the toolkit's lowering does it once
  (2580626 records the change).
- The timed run of `sum` on uu (r1693) was cancelled at the user's request after 44 minutes in the queue: "cancel the
  timing run on gate, we don't care" and "we don't care about timing for any of this work, only once significantly
  bigger packages start working". The instruction counts above are the result; no times were taken.

### What I learned
- No GVN runs after `legalizeMid`, so an expansion there must reuse the existing plain op itself or compute it twice.
- `at(n)` in .gate.d is a minimum; apps/js's is 156 now.

### What warrants a second pair of eyes
- `tk.lower` copying block side-table entries is a toolkit behaviour change (additive; documented in the guide and in
  design.md's decisions).
- `bro` uses r11 inside a terminator, as `brinb` already does.

### What should be done in the future
- AArch64's selection of the predicates (`adds wzr` / `b.vs`, `smull` + compare).
- The follow-on work is CTK-039 to CTK-045 (compiling all of ign), planned and started 2026-12-08.

### Code review instructions
- packages/mid/src/{ssa,ir,legalize,verify}.ts and opt/inline.ts; packages/toolkit/src/{ir,lower}.ts;
  packages/backend/src/{compile.ts,x64/{ir,select,emit}.ts,*/emit.ts}; apps/js/src/{lower.ts,rtq/{lib,lower}.ts}.
- `node --conditions=ctk-source ttmp/…/scripts/05-overflow-sum.ts build --dir /tmp/x` prints both loops.
