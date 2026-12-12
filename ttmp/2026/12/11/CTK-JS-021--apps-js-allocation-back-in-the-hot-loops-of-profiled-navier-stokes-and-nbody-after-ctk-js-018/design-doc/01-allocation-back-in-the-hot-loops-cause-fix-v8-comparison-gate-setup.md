---
Title: 'Allocation back in the hot loops: cause, fix, V8 comparison, gate setup'
Ticket: CTK-JS-021
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/corpus/inplace.js
      Note: the test program (both patterns)
    - Path: repo://apps/js/src/ics.ts
      Note: lowerKeyedLoad/lowerKeyedStore handle every fast elements kind inline
    - Path: repo://apps/js/src/tjs.ts
      Note: keyed_load/keyed_store lose the doubles attribute
    - Path: repo://apps/js/src/whole.ts
      Note: storedAt (R1 stores fused) and the keyed lowering without doubles
    - Path: repo://apps/js/test/inplace.test.ts
      Note: the allocation-count test
ExternalSources: []
Summary: Why profiled navier-stokes and nbody allocate again after CTK-JS-018 (two lowering gaps around R1 and R1e), the fix, how V8 keeps the same loops allocation-free, and the gate setup.
LastUpdated: 2026-12-11T21:36:44.868649698-05:00
WhatFor: ""
WhenToUse: ""
---

# Allocation back in the hot loops: cause, fix, V8 comparison, gate setup

CTK-JS-018 made property access in apps/js work the way TurboFan's does: map checks with fields at constant offsets
(R1), load elimination (R2), map-dispatched calls (R3), inline closure checks (R4) and retyping after inlining (R5). It
made most programs faster. Two got worse in one specific way: their profiled builds started allocating in loops that
had allocated nothing before. navier-stokes' profiled Wasm build collected garbage 74 times where it had collected once,
and ran 2.07× slower on uu; nbody's collected 858 times where it had collected never. This document explains why, with
the evidence, what the fix is and why it has this shape, what V8 does in the same loops, and how the change is gated.

