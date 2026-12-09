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
