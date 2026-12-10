---
Title: Diary
Ticket: CTK-JS-007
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
Summary: "CTK-JS-007's build diary: objects and properties at V8's speed (map-checked property access from profiles, inline caches, elements kinds, string and closure fast paths), measured on uu and bling."
LastUpdated: 2026-12-09T23:16:29.767460006-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-007 (objects and properties at V8's speed). Worktree
`compiler-toolkit-wt/js-007`, branch `ctk-js-007/objects`, from origin/main 968ee80 (#54 numbers, #57 profiles and
guarded code, #58 the library). The design agent's diary is `01-diary-design.md`.

## Step 0 — the request (verbatim)

The coordinator's brief, 2026-12-09 (verbatim, abridged only where marked):

> You are building ticket **CTK-JS-007** in the compiler-toolkit monorepo: objects and properties at V8's speed, for
> apps/js's compiled JavaScript (AOT compiler: node 22.23.5's Ignition bytecode → ign → tjs → mid → Wasm/native).
>
> […where, what to read…]
>
> ## The goal and the user's direction
> After #57, our numeric code is at V8's level (uu: ours-pgo ÷ node 1.148; bling 0.996). The gap is objects,
> properties, strings and closures. On uu after #54: strbuild 9.6×, closures about 5× even with a profile, strsearch
> 5.1×, numstr 4.8×.
>
> **Testing, in the user's words (2026-12-10): "minimal testing during development, just enough to move forward, and
> bigger testing load at the end."** So while you build:
> - tier 0 only: the files and programs you touch, locally, narrowed with the selectors (`CTK_JS_WHOLE_PROGRAMS`,
>   `CTK_JS_WHOLE_ENGINES`, `CTK_JS_GC_PROGRAMS`, `CTK_JS_GUARDED_PROGRAMS`), usually one engine;
> - no gate requests during development, unless you need the other architecture for something specific;
> - at the end: one narrowed checkpoint (`npm run gate -- plan checkpoint --base origin/main`, then `checkpoint --base
>   origin/main --suites <reached>`, x86-64 and AArch64), and you check GitHub Actions once the coordinator opens the PR.
>
> ## Scope, in order (measure, then build; update the design doc first, briefly)
> 1. **Update the design doc** (§1–§3, §5, §8, §9): what React and the ladder need now, and what's already done. Write
>    the plan below into it, with decisions for D4 and D5. Keep it short, design-first, truthful.
> 2. **Shape-specialized property access from profiles (S6):** named loads and stores where the profile saw one map, or
>    a few (up to 4): a map guard, then a direct load or store at a known offset (in-object or out-of-object), with a
>    polymorphic chain of guards; failed guards resume in the cold generic copy (CTK-JS-014's mechanism), and
>    failed-guard counts feed back (S7); prototype loads: holder constant plus the validity of the prototype chain (a
>    map check on the holder, or a cell that invalidates on change); stores that transition maps, if measured
>    worthwhile; `length` on arrays and strings inline.
> 3. **Inline caches for unprofiled code** (the old design's §5.3/§5.4): named-load and global-load caches with
>    property cells, so code compiled without a profile also avoids the generic lookup. Keep them as small as the
>    measurements justify.
> 4. **Elements kinds (S8, D5):** Smi, double and generic elements for arrays where measured kernels or ladder packages
>    benefit; keyed loads and stores specialized by the profile's keyed-access shape.
> 5. **String and closure fast paths, as far as time allows, after 2–4:** inline `charCodeAt`/`length`/`indexOf`;
>    string building (ropes or a builder, flattened lazily); a fast number-to-string; closures: escape analysis, or
>    cheaper creation and calls through closures that escape. Measure which matter with trace-repl and the kernels, and
>    do those.
>
> ## Measurement
> - **Timing:** this is a speed ticket. One baseline timed run before your first code change, one after your last,
>   with CTK-JS-008's protocol: `tools/bench-js/uu.sh LABEL --rounds 5 --builds
>   node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`, plus bling with CTK-JS-008's
>   `scripts/01-bling-bench-detached.sh`. Copy the results into the ticket's `sources/`.
> - In between, judge changes from the compiled code: `npm run js -w apps/js -- mid … --whole -O`, `asm`, and
>   trace-repl's two-variant comparison.
> - **Add object-heavy kernels** to the benchmark set if the 12 don't exercise properties well (for example, a
>   property-heavy loop, a small Richards or DeltaBlue-like kernel), each printing a checksum checked against node.
> - **Report:** the per-kernel before/after table on uu and bling, each change explained from compiled code.
>
> ## Constraints
> - **Correctness, not identical output:** every corpus program, ladder rung and kernel prints node's output on mid,
>   Wasm and native, under the collector's stress mode and with wrong profiles (CTK-JS-014's `adversarialProfile`) at
>   the end.
> - **Native engines only by default.** One gate request outstanding at a time. No gate-configuration edits while a
>   checkpoint runs.
> - **Toolkit changes** (mid, backends) go into `packages/` in separate commits, with tests in both checks modes,
>   QuickJS-compatible, with docs/guide.md updated if public API changes. […]
> - **Corpus captures** only under node 22.23.5. […]
> - **A test file must not write the same path in both checks modes,** and should take at most about 90 s (the
>   playbook). Add new test files rather than growing slow ones.
> - […commits, the diary, the scratchpad…]
>
> ## Final message
> What was built; the before/after timing tables (uu, bling) with explanations; the checkpoint verdict; the playbook
> findings; what's left (D4/D5 outcomes, items not done from scope 5, open questions); a drafted PR description, saved
> in the ticket.

## Step 1 — reading; four object kernels

- Read AGENTS.md, apps/js/README.md, the test playbook, CTK-JS-012's design (§4, §5.6, §5.9, §8.1, §10.1),
  CTK-JS-014's diary (steps 5-11), `src/profile.ts`, CTK-JS-004's design (§5, §13), `src/whole.ts`, `src/tjs.ts`, and
  `runtime/base.rtq`, `objects.rtq` (GetProperty, SetProperty, LoadGlobal).
- The twelve kernels have no property-heavy code: strbuild, numstr and strsearch read `length` and call String
  methods; nothing reads or writes fields of objects in a loop. Four kernels added to apps/js/bench (each prints a
  checksum, sizes in tools/bench-js/js.ts):
  - `props`: field loads and stores of plain objects (a literal `{x, y, z}` and `new Point`), one site seeing both;
  - `sched`: a Richards-like scheduler of my own: constructors, methods on prototypes (`Object.create` inheritance),
    packets in linked lists, globals read as constants;
  - `nbody`: five bodies, double fields updated in place (D5's double fields);
  - `arrays`: a sieve over an array of small integers and prefix sums over an array of doubles (D5's elements kinds).
- Sizes from node 22.23.5 on the laptop (full node / `--max-opt=1`): props 20M 0.17 s / 4.32 s; sched 20M 0.19 s /
  4.28 s; nbody 3M 0.30 s / 9.82 s; arrays 100000 0.84 s / 12.23 s. Chosen n: props 40M, sched 30M, nbody 3M, arrays
  40000 (about 0.3 s of full node each).
- `bench.ts check --workloads props,sched,nbody,arrays --builds ours,ours-pgo,ign`: "check: 15 of 15 cells print
  node's output (5 workloads × 3 builds)". arrays' training run at n = 20 took 18974 ms to record (the recorder on a
  1000-element sieve), so its train n is 5.
- `.gate.d/35-suites-bench.ts`: both bench suites expect 17 workloads per build (13 before).

## Step 2 — the coordinator's bug: NormalizeProperties cast symbol keys to String

The coordinator (verbatim, first lines): "a bug for you to fix early, since it's in the object model you're working on.
In `apps/js/runtime/maps.rtq`, `NormalizeProperties` (around line 350 at 968ee80) still applies `UnsafeCast<String>`
to each descriptor key, which predates symbol keys (#58). […] Fix it so the key is a `Name` (String or Symbol), check
the other dictionary-mode and transition paths for the same cast, and add the case to a corpus program captured under
node 22.23.5. Make it a separate commit, tested locally with checks on."

- The cast is now `UnsafeCast<Name>` (DictionaryAddEntry takes any key). The other `UnsafeCast<String>` of a key in
  runtime/ (`grep -n "UnsafeCast<String>" runtime/*.rtq`) are each behind an `Is<Symbol>` test or a typeswitch's Symbol
  case (inspect.rtq 386, 784; symbols.rtq KeyText, FunctionNameForKey; objects.rtq IndexOfKey, NameHash) or read
  lists of string keys only (keys.rtq ForInEnumerate/ForInNext: `KeysStrings()`; json.rtq JsonCircleKey: JSON skips
  symbol keys). The transition paths (CopyAddField, FindTransition, AddTransition, DescriptorLookup) take `Object` or
  `Name` keys.
- The case first went into symbols.js, which is strict: there it did **not** abort without the fix (`TK_CHECKS=1 npm run
  js -- run corpus/symbols.js --whole --engine native --check`: "3 [ 'b' ] 1", the right output), although the same
  lines in a sloppy file abort. Not investigated further (the strict build's code around the cast differs); the case
  went into objects.js, which is sloppy, and symbols.js was restored.
- objects.js recaptured (`npm run corpus -- objects`, node 22.23.5: "objects.js: 40 bytes of output"). Without the fix
  (`git stash push runtime/maps.rtq`): `TK_CHECKS=1 npm run js -- run corpus/objects.listing --whole --engine native
  --check` → "ctk-js: abort: an internal error / wasm trap: unreachable / DIFFERENT from node", exit 1. With it: "same
  output as node" on native and mid, checks on.
- `CTK_JS_WHOLE_PROGRAMS=objects CTK_JS_WHOLE_ENGINES=native,wasm node --test 'test/whole-*.test.ts'`: checks off
  "tests 31, pass 2, fail 0", checks on "pass 1, fail 0"; interp.test.ts `--test-name-pattern objects`: pass 1.

## Step 3 — the baselines; the caches built

- Baselines, before any compiler change (commit a08c6ed, the kernels only):
  - uu: `OUT=…/sources/timing tools/bench-js/uu.sh ctk-js-007-uu-before --rounds 5 --builds
    node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm` (gate r3361; it ran past 37 minutes: the object kernels'
    Sparkplug and ours cells take 4–17 s each);
  - bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js007 ctk-js-007-bling-before
    --rounds 5 --builds …` (pid 2001499), fetched into `sources/timing/`. Geometric mean of ours ÷ node: ours 2.987,
    ours-pgo 2.589 (the four object kernels pull it up: props 79.2, sched 72.5, nbody 83.1, arrays 8.9).
- No perf on this laptop or on uu (`/proc/sys/kernel/perf_event_paranoid` is 4 on both; `perf record`: "zero-sized
  data"), so costs were found with micro-programs (scratchpad `m/*.js`, captured under node 22.23.5 by a scratch
  `_cap.ts`, compiled to a .so and timed by a scratch `_time.ts`: three runs, the fastest, laptop):

  | program (2M iterations) | before | caches | caches + profile |
  |---|---:|---:|---:|
  | loads.js (two field loads) | 84.4 | 39.5 → 24.7 (branches, not selects) | 15.0 |
  | meth.js (a prototype method call) | 145.0 | 63.9 → 45.4 | 39.4 |
  | lit.js (a literal of three properties) | 302.7 | 186.9 | 180.2 → 75.3 (definitions cache own fields) |
  | ctor.js (`new Point`) | 226.4 | 84.1 | 80.5 |
  | empty.js (`{}`) | 87.3 | | 34.5 with a 16 MiB first heap |
  | num.js (a HeapNumber stored) | 43.6 | | 17.3 with a 16 MiB first heap (24.5 at 32 MiB) |

- What was built (design-doc/01 §5, rewritten as built): runtime/ics.rtq (the miss handlers, entries, the epoch and
  `MarkPrototype`), `ShapeChanged` calls in AddDataProperty, NormalizeProperties, DeleteProperty, DictionaryAdd,
  SetDictionaryDetails, setPrototypeOf and MakeNonExtensible; tjs ops named_load, named_store, global_load, keyed_load,
  keyed_store, char_code_at; src/ics.ts (their mid); `accessPlan` in whole.ts (what the profile decides); the feedback
  vector in compileWhole; `--no-ics`.
- First version of the load's dispatch computed the epoch test, the receiver-is-holder test and the base with
  `select`s; x86-64 made setcc/movzx chains of it (asm of loads.js's `sum#direct`). Rewritten as branches, own field
  first: loads.js 39.5 → 24.7 ms.
- lit.js: five definition sites per literal, not three: a property with a computed value is defined `undefined` by the
  boilerplate, then defined again by `define_own`. The second definition always missed until DefineICMiss cached own
  plain data fields.
- Kernels at their training sizes, self-trained (a look, not a timing; ms, ours: --no-ics / caches / caches + profile):
  props-20000 19.7 / 15.8 / 7.7; sched-20000 18.5 / 15.8 / 7.6; nbody-2000 21.7 / 9.1 / 8.7; arrays-20 6.0 / 6.1 / 4.8
  (startup about 3 ms of each).
- Strings: numstr (n 100000) 116.4 / 75.7 / 73.4; strbuild (n 3000) 79.5 / 67.2 / 61.1; strsearch and closures
  unchanged (rtq's search builtins; closures' allocations and calls). The one-character string table did not move
  strbuild (61.7 ms): its build loop is `String.fromCharCode` through CallFunction and `GenericAdd`.
- Correctness so far: `CTK_JS_WHOLE_ENGINES=native node --test 'test/whole-*.test.ts'` (every corpus program): "tests
  71, pass 47, fail 0, skipped 24" (167 s); prune, numbers-code, profile and guards tests: 27 of 27 in both checks
  modes; bench check of the four object kernels and strbuild, numstr, strsearch, closures (ours, ours-pgo): all print
  node's output.
- shapes.js gained the invalidation cases (design §7.2), captured under node 22.23.5 ("shapes.js: 190 bytes of
  output"); same output as node on native with and without `--no-ics`, on mid and Wasm, and under `--gc-interval 1
  --verify-heap` (with objects, maps, construct). interp.test.ts for shapes: pass.
- Commits: d4b54e3 (the caches), 6dc500e (charCodeAt, the table, the 16 MiB heap), 2baaea6 (shapes.js), 321fde5 (the
  design rewritten).

## Step 4 — the uu baseline; allocation inline; the ladder and wrong profiles

- uu baseline r3361 ended after about 40 minutes ("items: 1 passed"); results in `sources/timing/ctk-js-007-uu-before.*`
  (the JS CSV made with `bench.ts report … --js-csv`). Geometric mean ours ÷ node 3.356, ours-pgo 2.891; props 97.3,
  sched 81.8, nbody 81.4, arrays 11.3 (8.8 with a profile), strbuild 9.3, numstr 4.6, strsearch 4.6, closures 6.8.
- The design doc rewritten as built (321fde5): D4 learned entries, D5 deferred, the plan table.
- `{}` and literals of at most four properties allocated inline (`empty_object`, dc76f8f): lit.js 75 → 56 ms with the
  next change (laptop, loaded at first: an unloaded rerun).
- `new F` inline (dfdd1cf): the receiver allocated from F's initial map in the compiled function, F called through
  CallFunction. First version failed the heap verifier:
  `npm run -s js -- run corpus/shapes.listing --whole --engine native --check --gc-interval 1 --verify-heap` printed
  "ctk-js: heap verifier: broken rule 1 at address 1228744 / wasm trap: unreachable", and without the verifier on mid
  "wasm trap: out of bounds memory access". The mid showed why: the AllocateRawSlow call's spills held the callee and
  the arguments but not the initial map (an `i64.load` the root pass does not know is tagged), and the CallFunction
  call's spills not the receiver. Values internal to a lowering that live across a call must be marked with gc.ts's
  `tagged()`; results are marked by whole.ts. Fixed; every corpus program with `new` or `class` passes under
  `--gc-interval 3 --verify-heap` natively. ctor.js 80 → 61 ms.
- ics.test.ts (code properties of shapes.js's mid): 2 tests, 12.7 s checks off, 50 s checks on (a first version that
  optimized the mid once per assertion and ran the program on Wasm took 208 s under checks on a loaded laptop).
- Guarded tests on the object programs (`CTK_JS_GUARDED_PROGRAMS=shapes,objects,construct,maps,collections,inspect`,
  right, wrong and bailouts files, native): "pass 18, fail 0". shapes.js joined GUARDED.
- The ladder compiled (`npm run ladder -- --offline`): ms, fast-deep-equal, cookie, semver, picomatch, acorn and React
  print node's output on mid, Wasm and native.
- Every corpus program natively after the last change: "tests 71, pass 47, fail 0, skipped 24".
- The scratch tools `_time.ts` and `_cap.ts` moved out of tools/bench-js into the scratchpad.
- After runs started on dfdd1cf: bling `01-bling-bench-detached.sh start . js007 ctk-js-007-bling-after …` (pid
  2069346), uu `tools/bench-js/uu.sh ctk-js-007-uu-after …`.

## Step 5 — the after runs, one entry was too few, the checkpoint

- After runs on dfdd1cf (bling 12 minutes, uu r3363 about 17): props stayed at 74× node unprofiled on uu (53× on
  bling) against 24× with a profile. Unprofiled sites had one entry, and props' one site of `.x` sees literals and
  Points: every other access missed. Laptop, props-20000 and sched-20000 unprofiled (loaded by the guarded run, so
  only the trend counts): one entry 23.0 / 20.8 ms, two 10.5 / 17.7, four 10.3 / 11.4. Four entries for unprofiled
  sites (d3e31b9); those runs are kept as `sources/timing/ctk-js-007-*-dfdd1cf.*`.
- A zsh glob in an assignment (`D=$T/design-doc/01-*.md`) did not expand, so d3e31b9's design change failed
  ("FileNotFoundError: … design-doc/01-*.md") and went into 64d5db5.
- Wrong profiles and failing guards on every corpus program (`CTK_JS_GUARDED_PROGRAMS=all node --test
  --test-concurrency=6 test/guarded-wrong.test.ts test/guarded-bailouts.test.ts`, on dfdd1cf): "tests 96, pass 96,
  fail 0" (42 minutes).
- Every corpus program natively on d3e31b9 with ics.test.ts: "tests 73, pass 49, fail 0, skipped 24".
- Final runs on d3e31b9: bling `ctk-js-007-bling-after` (29 minutes), uu r3365 `ctk-js-007-uu-after`. Geometric
  means, ours ÷ node: uu ours 3.356 → 2.418, ours-pgo 2.891 → 1.954; bling ours 2.987 → 2.038, ours-pgo 2.589 →
  1.686. The per-kernel tables are in pr-description.md.
- Checkpoint: `npm run gate -- plan checkpoint --base origin/main` listed test/apps/js, test/tools/bench-js,
  test/tools/gate, typecheck/apps/js, typecheck/tools/bench-js, ladder/js, bench, bench-js and stress/js-gc (no
  packages/ change, so no real-world C); submitted with exactly those: r3367 ("1090 items, expected about 2 h").

## Step 6 — the checkpoint's failures: the C bench count, stages.test.ts, React's compile time

- r3367 (checkpoint, tree 916292bc): "1090 required items: 1082 passed, … 4 fail, 4 timeout". Three causes:
  - **bench @x64/@arm64**: "bench/clang on bling: 13 passed, expected at least 17" (every C build). My edit of
    `.gate.d/35-suites-bench.ts` changed the C bench suite's count (tools/bench) as well as bench-js's. Reverted to 13.
  - **stages.test.ts** (both modes, both hosts): "an inlined builtin's copy is charged to the call's instruction: mid
    calls LoadGlobal at @21". With caches the top level's global load calls only LoadGlobalICMiss on a cold path, which
    the inliner does not copy. `recordStages` takes `ics: false` now (the CLI's `--no-ics` reaches it too), and the test
    compiles mandel without caches.
  - **ladder/js @x64**: "react, react/mid, react/wasm, …: timeout: timed out after 30.0 min on uu, attempt 2". Locally
    React's rung alone took 9:27. Measured (a scratch script: capture, compileWhole, runWhole per engine; laptop):

    | React | compileWhole | wasm | native | mid |
    |---|---:|---:|---:|---:|
    | `ics: false` | 3.5 s | 7.6 s | 20.1 s | 1.5 s |
    | four entries inline, every kind (d3e31b9) | 22.8 s | 23.6 s | 506.9 s | 4.0 s |
    | + miss handlers `noinline` | (stopped after 15 min) | | | |
    | + one entry inline, the rest in the handler | 9.4 s | 37.4 s | 59.8 s | 2.8 s |
    | + inline loads of own fields only | 7.8 s | 24.8 s | 47.7 s | 1.8 s |

    The mid inliner had copied LoadICMiss (UpdateLoadIC and GetProperty) into every site (sumX's calls listed
    UpdateLoadIC and GetProperty). The miss handlers are `meta.noinline` now; they test all of a site's entries before a
    lookup (`LoadICHit`, `StoreICHit`), so unprofiled code tests one entry inline. React's program mid: 155 420 values
    without caches, 308 250 with them (1275 named loads, 802 named stores, 116 global loads, 119 keyed loads): the
    native backend's time grows faster than the size (pushStartInstance: 55 849 values).
  - Kernels, unprofiled / profiled (laptop, ms): props-20000 9.0 / 8.1, sched-20000 8.5 / 7.3, nbody-2000 9.1 / 8.4.
- A scratch timing loop killed itself: `pkill -f "ladder/_t.ts"` in the same command line as the new run matched its
  own shell ("failed with exit code 144"); rerun without pkill.
- Fixes committed: 5686623 (the C bench count), 298810e (stages), a49dd78 (miss handlers noinline, one entry inline
  unprofiled). The ladder locally after them: all 7 rungs, 21 of 21 compiled runs pass, 6:29 in all.
- After timings on a49dd78: uu r3385 `ctk-js-007-uu-after`, bling `ctk-js-007-bling-after`. Geometric means ours ÷
  node: uu ours 3.356 → 2.504, ours-pgo 2.891 → 1.977; bling ours 2.987 → 2.062, ours-pgo 2.589 → 1.684. The
  d3e31b9 runs are kept as `ctk-js-007-*-d3e31b9` (unprofiled props 24× there, 26× now; sched 20× → 26×: prototype
  methods unprofiled now cost a call to the miss handler, no lookup).
- Checkpoint r3387 (the same nine suites): "PASS checkpoint ctk-js-007/objects (r3387) on tree 018ba6a4ff95fdfb after
  37:30: 1090 items, 752 run, 0 shared, 338 already proven".

## Step 7 — PR #59's review (Codex): two findings

The coordinator: "your work is open as PR #59. CI passed on 067335d. Codex left two findings; fix both, each in its own
commit with a test that fails before and passes after … Local runs only, no gate request."

- **P1, a zero-entry site filled an entry.** A `length` site a profile saw on strings alone has no entries, but its
  miss called LoadICMiss with count 0, and SetICEntry wrote entry `count - 1` = -1 of the site (the preceding site's,
  or before the vector's elements). Fix (c83c70d): such a site's miss is GetProperty; a store site without entries is
  a compile error (none exist: store, definition and global sites own at least one, keyed sites none and no handler);
  SetICEntry and UpdateLoadIC return on count ≤ 0 and abort under TK_CHECKS (a new extern, RuntimeChecks).
  test/ics-profiles.test.ts: shapes.js with its own profile, its `length` sites cut to strings; before the fix
  "calls of LoadICMiss for a site of no entries / actual: 2, expected: 0"; after, 0, and the program prints node's
  output with the heap verifier after every 3rd allocation. 45 s checks off, 52 s on.
- **P2, an inherited setter skipped.** StoreICMiss cached the transition SetProperty made, and an inherited setter that
  defines its receiver's own property makes exactly that transition. Fix: `ChainAllowsAddition`, after MarkChain: the
  first object of the chain that has the key decides, and an accessor or a read-only data property there means no
  entry. Definitions consult no prototype, and own-field store entries are for a receiver's own writable field, which
  shadows the chain: neither needs it. shapes.js gained the case (an object with a setter of `w` that counts its calls
  and defines `this.w` as twice the value; `o.w = i` at one site on five `Object.create` objects), captured under node
  22.23.5: "5 0 2 4 6 8". Before the fix, compiled: "1 0 1 2 3 4" ("DIFFERENT from node"); after, node's output on
  native, Wasm and mid, under `--gc-interval 1 --verify-heap`, and with --no-ics. test/ics-setters.test.ts compiles it
  with and without the own profile (57 s checks off, 78 s on; a first version in ics-profiles.test.ts took 94 s, so the
  two findings have a file each). The setter is a new corpus function: COVERAGE 385 → 386 functions, share 3 172 → 173.
