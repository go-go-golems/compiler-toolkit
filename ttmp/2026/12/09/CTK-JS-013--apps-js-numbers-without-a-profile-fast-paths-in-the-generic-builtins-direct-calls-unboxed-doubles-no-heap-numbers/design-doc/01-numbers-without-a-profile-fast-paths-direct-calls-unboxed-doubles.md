---
Title: 'Numbers without a profile: fast paths, direct calls, unboxed doubles'
Ticket: CTK-JS-013
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "S0 and the profile-free part of S3/S5 of CTK-JS-012: Number fast paths in the generic builtins, static number types over the closed world of a whole program, unboxed int32/float64/bit representations, direct entries and direct calls of known callees, the properties and the cheapest test of each"
LastUpdated: 2026-12-09T16:24:28.198282926-05:00
WhatFor: ""
WhenToUse: ""
---

# Numbers without a profile: fast paths, direct calls, unboxed doubles

## 1. What this ticket builds, and what it leaves

CTK-JS-012's design (branch `ctk-js-012/speed-design`, design-doc/01) orders the speed work S0 to S8. The user grouped
S0 (fast paths in the generic builtins, direct calls of known callees) with the part of S3 and S5 that needs no
profile (unboxed doubles, no HeapNumbers that never leave a function): "group 3 and 1". This document is the contract
for that part. Everything here is decided from the program alone: there is no profile, no guard that can fail, and so
no bailout, no resume point and no generic region (CTK-JS-012 §5.1 stays S2's).

What makes that possible is a fact of JavaScript and one of apps/js:

- **Most operators have a fixed result type.** `-`, `*`, `/`, `%`, `++`, `--`, unary `-` and the conversions ToNumber
  and ToNumeric give a Number or a BigInt, whatever their operands; `&`, `|`, `^`, `~`, `<<`, `>>` an int32 (or a
  BigInt); `>>>` a Number; the comparisons a boolean. Only `+` can give a string.
- **apps/js has no BigInt.** The runtime has no BigInt class, the importer refuses BigInt literals (`whole.ts`: "bigint
  is not compiled yet … CTK-JS-006"), and no builtin makes one. So in a whole program the operators above give a Number
  (or throw). When BigInts come (CTK-JS-006), the rule becomes "Numeric", and §3.2's table changes: an operand that is
  not known to be a Number then makes the result `any`. `test/numbers-types.test.ts` asserts that the runtime has no
  BigInt class, so that the day one appears this ticket's assumption fails loudly.
- **A whole program is a closed world.** Every function is compiled; nothing is evaluated from strings. A function
  whose closure is made at one site, stored once into an immutable context slot (CTK-038's `knownCallee` case) and read
  from that slot only to be called, is called from nowhere else. Its parameters have the types of its call sites'
  arguments, and its results' types are known to every caller.

Out of scope, by the brief and by CTK-JS-012: profiles (S1), speculation with bailouts (S2: int32 *assumed* where it is
not certain), call-target guards (S4), map-specialized access (S6), contexts and closures as scalars (S5's optional
part).

## 2. Where it starts (observed at b2ba1e4 / origin/main 10e9f8e)

- `speculateWhole` (`src/whole.ts`) translates every ign op to a tjs op on `tagged` values: `generic_binary` and its
  kin, each lowered to a call of its rtq builtin (`GenericAdd`, …), the exception test after it.
- The generic builtins (`runtime/generic.rtq`) test for two Smis; anything else goes to a `deferred` label, which for
  `GenericAdd` calls `ToPrimitive` twice, `ToNumber` twice and `NumberAdd`, which allocates a HeapNumber.
- Every call is `call_js`: `CallFunction`, `CallCode`, an indirect call through table 0, the arguments on the root
  stack. mid's inliner inlines direct calls only, so no JavaScript function is inlined.
- `npm run js -- mid bench/mandel.js point -O` does not show a whole program: `mid` lowers CTK-JS-002's mixed-mode
  program, and for mandel prints `not compiled: main: … ctx_new is outside the number world`. (A playbook finding: the
  compiled-code dump §5 relies on did not exist for whole programs; this ticket adds `--whole` to `mid`, `asm` and
  `tjs`.)

## 3. The design

### 3.1 Fast paths in the generic builtins (S0)

Each arithmetic and comparison builtin of `generic.rtq` gets a **Number × Number** path between its Smi × Smi path and
its `deferred` generic path: when both operands are Smis or HeapNumbers, the doubles are combined at once (`+`, `-`,
`*`, `/` in f64; `%` through `Float64Mod`; the comparisons as f64 comparisons, where NaN compares false and -0 equals
0) and the result is `Float64ToNumber` of the double (a Smi when the value is an int32 other than -0, else a new
HeapNumber). Before: five calls and an allocation for a double `+`; after: none and at most one allocation. The
generic path behind is unchanged, so strings, oddballs and objects (ToPrimitive, valueOf, toString, their order and
their exceptions) behave as before. `GenericIncrement`, `GenericDecrement` and `GenericNegate` get the same path for a
HeapNumber operand. The bitwise builtins already convert a HeapNumber without a call (`ToInt32`).

`Float64Mod` gets an integer path: when both doubles are positive int32 values (the dividend >= 1, the divisor >= 1),
the remainder is `i32.rem_u` of the two, exactly C's fmod there (a non-negative integer remainder, +0 for a positive
dividend). Every other pair takes musl's bit loop as today. (Negative dividends are left to the loop because of -0.)

### 3.2 Static number types

A pass over the ign module (`src/numbers.ts`, *new*), before tjs, gives every ign value a **type**:

```
        any
       /   \
   number   bool
     |
   int32
       \   /
        ⊥          (no value yet: the start of the optimistic fixed point)
```

`int32`: a Number whose value is an int32 and not -0 is not promised (an int32 type is the *representation's* range:
the value is an integer in [-2^31, 2^31), never -0, never NaN). `number`: any Number. `bool`: true or false. `any`:
anything. The rules, per ign op (operands: their types; `num` means int32 or number):

| ign op | result type | operands |
|---|---|---|
| `smi`, `num` constant | int32 if an int32 and not -0, else number | — |
| `oddball` true/false | bool | — |
| `add` | number if both num, else any | — |
| `sub`, `mul`, `div`, `mod`, `exp` | number | ToNumber of each `any` operand, in order |
| `inc`, `dec`, `neg`, `to_number`, `to_numeric` | number (to_number/to_numeric of an int32: int32) | ToNumber of an `any` operand |
| `bitand`, `bitor`, `bitxor`, `shl`, `sar`, `bitnot` | int32 | ToNumber of each `any` operand, then ToInt32 |
| `shr` | number | as above; the result is ToUint32's |
| `lt`, `gt`, `le`, `ge` | bool | both num: compared as doubles; one num, one any: ToNumber of the other (§3.3); both any: generic |
| `eq`, `strict_eq` | bool | both num: as doubles; else generic |
| `not`, `to_boolean`, `is`, `ref_eq`, typeof tests | bool | — |
| block parameter | the join of its incoming values | — |
| declared parameter of a closed function (§3.4) | the join of the arguments at its call sites (a missing one: any) | — |
| `call` of a known callee | the callee's result type | — |
| everything else | any | — |

Two rules for int32s, added while building (§3.7):

| ign op | result type | when |
|---|---|---|
| `inc` | int32 | its operand is an int32 and a dominating branch knows operand < m for an int32 m (or <= a constant below 2^31 - 1): a `for` loop's counter |
| `add`, `sub` | int32, computed modulo 2^32 | both operands int32 and every use truncates (`|`, `&`, `^`, `<<`, `>>`, `>>>`, `~`, or another such sum, at most 4 deep): ToInt32 of the exact sum is the wrapped sum, and 4 steps of int32s stay below 2^35, where doubles are exact |

The pass is an optimistic fixed point over the whole module: every value starts at ⊥, the types only rise, and the
module's functions are iterated until nothing changes (parameter and result types make it interprocedural). The join
of int32 and number is number; of bool and a number type, any.

**Why ToNumber of the other operand is right for a comparison with a Number.** For `x < y`, JavaScript evaluates
ToPrimitive(x, number), ToPrimitive(y, number), compares two strings as strings and anything else as ToNumeric of
each. When y is a Number, its ToPrimitive is y, the string case cannot happen, and ToNumber(x) is ToPrimitive(x,
number) followed by ToNumber of the primitive: the same calls in the same order. Not so for `==` (null == 0 is false,
ToNumber(null) is 0), which stays generic unless both are Numbers.

### 3.3 Representations and conversions

A type chooses a tjs representation (`Rep`, `tjs.ts`): int32 → `int32`, number → `float64`, bool → `bit`, any (and ⊥,
for values that never get one: dead code) → `tagged`. Block parameters take their type's representation, so loop phis
of doubles are f64 block parameters in mid.

New tjs ops (*new*, `tjs.ts`, with evals on host numbers):

| op | does | lowering (mid) |
|---|---|---|
| `float64_constant {value}` | a double | `f64.const` |
| `float64_add`, `_sub`, `_mul`, `_div` | IEEE operations, JavaScript's own | `f64.add`, … |
| `float64_mod` | JavaScript's `%` on doubles | a call of `Float64Mod` (rtq, machine values, no allocation, cannot collect) |
| `float64_neg` | | `f64.neg` |
| `float64_lt`, `_le`, `_gt`, `_ge`, `_eq` | bit | `f64.lt`, … (NaN: false) |
| `float64_to_bit` | ToBoolean: not 0, -0 or NaN | `x == x && x != 0` |
| `int32_to_float64` | exact | `f64.convert_i32_s` |
| `uint32_to_float64` | `>>>`'s result | `f64.convert_i32_u` |
| `float64_to_int32` | ToInt32 (modulo 2^32) | in range (-2^31 - 1, 2^31): `i32.trunc_sat_f64_s`; else `Rt.float64ToInt32` (cold) |
| `int32_to_tagged` | a Smi (i64 tagging: every int32 is one) | a shift; never allocates |
| `float64_to_tagged` | a Number | `Rt.float64ToNumber`: a Smi, or a new HeapNumber (may collect) |
| `bit_to_tagged` | true or false (exists) | `select` |
| `number_to_float64` | the double of a tagged value the types *prove* a Number | Smi: convert; else the HeapNumber's value. No check can fail |
| `to_float64` | ToNumber of any tagged value, as a double | Smi and HeapNumber inline; anything else a call of `ToNumber` (may throw, may collect) and then `number_to_float64` |

`int32` arithmetic (`int32_and`, …, `int32_lt`, …) is tjs's existing plain ops. A `num` operand of an operator on
doubles is converted with `int32_to_float64`; an `any` operand with `to_float64` (that is the "ToNumber of each `any`
operand" of §3.2, in operand order); an operand of a bitwise operator with `float64_to_int32` after.

**Where values are boxed.** A value of an untagged representation is boxed where a tagged value is needed: an operand
of a generic op or a runtime call, an argument of a call that is not direct, a returned value of a function whose
result is tagged, a block argument of a tagged parameter. The box is made at that use, and reused by later uses in the
same block (each block keeps its own boxes, so a box always dominates its uses). A value boxed only after a loop is
boxed once, after the loop; a value never used as a tagged value is never boxed. That is CTK-JS-012 §5.7's "box
sinking" in its simplest form, which needs no pass because boxes are made where they are needed in the first place.

### 3.4 Direct entries and direct calls (S0)

Every function without `arguments` or a rest parameter (`meta.argv`) gets a **direct entry** `F#direct(closure,
receiver, a0 … an-1)`, its declared parameters as values, and its uniform entry `F#call(closure, receiver, newTarget,
argc, argv)` becomes an adapter: it reads the arguments (undefined past argc) and calls `F#direct`. mid's inliner
inlines `F#direct` into the adapter when it is small; the adapter is what the function table holds, so indirect calls
work as before. A function with `meta.argv` keeps only its uniform entry.

A `call` whose callee `knownCallee` resolves (`src/speculate.ts`: an immutable context slot, stored once with a
closure of F) becomes `call_direct {target: F}` (*new* tjs op): a direct call of `F#direct` with the call's arguments
(missing ones undefined, extra ones evaluated and dropped), or of `F#call` with the arguments on the root stack when F
has no direct entry. The callee value (loaded from the context slot) is passed as `closure`. The receiver is passed as
the call has it.

**Closed functions.** F is *closed* when:

1. F's closure is made at exactly one `closure` op;
2. that op's only use is one `ctx_set` into a `ctx_new` at depth 0 (the knownCallee case);
3. every `ctx_get` of the module with that slot number (any depth, any function) is used only as the callee of `call`
   ops that `knownCallee` resolves to F (any other use, a depth other than 0, an unresolved call: F is not closed);
4. F has a direct entry (no `meta.argv`).

A closed F is called only by direct calls, so its direct entry's parameters take the representations of their types
(the joins of the call sites' arguments). Every F with a direct entry returns its result type's representation; a
direct call reads it as such. F's adapter boxes the result; a closed F with an untagged parameter has an adapter that
aborts (`ABORT`, "a closed function called indirectly"), which no correct analysis reaches, and which makes a wrong one
fail loudly instead of printing a wrong number.

**Exceptions.** A tagged result signals an exception as today: it is the `exception` root, with the value pending. An
untagged result cannot hold the root, so an F whose result is untagged signals by the pending exception alone: its
propagation block returns 0 (or NaN) with `pending_exception` set, and every direct call of it tests `hasPending()`
after the call (as builtins with machine results are tested today, `whole.ts` `builtin`).

### 3.5 The collector

CTK-JS-005's rules (design-doc/01 §5.3, §5.9) and CTK-JS-012 §5.8, applied:

- **Unboxed values are not roots.** Only values of representation `tagged` are marked `GC_ROOT` (`tagged()` in
  `lowerWholeBody`); int32, float64 and bit values, f64 block parameters included, are never marked, so the precise pass
  neither saves nor reloads them, and a collection cannot change them.
- **Derived pointers.** The only addresses this ticket derives from a tagged value are a HeapNumber's value field
  (`number_to_float64`, `to_float64`: the address, then the load, nothing between) and a heap object's map word (the
  same). Neither is live across a call that may collect. No new check is needed for this ticket; CTK-JS-012 §5.8's
  derived-pointer verifier after the optimizer stays S2's.
- **Boxes collect.** `float64_to_tagged` may allocate, so it is a collecting call like any other: tagged values live
  across it are saved by the precise pass. `to_float64` may call `ToNumber`, which may run JavaScript and collect.
- **Direct calls collect.** A direct call is a call of a function that may collect (`keepCollectorsCalled` finds it
  through the call graph); its tagged arguments are values of the caller live across nothing (they are consumed by the
  call), and the callee's parameters are its own roots.

### 3.6 What mid and the backends need

Nothing new is expected: f64 block parameters (`typedParams`), f64 parameters and results of direct calls, and every
op of §3.3 exist in mid and every backend. If measurement finds otherwise (CTK-JS-012 §5.4: x86-64 has no callee-saved
XMM registers, so an f64 live across a call is spilled), the change goes into `packages/` in a commit of its own, with
its tests in both modes.

### 3.7 Added while building

Recorded here as they were made (the design-first rule), each read from the compiled code of a kernel:

- **Context-slot loads inline.** `ctx_get` lowered to a call of `LoadContextSlot`, whose `while (depth > 0)` loop mid
  inlined but did not fold for a constant depth 0: fib's every recursive call walked it twice. It is now the loads
  themselves (`load_context_slot`: a Context is a FixedArray, the outer context in element 1). Stores stay calls (they
  need the write barrier).
- **int32 loop counters and truncated sums** (§3.2's second table): the loop kernel's `(s + (x & 0xffff) - (i & 7)) | 0`
  was two f64 additions and a ToInt32 with its range test per iteration; it is `i32.add` and `i32.sub`.
- **`%` of two positive int32s inline.** primes' and gcd's `%` called `Float64Mod` (its integer path is inside it, but
  the call stayed); the lowering of `float64_mod` now tests for two positive int32s and takes `i32.rem_u`, calling
  `Float64Mod` only on its cold path.
- **Unreachable handlers.** A `try` whose throwing ops became unboxed leaves its handler with no predecessor in mid;
  compileWhole removes the program's unreachable blocks before the root pass (`verify-ssa` found it on trycatch.js).

## 4. Properties, and the cheapest level that shows each (the playbook's §4.1)

| # | property | cheapest level | where |
|---|---|---|---|
| P1 | every generic builtin gives node's result for Smis, HeapNumbers (boxed integers too), -0, NaN, ±∞, the int32 and Smi boundaries, seeded random doubles and the oddballs | a runtime builtin against the host, on mid's interpreter, Wasm and native, both taggings | `test/generic-builtins.test.ts` (exists; the fast paths change what it runs, not what it checks) |
| P2 | the fast path leaves strings to the generic path: `GenericAdd` concatenates, the comparisons compare strings as strings, mixed string/number pairs convert | a runtime builtin against the host, strings made in the image harness, Wasm | `test/numbers-builtins.test.ts` (*new*) |
| P3 | `Float64Mod`'s integer path is fmod | a runtime builtin against the host, on random positive int32 pairs and the pairs at its edges (1, 2^31 - 1, a dividend smaller than the divisor) | `test/generic-builtins.test.ts`'s FMOD pairs, extended |
| P4 | the types of §3.2: each ign op's rule, the fixed point over loops, parameters of closed functions and results | the type pass on ign (no lowering), small programs from the corpus and the kernels | `test/numbers-types.test.ts` (*new*): e.g. every arithmetic value of series' `run` is number, `point`'s parameters number, `fib` closed, a closure that escapes not closed |
| P5 | the typed ops and conversions compute what JavaScript computes on every boundary value: -0 through every op, NaN, ±∞, ToInt32 at ±2^31, ±2^32, 2^53, fractions; `%` with negative and -0 dividends; ToBoolean of -0 and NaN | one whole program on one engine (Wasm) at tier 0, every engine at the checkpoint | `corpus/numbers.js` (*new*): grids of values through closed functions (so typed) and through escaping ones (so generic), printed |
| P6 | an `any` operand reaching a typed op converts in the right order with its side effects (valueOf, toString, a throwing valueOf) | whole program | `corpus/numbers.js` |
| P7 | direct calls: missing and extra arguments, `this`, recursion, an exception thrown through a direct call with an untagged result, a closure that escapes and is called both directly and indirectly | whole program | `corpus/numbers.js` |
| P8 | unboxing: mandel's `point`, series' `run` have no generic builtin call and no HeapNumber allocation in their loops; fib calls itself directly; known small callees are inlined | the compiled code of a few kernels (optimized mid), no run | `test/numbers-code.test.ts` (*new*), and `npm run js -- mid --whole …` by hand |
| P9 | unboxed values survive collections; boxes are rooted | whole programs under the stress mode (a collection at every allocation, the heap verified) | stress/js-gc (all corpus programs, `numbers.js` among them) at the checkpoint; at tier 0 `run corpus/numbers.listing --whole --gc-interval 1 --verify-heap` |
| P10 | integration: every corpus program and kernel prints node's output on mid, Wasm and native; the ladder keeps its rungs | whole programs | whole.test.ts, bench-js's `check`, ladder/js: the checkpoint |

**The whole programs that prove the integration:** `numbers.js` (new: this feature area), `doubles`, `mixed`,
`coercions`, `overflow`, `bailouts`, `bits`, `numtext`, `closures`, `trycatch`, `fib`, `gcd` from the corpus, and the
benchmark kernels at their check sizes (bench-js `check`).

## 5. Tests and their tiers

- **Tier 0** (laptop, about a minute): the new test files by name pattern; `numbers.js` and two or three of the
  programs above whole on Wasm, selected with `CTK_JS_WHOLE_PROGRAMS` and `CTK_JS_WHOLE_ENGINES` (*new* selectors for
  `whole.test.ts`, like the stress suite's `CTK_JS_GC_ENGINES`); the compiled code with `mid --whole`.
- **Tier 1** (the gate, `--suites js/numbers,…`): the ticket's own suite (`gate/45-numbers.ts`, linked as
  `.gate.d/45-numbers.local.ts`): the new test files, `generic-builtins.test.ts`, and `whole.test.ts` on the programs of
  §4 on Wasm, both checks modes, x64 and arm64.
- **Tier 2** (the checkpoint, once): unlinked; the new tests live in apps/js's `test/`, so `test/apps/js` runs them; the
  plan's suites (apps/js, stress/js-gc, ladder/js, bench-js, and packages' suites if a toolkit change is made).
- **Timing**: §5 of the playbook: the baseline before the first change (done: uu request r3052, bling
  `ctk-js-013-bling-before`), the final run after the last.

## 6. Alternatives considered

| | chosen | alternative | why not |
|---|---|---|---|
| where types come from | static rules + closed-world parameters/results | per-function rules only | `point`'s `+ cr` and fib's `n` would stay `any`: the kernels would keep most of their boxes |
| | | a profile (S1/S2) | out of this ticket's scope; needs guards and bailouts |
| integers | int32 only where certain (bitwise results, constants); loop counters number (f64) | int32 counters with overflow checks | a failed check needs a bailout (S2); f64 is exact for every int32 sum |
| boxing | at the use, per block | after the definition | boxes values whose tagged use is on a cold path, every iteration |
| | | a box-sinking pass | the same effect with a pass to maintain; not needed while boxes are made at uses |
| closed functions' parameters | unboxed in the direct entry | tagged, unboxed in the callee | every call of `point` would allocate two HeapNumbers |
| exceptions from untagged results | the pending exception alone | a (value, threw) pair | mid has multi-value results, but every backend's calling convention for pairs is extra work; the pending test is one load |

## 7. Risks

- **A wrong closed-function analysis** gives wrong numbers silently only if an untagged parameter is reached
  indirectly; the adapter's abort turns that into a loud failure. P4 tests the analysis's refusals.
- **BigInt** (§1): the rules assume no BigInt; a test asserts it.
- **Code size**: an adapter per function, a direct entry per function; most adapters are small. Reported as module
  sizes if they grow notably.
- **Other agents**: CTK-JS-011 edits the runtime (library builtins) on the same base; this ticket edits `generic.rtq`
  and adds tjs ops, and does not touch the library files.
