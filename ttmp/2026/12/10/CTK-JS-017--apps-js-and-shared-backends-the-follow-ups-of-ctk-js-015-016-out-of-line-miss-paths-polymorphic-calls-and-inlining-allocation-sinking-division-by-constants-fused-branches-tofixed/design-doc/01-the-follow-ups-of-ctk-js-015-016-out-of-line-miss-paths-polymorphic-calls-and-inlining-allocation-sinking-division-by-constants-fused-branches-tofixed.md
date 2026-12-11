---
Title: 'The follow-ups of CTK-JS-015/016: out-of-line miss paths, polymorphic calls and inlining, allocation sinking, division by constants, fused branches, toFixed'
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: packages/mid/src/opt/gcroots.ts
      Note: precise root pass; the per-call zero stores (§2)
    - Path: apps/js/runtime/gc.rtq
      Note: the collector's root-stack scan (§2)
    - Path: apps/js/src/whole.ts
      Note: call lowering, accessPlan, literal lowering (§3, §4)
    - Path: apps/js/src/narrow.ts
      Note: callTarget accepts one target only (§3)
    - Path: apps/js/src/ics.ts
      Note: per-entry inline IC code; lowerConstruct (§3, §4)
    - Path: packages/mid/src/opt/simplify.ts
      Note: division strength reduction, powers of two only (§5)
    - Path: packages/backend/src/x64/select.ts
      Note: br fuses a single compare (§6)
    - Path: packages/backend/src/a64/select.ts
      Note: br fuses a single compare, no redo (§6)
    - Path: apps/js/runtime/conversions.rtq
      Note: Float64ToFixed; UMulHigh64 and Div10 (§5, §7)
ExternalSources: []
Summary: "Six follow-ups of CTK-JS-015/016, each with its evidence and design: the miss paths' cost is the precise collector's root traffic (zero stores dropped, collector clears above the top); polymorphic call targets and inlining in tjs (sched); allocation sinking as virtual objects in tjs (props); division by constants in mid with a high-multiply op; branches on and/or of compares split before selection (x86-64 and AArch64); toFixed already exists. Three build tracks."
LastUpdated: 2026-12-10T19:30:00-05:00
WhatFor: "The build of CTK-JS-017: what to change, in which package, in which order, tested how."
WhenToUse: "Before and during the build of any of the six items; when a later ticket touches the root pass, inlining, call dispatch, division lowering or branch selection."
---

# The follow-ups of CTK-JS-015/016

## How to read this document

§1 lists the six items and where each lands. §2 to §7 are the items, each with its evidence (laptop measurements,
labelled so; timing belongs on uu and bling and comes in the build), its design, the alternatives considered, its tests
and its expected effect. §8 splits the work into three build tracks with their phases and the gate suites they reach.
§9 has the risks and questions with a recommendation each; §10 the compatibility breaks. Decisions are D1–D12.

Every measured fact comes from a script in `scripts/` whose output is in `sources/`, or from a command in the diary
(`log/01-diary.md`). Numbers marked *estimate* are not measurements.

## 1. Summary

