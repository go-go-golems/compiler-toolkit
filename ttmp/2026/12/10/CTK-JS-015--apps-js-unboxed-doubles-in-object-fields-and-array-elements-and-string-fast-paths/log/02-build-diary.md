---
Title: Build diary
Ticket: CTK-JS-015
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build agent's diary for CTK-JS-015: the user's answers, phase 0's timing, phases 1-7 as built, every failure with its command, the gate verdicts, the after timing and the pull request."
LastUpdated: 2026-12-10T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Build diary

The build agent's diary for CTK-JS-015 (the design agent's is `01-diary.md`). Commands run from the worktree
`compiler-toolkit-wt/js-015`, branch `ctk-js-015/doubles-strings`, unless they say otherwise. `$T` is the ticket folder;
`$S` the build agent's scratchpad (`/tmp/claude-1000/s/311601399593/scratchpad`).

## Step 1: The request and the user's answers

### Prompt Context

**The brief (verbatim, abridged where it only lists paths):** "You are the build agent for ticket **CTK-JS-015** in
compiler-toolkit's apps/js: "unboxed doubles in object fields and array elements, and string fast paths". The design is
written and approved; your job is to implement it, end to end, up to an opened pull request. … Its base, PR #59
(`ctk-js-007/objects`), is now merged into origin/main (merge commit e8172b7). First `git fetch origin && git rebase
origin/main` (only the three CTK-JS-015 ticket commits replay), then `git push --force-with-lease origin
ctk-js-015/doubles-strings`."

"**The user's decisions.** The user answered the design's questions Q1–Q9 (§10.1) on 2026-12-10: "design questions: go
with your recommendations". So every recommendation in §10.1 is decided, and D1–D9 (§10.2) stand. Write this into the
ticket first: tick the task, add a changelog entry, and quote the user's words in your diary."

