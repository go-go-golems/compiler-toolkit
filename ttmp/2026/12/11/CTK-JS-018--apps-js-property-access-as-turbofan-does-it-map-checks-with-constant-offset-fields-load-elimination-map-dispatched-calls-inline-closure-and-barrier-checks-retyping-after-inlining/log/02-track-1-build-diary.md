---
Title: Track 1 build diary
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
Summary: "The Track 1 build agent's diary for CTK-JS-018: R1 (map checks, constant-offset fields), R2 (maps.ts), R2c (hoisting), R3 (map dispatch); each phase, its failures, counts and commits."
LastUpdated: 2026-12-11T14:51:30.156924813-05:00
WhatFor: ""
WhenToUse: ""
---

# Track 1 build diary

The Track 1 build agent's diary. Worktree `compiler-toolkit-wt/js-018t1`, branch `ctk-js-018/track-1`, from 9762d61.
Entries oldest first. Never invented output: every listing below is pasted from a run.

## Step 0 — the request (abridged)

The coordinator's brief, 2026-12-11: build Track 1 of CTK-JS-018 (design-doc/01 phases 1.1–1.8: R1 map checks with
constant-offset fields, R2 load elimination `maps.ts`, R2c hoisting with loop-entry states, R3 map-dispatched calls) end
to end, up to an opened pull request; Track 2 (R4, R5) is built by another agent in parallel. Decisions (the user,
2026-12-11): Q3 "Bail out" (speculative code never rejoins after a generic call; untrained call targets, unseen maps at a
dispatch and the slow paths of known calls and keyed accesses bail out for the rest of the invocation); every other
recommendation stands (Q1 additive profile fields, Q2 prototype maps + mutable bit + no compiled prototype writes, Q4
hoisting not peeling, Q7 R1d, Q8, Q9 no maps in the image, Q10). Rules: no compatibility shims (old IC paths the design
retires are deleted, every break listed); tests focused on the work; laptop callgrind counts per phase; no gate requests
until one narrowed x86-64 checkpoint at the end; uu kernel timing before and after; merge origin/main once it has #66.
Don't edit the ticket's tasks/changelog/index; keep `whole.ts` edits clear of Track 2's (`closure_is` lowering, one line
each in speculateWhole and compileWhole, `retype.ts`, code beside `simplify`).

## Step 1 — reading, and the counts before

Read AGENTS.md, apps/js/README.md, the design doc (all of it), the design diary, the ticket's scripts, and the code the
design changes: `whole.ts` (all), `ics.ts` (all), `tjs.ts`, `inline.ts`, `virtual.ts`, `profile.ts`, `runtime/ics.rtq`,
`runtime/maps.rtq`, InitialMap and the literal allocations in `objects.rtq`/`js.rtq`, the feedback hooks in `ir.ts`.

New script `scripts/06-track1-counts.sh OUT_DIR`: ours-pgo's instructions per unit under callgrind, as CTK-JS-017's
v8c-08 counts them, without node (analysis/01's node numbers: sched 150.3, props 84.1, nbody 1,063.5). On 9762d61:

```
sched: N 1000000 / 3000000; ours-pgo Ir 1777681848 / 5331015310 -> 1776.7 per unit
props: N 1000000 / 3000000; ours-pgo Ir 928709409 / 2784709409 -> 928.0 per unit
nbody: N 20000 / 60000; ours-pgo Ir 308070199 / 922670199 -> 15365.0 per unit
```

the design's "today" exactly. (The first version of the script let `profile`'s stderr through: a 32 KB listing in the
output file; now redirected.)

## Step 2 — merging origin/main

