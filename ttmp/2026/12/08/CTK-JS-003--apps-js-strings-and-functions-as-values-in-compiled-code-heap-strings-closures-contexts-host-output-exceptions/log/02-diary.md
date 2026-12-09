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
**Commits:** 7f4df5d… (merge of ctk-039/packages; see `git log`), dec0449 (rtq phase 3), 9574136 (WIP), a533a29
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