The fix brings both programs back to their old collection counts. navier-stokes' profiled builds take 0.66× (native) and
0.53× (Wasm) of main's time, nbody's 0.57× and 0.48×. The first version (PR #81)
had a cost: crypto's profiled builds became slower, 1.16× native and 1.33× Wasm. A second change on
`ctk-js-021/crypto` removes it by instruction count (§3.4, §7.3); that one has not been timed.

The short answer on the cause: there are two, both in the last step of apps/js's pipeline, where the typed IR (tjs) is
lowered to mid. Neither is in the optimizations themselves.

1. **nbody:** the lowering never boxes a double that is only stored, because the store can write the double directly.
   That rule listed the store ops that existed before CTK-JS-018. R1 added two new store ops, and they were not
   added to the list. So every field store in nbody's loop now boxes its value first (a HeapNumber allocation) and
   then copies the box's value into the field.
2. **navier-stokes:** a keyed access such as `p[i] = 0` decides, from its training profile, whether to handle arrays
   whose elements are stored as doubles inline. `p[i] = 0` only ever stores the Smi 0, so the profile says "no
   doubles" even though `p` is an array of doubles. Before CTK-JS-018 such an access called the runtime on those
   arrays: slow, but it allocated nothing. R1e turned that miss into a **bailout**, which leaves the optimized code
   for the rest of the function. From then on the function's generic copy runs, and it boxes every double it stores.

## 1. Background: what "allocation in the loop" means here

Three terms from apps/js are needed to follow the argument.

- A **Smi** is a small integer stored directly in a tagged word. A **HeapNumber** (a "box") is a heap object holding
  one double. A JavaScript number is one or the other. Making a HeapNumber allocates 16 bytes from the young
  generation, a 4 MiB semispace (`apps/js/src/rtq/gc.ts`, `SEMISPACE_BYTES`). Each time it fills, the collector runs.
  So the number of collections measures how much a run allocated: 858 collections over nbody's 3,000,000 time steps
  is about 1,150 bytes per step, which is about 70 boxes. A step does 75 double field stores.
- A **profiled build** (`ours-pgo`, `ours-pgo-wasm`) is compiled with the profile of a training run: the program at a
  smaller size on apps/js's interpreter, which records the values each instruction saw (CTK-JS-014). Optimized code is
  a **speculative region** that assumes what the profile saw. Each assumption has a guard. A failed guard **bails out**
  to a **generic region**, a copy of the function that assumes nothing and works on tagged values, so it boxes every
  double it produces. A bailout does not recompile anything. The function continues in its generic region until it
  returns, and the next call starts in the speculative region again.
- apps/js arrays have V8's **elements kinds**: a Smi kind and a tagged kind store tagged words (`FixedArray`); the double
  kinds store raw doubles (`FixedDoubleArray`, kinds 4 and 5). Writing a double into a double array allocates nothing.
  The runtime moves an array to a more general kind when a value does not fit (CTK-JS-015).

## 2. Evidence

### 2.1 Reproduction

Both trees, on the laptop: `bench.ts build --workloads navier-stokes,nbody --builds ours-pgo,ours-pgo-wasm`, then
`wasm-run.mjs`, which prints the module's collection count:

| build | c028429 (before CTK-JS-018) | 08bafb2 (main) |
|---|---:|---:|
| navier-stokes ours-pgo-wasm | gc 1, 559 ms | gc 74, 1,457 ms |
| nbody ours-pgo-wasm | gc 0, 3,320 ms | gc 858, 2,255 ms |

### 2.2 Eliminating candidates

The brief listed five candidates (R1, R2/R2c, R3, R4, R5). Two cheap observations narrowed them.

- Load elimination off (`compileWhole(…, { eliminateLoads: false })`, ticket script `01-gcwasm.ts`): still 74 and 858.
  R2 and R2c are not involved.
- nbody with `--count-bailouts`: one bailout in the whole run (`check_maps` in the top-level code, once). So nbody's
  allocation happens inside its speculative region, not in a generic region.

### 2.3 nbody: R1's stores box their value

R1 splits a named store whose receivers all have the same layout into `check_maps` and `store_field` at a constant
offset. This is `advance`'s `a.x += dt * a.vx` after R1 (`sources/after-nbody-advance-speculative.tjs`):

```
check_maps %29, %33 {m10}
%1433 = load_field %29.x @24 double
%1435 = load_field %29.vx @48 double
%54 = float64_mul %a1, %1435
%55 = float64_add %1433, %54
%61 = float64_to_tagged %55
store_field %29, %61, %60 .x @24 double
```

`float64_to_tagged` boxes a double. CTK-JS-015 added a rule to the lowering (`whole.ts`, `lowerWholeBody`,
`storedDoubles`): a `float64_to_tagged` whose only uses are stores is not lowered at all; each store receives the raw
double and boxes it only on a path that really needs a tagged value. For a Double field (a field whose map says it holds
a number), the store then writes the double into the box the field already owns, which allocates nothing. The rule
named its stores like this:

```ts
const storedAt = (x: V): number => (x.kind === 'named_store' ? 1 : x.kind === 'keyed_store' ? 2 : -1);
```

`store_field` and `store_transition` are not in it. So `%61` is lowered as written: a new HeapNumber on every store,
then `lowerStoreField` reads the value back out of it and writes it into the field's own box. One dead box per field
store is the 70 per step of §1.

### 2.4 navier-stokes: a Smi store's miss became a bailout

navier-stokes' `project` starts with

```js
for (var i = 1; i <= width; i++ ) {
  div[++currentRow] = h * (u[++nextValue] - u[++prevValue] + v[++nextRow] - v[++previousRow]);
  p[currentRow] = 0;
}
```

and `p` is an array of doubles (the caller passes `u0`, which other code fills with doubles). The tjs of the
speculative regions before and after CTK-JS-018 have the same operations, op for op. The difference is in the keyed
accesses (`sources/before-project-speculative.tjs`, `sources/after-project-speculative.tjs`):

```
before:  keyed_store %a2, %584, %697, 0
after:   keyed_store %a2, %720, %897, %896, doubles=0, bail=1
```

The `doubles` attribute (shown as the bare `0` before) came from `keyedDoubles` in `whole.ts`: did the training run see
a HeapNumber loaded or stored at this site? At `p[i] = 0` it never did, because the stored value is always the Smi 0.
With `doubles=0`, `lowerKeyedStore` sends double-kind arrays to the access's miss. The miss used to call `JSSetKeyed`,
which stored the 0 and returned. R1e (CTK-JS-018 §4.6) added `bail=1` to every keyed access whose profile saw no
out-of-bounds index and no hole, and made its miss a bailout. So a call of `project` that is given a
double `p` leaves the speculative region at the first `p[i] = 0` and runs the rest of the function in the generic
region: both loops, including `u[++currentPos] -= wScale * (…)`, whose generic store boxes every double.

Loads have the same gap: a site trained on Smis that meets a double array also misses, and now bails out. The
experiments of §3 show that both matter. With only the stores fixed, navier-stokes still collected 13 times; with the
loads fixed too, once. Two things here are inferred rather than measured: navier-stokes' bailouts were not counted (only
nbody's were), and which load sites made the remaining 12 collections was not traced.

### 2.5 The instruction counts agree

Native profiled build of navier-stokes, `valgrind --tool=callgrind` (laptop; `sources/callgrind-navier-stokes-*.txt`):

| function | c028429 | 08bafb2 (main) | this fix |
|---|---:|---:|---:|
| whole program | 6,651,486,917 | 8,109,836,874 | 5,835,951,778 |
| `lin_solve#direct` | 4,195,679,631 | 4,038,577,094 | 4,038,577,094 |
| `project#direct` | 587,914,040 | 1,437,598,968 | 561,356,362 |
| `addFields#direct` | 215,439,151 | 425,919,383 | 233,710,774 |
| `SetElement` + `FastElementStore` + `GetElement` + `JSSetKeyed` | 621,335,673 | | `SetElement` 29,071,179 |

For this program the runtime calls c028429 made for double elements at Smi-trained sites are mostly gone as well
(`SetElement` falls from 203 M to 29 M instructions; the others are below the ten largest functions), so it executes
12 % fewer instructions than before CTK-JS-018. Fewer instructions is not the whole story for time: see §7.

## 3. The fix

### 3.1 R1's stores take a stored double unboxed

`storedAt` lists `store_field` and `store_transition`, whose value is argument 1, as `named_store`'s is. Both
lowerings (`ics.ts` `lowerStoreField`, `lowerStoreTransition`) already accept a `StoredValue` of `{ f64 }` and box it
only where needed: into a Tagged field, as a Double field's first box, or never when the Double field already has a box.
A failed guard in them resumes from a bailout state that carries the double itself, not the box, so nothing else
referred to the skipped `float64_to_tagged`.

### 3.2 Keyed accesses handle every fast elements kind inline

`lowerKeyedLoad` and `lowerKeyedStore` read and write the double kinds inline at every site. The `doubles` attribute
of `keyed_load` and `keyed_store`, `keyedDoubles`, and the two functions' `doubles` parameter are deleted (a
compatibility break inside apps/js; no shim).