| | item | what the evidence says | design | track |
|---|---|---|---|---|
| §2 | cold IC miss paths | a miss path's size is the precise collector's root stack, not the call: 90 of the 114 thousand cold values of React's program functions are root saves, zero stores and reloads | drop the per-call zero stores (the collector clears the root stack above its top instead); then one save per root per path | A |
| §3 | polymorphic calls and inlining (sched) | `t.run(this)` has three targets and goes through `CallFunction`; the monomorphic calls are direct but not inlined, because a JS callee with inline caches is 300–2 400 hot mid values and mid inlines 160 | `call_targets`: up to four profiled targets behind callee compares, a local generic fallback; inlining of hot calls in tjs, measured in bytecode | C |
| §4 | allocation sinking (props) | props allocates a literal and a `Point` per unit; their accesses are IC sites on run-time entries, so mid cannot see through them | `new F` called directly; after tjs inlining, objects that do not escape become virtual (a value per key), materialized only where they escape or at a bailout | C |
| §5 | division by constants | mid reduces powers of two only; the runtime alone has 127 `i32` divisions and remainders by 10 in hot blocks | magic-number division in mid's simplify for i32 and i64; `i64.mulh_u`/`i64.mulh_s` ops in mid and every backend | A |
| §6 | fused branches | both native selectors fuse one compare into a branch, neither an `and`/`or` of compares (627 such branches in nbody's program) | split such branches into branch chains before selection, for every native backend | B |
| §7 | `Number.prototype.toFixed` | it exists (CTK-JS-016, 3eab16e); CTK-JS-015's branch predated it | nothing to build | — |

## 2. The inline caches' miss paths

### 2.1 Evidence

CTK-JS-016 left React's allocation at 12.3 s on uu with a slope of 1.48 and named the cold miss paths as the cause
(PR #60, follow-up Q4). CTK-JS-015 then grew React's rung by 16.6 % mid values.

`scripts/01-miss-path-anatomy.ts` counts what is in React's mid after compileWhole, the precise root pass included
(`sources/01-miss-path-anatomy-react.txt`, laptop, counts only):

| React, mid after compileWhole | values | cold | block params | of which root repair | miss-handler calls | root saves | zero stores | reloads |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| program functions (`#direct`), caches on | 366 686 | 114 391 | 29 077 | 26 580 | 3 582 | 43 967 | 42 215 | 44 013 |
| … the same, `--no-ics` | 152 321 | 8 114 | 5 890 | 5 258 | 1 398 | 32 664 | 31 065 | 32 682 |
| pushStartInstance, caches on | 69 128 | 23 142 | 5 202 | 4 701 | 610 | 8 409 | 14 191 | 8 409 |

The cold blocks of the program functions hold 31 209 reloads, 31 167 saves and 27 917 zero stores: 90 293 of 114 391
cold values. The miss calls, their constants and the exception tests after them are about 20 000.

Why: the precise mode of mid's root pass (`packages/mid/src/opt/gcroots.ts`, header and `keepPreciseRoots`) handles
every call that may collect the same way. Before the call it stores the k roots live across it into words 0…k−1 of
the function's root-stack reservation, and zeroes words k…n−1, where n is the largest k of any call in the function.
After the call it reloads the k roots, and an SSA repair makes a block parameter wherever a reloaded and an original
version meet. An IC site's miss path is such a call on a cold path that rejoins the fast path, so every root live
across the site costs a save, a reload and a block parameter, and the zero stores cost n − k more.

Without the zero stores (`scripts/02-no-zero-stores.patch`, a measurement switch, reverted; `bench.ts compile-time
--rungs react --ics on`, laptop, one run each; `sources/compile-time/ct-base.md`, `ct-nozeros.md`):

| React rung, caches on (laptop) | base | no zero stores | change |
|---|---:|---:|---:|
| mid values (compileWhole → optimizeMid) | 534 750 → 487 173 | 479 351 → 433 094 | −10.4 % / −11.1 % |
| compileMid | 23.2 s | 18.7 s | −20 % |
| … allocate | 15.7 s | 12.9 s | −18 % |
| `.so` | 3.89 MB | 3.21 MB | −17.5 % |

### 2.2 Design

**D1. No zero stores; the collector clears the root stack above its top.** A collecting call stores only its k roots.
The words k…n−1 of the reservation keep what they hold. That is safe if every word of the root stack is always either
zero or a tagged value that is valid in the current space. The invariant holds when the collector, after each
collection, fills the words from the root stack's top (`root_sp`) to its end with zeros:

- words below the top are scanned and updated by every collection (`runtime/gc.rtq:148-149`, `RootStackBase` to
  `RootStackTop`), so they stay valid;
- a word above the top was written after the last collection (and is valid now), or was zeroed by it;
- so a new frame's reservation holds only zeros and valid values, and a frame's own stale words from earlier calls are
  valid too.

**The fill's extent: the root stack's limit becomes a high-water mark (Track A's build, corrected before code).**
The first version of this section filled `[RootStackTop, root stack end)` and took the root stack to be 64 KiB
(`src/lower.ts:149`). That is the tier of CTK-JS-002 only: a whole program's root stack is 1 MiB (`ROOT_STACK_BYTES`,
`src/whole.ts:62`), so the fill would write 1 MiB at every collection. The collector already zaps the 4 MiB (or larger)
from-space each time, so this is a quarter more of the collector's fixed cost (semver-many: 6 067 collections, 6 GB),
and under `--gc-interval 1` one more MiB per allocation. R5's fallback ("the collector tracks the highest top it has
seen") does not work either: the words to clear were written by frames that returned before the collection, whose
extent the collector never sees.

So the words to clear are bounded where they are written, by the check every reservation already makes. The global
`root_limit`, compared with the new top at every reservation (`reserve` in gcroots.ts, `reserveRoots` and
`reserveRootsDynamic` in `src/rtq/lib.ts`), becomes the end of the part of the root stack in use, not its end:

- **invariant:** every word at or above `root_limit` is zero; every word below it is zero or a valid tagged value;
- a reservation past `root_limit` calls the overflow function with the new top (cold, as today); it aborts past the root
  stack's end, as today, and otherwise raises `root_limit` to the new top plus a slack (8 KiB, capped at the end) and
  returns, and the reservation goes on;
- the collector, after the copy, fills `[RootStackTop, root_limit)` with zeros and sets `root_limit` to the top;
- the starting value of `root_limit` is the root stack's base: memory there is zero when the module starts.

The fill is then the extent the program used since the last collection, a few hundred bytes for most programs. The
hot path is unchanged (the same compare against a global); the cost is one cold call per 8 KiB of growth after each
collection.

Changes:

- `packages/mid/src/opt/gcroots.ts`, precise mode: the zero-store loop goes; the header's contract changes from "every
  word of the area is written before the first call that may collect" to the invariant above, which the collector
  keeps. `rootStack.overflow` becomes a function (i32 new top) → () that either makes room (raises `limit`) and
  returns, or does not return; the cold block calls it and goes on to the reservation (without `overflow`: a trap).
- `apps/js/src/rtq/lib.ts`: `reserveRoots`/`reserveRootsDynamic` call the same overflow function instead of aborting
  (it aborts past the end). `src/rtq/gc.ts`: `RootStackOverflow(top)` raises the limit or aborts; `root_limit` starts at
  the base. `resetHeap` (CTK-JS-002's boundary entry, which empties the heap at every call) clears the root stack the
  same way, since the words above the top point into the heap it empties.
- `apps/js/runtime/gc.rtq`: after the copy, fill `[RootStackTop, root_limit)` with zeros (`MemoryFill`, which the
  collector already uses, `gc.rtq:18`), and set `root_limit` to the top.
- The heap verifier also checks the root stack from the top to the limit: zeros or valid tagged values.

What a stale word costs: it keeps an object alive until the frame overwrites the word or returns, at most until the
next collection after that. JavaScript cannot observe this: the runtime has no WeakRef or FinalizationRegistry.

**D1 as built: each reservation zeroes its words once, at the function's entry; no high-water mark (Track A, after
measuring the version above).** The version above was built (9b1f79f) and timed. Its semantics hold, its cost does
not: "unobservable" is true of JavaScript, not of the collector's work. The words a new frame reserves were written by
the frames that used that stretch of the root stack since the last collection, its siblings at the same depth, and
they keep those frames' roots alive at the next collection. acorn-parse's profiled build, counted with callgrind on
the laptop (`log/02-track-a-build-diary.md`, step 5): the collector copied 5 176 630 objects instead of 2 560 284 over
the same 67–68 collections, the heap grew 6 times instead of 4, and uu timed the build 2 006 → 2 304 ms (semver-many
9 956 → 11 148). The zero stores this section removes did two jobs: they kept every word valid, and they cleared what
an earlier frame or an earlier call left. The collector's clearing above the top does only the first.

What is built instead:

- **invariant:** every word below `root_sp` is zero or a valid tagged value; words at or above it are never read;
- a function's reservation stores zero into each of its n words once, in its entry right after the reservation (n
  volatile stores, no call between), so a frame never sees what another frame left there;
- a collecting call stores only the roots it keeps (D2's home words); a word it does not use keeps that frame's own
  earlier root until the frame stores another root there or returns (the retention is bounded by one frame's own
  roots, and acorn-parse's counts with it equal the before: 2 560 282 copies, 4 grows);
- `root_limit` is the root stack's end again, `rootStack.overflow` does not return (an abort, or a trap without one),
  the collector does not clear the root stack, `resetHeap` does not either; rtq's argument areas store every word
  before any call, as before.

Each collecting call no longer pays n − k stores; each function invocation pays n. For a function whose largest call
keeps n roots and that makes c collecting calls, that is n instead of Σ(n − k_i) on the paths taken; the static count
over React's program falls from 47 591 zero stores to the sum of the reservations (§2.5 has the numbers). The version
above stays in the history (9b1f79f) and in this section; none of its runtime machinery is in the tree.

**D2. One save per root per path (phase A2, after D1 is measured).** With D1, a root that is live across several
calls is still stored before each of them, and in a word that depends on the call (the keep list is sorted per call).
Instead:

- each root gets a home word for the function: interval colouring of the roots by the calls they are live across;
- a save before call c is made only where the home word may not already hold the root's latest definition, which is a
  forward must-dataflow over the blocks ("this word holds this root");
- a reload is made only where a use follows the call before another collecting call.

The script's counts give the upper bound of what this removes from the program functions: 13 308 saves whose value is a
reload, and 3 538 reloads used only by later saves. It does not remove the repair parameters at a site's join. A2 is
built if D1 leaves React's allocation slope above 1.3 on uu, and dropped otherwise (§9, Q1).

As built (Track A, `gcroots.ts` `homeWords`, `dropRedundantSaves`): the saves and reloads are made as before, at the
home words, and the SSA repair runs; then the must-dataflow removes the saves that store what their word holds. A
word's state is a value: a save sets it to the stored value, a reload to the reload, a collecting call clears every
word (the reloads after it set those it kept), and at a merge a word keeps the value every incoming edge agrees on or
the block parameter whose argument on each edge is that edge's value (the repair's parameter at a site's join). Then
the reloads and the repair parameters nothing reads go (a reload is volatile, so no later pass would). The third bullet
above (a reload only where a use follows) is what that cleanup gives: a reload whose only use was a dropped save has
none left. A save on a cold miss path whose hot path never stored the root stays: the word holds nothing known there.
The block-parameter rule makes the meet non-monotone, and a first version's states cycled in a loop (gc.test's
`NormalizeProperties` never finished): a block's out is now only ever narrowed (each recomputation keeps the words the
previous out agrees on), which ends the iteration and keeps it sound. Measured on React (inline caches on, with A1):
root saves 49 208 → 36 440, reloads 49 254 → 43 034.

### 2.3 Alternatives considered

| alternative | why not |
|---|---|
| **one shared miss stub per site kind** (CTK-JS-016's Q4 wording) | the call is not the cost: the roots must be saved in the caller's frame, because the caller's registers hold them, so a stub moves only the call and its constants (about 20 000 of 114 000 cold values) |
| **a per-arity thunk that takes the live roots as arguments and returns their new values** | removes saves and reloads from the caller, but needs multi-value returns of up to n values through every backend's ABI, and keeps the repair parameters |
| **zero the reservation once at the entry** | n stores on every invocation of every function that has a collecting call, also when its hot path makes none (small methods in a loop, as in sched) |
| **set the top to base + 8k before each call**, so the collector sees only the k words | the front end reserves argument areas at the top (`reserveRootsDynamic`, `src/rtq/lib.ts:614`) between the reservation and the call; lowering the top would put them outside the scan |
| **frame headers with a live count per call** | every user of the root stack (argument areas, rtq's reservations) would need headers; more change than D1 for the same effect |
| **stack maps** (the backend spills roots to its own slots and records them per call; the collector updates them in place) | no reloads and no repair parameters at all, as in V8, but the Wasm targets cannot walk their stack, and mid's interpreter has none: the explicit root stack is what makes one collector run on every engine |
| **miss handlers that never collect** | a miss can run a getter, copy a double box or mark a prototype; one collecting fallback that rejoins brings back the same saves, reloads and parameters |
| **site descriptors** (`LoadICMiss(o, site)` with the key, entry count and kinds in a table) | measured: the cold constants are 11 533 values before mid's optimizer, and GVN shares constants within a function: a small gain for a change to every miss handler's signature |

### 2.4 Tests

- packages/mid: `test/gcroots-precise.test.ts` gains a case where a function's calls keep different numbers of roots
  and the words above k are not written; the interpreter runs it with a collection at every call.
- apps/js: the existing collector stress suite (`stress/js-gc`, `--gc-interval 1 --verify-heap`) is the main test; the
  verifier's new root-stack rule makes a stale invalid word a failure, not a crash later. One planted fault: skip the
  fill in gc.rtq, and the stress run of a deep-recursion corpus program must fail the verifier.
- React's rung compiled and run natively (`npm run ladder react -w apps/js`).

### 2.5 Expected effect

React's native compile time −20 %, its `.so` −17.5 % (the laptop measurement above, before D2). Run time: each
collecting call stores n − k fewer words; each collection fills at most 64 KiB more. *Estimate:* neutral on the
kernels, a small gain on the allocating real programs. Every compiled program loses the zero stores, `--no-ics` code
too (31 065 in React's program functions).

## 3. Polymorphic calls and inlining (sched)

### 3.1 Evidence

sched after CTK-JS-015 is 21.3× node (ours-pgo, uu). Per step it makes five calls: `t.ready()`, `t.run(this)`,
`this.take()`, `s.send(p)`, `p.append(t.queue)`. `scripts/03-hot-calls.ts` (profiled with a training run at N = 200,
mid's optimizer run, `sources/03-hot-calls-sched-props.txt`, laptop) lists what the hot blocks still call:

- `t.run(this)`: the profile saw "Worker.run x67, Handler.run x67, Sink.run x66". `callTarget` (`src/narrow.ts:137-145`)
  returns null for more than one target, so the call is `call_js`, a `CallFunction` with its arguments on the root
  stack. `Scheduler.schedule#direct` has `CallFunction`×2 in hot blocks.
- The monomorphic calls are direct (`check_closure`, then `call_direct` with the HOT_CALL hint), but not inlined:
  `Task.ready#direct` stays a call in `schedule`; `Worker.run#direct` calls `Task.take#direct` and
  `Scheduler.send#direct`.
- mid's inliner takes a HOT_CALL callee of at most 160 hot values (4 × `OPT_MAX_CALLEE`, `packages/mid/src/opt/
  inline.ts:202`, `pipeline.ts:44`). The callees' hot sizes: Task.ready 279, Task.take 711, Packet.append 446,
  Scheduler.send 2 202, the `run` methods 1 648–2 355 (values minus cold values).
- Why a three-line method is 711 hot values: `this.queue` in `take` has three inline entries (three receiver maps). Each
  entry is a map compare and a handler loaded from the vector and decoded at run time: properties bit, holder and
  constant bits, offset, an own-field path and a holder path. Each also has the Double bit test and a cold
  `CopyDoubleBox` call (every integer field is Double since CTK-JS-015). That is about 90 values per entry
  (`npm run js -- mid … Task.take --whole -O --profile`, diary step 6).

Mid values are the wrong measure for inlining JavaScript: the cost of a site depends on the IC policy, not on what the
callee does. V8 measures bytecode: it inlines a callee of at most 460 bytes of bytecode, up to 920 per caller
(`max_inlined_bytecode_size`, `max_inlined_bytecode_size_cumulative`, V8 12.4 `flag-definitions.h:1171-1173`, local
copy), and inlines polymorphic calls (`polymorphic_inlining`, :1187).

### 3.2 Design

**D3. `call_targets`: up to four profiled targets.**

- The profile's call feedback already lists targets with counts. `callTargets(c)` (replacing `callTarget`) returns up
  to `MAX_TARGETS` = 4 targets of the program, the most frequent first, when the site is not megamorphic and every
  target it saw is a function of the program. Four is the bound the caches use for entries (`MAX_ENTRIES`).
- A new tjs op `call_targets(callee, receiver, args…) {targets, rep}` replaces the pair `check_closure` + `call_direct`
  for guarded callees.
- It is lowered as a chain: for each target, the callee compared with the target's closure (`IsClosureOf` with its
  SharedFunctionInfo, as `check_closure` does today), then `call_direct`. The fallback, when no target matches, is the
  generic call (`call_js`), in a cold block.
- The result: the targets' results join at the call's representation, which is the meet of the targets' result types
  in T1. The fallback's tagged result is untagged by a guard when that representation is not tagged; a failed guard
  bails out as any narrowed value does.

A failed target compare no longer bails out: it takes the local generic call, as an IC miss is local (CTK-JS-007,
principle 2). Monomorphic calls use the same op with one target.

*As built (C2):* the dispatch is tjs control flow, not one op: per target a `closure_is(callee) {target}` (a bit,
lowered as `IsClosureOf` with the target's SharedFunctionInfo) branches to an arm with that target's `call_direct`;
the last compare's false edge goes to a cold block with `call_js`; the arms and the fallback jump to a join block whose
parameter is the call's value at the join's representation. The fallback's tagged value is guarded to it by
`untag_int32`, `untag_float64` or the new `untag_bit` (true or false), whose bailout state is after the call (its site
is the call's: a failure counted by S7 makes `callTargets` give null there next time). Being plain tjs, the arms'
`call_direct` ops are what D4 inlines, with nothing to undo. `check_closure` is gone. A site qualifies when it is not
megamorphic, saw at most four targets, every one a function of the program, and every call it counted went to one of
them (`narrow.ts` `callTargets`); a closed target is dropped from the list (a stale profile).

**D4. Inlining of hot calls in tjs, measured in bytecode.** Before lowering, `speculateWhole` inlines the arms of
`call_targets` and the direct calls whose profile count is at least `HOT` (10):

- **Which callees:** at most 460 bytes of bytecode (V8's limit, on the same bytecode), up to 920 bytes inlined per
  caller in all. Recursion is excluded, and so are callees with try/catch, generators, `arguments` objects or `eval`.
- **What is copied:** the callee's whole tjs function, its speculative and its generic region. A guard inside the
  inlined body resumes in the inlined copy of the callee's own generic region, which ends where the copy's returns end:
  at the call's continuation. No frame state crosses functions.
- **Values:** the callee's parameters map to the call's arguments; `this` to the receiver; its closure to the callee
  value (contexts are loaded from it as in the callee); a throw goes to the caller's handler or out of the caller.
- **Caches:** each inlined copy of an IC site gets entries of its own in the vector, filled at run time, so a site
  inlined into several callers stays monomorphic where each caller is.
- **mid:** calls inlined in tjs are no longer direct calls, so they need no HOT_CALL hint. mid's inliner keeps
  inlining small callees (runtime builtins, non-hot functions) by its own limits.

Inlining in tjs, before the IC sites are lowered, is what makes §4 possible: there the allocation and its accesses are
still named operations with keys.

*As built (C3):* `src/inline.ts`. The hot calls are D3's arms and the known-callee calls narrow.ts's `hotCall` marks
(`call_direct … hot`). Refused: the caller's own SCC (recursion), a callee with an exception handler or that raises or
takes an exception (`copyable`), a call whose block ends in a `catch_branch`, more than 460 bytes, more than 920 per
caller; callees are inlined first, so nested hot calls come along. One change to the design, found while building D7:
**a copy's generic region does not rejoin the caller's continuation.** Its `ret`s continue in the caller's generic
region, at the resume block of the call's own bailout state (named by `call_direct`'s `resume` attribute; the state is
erased with the call), its value as the call's result there. So the continuation after an inlined call is reached from
the speculative region only through the copy's speculative `ret`s, and a value of the caller that is virtual (D7) is
never live in a block that a bailout also reaches. `simplify` then folds the boxes the copy's parameters and `ret`
make (`untag_int32(int32_to_tagged y)` and the float64 and bit pairs, `construct_result` of a non-object,
`ConvertReceiver` of a new object) and drops unused pure values. mid's HOT_CALL is no longer set by apps/js (Q4: mid
keeps the attribute for Track A to remove).

Two findings of the measurements (Track C diary steps 9–10):

- **For Wasm, no inlining into a caller entered fewer than HOT times** (`WholeOptions.tierUpOnEntry`). V8 tiers a Wasm
  function up from Liftoff only when it is entered (no on-stack replacement for Wasm): inlining a loop's callees into a
  function entered once kept the loop at Liftoff for the whole run (uu: nbody's profiled Wasm build 2104 → 6066 ms;
  with `--no-liftoff` the same module ran as fast as before). The profile's invocation count decides, not its back
  edges. The native build keeps every inlining (with the rule everywhere, props inlined nothing and its native
  profiled build lost most of its gain), so a profiled program is compiled once per engine.
- **Profiled programs grow, mostly in cold code.** splay's tjs: 2,501 values without inlining, 5,784 with it, 3,435 of
  them cold; its binary 1.9×, its compile up to 3.6×. The cold code is mostly resume blocks: 1,028 of the cold values
  are block parameters (the values live at each guard, of the caller and the callee together) and 397 jumps; the
  copied generic regions are the smaller part. Tried and reverted: a *resume entry* per callee (`g#resume`, the
  callee's generic region once, called from a copy's resume blocks): splay 5,784 → 5,440 values, deltablue 16,063 →
  16,364, and its shared signature took values that do not dominate every bailout point (the first build of crypto
  failed in instruction selection: "%5873 (call) in montReduce:resume1.i27 uses %5 before it is lowered"). Fewer
  values per resume block, or fewer guards, is what would shrink it.

**D5 (small, measured first). Own-field load sites without a holder path.** `accessPlan` (`src/whole.ts:215`) gives a
site whose profile saw only own properties both the own-field and the holder kind, because a dictionary-mode receiver's
own property is served by the holder path. The holder kind is given only when the profile saw a dictionary-mode
receiver. That removes about a third of each own-field entry's code. The profile's map paths name a `dictionary` root for such receivers
(`src/profile.ts:20`, :645), which is what D5 reads.

*As built (C1):* a `dictionary` root is not the only receiver that is in dictionary mode here. Every built-in object of
the image (Math, console, JSON, the constructors) has a dictionary map, while node's objects, which the profile records,
do not: their paths name an ordinary root. So the holder kind is given when a receiver's map path may be a dictionary
map here (`mayBeDictionary`, `src/whole.ts`): a `dictionary` root, a `function:` root (a built-in's or a closure's own
properties), or a path with a property that is not a plain enumerable writable data property (the built-in objects'
methods are not enumerable; `Object.defineProperty`'s attributes). An object outside the rule (console's enumerable
methods would be one, but its path has non-enumerable internals) is still correct: its entry misses inline and the
miss handler serves it from the entries. Measured (mid values after mid's optimizer, laptop, `scripts/03-hot-calls.ts`
with the training profiles at N = 200): Task.take#direct 792 → 620, Task.ready 314 → 191, Scheduler.send 2 616 → 2 159,
props' step 2 417 → 1 732, sumX 760 → 470.

### 3.3 Alternatives considered

| alternative | why not |
|---|---|
| raise mid's `maxHotCallee` for JavaScript | it still measures IC code, so the decision changes whenever the IC policy does; and mid inlining comes after the IC sites are lowered, so it cannot enable §4 |
| polymorphic dispatch on the receiver's map (V8's form for method calls through a property load) | our method loads are IC sites learned at run time (CTK-JS-007 D4): the map is not known at compile time, the callee is |
| a failed target compare bails out (today's monomorphic form) | puts a call that was simply not seen in training into the cold generic region, for the rest of the function; the local fallback costs one cold call |
| inline into the generic region too | the generic region is cold; inlining there only adds size |

### 3.4 Tests

- A corpus program `polycalls.js` (captured under node 22.23.5): a call site with 1, 2, 4 and 5 targets (5 is
  megamorphic past MAX_TARGETS), targets returning int32, double and objects, a target that throws, a callee that is a
  bound function or a built-in at a profiled site (the fallback), and inlined callees with a failing guard inside
  (resumed in the inlined generic copy). Run on mid, Wasm and native with its profile, its wrong profiles (`smi`,
  `heapnumber`, `seed:N`) and `--bail all`.
- The existing profile and guarded-code tests (`test/profile.test.ts`, the whole-program list) with their counts.

### 3.5 Expected effect

sched, ours-pgo: the five calls per step become a three-way compare and inlined bodies. *Estimate:* 21× → 8–12× node on
uu; the rest is the IC entries' code (§9, Q3). closures and richards should gain for the same reason; deltablue is
polymorphic too.

## 4. Allocation sinking (props)

### 4.1 Evidence

props after CTK-JS-015 is 28.5× node (ours-pgo, uu). Per unit it allocates a literal (`make(i)`: `{x, y, z}`) and a
`Point`, and reads and writes their fields through `step` and `sumX`. TurboFan inlines all four functions and removes
both allocations (CTK-JS-015 design §1).

Ours, profiled (`sources/03-hot-calls-sched-props.txt`, laptop):

- `run#direct`'s hot blocks call `make#direct`×1, `step#direct`×4, `sumX#direct`×4, `CallFunction`×3 and `Construct`×3;
  nothing is inlined (step 1 838 hot values, sumX 672, make 477; mid's limit is 160);
- `new Point(…)` allocates inline and calls Point's code through `CallFunction` with its arguments on the root stack
  (`lowerConstruct`, `src/ics.ts:568`);
- a literal is `empty_object` and then one `named_store define` per key, each an IC site with a transition entry
  (`src/whole.ts:441-447`).

Escape analysis in mid cannot see through the IC sites: after lowering, an access is a compare of the receiver's map
with a map loaded from the vector, and an offset decoded from a handler loaded from the vector. Both are run-time
data (CTK-JS-007 D4), so mid cannot tell which field a load reads, even for an object it just allocated. Allocation
sinking has to happen where accesses still have keys: in tjs, after D4's inlining.

### 4.2 Design

**D6. `new F` called directly.** A `construct` whose callee is known (`T.callees`) or profiled (D3's targets) becomes
`construct_targets`. Per target, the callee is compared as in `call_targets`, F's initial map is tested inline (made,
not a builtin, new.target F: today's `lowerConstruct` tests), the receiver is allocated inline from it, and F's direct
entry is called (`call_direct`, inlinable by D4). The fallback is `Construct`.

*As built (C4):* no `construct_targets` op: like D3, tjs control flow. When callee and new.target are the same
value: per target `closure_is`, `new_receiver(F)` (F's initial map, made by the runtime's `InitialMap` when F has none
yet; the object allocated and initialized inline, `ics.ts lowerNewReceiver`), `call_direct` with it as the receiver,
and `construct_result(c, o)` (c if it is a JS receiver, else o). The fallback is `construct_js` followed by a new
terminator, `deopt state`, which always enters the generic region after the op (counted as a bailout of the site, S7).
It does not join the arms: with a join the arm's object would reach the code after the op through a block parameter,
an escape for D7. With one target there is no join at all.

**D7. Virtual objects in tjs.** After D4, a pass over each function's tjs finds the allocations that do not escape and
replaces them by one SSA value per key:

- **Allocations:** `empty_object` (literals of at most four properties and `{}`), and the receiver of an inlined
  `construct_targets` arm.
- **Shape by keys:** the pass follows each allocation forward and tracks its keys in order.
  - `named_store define` (a literal's definitions) adds or overwrites an own data property, with no prototype lookup by
    the definition semantics.
  - An assignment `named_store` of a key the object does not have yet (a constructor's `this.x = x`) consults the
    prototype chain. It counts as an addition only behind a guard: the site's transition entry is filled for the
    object's current map and its epoch is current (the condition under which the IC itself would add the field
    inline, CTK-JS-007 §5.4). The guard is tested once, where the object is allocated, for all of its additions; when
    it fails, the object is not virtual on that path, because the pass keeps the real allocation and the real stores
    on the guard's failing side.
  - An assignment of a key it has overwrites the value.
- **Uses that stay virtual:** `named_load` of an own key (the key's current value); stores as above.
- **Escapes:** any other use, which is a call argument or receiver, a store of the object into another object, a
  return, a comparison, a generic operation, a `named_load` of a key the object does not have (a prototype lookup), or
  a keyed access.
- **Materialization:** where the object escapes, and on the edge to a bailout whose state holds it, a call of a new
  runtime builtin `MaterializeObject(map-root, keys, values…)` builds the real object by defining the keys in order
  through the runtime's own paths, transitions and field representations included. From that point on that path uses
  the real object. The first version materializes only on paths that leave the function (bailouts) or end in an escape
  before any later virtual use; an object that escapes on a path that later rejoins a virtual use stays real
  throughout (Choi's whole-function rule, not partial escape analysis; Q5).

Field values of a virtual object are SSA values in their tjs representations: an int32 stays an int32, a double a
float64. So a sunk object has no Double field and no box to copy. This is where §4 meets CTK-JS-015's regression: loads
of integer fields of a virtual object pay no Double test, while objects that escape still do (the Smi representation
CTK-JS-015 proposed is not part of this ticket).

*As built (C5):* `src/virtual.ts`, after D4, on each function; three things differ from the text above.

- **Additions:** every new object of a speculative region is followed by an `addition_guard` whose bailout state is
  *before* the allocation (whole.ts `speculativeObject`). The pass writes into it the keys the object adds by
  assignment, or erases it. Lowered, it checks an entry of its own per key (word 0 the object's root map: `{}`'s map,
  or F's initial map; word 3 the epoch), and on a miss calls a new builtin, `CheckAddition(map, key, vector, at)`
  (runtime/ics.rtq: an extensible map that is not a dictionary, `MarkChain` and `ChainAllowsAddition` on its
  prototype, then `SetICEntry`); when it says no, the function bails out before the allocation and the generic region
  does it all. So the real allocation is not kept on the failing side of the guard: there is no such side in the
  speculative region. For nothing to change the chain between the guard and the addition, the path from the
  allocation to each addition must be straight (one predecessor per block) and run no JavaScript (a fixed list of
  ops); otherwise the object stays real.
- **Field values are the stored tagged values.** A load of a field becomes the value the code stored, and `simplify`
  then folds the guard's untag of the store's box (`untag_int32(int32_to_tagged y)` → y). The same effect as fields in
  their representations, without a representation per field; where paths join a field is a tagged block parameter.
- **Materialization** is at bailouts only (the whole-function rule): a bailout state that holds the object, or whose
  resume block leads to a use of it in a copy's generic region, takes the field values (and F) in its place; the resume
  block makes the object (`empty_object` or `new_receiver(F)`, then `JSDefineOwn` per key in order) and the generic
  region goes on with it. No `MaterializeObject` builtin. The shape is a forward dataflow of the ordered keys over the
  blocks the allocation dominates; different keys where paths join, or a load of a key it does not have, keep the
  object real.

### 4.3 Alternatives considered

| alternative | why not |
|---|---|
| escape analysis on mid after mid's inlining | the IC sites' maps and offsets are run-time data (§4.1); mid would need every site resolved statically first |
| compile-time maps for literals, built into the image, with IC entries filled at compile time | narrows CTK-JS-007 D4 for one kind of object, and still needs mid to forward the map word of a fresh allocation and to delete an unused bump allocation; D7 needs neither |
| partial escape analysis (Graal's: virtual on each path until it escapes there) | more machinery (virtual state at merges); start with the whole-function rule and measure what it leaves (Q5) |
| sinking only in the generic tjs of a function without a profile | props' gain needs inlining, which needs a profile; unprofiled code is not the target |

### 4.4 Tests

- A corpus program `virtual.js`: literals and constructed objects that stay virtual, escape through a call, a return, a
  store into another object, an `===`, a prototype lookup (a method), `Object.keys` (key order after materialization),
  a setter on the prototype installed after training (the addition guard fails), a getter, a frozen prototype property
  (`this.x =` must not add it), a bailout inside an inlined callee while an object is virtual (materialized on the
  bailout edge), and an exception thrown with a virtual object live. Mid, Wasm, native; its profile, wrong profiles,
  `--bail all`, `--gc-interval 1 --verify-heap`.
- An allocation count (CTK-JS-015's `scripts/01-alloc-count.ts`) on props with its profile: 0 bytes per unit is the
  target.

### 4.5 Expected effect

props, ours-pgo: no allocation, no call and no IC site per unit on the literal; Point's sites become scalars once its
additions' guard holds. *Estimate:* 28× → under 5× node. Richards, deltablue and the parser programs allocate objects
that escape: little change there. Size: inlined bodies grow profiled programs (react-ssr, acorn); D1 offsets part of
it; a compile-time check on react-ssr's profiled build is in the phase.

## 5. Division by constants in mid

### 5.1 Evidence

- mid's simplify strength-reduces `div_u`, `div_s`, `rem_u`, `rem_s` by powers of two only
  (`packages/mid/src/opt/simplify.ts:433-450`).
- `scripts/04-branch-and-division-counts.ts` on nbody's program, profiled, after mid's optimizer
  (`sources/04-nbody-profile.txt`): `i32.div_s` by 10 ×65, `i32.rem_s` by 10 ×62, `i64.div_u` by 10 ×4, and single
  divisions by 3, 5, 60, 100, 153, 365, 1000, 1460, 36524, 146096, 60000 and 3600000, all in hot blocks of the
  runtime (number formatting, date arithmetic).
- mid has `i64.mul` and no high multiply (`opcodes.ts:130`). CTK-JS-015 wrote `UMulHigh64` from four 32 × 32 products
  and `Div10` on it in rtq (`runtime/conversions.rtq:32-51`), and two-digit steps in `Int32ToString`.
- TurboFan does the same in its `build` of strbuild: `Int32MulHigh` for `% 26` (CTK-JS-015 §2.4).
- C gains too: every C front-end division by a constant is a hardware division today.

### 5.2 Design

**D8. New mid ops `i64.mulh_u` and `i64.mulh_s`**: the high 64 bits of the 128-bit product, unsigned and signed.

| where | how |
|---|---|
| mid's interpreter, `numeric.ts` | BigInt product, shifted |
| x86-64 | one-operand `mul`/`imul` (rdx:rax; the selector constrains the operands to rax and rdx) |
| AArch64 | `umulh` / `smulh` |
| Wasm | expanded by `legalizeMid` into the four 32 × 32 products (`UMulHigh64`'s form; the signed one corrected by the operands' signs) |
| RV32 | the same expansion; RV32's i64 legalization then makes each 32 × 32 product of zero-extended words one `mul` and one `mulhu` (`rv32/legal/i64.ts`), which is the word sequence a lowering of its own would emit |

As built (Track A): the ops are mid-only, like the overflow predicates. `legalizeMid` expands them by default;
`legalizeMidWith({ mulh: 'keep' })` keeps them, and the native pipeline (`compileMid`, x86-64 and AArch64) asks for
that. So the Wasm emitter and RV32 share one expansion and no backend but the two native ones knows the ops.

**D9. Division by a constant in simplify** (Granlund–Montgomery, as Hacker's Delight 10 gives it), for a divisor d
that is not 0, ±1 or ±2^k:

- **i32** `div_u`/`div_s` by d: the operand extended to i64, `i64.mul` by the magic number, a shift, and for the signed
  form the correction by the sign. No new op is needed: x86-64 and AArch64 select a 64-bit multiply; RV32's
  legalization already turns an extended product into `mulh`/`mulhu` (`packages/backend/src/rv32/legal/i64.ts:201`).
- **i64** `div_u`/`div_s` by d: `i64.mulh_u`/`i64.mulh_s`, with the add-and-shift fix-up for the magic numbers that
  need 65 bits.
- **`rem` by d:** x − (x / d) × d.
- **`exact` divisions** (the attribute exists): multiplication by d's inverse modulo 2^w, with no high part.

The rule runs everywhere simplify runs, for every target. Constants come from the existing `intOf`. The magic numbers
are computed once per divisor at compile time with BigInt.

rtq follows: `Div10(x)` becomes `x / 10`, `UMulHigh64` becomes an extern bound to `i64.mulh_u`, and CTK-JS-015's
two-digit `Int32ToString` step is written with `/ 100` and `% 100`. Each is checked by `test/conversions.test.ts`'s
seeded round trips.

As built (Track A): the rule is `opt/divide.ts` (`magicUnsigned`, `magicSigned`, `inverseOdd`, `divideByConstant`),
called from simplify's `div_u`, `div_s`, `rem_u`, `rem_s` cases after its power-of-two rules. Details the design left
open: a divisor above half the unsigned range is `x ≥ d`; a negative signed divisor divides by −d (the quotient negated,
the remainder unchanged), so −2^k reaches the existing power-of-two rule; 0, ±1 and a signed MIN are left alone (the
unsigned all-ones divisor is −1 as a constant, so it is left too); the i32 unsigned magic of 33 bits is summed in 64
bits ((x·m′ >> 32) + x) >> l, the i64 one as t + ((x − t) >> 1). The two-digit step divides a `uint32` (an `i32.div_u`
whose rule is one 64-bit multiply, as the hand-written form was), not the `uint64` it held: an i64 division would cost
the four-product expansion on Wasm. `UMulHigh64` is renamed `MulHigh64`, an extern.

### 5.3 Alternatives considered

| alternative | why not |
|---|---|
| leave i64 divisions on Wasm to the engine (V8's TurboFan strength-reduces them) | one rule for every target is simpler; the expansion is what rtq already runs on Wasm (`Div10`) and numstr's Wasm build did not regress with it (uu: ours-pgo-wasm 1.44 → 1.41) |
| recognize the four-product idiom in each backend (`opt/idiom.ts` style) instead of an op | the op is shorter, testable on the interpreter, and lets rtq and C say what they mean |
| a 128-bit `i64.mul_wide` returning two values (the Wasm wide-arithmetic proposal's shape) | multi-result ops cost more in every backend; the high half alone is what division needs |

### 5.4 Tests

- packages/mid: a property test over divisors (2…1 000, 2^k ± 1, 10^k, 641, 2^31 − 1, −3, −7, the largest and smallest
  of each width) × operands (0, ±1, the extremes, multiples of d and their neighbours, seeded random) for each op and
  width, comparing with BigInt, run on the interpreter; the same table as a compiled module on Wasm and natively
  (x86-64 here, AArch64 in the gate).
- packages/backend: `i64.mulh_u`/`i64.mulh_s` selection tests for x86-64 and AArch64; the RV32 emulator on request.
- apps/js: `test/conversions.test.ts` (number to string and back) and the corpus' number programs.
- The real-world C suites, which the change reaches (§8).

### 5.5 Expected effect

*Estimate:* numstr unchanged (rtq had done it by hand); strbuild's `% 26` and every kernel's `% k` an integer multiply;
date and formatting code in the runtime faster; C programs with divisions by constants (zlib, sqlite's printf, Lua's
string formatting) faster natively. Measured in the build with the C benchmarks and the JS kernels on uu.

## 6. Branches on combined conditions (x86-64 and AArch64)

### 6.1 Evidence

- Both native selectors fuse a branch with the one compare that computes its condition: `brc`/`brci`/`brf`
  (`packages/backend/src/x64/select.ts:324-341`, `a64/select.ts:249-267`).
- A condition that is `i32.and` or `i32.or` of compares is computed as `setcc`, `setcc`, `and`, then `test` and a
  branch (CTK-JS-015 diary step 12 read this in nbody's `advance#direct`).
- In nbody's program, profiled, after mid's optimizer (`sources/04-nbody-profile.txt`): 5 454 branches on one compare,
  344 on an `and` of two compares, 283 on an `or` of two, 42 on or-chains, and 306 on a `select`.
- AArch64 has one more gap: x86-64 redoes a compare whose value has other uses or comes from another block (`REDO`,
  `x64/select.ts:315`); AArch64 fuses only a single-use compare in the same block (21 such branches in nbody).
- CTK-JS-015's timing shows the gap's size: nbody ours-pgo 16.1 → 13.5 natively and 13.1 → 6.9 on Wasm (uu), the same
  mid.

### 6.2 Design

**D10. Split combined conditions into branch chains before selection**, in `packages/backend/src/common/branches.ts`
as a pass on mid (`splitBranches`) that every native pipeline runs as its last mid pass before selection: x86-64 and
AArch64 in `compileMid` after the bounds checks, RV32 at the end of `prepareRv32` (so apps/wasm's RV32 legalization
engine, which shares that function, interprets the split IR). Earlier, right after legalize-mid, would hand the
vectorizer and the unroller loop headers in two blocks. The option `splitBranches` (default: `opt`) turns it off for
comparisons. The rules, for a branch whose condition has no other use:

- `br (and c1 c2) T F` → `br c1 B F`, `B: br c2 T F`;
- `br (or c1 c2) T F` → `br c1 T B`, `B: br c2 T F`;
- `br (select a b c) T F`, where a and b are conditions: `br c A B`, `A: br a T F`, `B: br b T F`; an arm that is a
  constant (any) is its target directly, and a target left without predecessors is removed (Wasm's `select.0` spec
  module branches on `select 2 3 x`);
- `br (eqz x) T F`, where x is one of the three: `br x F T` (built): Wasm's `while (a && b)` exits on the `eqz`, and
  apps/wasm runs no simplify that would remove it;
- applied again to the new branches, so chains and nested combinations split fully.

c2 is evaluated in B. That is safe because only conditions move: c2, and the combinations and compares under it that
nothing else reads, move from the branch's block into B; their operands are already computed where they are, and a
compare neither traps nor has an effect. A condition defined in another block stays there (the selectors redo it). The
rule applies only when c1 and c2 are 0 or 1 (an `and` of other values is not a logical and): compares, `i32.eqz`,
`i64.eqz`, `ref.is_null`, the overflow predicates, the constants 0 and 1, or such combinations of them. T's and F's
edge arguments are copied to each new edge. A branch with a hint (nothing sets one today) is left as it is.

B is a new block. A branch that was hot keeps its weight: B is not cold; a cold branch's B is cold. Layout puts B right
after its predecessor.

*As built* (step 5 of `log/03-track-b-diary.md`, laptop counts): in nbody's profiled program the split leaves 7 518 of
8 674 branches on a single-use compare of their own block (5 461 of 7 537 before), x86-64's setcc go from 2 485 to 671
and its instructions from 109 925 to 105 141, AArch64's cset from 2 483 to 677.

**AArch64's redo:** `a64/select.ts`'s `br` takes x86-64's rule (a compare redone at the branch when its value has
other uses or comes from another block): setcc, setcci and settst (x86-64's REDO without `ovf`, which AArch64
expands); float compares are redone on neither target.

Wasm keeps the combined form (`br_if` on an `and` is shorter there, and the engine selects).

### 6.3 Alternatives considered

| alternative | why not |
|---|---|
| a `setcc`-free selector rule that emits `cmp; jcc; cmp; jcc` for an `and` | the same effect inside each selector, twice; splitting in mid once is shared and keeps the selectors simple |
| split in mid's optimizer for every target | the Wasm emitter would emit more blocks; the split is a native code-generation choice |
| keep the combined form when the condition is unpredictable (LLVM asks the target whether jumps are expensive) | no target here has expensive jumps; measure first |

### 6.4 Tests

- packages/backend: per rule, a mid function that branches on each form; run on the interpreter and natively on
  x86-64 (AArch64 in the gate) over all truth combinations, with edge arguments on both sides.
- The selection result checked: no `setcc` feeding a `brt` for these forms (a test on the selected machine IR).
- The spec and C suites through the gate (§8).

### 6.5 Expected effect

*Estimate:* nbody ours-pgo natively closer to its Wasm build (13.5 → 8–10× node on uu); every native program with
`&&`/`||` conditions, and the IC code itself (its tests are `and`s of compares), a few percent.

## 7. `Number.prototype.toFixed`

**It exists.** CTK-JS-016 added it in 3eab16e ("CTK-JS-016 P1: Number.prototype.toFixed in compiled code; react-ssr
joins the real programs"):

- `NumberPrototypeToFixed` (`runtime/builtins.rtq:561-577`): `thisNumberValue`, `ToIntegerOrInfinity` of the digits,
  the RangeError outside [0, 100] before the receiver's NaN test (the spec's order), NaN, ±Infinity and |x| ≥ 10^21 as
  `Number::toString`, the sign kept for a negative number that rounds to zero.
- `Float64ToFixed` (`runtime/conversions.rtq:1280-1368`): the double's exact decimal value, rounded at f digits with
  ties up, as the spec says.
- The method in the image (`src/builtins.ts:308`), the corpus program `corpus/tofixed.js` in the whole-program list
  (`test/whole-helpers.ts:40`), and toFixed strings in `test/conversions.test.ts:228`'s seeded round trips.

CTK-JS-015's PR said it was missing because its branch did not contain it: `git merge-base --is-ancestor 3eab16e
1c44267` (CTK-JS-015's head before it merged main) is false. On this branch, `npm run js -- run
corpus/tofixed.listing --whole --check` prints "same output as node" on Wasm and natively (diary step 2). The corpus
covers f = 0…20 over 43 values (ties, 1.005, 5e-324, 2^70, 1e21, −0, −0.0001, NaN, ±Infinity), f = 100, the argument
conversions and the three RangeErrors.

**D11. Nothing to build.** `Number.prototype.toPrecision` and `toExponential` are missing (Number.prototype has
`toString`, `toFixed`, `valueOf`); no program has needed them, and the user did not ask for them. They follow when a
rung or a program does.

## 8. Build tracks

Three tracks, each in its own worktree from origin/main, built in parallel. Each phase ends with its tier-0 tests and a
commit. Gate use follows AGENTS.md and the user's 2026-12-10 rule (minimal testing while building): `npm run gate --
test --base <start>` only where a phase says so, one checkpoint at the end, then the coordinator's verdict.

### Track A — shared compiler code: the root stack and division (packages/mid, packages/backend, apps/js runtime)

| phase | what | tests (tier 0) |
|---|---|---|
| A0 | React's compile-time table on uu before (`tools/bench-js/uu.sh LABEL compile-time --rungs react --programs …`) and the C and JS benchmarks before | — |
| A1 | D1: no zero stores; gc.rtq fills above the top; the verifier's root-stack rule | gcroots-precise; apps/js gc and verify tests; stress corpus with `--gc-interval 1 --verify-heap`; React's rung natively |
| A2 | D2, if A1's uu compile table leaves allocate's slope on React above 1.3 (Q1) | as A1 |
| A3 | D8: `i64.mulh_u`/`i64.mulh_s` in mid, the interpreter, x86-64, AArch64, Wasm, RV32 | the op tests per backend |
| A4 | D9: the division rule in simplify; rtq's `Div10`/`UMulHigh64` replaced | the property test; apps/js conversions; a C corpus subset locally |
| A5 | timing after on uu and bling (C benchmarks, JS kernels and programs, React's compile table), the checkpoint, diary | — |

**Reaches:** packages/mid and packages/backend, so every compiler: the plan's `checkpoint` selects (as for PR #60, 46
suites) the toolkit, mid and backend tests, spec/native and spec/native-checked, the C corpora (c-testsuite,
torture, libc-test), the bench suites, apps/js's tests, ladder/js, stress/js-gc, bench-js and bench-js-programs, and
the real-world C suites (doom, lua, sqlite, zstd), on x86-64 and AArch64. The final verdict is `pr`, not a narrowed
checkpoint. The RV32 emulator runs only if the user asks (`--engines`), though D8 adds an RV32 lowering: Q6.

### Track B — native branches (packages/backend)

| phase | what | tests (tier 0) |
|---|---|---|
| B0 | nbody, mandel and the C benchmarks' native timing before on uu and bling | — |
| B1 | D10: the split pass in `backend/src/common`, in the x86-64, AArch64 and RV32 pipelines | the rule tests on the interpreter and natively; backend tests |
| B2 | AArch64's compare redo | a64 selection tests |
| B3 | timing after, the checkpoint, diary | — |

**Reaches:** packages/backend: the same native suites as track A, minus nothing (the backends are shared by every
compiler, the real-world C suites included). Final verdict `pr`.

### Track C — apps/js: calls, inlining, allocation sinking (apps/js only)

| phase | what | tests (tier 0) |
|---|---|---|
| C0 | sched, props, closures and the programs before, on uu and bling (CTK-JS-008's protocol) | — |
| C1 | D5 | ics tests; profiled corpus; React's rung size |
| C2 | D3: `callTargets`, `call_targets` lowering, the local fallback; `check_closure` removed | `polycalls.js` on three engines, profiles right and wrong; profile tests |
| C3 | D4: tjs inlining of hot calls (bytecode limits, whole-function copy, per-copy IC entries) | `polycalls.js`, the whole-program list with profiles; `--bail all`; react-ssr's and acorn-parse's profiled sizes and compile time |
| C4 | D6: `construct_targets` | `virtual.js`'s construct cases; corpus classes and closures |
| C5 | D7: virtual objects, `MaterializeObject` | `virtual.js` on every mode; allocation count on props |
| C6 | timing after on uu and bling, the narrowed checkpoint on x86-64 and AArch64, GitHub Actions, diary | — |

**Reaches:** apps/js only (whole.ts, tjs.ts, narrow.ts, numbers.ts, speculate.ts, ics.ts, profile.ts, runtime
ics.rtq/js.rtq, corpus, tests). The final verdict is the narrowed checkpoint (`npm run gate -- plan checkpoint --base
origin/main`, then `checkpoint --suites <reached>`): as for PR #61, test/apps/js, both typechecks, ladder/js,
bench-js, bench-js-programs and stress/js-gc. The real-world C suites are not reached, unless C touches mid (§9, Q4).

### Overlap between tracks

- **A and B** both edit `packages/backend/src/x64/select.ts` and `a64/select.ts`: A adds the `mulh` ops' selection, B
  changes `br`. These are different functions of the same files; whichever lands second rebases.
- **A and C** both edit apps/js: A changes `runtime/gc.rtq`, `runtime/conversions.rtq` and the verifier; C changes the
  compiler (`src/`) and `runtime/ics.rtq`/`js.rtq`. No shared file except the corpus coverage counts
  (`test/generic.ts`, if C adds corpus programs) and `apps/js/README.md`.
- **B and C:** none.
- **The timing baseline:** all three time on uu; each track's "before" is origin/main at its start, and each "after"
  is that track's branch alone. The coordinator's integrate run measures them together.

## 9. Risks and questions

Recommendations are the decisions unless the user says otherwise. **(user)** marks the questions that are the user's.

| | question or risk | recommendation |
|---|---|---|
| Q1 | D2 (one save per root per path) is a second dataflow in the root pass. Build it unconditionally? | only if A1's uu compile table leaves React's allocate slope above 1.3 (§2.2) |
| Q2 | D1 lets stale root words keep dead objects alive until overwritten or the next collection after the frame returns. Acceptable? | yes: unobservable in JavaScript without WeakRef, which the runtime does not have; the collector's per-collection fill bounds it |
| Q3 | The IC entries' own code (about 90 hot values per entry, a run-time decoded handler) remains the largest part of sched's and props' remaining cost after D3–D7. Should this ticket compile entries with constants (CTK-JS-007 D4 narrowed)? | no: measure after C5; D4's trade-off (entries learned at run time, no compile-time maps) is a ticket of its own |
| Q4 | Inlining in tjs makes mid's HOT_CALL hint and `maxHotCallee` unused by apps/js. Remove them from packages/mid? | not in track C (it would bring the real-world C suites into C's gate); track A removes them in its last phase if C has landed and nothing else sets HOT_CALL |
| Q5 | D7 uses the whole-function rule: an object that escapes on one path and is used virtually after a merge stays real everywhere. Partial escape analysis instead? | not now; count in C5 how many allocations the rule leaves real in the programs |
| Q6 **(user)** | D8 adds an RV32 lowering of `i64.mulh_u`/`i64.mulh_s`. The standing rule runs the RV32 emulator only when the user asks. Run it for track A's checkpoint? | yes, once, for track A's checkpoint (`--engines` with rv32emu), because only that engine runs the new lowering |
| Q7 **(user)** | Inlining (D4) grows profiled programs. The user's Q4 in CTK-JS-016 cared about compile time. Accept a bounded growth of profiled real programs (react-ssr, acorn-parse: compile time and `.so` reported, not gated) for sched's and props' gains? | yes, with V8's limits (460 / 920 bytes); track C reports the growth and its compile time per program |
| R1 | **Virtual objects and the prototype chain**: an addition that should have hit a setter, or a frozen property, silently becomes an own field. | the addition guard (§4.2) is the IC's own condition (transition entry valid at the current epoch); `virtual.js` installs a setter and freezes after training |
| R2 | **Bailouts with virtual objects**: a resume block expects the real object. | materialization on the bailout edge; `--bail all` over `virtual.js` and the profiled corpus |
| R3 | **Division magic numbers**: an off-by-one in the 65-bit case or the signed correction gives wrong results for few operands. | the property test covers each divisor's boundary operands on the interpreter and natively; the C suites |
| R4 | **Branch splitting changes block layout** in every native program (more blocks): a regression for unpredictable `&&` conditions. | measure on the C benchmarks and kernels; if one regresses, keep the combined form for conditions in loops whose compares are on loaded data (a finding first, not a design change up front) |
| R5 | **D1's fill per collection**: semver-many collects 6 067 times per run (PR #60); a whole program's root stack is 1 MiB, not 64 KiB, so a fill to the end would write 6 GB. | (corrected twice in Track A's build, §2.2) first a fill to `root_limit` as a high-water mark; then, measured, no fill at all: each reservation zeroes its own words at entry |

## 10. Compatibility breaks

The user allows any break that makes the design cleaner (2026-12-10). Each build records its breaks here as built.

- **mid, gcroots (track A):** the precise mode zeroes a reservation's words once at the function's entry instead of
  storing zeros before every collecting call, and each root has one home word for the function (D2), so word k no
  longer holds "the call's k-th root". `rootStack` is unchanged (`overflow` still does not return). The intermediate
  high-water-mark version (9b1f79f: `overflow(top)` returning, the collector clearing above the top) was replaced
  before the pull request; nothing of it remains.
- **mid ops (track A):** `i64.mulh_u`, `i64.mulh_s` added; every backend, the interpreter and `serial.ts` know them.
- **rtq (track A):** `Div10` and `UMulHigh64` go; `/` by a constant and an extern `MulHigh64` replace them.
- **backend (track B):** native pipelines split combined branch conditions (`splitBranches`, a new CompileOptions and
  RV32 PrepareOptions field, default on with `opt`); the machine IR of every native program changes (correctness gated,
  not bytes); compileMid's `times` gains a `branches` stage; AArch64 redoes an integer compare at a branch in another
  block or beside other uses, as x86-64 does.
- **tjs (track C), as built:** `check_closure` goes; dispatch is `closure_is` (a bit) per target with `call_direct`
  arms and a `call_js` fallback guarded by `untag_int32`/`untag_float64`/`untag_bit` (new). `call_direct` gains `hot`
  and `resume` attributes. New ops: `new_receiver`, `construct_result`, `addition_guard`, and the terminator `deopt`.
  `narrow.ts`'s `callTarget` becomes `callTargets` (up to four) and `hotCall` accepts constructions;
  `NumberTypes.guardedCallees` maps a call to its targets; `WholeSpeculation` gains `inlined` and `virtual`. apps/js
  no longer sets mid's HOT_CALL. With a profile, every function without an exception handler computes liveness and has
  a speculative region. The profile format does not change.
- **runtime (track C):** `CheckAddition` (ics.rtq) is new.
- **compileWhole (track C):** `WholeOptions.tierUpOnEntry` (set for Wasm) makes a profiled compile engine-specific;
  tools/bench-js compiles a profiled program once for native and once for Wasm, and the CLI's `run --whole` sets it
  for `--engine wasm`. corpus coverage counts move with polycalls.js and virtual.js (498/103/152).
- **inline caches (track C):** inlined copies of a site get their own vector entries (`icAt` per copy); `accessPlan`
  gives own-field sites the holder kind only for dictionary-mode receivers (D5).

## 11. References

- Evidence: `scripts/01-miss-path-anatomy.ts` (→ `sources/01-miss-path-anatomy-react.txt`),
  `scripts/02-no-zero-stores.patch` (→ `sources/compile-time/ct-base.md`, `ct-nozeros.md`), `scripts/03-hot-calls.ts`
  (→ `sources/03-hot-calls-sched-props.txt`), `scripts/04-branch-and-division-counts.ts` (→
  `sources/04-nbody-profile.txt`); the diary.
- Tickets: CTK-JS-015 design-doc/01 (§2, §3.7, §10, §12) and log/02-build-diary.md (steps 6, 12–14); CTK-JS-016
  design-doc/01 (§5, §6, §8 Q4/Q5); CTK-JS-007 design-doc/01 (§4 principles, §5.6 accessPlan, D4, §10); CTK-JS-014 (the
  guarded code and its generic region); CTK-JS-005 (the collector); PR #60 and PR #61 bodies.
- V8 12.4.254.21 `flag-definitions.h:1171-1187` (local copy in `~/.cache/ctk-js/v8-12.4.254.21/`).
- T. Granlund, P. Montgomery, "Division by Invariant Integers using Multiplication", PLDI 1994; H. Warren, *Hacker's
  Delight*, 2nd ed., ch. 10.
- J.-D. Choi et al., "Escape Analysis for Java", OOPSLA 1999; L. Stadler, T. Würthinger, H. Mössenböck, "Partial
  Escape Analysis and Scalar Replacement for Java", CGO 2014.