"**How to work** … **Phases:** follow design §8 in order (phase 0 timing before the first code change on uu and bling,
then phases 1–7). If the code shows that the design is wrong somewhere, change the design doc first … **Refactors:** the
end result is gated, not each step. … **Testing (the user's policy):** while building, run tier 0 only … Per design D9,
send one `npm run gate -- test --base origin/main` request after phase 2. At the end, the final verdict is a **narrowed
checkpoint** … on x86-64 and AArch64. Native only … **Timing:** only on uu and bling, with apps/js's benchmark protocol
… Before (phase 0) and after (phase 7). The kernels that matter are nbody, arrays, strbuild, strsearch and numstr against
node's tiers, plus all the others so slowdowns are seen. … Also record the React rung's mid size and native compile time
before and after phase 2 (design §10.3). **Another agent** (CTK-JS-016 …) works in parallel on toolkit/mid/backend
compile time and on bench-js real-program benchmarks. Stay within apps/js …"

"**Finishing** 1. Narrowed checkpoint passes on both hosts. Push. 2. Open the PR … 3. Wait for the GitHub Actions run … 4.
**Vault report** … 5. Final message … Don't merge the PR."

**The user's answers to Q1-Q9 (verbatim, as the brief quotes them):** "design questions: go with your recommendations".

### What I did

- `git fetch origin && git rebase origin/main`: the three ticket commits replayed (df2b3ee ticket created, e22284c
  design doc, 53fc3a5 the changelog's hash). `git push --force-with-lease origin
  ctk-js-015/doubles-strings:ctk-js-015/doubles-strings`: `+ 1ab5ac5...53fc3a5 (forced update)`.
- tasks.md: the answers' task ticked. changelog.md: the answers, quoted.

## Step 2: Phase 0, the timing before

### What I did

On 53fc3a5 (origin/main e8172b7 plus the ticket's documents), before any code change:

- uu: `OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh ctk-js-015-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3401: timing timing/ctk-js-015-uu-before: 1
  items, expected about 15 min (measured times)".
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js015 ctk-js-015-bling-before
  --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: pid 2537515.

## Step 3: The user's update on testing and compatibility

**The user (2026-12-10, verbatim, as the coordinator relayed it):** "minimize test burden in both subagents. things will
be tested in full at integration timie, and tests really should be focused on the work at hand to make progress
quickly. btw we can break any backwards compatibility that would make the design more elegant / streamlined /
composable / consistent".

What this changes (the coordinator's reading):

- Tests: only focused tests of what I touch, while I work. **No `test` gate request after phase 2** (D9's middle step
  is dropped). At the end, one narrowed checkpoint (`--suites` limited to what the change reaches) **on x86-64 only**,
  unless something is AArch64-specific. GitHub CI on the PR is still checked.
- Compatibility: any backwards compatibility (APIs, image or runtime formats, flags, internal interfaces) may be broken
  when that makes the design more elegant, streamlined, composable or consistent. No shims, no old paths. Each break is
  recorded in the design doc and here.
- Timing before and after on uu and bling stays.

## Step 4: Phase 0's results, and React's size before

- uu: r3401 passed ("pass bench/timed @x64 uu 1 of 1 items"; "at its start 0 cores of other work"). Results in
  `sources/timing/ctk-js-015-uu-before.{json,md,csv,state.txt}`. Run time ÷ node (ours-pgo): nbody 16.08, arrays 3.65,
  strbuild 6.85, strsearch 4.76, numstr 2.89; geometric means ours 2.489, ours-pgo 1.977.
- bling: started (pid 2537515), fetched at the end.
- React's rung, `$T/scripts/03-react-size.ts` (new: bundles the rung as the ladder does, captures it, compiles it whole,
  counts mid values before and after mid's optimizer, times each step, runs it natively and compares with node). A
  compile time on the laptop: the brief's "native compile time" for design §10.3; compared only with the same script on
  the same machine after phase 2. `sources/react-before-phase2.txt`:

  | step | before |
  |---|---:|
  | compileWhole | 8.3 s |
  | mid values (662 functions) | 457 861 |
  | optimizeMid | 13.7 s |
  | mid values after the optimizer | 420 398 |
  | emit Wasm | 10.4 s |
  | compileNative | 59.0 s |
  | native run | exit 0, node's output |

## Step 5: Phase 1, double fields

### What I did

- `runtime/maps.rtq`: details bit 5 (Double); `LoadField(o, details)` copies a box (`Float64ToNumber`), `StoreField(o,
  e, v)` writes a number into the box (`StoreDoubleField`) or generalizes; raw `LoadFieldWord`/`StoreFieldWord`;
  `GeneralizeField` (owner by back pointers, `ClearDoubleInTree`, the map itself, then `ClearDoubleICEntries`);
  `CopyAddField(m, key, attrs, rep)` with `RepresentationOf(value)`; `AddDataProperty` generalizes a Double transition
  taken with a non-number, allocates the box before the map store, clears a replaced PropertyArray;
  `MakePrototypeMap` copies the descriptors (`CopyDescriptors`); `VerifyMap` (a representation only on fields, the
  parent's representation inherited) and `VerifyObject` (a Double slot holds a Smi or a HeapNumber); `CopyDoubleBox`.
- `runtime/ics.rtq`: handler bit 32; `FieldHandler(m, details, flags)` sets it; `TransitionHandler` too;
  `LoadICHit` copies; `StoreICHit` writes into the box, stores Smis, allocates a new field's box before the map, and
  returns false for a non-number (the generic store generalizes); `ClearDoubleICEntries` scans RuntimeState slot 3.
- `runtime/gc.rtq` + `src/rtq/gc.ts`: rule 7, one reference per box, after a collection (`MarkBoxes`,
  `CountBoxReferences`, `CountBoxSlot`; externs `CountBoxReferences`, `AddressOf`).
- `src/image.ts`: `STATE.feedbackVector` (slot 3); `src/whole.ts` writes the vector there.
- `src/ics.ts`: `lowerNamedLoad` copies (CopyDoubleBox) or, fused with the guard, reads the double; `lowerNamedStore`
  takes `StoredValue` (`{ tagged }` or `{ f64 }`): into the box, a Smi over a Smi, a new field's own box allocated
  inline before the map store. `src/whole.ts`: the fusion of `named_load` + `untag_float64`, and stores of doubles
  boxed only where needed. Design §3.7 says how this differs from §3.4 (no tjs attributes), and §12 lists the
  compatibility breaks.
- `corpus/fieldreps.js` (captured: `npm run corpus -- fieldreps`, "364 bytes of output"); added to `WHOLE`.

### What worked

- `run corpus/fieldreps.listing --whole --check`: "same output as node" on wasm and native, with `--no-ics`, with
  `--gc-interval 1 --verify-heap`, with `TK_CHECKS=1`, with its profile (wasm, native), with the wrong profiles `smi`,
  `heapnumber`, `seed:3`, and with `--bail all`.
- nbody, `$T/scripts/01-alloc-count.ts` at N = 100 and 200 (laptop, Wasm): with a profile 37 120 and 69 120 bytes:
  **320 bytes per step** (20 HeapNumbers: `Math.sqrt`'s, phase 3), from 1520. Without a profile 518 096 and
  1 030 096: **5120 bytes per step**, from 2240 (Q2's finding: tagged loads copy, 320 HeapNumbers per step).
  `run nbody (N=10) --whole --engine native --check`: node's output, with and without the profile.
- Tier 0, checks off: `node --test test/ics.test.ts test/ics-profiles.test.ts test/ics-setters.test.ts
  test/verify.test.ts test/objects-builtins.test.ts`: "tests 14, pass 14, fail 0".

### The planted fault (design §7.4)

`LoadField` made to return the box (`return b;` for `return Float64ToNumber(b.value);`):

- `run corpus/fieldreps.listing --whole --engine wasm --check --no-ics`: "DIFFERENT from node"; the aliasing line
  printed `9.75 9.75 2.25 9.75 -1.5 -1.5` for node's `1.25 9.75 2.25 9.75 2.5 -1.5`.
- with `--gc-interval 1 --verify-heap`: "ctk-js: heap verifier: broken rule 7 at address 172168", "wasm trap:
  unreachable".

Reverted (`grep -c "return Float64ToNumber(b.value);" runtime/maps.rtq` → 2; the run again "same output as node").

### What failed

- My first patch script for maps.rtq stopped on its first replacement: the header comment's text wraps across lines
  ("AssertionError: ('// the field index in bits 8-23. Field index f < n', 0)"). Edited that line with sed instead.
- The first tier-0 run's summary grep matched nothing (`^# tests`): node's spec reporter prints `ℹ tests N`. Rerun with
  the output in a file.
- Whole programs, checks off: `CTK_JS_WHOLE_PROGRAMS=fieldreps,objects,shapes,profiles,literals,construct
  CTK_JS_WHOLE_ENGINES=wasm,native node --test 'test/whole-*.test.ts'`: "tests 33, pass 12, fail 0". Checks on
  (`TK_CHECKS=1`, fieldreps,objects,shapes, wasm): "tests 31, pass 3, fail 0". The five tier-0 files with checks on:
  "tests 14, pass 14, fail 0".
- A first run of the whole-program files failed (12 of 12: "RtqError: arrays.rtq:34:48: argument 3 of
  AllocateJSArray, true: bool is not int32"): it read the runtime's sources while I had begun phase 2's edits. I saved
  the tree (`$S/p2/tree.tar`), put back phase 1's files alone (maps.rtq from a copy made before phase 2, the others from
  HEAD and phase 1's one-line edits), and ran it again: the results above.

## Step 6: Phase 2, elements kinds

V8's seven kinds (0 packed Smi … 5 holey double, 6 dictionary), a `FixedDoubleArray` store with the hole NaN
`0xFFF7FFFF_FFF7FFFF`, the NaN canonical on every store, an array map per kind in the image (`ArrayMaps`) with
transitions to every more general kind, and compiled keyed loads and stores that dispatch on the kind. The as-built
notes are design §4.5; the breaks, §12.

### Commands and results

- `npm run -s js -- run corpus/elementkinds.listing --whole --engine wasm --check` with `--no-ics`, without, and with
  `--gc-interval 1 --verify-heap`: "same output as node" each; native, its profile, and its profile made wrong (`smi`,
  `heapnumber`, `seed:5`) on wasm: "same output as node" each.
- Arrays kernel allocations (`scripts/01-alloc-count.ts`, Wasm, laptop): with its profile 73 920 bytes at N=100 and at
  N=200 (nothing per step); without a profile 3 672 320 at N=100 and 7 270 720 at N=200 (36 000 bytes per step).
  `mid … sums --whole -O --profile`: no `AllocateRawSlow` in the loops; the calls left are `JSGetKeyed`/`JSSetKeyed`
  miss paths, `GenericAdd`, `WriteRaw` (console.log).
- nbody with its profile, after the changes below: 37 120 bytes at N=100, 69 120 at N=200: 320 bytes per step, as after
  phase 1.
- Tier 0: `node --test test/objects-builtins.test.ts test/library-builtins.test.ts test/verify.test.ts test/gc.test.ts
  test/rtq-classes.test.ts test/ics.test.ts test/prune.test.ts test/profile.test.ts`: checks off "tests 47, pass 47,
  fail 0"; `TK_CHECKS=1`: "tests 47, pass 47, fail 0".
- Whole programs (`CTK_JS_WHOLE_PROGRAMS=elementkinds,arrays,iterators,json,inspect,collections,indexed,literals,
  boilerplates,regexpstrings,strings,objects,fieldreps,machine,regexps,uri,symbols,order,classes,closures`, mid, wasm
  and native): "tests 63, pass 57, fail 3": the three failures are `classes.js` on each engine, "ENOENT: no such file
  or directory, open '…/corpus/classes.listing'": I named a program the corpus does not have. With `TK_CHECKS=1`
  (elementkinds, fieldreps, arrays, literals, objects, collections, wasm): "tests 32, pass 6, fail 0".
- The coverage counts: `node --test --test-name-pattern "random arguments|coverage" test/tjs.test.ts
  test/generic*.test.ts` failed four tests: shares `[135, 24, 41]`, `[166, 49, 68]`, `[111, 22, 31]` for the expected
  `[113, 5, 11]`, `[100, 27, 33]`, `[173, 59, 83]`, and "actual: 95" integer functions for 91. The two new programs
  account for all of it (a script lowering them alone: fieldreps.js 8 functions / 0 int32 / 1 generic, elementkinds.js
  18 / 4 / 12; 386 + 26 = 412, 91 + 4 = 95, 127 + 13 = 140); the shares move because programs are dealt by their
  sorted position. `COVERAGE`, `COVERAGE_SHARES` and the 91 updated (phase 1 had not run these tests).

### A bug found: `Object.freeze` left an array's `length` writable

elementkinds.js printed `false 4` for node's `true 4` (`Object.isFrozen(Object.freeze([1.5, 2.5]))`). A repro showed the
frozen array's `length` descriptor `{ value: 2, writable: true, … configurable: false }`, for a Smi array as well. On
the committed tree (phase 2 stashed): the same output, `false`: the bug predates this ticket. `SetIntegrityLevel` set
ReadOnly only on data properties; an array's `length` is a native accessor (`AccessorInfo`) whose writability
`ArrayLengthWritable` reads from the same bit. Fixed in objectlib.rtq: freeze also makes such an accessor read-only.

### React's rung, and a change of the design for size

`scripts/03-react-size.ts` (laptop; compile times compare only with each other) after the first complete phase 2:

    compileWhole: 43.5 s      mid values: 631331 (functions 674)      optimizeMid: 71.0 s
    after the optimizer: 568336      emit wasm: 45.5 s      compileNative: 123.3 s      native: node's output

(the times were inflated by the tier-0 tests running at the same time; the values are not). Against the baseline,
457 861 and 420 398 values: +38% and +35%. Every named and keyed site inlined the double paths (box writes, box
allocations, FixedDoubleArray reads and writes), and React's large functions have hundreds of sites.

The changes, in order, each measured (values before the optimizer):

1. The double paths inline only at a site of the new `double` IC kind (the profile saw a HeapNumber loaded or stored
   there) or for a narrowed double; elsewhere a box, a double element or a stored double is the miss handler's. A
   tagged load leaves a Double field's box to LoadICHit (which copies it), so `CopyDoubleBox` went. 524 901.
2. A stored value known not to be a number (`{ other }`) takes no Double path. 519 684.
3. A per-function comparison against a worktree of the base (`scripts/03-react-size.ts react SIZES.json`, a new
   optional argument) and an op histogram of the module function (`react-dom-server-legacy…#direct`: 27 698 lines of
   mid text before, 36 797 after) showed the loads' double checks on both of their paths, each with a block of its own.
   Rewritten: one test of the Double bit, the field in a cold block; the store's base by a `select` rather than a
   join. 517 481.
4. The module function still had 3 700 more volatile root-stack stores and as many reloads: 234 more calls spilled
   their live values. The 234 were the `JSStoreLiteralElement` calls: storing through `FastElementStore` made them
   calls that may collect (a kind change allocates). An array literal with a computed element is now tagged, so a
   literal's stores never change its kind, and `JSStoreLiteralElement` stores without a transition. The runtime's
   `[key, value]` pairs (Object.entries, Map iteration, array entries) used it on a packed Smi array; they are tagged
   arrays now (elementkinds under `--gc-interval 1 --verify-heap` had failed "heap verifier: broken rule 4" in between).
   513 061; the module function 29 114 lines.
5. A narrowed double stored at a site that saw no HeapNumber is boxed once before the site, not on each path.
   503 849.

After: compileWhole 8.9 s, **503 849 values (+10%)**, optimizeMid 16.8 s, **457 502 after the optimizer (+9%)**, emit
wasm 11.1 s, **compileNative 59.2 s** (59.0 before), native: node's output (`sources/react-after-phase2.txt`). The
remaining growth is mostly the loads' cold Double-field blocks and the keyed sites' kind dispatch. The design is
changed (§4.5, §12) to say so.

Phase 2 committed as `25e0ecb` and pushed.

## Step 7: Phase 3, known built-ins called directly

`src/known.ts` holds the table (design §5.1 as built): eleven built-ins, each a callee compare in front of its work
called with value arguments. The work is a new `…Direct` builtin per method (strmethods.rtq, builtins.rtq), which the
JS-callable builtin now calls with `GetArgument`. `Math.sqrt` of a number is `f64.sqrt`, fused with the guard after it
as a narrowed named load is.

### What failed

- A first test program failed to compile to Wasm: "CompileError: WebAssembly.Module(): Compiling function
  #313:"f#direct" failed: expected 0 elements on the stack for fallthru, found 1". Bisected by one call per program:
  only `String.fromCharCode(65 + n)`. The lowering passed the receiver to every method's work; `StringFromCharCodeDirect`
  takes the code alone. The table got a `receiver` flag (String.prototype's methods only).
- The same program then printed "uncaught TypeError: undefined is not a function" at its last line,
  `acc.toFixed(6)`: `Number.prototype.toFixed` does not exist in the runtime (`grep -c toFixed src/builtins.ts` → 0).
  Not this ticket's; the program prints `acc` instead.

### Results

- The test program (`$S/m/kn.js`: each of the eleven on one- and two-byte strings, a user object with its own `sqrt`,
  `String(Symbol)`, `Number()`, `String()`, a receiver that is an array, `String.prototype.indexOf.call(null)`, a
  non-callable `startsWith`, objects with `toString`/`valueOf`, Math.sqrt in a loop): "same output as node" on wasm,
  wasm `--no-ics`, wasm `--gc-interval 1 --verify-heap`, native; with its profile and with the profile made wrong
  (`smi`, `heapnumber`, `seed:2`).
- nbody with its profile (`scripts/01-alloc-count.ts`, Wasm): 4 800 bytes at N=100 and at N=200: **0 bytes per step**
  (320 after phase 1: Math.sqrt's 20 HeapNumbers).
- strsearch, numstr, strbuild (check sizes) with their profiles on native: "same output as node". Their `run`'s mid
  (`-O`) calls `StringPrototypeSliceDirect`, `StringPrototypeStartsWithDirect`, `StringConstructorDirect` …; no
  `CallFunction` left on those paths but the cold ones.
- Whole programs (`CTK_JS_WHOLE_PROGRAMS=strings,strmethods,text,numtext,conversions,format,numbers,doubles,coercions,
  symbols,uri,profiles`, wasm and native): "tests 36, pass 22, fail 2": the two failures are conversions.js, "uncaught
  ReferenceError: BigInt is not defined": conversions.js is not in `WHOLE` (no BigInt), I listed it by mistake.

Phase 3 committed as `2e71604`.

## Step 8: Phase 4, one-byte search

`FlatIndexOf`, `FlatLastIndexOf` and a new `FlatMatchAt` (startsWith's and endsWith's test) dispatch once on the two
strings' widths: two one-byte strings go to a byte loop that scans for the pattern's first byte and then compares the
rest; a two-byte pattern in a one-byte subject is -1 at once (invariant 1); the other pairs keep the `SeqCharAt` loop.

- A seeded search program (`$S/sf/search.js`: 400 random subjects of five alphabets, one-byte and two-byte, patterns
  cut from the subject or random, `from` from -3 to past the end, every method; plus the empty-pattern edges):
  "same output as node" on wasm, wasm `--no-ics`, native. It goes into strfast.js (phase 6).
- Whole programs (`strings,strmethods,text,regexpstrings,regexps,json`, wasm): "tests 32, pass 6, fail 0".

Phase 4 committed as `cd1bf65`; pushed.

## Step 9: Phase 5, string `+`

GenericAdd's string cases, `string_add` from the profile with an inline ConsOneByteString, and WriteToFlat by leaves
(design §6.2, as built).

- A cons-string program (`$S/sf/cons.js`: `+=` chains of 0 to 300 characters with a two-byte character in the middle,
  prepending chains, the sum of three chains, `+` of strings with -0, NaN, 1e21, true, null, an array, an object with
  `toString`, numbers, two-byte strings, an empty side, and `t += i` 2000 times): "same output as node" on wasm,
  wasm `--no-ics`, with its profile, with its profile under `--gc-interval 1 --verify-heap`, with the profile made wrong
  (`smi`, `heapnumber`, `seed:4`), and native with its profile. `chain`'s optimized mid has the inline cons (16 lines
  match `string_add|ConsOneByte`).
- strbuild, numstr, strsearch (check sizes) with fresh profiles, native: "same output as node".
- Whole programs (`strings,strmethods,text,numtext,format,json,inspect,coercions,regexpstrings,symbols`, wasm and
  native): "tests 38, pass 20, fail 0".
- bling's timing before is fetched (`01-bling-bench-detached.sh fetch ctk-js-015-bling-before $T/sources/timing`):
  `sources/timing/ctk-js-015-bling-before.{md,json,csv,js.csv,out,state.txt}`.

Phase 5 committed as `e7e8002`.

## Step 10: Phase 6, number to string without division, and strfast.js

`Div10(x) = UMulHigh64(x, 0xCCCCCCCCCCCCCCCD) >> 3` replaces every `/ 10` and `% 10` in Ryu's digit removal, in
`WriteDecimalDigits` and in Float64ToString's trailing-zero loop. Int32ToString writes two digits per step
(`WriteUint32Digits`: the quotient by 100 as `(x × 0x51EB851F) >> 37`). **A change of the design** (written into §6.3
first): the two digits of the remainder come from `t = (r × 205) >> 11` and `r - 10t`, not from a 200-byte table in the
image. The constants checked in node with BigInt before the code: `(r*205)>>11` against `floor(r/10)` for every
r < 1029: 0 wrong; the quotient by 100 on 0, 1, 99, 100, 2^31 - 1, 2^31, 999999999, 10^9, 2^32 - 1 and 2 million random
uint32: 0 wrong; Div10 on 0, 9, 10, 2^63, 2^64 - 2, 2^64 - 1 and 300 000 random uint64: 0 wrong.

- The number program (`$S/sf/numstr.js`: 0, -0, ±2^31, 2^32 ± 1, 1e21, 1e-7, 1e-6, 5e-324, `Number.MAX_VALUE`,
  0.1 + 0.2, 9007199254740993, integers of 1 to 10 digits and their neighbours, 3 000 seeded int32s, quotients and
  eighths): "same output as node" on wasm and native.
- `test/conversions.test.ts test/strings-builtins.test.ts`: "tests 33, pass 33, fail 0" with checks off and on;
  `test/rtq-*.test.ts`: "tests 49, pass 49, fail 0".
- **corpus/strfast.js** (design §7.2): the known-call program of phase 3, the search program of phase 4, the cons
  program of phase 5 and the number program, each in a function. Captured with `npm run corpus -- strfast` under
  node 22.23.5 ("1863 bytes of output"); added to `WHOLE`. "same output as node" on wasm, wasm `--no-ics`, with its
  profile, with its profile under `--gc-interval 1 --verify-heap`, native with its profile, and with `TK_CHECKS=1`.
- Its coverage: 22 functions, 2 int32, 2 generic; `COVERAGE` 434/97/142, the shares `[123, 25, 40]`, `[178, 49, 70]`,
  `[133, 23, 32]` (the test's own "actual" values, which add up), the integer functions 97.
- Whole programs (`strfast,numtext,format,numbers,doubles,text,strings,json,inspect`, wasm and native): "tests 35,
  pass 18, fail 0".

Phase 6 committed as `650b0c7`; pushed.

## Step 11: Phase 7, timing after and the checkpoint

- `sources/timing/ctk-js-015-uu-before.js.csv`: `node tools/bench-js/bench.ts report …uu-before.json --js-csv …`.
- uu: `OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh ctk-js-015-uu-after --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3471: timing timing/ctk-js-015-uu-after: 1
  items, expected about 15 min". My `timeout 300` around the client ended the client after five minutes (the request
  stays on the server); the results are fetched by hand from uu's `ctk-uu/results/` (the family's `results.dir`).
  `explain r3471`: "timing on uu is held by j3410, j3414" (CTK-JS-016's two timed runs), so it queued.
- bling: `01-bling-bench-detached.sh start . js015 ctk-js-015-bling-after --rounds 5 --builds …`: pid 2669599. While it
  ran, `gate -- hosts` showed bling at load 14 with CTK-JS-016's gate jobs (test/apps/js, bench-js-programs, bench-js);
  the before run had load 1.23. The after run's load is in its .md: a run made under load is repeated.
- The checkpoint, x86-64 only. `npm run gate -- plan checkpoint --base origin/main` reaches seven suites: test/apps/js,
  test/tools/bench-js, typecheck/apps/js, typecheck/tools/bench-js, ladder/js, bench-js, stress/js-gc, the four
  with tests on both architectures. The CLI has no architecture filter (`--arch` is the timing event's), so a ticket
  gate script, `gate/95-x64-only.ts` (committed as `cce9a59`), keeps their x64 column, linked with
  `npm run gate -- link $T/gate` for this request: the plan became 7 demands, all x64.
  `npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,
  typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc --detach`: "submitted r3473: checkpoint
  ctk-js-015/doubles-strings: 367 items, expected about 2 h 30 min (measured times)".
- r3471 **failed**: `npm run gate -- log r3471 bench/timed@x64`: "Error: unknown option --detach" from
  `tools/bench-js/bench.ts:99`. I had added `--detach` to the uu.sh command line: `tools/bench/uu.sh` passes every
  argument after the label to the benchmark runner (`gate timing --label … --out … -- "$@"`), not to the gate. Resubmitted
  without it, the client left running in the background so that it copies the results back.
- While r3471 waited (23 minutes queued behind CTK-JS-016's timed runs j3410 and j3414), the bling run waited for its
  load gate ("started only when the 1-minute load is below 1.5"): bling's load stayed at 9 to 13 from CTK-JS-016's gate
  jobs.

## Step 12: The first timing after, three regressions, and a change of the inline policy

r3483 passed ("results: …/sources/timing/ctk-js-015-uu-after.{json,md,csv,state.txt}"; the timed job's start: "8 cores of
other work", load 16.93; uu's reserved CPU 15, other reserved CPUs at most 5.3 % busy). Run time ÷ node, before → after
(`$S/cmp.py` over the two `.js.csv`):

| kernel | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| arrays | 6.61 → **14.17** | 3.65 → 3.03 | 5.79 → **13.29** | 2.88 → 2.38 |
| nbody | 19.64 → **58.23** | 16.08 → 14.72 | 18.02 → **56.78** | 13.11 → 6.82 |
| numstr | 3.24 → 1.77 | 2.89 → 1.45 | 1.74 → 1.70 | 1.44 → 1.42 |
| props | 26.92 → **32.78** | 24.59 → **27.54** | 30.99 → 35.83 | 23.48 → 25.53 |
| sched | 25.97 → **28.59** | 17.66 → **19.63** | 22.91 → 25.83 | 14.38 → 15.24 |
| strbuild | 8.24 → 7.06 | 6.85 → 5.22 | 9.33 → 7.77 | 8.52 → 6.02 |
| strsearch | 4.74 → 2.29 | 4.76 → 2.27 | 4.01 → 1.22 | 3.84 → 1.23 |
| geometric mean (17) | 2.489 → 2.582 | 1.977 → 1.772 | 2.517 → 2.642 | 2.034 → 1.771 |

Three regressions, each explained by the step-1 policy of step 6 (double paths only where a profile saw HeapNumbers):

1. **Unprofiled nbody (×3) and arrays (×2).** Without a profile every load of a Double field holding a box went to the
   miss handler (`LoadICMiss`: a call, an entry scan, then LoadICHit's copy), every store of a HeapNumber into a Double
   field missed (`StoreICMiss`), and every double element was read through `JSGetKeyed`.
2. **props and sched, profiled or not (+10 to +20 %).** A field becomes Double when its first value is a number, Smis
   included, so every integer field is Double. Step 3 of step 6 had put the tagged load's whole Double-field path in a
   cold block: every load of an integer field went through it.
3. **nbody ours-pgo, native, only 16.08 → 14.72** while ours-pgo-wasm went 13.11 → 6.82. The native x86-64 code of
   `advance#direct` (`npm run js -- asm …/nbody-c.js 'advance#direct' --whole --profile …`) evaluates each combined
   condition as `setcc`/`movzx`/`and`/`test` chains before the branch; V8's Wasm tiers fuse them. That is the toolkit
   backend's instruction selection, outside this ticket (D7); it is a finding for the PR.

The changes (design §4.5 updated):

- A tagged load reads the word on one path (the base by a `select` of the receiver and its properties store) and tests
  `double && !smi` once; a box is copied in a cold block by `CopyDoubleBox` (a call, never inlined), as in phase 1. An
  integer field's load is the word and one combined test, with no cold block.
- A named store handles an own Double field inline at every site (a Smi over a Smi, a number into the box); the profile
  decides only an addition's new box. A value statically not a number still takes no Double path.
- Keyed sites inline the double paths without a profile; with one, where it saw HeapNumbers.

React's rung after them: compileWhole 11.0 s, **534 078 values** (681 functions; 457 861 at the start, +16.6 %),
optimizeMid 24.0 s, **486 611 after the optimizer** (+15.7 %), emit wasm 21.0 s, compileNative 65.9 s (the laptop was
running the allocation counts at the same time), native: node's output. The extra 30 000 values over step 6's 503 849
are the own-field Double paths of unprofiled stores and the keyed double paths: the price of not regressing code
without a profile.

Allocation (Wasm, unprofiled) is unchanged by this: nbody 5 440 bytes per step, arrays 35 984 per unit (tagged loads
copy, design Q2); the copies are now a call (nbody) or inline (arrays' double elements) instead of a miss.
- Tier 0 after the change: `test/ics.test.ts test/verify.test.ts test/objects-builtins.test.ts test/profile.test.ts`:
  "tests 25, pass 25, fail 0"; whole programs (`fieldreps,elementkinds,strfast,objects,shapes,arrays,literals,profiles,
  closures,collections`, wasm and native): "tests 37, pass 20, fail 0"; fieldreps, elementkinds, strfast under
  `--gc-interval 1 --verify-heap`: "same output as node".
- r3473 (the checkpoint on the tree before this change, 197 of 367 items passed, 0 failed) is superseded by a new
  checkpoint on this tree.
- bling: the run started at step 11 (pid 2669599) was still waiting for bling's load to fall below 1.5 and would have
  timed the tree before a820da5; stopped (`kill`, "gone"), restarted on a820da5:
  `01-bling-bench-detached.sh start . js015 ctk-js-015-bling-after --rounds 5 --builds …`: pid 2817022.
- uu: `tools/bench-js/uu.sh ctk-js-015-uu-after2 …` on a820da5: r3550. The checkpoint on a820da5: r3542 (it
  superseded r3473).
- Tried, not kept: the tagged load's box copied inline (`rt.allocateHeapNumber`) instead of by the CopyDoubleBox call,
  to spare unprofiled code the call's root spills. React's rung: 569 026 values (+24 % over the start) and 521 523 after
  the optimizer, against 534 078 and 486 611 with the call. Reverted.

## Step 13: bling's timing after (a820da5)

`01-bling-bench-detached.sh fetch ctk-js-015-bling-after $T/sources/timing` ("== done 11:14:31 exit 0"; the run's
load 1.07 → 1.00 at its start and end, commit a820da5, 5 rounds). Run time ÷ node 22.23.5, before (53fc3a5) → after:

| kernel | ours before → after | ours-pgo before → after | ours-wasm before → after | ours-pgo-wasm before → after |
|---|---:|---:|---:|---:|
| js/arrays | 4.71 → 4.98 | 3.05 → 2.44 | 5.14 → 5.58 | 3.04 → 2.70 |
| js/closures | 6.30 → 6.42 | 4.30 → 4.07 | 11.35 → 11.18 | 6.52 → 6.54 |
| js/collatz | 3.00 → 2.99 | 1.05 → 1.06 | 3.52 → 3.51 | 2.56 → 2.57 |
| js/fib | 0.65 → 0.65 | 0.65 → 0.65 | 0.74 → 0.74 | 0.74 → 0.74 |
| js/gcd | 0.88 → 0.88 | 0.61 → 0.61 | 1.01 → 1.01 | 0.62 → 0.62 |
| js/loop | 0.29 → 0.30 | 0.29 → 0.29 | 0.98 → 0.97 | 0.98 → 0.97 |
| js/mandel | 0.78 → 0.77 | 0.81 → 0.76 | 1.35 → 1.28 | 1.37 → 1.30 |
| js/nbody | 18.26 → 27.84 | 15.33 → 10.75 | 21.20 → 34.92 | 15.45 → 8.52 |
| js/numstr | 3.45 → 2.01 | 3.09 → 1.68 | 2.34 → 2.30 | 1.80 → 1.84 |
| js/primes | 1.07 → 1.07 | 1.04 → 1.04 | 1.92 → 1.92 | 1.09 → 1.09 |
| js/props | 16.68 → 19.55 | 14.63 → 16.26 | 26.81 → 28.77 | 20.59 → 21.84 |
| js/sched | 16.91 → 19.79 | 11.70 → 14.71 | 22.13 → 24.00 | 11.46 → 13.66 |
| js/series | 1.19 → 1.25 | 1.23 → 1.23 | 1.91 → 1.90 | 1.88 → 1.96 |
| js/strbuild | 6.92 → 6.77 | 6.20 → 5.35 | 9.56 → 8.18 | 8.94 → 7.20 |
| js/strsearch | 1.84 → 0.89 | 1.99 → 0.87 | 2.20 → 0.66 | 2.20 → 0.66 |
| js/trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.05 → 0.05 | 0.05 → 0.05 |
| **geometric mean** | **2.052 → 2.000** | **1.695 → 1.503** | **2.881 → 2.747** | **2.238 → 1.988** |

- Profiled code improves where the ticket aimed: nbody ours-pgo 15.33 → 10.75 and ours-pgo-wasm 15.45 → 8.52, arrays
  3.05 → 2.44, strsearch 1.99 → 0.87 (faster than node), numstr 3.09 → 1.68, strbuild 6.20 → 5.35.
- **Regressions, findings to explain:** nbody without a profile 18.26 → 27.84 (tagged loads of Double fields copy their
  box: a CopyDoubleBox call and an allocation per load, design Q2); props +17 % (ours) and +11 % (pgo); sched +17 %
  (ours) and +26 % (pgo). In props and sched every integer field is Double (a field is Double when its first value is
  a number), so their loads take the Double paths (a join and a bit test on the fused path; a combined test on the
  tagged path), and the native backend evaluates combined conditions as `setcc` chains. Not timed on the laptop (the
  protocol times on uu and bling only); the follow-up is a Smi representation (V8's), with the Double test compiled only
  at sites whose profile saw HeapNumbers.

## Step 14: uu's timing after (a820da5) and the checkpoint's verdict

r3550 (`tools/bench-js/uu.sh ctk-js-015-uu-after2 …`, commit a820da5, uu's CPU 15, clock 3770–3792 MHz, other
reserved CPUs at most 14.2 % busy; queued about an hour behind CTK-JS-016's timed runs). Run time ÷ node 22.23.5, before
(r3401, 53fc3a5) → after (`sources/timing/ctk-js-015-uu-after2.*`; the first after, r3483 on 650b0c7, is kept as
`ctk-js-015-uu-after.*`):

| kernel | ours before → after | ours-pgo before → after | ours-wasm before → after | ours-pgo-wasm before → after |
|---|---:|---:|---:|---:|
| js/arrays | 6.61 → 7.42 | 3.65 → 2.97 | 5.79 → 6.55 | 2.88 → 2.40 |
| js/closures | 6.89 → 6.93 | 5.24 → 5.13 | 9.28 → 9.25 | 5.87 → 5.83 |
| js/collatz | 3.09 → 3.05 | 0.86 → 0.90 | 2.90 → 2.95 | 1.84 → 1.88 |
| js/fib | 0.90 → 0.93 | 0.86 → 0.90 | 0.85 → 0.85 | 0.85 → 0.85 |
| js/gcd | 1.02 → 1.05 | 0.67 → 0.69 | 1.04 → 1.05 | 0.71 → 0.71 |
| js/loop | 0.38 → 0.38 | 0.38 → 0.38 | 0.55 → 0.55 | 0.54 → 0.55 |
| js/mandel | 0.94 → 0.89 | 0.94 → 0.92 | 1.30 → 1.27 | 1.33 → 1.33 |
| js/nbody | 19.64 → 34.14 | 16.08 → 13.47 | 18.02 → 31.57 | 13.11 → 6.85 |
| js/numstr | 3.24 → 1.78 | 2.89 → 1.54 | 1.74 → 1.69 | 1.44 → 1.41 |
| js/primes | 1.06 → 1.06 | 1.04 → 1.04 | 1.05 → 1.04 | 1.04 → 1.04 |
| js/props | 26.92 → 32.63 | 24.59 → 28.52 | 30.99 → 33.35 | 23.48 → 26.11 |
| js/sched | 25.97 → 28.65 | 17.66 → 21.31 | 22.91 → 26.57 | 14.38 → 16.41 |
| js/series | 0.81 → 0.75 | 0.81 → 0.78 | 0.88 → 0.85 | 0.88 → 0.93 |
| js/strbuild | 8.24 → 7.49 | 6.85 → 5.45 | 9.33 → 7.77 | 8.52 → 6.14 |
| js/strsearch | 4.74 → 1.86 | 4.76 → 1.88 | 4.01 → 1.26 | 3.84 → 1.22 |
| js/trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.03 → 0.04 | 0.03 → 0.03 |
| **geometric mean** | **2.489 → 2.385** | **1.977 → 1.784** | **2.517 → 2.446** | **2.034 → 1.798** |

Against r3483 (step 12), the revision brought unprofiled nbody from 58.23 to 34.14 and unprofiled arrays from 14.17 to
7.42; both remain above their start (19.64, 6.61): tagged loads copy boxes (nbody), double elements are read and boxed
(arrays). props and sched stay 10–20 % slower than at the start, as on bling (step 13). The profiled columns and the
string kernels improve: geometric mean ours-pgo 1.977 → 1.784, ours-pgo-wasm 2.034 → 1.798, ours 2.489 → 2.385.

**The checkpoint:** "PASS checkpoint ctk-js-015/doubles-strings (r3542) on tree 062b1b82fed5d58b after 72:11: 367
items, 367 run": test/apps/js @x64 checks-on 517 (14 skipped), checks-off 618; test/tools/bench-js 5; both typechecks;
ladder/js interp 7, mid 7, wasm 7, native 7; bench-js 17 per build; stress/js-gc checks-off 120. x86-64 only, through
`gate/95-x64-only.ts`; unlinked afterwards (`npm run gate -- unlink`).

## Step 15: The pull request and the report

- `gh pr create --base main --head ctk-js-015/doubles-strings --title "CTK-JS-015: unboxed doubles in object fields and
  array elements, and string fast paths"`: https://github.com/go-go-golems/compiler-toolkit/pull/61. The body has the
  uu and bling tables (ours, ours-pgo, ours-pgo-wasm before → after), the size and allocation tables, coverage, the
  verdict r3542 and why it is narrowed and x86-64 only, and the follow-ups.
- Vault report: `go-go-parc/Projects/2026/12/10/PROJECT REPORT - compiler-toolkit - ctk-js Unboxed Doubles and String
  Fast Paths - … - A Technical Deep Dive.md`, committed as 38e4347 (only that file staged; `git log origin/main..HEAD`
  showed that commit alone) and pushed. No CTK-JS-007 report exists in the vault; it links CTK-JS-004's, -005's,
  -008's and -014's.
- GitHub Actions on the PR: followed below.
- GitHub Actions on the PR head 4ad579d (run 48597777621): "gb-firmware pass 2m17s", "test pass 1h45m52s".
