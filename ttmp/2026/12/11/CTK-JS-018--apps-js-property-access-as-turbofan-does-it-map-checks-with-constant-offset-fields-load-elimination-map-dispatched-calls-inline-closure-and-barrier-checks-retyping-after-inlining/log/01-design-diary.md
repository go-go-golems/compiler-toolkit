---
Title: Design diary
Ticket: CTK-JS-018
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
Summary: "The design agent's diary for CTK-JS-018's design doc: what was read, the trace-repl and callgrind evidence gathered on the laptop, the decisions and what was tricky."
LastUpdated: 2026-12-11T14:10:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Design diary

The design agent's diary. Worktree `compiler-toolkit-wt/js-018`, branch `ctk-js-018/map-access`, at 38498d7 (CTK-JS-017
Track C's head, PR #66, merged with the V8 comparison branch). Entries oldest first. Design only: no change outside the
ticket folder, no gate request, no timing run; laptop captures and instruction counts only.

## Step 0 — the request

The user, 2026-12-11, after reading CTK-JS-017's `analysis/01-v8-vs-ours-sched-props-nbody.md` and the coordinator's
recommendation to group R1–R5 in one ticket and leave R6 (backend spills and moves) for a later one, answered
(verbatim): "ok, create it and design agent".

The coordinator's brief (abridged): design R1 (map check + constant-offset field access in tjs, offsets and prototype
constants from the profile), R2 (a tjs load-elimination pass: known maps and field values per object through the loop;
a store forgets its own field, anything that may run JavaScript forgets everything), R3 (polymorphic calls dispatched on
the receiver's map, reusing the method load's compares), R4 (closure-identity check and the write barrier's filter
inline regardless of mid's caller limit), R5 (retype after inlining). R6 is not in this ticket. Use trace-repl where the
design needs more than the report (load elimination at loop back edges and aliasing, map-stability dependencies against
our epochs, polymorphic merges). Per item: evidence, design, invariants, alternatives, tests (adversarial ones
included), expected instruction-count effect. What happens to today's inline caches, every compatibility break listed
("we can break any backwards compatibility that would make the design more elegant / streamlined / composable /
consistent", the user's rule). Build tracks with phases and reached gate suites; risks and questions with
recommendations. Design-first, truthful, no analogies, no invented output.

Ticket created with:

```
docmgr ticket create --ticket CTK-JS-018 --title "apps/js: property access as TurboFan does it — …" --topics compiler,javascript,performance
docmgr doc add --ticket CTK-JS-018 --doc-type design-doc --title "Property access as TurboFan does it"
docmgr doc add --ticket CTK-JS-018 --doc-type log --title "Design diary"
```

## Step 1 — reading

Read `AGENTS.md`, `apps/js/README.md`, the V8 report (all 914 lines of analysis/01) and its diary's head, and the code
the design changes: `apps/js/src/ics.ts` (all), `whole.ts` (speculateWhole, accessPlan, wholeFunction's translation of
named accesses, calls, D3/D6, bailout states; lowerWholeBody's guards and the IC ops; compileWhole's vector), `tjs.ts`
(the op set), `inline.ts` (all), `virtual.ts` (header and SAFE), `narrow.ts` (all: `int32Pays` is why `sumX` is typed
float64), `profile.ts` (format, `mapPath`), `runtime/ics.rtq` (handlers, epoch, `ShapeChanged`, `MarkPrototype`,
`ClearDoubleICEntries`), `runtime/maps.rtq` (field places, `GeneralizeField`, `MakePrototypeMap`), `runtime/js.rtq`
(literal maps), `runtime/objects.rtq` (`InitialMap`), `rtq/gc.ts` (WriteBarrier), `packages/mid/src/opt/inline.ts`
(`MAX_CALLER`, `MAX_ALWAYS_CALLER`, `meta.alwaysInline`), CTK-JS-017's design-doc headings (D3–D7, tracks A–C), V8's
`load-elimination.cc` (`MayAlias`, `ComputeLoopState`, `ComputeLoopStateForStoreField`), `access-info.cc` (`Merge`,
constness), `property-access-builder.cc` (`BuildCheckMaps`, `TryFoldLoadConstantDataField`).

`git diff --stat 03c19a9 38498d7 -- apps/js/src packages` printed nothing: the report's counts are this tree's.

What shaped the design while reading:
- maps exist only at run time (initial maps, prototypes made by the program's setup), so a map check needs a run-time
  cell; and the existing IC entry (map, handler, holder, epoch) is already most of one;
- `GeneralizeField` changes a field's representation *in place* and clears Double IC entries: representation is a
  claim that needs clearing, not just a map compare;
- `MarkPrototype` can change an object's map (`MakePrototypeMap`) from inside a miss handler, which would make a cell
  fill an op that changes maps; hence I3 (prototype maps when an object becomes a prototype);
- prototype values are read at use by today's holder entries ("writes of values change no shape"): method constants
  need a new invalidation, hence the mutable bit.

## Step 2 — V8 under adversarial programs (scripts/01-adversarial-v8.sh)

First version: five programs with the change inside the hot loop, captured with trace-repl. Every program's only deopt
was an eager "Insufficient type feedback" at the branch that makes the change (the branch had never run before the OSR
compile), so the captures showed nothing about dependencies. Second try: the change made by a built-in
(`Object.defineProperty`, `Reflect.set`): same result, the built-in's call site was the uninitialized one. Third version
(kept): each program changes the objects *between two calls* of the hot function and also inside the loop, and the
script also runs node with `--trace-deopt`. Output (abridged):

```
accessor-shadow: 3 dependency invalidations, 2 deopt events
field-generalize: 1 dependency invalidations, 2 deopt events
map-change: 0 dependency invalidations, 6 deopt events
proto-swap: 1 dependency invalidations, 2 deopt events
store-forward-alias: 0 dependency invalidations, 2 deopt events
```

with `[marking dependent code … for deoptimization, reason: code dependencies]` for proto-swap, field-generalize and
accessor-shadow, and `deopt-eager … wrong map` for map-change. A first `tr` in the script mangled the JSON (it deleted
every `n`); the kept script parses the eval's JSON with node.

## Step 3 — the same programs on apps/js today (scripts/02-adversarial-ours.sh)

First run: `profile failed` for all five: the worktree had no `node_modules` (`ERR_MODULE_NOT_FOUND`). `npm install` at
the worktree's root (0.7 s, nothing changed in git), then:

```
accessor-shadow: 129998 same output as node
field-generalize: 156417500 same output as node
map-change: 41064133 same output as node
proto-swap: 329997 same output as node
store-forward-alias: 361708000 same output as node
```

## Step 4 — accesses per unit (scripts/03-access-counts.mjs)

Two training profiles per kernel (sched and props at N 2000/4000, nbody 200/400, closures 2000/4000). First run failed
(`ENOENT` on the output directory: the script did not create it). Result in `sources/03-access-counts.txt`. Three
findings changed the design: Task maps are rooted at `object:prototype` (so the profile cannot say how many in-object
slots they have → `MapPath.made`, and R1d once I saw Worker's constructor has one own `this.x` store); `t.run`'s site
has no constant (three functions) → per-receiver constants; props's literal define sites have accessor-attributed paths
(`x:8`) → define sites stay as they are.

## Step 5 — R1 + R2 simulated (scripts/04-r2-simulate.ts)

The tricky part: getting per-unit weights right. First run gave props 20 checks per iteration for 12 accesses: V8
shares one feedback slot between loads of one name from one register (`step`'s two `p.x`), so weights must be split
among all tjs copies of a *slot*, not of an ign op. Second issue: every nbody store has IC kinds 25 (own | transition |
double), and the first version forgot the receiver's map after any store whose kinds include a transition; a store
adds its key only when the receiver's profiled path lacks it. Third: sched's inner loop kept nothing because of one
`GetProperty` (`t.next`, never reached in training); found by a debug copy of the script that printed every kill
(`kill runtime_call GetProperty in b34`, the only one). Modelled as a bailout, as V8's soft deopt. Final output:

```
Scheduler.schedule: static: map checks 75 -> 17 (removed 58); own-field loads 38 -> 27 (removed 11); stores 26; prototype loads (constants after R1) 11
  per unit (estimate): map checks 26.7 -> 6.5; own-field loads 14.0 -> 9.8; stores 7.7
run (props): static: map checks 12 -> 1 (removed 11); own-field loads 8 -> 2 (removed 6); stores 4
run (nbody): static: map checks 36 -> 6 (removed 30); own-field loads 27 -> 23 (removed 4); stores 9
  per unit (estimate): map checks 296.0 -> 36.0; own-field loads 221.0 -> 181.0; stores 75.0
  hoistable out of loops: 2 checks, 5 loads (per unit, at most: 11.0 checks, 41.0 loads)
```

nbody's loads barely drop without hoisting: `a.x`, `a.y`, `a.z`, `a.mass` are loop-invariant in the inner loop, which
TurboFan gets by peeling. Hence R2c (loop-entry states).

## Step 6 — closures counted (scripts/05-closures-count.sh)

```
closures: N 200000 / 600000; node Ir 204320990 / 263552085 -> 148.1 per unit; ours-pgo Ir 149113333 / 450162822 -> 752.6 per unit; ours / node 5.08
```

with memset 28.4%, AllocateContext 20.5%, CreateClosure 10.7% of the instructions, and no `IsClosureOf` call. Checked
that closures' tjs does have `closure_is` ops (6 in the module, `cli.ts tjs … --whole --profile`): mid inlined
`IsClosureOf` into its small functions. So R4 does nothing for closures; its gap is allocation of closures and contexts.

## Step 7 — the gate plan (nothing run)

`npm run gate -- plan checkpoint --base origin/main` (prints the plan, runs nothing): for apps/js (and tools/bench-js,
which this branch's Track C commits touch) `test/apps/js`, `ladder/js`, `bench-js`, `stress/js-gc`,
`bench-js-programs` on x64 and arm64, `typecheck/apps/js`, `test/tools/bench-js`. No shared-code suite.

## Step 8 — the design doc

Written in `design-doc/01-property-access-as-turbofan-does-it.md`. Decisions worth recording here:
- claims per (function, map path), not per site: a removed check then covers every access of its path in the function,
  and R2's facts are about claims, so filling a cell changes no fact;
- a valid cell is never overwritten (Q8);
- R1 runs after `virtual.ts` (which wants keys), R3 in the translation (which `inline.ts` needs);
- R4 without touching mid: `meta.alwaysInline` already exists and its cap is 40,000 values;
- R5 as local rules plus moving pure state values into resume blocks, because the rewritten untag's bailout state still
  references the boxed sum;
- Q3 marked as the user's: bailing out instead of rejoining after unexpected calls is a trade-off with no run-time
  re-optimization behind it.

The estimates in §12 come from the counts above and a per-op cost model read off analysis/01's x86 listings; they are
labelled as estimates. Laptop only: no gate request, no timing run.

## Step 9 — commit

`docmgr doctor --ticket CTK-JS-018` first failed on the design doc's frontmatter (`yaml: unmarshal errors: line 29:
cannot unmarshal !!map into string`: the ExternalSources entry had an unquoted colon); quoted, 0 errors (the topics
warnings are the vocabulary's, as for CTK-JS-017). Committed as 66d1c45 and pushed to `ctk-js-018/map-access`. No PR.
