---
Title: 'Compiled JavaScript at V8''s speed: training-run profiles, guarded versions, unboxed doubles, inlining and map-specialized access'
Ticket: CTK-JS-012
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/bench
      Note: CTK-JS-008's kernels
    - Path: apps/js/runtime/generic.rtq
      Note: GenericAdd and its deferred path (ToPrimitive, ToNumber, NumberAdd)
    - Path: apps/js/runtime/number.rtq
      Note: NumberAdd and AllocateHeapNumber
    - Path: apps/js/src/checks.ts
      Note: Check elimination by dominating facts, which guards reuse
    - Path: apps/js/src/lower.ts
      Note: tjs to mid; the bail block; CHECK_TESTS
    - Path: apps/js/src/rtq/gc.ts
      Note: GC_ROOT marks, keepRoots, the root stack
    - Path: apps/js/src/speculate.ts
      Note: The int32 policy, known callees from immutable context slots, the generic policy
    - Path: apps/js/src/tjs.ts
      Note: Representations, checked ops, frame states (restart and resume), generic ops
    - Path: apps/js/src/whole.ts
      Note: |-
        Whole programs today; speculate-nothing everywhere, the uniform call, where speculation plugs in
        Whole programs; where speculation plugs in
    - Path: packages/backend/src/a64/abi.ts
      Note: v8-v15 low halves callee-saved
    - Path: packages/backend/src/x64/target.ts
      Note: XMM registers, all caller-saved
    - Path: packages/mid/src/instrument/profile.ts
      Note: Counters in linear memory, the model for training builds
    - Path: packages/mid/src/opt/gcroots.ts
      Note: The precise mode, reloads, the derived-pointer check
    - Path: packages/mid/src/opt/inline.ts
      Note: Direct calls only; hot size excludes cold blocks
    - Path: packages/mid/src/opt/pipeline.ts
      Note: optimizeMid, OPT_MAX_CALLEE
ExternalSources: []
Summary: 'How apps/js''s compiled JavaScript gets to V8''s speed: ahead-of-time compilation guided by a training-run profile (recommended, a decision for the user) against a JIT tier and static inference alone; the profile (what each feedback slot records, where, its format and keys); speculation in tjs as guarded regions with bailouts into the generic region of the same function (int32, float64, calls and inlining, map-specialized access, HeapNumber escape analysis), with the collector''s rules; the toolkit work it implies; a ticket sequence with expected effects on CTK-JS-008''s kernels; and an open section for the trace-repl V8 evidence.'
LastUpdated: 2026-12-09T18:30:00-05:00
WhatFor: Deciding the strategy for compiled-code speed in apps/js, and the order and content of the implementation tickets that follow
WhenToUse: Before designing or building any speculation, profile, unboxing, inlining or inline-cache work in apps/js, or toolkit work it needs
---

# Compiled JavaScript at V8's speed: training-run profiles, guarded versions, unboxed doubles, inlining and map-specialized access

## How to read this document

This is a design, not a report of built code. It is written for an engineer who knows apps/js's pipeline (ign, tjs,
mid; CTK-JS-002's architecture document) and wants to know how its compiled code can approach the speed of V8's
optimizing tier, TurboFan, and in which order to build it. Sections 1 and 2 describe the starting point with
measurements and the code as it is. Section 3 is the strategic decision, which the user makes. Sections 4 and 5 are the
design: the profile and the speculation that reads it. Section 6 separates toolkit work from apps/js work, section 7
orders the tickets, section 8 is reserved for the V8 evidence the trace-repl tool will provide, and sections 9 and 10
list risks, open questions and the decisions asked of the user.

Three kinds of statement are kept apart, as in TRACE-002's guide:

- **Observed**: the output of a command run for this ticket on 2026-12-09, at commit 6d09933 (origin/main 032d0b0
  plus the ticket). The commands are in the diary (`log/01-diary.md`), the scripts in `scripts/`, the outputs quoted
  here in `sources/`.
- **From source**: read in the repository at that commit (`path`, with the function), in other tickets' documents, or
  in trace-repl's TRACE-002 guide (branch `trace-002/v8-design`, commit 24f078a).
- **Proposed**: the design. Every tjs op, mid sequence, file format and API below that does not exist is marked
  *Proposed* or *Sketch*. Expected effects on the benchmark are estimates, never measurements.

The user's request, 2026-12-09: **"start design for speed work. (but we will add more to it once we have our
trace-repl tool working on v8 data)"**. Section 8 is where that addition goes.

---

## 1. The problem in one paragraph

CTK-JS-008 timed twelve JavaScript kernels compiled whole by apps/js against node 22.23.5 at each of V8's tiers. On uu,
apps/js's native code takes 1.24× the run time of Sparkplug (V8's non-speculating baseline compiler) and 4.74× the run
time of full node (TurboFan) in geometric mean; on bling (AArch64) 1.40× and 4.47×. The integer and call kernels are
near Sparkplug; the kernels that compute in doubles or allocate are far behind full node (mandel 42×, series 31× on
uu); exceptions are ten times faster than node. The reason is the policy apps/js compiles with: **speculate
nothing**. Every value is a tagged word, every `+`, `*` and `<` is a call of a runtime builtin, every call of a
JavaScript function goes through a function table, and every double is a 16-byte heap object. TurboFan instead
speculates from the types the program has shown, keeps integers and doubles unboxed in registers, inlines small
functions, and checks object shapes against cached maps. This document designs the same kinds of speculation for a
compiler that runs ahead of time, with the types taken from a training run.

---

## 2. Where this starts

### 2.1 The pipeline as built

A whole program (CTK-JS-003) goes from V8's bytecode to one mid module:

```text
 program.js --node 22.23.5--> listing --> bytecode --> ign --speculateWhole--> tjs --lowerWholeBody--> mid
                                                                                                       |
     rtq runtime (runtime/*.rtq: GenericAdd, NumberAdd, GetProperty, CallFunction, the collector)  ---+
     image (strings, built-in objects, shared function infos, maps, oddballs)                      ---+
                                                                                                       v
                                           keepRoots (precise gcroots) --> optimizeMid --> Wasm / x86-64 / AArch64
```

The parts that matter for speed (from source):

| Part | Where | What it does today |
|---|---|---|
| ign | `src/ir.ts`, `src/translate.ts` | V8's bytecode as SSA; every op that V8 gives a feedback slot keeps its number as the attribute `slot` ("Nothing reads it yet; the optimizing tier will find the recorded types by it", `ir.ts`) |
| tjs | `src/tjs.ts` | representations `tagged`, `int32`, `float64`, `bit`; checked int32 ops with frame states (`frame_state {mode: 'restart' \| 'resume'}`: only `restart` is used); generic ops on tagged values |
| policies | `src/speculate.ts` | the int32 policy (`integerFunctions`: every argument assumed int32, checks where JavaScript leaves int32) and the generic policy (`numberFunctions`, `speculateGeneric`); known callees from immutable context slots (`knownCallee`) |
| whole programs | `src/whole.ts` | `speculateWhole`: the generic policy for every function; one entry per function, `<name>#call(closure, receiver, newTarget, argc, argv)`, arguments on the root stack; every call is `call_js`, lowered to `CallFunction` (an indirect call through table 0) |
| check elimination | `src/checks.ts` | removes checks that facts of dominating branches make impossible |
| lowering | `src/lower.ts`, `whole.ts` `lowerWholeBody` | each generic op a call of its rtq builtin; after each call that may throw, a test of the `exception` root |
| builtins | `runtime/generic.rtq`, `number.rtq` | a Smi fast path, the rest `deferred` (cold) |
| collector | `src/rtq/gc.ts`, `packages/mid/src/opt/gcroots.ts` | precise copying collector; every mid value of a tagged representation is a root (`GC_ROOT`); `keepGcRoots` in precise mode stores the roots live across a collecting call to the root stack and reloads them after it |
| optimizer | `packages/mid/src/opt/pipeline.ts` | inline (direct calls only, callees up to 40 values not counting cold blocks), simplify, gvn, licm, promote, unswitch, sr |

Two facts shape the whole design. First, CTK-JS-002 already planned two versions per function, an int32 one and a
generic one, with the int32 version bailing out to the generic one (design-doc/02 §4.2 and §4.9, decision 3); whole
programs use only the generic version (`whole.ts` has no int32 version). Second, a feedback slot number is already on
every ign op that needs one, and it is V8's own number, so a profile can be keyed exactly like V8's feedback vectors.

### 2.2 The baseline numbers

CTK-JS-008's second timed runs (from source: `ttmp/2026/12/09/CTK-JS-008--…/sources/ctk-js-008-uu-2.md` and
`ctk-js-008-bling-2.md`): run time of `ours` (native) relative to `node-sparkplug` (`node --max-opt=1`) and to `node`
(full); lower is faster.

| kernel | what it exercises | uu ours / Sparkplug | uu ours / node | bling ours / Sparkplug | bling ours / node | uu run ms: node, Sparkplug, ours |
|---|---|---:|---:|---:|---:|---|
| fib | recursion, calls | 0.80 | 3.35 | 1.04 | 2.43 | 338, 1407, 1132 |
| loop | int32 xorshift | 0.85 | 5.76 | 1.60 | 6.71 | 450, 3034, 2593 |
| gcd | `%`, products past 2^31 | 0.71 | 1.00 | 0.70 | 0.96 | 543, 772, 545 |
| collatz | branches, `>>`, calls | 0.96 | 6.04 | 1.07 | 6.83 | 245, 1552, 1482 |
| primes | `%`, nested loops, calls | 0.95 | 2.04 | 1.14 | 2.93 | 1005, 2145, 2048 |
| mandel | double arithmetic | 3.32 | 41.98 | 4.35 | 34.20 | 17.5, 220, 733 |
| series | double division and sums | 2.84 | 30.70 | 3.81 | 48.06 | 24.4, 264, 750 |
| strbuild | `+=` of characters, `charCodeAt` | 1.71 | 12.03 | 2.45 | 10.79 | 89.6, 631, 1078 |
| numstr | number↔string | 1.35 | 4.65 | 1.79 | 5.39 | 770, 2650, 3582 |
| closures | closures making closures | 1.68 | 14.51 | 1.67 | 11.20 | 41.2, 355, 598 |
| trycatch | throw and catch | 0.16 | 0.10 | 0.18 | 0.10 | 1767, 1081, 172 |
| strsearch | string builtins | 5.19 | 5.35 | 1.82 | 1.84 | 276, 285, 1478 |
| **geometric mean** | | **1.241** | **4.744** | **1.399** | **4.474** | |

Two cautions about this baseline:

- **It predates the collector.** The timed commit d52fd32 does not contain CTK-JS-005's merge (PR #49 was merged into
  main after it; observed with `git merge-base --is-ancestor`). The allocating kernels (mandel, series, strbuild,
  numstr, closures) then grew an arena by `memory.grow` and paid page faults; on main they collect instead. Every
  ticket of §7 therefore starts by re-measuring the baseline on its own starting commit.
