---
Title: Property access as TurboFan does it
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/whole.ts
      Note: speculateWhole's pass order; accessPlan; the translation of get_named/set_named and of calls (D3 dispatch, R3); closure_is lowering (R4); compileWhole's feedback vector (map cells)
    - Path: apps/js/src/ics.ts
      Note: today's inline-cache sequences; they stay for unprofiled code, generic regions and the sites R1 does not split
    - Path: apps/js/src/inline.ts
      Note: tjs inlining and simplify(); R5's folds sit beside simplify's
    - Path: apps/js/src/virtual.ts
      Note: virtual objects; run before R1's split; fold map checks of virtual objects
    - Path: apps/js/src/profile.ts
      Note: ctk-js-profile/1; gains MapPath.made and per-receiver holder/constant (additive)
    - Path: apps/js/runtime/ics.rtq
      Note: the epoch and the miss handlers; gains FillMapCell and the clearing of cells
    - Path: apps/js/runtime/maps.rtq
      Note: maps, descriptors, GeneralizeField, MakePrototypeMap; eager prototype maps and the mutable-field bit
    - Path: apps/js/src/rtq/gc.ts
      Note: WriteBarrier (R4)
ExternalSources:
    - "~/.cache/ctk-js/v8-12.4.254.21/compiler/ (V8 12.4.254.21's TurboFan sources: load-elimination.cc, access-info.cc, property-access-builder.cc, js-native-context-specialization.cc, js-inlining-heuristic.cc)"
Summary: "CTK-JS-018's design: profiled named accesses split in tjs into map checks against run-time map cells and field accesses at compile-time offsets (R1), load elimination over the speculative region (R2), polymorphic calls dispatched on the receiver's map (R3), closure checks and the write barrier inline (R4), retyping after inlining (R5). Estimated: sched 1,777 → about 450–650 instructions per step, props 928 → about 450–600 per iteration, nbody 15,365 → about 10,000–11,000 per advance (laptop callgrind counts and a cost model)."
LastUpdated: 2026-12-11T19:00:00-05:00
WhatFor: "The design the CTK-JS-018 build follows: the evidence it starts from, its tracks, gates, breaks and questions."
WhenToUse: "Before building or reviewing apps/js's map-specialized property access, load elimination, map dispatch, R4 or R5."
---

# Property access as TurboFan does it

## How to read this document

