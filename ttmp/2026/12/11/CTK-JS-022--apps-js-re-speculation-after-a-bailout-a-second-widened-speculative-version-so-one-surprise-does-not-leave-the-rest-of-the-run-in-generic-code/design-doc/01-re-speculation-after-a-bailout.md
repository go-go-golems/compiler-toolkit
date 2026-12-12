---
Title: Re-speculation after a bailout
Ticket: CTK-JS-022
Status: active
Topics:
    - compiler
    - js
    - speculation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/corpus/respeculate.js
      Note: props's and gcd's overflows after a shorter training run
    - Path: repo://apps/js/src/narrow.ts
      Note: widenInt32, the second version's narrowing
    - Path: repo://apps/js/src/profile.ts
      Note: BailoutCount.version
    - Path: repo://apps/js/src/whole.ts
      Note: osrLoops, OSR_TRIPS, wholeFunction's OSR versions, osrCall, resumeState, Access.widened
    - Path: repo://apps/js/test/respeculate.test.ts
      Note: the focused test
    - Path: repo://tools/bench-js/js.ts
      Note: ours-pgo-no-osr, the A/B build
    - Path: repo://ttmp/2026/12/11/CTK-JS-022--apps-js-re-speculation-after-a-bailout-a-second-widened-speculative-version-so-one-surprise-does-not-leave-the-rest-of-the-run-in-generic-code/scripts/01-bailout-census.ts
      Note: the bailout census
ExternalSources: []
Summary: 'A bailout in a long loop resumes, at the next loop header, in a second speculative version of the function compiled ahead of time with its int32 speculations widened to numbers and its slow paths given generic arms: V8''s deoptimize-and-OSR-reoptimize, ahead of time, bounded at two versions.'
LastUpdated: 2026-12-11T21:23:08.608680092-05:00
WhatFor: ""
WhenToUse: ""
---

# Re-speculation after a bailout

apps/js compiles a JavaScript program ahead of time. With a profile from a training run it speculates: a value the
training run saw only as a small integer is computed as an int32, an object whose map the run saw is read at a constant
offset, and each such assumption has a *guard* that checks it. When a guard fails, the function *bails out*: it jumps to
a *resume block* that converts the values live at that point and continues in the function's *generic region*, a copy
of the function compiled from the static types alone (CTK-JS-012 §5.9). The generic region is correct for every input,
and slow. Nothing ever brings the invocation back: CTK-JS-018's Q3 made this a rule ("speculative code never rejoins
after a generic call"), so that load elimination can trust every fact in the speculative region.

That rule costs little when invocations are short, because the next invocation starts speculative again. It costs a
great deal when one invocation runs for most of the program. This document measures that cost, shows what V8 does in the
same situation, weighs the ways an ahead-of-time compiler can do the same, and specifies the one built here: a bailout in
a long-running loop goes on, at the loop's next iteration, in a second speculative version of the function whose int32
assumptions are widened to numbers.

## 1. The problem, measured

### 1.1 props

`apps/js/bench/props.js` runs one loop in one invocation of `run`:

```js
for (let i = 0; i < n; i++) {
  const a = make(i);
  const b = new Point(i & 15, i & 31);
  t = (t + step(acc, a) + step(acc, b) + sumX(a) + sumX(b) + a.z) | 0;
}
```

The training run (n = 20,000) saw every partial sum of the accumulator chain as a Smi, so the compiled `run` adds int32s
with an overflow guard on each add. At the timed size (n = 40,000,000) the first add, `t + step(acc, a)` (bytecode
offset 67), leaves int32 at iteration 4,660,587. Its guard fails, `run` bails out, and the remaining 35.3 million
iterations, 88 % of the run, execute `run`'s generic region. CTK-JS-018's Track 2 counted the two regions: 716
instructions per iteration in the speculative loop, 2,156.8 in the generic one. So props executes 0.26 of its old
instructions while it is speculative yet runs at only 0.74 of its old time, and on uu it is 11.9× node's time against
2.6× on instruction counts.

The overflow is not a change of regime. `scripts/02-props-overflows.js` replays the chain in node and records, per add,
the first iteration that leaves int32 and how many do:

```
{"first":{"@79":932725,"@90":932725,"@101":932725,"@109":932725,"@67":4660587},
 "count":{"@79":18,"@90":21,"@101":21,"@109":21,"@67":7}, …}
```

The add at @67 leaves int32 seven times in 40 million iterations; `| 0` brings `t` back to an int32 at once. One rare
event sends the rest of the run to generic code.

### 1.2 How many workloads bail out, and where

The bench harness does not count bailouts, but the compiler can: `compileWhole({ countBailouts: true })` gives every
bailout state a counter that the program prints at exit (S7). `scripts/01-bailout-census.ts` builds every workload as
tools/bench-js builds `ours-pgo` (trained at its training size, never the timed one), with the counters, and runs it
natively at its timed size (sources/01-bailout-census-main.txt). Every workload printed node's output. The sites that
failed fall into three kinds:

| kind | workloads (site, guard, failures) | cost |
|---|---|---|
| **A long invocation meets one surprise.** The loop goes on generically. | props (`run@67 checked_int32_add` x1); gcd (`run@36 checked_int32_mul` x1: `i * 104729` leaves int32 at i = 20,506, training stops at 10,000, so 99 % of `run`'s iterations are generic); navier-stokes's loop functions (`addFields@17 keyed_load` x87, `project@159 keyed_store` x60, `lin_solve@46` x1) | the rest of the invocation: most of the run |
| **A short function bails out on every invocation.** | acorn-parse (6,224,166 bailouts at 179 sites, most `check_maps` at offset 0 of `pp.*` methods: `pp.fullCharCodeAtPos` x1,324,832, `pp$9.eat` x861,544); cookie-many (800,000: `parseCookie@173 keyed_store`, `stringifySetCookie@187 check_maps`, x400,000 each); react-ssr (571,605: `pushStartGenericElement@66 keyed_load` x291,000, `string_add` sites x40,000); semver-many (234,034, `SemVer.format@7 string_add` x195,780); deltablue (203,007: `ScaleConstraint.markInputs@8 named_load` x101,000, `addToGraph@8` x100,000, sites the training run never reached); crypto (163, `check_maps`); picomatch-many (36,961); navier-stokes (`Field.setVelocity@28 keyed_store` x576, `setDensity` x576) | per invocation: its speculative prefix wasted, its rest generic |
| **Once, at the end.** | almost every kernel (`deopt x1` in the program's top level at `console.log`, `string_add x1` formatting the result); splay, richards | none |

The first kind is the subject of the ticket: two kernels (props, gcd) and the loop functions of one program
(navier-stokes). The second is far larger than expected: every real program but richards and splay bails out tens of
thousands to millions of times, in short functions, mostly at map checks (`check_maps`) and keyed accesses whose
training input did not show the timed input's maps or bounds. It needs a different mechanism, re-speculation at the next
*invocation* (§5.5), and is the next ticket's subject; the third kind costs nothing.

## 2. What V8 does on props

V8 compiles `run` by on-stack replacement (OSR): `run` is invoked once, so TurboFan compiles a version entered at the
loop header from the running interpreter frame. Traced at the bench size (`node --trace-opt --trace-deopt
tools/bench-js/js/node-run.cjs props-40m.js`, node v22.23.5, V8 12.4; sources/02-v8-props-40m-trace-opt-deopt.txt):

```
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, mode: ConcurrencyMode::kConcurrent]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 4, bytecode offset 79, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 5, bytecode offset 67, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[completed optimizing … <JSFunction run …> (target TURBOFAN) OSR]
```

The sequence is: optimize; an add overflows (@79, at iteration 932,725 in V8's run, whose order of adds differs from
ours); deoptimize to the interpreter, whose execution updates the add's feedback from SignedSmall to Number; the loop's
back-edge counter triggers OSR again; a new version is compiled with the new feedback; the next add (@67) overflows;
the same again. The representation each version chose, from `--print-opt-code` of `run` (sources/v8/):

| optimization | double adds (`addsd`) | int32 overflow branches (`jo`) | truncations (`cvttsd2si`) |
|---|---:|---:|---:|
| id 4, first | 0 | 10 | 0 |
| id 5, after the deopt at @79 | 6 | 6 | 2 |
| id 6, after the deopt at @67 | 9 | 4 | 2 |

V8 ends with the accumulator chain in float64 and `| 0` as a truncation of a double; the four overflow checks left
are the inlined `step`'s field sums and `i++`. Three things make this work, and an ahead-of-time compiler has to find
a substitute for each:

1. **Deoptimization keeps the frame.** The interpreter continues the same invocation exactly where the guard failed.
   Ours does the same: the generic region is our interpreter.
2. **Feedback changes.** The add's feedback widens from SignedSmall to Number. We cannot recompile, so the widened
   assumptions must be chosen when we compile.
3. **OSR re-enters optimized code in the same invocation,** at a loop header, from the generic frame's values. We
   have no run-time code installation (roadmap step 11), so the version entered must exist already.

## 3. The designs weighed

| design | what it does | props | cost | verdict |
|---|---|---|---|---|
| **(a) a second version entered at the resume point** | a bailout resumes in v2, a copy compiled with widened assumptions, instead of the generic region | slow: see below | one copy per speculated function | rejected in this form |
| **(a′) a second version entered at the next loop header (OSR)** | the generic region runs to the end of the iteration; at the loop header it calls `f#osr`, a function compiled with widened assumptions whose entry is that header | fast: v2 is an ordinary function, every pass applies | one copy per long-running loop | **chosen** |
| (b) wider speculation chosen at compile time | the profile's near-limit values or loop-carried accumulators speculated as numbers from the start | fast where the heuristic fires | none | rejected: a heuristic, and v1 slower everywhere it fires |
| (c) recompile at run time | V8's own route | V8's | a run-time code installer (roadmap step 11) | out of scope; the long-term route |
| (d) (a′) + (b) | both | | | (b)'s heuristic is not needed once (a′) exists |
| (e) re-enter v1 at the loop header | the generic region jumps back into v1's loop | | no copy | rejected: unsound with the passes (below) |

**Why not (a) at the resume point.** The passes that make speculative code fast after translation (inline.ts,
virtual.ts, access.ts, maps.ts, retype.ts) all take a function's speculative region to be *the blocks its entry
reaches by edges*. A resume block is reached through a bailout state, not an edge, so anything after it is outside
that region: a v2 entered there would get no inlining, no virtual objects, no split accesses and no load elimination.
For props that is most of the difference between 716 and 2,157 instructions per iteration (five calls and two
allocations per iteration that v1 inlines and removes). To get them, the passes would have to accept a region entered
in the middle with no facts, a change across R1, R2 and R5 that CTK-JS-021 is working in.

**Why not (e), re-entering v1.** Values computed before the loop and used in it (`acc` in props) are SSA values of v1's
preheader. The generic region does not dominate the header, so it cannot pass them in; they would have to become
header parameters. Worse, v1's facts at the header (a map checked before the loop, hoisted checks, an object made
virtual) were proved on v1's own entering edge; a new predecessor from the generic region would have to re-establish
every one of them, or R2 would lose them all (a join with a cold predecessor that made a generic call has an empty
state).

**Why (a′).** If the second version is a *separate function* whose entry block is the loop header, then for every
pass it is an ordinary function: its speculative region is what its entry reaches by edges, its loop has an entering
edge from its own entry (so R2c hoists checks to it as usual), objects allocated in its loop can be virtual, its hot
calls are inlined. Values from before the loop arrive as parameters, real objects with no facts, which is what R2
assumes of any parameter. This is V8's structure: an OSR code object is a compilation of the function from the loop
header. What we cannot do is choose its assumptions after the fact, so we choose them before.

**Why not (b).** A heuristic that speculates numbers where a value might grow makes v1 slower in every loop where it
fires, including the many that never overflow; and it fires only where its pattern matches. With (a′), v1 keeps
the int32 speculation that pays until it fails, and pays only one generic iteration when it does.

## 4. The design

### 4.1 Overview

```mermaid
flowchart LR
  E["run entry"] --> V1["v1: speculative loop<br/>(int32 adds, guards)"]
  V1 -->|"guard fails"| R["resume block"]
  R --> G["generic region:<br/>rest of this iteration"]
  G -->|"edge to the loop header"| O["call run#osr1(closure, receiver,<br/>params, header values)"]
  O --> V2["v2: run#osr1, entered at the header<br/>(numbers, generic arms)"]
  V2 -->|"returns run's result"| RET["run returns it"]
  V2 -->|"a v2 guard fails"| G2["v2's own generic region<br/>(no third version)"]
```

For each long-running loop of a speculated function f (§4.4), the compiler makes one more tjs function, `f#osr<k>`,
the *OSR version* of that loop. In f's generic region, every edge to that loop's header becomes a call of `f#osr<k>`
with the values the generic header would have received, and f returns what it returns. An invocation therefore runs
at most: v1 up to a guard; the generic region to the next arrival at a loop header; v2 to the end. Within v2 a guard
that fails goes to v2's own generic region, whose edges to the header are ordinary jumps: there is no third version.
Versions are bounded at two.

### 4.2 The OSR version's entry

`f#osr<k>` is compiled from f's ign by the same translation as f (whole.ts `wholeFunction`), with three differences:

- **Its parameters** are `(closure, receiver, f's declared parameters, the header's values)`. The header's values are
  what the generic region's block for the header takes, `[...H.params, ...liveIn(H)]` at the static types'
  representations; the declared parameters are f's at its signature's representations, the receiver already
  converted (`ConvertReceiver`). It is a direct function (`meta.direct`), called only by `call_direct`.
- **Its blocks** are the ign blocks reachable from H. Its entry block converts each incoming value from the static
  type's representation to the widened types' one: a conversion to a narrower representation (tagged → int32,
  float64 → int32, tagged → float64, tagged → bit) is a guard whose bailout state takes the incoming values unchanged
  and resumes in the OSR version's generic region at H; a wider one is a plain conversion. Constants defined before H
  and used after it are made again in the entry block. The entry block then jumps to H.
- **Its speculation** is f's, widened (§4.3).

Its generic region is built as f's is, from the resume points of its guards. Since it never calls an OSR version
itself, the bound in §4.1 holds.

The exactness argument is short. The generic region holds every value of the invocation at its exact JavaScript value
(an int32 for an int32 type, a double for a number, a tagged value otherwise). The call passes those values; the entry
either converts them losslessly or checks that the narrower representation holds them exactly
(`checked_float64_to_int32` fails for −0, NaN and non-integers, `untag_int32` for anything but a Smi) and otherwise
resumes generically with the values as passed. From H on, `f#osr<k>` is a translation of the same ign with the same
semantics as f's own. Its result is f's result at f's result representation, and an exception it throws propagates
through f, which has no handler (a function with one is never speculated).

### 4.3 What the second version widens

The OSR version's types are T2: the profile's narrowing with every int32 speculation widened to a number
(narrow.ts `widenInt32`). An arithmetic value narrowed from `number` to `int32` is not narrowed at all (its static type,
a double, needs no guard); a value narrowed from `any` to `int32` (a field, a call's result) is narrowed to `number`
(`untag_float64`, which accepts Smis and HeapNumbers). This is the transition V8's feedback makes, SignedSmall →
Number, applied to every site at once, because we do not know which one will fail. Everything else the profile gives
is kept: number narrowings, call targets (D3), hot calls (inlined), constructions (D6), maps (R1).

The OSR version also has no §4.6 slow-path bailouts (CTK-JS-018): its keyed accesses whose training saw no
out-of-bounds index, its named accesses training never reached, its own-data loads, its `string_add`,
`char_code_at`, `known_call` and `global_load` slow paths, its call dispatch's fallback (D3) and its method dispatch
(R3) take the generic path where v1 bails out. These are the paths each site already has when S7 records it as failed;
the OSR version behaves as if every such site had failed once. Load elimination sees them as calls (kill-all), which is
correct and costs only v2. Map checks from profiled receivers (R1), addition guards (D7) and D6's construction fallback
keep bailing out: they protect facts the passes rely on.

### 4.4 Which loops get one

A loop gets an OSR version when its function is speculated (a profile, no exception handler), it has no `arguments`
object or rest parameters (`meta.argv`: they read the caller's argument area), the build is not for an engine that
tiers up only on entry (V8's Wasm has no OSR: a function entered once would stay at Liftoff), and the training run took
at least `OSR_TRIPS` = 1,000 back edges per invocation of the function. That condition selects the loops in which
one invocation can run for a long time, which are the only ones where the cliff is large; it is V8's OSR trigger
(back edges within one invocation), read from the profile.

A header qualifies only if every value live into it is defined in a block it does not reach. The OSR version contains
every block the header reaches, enclosing loops included; a value an enclosing loop defines and the inner loop uses
would then have two definitions in the version (the parameter it came in as, and the enclosing loop's next iteration)
with no join between them, since in f's ign the enclosing loop's definition dominates the inner loop and needs none.
So outermost loops qualify, and inner loops whose values all come from before the outermost loop; for the others, a
bailout in the inner loop runs generically until the generic region reaches a qualifying header (the enclosing loop's).
Building the join (the values as extra header parameters, the version's SSA repaired) would lift the restriction; no
measured workload needs it yet.

### 4.5 S7

A guard of an OSR version has the same site as v1's guard of the same op (`<key>@<offset>`), so a compiled run's
counts teach the next compile about the op whichever version failed. The counter records the version too
(`GuardSite.version`, `BailoutCount.version`: 2 for an OSR version's guard), so the census can tell "v1 failed and v2
took over" from "v2 failed as well".

### 4.6 What it costs, and what it does not do

- **Code size:** one copy of the rest of f from H per selected loop. React's `.so` is measured (§7).
- **Compile time:** one more number typing of the program (T2), and the copies.
- **Per invocation:** nothing in v1. The call to the OSR version happens once per invocation that bailed out.
- **Not done:** re-speculation at the next invocation, kind 2 of §1.2 (§5.5).

### 4.7 Deoptimization semantics

A bailout must leave the program in exactly the state the unoptimized semantics would have reached, and the OSR
versions add two new transitions to check: generic region → OSR version, and OSR version → its own generic region.
Each transition carries the same set of values, the ones live at an ign program point, and the argument for each is
about representations.

- **Into the generic region (unchanged).** A bailout state (`bailout_state`) lists the ign values live before the
  failing op (`ignLiveness(f).before(blk, i)`), plus the op's own value when the guard follows the op. Its resume block
  converts each from the speculative region's representation to the static types' (`conv(x, repOf(T0.of(x)))`):
  int32 → float64 and anything → tagged are exact, so nothing is lost. A guard that fails never ran the op that would
  have produced a wrong value: `checked_int32_add` bails out *before* the add, with its operands; the generic region then
  computes the add as a double, which is the JavaScript result.
- **Generic region → OSR version.** At an edge to a qualifying header the generic region holds exactly what its block
  for the header would take, `genericVals(H, 0) = [...H.params, ...liveIn(H)]`, at T0's representations. `osrCall`
  passes them unchanged, after `(closure, receiver, f's declared parameters)` at f's signature. The receiver passed is
  the converted one (`ConvertReceiver` already ran in f), so the version does not convert again.
- **The OSR version's entry.** For each value, if T2's representation equals T0's, the value is used as it is; if it is
  wider (int32 → float64, anything → tagged), the conversion is exact; if it is narrower, the conversion is a guard:
  `checked_float64_to_int32` (fails for a non-integer, for −0, for NaN, and outside [−2^31, 2^31)), `untag_int32` (fails
  for anything but a Smi), `untag_float64` (fails for anything but a Smi or a HeapNumber), `untag_bit` (fails for
  anything but a boolean). A failed entry guard resumes in the version's generic region at H with the values exactly
  as passed, so the version's generic region starts where f's would have continued.
- **Inside the OSR version.** The version is a translation of the same ign from H, so every guard in it has the same
  semantics as in v1, and its bailout states resume in its own generic region. With T2, no arithmetic value is an int32
  that could overflow unless its static type is already int32 (a `| 0`, a `&`): an add of two int32s whose result is
  a `number` is a `float64_add`, exact for every pair of int32s.
- **Returns and exceptions.** The version returns f's result at f's result representation, which f's `osrCall` block
  returns. An exception thrown in the version propagates through the `call_direct` (its lowering tests the exception
  root or the pending exception) to f's caller, as it would from f's own code: f has no handler (§4.4).
- **Inlined copies.** A hot callee inlined into the version brings its own speculative and generic regions; a bailout
  inside the copy continues in the version's generic region after the call (inline.ts, unchanged).

What is *not* claimed: the OSR version's guards have the same S7 sites as v1's, so a recompile with counts treats a
version-2 failure like a v1 failure of the same op. That is intended (§4.5).

### 4.8 The design as built: where each part lives

| part | file, symbol |
|---|---|
| which loops get a version (OSR_TRIPS, the header rule) | `apps/js/src/whole.ts` `OSR_TRIPS`, `osrLoops` |
| T2, the widened types | `apps/js/src/narrow.ts` `widenInt32`; `speculateWhole` computes T2 only when some loop qualifies |
| versions translated before their function, the routing map | `whole.ts` `translateAll` (`osrOf`, `versions`) |
| the version's signature, blocks and entry | `whole.ts` `wholeFunction(…, version)`: `entering`, `sigReps`, `reachedFrom`, the `if (header)` block before the translation loop |
| bailout states factored for the entry's guards | `whole.ts` `bailoutState` → `resumeState` |
| the generic region's call | `whole.ts` `osrCall`, used by `edge` |
| generic arms in the version | `whole.ts` `Access.widened`, `slowBails`, `unreached`, `methodCall`, R1e's `inBounds`, D3's fallback |
| option, report, S7 | `WholeOptions.osr`, `WholeProgram.osr`, `GuardSite.version`; `profile.ts` `BailoutCount.version`, `sumBailouts`; `cli.ts` prints `v2` |
| the test | `apps/js/corpus/respeculate.js`, `apps/js/test/respeculate.test.ts`; `test/guarded.ts` GUARDED |
| the A/B build | `tools/bench-js/js.ts` `ours-pgo-no-osr`, `JsBuild.osr`, `buildWorkload`'s compile groups |

One invocation of props's `run` with the bench profile, as built:

```
run (v1)            iterations 0 … 4,660,586 in the speculative loop (220 instructions each)
  checked_int32_add @67 fails at iteration 4,660,587   → resume block → generic_<body>_k (rest of the iteration)
generic region      edge to the loop header           → osr_<header>: call_direct run#osr1(closure, receiver, n,
                                                         the header's parameters and live values, at T0's representations)
run#osr1 (v2)       entry: each value converted to T2's representation (a narrower one by a guard)
                    iterations 4,660,588 … 39,999,999 in v2's loop: the chain in float64, `| 0` a truncation
                    returns t                          → run returns it
```

## 5. Interfaces and compatibility

### 5.1 whole.ts

- `wholeFunction(…, osr?: { header, name })` translates an OSR version; the main version gets `osrOf: Map<Block,
  string>` and routes its generic region's edges to those headers through a block that calls and returns.
- `WholeOptions.osr?: boolean` (default true) and `speculateWhole`'s `osr`: off compiles as before (the A/B of §7).
- `WholeSpeculation.osr`: the OSR versions made, by function.
- `WholeProgram.compiled` lists the program's functions, not their OSR versions.
- `GuardSite.version` (2 for an OSR version's guard).

### 5.2 narrow.ts, profile.ts

- `widenInt32(narrow)`: T2's narrowing.
- `BailoutCount.version?`: kept through merges (`sumBailouts` counts by site, guard and version).

### 5.3 tools/bench-js

- `ours-pgo-no-osr`: `ours-pgo` compiled with `osr: false`, a build named explicitly (not in the default set), for the
  A/B timing in one request.

### 5.4 Compatibility

CTK-JS-018's invariant I5 ("cold code never rejoins the speculative region") is refined, not broken: an invocation
that bails out still never rejoins *its* speculative region; it may enter another function's. Profiles gain an
optional field; older profiles read as before. No option is kept for the old behaviour beyond `osr: false`, which is
also the A/B switch.

### 5.5 Not in this ticket: re-speculation at the next invocation

deltablue's two `ScaleConstraint` sites bail out on each of 200,000 invocations. Within one invocation there is no loop
to re-enter. The same machinery extends to it: an OSR version whose header is f's entry is a whole second version, and
a per-function flag set by f's resume blocks and tested at f's entry would send later invocations there. It costs a load
and a branch on every call of every such function and a copy of each, so it needs its own measurement; S7 (one counted
run, then a recompile) already removes these bailouts today.

## 6. The gate setup, designed up front

Testing is just enough, as the user asked: one focused test, the files touched, one narrowed checkpoint at the end.

**Locally, while building:** `node --conditions=ctk-source --test test/respeculate.test.ts` (native), and
`CTK_JS_GUARDED_PROGRAMS=respeculate` for the three guarded files.

**The focused test** (`apps/js/test/respeculate.test.ts`, corpus `respeculate.js`): props's loop started near the
int32 limit and gcd's product, each leaving int32 after the training run (the same program with a global `training`
defined, which shortens both loops) never did; compiled with `countBailouts`, with and without OSR versions: node's
output natively (Wasm under TK_CHECKS); each loop has an OSR version; v1's overflow guards fail once each and no guard of
an OSR version fails. (A profile of Smis only, as retype.test.ts uses, narrows every call's result to a number, objects
included, so both versions fail at `make(i)` before any overflow: it tests the bailouts, not re-speculation.) `respeculate` also joins `GUARDED`, so guarded-right, -wrong and -bailouts (every guard forced to fail, v2's
included) run it in the apps/js suite.

**The checkpoint.** No suite is added, so there is no ticket gate script. The plan for the files this change touches
(`npm run -s gate -- plan checkpoint --base origin/main --changed apps/js/src/whole.ts,…`, before any code):

```
plan checkpoint on tree f92f02ea7a95 against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: apps/js
  request 1: checkpoint worktree: 13 demands, 13 items, about 284 core-minutes; expected about 20 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/js                            x64        1 item   19.0 min on 4  80614151e30c2ba6?
    required    test/apps/js                            arm64      1 item   19.0 min on 4  00c64235112f684d?
    why: the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break
    required    test/tools/bench-js                     x64        1 item       18 s on 2  9121699d2761fefc?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/js                       x64        1 item       12 s on 1  398507b9db117898?
    required    typecheck/tools/bench-js                x64        1 item       12 s on 1  7517bafad0dd5fdf?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item    5.5 min on 1  b3a82672ddfa2726?
    required    ladder/js                               arm64      1 item    5.5 min on 1  5516c226c66c49ac?
    why: the JS kernels' outputs against node 22's on every JS build (CTK-JS-008); at `test`, apps/js's own tests compile whole programs on every engine
    required    bench-js                                x64        1 item    1.0 min on 2  5e07abb68db92fba?
    required    bench-js                                arm64      1 item    1.0 min on 2  6312d543456f4785?
    why: apps/js's programs under the collector's stress mode (CTK-JS-005) (g.join in 37-suites-js-gc.ts)
    required    stress/js-gc                            x64        1 item    9.0 min on 2  17c6b2fa13476863?
    required    stress/js-gc                            arm64      1 item    9.0 min on 2  5de608fe52d309dc?
    why: the real programs' outputs against node 22's on every JS build (CTK-JS-016) (g.join in 45-bench-js-programs.ts)
    required    bench-js-programs                       x64        1 item   20.0 min on 2  0d9e475c1f1fdecb?
    required    bench-js-programs                       arm64      1 item   20.0 min on 2  09faa81481d92701?
```

(As sent: r4450, one checkpoint. After its failures the user asked for one test run at the end, over all open tickets
merged together, so no second checkpoint of this branch was sent: §8.5.)

The plan reaches no real-world C suite (the change is apps/js and tools/bench-js only) and runs native engines only.
The one verdict, on the final tree, x86-64 and AArch64:

```
npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs
```

`bench-js` and `bench-js-programs` check every default build's output against node at the check sizes, so v2's code is
exercised on every kernel and program whose loops qualify; the census at the timed sizes (§7) checks the outputs there.

## 7. Measurement (the plan)

- **Timing:** one `tools/bench-js/uu.sh` request, `--workloads kernels,programs --builds node,ours-pgo,ours-pgo-no-osr`:
  before (`ours-pgo-no-osr`) and after (`ours-pgo`) in one session on the same CPUs. Reported: props, gcd, the kernel
  and program geometric means of after ÷ before, and each ÷ node.
- **Bailouts:** the census again on the final tree, per workload, v1 and v2 separately.
- **Instructions:** props's `run` per iteration (callgrind, laptop), before → after.
- **Code size:** React's `.so` (react-ssr's profiled native build), with and without OSR versions; the number of OSR
  versions per workload.

## 8. Results

All on this ticket's compiler (80f1fe4 and dc38b2d), before main's PR #78 and #81 were merged in; the laptop's numbers are counts and sizes, not timings.

### 8.1 Bailouts per workload

The census with OSR versions (sources/03-bailout-census-osr.txt) prints node's output for every workload. The bailout
counts are the census before (sources/01-bailout-census-main.txt) site for site, plus one version-2 failure,
`react-ssr #89897747d70c@643 check_maps v2 x1` (a map check, which keeps bailing in a version by §4.3). What changed is
where the invocation goes after a failure. In props (`run@67 x1`) and gcd (`run@36 x1`), and in navier-stokes's
`addFields@17 x87` and `project@159 x60`, v1's failure is followed by no version-2 failure: each of those invocations
finishes its loop in its OSR version.

OSR versions made: one in most kernels' `run` (loop, gcd, collatz, primes, mandel, series, numstr, closures, props,
nbody; strsearch `text` and `run`; sched `Scheduler.schedule`; arrays 7), richards 1, navier-stokes 11, splay 2,
react-ssr 5; none in fib, strbuild, trycatch, deltablue, crypto, acorn-parse, semver-many, picomatch-many, cookie-many.

### 8.2 props, instructions

callgrind, N = 6,000,000 and 7,000,000 (both past the bailout), the difference over one million iterations
(sources/05-props-counts.txt):

| build | instructions per iteration after the bailout |
|---|---:|
| without OSR versions (generic region) | 1,624.1 |
| with OSR versions (run#osr1) | **220.0** |

v1 runs 222 per iteration (CTK-JS-018's integration count), so the second version is as fast as the first. Over the
timed run that is about 58.4 G instructions before and 8.8 G after.

### 8.3 Code size and compile time

React (react-ssr's profiled native build; sources/03-react-build.txt): `.so` 2,720,576 → 2,851,824 bytes (+4.8 %),
compileWhole 6.1 → 9.6 s (one sample each, loaded laptop: the second number typing and five versions).

### 8.4 Time on uu

One timing request, r4464 (`js022-osr-ab`, 3 rounds, AMD Ryzen 9 3950X, CPUs 11 and 15), on commit dc38b2d, before main's
PR #78 and #81 were merged in. `before` is `ours-pgo-no-osr`, `after` is `ours-pgo`; both were timed in the same item, on
the same CPU. Run times, medians, the build's startup subtracted (`scripts/14-timing-compare.py`):

| kernels | node ms | before ms | after ms | after/before | before/node | after/node |
|---|---:|---:|---:|---:|---:|---:|
| arrays | 329.6 | 822.2 | 856.0 | 1.041 | 2.49 | 2.60 |
| closures | 44.9 | 143.4 | 164.0 | 1.144 | 3.20 | 3.66 |
| collatz | 246.0 | 266.2 | 220.6 | 0.829 | 1.08 | 0.90 |
| fib | 338.5 | 192.0 | 192.0 | 1.000 | 0.57 | 0.57 |
| gcd | 543.3 | 338.2 | 323.7 | 0.957 | 0.62 | 0.60 |
| loop | 450.9 | 172.4 | 172.9 | 1.002 | 0.38 | 0.38 |
| mandel | 18.1 | 14.6 | 15.1 | 1.031 | 0.80 | 0.83 |
| nbody | 298.7 | 1742.5 | 1744.9 | 1.001 | 5.83 | 5.84 |
| numstr | 781.6 | 927.1 | 844.2 | 0.911 | 1.19 | 1.08 |
| primes | 1005.4 | 1016.1 | 1017.3 | 1.001 | 1.01 | 1.01 |
| props | 283.2 | 3766.1 | 545.4 | 0.145 | 13.30 | 1.93 |
| sched | 263.1 | 774.0 | 793.8 | 1.026 | 2.94 | 3.02 |
| series | 24.6 | 19.9 | 20.1 | 1.011 | 0.81 | 0.82 |
| strbuild | 90.4 | 393.5 | 393.9 | 1.001 | 4.35 | 4.36 |
| strsearch | 278.3 | 509.7 | 512.8 | 1.006 | 1.83 | 1.84 |
| trycatch | 1751.0 | 40.2 | 41.9 | 1.042 | 0.02 | 0.02 |
| **geomean (16)** | | | | **0.885** | 1.26 | 1.11 |

| programs | node ms | before ms | after ms | after/before | before/node | after/node |
|---|---:|---:|---:|---:|---:|---:|
| acorn-parse | 412.5 | 3031.9 | 3059.1 | 1.009 | 7.35 | 7.42 |
| cookie-many | 401.2 | 2303.7 | 2339.2 | 1.015 | 5.74 | 5.83 |
| crypto | 186.7 | 443.7 | 443.7 | 1.000 | 2.38 | 2.38 |
| deltablue | 181.2 | 1189.9 | 1185.7 | 0.996 | 6.57 | 6.54 |
| navier-stokes | 170.1 | 513.7 | 383.1 | 0.746 | 3.02 | 2.25 |
| picomatch-many | 453.0 | 10587.7 | 10606.2 | 1.002 | 23.37 | 23.41 |
| react-ssr | 342.7 | 2765.5 | 2845.9 | 1.029 | 8.07 | 8.31 |
| richards | 149.9 | 365.1 | 371.6 | 1.018 | 2.43 | 2.48 |
| semver-many | 638.5 | 9316.9 | 9325.1 | 1.001 | 14.59 | 14.61 |
| splay | 532.9 | 938.1 | 998.0 | 1.064 | 1.76 | 1.87 |
| **geomean (10)** | | | | **0.984** | 5.46 | 5.37 |

Two workloads carry the result. **props runs in 0.145 of its time**, 13.3× node's time before and 1.93× after, close to the
2.6× its instruction counts had suggested was reachable. **navier-stokes runs in 0.746**: its `addFields` and `project`
invocations, which bail out at a keyed access, now finish their loops in an OSR version. gcd gains 4 % only, although
99 % of `run`'s iterations were generic: by the program's text its work is in `gcd`'s remainder loop, a function of its own that never bailed out, and
only `run`'s two products and the accumulator were generic.

Without props the kernels' geometric mean is 0.998, and without navier-stokes the programs' is 1.015. Some workloads
whose OSR versions are never entered still moved, steadily over the three rounds: collatz 0.83, numstr 0.91, closures 1.14,
arrays 1.04. That they are never entered is the census's evidence (sources/03-bailout-census-osr.txt: their only
bailouts are at the top level or at a `string_add` after the loop). Whether the code they do execute is the same
instruction for instruction was not checked, so code placement in the larger binary is a guess, not a finding. splay (1.06) and react-ssr (1.03) are
within runs the harness marks noisy.

### 8.5 Verification

The narrowed checkpoint r4450 (927 items on dc38b2d, x86-64 and AArch64) passed 906 and failed 21, for two reasons:

- **Twenty items, apps/js's corpus inventories** (`tjs`, `generic-tjs`, `generic-coverage-1…3`, both checks modes, both
  hosts; GitHub's `test` job too). Each checks how many functions the corpus has per kind; the first two also compare
  every one of them with the interpreter. The comparisons passed; the totals were off by the new corpus program, `respeculate.js`
  (7 functions, one with an int32 and a generic version), whose counts the change had not recorded. With that program
  left out, the totals are the recorded ones exactly, so nothing else changed (`scripts/11-coverage-delta.ts`).
- **One item, `gc-native-3`, a time limit.** `strfast.js` under a collection at every allocation was stopped at the
  test's 600 s. That build has no profile, so no OSR version: its mid IR is identical on this branch and on the tree
  before it (`scripts/12-ir-digest.ts`, digest 78bbff1ee36b4337 on both). The same item took 276 to 514 s in the other
  x86-64 runs of that day, so its limit leaves little room on a busy uu.

The files that failed were run again on the laptop after the fix (diary, step 7). The final verdict is the integration run
over all open tickets merged together, not a second checkpoint of this branch.

## 9. Open questions

- **Re-speculation at the next invocation** (§5.5). The census's second kind is the larger cost in the real programs:
  acorn-parse 6.2 M bailouts, cookie-many 800 k, react-ssr 572 k, semver-many 234 k, deltablue 203 k. A whole-function
  version entered after a per-function flag, or a version whose map checks fall back to the inline cache, or the S7
  recompile in the bench pipeline: which, measured against each other.
- **The stress item's time limit** (§8.5): `gc-native-3` runs at 46 to 86 % of its limit on uu without a fault; the
  limit or the program's share needs a decision, outside this ticket.
- **OSR_TRIPS.** 1,000 back edges per invocation selects props, gcd and navier-stokes's loops, and also most kernels'
  `run`, which carry a version they do not use. A lower bound on code size would come from selecting only loops with an
  int32 speculation (a guard T2 removes); the cost is that a transient non-numeric surprise would then not be absorbed.
- **Nested loops.** Inner headers whose values an enclosing loop defines are not selected (§4.4); building the join
  would lift that.
- **Wasm.** No versions for engines that tier up only on entry (V8's Wasm has no OSR); a Wasm build could still use a
  version if it were entered often enough to tier up, which one call per invocation is not.
