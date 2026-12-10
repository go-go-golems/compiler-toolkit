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