Section 1 is the summary. Section 2 is the evidence: CTK-JS-017's V8 comparison and what this design added to it on the
laptop (accesses per unit, a simulation of R1 and R2 on today's tjs, V8 under adversarial programs, the closures
kernel). Section 3 is the mechanism R1 to R3 share: map cells, claims, and how claims stay true without throwing code
away. Sections 4 to 8 take R1 to R5 one by one (evidence, design, invariants, alternatives, tests, expected effect).
Section 9 is the pass order, section 10 what happens to the inline caches and every compatibility break, section 11 the
tests across items, section 12 the expected effect, section 13 the build tracks and gates, section 14 risks and
questions. R6 (the backend's spills and moves) is not in this ticket.

Numbers are instruction counts on the laptop under callgrind, or counts of ops and accesses; none is a timing. "Today"
is 38498d7, this branch's base, whose apps/js sources are those of 03c19a9, the tree CTK-JS-017's analysis/01 measured
(`git diff --stat 03c19a9 38498d7 -- apps/js/src packages` is empty).

## 1. Summary

TurboFan turns each property access's feedback into a map check and a field access at a constant offset, folds method
loads to constants under code dependencies, and removes most checks and many loads by load elimination. apps/js probes
inline-cache entries at run time at every access (about 23 to 43 executed instructions per access in the kernels), and
no pass can remove a repeated probe. This ticket gives apps/js the same structure, adapted to two facts: it compiles
ahead of time, so it cannot throw code away when an assumption breaks, and its maps exist only at run time.

| item | the design in two lines | expected effect (§12) |
|---|---|---|
| R1 | A profiled named access becomes `check_maps o {paths}` and a `load_field`/`store_field` at a compile-time offset, or a constant from a cell. A *map cell* in the feedback vector holds a run-time map the runtime validated against the compiler's *claim* (places, representations, prototype constants); the epoch and the clearing of cells keep it valid. | per-access code: sched ~1,150 → ~360, props 380 → ~170, nbody 6,833 → ~4,650 instructions per unit, before R2 |
| R2 | `maps.ts`: a forward dataflow over the speculative region keeps, per object value, the map paths it is known to have and, per object and offset, the value the field holds; it removes checks and loads, forwards stores, folds `ConvertReceiver` and `closure_is`; a loop keeps what its body cannot change; invariant checks and loads move to a loop-entry bailout state. | checks per unit sched 26.7 → 6.5, props 12 → 1, nbody 296 → 36; loads sched 14.0 → 9.8, props 8 → 2, nbody 221 → 181 (simulated, §2.3) |
| R3 | A call whose callee is a method load with per-map constants becomes a `map_dispatch` on the receiver: one arm per target function, the callee from the arm's cell, the receiver's map known in the arm; no target: a bailout. | sched: the 6 `IsClosureOf` calls per step and the `.run` probe go, about −150 |
| R4 | `closure_is` lowered inline (Smi test, instance type, `shared` compare); `WriteBarrier` marked `meta.alwaysInline`, which mid's inliner honours up to 40,000 values per caller. apps/js only. | sched −25, props −19, closures 0 (already inlined there) |
| R5 | `retype.ts`, after R2: a float64 add or sub of two int32s whose result the caller untags or truncates to an int32 becomes an int32 op (checked, with the untag's bailout state); values only bailout states need are recomputed in the resume blocks. | props about −50 to −60 per iteration |

Per unit of work: sched 1,777 → about 450–650 instructions (node 150), props 928 → about 450–600 (node 84), nbody
15,365 → about 10,000–11,000 (node 1,064), closures 753 unchanged (node 148: its gap is context and closure allocation,
§2.5). Everything is in apps/js, with no `packages/` change, so the final gate is the narrowed checkpoint of apps/js's
suites (§13).

## 2. Evidence

### 2.1 What CTK-JS-017's analysis/01 established

`ttmp/2026/12/10/CTK-JS-017--…/analysis/01-v8-vs-ours-sched-props-nbody.md` (findings S1–S3, P1–P4, N1–N3; its
recommendations R1–R5 are this ticket's, R6 a later one's):

- inline-cache blocks are 69.4% of sched's hot function (1,152.3 of 1,660.7 instructions per step), 41.7% of props's
  (380 of 911), 44.5% of nbody's (6,833 of 15,365); a monomorphic own-field load is 46 x86 instructions with four
  dependent loads;
- TurboFan's load elimination removed 62 of 86 `CheckMaps` in sched, 44 of 52 in props, 66 of 72 in nbody, and 14, 37
  and 50 `LoadField`s; it folded sched's 11 method loads to constants under map-stability dependencies;
- sched executes 6 `IsClosureOf` and 3.33 `WriteBarrier` calls per step because mid's inliner stops at
  `MAX_CALLER = 4000` values and `Scheduler.schedule#direct` has 17,000;
- props's inlined `sumX` and `step` return a float64 that the caller boxes and untags as an int32, four times per
  iteration (about 60 instructions);
- allocation is not part of the gap on these three kernels.

### 2.2 Accesses per unit (scripts/03-access-counts.mjs, sources/03-access-counts.txt)

From two training profiles per kernel (the ign interpreter's per-slot counts, the difference over the difference of the
sizes):

```
sched:    named accesses 26.68 per step: 11.01 load own mono, 5.67 store mono, 3.00 load own poly3, 3.00 load prototype
          constant mono, 2.00 store poly3, 1.00 load prototype constant poly3, 1.00 load prototype poly3 (t.run); 1.00 keyed-load
props:    26.00 per iteration (12 of them on acc once virtual objects remove the rest): 9.00 load own mono, 8.00 load own
          poly2, 6.00 store mono, 3.00 define mono
nbody:    296.00 per advance: 221.00 load own mono, 75.00 store mono; 20.00 keyed-load, 10.01 global-load (Math)
closures: no named access; 6 calls per unit, one target each
```

Three facts the design depends on come from this listing:

1. **The profile cannot place every field.** sched's Task objects have map paths rooted at `object:prototype`
   (`m23: object:prototype [id, next, queue, kind, count, state, dest]`): `Worker.prototype` is made by
   `Object.create(Task.prototype)`, so it has no own `constructor` and the recorder cannot name it. The root does not
   say how the objects were made, which in our runtime decides the in-object slot count (`InitialMap`: the constructor's
   expected properties, at least 4; an object literal of n properties: max(4, n); `{}` and `Object.create`: 4).
   Worker's constructor has one `this.x =` store of its own (`Task.call(this, …)` is not counted), so a Worker has 4
   in-object slots and its `count`, `state` and `dest` live in the properties store.
2. **Per-map method constants are not recorded.** `t.run`'s site has `holders prototype` and no `constant`: three maps
   give three functions, and the profile does not say which map gives which.
3. **Literals' define sites have paths no object of ours has.** props's `make` defines `x`, `y`, `z` on receivers whose
   recorded paths have accessor attributes (`m4: object:Object.prototype [x:8, y:8, z:8]`), an artifact of the host
   interpreter's literal boilerplates. R1 leaves define sites as they are.

### 2.3 R1 and R2 simulated on today's tjs (scripts/04-r2-simulate.ts, sources/04-r2-simulate.txt)

The script takes the hot function after `inline.ts` and `virtual.ts`, counts every `named_load`/`named_store` of the
speculative region as R1 would split it, and runs R2's dataflow (§5) over the region with this design's effect classes:

```
Scheduler.schedule: map checks 75 -> 17; own-field loads 38 -> 27; stores 26; prototype loads (constants after R1) 11
  per unit (estimate): map checks 26.7 -> 6.5; own-field loads 14.0 -> 9.8; stores 7.7
props run: map checks 12 -> 1; own-field loads 8 -> 2; stores 4          (per unit the same: each runs once per iteration)
nbody run: map checks 36 -> 6; own-field loads 27 -> 23; stores 9
  per unit (estimate): map checks 296.0 -> 36.0; own-field loads 221.0 -> 181.0; stores 75.0
  hoistable out of loops: 2 checks, 5 loads (per unit, at most: 11.0 checks, 41.0 loads)
```

TurboFan's static counts after load elimination are 24, 8 and 6 `CheckMaps` (with peeled copies). The simulation found
the one op that, left as it is, empties R2's state in sched's inner loop: `t = t.next`, a load the training run never
reached, compiled today as a `GetProperty` call. V8 compiles such a site as a soft deoptimization ("Insufficient type
feedback", sched's one deopt in analysis/01 §4.2); as a bailout, sched's static checks go from 21 to 17. The per-unit
numbers weight each op by its feedback slot's count per unit, shared among the slot's copies; they are estimates.

### 2.4 What V8 does when an assumption breaks (scripts/01-adversarial-v8.sh, sources/adversarial/)

Five programs change objects between two calls of a hot loop's function and in the middle of the loop: a prototype
method reassigned (`proto-swap`), a Double field given a string (`field-generalize`), properties added and deleted and a
prototype replaced (`map-change`), a getter and a setter installed on prototypes (`accessor-shadow`), a store through an
alias (`store-forward-alias`). Captured with trace-repl under node 22.23.5, and run with `--trace-deopt`:

```
proto-swap:          [marking dependent code … <SharedFunctionInfo work>) (opt id 0) for deoptimization, reason: code dependencies]
field-generalize:    [marking dependent code … (opt id 0) for deoptimization, reason: code dependencies]
accessor-shadow:     "marking dependent code … reason: code dependencies", three times
map-change:          work | 0 | deopt-eager | work | 6 | TestLessThan r1, [0] | wrong map   (and again in compile 2)
store-forward-alias: one deopt-eager, "overflow"
```

A reassigned prototype method, a generalized field and installed accessors reach V8 as *dependencies*: the code is
thrown away without any check failing. A map change reaches it as a failed `CheckMaps`. The changes made inside the loop
deoptimize eagerly at a site the training run had not reached. The sources name the dependencies: a prototype method is
a `FastDataConstant` access (`access-info.cc:500`) under `DependOnFieldConstness` (line 491) and
`DependOnStablePrototypeChains` (`js-native-context-specialization.cc:740`); a heap-constant receiver with a stable map
gets `DependOnStableMap` instead of a check (`property-access-builder.cc:92`). apps/js cannot throw code away; section 3
gives each dependency a run-time check that is cheap because R2 removes its repetitions.

The same five programs run right on apps/js today (scripts/02-adversarial-ours.sh, sources/adversarial/ours-baseline.txt:
trained at N = 2000, run natively at N = 20000 with `--check`): "same output as node" for all five. They become corpus
programs (§11).

### 2.5 closures (scripts/05-closures-count.sh, sources/05-closures-count.txt)

```
closures: node Ir … -> 148.1 per unit; ours-pgo Ir … -> 752.6 per unit; ours / node 5.08
  run#direct 36.08%, __memset_avx2_unaligned_erms 28.40%, AllocateContext 20.52%, CreateClosure 10.73% (self, N = 200000)
```

`IsClosureOf` is never called: `run#direct` is small, and mid's inliner inlined it. closures' gap is the two closures
and two contexts allocated per unit (the memset alone is 212 instructions per unit). R1–R5 do not touch it; it belongs
to a later allocation ticket.

## 3. The mechanism R1–R3 share: map cells and claims

### 3.1 The problem

A map check needs a map to compare with, and our maps are made at run time: a constructor's initial map when it first
runs, transitions as properties are added, prototype objects (and so their maps) by the program's own setup code.
TurboFan compares with a map constant. Building the profiled maps into the image would mean running the program's setup
at build time; this design does not (§14, Q9).

### 3.2 Claims

A *claim* is what compiled code assumes about the maps of one map path of the profile, in one compiled function (after
inlining). For each key the function's split accesses use on objects of that path, one of:

- **own field**: an own data field at a given place (in-object at byte offset k, or slot s of the properties store), of
  a given representation (Tagged, or Double: CTK-JS-015's owned box), writable when the function stores it;
- **prototype constant**: not own; along the prototype chain it is a data property of a fast-mode holder that was never
  written since it was added (§3.5's mutable bit is clear), and, for a call target, a closure of a given function of
  the program;
- **absent**: found nowhere on the chain (the value is `undefined`);
- **addition**: not own, the map extensible, no setter or read-only property of the key on the chain, and the
  transition by (key, representation) leads to a map with the key in-object at a given offset.

The compiler makes claims from the profile (§4.2) and a model of the runtime's layout (`layout.ts`, §4.3). A claim can be
wrong: the runtime validates it before compiled code relies on it.

### 3.3 Cells

compileWhole gives each (function, map path) that a function's split accesses use a *map cell* in the program's
feedback vector, after the inline-cache entries (`whole.ts` `icAt`). Word 0 the map (Smi 0: empty); word 1 the epoch it
was filled at (Smi 0 for a claim with no prototype constant, absent key or addition); word 2 the claim (an image
FixedArray: per key, the key, its kind, its expected place and representation or function); then one word per constant
(a prototype constant's value, an addition's target map).

A check compares the receiver's map with the cell's map word, and the epoch with the cell's when the claim depends on
the epoch. When no cell matches, a cold path calls `FillMapCell(o, vector, cells…)` (new, `runtime/ics.rtq`), which
validates the receiver's map against each cell's claim in turn and fills the first empty or stale cell whose claim
holds; it returns the cell's index, or −1, and the check bails out. A valid cell is never overwritten: a second map that
satisfies the same claim (two maps of one path, possible when `made` is unknown) bails out, and S7 counts it (Q8).

*As built (Track 1, 2026-12-11):* the cells are not in the feedback vector but in an image FixedArray of their own,
RuntimeState slot 4 (`STATE.mapCells`): the vector's indices stay the profile's slot numbers, and a cell is one index
into one array. `FillMapCell(o, set)` takes the set of a check's cells (a FixedArray of cell indices), returns the index
of the one holding o's map, else fills the first empty or stale one whose claim o's map satisfies, else -1. The claims
are collected per function by `access.ts` (in `fn.meta.claims`) and laid out by compileWhole.

Validation reuses the miss handlers' pieces (`FieldHandler`, the holder lookup, `CheckAddition`): own fields by
descriptor (a data field, its place, representation and attributes); prototype constants by walking the chain
(fast-mode objects only, no accessor on the way, the holder's field not mutable, its value a JSFunction whose `shared`
is the expected SharedFunctionInfo); absent keys by the walk ending at null; additions by the transition (made when
missing, as `CopyAddDescriptor` makes it) and its field's place. It refuses dictionary maps, and prototype maps for a
claim with a store or an addition (I2).

### 3.4 Facts are about claims, not about cells

R2 (§5) knows "o's map satisfies the claim of path P (or of one of P, Q)", never "o's map is the word in cell c". A
check removed because o's map is known does not depend on what a cell holds later, and filling a cell changes no fact.

### 3.5 Keeping claims true without throwing code away

| what breaks a claim | V8 12.4 | this design |
|---|---|---|
| the receiver's map changes (a property added or deleted, dictionary mode, frozen, a new prototype) | `CheckMaps` fails ("wrong map") | the cell's map no longer matches: the fill validates the new map, or the check bails out |
| a Double field becomes Tagged in place (`GeneralizeField`) | a field-representation dependency ("code dependencies") | `GeneralizeField` already clears every inline-cache entry of a Double field (`ClearDoubleICEntries`); it also clears every map cell whose claim has a Double field |
| a prototype method is reassigned | a field-constness dependency | new: descriptor bit 6, *mutable*. The first write of an existing field of an object with a prototype map sets it and increments the epoch (`ShapeChanged`'s increment); a prototype-constant claim requires the bit clear |
| a property added to, deleted from or reconfigured on a prototype; a prototype replaced | prototype-chain stability dependencies | unchanged: `ShapeChanged` increments the epoch for marked objects (`ics.rtq:19`); claims with prototype constants, absent keys or additions compare the epoch |

Two runtime rules make this hold:

- **I2: compiled code never writes a field of an object with a prototype map.** `StoreICMiss` and `DefineICMiss` never
  fill an entry for a prototype map, and `FillMapCell` never validates one for a claim with a store or an addition. Such
  writes always run in the runtime, which keeps the mutable bit and the epoch.
- **I3: an object has a prototype map from the moment it becomes a prototype** (`NewObjectMap(proto, n)`, `InitialMap`,
  `ObjectCreateMap`, `JSSetPrototypeOf` and class definitions call `MarkPrototype(proto)`), not from the moment an
  inline cache first relies on it. `FillMapCell` and the miss handlers then never change a map (today `MarkPrototype`
  may, through `MakePrototypeMap`). V8 does the same (`JSObject::OptimizeAsPrototype` when an object becomes a
  prototype).

The epoch compare is a load and a compare where a check that depends on it remains; R2 removes its repetitions, and R2c
moves it out of loops that cannot change the epoch.

### 3.6 Invariants

- **I1.** A cell's map word, when not Smi 0, satisfies the cell's claim while the epoch is the cell's (claims without
  epoch dependence: always); a runtime operation that breaks a Double claim clears the cell first.
- **I2, I3** as above.
- **I4.** In the speculative region every op either cannot run JavaScript, change a map, write a field it does not name
  or change the epoch, or R2 treats it as killing every fact (§5.2).
- **I5.** Cold code enters the speculative region only through bailouts; it never jumps back into it (§5.3).

## 4. R1: map checks and constant-offset fields

### 4.1 Evidence

S1, P1, N1 (§2.1): the access sequences are 69%, 42% and 45% of the hot functions. 11 of sched's accesses load methods
from prototypes whose constants the profile knows.

### 4.2 What the profile records (ctk-js-profile/1, fields added)

- `MapPath.made`, how objects of the path were allocated: `new:<function key>` (`new F` of a function of the program;
  for a derived constructor, new.target's), `literal:<n>` (an object literal of n properties; `{}` is `literal:0`),
  `create` (`Object.create`), or absent (anything else). The recorder notes it at the allocation (a constructor's entry
  with new.target, the `object_literal` and `new_object` ops, `Object.create`) in a WeakMap from object to how it was
  made, and puts it in the path: two objects with the same keys made differently are two maps, as in our runtime. Map
  identity in the profile changes (a path's key includes `made`).
- `Receiver.holder` and `Receiver.constant` for loads: per receiver map, where the key was found (`own`, a prototype's
  name, `absent`) and, when every load through that map gave the same function, that function. A site's `holders` and
  `constant` stay.

Both are additions within ctk-js-profile/1, which the format's rule allows (`profile.ts` header). A profile without them
splits fewer sites: an unknown `made` places only fields 0–3, and without per-receiver constants a polymorphic method
call keeps D3's dispatch.

### 4.3 The layout model (`layout.ts`, new)

For a map path and a key, the place our runtime gives its field:

- field index f: the number of data (non-accessor) transitions before the key in the path;
- in-object slots n: `new:F` → clamp(expectedProperties(F), 4, 32) (`whole.ts` `expectedProperties`, `InitialMap`'s
  rule); `literal:m` → max(4, m), at most 32; `create` → 4; unknown → 4, and f ≥ 4 is not placed;
- f < n: in-object at byte offset `header + 8f` (in-object slot f is at `instanceSize − 8(n − f)`, `maps.rtq:9`, and
  `instanceSize = header + 8n`); otherwise slot f − n + 1 of the properties store (slot 0 is the identity hash);
- representation: Double when the profiled stores of the key on the path's prefix stored only numbers and its profiled
  loads gave only numbers (smi, heapnumber), else Tagged (a field is Double when its first value is a number,
  `maps.rtq:138`, and becomes Tagged when a non-number is stored).

A wrong model costs a failed validation and a bailout (S7 counts it, and the next compile leaves that site alone); it
never costs a wrong value.

**R1d (layout, small): constructors that delegate.** `expectedProperties(F)` also counts the `this.x =` stores of a
function of the program that F calls as `G.call(this, …)` or `G.apply(this, …)`, transitively, each key once. Worker,
Handler and Sink then get 7 in-object slots, and sched's `count`, `state`, `dest`, `total` and `seen` move into the
object (one load instead of two). V8 gets the same effect from slack tracking.

### 4.4 The tjs ops

| op | args → result | meaning |
|---|---|---|
| `check_maps o, state {paths}` | → — (effect `deopt`) | o is not a Smi and its map satisfies the claim of one of `paths` (each a cell of this function); else the cold fill; else a bailout to `state` |
| `map_dispatch o {paths}` | terminator: one edge per path, and `else` | as `check_maps`, but the edge of the path that matched is taken; `else` after a failed fill (R1's polymorphic accesses whose arms differ, R3's calls) |
| `load_field o {offset, space, field}` | → tagged, or float64 for a Double field | the word at a constant offset of o (`space: object`) or of o's properties store (`space: properties`); a Double field read as a double (a Smi converted, else its box's value) |
| `store_field o, v, state? {offset, space, field}` | → — | a Tagged field: the word, then the write barrier (none when v is known a Smi); a Double field: a number into its box, a Smi over a Smi, a new box when the field holds a Smi and v is another number; v not a number: a bailout to `state` |
| `store_transition o, v, state? {path, key, offset, field}` | → — | the cell's addition: a Double field's box allocated first, then the target map from the cell, then the field (in-object only) |
| `cell_constant {path, key, function?}` | → tagged | the constant the cell holds for the key; `function`: the function of the program it is a closure of (for `closure_is` folding, §5.2) |

`check_maps` and `map_dispatch` compare the epoch too when the path's claim needs it. A load of an absent key is the
constant `undefined` after its check.

### 4.5 Which sites are split, and how

`access.ts` (new), after `virtual.ts` (§9), splits a `named_load`/`named_store` of the speculative region when its
profiled receivers are all maps (no primitive), at most four, not megamorphic, and for each receiver the model places
the key (own field), or the receiver's holder is a prototype with a constant, or the key is absent; additions only
in-object. `named_store define` (literals' definitions) and sites with dictionary-mode or function receivers
(`mayBeDictionary`) stay as they are. The translation records on each named op the profile's receiver map ids (a
`paths` attribute) and per path the holder and constant, so `access.ts` needs no profile.

*As built:* the translation computes the whole plan (`whole.ts` `planOf`, with `layout.ts`): a JSON `plan` attribute per
named op, one entry per receiver map (kind own/store/const/absent/add, place, representation, function), and the
op carries its bailout state. A named load the layout cannot place but whose every receiver had the key as an own data
property stays on its inline cache with `bail`: its miss calls `LoadICDataMiss`, which never runs a getter (the hole,
then a bailout), so `maps.ts` need not forget everything at it (Math.sqrt in nbody's inner loop).

- **Monomorphic**: `check_maps o {P}`, then the access.
- **Polymorphic, places agree** (the same offset, space and representation for every map; as `PropertyAccessInfo::Merge`,
  a Double field merges only with a Double field): `check_maps o {P, Q, R}` and one access. sched's `t.queue` (three
  maps, field 2 in-object in all three) is one load.
- **Polymorphic, places differ** (and every prototype constant, a run-time value per cell): `map_dispatch o {P, Q}`,
  one arm per path doing its access, the results joined in a block parameter; `else` bails out.
- **A narrowed load** (a `named_load` whose only use is its `untag_float64`/`untag_int32` guard): a Double field's
  `load_field` gives the float64 and the guard goes; an int32 use of a Double field is lowered as one sequence (a Smi
  word untagged; a box's value checked as an int32), as CTK-JS-015's fused loads are today.

### 4.6 Speculative slow paths become bailouts (I4)

R2 keeps facts across an op only if the op cannot run JavaScript or change maps. Several ops call into such code on
their slow paths today; in the speculative region they bail out instead (the generic region does the operation, S7
counts the bailout):

- a named access the training run never reached (today a `GetProperty`/`JSSetNamed` call): `deopt` (V8's soft deopt);
- **R1e**: `keyed_load`/`keyed_store` whose profile saw no out-of-bounds index and no hole: the fast-elements path, else
  a bailout (with such feedback, today's call stays, and R2 treats the op as killing everything);
- `known_call`, `char_code_at`, `string_add`: the slow path (a callee other than the built-in, a string that is not flat,
  operands that are not strings) bails out;
- `global_load`: its miss handler gets a variant that never runs a getter of the global object (it returns a sentinel
  and the op bails out); a data property fills the entry as today;
- D3's call dispatch: a callee that is none of the profiled targets bails out instead of calling generically and
  joining (§5.3, Q3).

### 4.7 Lowering (whole.ts lowerWholeBody, ics.ts)

A monomorphic `check_maps`: the Smi test, the receiver's map, the cell's map word (a load at a constant address), a
compare and a branch to the cold fill; about 9 x86 instructions with today's backend (TurboFan's: 3–4). Each further
path: a load and a compare; the epoch: a load and a compare. `load_field`: one load at a constant offset (two through the
properties store); a Double field: the word, a Smi test, then a convert or the box's value. `store_field`: one store and
the barrier (R4) for a Tagged field; `lowerNamedStore`'s Double paths with the offset a constant. The cold fill block
calls `FillMapCell` and switches on its result.

### 4.8 Invariants

A split access runs only after a check, or on a dispatch edge, of its object against a path set that contains the claim
its offset comes from, or where R2 proved such a check (§5). Its offset, space and representation are its path's
claim's, and the cell holding the map was validated against that claim (I1).

### 4.9 Alternatives considered

- **Maps in the image** (TurboFan's `movq r11, <Map>`): saves the cell load, one instruction per remaining check, but
  needs prototypes and initial maps made at build time, that is, the program's setup run by the compiler (Q9).
- **Per-access map-check sharing with run-time handlers** (Track C's proposed next step): leaves each access's handler
  load, offset arithmetic and Double test (analysis/01 §9, last paragraph).
- **Offsets read from inline-cache entries once per region**: the offset would be a register and the Double test a
  branch; R2 could not forward fields by offset.
- **Claims per site**: a removed check would have to imply every later site's claim. Per (function, path), any check of
  P covers every access of P in the function.

### 4.10 Tests

- `access.test.ts`: the split of each case on small programs (tjs listings): monomorphic, polymorphic agreeing and
  differing, prototype constant, absent, addition, Double field load and store, a properties-store field, an unreached
  site (`deopt`), and the sites left alone (define, string receivers, dictionary receivers, megamorphic).
- `layout.test.ts`: the model against the runtime: for the corpus programs' profiles, every (path, key) the model
  places is where the runtime puts it (an image-harness test reading descriptors); R1d's slot counts.
- runtime (`ics.test.ts`, `rtq-builtins.test.ts`): `FillMapCell` for each claim kind, accepting and refusing; I2 (no
  store entry or store cell for a prototype map); I3 (an object has a prototype map once it is a prototype); the
  mutable bit and the epoch increment at a prototype field's first write; `GeneralizeField` clearing Double cells.
- `profile.test.ts`: `made` and per-receiver holder and constant recorded, merged, shown; a profile without them read.

### 4.11 Expected effect (before R2)

An access goes from about 23–43 executed instructions (sched 1,152.3 / 26.7, props 380 / 12, nbody 6,833 / 296) to a
check of about 9 and a field access of 2–7. Estimated per unit: sched's access code ~1,150 → ~360, props 380 → ~170,
nbody 6,833 → ~4,650.

## 5. R2: load elimination in tjs

### 5.1 Evidence

TurboFan's load elimination removes most checks and many loads (§2.1). The simulation (§2.3) gives ours with this
design's effect classes: checks per unit sched 26.7 → 6.5, props 12 → 1, nbody 296 → 36; own-field loads sched 14.0 →
9.8, props 8 → 2 (acc's six reloads in `step`, P1), nbody 221 → 181 (`.mass` 6 → 2 per pair; TurboFan loads `b.mass`
once per pair and `a.mass` once per outer iteration, after loop peeling).

### 5.2 Design (`maps.ts`, new)

A forward dataflow over the speculative region (the blocks the entry reaches by edges, cold blocks excluded), in reverse
postorder. The state at each point:

- **maps**: object value → the set of map paths whose claim its map satisfies;
- **fields**: (object value, space, offset) → the tjs value the field holds.

| op | effect on the state |
|---|---|
| `check_maps o {S}` | removed when maps(o) ⊆ S; else maps(o) := S ∩ maps(o) (S when unknown) |
| `map_dispatch o {S}` | replaced by a jump when maps(o) is within one edge's path; on each edge maps(o) := {its path} |
| `load_field o {k}` | replaced by the known value when (o, k) is known (converted to the load's representation: a tagged Smi by `number_to_float64`, an int32 by `int32_to_float64`); else (o, k) := the load |
| `store_field o, v {k}` | kills (p, k) for every p that may alias o; then (o, k) := v |
| `store_transition o, v {k}` | as a store; maps(o) forgotten (re-checked where needed) |
| `cell_constant` | none: a cell changes only in a fill, which changes no fact (§3.4) |
| `runtime_call ConvertReceiver x` | replaced by x when maps(x) is known (x is then a JSReceiver) |
| `closure_is x {F}` | true when x is a `cell_constant {function: F}`, or a block parameter whose incoming values all are |
| arithmetic, conversions, guards, `bailout_state`, `load_context_slot`, `empty_object`, `new_receiver`, `float64_to_tagged`, `construct_result` | none (an allocation runs no JavaScript, and a tagged value is a root the collector updates) |
| §4.6's ops in the speculative region (`keyed_*` with in-bounds feedback, `global_load`, `known_call`, `char_code_at`, `string_add`) | none |
| anything else (`call_js`, `call_direct` not inlined, `construct_js`, generic ops, `to_float64`, a `runtime_call` other than ConvertReceiver and FunctionContext, unsplit `named_*`, `keyed_*` without in-bounds feedback) | kills every fact |

**Aliasing.** p may alias o unless their known map sets are disjoint (different paths are different maps) or one is an
allocation of the region made after the other was defined (TurboFan's `MayAlias`, `load-elimination.cc:39`, and
`AliasStateInfo::MayAlias`, line 702).

**Joins.** maps: kept when known on every incoming path, as the union; fields: kept when every incoming path has the
same value (no new block parameters, as TurboFan).

**Loops.** At a loop header, the state entering the loop with the kills of every op of the loop's body applied: a store
kills its may-alias fields at its offset, a transition its object's maps, a kill-all op everything, a check nothing
(`ComputeLoopState`, `load-elimination.cc:1303`). No fixpoint is needed.

**R2c, hoisting.** A check or load left in a loop whose object is defined outside it, in a loop whose body kills nothing
it depends on, moves to the loop's entry. A hoisted check needs a bailout state there: the translation gives every loop
of the speculative region a *loop-entry state* (a `bailout_state` before the jump into the header that resumes the
generic region at the header, with the entering edge's values and the header's live-ins), held by an op
`loop_entry state` that `maps.ts` uses or erases. A hoisted check runs even when the loop runs zero times; a failure
then is a correct, unnecessary bailout. TurboFan peels inner loops instead (§5.5). The simulation's upper bound: nbody
11 checks and 41 loads per advance, props 1 check, sched none (its remaining checks are of objects the loop loads).
*As built:* the translation puts `loop_entry` with the state at the header's first instruction (its values the header's
parameters); `maps.ts` makes the entry's state by replacing those parameters with the entering edge's values, in the
entering block, which must end in a jump to the header.

### 5.3 Why cold code never rejoins the speculative region (I5)

A join with a cold predecessor that made a generic call starts with an empty state, so every fact dies there. Today D3's
generic fallback joins the call's continuation. Here it bails out: the rest of the invocation runs in the generic
region, S7 counts the bailout, and the next compile does not dispatch there, as D6's construction fallback already does.
TurboFan's equivalent is the deopt at the end of a `CompareMaps` chain. The cost: a call site that later meets a target
its training run did not see runs generically for the rest of each invocation that reaches it, and nothing
re-optimizes the function at run time (Q3).

### 5.4 Invariants

- A removed check had maps(o) ⊆ S on every path to it, with no op between that could change o's map or the epoch.
- A forwarded load's value is the field's value: on every path from the defining access, no store to a may-alias
  (object, offset) and no kill-all op.
- `maps.ts` moves no op except R2c's hoists, and a hoisted load follows its hoisted check.

### 5.5 Alternatives considered

- **Loop peeling** (`LoopPeelingPhase`): copies inner loops' first iteration; no unnecessary bailouts, but code grows
  with every inner loop and each copy needs resume blocks of its own. Hoisting with loop-entry states is simpler;
  peeling stays the option if unnecessary bailouts show up (Q4).
- **mid's GVN and LICM after lowering**: they see loads from the feedback vector and objects, around calls (the miss
  paths), all of them effects; they cannot see maps.
- **Field types** (`load-elimination.cc:990`: a loaded `p.link` known to be a Packet): would remove sched's checks of
  loaded packets (V8's six `CheckMaps` left in `Packet.append` are of such objects); needs the profile to record each
  field's value maps. A later ticket.

### 5.6 Tests

- `maps.test.ts`, on small programs compiled with profiles (tjs listings and runs): store-to-load forwarding; two names
  for one object (a store through one seen by a load through the other); disjoint maps not aliasing; a call killing
  everything; a loop whose body stores one field (only that field killed); a loop with a call; `ConvertReceiver` and
  `closure_is` folding; a dispatch's arms knowing the receiver's map; a hoisted check in a zero-trip loop whose object
  fails it (right output, one bailout counted).
- A property test: every corpus program with a profile prints node's output with R2 on, with R2 off (an option of
  `speculateWhole`), under `--bail all` and `--bail SEED`, and with a wrong-maps profile (a new
  `profile wrong maps:SEED`, which shuffles receivers' paths, holders, constants and `made`).

### 5.7 Expected effect

On top of R1, per unit (§2.3 with §12's cost model): sched about −270 (checks, loads and 14 `ConvertReceiver` tests),
props about −130, nbody about −2,600, and R2c up to −390 more on nbody.

## 6. R3: polymorphic calls dispatched on the receiver's map

### 6.1 Evidence

S2: `t.run(this)` is a three-entry probe of `.run` and up to three `IsClosureOf` calls, and every inlined method call
has its own `closure_is`. TurboFan duplicates the call into the arms of the method load's `CompareMaps` chain
(`TryReuseDispatch`, `js-inlining-heuristic.cc:417`) and loads no method.

### 6.2 Design

In the translation (whole.ts, where D3 is), a `call` whose callee is a `get_named` of key k from the call's own
receiver o, whose receivers' per-map constants (§4.2) are functions of the program with direct entries:

```
map_dispatch o {P_worker, P_handler, P_sink}         ; else: a bailout before the call
arm(P):  f = cell_constant {P, run, function: Worker.run}
         r = call_direct Worker.run (f, o, args…) hot   ; inline.ts inlines it as today
         jump join(r)
```

Maps with the same function share an arm. In each arm R2 knows maps(o) = {P}: the inlined body's accesses of `this`
need no check, its `ConvertReceiver` folds, and its own method calls on `this` (`this.take()`) load `cell_constant`s
whose `closure_is` folds. A monomorphic method call needs no R3: R1 makes its callee a `cell_constant` and R2 folds the
`closure_is`. `virtual.ts` folds a `check_maps`/`map_dispatch` of a virtual object, whose root and keys it knows (no
path matches: the object stays real). Callees that are not method loads (a closure from a context slot, a variable)
keep D3's `closure_is` dispatch, lowered inline (R4), its fallback a bailout.

### 6.3 Invariants and alternatives

An arm is entered only when o's map satisfies its path's claim, whose prototype constant for k is a closure of the
arm's function. The alternative, D3's compare of the loaded method with R4 inline, keeps the method load (one load and up
to three compares of the closure per call) and gives the arms no knowledge of the receiver's map (each arm checks
`this` again).

### 6.4 Tests and expected effect

Tests: sched's dispatch in tjs; a fourth task kind that training never saw (a bailout, right output); two kinds sharing
one `run`; a subclass whose `run` is replaced mid-run. Effect: sched's 6 `IsClosureOf` calls per step (102 instructions
inside them, about 50 around them) and the `.run` probe go: about −150.

## 7. R4: closure checks and the write barrier inline

### 7.1 Design (apps/js only)

- `closure_is` (whole.ts:1378) lowered inline, as `ConvertReceiver` is since 03c19a9: not a Smi, the map's instance
  type in JSFunction's range, the `shared` word equal to the SharedFunctionInfo's image address. About 6 instructions.
- `WriteBarrier` (`rtq/gc.ts:172`: an unsigned range compare and a card store) gets `meta.alwaysInline` in compileWhole,
  beside the miss handlers' `noinline` (whole.ts:1065). mid's inliner (`packages/mid/src/opt/inline.ts:229`) inlines an
  always-inline callee whatever its size, up to `MAX_ALWAYS_CALLER` (40,000) values per caller; sched's function has
  17,000. mid does not change.

*As built (Track 2):* the attribute is set where the barrier is defined, `defineWriteBarrier` in `rtq/gc.ts`, so every
module that has a barrier inlines it, without a line in compileWhole. `IsClosureOf` is removed from
`runtime/values.rtq`: nothing else called it (break 9).

### 7.2 Alternatives

Raising mid's `MAX_CALLER` touches packages/mid, which brings every compiler's suites into the gate and changes C's
inlining. Emitting the barrier inline in program functions at lowering time needs the image's bounds, known only after
the image is finished (`finishGc`); late constants would do it with more code than one attribute (the fallback of Q5).

### 7.3 Tests and expected effect

Tests: `closure_is` of a Smi, a bound function, a closure of another function, a closure made in another context;
stores into image objects (the global object, an image prototype) under the heap verifier (TK_CHECKS) and
`stress/js-gc`; a whole-program test that compiled code calls no `IsClosureOf`. Effect: sched −25 (3.33 barrier calls
per step), props −19 (one `IsClosureOf` per iteration), closures 0 (§2.5). R3 removes sched's `IsClosureOf` calls
itself; R4 covers the rest.

## 8. R5: retyping after inlining

### 8.1 Evidence

P3: `sumX(a)` inlined is two `int32_to_float64`, a `float64_add`, a `float64_to_tagged` and the caller's `untag_int32`;
`step`'s result is the same once R2 forwards `acc.x` and `acc.y` (the stored values are `int32_to_tagged` of int32s,
and `simplify` already folds their `untag_float64` into `int32_to_float64`). numbers.ts typed `sumX` alone, where an
int32 does not pay (narrow.ts `int32Pays`: the sum reaches no bitwise op inside `sumX`; in `run` it reaches `| 0`).

### 8.2 Design (`retype.ts`, new, after R2)

Rules, applied until none fires:

1. `untag_int32(float64_to_tagged x, s)` → `checked_float64_to_int32(x, s)`.
2. `checked_float64_to_int32(float64_add|sub(int32_to_float64 a, int32_to_float64 b), s)` →
   `checked_int32_add|sub(a, b, s) {overflow}`. The sum of two int32s is exact in a double and never −0, so it is an
   int32 exactly when the int32 add does not overflow, and on overflow the untag bails out with the same state.
3. `float64_to_int32(float64_add|sub(int32_to_float64 a, int32_to_float64 b))` → `int32_add|sub(a, b)`: ToInt32 of the
   exact sum is the wrapping add. Not `mul`: the double product is not exact past 2^53.
4. `float64_to_tagged(int32_to_float64 a)` → `int32_to_tagged a` (no allocation).
5. **State-value sinking**: a `bailout_state` argument computed by pure ops (`float64_to_tagged`, float64 arithmetic,
   conversions) whose only uses are bailout states is replaced by its inputs and recomputed in the resume block. After
   rule 2 the boxed sum is used only by the untag's state (the call's value, after the call); rule 5 moves the box into
   the resume block.

A rule leaves the float64 op in place for its other uses. The structural alternative, typing each inlined copy again
from the caller's representations, would need inlining before translation (in ign) or numbers.ts over tjs (Q6).

*As built (Track 2):* `retype.ts` runs in speculateWhole after `virtualizeAll` (where `maps.ts` goes; once Track 1's R2
is in the order, retype moves after it, so that fields R2 forwards from int32 stores reach rules 2 and 3 as
`int32_to_float64`). Rules 1–4 run until none fires, then `simplify`. Rule 5 moves a value only out of a state whose
resume block that state alone reaches: a resume block an inlined copy's generic return also jumps to (inline.ts) keeps
its parameters. The state is made again with the value's operands in its place (an operand it already passes is not
passed twice; a constant operand is made again in the resume block), the resume block is replaced by one with the new
parameters that computes the value first, and the value, unused, goes at once, so that its own operands can move next:
`untag_int32(float64_to_tagged(float64_add(int32_to_float64 a, int32_to_float64 b)))` ends as `checked_int32_add(a, b)`
with a state that passes a and b, and a resume block that makes the two conversions, the add and the box.

### 8.3 Tests and expected effect

Tests: inlined adds and subs at the int32 boundary (2^31 − 1 + 1, −2^31 − 1) bail out and print node's result; the same
truncated by `| 0` (wrapping, no bailout); a `mul` left alone; the resume block's recomputed box seen by the generic
region (`--bail all`). Effect: props's four round trips (14 instructions each) become int32 adds with an overflow
branch, about −50 to −60 per iteration.

## 9. The pass order in speculateWhole

```
translateAll (whole.ts)     ign → tjs; R3's map_dispatch for method calls; D3's closure_is dispatch with a bailout
                            fallback; unreached named sites → deopt; loop-entry states; named ops carry their paths
inlineHotCalls (inline.ts)  unchanged (callees first, 460/920 bytes), then simplify
virtualizeAll (virtual.ts)  + folding of check_maps/map_dispatch of virtual objects
splitAccesses (access.ts)   R1: named_load/named_store → check_maps/map_dispatch + load_field/store_field/
                            store_transition/cell_constant
eliminateLoads (maps.ts)    R2: the dataflow, ConvertReceiver and closure_is folding, then R2c hoisting
retype (retype.ts)          R5
simplify (inline.ts)        dead values and unreached blocks
```

compileWhole then allocates the inline-cache entries and the map cells, builds each cell's claim from the function's
split ops (per path, the union over the function's accesses), and lowers. R1 runs after `virtual.ts` so that
`virtual.ts` still sees named accesses by key; R3 is in the translation because `inline.ts` must see its arms' direct
calls.

## 10. The inline caches after this ticket, and every compatibility break

**Stay:** `lowerNamedLoad`, `lowerNamedStore`, `lowerGlobalLoad`, `lowerKeyedLoad`, `lowerKeyedStore` and the miss
handlers, for code without a profile, generic regions and resume blocks, functions training did not run, megamorphic
sites (the generic builtins, as today), sites with primitive, dictionary-mode or function receivers, object literals'
definitions, and sites the layout model cannot place; `accessPlan` stays for them. **Go:** the fused narrowed named load
(`lowerNamedLoad`'s `float64` form, `Float64Load` for named loads; keyed loads keep theirs where R1e does not apply),
the `IsClosureOf` call in compiled code, D3's generic-call rejoin, and `GetProperty` calls for unreached sites in
speculative code.

Breaks (the user's rule: nothing is kept for compatibility):

1. **Profile**: `MapPath.made` changes map identity (more maps per site where objects of one shape are made
   differently); `Receiver.holder` and `Receiver.constant` are added. ctk-js-profile/1 stays; older profiles compile,
   with fewer sites split.
2. **Prototype maps** are made when an object becomes a prototype, not when a cache first relies on it (I3):
   `%HaveSameMap` of such an object and its former siblings changes.
3. **Writes to fields of prototype-map objects** always run in the runtime; the first write of a field sets its mutable
   bit and increments the epoch (every holder entry and epoch-dependent cell refills once).
4. **Speculative slow paths bail out** (§4.6): D3's fallback, `known_call`, `char_code_at`, `string_add`, keyed accesses
   with in-bounds feedback, unreached named sites, getters of the global object.
5. **The fused narrowed named load** is removed; R1's `load_field` replaces it.
6. **The tjs op set**: `check_maps`, `map_dispatch`, `load_field`, `store_field`, `store_transition`, `cell_constant`,
   `loop_entry`; `stages` output (ctk-stages/1) shows them; scripts that count `named_load` in hot code (CTK-JS-017's
   v8c-05 and v8c-06) count differently.
7. **The feedback vector** has map cells after the entries (as built: the cells are an array of their own, RuntimeState slot 4, `STATE.length` 5).
8. **Object layout**: constructors that delegate with `G.call(this, …)` get more in-object slots (R1d).
9. **`IsClosureOf`** is no longer called by compiled code (the builtin goes if nothing else calls it).

## 11. Tests across the items

- **Corpus** (`apps/js/corpus`, each with a profile from a training variant that does *not* make the change, so the
  compiled code meets it unprepared): the five programs of `sources/adversarial/`; a prototype method reassigned by
  compiled code inside the loop; `Object.freeze` in the middle of a loop (store claims fail); a holder going to
  dictionary mode (over 128 properties, or a delete); one path made by two constructors (`made` differs, and so the
  in-object counts); a polymorphic site whose maps agree on the offset but not the representation (Double and Tagged:
  no merge); a getter on `globalThis` replacing a global the loop reads.
- **Kernels and programs**: bench-js's kernels and bench-js-programs' outputs against node's (gated); ladder/js.
- **Both modes**: apps/js's `npm test` with TK_CHECKS off and on; `stress/js-gc` (the collector moving objects whose
  fields R2 forwarded and whose maps cells hold).
- §5.6's property tests (a right profile, R2 off, `--bail all`, `--bail SEED`, a wrong-maps profile).

## 12. Expected effect per kernel

Cost model (x86-64, today's backend, from analysis/01's listings): a monomorphic check 9 instructions (the Smi test 2,
the receiver's map 3, the cell's word 2, compare and branch 2), +4 per further path, +3 for the epoch; a field 2–3
(+3 through the properties store); a Double field read 7; a Tagged store 6 with the barrier inline; a Smi store 4; a
write into a box 6; a cell constant 2.

| kernel, unit | today | after R1 | after R1–R3 | after R1–R5 | node |
|---|---:|---:|---:|---:|---:|
| sched, step | 1,776.7 | ~1,000 | ~550–700 | ~450–650 | 150.3 |
| props, iteration | 928.0 | ~720 | ~590 | ~450–600 | 84.1 |
| nbody, advance | 15,365.0 | ~13,200 | ~10,600 (~10,200 with R2c) | ~10,000–11,000 | 1,063.5 |
| closures, unit | 752.6 | 752.6 | 752.6 | 752.6 | 148.1 |

These are estimates from counts (§2.2, §2.3) and the cost model, not measurements. The build measures with CTK-JS-017's
`v8c-08`/`v8c-10` and this ticket's `05`. What remains after this ticket is mostly below mid (analysis/01's S3, P2,
N2: spills, moves, the 32-bit address computation at every field), which is R6's.

**Real programs** (CTK-JS-016's set; measured by the build, reported, not gated): richards and deltablue (objects and
method calls through prototypes, as sched) should gain most; splay (trees of objects with named fields) some;
navier-stokes and crypto (arrays) little beyond R1e; acorn, React, semver, picomatch and cookie (large functions,
polymorphic and megamorphic sites, much code training never ran) little, and their code size and native compile time
are watched (R4's inlined barrier, the check sites' cold fill blocks).

## 13. Build tracks, phases and gates

The rule for the work branch: the end result is gated, not each step; old paths are replaced, not kept beside the new
ones. Testing while building is tier 0 (the tests a phase touches), then one narrowed checkpoint and CI at the end.

### Track 1 — R1 → R2 → R3, in order (apps/js only)

| phase | what | tests (tier 0) |
|---|---|---|
| 1.1 | profile: `MapPath.made`, `Receiver.holder`/`constant` (recorder, merge, show; `profile wrong maps:SEED`) | profile.test |
| 1.2 | runtime: I3 eager prototype maps; the mutable bit and its epoch increment; I2; map cells, `FillMapCell`, `GeneralizeField` clearing cells | ics, rtq-builtins, objects-builtins, gc |
| 1.3 | `layout.ts` and R1d; the new tjs ops and their lowering; compileWhole's cells and claims | layout.test, tjs listings |
| 1.4 | `access.ts` (R1); §4.6's bailouts (unreached sites, R1e, the slow paths, D3's fallback) | access.test; guarded-right, -wrong, -bailouts; the adversarial corpus |
| 1.5 | `maps.ts`: R2's dataflow and folding, loops | maps.test; the property tests |
| 1.6 | R2c: loop-entry states and hoisting, if 1.5's counts leave nbody's invariant loads (expected) | maps.test (zero-trip) |
| 1.7 | R3: `map_dispatch` for method calls in the translation; virtual.ts's folding | sched's tjs; the dispatch corpus |
| 1.8 | §10's dead paths deleted; apps/js README and docs/trace-repl.md; counts before and after (v8c-08, v8c-10, 05) | — |

### Track 2 — R4 and R5, beside Track 1

| phase | what | tests |
|---|---|---|
| 2.1 | R4: `closure_is` inline; `WriteBarrier` always-inline; React's rung's native compile time and code size, before and after | whole-*, gc; stress/js-gc locally on two programs |
| 2.2 | R5: `retype.ts`, rules 1–5, run after `virtualizeAll` until Track 1's `maps.ts` lands, then after it | retype.test; the int32-boundary corpus |

**Overlap.** Track 2 touches whole.ts's lowering (the `closure_is` branch), compileWhole (one line), speculateWhole
(one line), and puts its rules beside `inline.ts`'s `simplify`; Track 1 touches the same files elsewhere. The textual
overlap is small. R5's full effect on props needs R2's forwarding (`step`'s loads), so it is measured again after the
merge.

**Gates.** Nothing reaches `packages/` or another app's lowering, so the final verdict is a narrowed checkpoint on
x86-64 and AArch64 (`npm run gate -- plan checkpoint --base origin/main`, then `checkpoint --suites` with the reached
ones). Today's plan for an apps/js change lists `test/apps/js`, `ladder/js`, `bench-js`, `stress/js-gc` and
`bench-js-programs` on x64 and arm64, and `typecheck/apps/js`. R4 as designed does not touch mid; if it had to (Q5's
fallback does not), mid's and the backends' suites and the real-world C programs would join. The new corpus tests raise
`test/apps/js`'s counts: a ticket gate script raises the minimum, moved into `.gate.d/` before the pull request. Speed
is reported (callgrind counts on the laptop; timing on uu with `tools/bench/uu.sh` when a number is needed), not gated.

**Rebasing onto CTK-JS-017's integration.** Tracks A (#64: mid's root pass, division) and B (#62: fused native branches)
do not touch tjs, so the design does not depend on them. They matter for the numbers: Track A changes how tagged values
live across calls are saved (R2 lengthens the lives of forwarded fields and cell constants, mostly across cold paths'
calls), and Track B lowers `check_maps`' compare and branch and the dispatch chains. The build measures on the rebased
tree.

## 14. Risks and questions

Each question has a recommendation, which the coordinator takes as the decision unless it is marked as the user's.

- **Q1. Profile format: fields added in /1, or ctk-js-profile/2?** `made` changes map identity. *Recommendation: added
  in /1*, as the format's rule allows; older profiles still compile, with fewer sites split.
- **Q2. Eager prototype maps, the mutable bit, no compiled stores into prototypes (I2, I3).** A change of the runtime's
  behaviour, the price of method constants without code dependencies. *Recommendation: yes.* Risk: a program that keeps
  mutable state on prototype objects refills its caches once per field (the bit makes it once, not once per write).
- **Q3 (the user's). Speculative code never rejoins after a generic call.** A call that meets a target its training
  did not see, a map dispatch that meets a new map, and §4.6's slow paths bail out for the rest of the invocation (S7
  stops speculating there in the next compile), as D6's constructions and every check already do. Without it, R2 loses
  every fact at such joins; with it, a site that becomes polymorphic after training runs the rest of its function
  generically on each invocation until the program is recompiled, since apps/js does not re-optimize at run time.
  *Recommendation: bail out* (TurboFan's structure; S7's profile-and-recompile loop is the re-optimization).
- **Q4. Hoisting (R2c) or loop peeling.** *Recommendation: hoisting with loop-entry states*, measured; peeling only if
  zero-trip loops cause bailouts in practice.
- **Q5. `WriteBarrier` always-inline everywhere, or inline in program functions only (late constants).** Always-inline
  also inlines it into the runtime's builtins. *Recommendation: always-inline*, with React's rung's code size and native
  compile time compared in phase 2.1; the late-constant form if either grows by more than 10%.
- **Q6. R5 by local rules, or by typing inlined copies again.** *Recommendation: rules* (they cover P3); inlining in
  ign before translation, where numbers.ts would type each copy, is a design of its own.
- **Q7. R1d (in-object slots through `G.call(this)`).** *Recommendation: yes*; sched's Task fields move into the object.
- **Q8. A second map satisfying a valid cell's claim.** *Recommendation: bail out (S7 counts it), never overwrite*: an
  overwrite could hand two accesses of one function different constants within one epoch.
- **Q9. Maps in the image.** *Recommendation: not in this ticket*: it needs the program's setup evaluated at build time
  (a snapshot), a ticket of its own, for about one load per remaining check.
- **Q10. S7 for checks.** *Recommendation:* a failed `check_maps`/`map_dispatch` is counted like a narrowing guard, and
  the next compile leaves its site on the inline-cache path.
- **Risk: the layout model or `made` disagree with the runtime** on shapes the kernels do not have (literals with
  computed keys, classes with fields, `Object.assign` results). Cost: bailouts, never wrong values; `layout.test`
  checks the model against the runtime on the corpus.
- **Risk: code size.** A cold fill block per check site, inlined barriers; React's native compile time (CTK-JS-016) is
  watched in phases 1.4 and 2.1.
- **Risk: aliasing mistakes in R2** give wrong values, not bailouts. The property tests (§5.6) and `store-forward-alias`
  aim at them, and R2 can be switched off for differential runs.

## 15. References

- CTK-JS-017: `analysis/01-v8-vs-ours-sched-props-nbody.md`, `log/06-v8-compare-diary.md`, `scripts/v8c-*`,
  design-doc/01 §3–§4 (D3–D7), `log/04-track-c-diary.md`.
- CTK-JS-007 design-doc/01 §5 (inline caches, handlers, the epoch); CTK-JS-012 design-doc/01 §4–§5 (profiles, guarded
  code); CTK-JS-014 (profiles and guarded code, S7); CTK-JS-015 design-doc/01 §3–§4 (Double fields, elements kinds).
- V8 12.4.254.21: `load-elimination.cc` (`MayAlias` 39, `AliasStateInfo::MayAlias` 702, `ReduceCheckMaps` 778,
  `ReduceLoadField` 931, `ComputeLoopState` 1303), `access-info.cc` (`Merge` 267, constness 491–503),
  `property-access-builder.cc` (`BuildCheckMaps` 83), `js-native-context-specialization.cc` (`ReduceNamedAccess` 1472,
  prototype chains 740), `js-inlining-heuristic.cc` (`TryReuseDispatch` 417).
- This ticket: `scripts/01`–`05`, `sources/03-access-counts.txt`, `sources/04-r2-simulate.txt`,
  `sources/05-closures-count.txt`, `sources/adversarial/`, `log/01-design-diary.md`.
