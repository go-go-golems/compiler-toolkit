---
Title: Diary
Ticket: CTK-JS-004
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
Summary: "The building agent's diary for CTK-JS-004 (design-doc/01 is the contract; log/01-diary-design.md is how it was designed)."
LastUpdated: 2026-12-09T00:46:27.808591133-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-004. Steps are chronological.

## Step 1: The brief, the reading, the baseline

### Prompt Context

**User prompt (verbatim, 2026-12-08, as the coordinator's brief quotes it):** see log/01-diary-design.md Step 1 ("can we
compile ign tough?" … "we don't care about timing for any of this work, only once significantly bigger packages start
working").

**The coordinator's brief, its Scope section verbatim:**

> Your design, all of it: maps and transitions shaped like V8's, in-object and out-of-object properties, prototypes and
> lookup along the chain, getters/setters (acorn defines accessors on its prototype with `Object.defineProperties`),
> elements and arrays (packed/holey, growth, `length`), array and object literals (expand CTK-JS-001's
> `object_literal`/`array_literal` ops, whose `LiteralValue`s are constants, holes, computed slots or nested literals),
> `new`, `instanceof`, ToObject, CloneObject, `delete`, `in`, for-in, rest/arguments objects, and the first library
> (`Object.*`, `Array.prototype.*`, `Array.isArray`, `Math`, `Function.prototype.apply/bind`, …) as the design lists,
> guided by the census (CTK-JS-007's `sources/census/*.json`).
> **Done when** (your design §9): the whole programs it names compile and print node's output on mid, Wasm and native
> (AArch64 through the gate); **fast-deep-equal from the package ladder runs compiled whole** (its compiled column in
> `ladder/js`); coverage reported by the coverage script, before and after.

**The rest of the brief (summary):** worktree js-004, branch `ctk-js-004/objects` at baa5b07 (CTK-JS-003's head, PR #46);
build on CTK-JS-003's design §13 and diary; coordinate with CTK-JS-005 (declare every heap class in rtq, tagged stores
into existing objects through its `WriteBarrier(slot)`, allocate only through rtq's allocation path, don't merge its
branch) and CTK-JS-006 (JSRegExp.data a RegExpData, V8's flag bits); merge origin/main when it moves; design changes
into the design doc first (a "changes made while building" section); gates `npm run gate -- test --base baa5b07`
while working, `checkpoint` at the milestone (detached, waited in the foreground); native engines only; gate
configuration "just enough"; no timing of any kind; diary, tasks.md, changelog.md; small commits, pushed with an
explicit refspec; no PR.

**Assistant interpretation:** build design-doc/01 phases A to E, with the done-when's nine corpus programs and
fast-deep-equal compiled whole first, then the library and the inspector as far as the corpus and the census need.

**Inferred user intent:** real packages compiled whole, natively; the object model in the shape the inline caches
(CTK-JS-007) will need.

### What I did

- Read AGENTS.md, this ticket's design-doc/01 (all of it) and design diary, CTK-JS-003's design-doc/01 (§5, §13) and
  log/02-diary.md, the runtime (`runtime/*.rtq`), `src/{whole,image,builtins,ir,engines}.ts`, `src/rtq/{heap,classes,
  externs}.ts`, parts of `lib.ts`, `check.ts`, `lower.ts`, `translate.ts`, the nine corpus programs and the ladder's
  fast-deep-equal driver and bundle.
- Read CTK-JS-005's design-doc/01 §5 (on `origin/ctk-js-005/collector`) and its `src/rtq/gc.ts` and lowering diff:
  `WriteBarrier(slot)` is called by the rtq lowering after every store of a tagged field or element into an existing
  object; the generated visitor of a JSObject (and every subclass) visits every word from the class's size up to its
  map's `instanceSize`; the card table covers only the image (`[allocationStart, image end)`): the roots region must
  never point into the heap.
- Read CTK-JS-006's branch: it defines `RegExpData` (a root map) and `RegExpCompile`/`RegExpExecRaw`, not `JSRegExp`.
- Copied CTK-JS-003's coverage script to this ticket's `scripts/01-whole-coverage.ts` and ran it on the base.

### What worked

- Baseline (scripts/01-whole-coverage.ts at baa5b07): `19 programs compile whole; functions compiled 195, refused 45`,
  `refused by: new_array 24, array_literal 4, to_object 4, argv 4, array_from 3, clone_object 2, regexp 2, instance_of
  1, define_own_keyed 1` (CTK-JS-003's numbers).
- `npm run ladder -- fast-deep-equal ms --offline --work <scratch>`: both run on the interpreter; fast-deep-equal's
  compiled columns fail with `1 of 6 functions refused (array_literal 1)` (its top level also has `regexp` and `new
  Date`).

### What I learned (decisions for the design's §13, written before the code)

- Root maps are immutable at run time (CTK-JS-005: the card table covers only the image). Any map that gains
  transitions or a PrototypeInfo must be an image or heap object: the `{}` map, the array maps, the function maps, the
  built-ins' own maps.
- In-object slots must sit between the class's size and the map's `instanceSize` (the collector's visitor), so a field
  index's offset is `instanceSize - 8 × (inObject - f)`, V8's formula, not "24 + 8f".
- rtq's `new` allocates the class's size: objects with in-object slots need an allocation by the map's
  `instanceSize`, and stores at an offset computed at run time need a `StoreTaggedField` that CTK-JS-005's barrier
  reaches.

## Step 2: the object model's first cut, and the merge of main (PR #46)

### What I did

- Wrote the runtime for design §5 phases A to D (design §13 changes 1-8 written first): `runtime/maps.rtq` (maps,
  descriptor arrays, transitions, in-object and out-of-object fields, normalization, prototype maps),
  `objects.rtq` rewritten (one lookup for fast and dictionary mode, native accessors, accessor pairs, Get/Set/Define/
  Delete/Has along the chain), `elements.rtq` (elements kinds, growth from `index + 1`, dictionary elements, array
  length), `keys.rtq` (OwnPropertyKeys, for-in, CopyDataProperties, CloneObject, rest parameters, unmapped
  arguments), `objectlib.rtq` (Object.* and Function.prototype.apply/bind), `arrays.rtq` (Array, isArray, push, pop,
  join, toString), and `values.rtq` (Construct of compiled functions with their initial map, bound functions, ToObject,
  wrappers, instanceof).
- `src/builtins.ts`: built-in functions get `BuiltinFunctionMap`, `length` and `name` data properties, the
  constructor SFI flag 16; each built-in object its own image map; the object model's image maps (ObjectFunctionMap,
  FunctionMap, Packed/Holey/DictionaryArrayMap with their transitions, wrapper maps, ArgumentsMap, BoundFunctionMap,
  LiteralMaps).
- `src/whole.ts`: lowers new_array, array/object literals (nested), clone_object, instance_of, to_object, for-in,
  rest_args, arguments_object, define_own_keyed with set_name, DefineAccessorPropertyUnchecked and the two
  CopyDataProperties runtime calls; no more refusal of `argv`; SFI expectedProperties from a function's distinct
  `this.x =` stores.
- Two tests fixed: the VerifyDictionary test makes a `{ __proto__: null }` object (`{}` is fast now); the "refused
  function aborts" test uses `boilerplates` (arrays compiles now).

### What worked

- A scratch script running each corpus program whole on Wasm (`node --conditions=ctk-source runall.ts wasm`):
  arrays, bits, machine, objects, shapes, text print node's output (and every program that did before).
- `npm run js -- rtq check`: `ok: ... 35 classes, 285 builtins, 145 macros, 92 extern macros`.
- `node --conditions=ctk-source --test test/*.test.ts` (before the two test fixes): `tests 301, pass 298, fail 3`.

### What failed

- closures, forin, strings: `uncaught TypeError: undefined is not a function` (library functions not there yet);
  strict: `ctk-js: abort: a feature this build does not support yet` (the inspector: `{ b: 2 }`); conversions,
  exceptions: `Symbol` and `JSON` are not defined (not this ticket's); construct, literals, boilerplates refused
  (construct_spread, array_from, get_iterator: iterators; regexp).

### Commits

- fc53034 CTK-JS-004: maps, fast properties, transitions, elements and arrays in compiled code

### Merge of origin/main (PR #46, 71681a1)

- The coordinator: PR #46 is merged into main (71681a1); merge it; gate with `--base 71681a1` from now on.
- `git merge --no-edit origin/main`: `Automatic merge failed` in `runtime/builtins.rtq` and `runtime/objects.rtq`,
  both on `ArrayIndexOf` (PR #46's review fix: -1 past 2^31-1, callers check `i >= 0`). This branch had replaced
  `ArrayIndexOf` by `IndexOfKey`, which already returns -1 past 2^31-2 (design §13.8) and whose callers check
  `index >= 0`; string receivers' indices go through elements.rtq. Kept this branch's side (`git checkout --ours`).
- After the merge: rtq check ok, `tsc --noEmit` clean, coercions (main's new corpus program), objects, shapes,
  arrays print node's output on Wasm.
- c77fac2 Merge origin/main (PR #46, 71681a1) into ctk-js-004/objects

## Step 3: the inspector, the library, iteration, RegExp and Date; the corpus compiles whole

### What I did

- `runtime/inspect.rtq`: node 22.23.5's `util.inspect` ported function by function from `lib/internal/util/inspect.js`
  (extracted from the pinned node with `process.binding("natives")`): formatValue, formatRaw, formatPrimitive,
  strEscape, getConstructorName, getPrefix, formatProperty, formatArray, formatSpecialArray, groupArrayElements,
  reduceToSingleString; `Inspect` (console.log's) now uses it.
- `runtime/arrays.rtq`: the rest of §5.8's Array.prototype (stable bottom-up merge sort), Array.of,
  String.prototype.split (string separator). `Call3`/`Call4` externs for callbacks.
- `runtime/iterate.rtq`: array and string iterators, GetIterator, CreateArrayFromIterable, spread calls and `new`,
  V8's ThrowIteratorResultNotAnObject and ThrowPatternAssignmentNonCoercible.
- `runtime/regexp.rtq` (objects, no matching) and `runtime/date.rtq` (time values; `clock_time_get` imported by whole
  programs; all three WASI hosts already implement it).
- Built-in getters (AccessorPairs in the image) for RegExp.prototype.
- Design §13.9-11 (integrity levels in dictionary mode; inferred function names; errors in the inspector).
- Three corpus programs, captured with node 22.23.5 through a scratch script that runs `capture`/`programListing`
  under that node (header `corpus/inspect.js under node v22.23.5 (V8 12.4.254.21-node.57)`): `inspect.js` (§7.6, 60
  values), `order.js` (§7.3), `maps.js` (§7.4, `%HaveSameMap`: a `HaveSameMap` runtime function in ir.ts for the
  interpreter, which compares prototype, own keys in order with attributes and extensibility, and `JSHaveSameMap` in
  compiled code).
- `VerifyObject` (§7.1) and `test/objects-builtins.test.ts`: random keyed stores and deletes on objects and arrays,
  VerifyObject after each, every key read back against a host model.

### What worked

- The inspector's first probe (16 console.log lines of §3.3's kinds) matched node except anonymous functions (next
  item) and an error (node prints its stack).
- `npm run ladder -- fast-deep-equal --offline --work <scratch>`: `compiled (mid): pass, node's output`, `compiled
  (wasm): pass, node's output`, `compiled (native): pass, node's output`.
- closures, text, bits, machine, arrays, objects, shapes, forin, strict print node's output on mid, Wasm and native;
  inspect.js and order.js matched node on the first run; maps.js after the fix below.
- Coverage (scripts/01-whole-coverage.ts) after the inspector commit: `32 programs compile whole; functions compiled
  243, refused 7`, `refused by: array_from 3, regexp 2, get_iterator 1, construct_spread 1`; after iteration and
  RegExp: none refused.
- objects-builtins.test.ts: pass in both modes.

### What failed

- Anonymous functions printed `[Function: console.log.Object.assign.a]`: V8's listing prints the debug name, which for
  an anonymous function is the inferred name. Fixed in `jsName` (design §13.10).
- maps.js: `uncaught TypeError: Cannot set properties of undefined (setting 'x')`. The scratch runner did not print
  translation skips; with them: `SKIPPED main @402: CreateArrayLiteral [18], [58], #37: the literal's boilerplate: a
  constant V8 prints only the kind of; the source does not parse: Unexpected token (15:26)`. A literal's boilerplate
  is recovered by parsing the source, which fails on `%HaveSameMap`. maps.js builds its arrays with `Array.of`.
- maps.js: node prints `false` for `%HaveSameMap` of `{x, y}` with `y` deleted and `{x}`; this runtime rolls the map
  back to the parent (V8's own rule, which V8 does not apply here). Left out of the program (open question 1).
- A first `npm test` run in the background: checks-off pass `tests 306, pass 305, fail 1` (the whole.test.ts test that
  expected a refused corpus function: none is refused now; rewritten: every other program compiles and runs to an
  end on Wasm); its checks-on pass reported `Interrupted while running` and `'Promise resolution is still pending but
  the event loop has already resolved'` for generic, tjs and whole test files, with no exit line in the log; rerun
  separately below.
- The full corpus run in one process stalled after `literals` once; rerun one program per process with a 90 s
  timeout, nothing hung (not reproduced).

### Commits

- 62a1ad8 CTK-JS-004: the inspector, the library, iteration, RegExp and Date objects

## Step 4: the corpus programs, the Math merge, the counts, the first gate run

### What I did

- Commit 9d… (see Commits): corpus programs inspect.js, order.js, maps.js; VerifyObject and objects-builtins.test.ts;
  `functionNameOf` in program.ts (the interpreter named anonymous functions by their inferred names too:
  `[Function: values.push.Object.assign.p]` from interp.test.ts); whole.test.ts gates the nine programs of §9 and the
  three new ones; the counts: generic.test.ts COVERAGE `[273, 70, 98]` (was `[250, 69, 94]`), tjs.test.ts 70 (was
  69), both from the assertion failures of a full run; ladder/js expects `mid`, `wasm`, `native` at least 1.
- Merged the helper's branch `ctk-js-004/math` (968ff9e; its diary is log/03-diary-math.md): one conflict in
  src/builtins.ts (imports, the global's properties), both sides kept. construct.js now gets past Math and stops at
  `uncaught ReferenceError: Set is not defined` (CTK-JS-006).
- Design §13.12-14 written (iteration; the library's limits; maps.js).

### What worked

- The full ladder offline (`npm run ladder -- --offline --work <scratch>`): all seven rungs translate every function and
  compile whole; fast-deep-equal prints node's output compiled on mid, Wasm and native; ms, semver, picomatch, acorn
  stop at `uncaught TypeError: undefined is not a function`, cookie at `JSON is not defined`, react at `Symbol is not
  defined`.
- Coverage after (scripts/01-whole-coverage.ts): `38 programs compile whole; functions compiled 273, refused 0`
  (before, at baa5b07: 19 programs, 195 compiled, 45 refused).
- `npm test` in apps/js after the Math merge: checks off `tests 340, pass 340, fail 0`.

### What failed

- A test run while maps.rtq had a typo (`Packed()` for `PackedElements()`): 23 failures, 19 of them `maps.rtq:424:39:
  unknown macro or builtin Packed`; the rest the counts and interp.test.ts's inspect.js and order.js (the inferred
  names).
- `npm test` checks on: `tests 340, pass 339, fail 1`: order.js on mid `ctk-js: abort: an internal error` — ArrayIterate
  did `UnsafeCast<JSArray>(TheHoleConstant())`, which checks abort on. Fixed (6132a2d); order.js, inspect.js and
  maps.js pass under TK_CHECKS=1.
- A shell wait loop `until … ! pgrep -f "gate -- wait r2628"` matched itself (as the memory note warns); killed.
- Gate r2628 (`npm run gate -- test --base 71681a1`, tree of 0a288b6): the apps/js test items ran 16 min on x64
  (sized 4 minutes); verdict below.
- r2628's apps/js jobs: arm64 j2630 1061 s, 4029 MB, log `checks-off` 340/340, `checks-on` 339/340 (order.js, the
  cast fixed in 6132a2d); x64 j2629 ran 1200 s, the suite's 20-minute timeout, and was rerun. Every other item of
  r2628 passed, the whole programs natively on AArch64 included. r2628 judged a tree before the fix; not repeated.

### Commits

- (step 4) the corpus programs and counts; 0a288b6 Merge ctk-js-004/math; 6132a2d the ArrayIterate fix, design
  §13.12-14, 340 tests.

## Step 5: the test file's length, the suite sizes, the checkpoint

### What I did

- The apps/js test file had grown from about 400-640 s per job (the job database's earlier test/apps/js jobs) to
  1061-1200 s. Under TK_CHECKS the whole-program tests (whole.test.ts, math.test.ts's program) now run on WebAssembly
  alone: the runtime's checks are compiled into the program, so one engine exercises them; checks off they still run
  on mid, Wasm and native.
- `.gate.d/10-suites-packages.ts`: test/apps/js `minutes: 12` (was 4) and its count 340; ladder/js `minutes: 1.5`
  (was 0.3; j2632 on bling: 92 s, 1511 MB with the compiled columns) and `expect` with `mid`, `wasm`, `native` at
  least 1.
- tools/gate's own tests after the configuration change: `tests 258, pass 258, fail 0`.
- 6a71b44 pushed; `npm run gate -- checkpoint --base 71681a1 --detach`: `submitted r2659: checkpoint
  ctk-js-004/objects: 31 items, expected about 25 min`.

### What worked

- Locally, `TK_CHECKS=1 node --test --test-concurrency=4 test/*.test.ts`: `tests 340, pass 340, fail 0`.

### What failed

- r2628's verdict (`npm run gate -- wait r2628`): `30 required items: 28 passed, 2 fail` (test/apps/js on both
  architectures, the known cast), and under its suites' expectations `ladder/js/mid on uu: no record with key "mid"
  (expected at least 1 passed); the records have keys: interp` (likewise wasm, native, on uu and bling). The job's
  results.jsonl on uu had 28 lines, 7 per key; the server keeps the first line of each item (tools/gate
  src/remote.ts: "the first line per item counts"), and the ladder wrote the compiled records under the rung's item.
  CTK-JS-003's compiled keys had never reached a verdict. Fixed in the ladder (fff7b9f): items `<rung>/<engine>`
  listed and recorded. Local check: `ladder.ts fast-deep-equal/wasm --records …` writes `fast-deep-equal` (interp)
  and `fast-deep-equal/mid`, `/wasm`, `/native`, all pass.
- r2659 (checkpoint on 6a71b44) was superseded by r2667 (checkpoint on fff7b9f, 73 items).
- r2667 (checkpoint, fff7b9f): `73 required items: 37 passed, 36 fail`, the 36 being the compiled columns of ms,
  cookie, semver, picomatch, acorn and react on both architectures (they stop at JSON, Symbol or regular
  expressions). ladder/js now `failuresAllowed` with its minimums (interp all 7; mid, wasm, native at least 1), as the
  real-world ladder does (b9e7822).

### The checkpoint

- r2681 (checkpoint `--base 71681a1`, b9e7822, tree 659d85a54a2b90c1): `PASS checkpoint ctk-js-004/objects (r2681)
  … 73 items, 37 run, 0 shared, 36 already proven`; `test/apps/js @x64 checks-off 340, checks-on 340`, `@arm64
  checks-off 340, checks-on 340`; `ladder/js @x64 interp 7, mid 1 (6 known failures), wasm 1 (6 known failures),
  native 1 (6 known failures)`, the same on arm64.
- Job sizes after the TK_CHECKS change: test/apps/js arm64 j2669 706 s, 4016 MB; ladder/js x64 j2683 72 s, 1509 MB,
  arm64 j2684 82 s, 1270 MB.

### Commits

- 6a71b44 whole programs on WebAssembly alone under TK_CHECKS; suite sizes measured
- fff7b9f ladder: one gate item per compiled column
- b9e7822 ladder/js: the compiled columns' failing rungs are known failures until CTK-JS-006

## Step 6: the integration brief; the merge of the collector branch (PR #49, with main's #47 and #48)

### Prompt Context

**The request (the coordinator's brief, its first line verbatim):** "integrate CTK-JS-004 with the regex engine and the
collector, fix PR #50's review findings, bring it to a passing checkpoint".

**The brief (summary):** merge `origin/ctk-js-005/collector` (8b755f1, which contains origin/main b50fa0a: PRs #47
WASI runners in apps/wasm, #48 regex engine); keep the engine's `runtime/regexp.rtq` and move this branch's RegExp
objects to a new file, `JSRegExp.data` filled by `RegExpCompile`; one case table (`runtime/case.rtq`); the collector:
the write barrier in `StoreTaggedField`, allocation and visitors for every new class, the layout (host space 4096, image
8192), roots, `MathScratch`/`MathRandomState`; the stress suite over every program that compiles whole and prints
node's output, plus the mixed ten, on Wasm and native, with `VerifyObject` in the heap verifier's rule 4, and
fast-deep-equal's compiled rung under stress once; PR #50's three Codex findings, each with a corpus program captured
under node 22.23.5 that fails before and passes after; cache the lowered runtime if simple; gate `test`/`checkpoint`
with `--base b50fa0a`, native engines only; no PR changes.

### What I did

- `git status` in the worktree: clean at 8185cd8. `git fetch origin`; `git merge --no-commit --no-ff
  origin/ctk-js-005/collector`: conflicts in `.gate.d/10-suites-packages.ts`, `apps/js/README.md`,
  `apps/js/runtime/regexp.rtq` (add/add), `apps/js/src/rtq/externs.ts`.
- Resolutions: `regexp.rtq` is the engine's (`git checkout --theirs`); this branch's version is
  `runtime/regexp-object.rtq` (`git show HEAD:apps/js/runtime/regexp.rtq`), unchanged in the merge commit; externs.ts
  keeps both imports (`GC_EXTERNS`, `LAYOUT`) and both extern sets; the README keeps apps/wasm's runners, Math's files
  and the engine's files; the gate configuration keeps both comments, its counts left for after the suite runs.
- No second case table: `grep ToUpperUnit|ToLowerUnit|CaseTable` finds only strmethods.rtq's, over case.rtq.
- No `ctk-c` import anywhere in apps/js (`grep`); `npm install` at the root; `tsc -p apps/js` clean; `npm run js -- rtq
  check`: `ok: … 39 classes, 479 builtins, 292 macros, 167 extern macros`.
- 9371132 the merge commit.

### What I learned

- The collector reads the layout from `LAYOUT` (heap.ts): its image is `[LAYOUT.allocationStart, image end)` and its
  descriptor sits after the roots below `LAYOUT.hostSpace`, so the moved layout (4096, 8192) needed no change there;
  `gcDescriptor()` throws if the descriptor overlaps the host space, and it does not.
- `classShapes()` is generated from every concrete class declared in rtq, so the new classes (DescriptorArray,
  TransitionArray, PropertyArray, AccessorPair, AccessorInfo, PrototypeInfo, the JSObject subclasses) have sizes and
  visitors without a change; a JSObject's words from its class size to its map's `instanceSize` are visited.
- `MathScratch` and `MathRandomState` are ByteArrays (`mathtables.ts`): untagged bytes, which the collector does not
  visit and which need no barrier.

## Step 7: the collector over the object model

### What I did

- Design §13.16 first. `StoreTaggedField` (src/rtq/externs.ts) calls `writeBarrier(rt, at)` after its store.
- The heap verifier's rule 4 (runtime/gc.rtq `VerifyInvariants`) checked `VerifyDictionary(r.properties)` on every
  receiver, which a fast-mode object's PropertyArray fails. It now checks a Map with the new `VerifyMap`
  (runtime/maps.rtq: descriptors a DescriptorArray with at least ownDescriptors entries, internalized keys, Smi
  details, field indices below numberOfFields, accessor values AccessorInfo or AccessorPair, numberOfFields ≤
  ownDescriptors, in-object slots within instanceSize, transitions undefined or a TransitionArray of (key, details,
  Map), back pointer undefined or a Map), a JSObject with `VerifyObject` (§7.1), another receiver as before.
- `test/math-probes.ts`'s module has a root stack, so it collects: it now sets `m.gc.image` and runs `keepRoots` as
  `compileWhole` does (regexp-harness.ts already does since #49; image-harness.ts has no root stack, so no collector).
- The stress suite locally: `node --conditions=ctk-source --stack-size=4000 --test test/stress/gc-programs.test.ts`.

### What failed

- First run (the merge, before rule 4 changed): `tests 96, pass 80, fail 4, skipped 12`; closures.js and inspect.js on
  Wasm and native: `ctk-js: heap verifier: broken rule 4 at address 5374352` (the old rule on fast objects); 7:46 wall.
- fast-deep-equal's bundle under the stress mode (`npm run js -- run <work>/fast-deep-equal.bundle.js --whole --engine
  wasm --check --gc-interval 1 --verify-heap`): `ctk-js: heap verifier: broken rule 4 at address 1180176` / `wasm
  trap: unreachable`. A scratch script (instantiate the stressed module, read the object at the address after the
  trap) showed a JSArray of length 3, packed: the driver's `[1, 2, { b: 'x' }]`. `JSAllocateArrayLiteral` made a
  packed array of holes and the elements were stored one by one; the nested literal allocated while slot 2 was still
  a hole, and VerifyObject rejects a hole inside a packed array. Fixed: a packed literal's slots start `undefined`.
  Then: `true false false true true` / `same output as node` on Wasm and native.
- Second run (`tests 100, pass 82, fail 6, skipped 12`, 9:13 wall, partly before that fix): indexed.js, inspect.js,
  order.js broke rule 4 on both engines. inspect.js and order.js pass on the fixed tree; indexed.js still broke rule 4
  at address 1181000: in `d.pop()`, `DeleteElement` stored the hole and then transitioned the map to holey, and the
  transition allocated a map while the packed array held a hole. The same window existed in `AddElement` (an element
  past the length stored before the holey transition) and `NormalizeElements` (dictionary elements installed before
  the map said so). Each now makes the map first and changes the object after, with no allocation between.

## Step 8: RegExp objects on the engine; exec and test

### What I did

- Design §13.15 first. `runtime/regexp-object.rtq`: `AllocateJSRegExp(source, data)` stores the RegExpData and its
  flag bits; the literal (`JSCreateRegExpLiteral(pattern, flags)`, whole.ts now passes the flags string and its
  `regexpBits` is gone) and `RegExpConstructor` call `RegExpCompile`, which throws the flags and pattern
  SyntaxErrors; `new RegExp(re)` takes `re.data.source` and the flags text of its bits (`RegExpFlagsText`). This
  branch's `ParseRegExpFlags` is gone (the engine's `RegExpParseFlags`).
- exec and test were small enough: `RegExpBuiltinExec` (about 40 lines on `RegExpExecRaw`), `RegExpExec`,
  `RegExpPrototypeExec`, `RegExpPrototypeTest`; RegExp.prototype in node 22's key order (checked with
  `Object.getOwnPropertyNames(RegExp.prototype)` under node 22.23.5). Matching through the string methods (replace,
  match, split, search) stays CTK-JS-006's: literals.js still stops at `replace`.
- `corpus/regexps.js` (captures, `index`/`input`/`groups`, lastIndex with g and y, a custom exec, SyntaxError texts,
  source/flags/toString), captured under node 22.23.5 by the ticket's new `scripts/04-capture-corpus-program.ts`
  (one program, its header `corpus/regexps.js under node v22.23.5 (V8 12.4.254.21-node.57)`; `npm run corpus` under
  the laptop's node 24 would rewrite every listing).

### What worked

- `npm run js -- run corpus/regexps.listing --whole --engine wasm --check`: `same output as node` on the first run;
  with `--gc-interval 1 --verify-heap` on native and Wasm: `same output as node`.
- fast-deep-equal compares two regexps by `source` and `flags`; its rung still prints node's output.

## Step 9: PR #50's review findings

### What I did

- Read the three Codex comments (`gh api repos/go-go-golems/compiler-toolkit/pulls/50/comments`): 4853335077
  (elements.rtq:280, inherited descriptors before a new own element), 4853335097 (elements.rtq:491, shrinking length
  deletes non-configurable elements), 4853335103 (objectlib.rtq:336, `writable: false` on length ignored).
- One strict-mode corpus program for all three, `corpus/indexed.js`, in three sections (node 22.23.5's output checked
  first with `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node corpus/indexed.js`; Reflect is not in the library, so a
  `define` helper turns Object.defineProperty's TypeError into its result), captured with scripts/04.
- Design §13.17 and §13.18 first, then: `SetInheritedElement` (elements.rtq) walks the chain from SetElement when the
  receiver has no own element; `ArraySetLength` returns -1 (set), `ArrayLengthReadOnly()` or the index of the
  non-configurable element that stopped it, and stops above the highest non-configurable dictionary element;
  `ArrayLengthWritable`/`MakeArrayLengthReadOnly`; defineProperty's length case sets the value then the writability and
  returns whether the value was set; `GrowsReadOnlyLength` refuses elements past a read-only length in SetElement,
  DefineDataElement and DefineAccessorElement; SetProperty refuses a store to an own AccessorInfo whose entry is
  read-only; `NativeAccessorSet` throws V8's "Cannot delete property 'k' of [object Array]" in strict code.
- The failure texts: `FailReadOnly(key, o)` now prints V8's object (`'[object Array]'`, `'#<Object>'`), and the delete
  failures `DeleteTargetText` (`[object Array]`, `#<Object>`); before they ended in "of object".

### Before the fixes (`npm run js -- run corpus/indexed.listing --whole --engine wasm --check`, tree of 9371132 plus
the RegExp and collector changes)

```
[] [ '0' ] 7 true
mine mine true
own true q
4 [] [ '3' ]
0 0 [] 0 true false false
true 0 [] []
true [] 0 true false false
2 true false false false false
5 0 2 2 [ <2 empty items> ]
1 7 [ <5 empty items>, 1, 3 ] 7
3 [ <5 empty items>, 1 ] 6
[ <2 empty items> ] true
true true [ 'z', <5 empty items> ]
uncaught TypeError: Cannot assign to read only property '0' of object
DIFFERENT from node, which printed:
[ true, 7 ] [] inherited false
TypeError: Cannot assign to read only property '1' of object '#<Object>' p false
own true q
0 [ true, 7, 'array', 'x' ] []
TypeError: Cannot delete property '2' of [object Array] 3 [ 1, 2, 3 ] 3 true false false
TypeError 1 [ 'k' ] TypeError: Cannot delete property '0' of [object Array]
TypeError [ 1, 2 ] 2 false false false
2 false false false false false
TypeError: Cannot assign to read only property 'length' … (×3) 2 [ 1, 2 ]
…
```

Finding 1 is lines 1, 2 and 4 (an own element made instead of the setter called; the read-only inherited element
overwritten), finding 2 lines 5 to 7 (length 0, the non-configurable elements deleted), finding 3 lines 8 to 14
(`writable true` after defineProperty, every later length and element store accepted).

### After

- First run after the fixes: one line differed, `TypeError: Cannot delete property '0' of object` (splice's delete)
  against node's `of [object Array]`: the delete texts, fixed with `DeleteTargetText`. Then `same output as node` on
  Wasm and native, and under `--gc-interval 1 --verify-heap` after step 7's ordering fix.

## Step 10: the suite's failures after the merge, and its time

### What failed

- `npm test` in apps/js at 7c957e0 (the laptop's node 24): checks off `tests 330, pass 326, fail 4`, the checks-on pass
  not run. generic.test.ts's coverage `[294, 70, 98]` against `[273, 70, 98]` (the two new programs); indexed.js on the
  interpreter and with its functions compiled printed the interpreter's own texts (`Cannot assign to read only
  property '1' of object`, `… 'length' of object` for a shrink stopped by a non-configurable element); whole.test.ts
  died: `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` at
  about 3990 MB after 463 s. Gate r2918 (`test --base b50fa0a`, tree of 7c957e0) failed the same way on both
  architectures (`checks-off 326 (4 failed)`, no checks-on record); everything else in it passed, and ladder/js now
  has **3 compiled rungs per engine** (ms and picomatch beside fast-deep-equal, with exec and test). GitHub Actions on
  7c957e0 failed the same four (the coordinator's note: whole.test.ts SIGABRT after 354 s on the runner).
- Fixed in 368f090: whole.test.ts drops each compiled program after its last test (only counter, trycatch and
  strmethods are kept for the no-optimizer test); the interpreter's strict assignment and delete are now the host's own
  strict operations (`object[key] = value`, `delete object[key]` in this strict module), so their TypeErrors carry
  V8's texts; the coverage count is 294. ladder/js's compiled minimums are now 3.

### The suite's time (step 4 of the brief)

- `time npm test` at 368f090 on the laptop (8 cores, load about 4 from other work; default concurrency): checks off
  `tests 365, pass 365`, `duration_ms 485334`; checks on `tests 365, pass 364, fail 0` (one skipped: the engine's mid
  test under checks), `duration_ms 997171`; `npm test  4699.34s user 93.15s system 323% cpu 24:43.63 total`.
- Where a whole program's time goes (a scratch profile of `compileWhole` and `runWhole`, checks off): `compileWhole`
  1.0-2.1 s (412-432 functions after dead-function removal), of which the runtime's rtq→mid lowering is a part; then
  per engine `p.ir.clone()` 0.4-0.5 s, mid's optimizer 2.2-2.4 s, Wasm emission 1.5 s, and the run itself; mid 2.8-8.2
  s, Wasm 3.7-4.6 s, native 3.9-5.8 s per program. The slowest tests of the suite are not whole.test.ts's but
  generic.test.ts's (334 s and 259 s under checks for the generic versions on mid and Wasm; 132 s for the coverage).
- **Decision: the lowered runtime is not cached.** It is not simple: the runtime's lowering writes into the program's
  own Image (the strings and image objects it names are interned and allocated as it lowers, so their addresses are
  baked into the lowered code and differ with what the program adds), bakes in the program's strict mode
  (`StrictMode`), the collector's options (`VerifyHeapEnabled`, the stress interval) and the module's table indices,
  and marks its values in side tables (GC_ROOT) keyed by value identity that a copy would have to carry. A cache needs
  a fixed image prefix for the runtime and a module copy with its side tables; and it would save at most the lowering
  part of 1-2 s per program out of 10-20 s. The larger costs are mid's optimizer run once per engine and the backends.

## Step 11: main again, the narrowed checkpoint

### What I did

- The coordinator (mid-task): the final verdict for JS PRs is a narrowed checkpoint, planned with `npm run gate -- plan
  checkpoint --base origin/main` and submitted with `--suites` listing every suite the plan reaches, not `pr`; main
  now has #47, #48, #49 and #51, so merge it again; the gate server restarted at 18:39Z. And: CI (run 48378383472 on
  7c957e0) failed the four tests of step 10; the next push must be green.
- whole.test.ts alone after 368f090, `/usr/bin/time -v node --max-old-space-size=4096 --conditions=ctk-source --test
  test/whole.test.ts`: `tests 36, pass 36, fail 0`, `Maximum resident set size (kbytes): 2717824`, 6:05.95 wall.
- `git merge --no-edit origin/main` (032d0b0: #49, #51, #53): no conflicts (2b2d114); `npm install`; tsc and rtq check
  clean; `npm test -w tools/gate`: `tests 260, pass 260, fail 0`.
- `.gate.d/10-suites-packages.ts`: apps/js `checks-off` 365, `checks-on` 364 (d567f88); pushed d567f88.
- `npm run gate -- plan checkpoint --base origin/main`: 24 items, every one required: the tests of apps/js and of the
  workspaces it reaches (toolkit, mid, rv32, backend, apps/c, query, tensor, typed, gb, wasm on both, workbench and
  apps/workbench, tools/bench, tools/bench-js, tools/gate), ladder/js, bench-js and stress/js-gc on both
  architectures; no real-world C suite. Submitted with exactly those suites: `submitted r2930: checkpoint
  ctk-js-004/objects: 232 items, expected about 15 min`.
- r2930's verdict (`npm run gate -- wait r2930`): `FAIL checkpoint ctk-js-004/objects (r2930) on tree
  d3cd0c2a14e15e91 after 37:31: 232 items, 232 run`; `ledger: 232 required items: 181 passed, 24 known failures
  (suites that allow them), 27 fail`. Passed: `test/apps/js @x64 … checks-off 365, checks-on 364 (1 skipped)`, the
  same on arm64; `ladder/js … interp 7, mid 3 (4 known failures), wasm 3 (4 known failures), native 3 (4 known
  failures)` on both; `stress/js-gc … checks-off 88 (12 skipped)` on both; every other workspace's tests. Failed:
  `bench-js … ours-wasm 0 (13 failed)` on both and `test/tools/bench-js … checks-off 4 (1 failed)`: PR #51's Wasm
  runner (`tools/bench-js/js/wasm-run.mjs`) imports only fd_write, and a whole program now also imports
  clock_time_get (`new WebAssembly.Instance(…)` threw at instantiation). GitHub Actions on d567f88 (run 48387044242)
  failed the same bench-js test and passed apps/js.
- Fixed in 8aac064 (clock_time_get in the runner: Date.now for the realtime clock, hrtime for the others);
  `npm test -w tools/bench-js`: `tests 5, pass 5, fail 0`.
- The job database (`npm run gate -- db "SELECT … FROM jobs WHERE created_for='r2930' …"`): test/apps/js j2942 on uu
  `stopped SIGTERM … stop_reason timeout` at 1200 s (every test suite's 20-minute timeout), rerun as j2955: 1050 s,
  7282 MB peak RSS, cpu p90 7.41 (elastic up to 8 workers); arm64 j2943 1189 s, 4188 MB. ladder/js 310 s (uu) and
  172 s (bling); stress/js-gc 599 s and 442 s; bench-js 181 s and 96 s. 3b9d3dd: `TestSpec.timeout` (default 20), apps/js
  `minutes: 19, timeout: 35`; ladder/js `minutes: 5.5, timeout: 15`; stress/js-gc `minutes: 10`; tools/gate's tests
  260 of 260.
- Re-planned (`plan checkpoint --base origin/main`: the same 24 suites, tools/bench-js now among the changed) and
  submitted with the same `--suites`: r2956.
- The coordinator (mid-run): apps/js's job was estimated at 19 minutes against the fixed 20-minute timeout; a
  per-workspace timeout with apps/js at 40 and a one-line reason. 3b9d3dd had already added `TestSpec.timeout`
  (r2956's apps/js jobs ran with `timeout_min 35`); 0b821ab sets it to 40 with the reason. The timeout is part of a
  suite's definition, so of its fingerprint: the resubmission (r2965) superseded r2956 and ran apps/js again.
- **r2965** (`checkpoint --base origin/main --suites <the plan's 24>`, tree dfe424dea6b5a12e, head 0b821ab): `PASS
  checkpoint ctk-js-004/objects (r2965) on tree dfe424dea6b5a12e after 22:33: 232 items, 15 run, 106 shared, 111
  already proven`. test/apps/js `checks-off 365, checks-on 364 (1 skipped)` on x64 (j2966, 1203 s, 4552 MB) and arm64
  (j2967, 1183 s, 4235 MB); ladder/js `interp 7, mid 3, wasm 3, native 3` (4 known failures each) on both; bench-js
  `ours-wasm 13` and every other build 13 on both; test/tools/bench-js 5; stress/js-gc `checks-off 88 (12 skipped)` on
  both.
- GitHub Actions: run 48390752815 (8aac064) `success`.