- **strsearch and numstr are builtin-bound.** node's three tiers take the same time on strsearch (276, 285, 288 ms):
  the time is in V8's string-search builtins, not in compiled JavaScript. Speculation does not move them; better rtq
  builtins do (§9.2).

### 2.3 Where our time goes

The script `scripts/04-whole-mid-census.ts` compiles a kernel whole (`compileWhole`), finds one function's uniform
entry in the mid module, and counts its values, its root-stack traffic (volatile stores and loads, which only the
precise gcroots pass makes) and the calls it contains, before and after `optimizeMid`. The kernels were captured at a
small N (`const N = 3;`), which does not change the code. Observed (`sources/01-whole-mid-census.txt`, abridged):

```text
mandel == raw: point#call: 28 blocks, 267 values, 78 volatile stores, 64 volatile loads (the root stack);
         calls: GenericLessThan×1, GenericMultiply×6, FunctionContext×1, GenericAdd×3, GenericLessThanOrEqual×1,
         GenericSubtract×1, GenericIncrement×1, RootStackOverflow×1
mandel == optimized: point#call: 187 blocks, 1064 values, 115 volatile stores, 90 volatile loads (the root stack);
         calls: ToPrimitive×10, ToNumber×12, StringCompare×2, GenericMultiply×6, NumberAdd×3, ToString×6, StringAdd×3,
         NumberSubtract×1, GenericIncrement×1, WriteRaw×21
fib == raw: fib#call: 21 blocks, 135 values, 18 volatile stores, 10 volatile loads (the root stack);
         calls: GenericLessThan×1, LoadContextSlot×2, GenericSubtract×2, FunctionContext×1, ReportAbort×2,
         CallFunction×2, GenericAdd×1, RootStackOverflow×1
strbuild == raw: hash#call: 21 blocks, 139 values, 24 volatile stores, 20 volatile loads (the root stack);
         calls: GetProperty×2, GenericMultiply×1, FunctionContext×1, GenericLessThan×1, ReportAbort×1, CallFunction×1,
         GenericAdd×1, GenericBitwiseOr×1, GenericIncrement×1, RootStackOverflow×1
```

These are static counts of call sites, cold paths included. Read with the builtins' source, they explain the gap:

1. **A double operation is several calls and an allocation.** `GenericAdd` (`runtime/generic.rtq`) tests for two
   Smis; anything else takes its `deferred` path, which calls `ToPrimitive` on both operands, tests for strings, calls
   `ToNumber` on both, and calls `NumberAdd`, which allocates a 16-byte HeapNumber (`AllocateHeapNumber`,
   `number.rtq`). After mid's inliner takes `GenericAdd` into `point`, those five calls stay calls: the optimized census
   lists `ToPrimitive×10, ToNumber×12, NumberAdd×3`, which are the deferred paths of the five inlined generic sites
   (`GenericAdd` three times, the two comparisons). `GenericMultiply` is not inlined at all (six calls remain).
2. **Every call saves and reloads the live tagged values.** Before each builtin call, the precise gcroots pass stores
   every tagged value live across it to the root stack and reloads it after (CTK-JS-005 §5.3). In `point`, each
   generic op saves five or six words. One block of `point`'s raw mid (`sources/05-mandel-point-mid-raw.txt`), the
   `+ cr` of `const t = zr * zr - zi * zi + cr`:

   ```text
     ok8:
       i64.store %79, %127 align=8 volatile
       i64.store %79, %128 offset=8 align=8 volatile
       i64.store %79, %129 offset=16 align=8 volatile
       i64.store %79, %130 offset=24 align=8 volatile
       i64.store %79, %131 offset=32 align=8 volatile
       %132 = i64.const 0
       i64.store %79, %132 offset=40 align=8 volatile
       %62 = call GenericAdd(%59, %130)
       %133 = i64.load %79 align=8 volatile
       %134 = i64.load %79 offset=8 align=8 volatile
       %135 = i64.load %79 offset=16 align=8 volatile
       %136 = i64.load %79 offset=24 align=8 volatile
       %137 = i64.load %79 offset=32 align=8 volatile
       %63 = i64.const 817
       %64 = i64.eq %62, %63
       br %64, propagate(), ok9()
   ```

   (`817` is the tagged `exception` root, tested after every call that may throw.)
3. **Every JavaScript call is indirect.** `fib` calls itself through `LoadContextSlot` and `CallFunction` (an indirect
   call through the function table, with the argument written to the root stack). mid's inliner inlines direct calls
   only (`opt/inline.ts`), so no JavaScript function is ever inlined into another in a whole program, although `fib`'s
   callee is known when compiling: its bytecode loads it with `LdaImmutableCurrentContextSlot [2]` (observed, `npm run
   js -- bytecode`), the case CTK-038's `knownCallee` resolves.
4. **Property access is a lookup.** `hash`'s `s.length` and `s.charCodeAt` are two calls of `GetProperty`; `build`'s
   `String.fromCharCode` is `LoadGlobal`, `GetProperty` and `CallFunction`.

### 2.4 What V8 does on the same kernels

`scripts/01-v8-capture.sh` runs five kernels under node 22.23.5 with the flags of TRACE-002 §2.9 (`--log-ic
--log-maps --log-deopt --log-feedback-vector --log-function-events --trace-turbo --trace-deopt-verbose
--trace-opt-verbose`); `scripts/02-feedback-vectors.py` prints each logged feedback vector, and
`scripts/03-turbo-graphs.py` counts the live nodes of each TurboFan compile's last sea-of-nodes phase. These runs are
not timed (tracing also makes TurboFan compile on the main thread). Observed (`sources/02-feedback-vectors.txt`,
`03-turbo-graphs.txt`, `04-tiers-and-deopts.txt`):

**Feedback.** In mandel's `point`, `k < 50` saw small integers and every other arithmetic operation doubles:

```text
--- point: invocation count 664
    - slot #0 CompareOp CompareOp:SignedSmall {
    - slot #1 BinaryOp BinaryOp:Number {
    ...  slots #2, #3, #5 to #11: BinaryOp:Number; #4: CompareOp:Number
    - slot #12 BinaryOp BinaryOp:SignedSmall {
```

`run`'s call of `point` is monomorphic (`slot #11 Call MONOMORPHIC … <JSFunction point …>`, call count 30720), and
so are `fib`'s two recursive calls. In closures, the call `f(i)` of a closure that `compose` makes afresh in each
iteration is recorded by its function literal, not by the closure: `slot #11 Call POLYMORPHIC {[11]: [weak] …
<FeedbackCell[many closures]>`. strbuild's `hash` shows what property feedback looks like on strings:

```text
    - slot #0 LoadProperty MONOMORPHIC
    [weak] 0x3bf720d80211 <Map[32](CONS_ONE_BYTE_STRING_TYPE)>: LoadHandler(Code)(LoadIC_StringLength) {
    ...
    - slot #6 LoadProperty MONOMORPHIC
    [weak] 0x3bf720d80211 <Map[32](CONS_ONE_BYTE_STRING_TYPE)>: LoadHandler(… kind = kConstantFromPrototype …
    - slot #8 Call MONOMORPHIC {
    [8]: [weak] 0x17a70e0eabc1 <JSFunction charCodeAt (sfi = 0x3bf720d92aa1)>
```

and `hash`'s `h * 31 + s.charCodeAt(i)` is `BinaryOp:Number` (slots #3 to #5), because the product passes int32 before
`| 0` truncates it. series shows two more states: `BinaryOp:SignedSmallInputs` (Smi operands, a result that is not a
Smi: `sign / (2 * k + 1)`) and `BinaryOp:None` for the operations after the loop, which had not run when TurboFan
compiled.

**TurboFan.** In the last graph phase (`V8.TFEarlyOptimization`):

| function | inlined | nodes of note |
|---|---|---|
| mandel `point` | none | `Float64Mul 3, Float64Add 6, Float64Sub 1, CheckedTaggedToFloat64 2`; calls only stack and interrupt checks |
| mandel `run` | `point` | `Float64Mul 7, Float64Add 8, CheckedInt32Mul 1, CheckedInt32Mod 1`; no `Allocate` |
| fib `fib` | none | `CheckedInt32Add 1, CheckedInt32Sub 2, CheckedTaggedSignedToInt32 3`, two `Call[JS:js-call…]` |
| closures `run` | `adder`, `compose` and four anonymous functions | `Allocate 2, CheckClosure 1, StoreField 15` |
| strbuild `build` | none | `StringFromSingleCharCode 2, StringConcat 2, CheckedInt32Mul 2`; no call of `fromCharCode` |
| strbuild `hash` | none | `StringCharCodeAt 2, StringLength 1, CheckString 1, Int32Mul 1, Int32Add 2` |
| series `run` | none | `Float64Div 6, Float64Add 6, CheckedInt32Mul 6, Deoptimize 1` |

TurboFan's code for the double kernels is unboxed float arithmetic with no allocation in the loop; `fib` keeps its
recursive calls (direct JavaScript calls, not inlined) but computes in int32; closures are inlined across the closure
creation behind a `CheckClosure` guard; and `String.fromCharCode`, `s.length` and `charCodeAt` become machine-level
string operations. In `hash`, the `Number` feedback still gives `Int32Mul` and `Int32Add`: the sum only reaches `| 0`,
so SimplifiedLowering computes it modulo 2^32 (the product of an int32 and 31 is exact in a double, so its low 32 bits
are what `| 0` keeps).

**Deoptimizations.** Two kernels deoptimized on overflow, and series once more on missing feedback:

```text
closures: [bailout (kind: deopt-eager, reason: overflow): … <JSFunction run …>, opt id 5, bytecode offset 56 …
series:   [bailout (kind: deopt-eager, reason: overflow): … <JSFunction run …>, opt id 0, bytecode offset 13 …
series:   [bailout (kind: deopt-eager, reason: Insufficient type feedback for binary operation): … opt id 1, bytecode offset 94 …
```