Why delete the attribute rather than give it a better source? Because no training run can provide the fact it needs.
Whether `p`'s elements are doubles is a property of the array in our runtime when the program is timed; apps/js's
interpreter, which records the profile, has no elements kinds at all, and the values a site stores (always the Smi 0)
say nothing about the array they are stored into. V8 does have this fact: its feedback records the receiver's map,
and the map carries the elements kind (§4). We dispatch on the kind at run time instead, which costs a compare and a
branch per access, and the inline double path is a few instructions per site (which is not free: §7.3):

| access | Smi or tagged kinds | double kinds |
|---|---|---|
| store of a Smi | the word | `smiToFloat64`, stored |
| store of a double (unboxed by §3.1's rule) | a Smi if integral, else boxed (tagged kind) or a miss (Smi kind) | NaN made canonical, stored |
| store of a tagged number | the word (Smi kinds: Smis only) | a Smi or HeapNumber read, stored |
| load, fused with `untag_float64` | untagged | the raw double |
| load, tagged result | the word | `float64ToNumber`: a Smi when integral, else a new HeapNumber |

The last row is the one place this can allocate. It replaces a call of `JSGetKeyed`, which allocated the same box, or
a bailout, after which the generic region allocated many.

Three alternatives:

- **Keep `doubles`; on a double array at a `doubles=0` site, call the runtime instead of bailing out.** This is what
  c028429 did. It removes the regression and adds no inline code, but leaves the element builtins in navier-stokes'
  loops (621 M instructions there). Measured later for loads
  only, it recovers 29 % of crypto's regression (§7.3).
- **Record elements kinds in the profile**, as V8 does. This is the complete answer: a site would get only the kinds it
  saw. It needs the profiling interpreter to model elements kinds, a larger change than this ticket.
- **Every fast kind inline at every site** (chosen for PR #81; loads refined in §3.4): the simplest rule, and it removes an attribute based on the wrong
  fact. Its cost is code at sites that never see a double array.

*This table and the choice below describe PR #81. Its last row, at a site whose profile saw no double, turned out to be
the expensive one, and §3.4 replaces it.*

### 3.3 What did not change

maps.ts (R2), R3, R4, retype.ts (R5) and the profile format are untouched. `bail=1` on keyed accesses (R1e) stays: a
real miss (an index out of bounds, a hole, a dictionary-mode array, a non-number into a double array) still bails out.
Those are what R1e was for, and with this fix a double array is no longer a miss.

### 3.4 The second change: a load that never saw a double

PR #81 gave every keyed load an inline double path that ends by boxing the value and continuing with the program. In a
loop over integer arrays that path never runs, yet it costs the loop (§7.3). What matters is where a rare path goes:

- a path that **leaves** the loop, as a bailout does, costs the loop nothing;
- a path that calls the runtime or allocates and then **returns** into the loop does cost it, even when never taken.

So a keyed load that bails out on a miss, and whose profile saw no double, now treats a double element by what reads the
loaded value:

| readers of the value | a double element that is a Smi (2.0) | any other double (1.5, -0, NaN) |
|---|---|---|
| only `untag_int32` guards | that Smi, with no call | a miss: a bailout |
| anything else | a cold runtime call (`JSGetKeyed`) | the same call |

The first row gives up nothing. Its guard accepts only int32s, so 1.5 would bail out there in any case. The second row is
what keeps navier-stokes in its speculative region. All other loads keep the inline path: a site that saw doubles needs
it, and a site whose miss returns has a returning path already. Stores are unchanged: inline for every kind.

The attribute `doubles` is therefore back on `keyed_load`, with a narrower meaning. In §2.4 it decided whether a double
array *bails out*, which was wrong. Now it decides only how a double is read.

## 4. How V8 keeps these loops allocation-free

The question for V8 is the same: does TurboFan's code for these loops allocate? `trace-repl capture` of
`apps/js/corpus/inplace.js` (this ticket's test program, which has both patterns; node 22.23.5, V8 12.4.254.21) and a
query over TurboFan's last graph of each function (`sources/v8-inplace-turbofan.json`):

```js
const tfOps = n => q.run(v8.function(n).stages("turbofan").last().nodes({}).select("id","op","site","attrs"), {maxRows: 1000}).rows;
["advance","addFields","project","run"].map(n => n + ":" + tfOps(n).filter(r => /Allocate/.test(r.op)).length)
// ["advance:0", "addFields:0", "project:0", "run:0"]
```

No function has an `Allocate` node. The two patterns become:

- **`p[i] = 0` into a double array** (offset 12, `SetKeyedProperty a0, r0, [3]`, feedback `StoreKeyedSloppy
  MONOMORPHIC`): node 110 `StoreElement` whose value is node 143, a `Float64Constant` made at the same site. The
  keyed store IC recorded the receiver's map, whose elements kind is a double kind, so JSNativeContextSpecialization
  turned the store into a raw double element store, with the constant converted at compile time. The stored value was
  always a Smi, as in our profile; V8 does not look at the value to choose the elements kind, it looks at the map.
- **`b.x += dt * b.vx`** (offsets 17–51): `CheckMaps`, then `LoadField` twice per double field (the field's box, then
  the box's value) and `StoreField` into the box. V8's Double fields own a mutable box and stores write into it
  (V8 12.4 does not keep a double unboxed inside an object). This is exactly what apps/js's `lowerStoreField` does when
  it receives the double unboxed, which §3.1 restores.

Neither needs escape analysis. The boxes our code made were never live beyond the store that consumed them (nbody), or
were made by a generic region that V8 would never have entered (navier-stokes). V8 avoids the first by construction,
since its graph never boxes a value only to store it. It avoids the second because its feedback names the map. Our
runtime kind dispatch reaches the same result without a profile of elements kinds.

## 5. Testing

### 5.1 The focused test

`apps/js/corpus/inplace.js` reproduces both patterns at small size: three bodies whose first one starts with Smi fields
(nbody's sun), updated through split stores; `addFields`; and `project`, which stores the Smi 0 into a double array
and then does double work on another array in the same loop. `apps/js/test/inplace.test.ts` compiles it with its own
training profile and a collection at **every** allocation (`gc: { interval: 1 }`), runs it as Wasm in-process, and
reads the module's `gc_count`, which is then its allocation count. It asserts node's output and fewer than 1,000
allocations for 2,000 iterations, for both `tierUpOnEntry` settings. With the fix: 247 each. On main: 40,247 each (20
per iteration). As a corpus program it also runs in every corpus-wide suite (generic, maps, guarded…).

The second change adds two tests to the same file, on a small program compiled from source by apps/js's own front end. One
checks the property of §3.4 in the code: the speculative loop of an integer kernel trained on integers contains no call
at all (it fails with PR #81's source). The other trains on integers, runs on arrays holding fractions, -0, NaN, 2^32 - 1,
-2^31 and a hole, and compares with node's own results.

### 5.2 The gate, designed up front

The change touches `apps/js/src` and adds an apps/js test and corpus program, nothing in `packages/` and no lowering
shared with another app. By AGENTS.md this is a narrowed checkpoint, native only, on x86-64 and AArch64, without the
real-world C suites. The plan, from `npm run gate -- plan checkpoint --base 08bafb2` on this branch:

```
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree 6f21fe22bfce against 08bafb2: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: apps/js
  request 1: checkpoint worktree: 13 demands, 13 items, about 284 core-minutes; expected about 20 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/js                            x64        1 item   19.0 min on 4  f83c5e0a8980f8a9?
    required    test/apps/js                            arm64      1 item   19.0 min on 4  4c066c71be2cb231?
    why: the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break
    required    test/tools/bench-js                     x64        1 item       18 s on 2  e12a358cc5117519?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/js                       x64        1 item       12 s on 1  b8948cf899176bcc?
    required    typecheck/tools/bench-js                x64        1 item       12 s on 1  29eeff64d9275e5f?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item    5.5 min on 1  df4030f243d279fd?
    required    ladder/js                               arm64      1 item    5.5 min on 1  3ff7ca907db84227?
    why: the JS kernels' outputs against node 22's on every JS build (CTK-JS-008); at `test`, apps/js's own tests compile whole programs on every engine
    required    bench-js                                x64        1 item    1.0 min on 2  396edb3ad62a8715?
    required    bench-js                                arm64      1 item    1.0 min on 2  a46e23217f5dcc00?
    why: apps/js's programs under the collector's stress mode (CTK-JS-005) (g.join in 37-suites-js-gc.ts)
    required    stress/js-gc                            x64        1 item    9.0 min on 2  2d7e98dffb443de8?
    required    stress/js-gc                            arm64      1 item    9.0 min on 2  ef4ab7ee0eb73c96?
    why: the real programs' outputs against node 22's on every JS build (CTK-JS-016) (g.join in 45-bench-js-programs.ts)
    required    bench-js-programs                       x64        1 item   20.0 min on 2  cbbd9e78f84e634c?
    required    bench-js-programs                       arm64      1 item   20.0 min on 2  53f5cbbc9b5735b9?
```

The plan excludes the real-world programs and other apps' suites (the change reaches apps/js and, through
the package, tools/bench-js). The verdict request is the same set of suites, named, so that it stays this size if the
configuration changes underneath:

```sh
npm run gate -- checkpoint --base 08bafb2 --no-supersede \
  --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs
```

No ticket gate script: no suite is added (the new test is part of `test/apps/js`), and no minimum changes.

Locally, only `node --test test/inplace.test.ts` and the corpus count test that a new corpus program can change
(`tjs.test.ts`, "random arguments"). Nothing else runs by hand.

What happened: the first request, r4370, was cancelled after 47 minutes with 668 of 675 items passed and 7 failed,
none from the fix. `typecheck/apps/js` caught a type error in the new test (node's type stripping does not check
types), and `generic-coverage-{1,2,3}` (checks off and on) caught the per-share function counts that a new corpus
program changes (`test/generic.ts` `COVERAGE`, `COVERAGE_SHARES`: 514 → 520 functions, int32 and generic unchanged).
Both fixed in one commit; the same narrowed request was resubmitted as r4505. r4505 was then cancelled unfinished on
the coordinator's instruction, with 804 of its 927 items passed, none failed, and 123 not run, all of them
`test/apps/js` on x86-64. **So this branch has no passing gate verdict of its own:** the user wants all open tickets
merged together and tested once, and the final verdict is that integration run's. GitHub Actions passed on 2f9c6a3
(`test`, `gb-firmware`); the commits after it change only `ttmp/`. The lesson for the testing budget: after
adding a corpus program, one gate `test` is cheaper than guessing locally which pinned counts it moves.

**For the second change there is no checkpoint**, on instruction: one integration run covers all open tickets. By hand:
`inplace.test.ts` (4 of 4) and `guarded-wrong.test.ts` on elementkinds and arrays, native (2 of 2).

### 5.3 Timing

One timing request on uu (`tools/bench-js/uu.sh`) on this branch: kernels and programs, builds `node, ours, ours-pgo,
ours-wasm, ours-pgo-wasm`. Its base needs no second request: `git diff 16787a1 08bafb2 -- apps tools packages .gate.d`
is empty, so CTK-JS-018's integration after-runs (`js018i-after-k`, `js018i-after-p`: r4150, r4260) timed exactly
this branch's base compiler with the same harness, and its before-runs (r4132, r4248) time c028429. Collection counts
come from the Wasm cells' `detail.gc`; instruction counts from the laptop callgrind of §2.5.

## 6. The implementation as built

PR #81 (merged, b1550ba) changes code in two commits: 196372b (the fix and the test) and 542bf24 (the test's type and the
corpus counts). Its files are below. The second change is 5c15b73 on `ctk-js-021/crypto`: `DoubleElement` and
`lowerKeyedLoad` in ics.ts, `onlyInt32` and the `doubles` attribute in whole.ts, and the two tests.

| file | change |
|---|---|
| `apps/js/src/whole.ts` | `lowerWholeBody`: `storedAt` returns 1 for `store_field` and `store_transition`, so `storedDoubles` covers R1's stores; the keyed branch of `wholeFunction` no longer computes a `doubles` attribute; `keyedDoubles` deleted; the `keyed_load`/`keyed_store` lowering calls the two functions below without it |
| `apps/js/src/ics.ts` | `lowerKeyedLoad(rt, o, key, int32, miss[, float64])`: the double kinds always inline; `lowerKeyedStore(rt, o, key, value, int32, miss)`: the double kinds inline whenever the value is a number (`other === null`), and the "box a double at a site that saw none" prologue is gone |
| `apps/js/src/tjs.ts` | `keyed_load`, `keyed_store`: attributes `{ bail: 'int?' }` only |
| `apps/js/corpus/inplace.js` (+ `.listing`, `.stdout`) | the test program, captured under node 22.23.5 (`npm run corpus -- inplace`) |
| `apps/js/test/inplace.test.ts` | the allocation-count test (§5.1) |
| `apps/js/test/generic.ts` | corpus coverage counts with inplace.js |

The diff of the fix is small: 34 lines in ics.ts, 23 in whole.ts, 8 in tjs.ts. Its shape in whole.ts:

```ts
// the fusion rule (lowerWholeBody)
const storedAt = (x: V): number => (x.kind === 'named_store' || x.kind === 'store_field' || x.kind === 'store_transition' ? 1 : x.kind === 'keyed_store' ? 2 : -1);
// the keyed lowering
if (k === 'keyed_load' && fusedLoads.has(v)) {
  const l = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss, true);
  …
} else if (k === 'keyed_load') r = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss);
else lowerKeyedStore(rt, a(0), a(1), stored(v.args[2] as V), int32, value => void (state ? bailOut(state, value) : builtin('JSSetKeyed', a(0), tagKey(), value)));
```

Compatibility breaks, all inside apps/js: the tjs attribute `doubles` of `keyed_load` and `keyed_store` (a tjs dump no
longer prints it), `keyedDoubles`, and the `doubles` parameter of `lowerKeyedLoad` and `lowerKeyedStore`. Nothing
outside apps/js used them (`grep -rn` over apps, tools and tests). No shim.

The ticket's scripts (`scripts/`): `01-gcwasm.ts` (a profiled Wasm build with extra `compileWhole` options; `$DUMP`
prints a function's tjs), `02-native-named.ts` (a profiled native build with its function names, for callgrind),
`03-cg-names.py` (callgrind's top functions by name), `04-compare.py` (the timing tables of §7).

## 7. Results

uu, CPU 15 at 3.8 GHz, request **r4384** (PASS, 27 items, 3 rounds). "Main" is CTK-JS-018's after-run of the same
compiler as 08bafb2 (r4150, r4260); "before" is c028429 (r4132, r4248). These are separate runs, hours apart on a
shared machine, so the node and unprofiled columns serve as controls: this change cannot affect node, and cannot affect
the unprofiled builds' keyed accesses, which already handled doubles inline. All tables:
`sources/timing/uu-compare.md`; means and sizes: `sources/timing/summary.txt`.

### 7.1 The two target programs

| program, build | before CTK-JS-018 | main | this branch | ÷ main | ÷ before | collections |
|---|---:|---:|---:|---:|---:|---|
| navier-stokes, native | 378 ms | 518 ms | **342 ms** | 0.66 | 0.91 | (not reported natively) |
| navier-stokes, Wasm | 790 ms | 1,637 ms | **863 ms** | 0.53 | **1.09** | 1 → 74 → 1 |
| nbody, native | 3,123 ms | 1,748 ms | **996 ms** | 0.57 | 0.32 | (not reported natively) |
| nbody, Wasm | 2,057 ms | 1,879 ms | **896 ms** | 0.48 | 0.44 | 0 → 858 → 0 |

Collections are back to their earlier counts, and no other workload's count changed. nbody gains both ways. In
navier-stokes the native build is now faster than before CTK-JS-018. Its Wasm build recovers most of the loss but stays
9 % slower than before CTK-JS-018, with its unprofiled Wasm build 3 % slower in the same comparison; the rest is
unexplained.

### 7.2 The sets

Geometric means, this branch ÷ main:

| set | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| 16 kernels | 1.050 | 1.018 | 0.992 | 1.053 | 0.997 |
| 10 programs | 1.059 | 1.055 | 1.032 | 1.035 | 1.042 |
| 9 programs, without splay | 1.024 | 1.016 | 0.983 | 0.983 | 1.007 |

Outside the two target programs there is no general gain: the sets are flat or slightly slower, and the controls drifted
by 2 to 5 % as well. splay is given separately because every one of its builds slowed, node's included (1.43 for node,
1.42 to 1.65 for ours), most were marked noisy, and its native profiled binary has the same size. That is the machine,
not this change.

### 7.3 A cost: crypto's profiled builds are slower

| program | build | main, rounds (ms) | this branch, rounds (ms) | ratio | binary size |
|---|---|---|---|---:|---:|
| crypto | native profiled | 447, 447, 447 | 518, 521, 518 | **1.16** | +2.3 % |
| crypto | Wasm profiled | 2157, 2167, 2111 | 2835, 2862, 2946 | **1.33** | +5.2 % |
| crypto | native, unprofiled | 1433, 1437, 1435 | 1439, 1440, 1444 | 1.00 | |
| crypto | Wasm, unprofiled | 1835, 1839, 1827 | 1855, 1881, 1862 | 1.01 | |
| acorn-parse | native profiled | 3089, 3127, 3103 | 3618, 3433, 3491 | 1.13 | −1.3 % |
| acorn-parse | Wasm profiled | 8647, 8501, 8420 | 10775, 9963, 10319 | 1.21 | −3.4 % |
| deltablue | Wasm profiled | 2103, 2109, 2112 | 2463, 2659, 2400 | 1.17 | +0.3 % |

**crypto is a real regression.** The rounds agree to within 1 % natively, both runs used CPU 15, and the controls did not
move. It is native 7 % faster and Wasm 26 % slower than before CTK-JS-018. **acorn-parse is not**, by count: its
native build executes 26,142,579,972 instructions on 08bafb2 and 26,142,694,546 with PR #81, the same to 0.0004 %. Its
slower times come from something other than extra work: the two runs used different CPUs, its controls drifted 4 to 10 %,
and its binary is laid out differently. deltablue slowed only in Wasm (its
native profiled build is 6 % faster), with one noisy cell.

**The cause, counted.** Profiled native crypto at its timed size, under callgrind, every variant compiled from the same
listing and training profile (`scripts/15-counts.sh`):

| variant | instructions | ÷ 08bafb2 |
|---|---:|---:|
| 08bafb2, before PR #81 | 7,459,891,201 | 1.000 |
| PR #81 (main, 203806b) | 8,967,294,572 | **1.202** |
| a double at an untrained load: a cold runtime call | 8,534,779,176 | 1.144 |
| … a miss, as 08bafb2; stores inline | 7,456,243,195 | 1.000 |
| … a Smi when it is one, else a miss; stores inline | 7,551,280,212 | 1.012 |
| loads and stores both a miss | 7,454,954,646 | 0.999 |

The 1.5 G extra instructions are all in the big-number functions that inline `am3`, a loop over arrays of small integers
(`montSqrTo`, `bnpSquareTo`, `montMulTo`, `montReduce`, `bnModPow`, `bnpExp`); the runtime's builtins execute the same
number as before. The variants separate the parts. The stores' inline double path costs nothing. The loads' path costs
everything, and moving it out to a cold call is not enough, because the call still returns. An earlier version of this
section guessed at code size; that was wrong.

Why a returning path costs so much is likely this: the compiler may not assume that memory is unchanged after a call, so
after the point where the rare path rejoins the loop it reads the array's map, elements and length again. Which pass
loses what was not traced.

**The result of the second change**, the same four programs:

| profiled native build | 08bafb2 | PR #81 (main) | second change | ÷ 08bafb2 | ÷ main |
|---|---:|---:|---:|---:|---:|
| crypto | 7,459,891,201 | 8,967,294,572 | **7,567,847,038** | 1.014 | 0.844 |
| navier-stokes | 8,109,839,319 | 5,835,954,908 | **5,824,191,880** | 0.718 | 0.998 |
| nbody | 25,621,485,950 | 14,385,736,035 | **14,235,736,048** | 0.556 | 0.990 |
| acorn-parse | 26,142,579,972 | 26,142,694,546 | **26,142,599,534** | 1.000 | 1.000 |

crypto is within 1.5 % of 08bafb2, and navier-stokes and nbody keep all of PR #81's gain.

These are instruction counts, not times, and of native builds only. crypto's Wasm build regressed more (1.33×). It is
compiled from the same lowering, so it should recover as well, but that is for the integration run's timing to show.

## 8. Open questions

- **Time.** The second change was measured by instruction counts on native builds only. The integration timing should look
  at crypto, acorn-parse and deltablue in both profiled builds.
- **Returning paths elsewhere.** The finding of §7.3 is general. A property load's inline-cache miss returns into its loop
  too: `for (i = 0; i < a.length; i++)` has one at `a.length`, seen while writing §5.1's test. How much such loops lose
  was not measured.
- **navier-stokes' Wasm build** is still 9 % slower than before CTK-JS-018.
- **Loads that keep failing their guard.** `addFields`' `s[i]` was trained on Smis (`untag_int32`). If `s` holds
  non-integral doubles when timed, the guard fails on every call. That may be why `addFields#direct` is 8 % above its
  c028429 count; it was not checked. Revising such a speculation is CTK-JS-022's subject.
- **A profile of elements kinds**, as V8's map feedback gives, would let a site omit the kinds it never saw. crypto's
  regression would not have happened with one.
- **Related, not this ticket:** CTK-JS-024 found a separate collector cost (the image's feedback vector rescanned once
  per dirty card), fixed on its own branch.
- **The general hazard.** Two rules keyed on op kinds missed CTK-JS-018's new ops. Any pass that matches "the stores"
  or "the loads" by kind is exposed the same way when an op is added. A cheap guard is what found this one: the Wasm
  builds' collection counts per workload, already in the timing results, compared across runs.