The coordinator: CTK-JS-017 merged, origin/main 874cfa6 (PR #67: #65, #62, #64, #66). `git merge origin/main` before any
code change of this track: no conflict (the branch had only ticket files). Merge commit b546bbc. In apps/js/src only
`engines.ts`, `index.ts`, `rtq/externs.ts` changed; Tracks A (mid's root pass, division) and B (fused branches) change
the backend, so the "before" counts are taken again on the merged tree.

The counts on the merged tree (b546bbc), the "before" of this track from here on:

```
sched 1619.0   props 865.1   nbody 15120.0   (ours-pgo Ir per unit)
```

## Step 3 — phase 1.1, the profile (commit e2e20ac)

`ctk-js-profile/1` gains additive fields (Q1): a map path's `made` (`new:<function key>`, `literal:<n>`, `create`), and
per load receiver its `holder` and, for a prototype holder, the `constant` it read (`{fn}` or `{builtin}`). The recorder
learns allocations through a new optional `FeedbackRecorder.allocated` hook (`ir.ts` for literals, `runtime.ts` for
`new`). `profile wrong P maps:N` (and the exported `wrongMaps`) shuffles receivers, holders and constants for the wrong
profile tests. profile.test: 16/16.

## Step 4 — phases 1.2–1.4: cells, the layout model, the split (R1)

What was built (the design's §3–§4):

- **Runtime.** `STATE.mapCells` (RuntimeState slot 4) holds the module's map cells in one FixedArray. **Deviation from
  the design**, which put the cells after the feedback vector's entries: a separate array keeps the vector's indices
  (profile slot = vector index) unchanged and lets `FillMapCell` find a cell by one index. Each cell: map (Smi 0 =
  empty), epoch, its claim (a FixedArray: flags, then triples key/kind/expected), one constant word per claim entry.
  `FillMapCell(o, set)` returns the index of the set's cell holding o's map; else it fills the first empty or stale cell
  whose claim o's map satisfies; else -1. A valid cell is never overwritten (Q8). StoreField into a prototype map sets
  the new mutable bit (descriptor details bit 6) and bumps the epoch; GeneralizeField clears the cells with a Double
  claim. I3: InitialMap marks the prototype eagerly; SetPrototypeOf keeps the prototype bit and marks the new prototype,
  so FillMapCell never changes a map. New Data-only global miss handlers (`LoadGlobalDataICMiss`, `…InsideTypeofDataICMiss`)
  return the hole for an accessor: the speculative region bails out there.
- **The layout model (`layout.ts`).** Where a field lives without running anything: in-object slot count from how the
  object was made (`new:F` → F's expected properties, clamped 4..32; `literal:m`; `create` 4; unknown: only fields < 4),
  representation Double iff every profiled value of that (root, key prefix) was a number. R1d follows `G.call(this, …)`.
  **Deviation:** the plans are computed in the translation (`whole.ts`'s `planOf`, per named access, attached as a JSON
  `plan` attribute) instead of in a later pass reading the profile again: the translation already has each site's
  profile slot. The claims each function relies on are collected in `fn.meta.claims` by `access.ts`.
- **The split (`access.ts`).** After virtual.ts, a named op with a plan becomes `check_maps` + `load_field` /
  `store_field` / `store_transition` / `cell_constant` (one way), or a `map_dispatch` terminator with an arm per way and
  a cold `deopt` else (several). A Double load is boxed for the existing uses and the uses that unbox it are rewritten
  to the double.
- **Bailouts (Q3, §4.6).** Speculative slow paths now bail out instead of calling generic code: unreached named sites
  (deopt), keyed accesses with in-bounds feedback, `known_call`, `char_code_at` and `string_add`'s generic paths, global
  loads hitting an accessor, D3's fallback. S7: a site whose bailout counter is non-zero in the profile is not
  speculated again.
- **Adversarial fixtures** `test/fixtures/maps/` (10 programs: accessor-shadow, dict-holder, field-generalize,
  freeze-mid-loop, global-getter, map-change, proto-swap, rep-mismatch, store-forward-alias, two-constructors), each with
  a `.train.js` whose hot functions are the same bytecode but which never makes the change. Captured under node
  v22.23.5 with `scripts/07-capture-map-fixtures.ts`. `test/maps.ts` runs each with the training profile, and with
  `wrongMaps(trained, 18)` + bailouts seed 5 + collection every 7th allocation.

First version of the test ran five variants per program and both took ~30 s per compile+run: killed after 15 min
(exit 144). Cut to two variants and split into `maps-1.test.ts` / `maps-2.test.ts` (the gate runs files side by side).
Result, native: `ℹ pass 10 ℹ fail 0` (each program 25–43 s).

Instruction counts after R1 (`06-track1-counts.sh`):

```
sched: N 1000000 / 3000000; ours-pgo Ir 1061746416 / 3183307590 -> 1060.8 per unit
props: N 1000000 / 3000000; ours-pgo Ir 626774688 / 1878914908 -> 626.1 per unit
nbody: N 20000 / 60000; ours-pgo Ir 240579577 / 728733541 -> 12203.8 per unit
```

## Step 5 — phase 1.5, load elimination (R2, `maps.ts`)

`maps.ts`: a forward pass over each function's blocks in reverse postorder, states per edge. State: an object's maps
(the paths whose claims it satisfies), field values by (object, place, representation), cell constants by (path, key).
Removes covered check_maps, folds map_dispatch to a jump when one arm covers the known maps, replaces repeated
load_field, forwards stores, folds ConvertReceiver of a known-map object and closure_is of a cell constant (also through a
block parameter whose every incoming value is one function's constant). Aliasing: disjoint known map sets, or two
distinct allocations. Loop headers start from the entering state minus the loop body's stores/transitions (no fixpoint,
TurboFan's ComputeLoopState); an irreducible retreating edge starts from nothing. `speculateWhole({eliminateLoads:false})`
switches it off.

`scripts/08-counts-snapshot.sh DIR`: 06 on an rsync copy of the worktree, so the sources can change during the six
builds. After R2 (first version):

```
sched: N 1000000 / 3000000; ours-pgo Ir 567409355 / 1700303861 -> 566.4 per unit
props: N 1000000 / 3000000; ours-pgo Ir 381770832 / 1143903704 -> 381.1 per unit
nbody: N 20000 / 60000; ours-pgo Ir 177741519 / 540213134 -> 9061.8 per unit
```

Bug found with `CTK_JS_MAPS_DEBUG=1` (prints each block's entering maps and each op that forgets everything): a loop
body's block parameters (`arg`) were classed as kill-all, so every loop forgot everything (`loop b7: arg in b7 forgets
everything`). Fixed: `arg` is neutral. Scheduler.schedule then: check_maps 14 → 10, map_dispatch 5 → 2.

R1d also missed sched's `Task.call(this, …)`: `Task` is read from a context slot (`ctx_get`), not a global. Fixed:
a context slot every store to which is a closure of one function names that function; expected properties of
Worker/Handler/Sink 1 → 7.

## Step 6 — phase 1.7, map-dispatched calls (R3)

In the translation (`whole.ts`), a method load `o.k` whose only use is the call right after it, with `o` as the
receiver, and whose plan is a prototype constant for every map (`const` ways), is made by the call: a `map_dispatch` on
the receiver with an edge per profiled map, each reading its cell's constant (`cell_constant`) and jumping to the arm of
its function, which calls it directly (inline.ts inlines it as a hot call); the else edge is a cold `deopt` with the
state before the load (an unseen map bails out, Q3). `access.ts` adds the cell constants' `const` claims; `inline.ts`
copies `map_dispatch` terminators. maps.ts folds a dispatch whose receiver's maps one arm covers, and `closure_is` of a
block parameter joining one function's cell constants. First version also dispatched in the generic region (the
`!generic` test was missing); fixed before measuring.

Counts after R2's loop fix, R1d through context slots, and R3 (`08-counts-snapshot.sh`):

```
sched: N 1000000 / 3000000; ours-pgo Ir 429072149 / 1285299958 -> 428.1 per unit
props: N 1000000 / 3000000; ours-pgo Ir 381770832 / 1143903704 -> 381.1 per unit
nbody: N 20000 / 60000; ours-pgo Ir 177741519 / 540213134 -> 9061.8 per unit
```

Design's estimates after R1–R3: sched ~550–700, props ~590, nbody ~10,600. All three are below them.

Tests on this tree (R1–R3), native: `test/maps-1.test.ts test/maps-2.test.ts` `ℹ pass 10 ℹ fail 0`; guarded-right,
guarded-wrong, guarded-bailouts, ics, ics-setters, ics-profiles: `ℹ pass 49 ℹ fail 0` (a 40-minute run with the laptop
at load 12: Track 2 builds beside it). Committed as one commit: phases 1.2–1.5 and 1.7 share `whole.ts`, `ics.ts` and
`tjs.ts`, and were built and tested together.

## Step 7 — phase 1.6 (R2c), a data-only miss for named loads, phase 1.8 (dead paths, docs)

nbody's inner loop after step 6 kept every check and load of `a`, the loop-invariant body: `Math.sqrt` is a named load
the layout cannot place (Math's map: 45 non-enumerable properties, made by the image), so it stayed on its inline cache,
and an IC load is kill-all for maps.ts (its miss may run a getter). The loop forgot everything at it each iteration.

- **Data-only miss.** A named load left to its inline cache, in the speculative region, whose every profiled receiver
  had the key as an own data property (attrs without the accessor bit) carries `bail`: its miss calls the new
  `LoadICDataMiss` (updates the entry as `LoadICMiss`, then the value through a getter-free walk: an accessor, an element
  key or a primitive without a prototype gives the hole), and the hole bails out. maps.ts treats it as neutral.
- **R2c.** The translation puts a `loop_entry state` at each loop header of the speculative region (the state at the
  header's first instruction). `maps.ts` `hoistInvariants`, after load elimination: for a loop with one entering edge
  from a block ending in a jump, whose body has no kill-all op and no transition, every check of an object defined
  outside the loop gets a copy in the entering block with the loop-entry state (the header's parameters replaced by the
  edge's values), then the loads of that object's fields the body never stores; load elimination runs again and removes
  the copies in the loop. Every `loop_entry` is erased.
  First version hoisted nothing in the zero-trip fixture: `outside(x)` asked for `x.block`, and a function's parameter
  has none (`CTK_JS_MAPS_DEBUG=1` showed `hoist check %a0 block undefined outside false`). Fixed: a value without a
  block is outside every loop.
- **New fixtures:** `zero-trip` (a hoisted check that fails when the loop runs zero times on another map), `dispatch`
  (R3: a fourth task kind the dispatch never saw, and `B.prototype.run` replaced inside the hot loop, a site training
  never reached). Captured under node v22.23.5 with scripts/07.
- **Dead paths (§10).** The fused narrowed named load is gone: `lowerNamedLoad`'s `float64` overload and the
  `named_load` case of `fusedLoads` (keyed loads and Math.sqrt keep theirs). The unreached sites' `GetProperty` and D3's
  generic rejoin went in step 4. `IsClosureOf` is Track 2's (R4).
- **Docs:** apps/js README's "property access" row; docs/trace-repl.md's stages paragraph names the new ops.

Counts (08 on the dev copy, which had these changes):

```
sched: N 1000000 / 3000000; ours-pgo Ir 429072182 / 1285299991 -> 428.1 per unit
props: N 1000000 / 3000000; ours-pgo Ir 381770865 / 1143903737 -> 381.1 per unit
nbody: N 20000 / 60000; ours-pgo Ir 169091237 / 514280596 -> 8629.7 per unit
```

The work on a copy: while the 40-minute guarded run read the worktree's sources, the next changes were made and tested
in an rsync copy (`scratchpad/dev`) and replayed onto the worktree as the same edit scripts after it ended.

Tests on the worktree after replaying: maps-1, maps-2 (12 programs), ics, profile, rtq-builtins, objects-builtins,
native: `ℹ pass 40 ℹ fail 0`. A new `passTests` in test/maps.ts (run by maps-2) asserts what the passes did, since a
lost optimization changes no output: zero-trip's `sum` has one check, hoisted (≥1 check and ≥2 loads hoisted); dispatch's
`step` has a three-way `map_dispatch`. Alone: `✔ … (1444ms)`.

## Step 8 — Wasm, the checkpoint, timing

Wasm (laptop): the three kernels with their profiles, `--engine wasm --check`: `same output as node` each;
`CTK_JS_WHOLE_ENGINES=wasm` maps-1 and maps-2: `ℹ pass 13 ℹ fail 0`.

`npm run gate -- plan checkpoint --base origin/main` (origin/main 874cfa6) reached only apps/js's suites (13 demands:
test/apps/js, test/tools/bench-js, typecheck/apps/js, typecheck/tools/bench-js, ladder/js, bench-js, stress/js-gc,
bench-js-programs; no real-world C suite). `--arch` applies to `timing` only, so the narrowed checkpoint keeps arm64.
Submitted: `npm run gate -- checkpoint --base origin/main --suites test/apps/js,typecheck/apps/js,ladder/js,bench-js,stress/js-gc,bench-js-programs --detach`
→ r4035 (11 demands, 913 items, expected about 1 h 30 min), tree cfd7a4131add55af (HEAD 52c552d).

Timing, kernels only (`tools/bench-js/uu.sh LABEL --workloads kernels`): before from a worktree at b546bbc
(`../js-018t1-base`, `git worktree add`), r4033 `js018t1-before`; after from this worktree at 52c552d, r4050
`js018t1-after`.

props keeps one check in `run`'s loop: `CTK_JS_MAPS_DEBUG=1` says `loop b21: addition_guard in construct_target'` (the
virtual Point's construction), which maps.ts counts as a transition of unknown objects; left as an open item.

## Step 9 — the first timing, and two slow paths it found

The first "before" request (r4033) failed: `could not be run: node_modules: Cannot overwrite non-directory
…/trees/67cde743812e553f/node_modules with directory …/gate-cache/node_modules/…`. The base worktree had a
`node_modules` symlink to this worktree's (made to run the gate client), and `.gitignore`'s `node_modules/` matches only
directories, so the symlink was uploaded. Removed it; resubmitted as `js018t1-before2` (r4055).

uu, kernels, run time (ms, median of 3; before b546bbc r4055, after 52c552d r4050):

```
            ours-pgo         ours-pgo-wasm
sched       4147 → 1141      4425 → 1492
nbody       3116 → 1750      2020 → 1928
props       4944 → 7754      7010 → 9807     <- slower
arrays       874 →  823       752 →  670
collatz      209 →  275       223 →  223
strbuild     424 →  467       584 →  583
geomean (15 kernels, startup excluded): ours-pgo 0.955, ours-pgo-wasm 0.945; ours 1.015, ours-wasm 1.005
```

props contradicted the callgrind count (865 → 381 per unit at N 1e6/3e6). At the timed N (4e7) `run`'s
`checked_int32_add` of `t` overflows once (`--count-bailouts` at N 8e6: `run@67 checked_int32_add x1`), the rest of
`run` goes on in its generic region, which calls the compiled `step` and `sumX` with real literal objects, and their
checks failed on every call (`step@5 check_maps x3339412`, `sumX@0 check_maps x3339412`). Reduced to a variant starting
`t` near 2^31: only the literal `{x, y, z}` fails. The layout model said its fields are Double (the profile saw only
numbers stored), but the runtime's literal defines a computed property `undefined` first (whole.ts `literal`), so the
field is Tagged, and `FillMapCell` refused the map: every call a failed check, a cold call and a bailout. The training
run's literal shows the same thing: the key carries attributes 8 (a placeholder) in the path before its definition
(`m4: [x:8, y:8, z:8] made literal:3`). Fixed in `layout.ts`: a literal path's key with a placeholder is Tagged.
After: the variant has no failed check.

strbuild: `hash@24 char_code_at x30000`, a bailout on every call: the strings are cons strings built by `+=`, and the
inline path reads only flat ones; the slow path bailed out. Fixed: `lowerCharCodeAt` takes the built-in's own path
(an index out of bounds, a cons string to flatten) apart from the rest; in the speculative region the built-in is
called there (it runs no JavaScript) and only another callee, receiver or a non-integer index bails out. After: no
bailout in strbuild.

collatz has no property access, and its only bailout is a `string_add` after its loop (`run@74 string_add x1`); its
209 → 275 is not explained by this work (uu at load 12 during both runs).

Verification after both fixes: the three kernels print node's output natively; maps-1, maps-2 and ics: `ℹ pass 15 ℹ fail 0`.
The checkpoint r4035 (on 52c552d) is superseded by a new one on this tree.

The coordinator (during r4081): CTK-043's elastic timing is merged (origin/main 7238e1e) and deployed; let r4081 finish,
and merge origin/main before any further timing request so it uses the new format. `--arch x64` does not narrow a
checkpoint today (r4068 runs test/apps/js on bling too); accepted.

## Step 10 — timing after the fixes

uu, kernels, run time (ms, median of 3; before b546bbc r4055, after 0671452 r4081):

```
            ours-pgo                 ours-pgo-wasm
sched       4147 → 1124 (0.27)       4425 → 1490 (0.34)
nbody       3116 → 1747 (0.56)       2020 → 1924 (0.95)
props       4944 → 4377 (0.89)       7010 → 6351 (0.91)
arrays       874 →  799 (0.91)        752 →  670 (0.89)
strbuild     424 →  392 (0.92)        584 →  508 (0.87)
closures     125 →  122 (0.98)        236 →  209 (0.89)
collatz      209 →  274 (1.31)        223 →  223 (1.00)
fib          178 →  197 (1.11)        286 →  286 (1.00)
numstr       878 →  937 (1.07)       1093 → 1175 (1.08)
strsearch    471 →  507 (1.08)        332 →  340 (1.02)
geomean (15 kernels): ours-pgo 0.902, ours-pgo-wasm 0.909; ours 1.009, ours-wasm 1.002
```

props gains less on uu than its count says (0.44 by callgrind): at the timed N its `t` overflows (a bailout the
training size never shows), and the rest of `run` runs in the generic region on both trees.

collatz has no property access. Its instructions at N 1e5 (callgrind, v8c-07 build, same profile): base 131,244,009,
after 131,147,473 (the base measured from `../js-018t1-base` with a copy of node_modules whose workspace links point into
it). The 1.31 is not in the instructions executed; code placement is the remaining candidate. The tjs of collatz's
`run` keeps the loop headers' states after `loop_entry` is erased; erasing them changed collatz's count by nothing
(131,147,473 both), so it is not that, and the change was not kept.

## Step 11 — the checkpoint's first failures

r4068 (tree of 0671452) at 720 of 913: `test/apps/js` `guards.test.ts` fails on both architectures:

- `the two regions: … a state some guard uses`: the loop headers' `bailout_state`s stayed after `loop_entry` was erased
  (the step 10 cleanup, reverted because it changed no count, is what this test asks for). Restored: `hoistInvariants`
  erases each header state nothing else uses.
- `polycalls.js: a call dispatches on its profiled targets …`: `Expected 1, actual 0` for sumOne's `closure_is` count.
  sumOne's `shapes[i].area()` is now an R3 map dispatch, whose arms' cell constants name the function, so no closure
  test is left. The test counts the dispatched targets from both: closure tests and cell constants' functions.

Locally `test/guards.test.ts`: `ℹ pass 8 ℹ fail 0`.

## Step 12 — merge, and the checkpoint that passed

r4068's verdict: FAIL only in guards.test (both architectures), everything else passed (ladder/js, bench-js,
stress/js-gc, bench-js-programs on x64 and arm64, typecheck). Merged origin/main (cef3006, with CTK-043's elastic
timing) as 1ad83c9; no conflict. Resubmitted the same narrowed checkpoint:

```
PASS  checkpoint ctk-js-018/track-1 (r4109) on tree f68f5e2879b160c4 after 43:12: 913 items, 913 run, 0 shared, 0 already proven
pass  test/apps/js @x64        checks-on 556 (14 skipped), checks-off 663
pass  test/apps/js @arm64      checks-on 556 (14 skipped), checks-off 663
pass  typecheck/apps/js @x64   ok 1
pass  ladder/js @x64, @arm64   interp 7, mid 7, wasm 7, native 7
pass  bench-js @x64, @arm64    17 per build (node, node-sparkplug, node-jitless, ours, ours-wasm, ign, ours-pgo, ours-pgo-wasm)
pass  stress/js-gc @x64, @arm64   checks-off 126
pass  bench-js-programs @x64, @arm64   11 per build
```

No timing request after the merge: the tree after r4081 changed only the unused loop states (no instruction changed
in collatz, step 10) and guards.test.

## Step 13 — the pull request, CI, the report, the merge

- PR #74 (https://github.com/go-go-golems/compiler-toolkit/pull/74), opened on 85cf4a5 with the instruction counts,
  the uu timing, the coverage and the narrowed verdict r4109 in its body.
- GitHub Actions on 85cf4a5: `gb-firmware` pass (2m57s); `test` was still running about an hour later (other branches'
  runs took about an hour that evening) when the coordinator merged #74 through #75 (main 16787a1, with Track 2's #73
  and CTK-044). The one conflict was `speculateWhole`'s pass order, resolved as R1, R2, then R5. The `integrate`
  verdict and the integrated timing run on main; no further gate request was sent for #74.
- Vault report: `Projects/2026/12/11/PROJECT REPORT - CTK-JS-018 Track 1 Map Checks, Load Elimination and
  Map-Dispatched Calls - A Technical Deep Dive.md` (go-go-parc 2f965b4, pushed).

Open:

- props keeps one check per iteration of `run`'s loop: the virtual `Point`'s `addition_guard` counts as a transition of
  unknown objects in maps.ts, so the loop is not clean for R2c.
- At bench sizes, props' `t` overflows int32 and the rest of `run` is generic: the training size never shows it.
- collatz 1.31, fib 1.11, numstr 1.07 and strsearch 1.08 slower on uu (ours-pgo) with the same instructions executed
  (collatz measured): not explained.