closures' `s + f(i) + inc()` passed 2^31 before `| 0`; series' `(k + 1) * (k + 1)` passed 2^31 once k + 1 reached 46341 (46341² = 2147488281; the
`code-deopt` record names script position 12:26, the `*`). V8 then recompiled with `Number` feedback (the second
compile of series' `run` has `Float64Mul 2` and `CheckedInt32Mul 4`). These deopts matter for the design: a profile
taken from a run of at most 46340 terms would record Smi results for series' multiplication, and the compiled code
would meet the overflow in production.

### 2.5 The gap, decomposed

| cause (§2.3) | kernels it costs | what V8 does instead (§2.4) | remedy |
|---|---|---|---|
| doubles boxed, each double op several calls | mandel, series, numstr | unboxed `Float64*` nodes | float64 speculation (§5.4), HeapNumber escape analysis (§5.7); first the Number fast path in the builtins (S0) |
| int32 ops as builtin calls, roots saved around each | loop, collatz, primes, fib, closures, hash | `CheckedInt32*`, `Word32*` in registers | int32 speculation (§5.3) |
| every call indirect, nothing inlined | fib, collatz, primes, mandel, closures | direct calls, inlining (`point` into `run`) | known and speculated call targets, direct entries, inlining (§5.5) |
| property and global access by lookup | strbuild, numstr, strsearch, every object kernel to come | map checks, constant cells, string intrinsics | map-specialized access (§5.6), with CTK-JS-007's inline caches |
| closures and contexts allocated | closures | 2 `Allocate`s left after inlining | escape analysis of contexts (§5.7, later) |
| string builtins | strsearch, numstr | V8's optimized builtins | outside this design (§9.2) |

---

## 3. The strategic decision (for the user)

### 3.1 What constrains the choice

The toolkit's goal (AGENTS.md, README.md) is a compiler toolkit for many front ends and many backends, where every
target (Wasm, x86-64, AArch64, RV32 and the ESP32-P4) is one backend among several, and where optimizations, IRs and
whole compiler architectures are easy to iterate on. Four consequences for apps/js's speed work:

- **Wasm and hosts without a JIT are first-class.** A whole program is a WASI command (CTK-JS-003); the same mid goes
  to Wasm and native code. On the ESP32-P4 nothing is compiled on the device (a project rule), and a WASI host offers no
  API for generating code at run time.
- **Optimization time is offline.** The compiler is TypeScript running in node, ahead of time; mid's optimizer can
  spend seconds on a program that runs for milliseconds, which a JIT cannot.
- **The gates are correctness on every engine.** A speculative compiler multiplies the paths that must be correct
  (the guarded code and every bailout), so the design must make those paths testable deterministically.
- **The toolkit should gain, not only apps/js.** Unboxed values, inlining across speculated calls, alias information
  and profile-driven layout are useful to every front end.

### 3.2 Option A: ahead-of-time compilation guided by a training-run profile

The program is first compiled with feedback recording (§4.2) and run on training input; the run writes a **profile**,
the feedback each operation saw. The program is then compiled again, reading the profile: each operation is
specialized to what it saw, behind a guard, and a guard that fails continues in the generic code of the same function
(§5.1). The result is one module per (program, profile), on every backend.

- **Gains.** No warm-up: compiled code is specialized from its first instruction, and native startup stays at about
  3 ms (CTK-JS-008). The same on Wasm, native and the P4: speculation is mid like any other code. Unlimited offline
  optimization time. Deterministic: the same program and profile give the same module, so the gate and the benchmark
  reproduce. Testable: a profile is a file, so tests can feed wrong profiles on purpose (§9.1).
- **Costs.** A training step in the build. When the program's behaviour differs from training, the code stays correct
  but runs generic code until the call returns; it is never re-specialized while running (§5.1; S7 softens this
  offline). Code is larger: each specialized function keeps its generic region. Profiles go stale when the program
  changes (§4.5).

### 3.3 Option B: a JIT tier

Generic code (today's) records feedback; hot functions are compiled again at run time with speculation, and a failed
guard deoptimizes into the generic code, which later recompiles with the new feedback. This is V8's design.

- **Gains.** Adapts to the actual input, re-specializes after a deopt (series' overflow would be compiled away after one
  deopt, as V8 did), and needs no training step.
- **Costs.** Native targets only: a JIT writes executable memory, which a Wasm module cannot do through WASI (only a
  browser's JavaScript API can instantiate a new module, and that is a host feature, not a toolkit backend), and the P4
  does not compile. It needs the compiler inside the running program: today the compiler is the TypeScript toolkit in
  node, so a JIT means either shipping a JavaScript engine plus the toolkit into every native program or writing a
  second compiler in rtq or C. It needs frame reconstruction for deopts, code memory management and a tier-up policy.
  Compile time is paid in the program's run, so mid's optimizer would have to be cut down. And it serves one backend
  family out of several.

### 3.4 Option C: static type inference alone

A whole-program analysis infers each value's possible types (a closed world: every function of the program is
compiled, nothing is evaluated from strings) and compiles each operation for them, with no profile.

- **Gains.** No training step, and no guards where the analysis proves the type. For mandel it could prove that
  `point`'s `cr` and `ci` are Numbers (they come from `-2 + (2.5 * x) / 256`) and compile `point` in float64 without
  guards.
- **Costs.** It cannot choose between int32 and float64 where both are possible: `fib(n - 1) + fib(n - 2)` is a Number
  that may pass int32 (it does at fib(47)), so int32 code needs an overflow guard and a bailout anyway, which is the
  machinery of option A without the information that says int32 is the right bet. It cannot know which maps an access
  sees without a points-to analysis of every allocation site, which is costly and loses precision on npm bundles (React's
  render makes 1348 named loads, CTK-JS-007 §3). Our own int32 policy shows the risk of assuming: `integerFunctions`
  accepts mandel's `point` as an int32 function (observed, `npm run js -- coverage`: `point  int32 and generic`), because
  under its assumption every argument is an int32; in the real run every call passes doubles.

### 3.5 Comparison

| | A: AOT + training profile | B: JIT tier | C: static inference alone |
|---|---|---|---|
| Wasm, P4, JIT-less hosts | yes, same mid | no | yes |
| warm-up | none | interpreter or baseline first | none |
| optimization time | offline, unlimited | in the run | offline |
| int32 vs float64 choice | from feedback, guarded | from feedback, guarded | only where provable |
| property access on maps | from feedback, guarded | from feedback, guarded | needs points-to analysis |
| behaviour unlike training | correct, generic until return | deopt and recompile | n/a (no speculation) |
| new machinery | profile recording and format; guards with in-function bailouts | the same, plus a run-time compiler, frame reconstruction, code memory | an interprocedural analysis |
| benefits other front ends | unboxing, inlining, profile-driven layout in mid | native only | an analysis per language |
| testability | deterministic; adversarial profiles | timing-dependent tier-up | deterministic |

### 3.6 Recommendation

**Option A, with option C as a complement, and option B left open for native targets later.** The profile proposes
what to speculate; facts the compiler can prove (tjs's dominating-branch facts today, `checks.ts`; interprocedural
argument types later) remove the guards they make unnecessary. Every piece A needs (feedback recording, guards,
bailouts, unboxed values, inlining of speculated calls, map checks) is also what a JIT tier would need, so A does not
close the door on B: a native JIT tier would add run-time recompilation on top of the same tjs. What A gives up is
re-specializing in the middle of a run; §5.1 and S7 (§7) say what replaces it.

> **Decision D1 (for the user):** adopt option A as apps/js's strategy for compiled-code speed, with static facts
> removing guards, and no JIT tier for now.

---

## 4. The profile

A profile is the record of what each operation of a program saw during a training run, keyed so that the compiler can
find, for an ign op, the feedback V8's bytecode assigned to it. This section fixes what is recorded, where, in which
format, and how it is used.

### 4.1 What a feedback slot records

V8's bytecode gives a feedback slot to every operation whose behaviour depends on types (the `[n]` operands in the
listing; ign's `slot`). The profile records, per slot, the facts the speculation of §5 can use. Per kind (*Proposed*):

| ign ops (slot kind) | recorded | V8's counterpart (§2.4) |
|---|---|---|
| `add` … `shr`, `inc`, `dec`, `neg`, `bitnot` (binary and unary) | the kinds of the operands seen (a bit set: Smi, HeapNumber, oddball, string, BigInt, receiver), the kinds of the results (Smi, HeapNumber, string), and whether Smi operands gave a non-Smi result | `BinaryOp:None / SignedSmall / SignedSmallInputs / Number / String` (values 0, 1, 3, 7, 16 observed) |
| `lt` … `strict_eq` (compare) | operand kinds | `CompareOp:SignedSmall / Number …` |
| `call`, `construct` | the targets by **function id** (§4.3) with a count each, whether one closure or many closures of one literal were seen, built-in targets by name | `Call MONOMORPHIC` (a JSFunction), `POLYMORPHIC` with `FeedbackCell[many closures]` |
| `get_named`, `set_named`, `define_own` | the receiver maps (as **map paths**, below) with a count each, up to 4 (more: megamorphic), the holder (own, or which prototype), the result kind | `LoadProperty MONOMORPHIC … LoadHandler(…field index…)` |
| `get_keyed`, `set_keyed` | receiver maps and their elements kind, key kinds (Smi index, string, symbol), out-of-bounds or hole seen | keyed IC states |
| `global_get`, `global_set` | whether the global's property cell was written after the program's initialization | `LoadGlobal… MONOMORPHIC <PropertyCell …>` |
| sites without a slot (`to_boolean`, `typeof`; V8's ToBoolean jumps have no slot) | operand kinds, keyed by site (§4.3) | none |
| per function | invocation count, loop back-edge count (hotness) | invocation count |
| per guard (from earlier compiled runs) | how many times each guard failed (§4.5) | deopt records |

A **map path** names a map independently of addresses and of the engine: the root map (an image root map by name,
such as the map of `{}` or of object literals with n in-object slots, or "the initial map of function F's instances"),
then the transitions in order (each a property key and its attributes), and the elements kind. CTK-JS-004's
transitions are deterministic (its design §5.2: a new map's field index is the next free one, and objects built by the
same additions share maps), so a map path determines the map's layout, and the compiler can compute a field's offset
from it. The same path can be computed from a V8 map (its descriptors, from `--log-maps`) and from a host object in
apps/js's interpreter (its own keys in order), which is what makes the three recorders below comparable.

### 4.2 Where it is recorded

Three places can record a profile. They differ in speed, in how faithful they are to compiled code, and in cost.

| recorder | speed (CTK-JS-008) | maps and targets | cost to build |
|---|---|---|---|
| apps/js's ign interpreter, on host values | about 114× Sparkplug (uu), so a training run must be small | operand kinds and call targets exact; maps as paths from host objects' keys | small: ign evals in TypeScript |
| instrumented compiled code (a **training build**) | near today's `ours` (1.24× Sparkplug), plus the recording | our own maps and call targets, exactly what production code will see | a lowering option, the feedback vectors of CTK-JS-007, a dump at exit |
| V8 itself, during the capture apps/js already runs | node's speed | V8's maps and targets; vectors are logged only when TurboFan compiles a function (`--log-feedback-vector`, TRACE-002 §2.3), so cold functions have none | a log parser (trace-repl's v8 domain has one) |

**Recommendation: the training build is the recorder; the ign interpreter records the same profile for tests; V8's
feedback is the external cross-check.** The training build is the only recorder fast enough to train at a realistic
size and faithful to our own heap. It is also most of what CTK-JS-007 already designs: feedback vectors per shared
function info, in the image, indexed by ign's slot numbers, with inline caches that move each named-load slot through
uninitialized, monomorphic, polymorphic and megamorphic states (CTK-JS-007 design-doc/01 §5.2, §5.3). The training build
adds, for arithmetic, comparison and call slots, a few instructions that OR the operand kinds into the slot's word, and
at exit writes the vectors out. The interpreter's profile is the oracle: for the same program and input, the two must
agree on kinds, targets and map paths, which tests the recording code the way ign's evals test compiled code today.
V8's feedback, joined by site key through trace-repl (§8), says whether our profile and V8's agree.

*Sketch* of the recording sequence for a binary slot in the training build (mid, around the generic op's call):

```text
  kind(x)   = x & 1 == 0 ? SMI : (map(x) == HEAP_NUMBER_MAP ? HEAPNUMBER : (is_string(x) ? STRING : OTHER))
              // each kind a bit from bit 1 up, so the word's low bit stays 0
  w         = load  vector + 8 * (2 * slot)          // the slot's first word (CTK-JS-007's layout)
  w        |= kind(a) | kind(b) << 8
  r         = call GenericAdd(a, b)
  w        |= kind(r) << 16
  store vector + 8 * (2 * slot), w                   // low bit 0: the collector reads a Smi and skips it
```

Map recording is CTK-JS-007's `LoadIC_Miss`; call recording stores the callee's shared function info (an image object,
which never moves) or a "many closures" mark.

**Writing the profile.** At exit, `_start` walks every shared function info that has a vector and writes the profile
through `fd_write`, to a file descriptor the host provides or, failing that, to standard error between two marker
lines. Maps in the vectors become map paths by walking back pointers (CTK-JS-004's `backPointer` field) to the root.

> **Decision D2 (for the user):** record profiles with instrumented compiled code (training builds), keep the ign
> interpreter's recorder as the test oracle, and use V8's feedback only as a cross-check.

### 4.3 Keys

A profile entry must find its op in a later compile of the same program, and must be joinable with V8's data. Both
needs are met by the keys TRACE-002 fixed for trace-repl's v8 and ctk domains (its §5.4, decision D8):

- **Function id**: the function's name, `#`, and the first 12 hex digits of the SHA-256 of its bytecode bytes as the
  listing prints them, with `.k` appended when the same name and digest occur more than once (the rank in the
  listing's order). apps/js's listing is V8's listing, so both sides compute the same id.
- **Slot key**: the function id, `/`, the feedback slot number. Every ign op with a slot has one, unique within its
  function.
- **Site key**: the function id, `@`, the bytecode offset; used for sites without a slot, and for guards and
  bailouts, which belong to an instruction.

apps/js's own function names (`f0`, `point#2`, `program.ts`) are not keys: they change when functions are added.

### 4.4 The file format

*Sketch*, `ctk-js-profile/1`, one JSON file per (program, training run). Digests and counts below are illustrative,
not output.

```json
{
  "format": "ctk-js-profile/1",
  "program": { "sha256": "…", "bytes": 634 },
  "v8": "12.4.254.21",
  "training": { "recorder": "ours-native", "commit": "…", "runs": 1, "label": "const N = 16;" },
  "functions": {
    "point#3f9a0c41d2e7": {
      "invocations": 4096, "backedges": 61440,
      "slots": {
        "0":  { "kind": "compare", "operands": ["smi"] },
        "2":  { "kind": "binary", "operands": ["smi", "heapnumber"], "results": ["smi", "heapnumber"] },
        "12": { "kind": "binary", "operands": ["smi"], "results": ["smi"] }
      }
    },
    "run#8b17e2a90c55": {
      "slots": { "11": { "kind": "call", "targets": [{ "fn": "point#3f9a0c41d2e7", "count": 4096 }], "closures": "one" } }
    },
    "hash#c01d9f2e4a10": {
      "slots": {
        "0": { "kind": "load", "key": "length", "receivers": [{ "string": "any" }], "results": ["smi"] },
        "6": { "kind": "load", "key": "charCodeAt", "receivers": [{ "string": "any" }],
               "holder": "String.prototype", "constant": { "builtin": "StringPrototypeCharCodeAt" } }
      }
    }
  },
  "maps": {
    "m1": { "root": "object-literal/4", "transitions": [["x", 0], ["y", 0]], "elements": "PACKED_ELEMENTS" }
  },
  "bailouts": [ { "site": "run#8b17e2a90c55@56", "guard": "overflow", "count": 1 } ]
}
```

Map paths are listed once under `maps` and named in slots by their key (`"maps": ["m1"]`). Operand and result kinds
are names, not V8's numbers, so a profile can be read and edited by hand for tests.

### 4.5 Versioning, merging, and the training size

- **Program changes.** A compile looks entries up by function id. A function whose bytecode changed has another id,
  so its old entries are ignored and it compiles generic (the behaviour of a slot with no feedback). Every other
  function keeps its profile. The compiler reports how many functions had a profile and how many were stale.
- **Merging runs.** Kinds and targets are sets: two profiles merge by union, counts by addition, so several training
  inputs give one profile. A slot that becomes megamorphic by merging stays megamorphic.
- **Bailout counters.** A specialized module counts, per guard, how often it failed, and writes the counts at exit in
  the profile's `bailouts` form. Merged into the training profile, they move the affected slots to the more general
  state (series' multiplication from Smi results to HeapNumber results) at the next compile. This is the offline form of
  V8's deopt-and-recompile loop (S7).
- **The training size.** series shows that a profile can depend on the size of the run: in a run of at most 46340 terms its
  multiplication never leaves int32. The benchmark therefore trains at a size of its own (§7.2), never at the timed
  size, and reports the self-trained build only as an upper bound.

### 4.6 How tjs reads it

`speculateWhole(module, { profile })` (*Proposed* option) looks up each ign op's slot key. A slot with no entry, or one
that never ran, keeps today's generic op: unlike V8, which deoptimizes on "Insufficient type feedback" (series, §2.4),
a compiled program has no later chance to learn, so unexecuted code stays generic and small. A function below a
hotness threshold (invocations plus back edges, relative to the program's total) is not specialized at all, which keeps
code size in proportion to where the time goes. Section 5 gives the rule for each kind of slot.

---

## 5. Speculation in tjs: guarded regions

### 5.1 From two versions to guarded regions

CTK-JS-002 gave a function two versions: an int32 version whose failed checks trap (the `bail` block of `lowerBody`,
`lower.ts`), and a generic version that the caller, in the host, runs instead. Its §4.9 decision 3 proposed, for whole
programs, that the int32 version's bail block call the generic entry with the original arguments, which is sound only
when nothing observable happened before the check. Real functions have effects before their first check (stores,
calls, output), so a general bailout must **resume** where the check failed, with the values live there.

The proposal: **one mid function, two regions.** A specialized function is compiled as its speculative region (the
code tjs speculated from the profile) followed by its generic region (today's generic code for the same ign). Each
guard in the speculative region has a cold edge to a **resume block** in the generic region, placed at the ign op whose
guard failed, whose block parameters are the ign values live there, converted to tagged. The generic region then runs
to the function's return. No frame is rebuilt and no runtime is involved: a bailout is a jump inside one function.

```text
  point#call(closure, receiver, newTarget, argc, argv)                          (Proposed)
  ┌─────────────────────────── speculative region (hot) ────────────────────────────┐
  │ entry: crf = untag_float64(cr) ──fail──┐                                         │
  │ loop(k: i32, zr: f64, zi: f64): …      │                                         │
  │   k1 = checked_int32_add k, 1 ──fail───┼──┐                                      │
  │ exit: ret int32_to_tagged(k)           │  │                                      │
  └────────────────────────────────────────┼──┼──────────────────────────────────────┘
                   box live values (cold)  │  │  box k, zr, zi (cold)
  ┌─────────────────────────── generic region (cold) ───────────────────────────────┐
  │ resume@0(cr, ci)  ◀────────────────────┘  │                                      │
  │ resume@82(k, zr, zi, cr, ci) ◀────────────┘                                      │
  │ … today's generic code: GenericMultiply, GenericAdd, … ; ret tagged              │
  └──────────────────────────────────────────────────────────────────────────────────┘
```

Three properties make this shape attractive:

- **It is all SSA in one function.** The resume edges are ordinary edges with block arguments, so mid's verifier,
  interpreter, optimizer and backends need nothing new. The generic region is marked cold (`COLD`), so the backends lay
  it out last and the inliner does not count it (`hotSize` in `opt/inline.ts` skips cold blocks).
- **Inlining composes.** When a specialized callee is inlined, its generic region comes along; a bailout inside the
  inlined callee resumes in the callee's generic copy, which returns a tagged value to the caller's continuation, where
  the caller's own guard (on the call's result representation) decides whether the caller continues speculatively or
  bails out in turn. No inlined frames have to be reconstructed.
- **tjs already has the op.** `frame_state {func, offset, mode}` exists with modes `restart` and `resume` ("step 10 adds
  states at bytecode offsets with the live registers (mode 'resume')", `tjs.ts`); this design uses `resume`.

Two kinds of resume point are needed, as V8 has eager and lazy deopts. A guard on an op's *operands* resumes **before**
the op (nothing of it happened). A guard on the *result* of an op that has effects (a call whose result is not in the
speculated representation) resumes **after** it, with the result among the live values.

What the design gives up against a JIT: once a call has left the speculative region, it stays in the generic region
until it returns. A loop that bails out in its first iteration runs generic for all the others. Two remedies, both
later: re-entry at loop headers (the generic region's loop header tests whether the live values fit the speculative
representations again and, if so, jumps back) and the bailout counters of §4.5.

*Alternatives:*

| | restart at entry (CTK-JS-002 §4.9) | separate resume entries | one function, two regions (chosen) |
|---|---|---|---|
| sound with effects before the guard | no | yes | yes |
| new calling convention | no | an entry per resume point, live values passed in memory | no |
| generic code shared between callers | yes | yes | no: copied, cold |
| bailouts in inlined callees | restart which frame? | need frame reconstruction | compose (above) |
| optimizer sees both | no | no | yes |

The price of the chosen shape is code size: every specialized function is about twice its generic size, cold half
included, and an inlined callee brings its generic copy. The hotness threshold of §4.6 limits it to hot functions.

> **Decision D3 (for the user):** bailouts as in-function jumps into a generic region of the same function (resume
> points before or after the failing op), rather than restart-at-entry or separate resume entries.

### 5.2 Representation selection

Given the profile, tjs chooses a representation for every value: `int32`, `float64`, `bit` or `tagged`. The rule per
op reads the slot (*Proposed*; V8's SimplifiedLowering makes the same choices from its own feedback):

| feedback of a binary or compare slot | operation | guards on operands | result |
|---|---|---|---|
| operands and results only Smi | `checked_int32_*` (today's ops) | `untag_int32` (is a Smi) | int32 |
| operands Smi or HeapNumber | `float64_*` (*Proposed* ops) | `untag_float64` (a Smi converted, a HeapNumber loaded, else bail) | float64 |
| the result only reaches a truncation (`\| 0`, `& m`, `>> k`, `>>> 0`), operands int32 | wrapping `int32_*` where exact (add, sub; mul when one operand's magnitude is at most 2^21) | `untag_int32` | int32, no overflow check |
| strings, oddballs, receivers, BigInt, or no feedback | today's generic op | none | tagged |

Block parameters take the most general representation their incoming values need (an int32 constant 0 meeting
float64 values becomes 0.0, as `zr = 0` in mandel), and conversions are explicit ops: `int32_to_float64`,
`int32_to_tagged`, `float64_to_tagged` (allocates unless the double is a Smi value), and the guarded `untag_int32` and
`untag_float64`. With apps/js's i64 tagging a Smi holds exactly an int32 (the value in the high half, `heap.ts`), so
`int32_to_tagged` is a shift and never allocates.

The truncation row is what TurboFan did in strbuild's `hash` (§2.4): `h * 31 + c` saw `Number` results, but every use
of the sum is `| 0`, so the sum is computed with wrapping int32 operations. The condition on multiplication keeps it
exact: the double product of two int32s can pass 2^53, where its low 32 bits are no longer those of the exact product;
a product with a factor of at most 2^21 in magnitude stays below 2^52.

### 5.3 int32 speculation

**IR.** Today's checked ops (`checked_int32_add {checks}` and its kin, `tjs.ts`) with a `frame_state` of mode `resume`
in place of `restart`, plus *Proposed* `untag_int32 (x, fs)`: a tagged value to an int32 if it is a Smi, else a
bailout.

**Guard.** `untag_int32`: the low bit of the word is 0 (a Smi); the value is the high half. Overflow, minus-zero and
remainder checks as `CHECK_TESTS` in `lower.ts` makes them, with mid's overflow predicates.

**Bailout.** To the resume block before the op, with the operands (re-tagged: an int32 is a Smi) and the other live
values.

**Collector.** int32 values are not roots: they are not marked `GC_ROOT`, so the precise gcroots pass neither saves nor
reloads them. A function computing in int32 between calls has fewer root-stack words per call than today's, often none.

**Worked example: fib.** Today (§2.3), `fib#call` reads its argument from the root stack, calls `GenericLessThan`,
loads the callee twice with `LoadContextSlot`, calls `GenericSubtract` twice and `CallFunction` twice (indirect,
through the table, with the argument written to the root stack each time), and `GenericAdd` once: 18 root-stack stores
and 10 loads. The profile says (V8 agrees, §2.4): slots 0, 1, 2 and 5 Smi, the two calls monomorphic to `fib`.
Proposed tjs (*Proposal*, in tjs's printed form):

```text
fn fib(%closure, %receiver, %n) {                     // a direct entry (§5.5); %n tagged
  entry:
    %fs0 = frame_state resume fib@0 (%closure, %n)
    %ni  = untag_int32 %n, state=%fs0                  // bail: resume@0 with %n
    %c   = int32_lt %ni, 2
    br %c, base(), rec()
  base:
    ret int32_to_tagged %ni
  rec:
    %a   = int32_sub %ni, 1                            // no check: %ni >= 2 here (checks.ts facts)
    %r1  = call_direct fib (%closure, undefined, int32_to_tagged %a)   // known callee: no guard
    %fs1 = frame_state resume fib@24 (%closure, %n, %r1)              // after the call
    %r1i = untag_int32 %r1, state=%fs1
    %b   = int32_sub %ni, 2
    %r2  = call_direct fib (%closure, undefined, int32_to_tagged %b)
    %fs2 = frame_state resume fib@38 (%r1, %r2)
    %r2i = untag_int32 %r2, state=%fs2
    %s   = checked_int32_add %r1i, %r2i, checks=overflow, state=%fs2   // bail: resume before the Add
    ret int32_to_tagged %s
  // generic region (cold): resume@0, resume@24, resume@38 → today's generic code
}
```

The callee is known without a guard (the immutable context slot, `knownCallee`), so the call is a direct call of
`fib`'s direct entry (§5.5), and no argument area is written. What remains per call is TurboFan's own shape for `fib`
(§2.4: `CheckedInt32Add 1, CheckedInt32Sub 2`, two direct calls): a Smi test on the argument and on each result, the
arithmetic, and the calls.

### 5.4 Unboxed float64

**IR.** *Proposed* tjs ops `float64_add`, `float64_sub`, `float64_mul`, `float64_div`, `float64_mod`,
`float64_lt`/`le`/`eq`…, `float64_neg`, and the conversions of §5.2. mid already has every operation these lower to
(`f64.add`, `f64.mul`, `f64.div`, `f64.lt`, `f64.convert_i32_s`, `f64.load`, `f64.store`, … in
`packages/mid/src/opcodes.ts`), f64 block parameters (`typedParams`), and every backend allocates f64 values in
floating-point registers (x86-64's `XMMS`, AArch64's `v` registers, Wasm's f64 locals). `%` on doubles calls
`Float64Mod` (generic.rtq), an rtq function on machine values: no allocation, no roots.

**Guard.** `untag_float64(x)` (*Proposed* lowering):

```text
  if (x & 1) == 0:                          // a Smi
     return f64.convert_i32_s(i32.wrap_i64(x >> 32))
  p = i32.wrap_i64(x)                       // the tagged pointer; the object starts at p - 1
  if i64.load(p - 1) != HEAP_NUMBER_MAP:    // the map word (offset 0), against the HeapNumber map's tagged address
     bail
  return f64.load(p - 1 + 8)                // HeapNumber's value (mid prints offset=7 from p)
```

**Bailout.** As for int32; the float64 values live at the resume point are boxed with `float64_to_tagged` on the cold
edge. Each box may allocate and so collect; the precise pass saves the tagged values live across it, including values
boxed just before, as for any call.

**Collector.** float64 values are never roots, and mid never treats an f64 as a pointer (`gcroots.ts`: floats are not
candidates even in the conservative mode). The address computed in `untag_float64` is a derived pointer, used by the
load right after it, with no collecting call in between, so the precise pass's rule (no derived pointer live across a
collecting call) holds by construction. Every HeapNumber not allocated is one collecting call fewer.

**Backends.** On x86-64 every XMM register is caller-saved (`x64/target.ts` allocates `xmm0`–`xmm14`; the internal
convention saves none), so an f64 live across a call that is not inlined is spilled and reloaded around it. On AArch64
the low halves of `v8`–`v15` are callee-saved (`a64/abi.ts`). Inlining removes most such calls from hot loops; the rest
is toolkit work (§6). On RV32 doubles are computed in software (`rv32/rom-f64.ts`); unboxing still removes the heap
traffic.

**Worked example: mandel's `point`.** Today: §2.3 (six `GenericMultiply` calls, `GenericAdd` with five calls on its
double path, 115 root-stack stores in the optimized function). The profile: slots 0 and 12 Smi, every other slot Smi or
HeapNumber (V8's `BinaryOp:Number`). Proposed mid of the loop, after tjs and mid's optimizer (*Proposal*, mid's printed
form, guards and resume edges abridged, nested operations written inline):

```text
  entry:
    … %crf = untag_float64(%cr), %cif = untag_float64(%ci)     // two guards, resume@0 on failure
    jump loop(i32 0, f64 0.0, f64 0.0)
  loop(%k: i32, %zr: f64, %zi: f64):
    %c1 = i32.lt_s %k, 50
    br %c1, test(), exit(%k)
  test:
    %zr2 = f64.mul %zr, %zr
    %zi2 = f64.mul %zi, %zi
    %m   = f64.add %zr2, %zi2
    %c2  = f64.le %m, 4.0
    br %c2, step(), exit(%k)
  step:
    %t   = f64.add (f64.sub %zr2, %zi2), %crf                 // GVN reuses zr*zr and zi*zi
    %zi1 = f64.add (f64.mul (f64.mul 2.0, %zr), %zi), %cif
    %k1  = i32.add %k, 1                                      // no overflow check: k < 50 (checks.ts facts)
    jump loop(%k1, %t, %zi1)
  exit(%k):
    ret i64.shl (i64.extend_i32_s %k), 32                     // int32_to_tagged: a Smi
```

There are no calls, no allocations and no root-stack traffic in the loop: the same operations as TurboFan's `point`
(`Float64Mul 3, Float64Add 6, Float64Sub 1` after its LoadElimination merged the repeated products, §2.4 and TRACE-002
§2.7). The repeated products at bytecode offsets 15/37 and 21/43 merge in mid's GVN, since they are pure f64
operations on the same values.

### 5.5 Calls and inlining

**Direct entries.** Whole programs give every function one entry, the uniform `#call(closure, receiver, newTarget,
argc, argv)`. *Proposed:* every function also gets CTK-JS-002's direct entry, `f(closure, receiver, a0, …, an-1) →
tagged` (design-doc/02 §4.5, item 1), its declared parameters as tagged values; the uniform entry becomes an adapter
that reads the arguments and calls the direct one, as CTK-JS-002 designed it. A direct call writes no argument area, so
the only root-stack words it needs are those of the values live across it, and mid's inliner can inline it.

**Call-target guards.** A call slot's feedback selects the call's lowering (*Proposed*):

| feedback | guard | call |
|---|---|---|
| callee known statically (immutable context slot, `knownCallee`) | none | direct |
| one closure of function F, or many closures of F (V8's `FeedbackCell[many closures]`) | `callee` is a JSFunction whose shared function info is F's: one load, one compare with an image constant (SFIs are image objects and do not move); closures are made at run time, so the closure itself is never a constant | direct, `callee` passed as `closure` |
| 2 to 4 functions | a chain of SFI tests | one direct call per target, joined |
| a built-in (`String.fromCharCode`, `charCodeAt`) | the SFI test against the built-in's | the built-in's rtq code called directly, or an intrinsic (§5.6) |
| more, or no feedback | none | `CallFunction`, as today |

A failed guard resumes before the call, in the generic region, which calls through the table.

**Inlining.** Once calls are direct, mid's inliner (`inlineCalls`, callees up to `OPT_MAX_CALLEE` = 40 hot values)
inlines small speculated callees. mandel's `point` after §5.4 is a loop of about thirty hot values, its generic region
cold, so it is inlined into `run`, as TurboFan inlines it (§2.4). Recursive callees (`fib`) are not inlined
(`selfLevels: 0` in the pipeline), which is also TurboFan's choice for `fib`.

**Result representations.** A direct entry returns a tagged value. An int32 result is a Smi (a shift, no allocation);
a float64 result is boxed unless the call is inlined. A *specialized* direct entry with unboxed parameters and a
`(f64, tagged)` result pair (mid supports multiple results: the boundary entry `f#entry` returns `(kind: i32, value:
f64)`, `boundary.ts`) would avoid the box for double functions that are not inlined; it is an open question (§9.3),
not part of the first tickets.

**Worked example: closures.** `run` calls `compose(add3, adder(i & 15))` and then `f(i)`, where `f` is a new closure of
`compose`'s inner function in each iteration. Today (§2.3), `run#call` makes six `CallFunction` calls per iteration and
`f1#call` (compose's inner function) two more, all indirect. With feedback (V8's: `adder` and `compose` monomorphic,
`f(i)` many closures of one literal, `inc()` monomorphic), every call becomes an SFI guard and a direct call; the small
callees (`adder`'s inner `(x + k) | 0`, compose's inner `g(f(x))`) are inlined, which leaves the closure and context
allocations (§5.7).

### 5.6 Property access specialized on a map

This part depends on CTK-JS-004 (maps, transitions, fast-mode properties; designed, on branch `ctk-js-004/objects`) and
CTK-JS-007 (feedback vectors and inline caches; designed). It is the static counterpart of CTK-JS-007's inline caches:
where an inline cache compares the receiver's map with the map cached in the feedback slot at run time, a specialized
access compares it with the map the profile named at compile time, and loads the field at an offset known at compile
time.

**Where the expected map comes from.** A map check needs the expected map's address. Two cases (*Proposed*):

- **Maps rooted in the image** (object literals' root maps, `{}`'s map, array maps by elements kind, the maps of
  built-in objects and prototypes): the compiler builds every profiled map path rooted there **into the image**, with
  the transitions between them, so that the runtime's transitions (CTK-JS-004's transition search) reach those very
  objects. The check is then `map == image constant`. Image objects are never moved or freed (CTK-JS-005 §5.2), so the
  constant stays valid across collections.
- **Maps made at run time** (initial maps of constructors, made on the first `new`, whose prototype object exists only
  at run time): the image holds a **map cell** per profiled path, a word the runtime fills when it creates a map with
  that path (the runtime's map-creating builtins compare a new map's path with the profiled ones when its back-pointer
  chain starts at a profiled root). The check loads the cell (an image field, updated by the collector like CTK-JS-007's
  vectors) and compares. The loaded map is a tagged value, marked `GC_ROOT`, so the precise pass keeps it correct across
  collecting calls.

**IR.** *Proposed* tjs ops: `check_maps (o, fs) {maps}` (bail unless `o` is a heap object whose map is one of the
listed ones), `load_field (o) {offset or property-array index, rep}`, `store_field (o, v) {…, barrier}` (the op
CTK-JS-005 §5.4 names), `load_global_cell {cell}` (the cell's value, guarded by "not the hole", CTK-JS-007 §5.4), and a
check that a prototype has not changed, for properties found on a prototype (how that check is made is open question 2,
§9.3).

**Guard and bailout.** `check_maps` fails to the resume block before the access, where the generic region does the
lookup (or CTK-JS-007's inline cache, whose miss path handles any map).

**Polymorphism.** Two to four maps: a chain of compares, each followed by its own field load, joined; more than four:
megamorphic, the generic access.

**Collector.** Field loads compute an address from the receiver (a derived pointer) and load at once. Stores into a
field of an existing object call the write barrier (CTK-JS-005 §5.4; `WriteBarrier` is inlined by mid). A store that
transitions the map stores the new map (an image constant or a cell's value) and, when the property array must grow,
takes the generic path.

**Strings and built-in methods.** Strings have maps too (V8's `CONS_ONE_BYTE_STRING_TYPE` in §2.4; CTK-JS-003's string
classes in apps/js). A `length` load whose receivers were all strings becomes `check_string` and a load of the length
field; a method load whose holder is a built-in prototype and whose value is a built-in (`charCodeAt`) becomes a
constant behind the prototype check, and the call of that constant becomes the built-in's rtq code called directly, or
an intrinsic tjs op (`string_char_code_at`) whose lowering handles flat strings inline and calls the rtq builtin
otherwise.

**Worked example: strbuild's `hash`** (*Proposal*):

```text
preheader:
  check_string %s                 ── bail: resume before `s.length` (hoisted: %s is loop-invariant)
  check_prototype String.prototype.charCodeAt   ── unchanged since initialization (§9.3, question 2)
loop(%i: int32, %h: int32):                     // h: int32 by truncation (§5.2)
  %len = load_field %s {String.length, int32}
  %c1  = int32_lt %i, %len
  br %c1, body(), exit(%h)
body:
  %cc  = string_char_code_at %s, %i             // flat string: a load; a cons string: the rtq builtin flattens
  %h1  = int32_add (int32_mul %h, 31), %cc      // wrapping: the sum only reaches `| 0`
  jump loop(int32_add %i, 1, %h1)
```

Today the same loop calls `GetProperty` twice and `CallFunction` once per character, plus `GenericMultiply`,
`GenericAdd` and `GenericBitwiseOr` (§2.3). TurboFan's `hash` (§2.4: `StringCharCodeAt 2, StringLength 1, CheckString
1, Int32Mul 1, Int32Add 2`) has this shape. Keeping the checks out of the loop needs mid to know that nothing in the
loop writes a string's length or a prototype: §6's alias classes.

> **Decision D4 (for the user):** expected maps as image constants for image-rooted map paths and as map cells for maps
> made at run time (rather than, for example, making every map non-moving, or always comparing with the feedback
> slot's map as CTK-JS-007's caches do).

**Elements kinds.** CTK-JS-004 left out V8's Smi and double elements kinds and unboxed double fields (its design §5.5:
"V8's Smi and double kinds exist for unboxed speed and are left out (principle 1)"). With speculation, they are where
the next speed is for array and object kernels (n-body's double fields, a sieve's Smi array): an element of a
`PACKED_DOUBLE_ELEMENTS` array, read behind an index guard, is a float64 with no HeapNumber at all. Adding them changes
CTK-JS-004's object model and the collector's visitors.

> **Decision D5 (for the user):** whether to add Smi and double elements kinds and double field representations to
> CTK-JS-004's object model, as a later ticket (S8), once object kernels are in the benchmark set.

### 5.7 Escape analysis for heap numbers

With §5.4, a double is a HeapNumber only where a tagged value is required: stored into the heap, passed to a generic
op or an unspecialized call, returned through a tagged result, or live at a resume point. Escape analysis for heap
numbers is then a tjs pass on conversions (*Proposed*):

- `untag_float64(float64_to_tagged(x))` is `x`, and `untag_int32(int32_to_tagged(x))` is `x`: a box followed by an
  unbox disappears (most of what inlining a double function leaves behind).
- **Box sinking.** A `float64_to_tagged` moves to the uses that need a tagged value, on the paths that reach them; a
  box used only on a cold path (a resume edge) is made only there; a box with no tagged use is removed.
- **Phi splitting.** A block parameter that is tagged only because one incoming value is boxed, while its uses unbox
  it, becomes a float64 parameter, and the boxing moves to that one edge.

**Collector.** Every box removed is an allocation removed, hence a collecting call removed, hence fewer roots saved
around calls. A box that remains is `AllocateHeapNumber` (its inline bump path, or the cold call) as today.

**Worked example: series** (*Proposal*): `pi += sign / (2 * k + 1)`, with `pi` and `sign` float64 block parameters and
`k` int32. Today every `+=` allocates a HeapNumber (`GenericAdd` → `NumberAdd` → `AllocateHeapNumber`), three per
iteration plus the divisions'. After §5.4 and this pass, `pi`, `h` and `q` stay in f64 registers across the loop and are
boxed once each after it, for `4 * pi + ' ' + h + ' ' + q`, a string concatenation that stays generic.

**Contexts and closures (later).** TurboFan keeps two `Allocate` nodes in closures' `run` after inlining `adder` and
`compose` (§2.4). Scalar replacement of contexts and closures that do not escape an inlined region is a larger
analysis (stores into fresh objects, loads from them, the write barrier); S5 lists it as optional, measured against
closures.

### 5.8 The collector, summarized

| value | root? | rule |
|---|---|---|
| tagged (representation `tagged` in tjs) | yes, `GC_ROOT` | saved to the root stack across collecting calls and reloaded (today) |
| int32, float64, bit | no | live in registers or spill slots; the collector never sees them, and they point nowhere |
| addresses derived from a tagged value (map word, field, HeapNumber value, string length) | no | used at once by a load or store; never live across a collecting call (CTK-JS-005 §5.3's invariant, checked under `TK_CHECKS` by the precise pass, before the optimizer) |
| image constants (maps built into the image, SFIs, feedback vectors) | not needed | never move |
| map cells, maps held by feedback vectors | fields of image objects | updated by the collector through the card table and barrier (CTK-JS-005 §5.4) |
| values boxed on a resume edge | yes, once boxed | each box may collect; the precise pass treats it as any call |

One gap: the derived-pointer check runs with the precise pass, before the optimizer. Speculation creates many more
derived addresses than today's code, and the optimizer could in principle keep one live across a collecting call (by
merging two address computations on opposite sides of a call). §6 adds the check after the optimizer.

### 5.9 As built: guards at definitions, signatures from the static types (CTK-JS-014, 2026-12-09)

CTK-JS-013 landed static number types (`numbers.ts`) and direct entries before this ticket's guarded code. Speculation
is built on top of them, and three choices of §5.1–§5.4 changed in the building. D3 stands: a bailout is a jump into a
cold generic region of the same function.

**Two type maps.** `numberTypes` runs twice:

- T0 is CTK-JS-013's static types, which are facts.
- T1 is the same fixed point with a profile. An ign value whose T0 rule gives `number` or `any`, and whose profile says
  narrower, is **narrowed** at its definition:
  - result kinds only Smi give `int32`;
  - only Smi and HeapNumber give `number`.
  - A value without result feedback, such as a declared parameter, is narrowed from the operand feedback of its uses
    instead: every use with operand feedback saw only Smis, or only numbers.
  - Block parameters are never narrowed. They take the join of their incoming values, as in T0.

  The set of narrowed values, G, is what needs a guard. T1 ⊑ T0 holds pointwise, so every conversion from the
  speculative region to the generic one widens: int32 to float64 or tagged, float64 to tagged.

**Guards at definitions.** §5.2 placed checks on operands, at each use. Here each value of G is guarded once, where it
is defined, and every use after that sees the narrow representation.

| what | the guard | bails |
|---|---|---|
| an arithmetic op whose T1 operands are int32 and whose result is narrowed to int32 | `checked_int32_*` (today's checked ops, CHECK_TESTS) | before the op, with its operands |
| any other op in G | the op as T0 would compute it, then `checked_float64_to_int32`, `untag_int32` or `untag_float64` | after the op, with its result |
| a declared parameter in G | the same conversion, at the function's entry | at the generic region's entry |

`untag_int32` also accepts a HeapNumber that holds an int32 (§8.1). The function's guard is `bailout_state {to}`,
which lists the live values and names the resume block. It replaces `frame_state {mode: resume}`: the tjs code is
the same, and the target is a block of the same function, not an interpreter frame.

**Signatures stay T0.** A direct entry's parameter and result representations come from T0, not T1, for two reasons:

- A caller's generic region passes T0 values. It has nowhere to bail to, so it must not have to guard an argument.
- A callee's generic region returns T0 values.

What T1 knows about a call crosses the boundary as guards instead:

- the callee narrows its parameters at entry;
- the caller narrows the call's result after it, from the call slot's result kinds.

§5.3's fib, with an int32 parameter and an int32 result in its signature, would need a guard on every generic path
that reaches the boundary. These guards are cheaper and sound.

**Where an int32 pays.** CTK-JS-013's doubles compute without calls, so `number` → int32 is worth its guard only
where the value is a remainder, or reaches (through arithmetic and block parameters) a bitwise op, a remainder or a
keyed access. A Smi-only `any` that does not pay becomes a double; its untag is as cheap. Without this rule fib got a
guard at entry, two result guards and four conversions per call, where its static code has no check at all.

**Calls (S4).** A call whose slot saw one function of the program (all its calls, one or many closures) is guarded by
`check_closure` (the runtime's `IsClosureOf`: a JSFunction with that shared function info) and becomes a direct call.
Its result has the callee's signature type.

**Failed guards fed back (S7).** With `countBailouts`, every bailout state has a counter in an image ByteArray,
incremented on the way to its resume block. `DumpBailouts` prints the nonzero ones at exit. `withBailouts` adds them
to the profile under each guard's site: the function key and the op's bytecode offset, or `entry`. The next compile
narrows nothing at those sites.

**The generic region.** It is made only for the ign blocks that some resume block reaches.

- Each of its blocks takes, as block parameters, the ign block's own parameters plus every ign value live into it, at
  T0's representations. The region therefore needs no dominance from the speculative code: every value it uses is a
  parameter, a constant (made again) or a parameter of the function.
- A resume block takes the values live at its guard, at their T1 representations. It converts them to T0's and jumps
  to the generic region's block for the guard's ign block, from the resume point on.
- That block runs to the next resume point of its ign block, so every op appears in the region at most once. A first
  version copied the rest of the block into each resume block, which is quadratic. Under a profile of Smis only, one
  function's assembly grew too long for the x86-64 emitter.
- Both kinds of block are marked `COLD`.

**Not speculated (for now):**

- functions with an exception handler (`catch_branch`). Splitting a block at a guard would separate its throwing ops
  from the handler edge;
- functions below the hotness threshold, or without feedback that narrows a value.

*Alternatives considered:*

- Guards on operands at each use (§5.2). This converts once per use, and a loop phi of a parameter and an int32 would
  convert on every iteration.
- T1 signatures. These are unsound for a generic caller, as above.
- A generic region in dominance form, sharing the speculative region's values. A resume edge enters the region in the
  middle, so a value of a dominating block may never have been computed on that path.

---

## 6. What it implies for mid and the backends, and what stays apps/js's

AGENTS.md's rule applies: a toolkit change an app needs goes into the toolkit with its own test. The split below puts
into the toolkit what any front end with dynamic types or with profiles would use.

**Toolkit (packages/mid, packages/backend):**

| work | why | other front ends that gain |
|---|---|---|
| alias classes on loads and stores (a side-table tag such as "map word", "string length", "field at offset k of a JS object", "C type T") so that GVN and LICM can move a load past stores of other classes | map checks and field loads hoisted out of loops (§5.6), HeapNumber value loads; today `alias.ts` treats every address not based on a static object, a slot or a `noalias` parameter as possibly aliasing ("TBAA is not done (design §4.3: deferred)") | C (type-based alias analysis, deferred since CTK-015) |
| profile-weighted inlining: `inlineCalls` taking a weight per call site, so that hot sites get a larger budget than `OPT_MAX_CALLEE` and cold ones none | inlining the speculated callees that matter | C, with CTK-028's call counts (`instrument/profile.ts`) |
| profile-driven cold marking and block layout | generic regions and unexecuted paths cold | C |
| the derived-pointer verifier as a check of its own, run after `optimizeMid` under `TK_CHECKS` | §5.8's gap | any front end on the precise collector |
| x86-64: callee-saved XMM registers in the internal calling convention, or a spill heuristic for f64 values across calls | doubles live across calls that are not inlined (§5.4) | C and Wasm compiled natively, with doubles |
| f64 block parameters and multi-value results covered by tests on every backend, RV32's software floating point included | §5.4, §5.5 | all |
| later, if a second dynamic front end needs it: the two-region construction (copy a function's body into a cold region, add resume edges with converted values) as a mid utility | §5.1 is built in apps/js first | a future dynamically typed front end |

**apps/js:**

- the profile: recording in training builds (with CTK-JS-007's feedback vectors), the ign interpreter's recorder, the
  file format, merging, bailout counters (§4);
- tjs: the ops of §5 (`untag_*`, `float64_*`, the conversions, `check_maps`, `load_field`, string intrinsics),
  representation selection, the two-region construction, box elimination;
- rtq: the Number fast paths in the generic builtins (S0), the map paths and map cells, the slow paths of string
  intrinsics;
- the image: profiled maps built in, map cells;
- the benchmark: training builds and the `ours-pgo` builds in tools/bench-js (§7.2).

---

## 7. The ticket sequence

### 7.1 The tickets

Ticket numbers are given when the tickets are created; S0 to S8 name them here. Each ticket is gated on correctness
(apps/js's tests in both modes, the corpus and the ladder, the `bench-js` checksums on x64 and arm64, and from S2 on the
adversarial profiles of §9.1) and measured, not gated, on speed.

| | ticket | builds | depends on | expected effect on CTK-JS-008's kernels (estimates) |
|---|---|---|---|---|
| S0 | generic fast paths and known calls | Number × Number paths in `GenericAdd`, the comparisons and the other generic builtins, before `ToPrimitive` (one call, or an inline f64 operation and allocation, instead of five calls); direct entries in whole programs and direct calls of statically known callees (`knownCallee`) | none (no profile) | mandel, series: fewer calls per double op, allocations unchanged; fib, collatz, primes, gcd: direct instead of indirect calls. A direction, not a target |
| S1 | profiles | training builds (feedback recording in compiled code, on CTK-JS-007's vectors, or vectors of their shape if CTK-JS-007 has not landed), the dump at exit, `ctk-js-profile/1`, the ign recorder and the agreement test, merging; a training step in `bench-js` | CTK-JS-007's vectors if available | none on run time; the training build's own slowdown is reported |
| S2 | guarded regions and int32 | representation selection (int32 and bit), `untag_int32`, resume frame states, the two-region construction, bailout counters, the `--profile` compile option, the derived-pointer verifier after the optimizer | S1 | loop, collatz, primes, gcd, fib, the integer parts of closures and hash; the target is full node's order of magnitude on loop, collatz and fib (today 5.8×, 6.0×, 3.4× on uu) |
| S3 | float64 | the float64 ops and conversions, `untag_float64`, truncation, box elimination at conversions | S2 | mandel and series: the largest change of the sequence, since their loops lose every call and allocation (§5.4, §5.7) |
| S4 | calls and inlining | call-target guards, direct entries for speculated calls, profile-weighted inlining (toolkit) | S2 (S3 for mandel) | mandel (`point` into `run`), closures, collatz and primes (`steps`, `isPrime` inlined), fib (direct calls with Smi arguments) |
| S5 | escape analysis | box sinking and phi splitting (§5.7); optionally contexts and closures | S3, S4 | series' and mandel's remaining boxes; closures, if contexts are done |
| S6 | map-specialized access | profiled maps in the image, map cells, `check_maps`, field loads and stores, global cells, string intrinsics, alias classes (toolkit) | CTK-JS-004, CTK-JS-007, S2 | strbuild, numstr (`charCodeAt`, `length`), and the object kernels CTK-JS-008 plans to add (n-body, Richards, DeltaBlue) |
| S7 | the offline feedback loop | bailout counters merged into profiles; re-entry at loop headers if measured worth it | S2 | robustness: a kernel trained small (series) loses its bailout at the next compile |
| S8 | elements kinds and double fields (if D5) | Smi and double elements kinds, the double field representation | S6 | array and object kernels with doubles |

Toolkit work goes into the ticket that first needs it: the derived-pointer verifier into S2, profile-weighted inlining
into S4, alias classes into S6, x86-64 callee-saved XMM registers into S3 or S4 if measurement shows spills around
calls.

S0 comes first because it needs no profile, is small, and changes the baseline every later ticket is measured from.
int32 (S2) comes before float64 (S3) because int32 exercises the whole guard and bailout machinery on the simplest
representation, with today's checked ops.

> **Decision D6 (for the user):** the ticket order S0 to S8, in particular S0 before the profile work, and S6 waiting
> for CTK-JS-004 and CTK-JS-007.

### 7.2 How each is measured

CTK-JS-008's protocol, unchanged in its method (from source, its design §6 and §11): `tools/bench-js/uu.sh LABEL
--rounds 5` on uu's reserved CPU (gated's `bench/timed`), and on bling the detached script with `tools/bench-js/bench.ts`;
the run time is the in-process time (native: the wall time) less the build's `js/startup`; the report gives ratios to
`node-sparkplug` and `node` per kernel and their geometric means; every cell's output must equal node's. What this
design adds (*Proposed*, in S1):

- **Builds.** `ours-pgo` (native) and `ours-pgo-wasm`: compiled with a profile from a training run of the same kernel
  at its **train n**, a size of its own between `check n` and the timed `n`. `ours` stays the speculate-nothing build,
  so each report shows both. For one run, series' train n is chosen at most 46340 on purpose, to show what a
  mistrained slot costs.
- **Self-trained upper bound.** `ours-pgo-self`, trained at the timed n, in a separate table and never in the
  geometric means.
- **Bailout counts.** Each `ours-pgo` cell records which guards failed and how often (the bailout counters), so that a
  slow cell can be explained.
- **Re-baselining.** Each ticket's report includes `ours` and node at its own starting commit (§2.2's caution).
- **Code size.** The size of each kernel's module (Wasm bytes, native object bytes) for `ours` and `ours-pgo`, since
  the two-region shape grows it.

---

## 8. V8 evidence (open)

This section is **open**. It will be filled once trace-repl's v8 domain (TRACE-002) works on V8 data from these
kernels, as the user asked. For each decision it says what the domain should show to confirm the decision or change
it. The observations of §2.4 were made by hand with this ticket's scripts; they are the starting point, not the
evidence this section waits for.

| decision | what trace-repl should show, per kernel | would confirm | would change it |
|---|---|---|---|
| D1 (AOT with a profile) | every check node in TurboFan's last graph phase (`CheckMaps`, `CheckClosure`, `CheckedTaggedToFloat64`, `CheckedTaggedSignedToInt32`, `CheckString`, …) with its origin chain to a bytecode offset and a feedback slot | every check derives from feedback a training run records | checks that depend on facts only a running program has (an object's identity, a value that changes from run to run), which a profile cannot carry |
| D2 (record in training builds) | V8's feedback per slot key, joined with our training build's profile for the same program and size | agreement on kinds, targets and map paths | systematic disagreement (a slot V8 sees as `Number` and we as Smi), which would point to a recording bug or a difference in the object model |
| §5.2 to §5.4 (representations) | the `Float64*`, `Int32*`, `Word32*` nodes after SimplifiedLowering, each with its bytecode offset, beside our tjs representation for the same site (the ctk domain, TRACE-002 §6) | the same representation at each site | sites where TurboFan truncates (as in `hash`) and our rule does not, or the reverse |
| §5.5 (inlining) | TurboFan's `inlinings` per kernel and the inlined functions' sizes | our inliner's decisions match on the hot sites | hot inlinings our budget refuses, which would tune the profile-weighted budget |
| §5.7 (escape analysis) | `Allocate` nodes left in the last graph phase, with their origins | allocation-free loops where V8 has none (mandel, series) | allocations V8 removes that box sinking does not (closures' contexts) |
| D3 (bailouts) | deopts per kernel with reason, the failing node's bytecode offset and the resume offset | deopts are rare, at the sites our bailout counters report | frequent deopts in V8 on a kernel, which would make D1's lack of re-specialization costly |
| D4 (map checks) | for object kernels (after CTK-JS-004): IC states per site, map transition chains, the share of monomorphic sites | most sites monomorphic, map chains short and identical across runs | megamorphic sites dominating, or maps that differ between runs |

### 8.1 First evidence: the ign profiles against V8's feedback (CTK-JS-014, 2026-12-09)

*Observed* (CTK-JS-014's `scripts/01-v8-feedback.sh` and `02-compare-feedback.ts`, outputs in its
`sources/s1-v8-feedback.json` and `s1-v8-compare.txt`): the twelve kernels at their training sizes, each run once on
the ign interpreter with a recorder and once under node 22.23.5 through trace-repl; per slot key, the V8 state our
recorded kinds imply against the state V8 logged. Of 165 slots with V8 feedback: 152 agree, 7 are below ours only
because V8 logged the vector when TurboFan compiled, before the run ended (series: the multiplication's overflow at
46341 and the five operations after the loop), 1 was never executed by either, and 5 differ:

- **Integral doubles** (trycatch `guarded` slot 3, numstr `run` slot 29). V8's kinds follow representations: `-0 + 1`
  and `0.125 * 8` are HeapNumbers holding 1, so a later `| 0` or `===` records Number. The interpreter's values are
  host numbers, and the recorder calls any int32 a Smi. apps/js's runtime boxes as V8 does (NumberAdd allocates a
  HeapNumber for every double result), so compiled code meets HeapNumbers where the profile says Smi. Consequence for
  §5.3 (*decided for S2*): `untag_int32`'s cold path accepts a HeapNumber whose value is an int32 (V8's
  CheckedTaggedToInt32 for Number feedback does the same) before it bails out, which makes the value-based kinds sound
  to speculate on; training builds (CTK-JS-007) will record representations directly.
- **String maps** (numstr: three loads on strings). V8 keys a string receiver by its map (sequential, cons, sliced,
  one- or two-byte) and saw two; the recorder sees one primitive kind. A specialized string access checks the string
  instance type, not one map (§5.6), so S6 reads `primitive: string` as "any string"; CTK-JS-007's training builds see
  apps/js's own string classes.
- **V8's encoding of overflow**, not a disagreement: V8 records SignedSmallInputs only for Div and Mod; an Add, Sub,
  Mul, Inc or Negate of Smis that leaves int32 records Number. The comparison maps ours that way.

One observation to carry into that work: the bytecode offset in a deopt trace is where execution resumes, which is not
always the failing instruction. series' overflow at `(k + 1) * (k + 1)` (script position 12:26) was reported at
bytecode offset 13, the `TestLessThan` of the loop header (observed, `sources/04-tiers-and-deopts.txt`). TRACE-002 §2.8
recommends the trace's bytecode offset over `code-deopt`'s script offset; that held for its probe's deopts but not for
this one, so a join of deopts to sites should keep both.

---

## 9. Risks and open questions

### 9.1 Risks

- **Rarely taken bailout paths hide bugs.** The generic region runs only when a guard fails. Mitigation, a gate from S2
  on: **adversarial profiles**. The tests compile every corpus program and kernel with (a) a profile that claims Smi
  everywhere, (b) one that claims doubles everywhere, (c) one with maps that never occur, (d) a random profile with a
  fixed seed, and (e) a `--bail-always` option whose guards all fail once; each must print node's output on every
  engine, under the collector's stress mode.
- **Training that does not represent production.** series is the example (§2.4). Mitigations: bailout counters and
  merging (§4.5), a train n chosen apart from the timed n (§7.2), and the generic region, which keeps every outcome
  correct.
- **Code size.** Two regions per specialized function, and generic copies inlined with their callees. Mitigations: the
  hotness threshold, generic regions cold. Measured as module sizes per build (§7.2); the P4's flash is the tightest
  limit.
- **Compile time.** mid's optimizer sees twice the code for specialized functions. Measured per ticket with the
  toolkit's instruments (`tk.instruments.time`).
- **Map-path determinism.** Map paths assume CTK-JS-004's transitions are a function of the sequence of additions.
  Dictionary-mode normalization, prototype maps and deprecated maps break the chain; such receivers are recorded as
  "dictionary" and left generic.
- **Exceptions inside speculative regions.** A guarded op inside a `try` must resume in the generic region inside the
  same handler structure (`catch_branch` edges); trycatch (ours ten times faster than node today) must not regress.

### 9.2 Outside this design

- **String builtins.** strsearch (5.2× Sparkplug on uu) and part of numstr are the speed of rtq's `indexOf`,
  `includes`, `lastIndexOf` and number formatting (`strmethods.rtq`, `conversions.rtq`) against V8's builtins. Better
  algorithms there are a separate ticket.
- **Our Wasm on V8 against our native backend.** CTK-JS-008 found V8's Wasm compiler faster than our native backend on
  fib, collatz and primes (a code-quality gap of the backend on call-heavy and `%`-heavy code); that is backend work.

### 9.3 Open questions

1. **Specialized signatures.** Should functions with float64 parameters or results that are not inlined get a
   specialized direct entry (unboxed parameters, a `(f64, tagged)` result pair, §5.5), or do inlining and box
   elimination cover enough?
2. **Prototype checks at compile time.** A constant method from a prototype (`charCodeAt`) is valid while no prototype
   on the chain changes. CTK-JS-007's prototype epoch is a run-time counter whose value the compiler does not know; the
   compiled check could compare it with the value recorded at the end of the program's initialization (if
   initialization is deterministic), or use V8's validity cells per prototype chain (CTK-JS-004's unused
   `validityCell`).
3. **Re-entry from the generic region** at loop headers: worth its complexity? Decided by S7's measurement on series
   trained small.
4. **CTK-JS-002's mixed mode** (`lowerProgram`, `tier.ts`, int32 versions that trap to the interpreter): once S2 gives
   whole programs int32 speculation with in-function bailouts, mixed mode's int32 versions are a second mechanism for
   the same thing. By AGENTS.md's refactor rule the old path is removed in the same work, unless the user wants mixed
   mode kept as a test oracle.
5. **The hotness threshold**: which share of invocations and back edges makes a function worth two regions; measured on
   the ladder's packages, where most functions are cold.
6. **Where profiles live**: beside the program (`<program>.profile.json`, passed with `--profile`); for the ladder's
   packages, a profile per rung in the third-party directory, never in the repository unless small.

---

## 10. Decisions for the user

| | decision | recommendation |
|---|---|---|
| D1 | the strategy | ahead-of-time compilation guided by a training-run profile; static facts remove guards; no JIT tier for now (§3) |
| D2 | where profiles are recorded | instrumented compiled code (training builds), the ign interpreter as oracle, V8 as cross-check (§4.2) |
| D3 | the bailout shape | in-function jumps into a cold generic region, resuming before or after the failing op (§5.1) |
| D4 | expected maps | image constants for image-rooted map paths, map cells for maps made at run time (§5.6) |
| D5 | elements kinds and double fields | add V8's Smi and double kinds and double field representations later (S8), once object kernels are measured (§5.6) |
| D6 | the ticket order | S0 to S8 as in §7.1 |

### 10.1 Decided (2026-12-09)

The user grouped the tickets and delegated the decisions: "group 3 and 1", "Decisions: you chose what's best". The
coordinator decided:

| | decided | why |
|---|---|---|
| D1 | as recommended: ahead-of-time compilation with a training-run profile, static facts first, no JIT tier | Wasm, WASI and the P4 cannot generate code at run time; the toolkit's strength is offline compilation |
| D2 | **the ign interpreter records the first profiles**; training builds of compiled code follow with CTK-JS-007's feedback vectors; V8 is a cross-check | the interpreter exists now and is the oracle already; training builds need feedback vectors that CTK-JS-007 has not built |
| D3 | as recommended: jumps into a cold generic region of the same function | no frame reconstruction, and inlined callees compose |
| D4 | as recommended: image constants for image-rooted maps, map cells for maps made at run time | — |
| D5 | deferred: decided once object kernels are measured, inside CTK-JS-007 | no kernel yet shows elements of doubles |
| D6 | **three tickets instead of nine** | fewer PRs: CI and test churn are the main velocity cost |

The tickets (D6):

- **CTK-JS-013, numbers without a profile:** S0 (number fast paths, direct calls) with S3 and S5 where types are certain
  without a profile (unboxed float64, HeapNumbers removed where they do not escape). PR #54, with the test playbook.
- **CTK-JS-014, profiles and guarded code:** S1 (profiles from the ign interpreter, the format, a training step in the
  benchmark), S2 (guarded regions, int32), S4 (call-target guards, inlining), S7 (failed-guard counts fed back), and
  the rest of S3/S5 that needs a profile. It starts its guarded-region code once CTK-JS-013 has merged; its profile
  recording and format can start earlier.
- **CTK-JS-007, objects:** S6 (map-specialized access) and S8 (if D5), with its inline caches.

---

## 11. References

- apps/js: `README.md`; `src/whole.ts` (`speculateWhole`, `compileWhole`, `lowerWholeBody`); `src/speculate.ts`
  (`integerFunctions`, `knownCallee`, `numberFunctions`); `src/tjs.ts` (representations, checked ops, `frame_state`);
  `src/checks.ts`; `src/lower.ts` (`CHECK_TESTS`, `bail`); `src/boundary.ts` (`(kind, f64)` results); `src/rtq/gc.ts`,
  `src/rtq/lib.ts` (`allocateHeapNumber`), `src/rtq/heap.ts` (tagging, HeapNumber layout); `runtime/generic.rtq`,
  `runtime/number.rtq`, `runtime/values.rtq` (`ToPrimitive`).
- packages/mid: `src/opt/pipeline.ts`, `src/opt/inline.ts`, `src/opt/gcroots.ts`, `src/opt/alias.ts`,
  `src/instrument/profile.ts`, `src/opcodes.ts`. packages/backend: `src/x64/target.ts`, `src/a64/abi.ts`,
  `src/common/regalloc.ts`.
- Tickets: CTK-JS-002 design-doc/01 (architecture) and design-doc/02 (baseline, calling convention, §4.9); CTK-JS-004
  design-doc/01 (maps, transitions, elements); CTK-JS-005 design-doc/01 (roots, root stack, derived pointers, barrier);
  CTK-JS-007 design-doc/01 (feedback vectors, inline caches); CTK-JS-008 design-doc/01 and diary Step 4 (protocol,
  results), `sources/ctk-js-008-uu-2.md`, `ctk-js-008-bling-2.md`.
- trace-repl, branch `trace-002/v8-design`: TRACE-002 design-doc/01 (§2.3 feedback vectors, §2.4 ICs and the pc join,
  §2.7 TurboFan's phases and mandel, §2.8 deopts, §5.4 keys, §6 the join with apps/js).
- This ticket: `scripts/01-v8-capture.sh`, `02-feedback-vectors.py`, `03-turbo-graphs.py`, `04-whole-mid-census.ts`;
  `sources/01-whole-mid-census.txt`, `02-feedback-vectors.txt`, `03-turbo-graphs.txt`, `04-tiers-and-deopts.txt`,
  `05-mandel-point-mid-raw.txt`.
