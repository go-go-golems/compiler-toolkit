---
Title: 'The baseline on numbers: generic ops, speculate nothing, the calling convention, the boundary'
Ticket: CTK-JS-002
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How every function on numbers, booleans, undefined and null compiles: tagged values and generic ops in tjs, the speculate-nothing policy beside the int32 one, generic builtins in rtq, one program module (heap, constants, builtins, functions), the direct and uniform calling conventions, and the boundary with the interpreter."
LastUpdated: 2026-12-08T20:47:09.346870252-05:00
WhatFor: "The design of CTK-JS-002, written before its code; CTK-JS-003 builds on its calling convention, builtins and heap constants."
WhenToUse: "Reviewing or extending the generic policy, the program module, the calling convention or the interpreter boundary of apps/js."
---

# The baseline on numbers: generic ops, speculate nothing, the calling convention, the boundary

## 1. Problem

CTK-038 compiles a function only when every value of it is an int32 under one assumption (every argument an int32),
and a failed check restarts the call on the interpreter. Every other function runs on the ign interpreter over host
values. The architecture (design-doc/01, §3.2) makes the baseline compiler a second speculation policy over the same
tjs: speculate nothing, turn every ign op into a generic op on tagged values, and lower each generic op to a call of a
runtime builtin. This ticket builds that policy for the values of the number world: Smis, HeapNumbers, and the four
oddballs `undefined`, `null`, `true`, `false`. A function compiles under it when it computes only with those values,
whatever their mix: doubles, integers past int32, comparisons, ToBoolean, `typeof x === 'number'`, oddball constants,
calls between such functions.

## 2. Evidence: what the corpus asks for

An inventory of the 24 corpus programs (ign ops per function; the script is the ticket's `scripts/01-inventory.ts`):

- **Programs whose every function other than the top level is in the number world:** `sum`, `fib`, `gcd`, `nested`,
  `overflow`, `bailouts`, `coverage`. All their functions are int32 functions already; none computes with doubles,
  because the listing cannot give a non-integral constant exactly (CTK-JS-001 recovers them from the source).
- **Number-world functions in other programs:** `bits.js` `hash` (its constant 2166136261 is past int32, so it is a
  HeapNumber; `>>>` makes values past int32) besides `popcount` and `div`; `logic.js` `between`, `isTrue` (an
  oddball compared by reference), `sawTwo` (booleans in block parameters); `longjumps.js` `ifNull`, `ifUndefined` and
  their negations (the `is` tests); `conversions.js` `never`, `number`, `truthy`, `kind` (`typeof x === 'number'`).
- **What stays outside:** every top level (it calls `console.log`, a host function, with strings), and everything
  with strings, objects, arrays, closures over mutable context slots, globals, `this`, `arguments` and exceptions:
  CTK-JS-003 and CTK-JS-004. `**` appears in `logic.js` `powers` and `bits.js` `ops`; V8 computes it with its own port of
  fdlibm's `pow`, which this ticket does not port (§10).

So the done-when's "numbers-only corpus programs" are the seven above plus three new ones this ticket adds
(`doubles.js`, `mixed.js`, `oddballs.js`, §9), and "every function" means every function but the top-level code, which
calls the host and compiles with whole programs in CTK-JS-003.

## 3. Principles

- **One IR, two policies.** The int32 policy (CTK-038) and the generic policy produce tjs; the lowering to mid does not
  know which policy made an op. A function's generic version always exists when it is in the number world; its int32
  version exists in addition when the int32 policy accepts it.
- **Generic code never deoptimizes.** It has no checks and no frame states. It can only *abort*: stop with a reason
  (a heap object of a kind it does not know, an exhausted arena), which compiled code reports and the caller turns
  into a fall-back to the interpreter, never into a wrong value.
- **The runtime is rtq.** Generic ops call builtins written in rtq (`runtime/generic.rtq`), whose Smi fast paths are
  small and whose slow paths are `deferred`, so that mid's inliner can take the fast path into the caller.
- **The heap is the module's.** Compiled code holds tagged words into the module's own memory; nothing of the host
  crosses except at the boundary, as machine values.
- **Every stage has an oracle.** tjs's evals run generic ops on host values and must agree with the ign interpreter;
  mid (on our heap) must agree with tjs; Wasm and native code with mid; whole programs with node.

## 4. Interfaces

### 4.1 The tagged representation in tjs, and the generic ops

`Rep` already has `tagged`. A generic function's parameters, block parameters and op results are `tagged`, except
conditions, which are `bit`. New tjs ops (`src/tjs.ts`); every eval works on host values (numbers, booleans, undefined,
null) and computes what JavaScript computes, so tjs on the toolkit's interpreter is checked against ign directly:

| op | operands → result | eval (host values) | effect |
|---|---|---|---|
| `tagged_constant {value: num}` | → tagged | the number | none |
| `oddball_constant {which}` | → tagged | undefined, null, true or false | none |
| `generic_binary {operator}` | tagged, tagged → tagged | ign's `BINARY[op]`: add, sub, mul, div, mod, bitor, bitxor, bitand, shl, sar, shr | call |
| `generic_unary {operator}` | tagged → tagged | inc, dec, neg, bitnot, to_numeric, to_number | call |
| `generic_compare {operator}` | tagged, tagged → bit | eq, strict_eq, lt, gt, le, ge | call |
| `generic_to_boolean` | tagged → bit | `!!x` | none |
| `generic_is {which}` | tagged → bit | ign's `is`: null, undefined, nullish, true, false, receiver | none |
| `generic_typeof_is {literal}` | tagged → bit | `typeof x === literal` | none |
| `bit_to_tagged` | bit → tagged | the boolean | none |
| `call_tagged {target}` | tagged… → tagged | the callee's generic version, run by the context | call |

Each eval also refuses a value outside the number world (`Abort`, the tjs form of compiled code's abort), so that a
test that feeds one in sees the same outcome at every stage. Comparisons produce bits so that a branch on one needs no
oddball; where a condition is used as a value (returned, passed, stored in a block parameter) `bit_to_tagged` makes the
oddball. ign's `ref_eq` becomes `generic_compare strict_eq` (identity for oddballs, value equality for numbers, which
is what TestReferenceEqual can meet). `typeof` is accepted only where each of its uses is a `ref_eq` with a string
constant, which is how V8's `TestTypeOf` arrives (translate.ts); the pair becomes `generic_typeof_is`.

### 4.2 The speculate-nothing policy

`numberFunctions(module)` in `src/speculate.ts`, the counterpart of `integerFunctions`, decides which functions get a
generic version, over the whole module to a fixed point (a function calling a refused one is refused):

| ign | accepted when | tjs |
|---|---|---|
| `smi`, `num` | always | `tagged_constant` |
| `oddball` | undefined, null, true, false (not the hole) | `oddball_constant` |
| `add` … `shr` (BINARY), `inc` … `to_number` (UNARY) | not `exp` | `generic_binary`, `generic_unary` |
| `eq` … `ge` (COMPARE), `ref_eq` | always | `generic_compare` |
| `to_boolean`, `not` | always | `generic_to_boolean`, `bit_not` |
| `is` | always | `generic_is` |
| `typeof`, `str` | the fused TestTypeOf only | `generic_typeof_is` |
| `call` | the callee is known (CTK-038's immutable context slot) and has a generic version | `call_tagged` |
| `context`, `ctx_get` | only to name a known callee, as in the int32 policy | nothing |
| `jump`, `br`, `ret` | always | the same, `br` on a bit |

Refused, each with the first reason, as the int32 policy reports its own: a use of the receiver (`this`), an `argv`
(rest parameters, `arguments`), every other op (strings, objects, globals, contexts, closures, throw), `exp`, a call of
an unknown or refused callee.

**Choosing between the policies.** Both run on every module. A function in the number world gets its generic version;
if the int32 policy also accepts it, it gets an int32 version too, compiled as in CTK-038. int32 versions call int32
versions (their callees are int32 functions by the int32 policy's own fixed point), generic versions call generic
versions. A call from the interpreter tries the int32 version first when every argument is an int32 and that version
has not bailed out `maxBailouts` times; a bailout of it goes on to the generic version, not to the interpreter.

### 4.3 The builtins (`runtime/generic.rtq`)

One builtin per generic op, each on `Object` (any tagged value) and each with the Smi case first and the rest
`deferred`:

| builtin | does | slow path |
|---|---|---|
| `GenericAdd`, `GenericSubtract`, `GenericMultiply`, `GenericDivide` | Smi op Smi, else the Number builtin on `ToNumber` of both | NumberAdd … of number.rtq |
| `GenericModulus` | Smi % Smi (SmiMod's exits to doubles), else `Float64Mod` | `Float64Mod`: fmod, exact, on the bits (musl's algorithm) |
| `GenericBitwiseAnd`, `Or`, `Xor`, `ShiftLeft`, `ShiftRight`, `ShiftRightLogical`, `GenericBitwiseNot` | on `ToInt32` of `ToNumber`; `>>>` gives a uint32 Number | — |
| `GenericIncrement`, `GenericDecrement`, `GenericNegate`, `ToNumber` | ± 1, × -1 (so 0 gives -0), ToNumber | — |
| `GenericLessThan`, `…OrEqual`, `GreaterThan`, `…OrEqual` → `bool` | Smi compare, else doubles (NaN false) | — |
| `GenericEqual`, `GenericStrictEqual` → `bool` | `==`: null and undefined equal each other only, else numerically; `===`: Smis by word, numbers by value, oddballs by identity, a number never equals an oddball | — |
| `ToBoolean` → `bool` | Smi ≠ 0; HeapNumber ≠ 0 and not NaN; only the oddball `true` | — |
| `TypeofIs<literal>`, `IsReceiver` → `bool` | by tag and map | — |

`ToNumber` of a heap object reads the double at offset 8, where a HeapNumber has its value and an oddball its ToNumber
(heap.ts placed them so); any other heap object aborts with "not a number or an oddball (strings: CTK-JS-003)". The
`is` tests against oddballs are word comparisons and need no builtin.

Two pieces of rtq phase 3 and 4 come forward, in the smallest form these builtins need:

- **Map tests in `typeswitch`** for a class with a fixed map (HeapNumber, Oddball: heap.ts's `CLASS_MAPS`): when the
  case's class is the only thing it matches and the Smi case is already behind, the test is `map == constant`. The
  last case `case (HeapObject)` catches the rest. Classes without a fixed map keep the checker's phase-3 message.
- **`Abort(reason)`**, an extern macro: it stores the reason in the module's global `abort` and traps (§4.6); in rtq it
  is used as `return Abort…(k)` with a dummy value of the declared type after the trap, since `never` is phase 4.

Externs added for fmod and the shifts: `Float64ToBits`, `BitsToFloat64`, `ChangeInt32ToInt64`, `TruncateInt64ToInt32`,
`ChangeUint32ToFloat64`, `NumberToInt32`, `Float64ToNumber`.

### 4.4 The program module

One mid module per program (`lowerProgram` in `src/lower.ts`), built with rtq's `RuntimeModule`:

- **Memory**: one memory of `HEAP_PAGES` (256 pages, 16 MiB), min = max. The layout of heap.ts: the fixed objects
  from 16, host space from 1024, then **the program's constants** from 4096 (`LAYOUT.allocationStart`), then the
  allocation space up to the end of memory. A HeapNumber constant is 16 bytes, 8-aligned.
- **Data**: active data segments: one from 16 holding the fixed objects (maps, oddballs: `fixedObjects`), one from
  4096 holding the program's HeapNumber constants (`tagged_constant`s that are not Smis: past int32, non-integral, -0, NaN). The same
  bytes are written by the mid interpreter's context, which has no data segments.
- **Globals**: 0 `top`, 1 `limit` (as RuntimeModule), 2 `abort` (an i32, 0 or the reason of the last abort), exported
  as `abort`.
- **Functions**: the builtins (number.rtq and generic.rtq, compiled from rtq), then for each compiled JavaScript
  function its versions: the generic direct entry `f`, the int32 version `f#int32`, the boundary entry `f#entry`.
  Names come from the listing (`sum`, `Point.norm1`); a name that collides with a builtin is an error.
- **Exports**: every `#int32` and `#entry` function, and `abort`.

### 4.5 The calling convention

Three entries, of which this ticket builds the first and the third and fixes the second:

1. **Direct entry** (a call whose callee is known when compiling): `f(closure, receiver, a0, …, an-1) → tagged`, one
   tagged value per ign parameter, the declared parameters in order. It is ign's own parameter list, so contexts
   (CTK-JS-003) read `closure` and methods read `receiver` without a change of signature. A caller passes exactly the
   callee's declared count, `undefined` for a missing argument; extra arguments are evaluated and dropped. In this
   ticket `closure` and the receiver are `undefined` (no function objects exist; a function that reads either is
   refused). A function with `argv` (rest, `arguments`) adds `(argc: i32, argv: i32)`, the address of the actual
   arguments as for the uniform entry; this ticket refuses such functions.
2. **Uniform entry** (a call of a function value, CTK-JS-003): `f#call(closure, receiver, newTarget, argc: i32, argv:
   i32) → tagged`, where `argv` is the address of `argc` tagged words in a caller-allocated area ~~of the caller's mid
   frame (`stack.slot`)~~ **on CTK-JS-005's root stack (§4.9, decision 1)**. It is one function type for every function, so a function value's code index is an index
   into one table of this type (Wasm's table; natively the module's table) and `call_indirect` calls it. Each
   function's uniform entry is an adapter: it loads the declared parameters (undefined past `argc`) and calls the
   direct entry; a function with `argv` passes `argc` and `argv` on. `new` passes `newTarget` (the callee otherwise
   `undefined`).
3. **Boundary entry** (a call from the interpreter): `f#entry(k0: i32, x0: f64, …) → (kind: i32, value: f64)`, one
   pair per declared parameter, as rtq's probes take and give values: kind 0 a number (the entry makes a Smi or a
   HeapNumber with `Float64ToNumber`), 2…5 undefined, null, true, false (heap.ts `OddballKind` + 2); the result as the
   probes describe one (0 Smi, 1 HeapNumber, 2…5 an oddball). Only i32 and f64 cross, so the same calls work on mid's
   interpreter, on Wasm (JavaScript numbers) and through the native host's line protocol (bit patterns), and no engine
   has to read our heap from outside. The entry first resets `top` to the start of the allocation space and `abort`
   to 0: no heap value survives a boundary call in this ticket (arguments and the result cross as machine values, and
   compiled code has no other place to keep one), so the arena is empty at each entry. That is this ticket's whole
   memory management; CTK-JS-003, compiling whole programs, replaces it with the arena of design-doc/01 §3.1.

Alternatives for the uniform entry, as design-doc/01 §3.3 asked:

- **Fixed arity plus an overflow area** (the first k arguments as parameters, the rest in memory): saves the stores
  for short calls, but every function then has two places to read an argument from, and the adapter has to know k.
  The direct entry already gives known calls their parameters in registers; only calls of unknown functions pay for
  the area, and those pay an indirect call anyway.
- **Arguments in parameters up to a count** (one function type per arity, a table per type, or the callee's arity in
  the function object and the caller dispatching): `call_indirect` checks the type, so a mismatched count would trap
  where JavaScript gives `undefined`; dispatching on arity at every call site moves the adapter into the caller.
- **Chosen: the area**, because it is one type, it gives `arguments` and rest parameters their values for free, and
  it is V8's own shape (arguments on the stack, the count in a register, an adaptor where the counts differ).

### 4.6 Aborts and their messages

The host interface of design-doc/01 §3.4 names "abort with a message" as an import. **This ticket changes that**
(recorded in design-doc/01): the native host links imports only against the spec test module, so an imported
`abort` would need a change to apps/wasm's host. Instead, compiled code stores a reason code in the exported global
`abort` and traps (`unreachable`). Every engine reports a trap, and every engine can read a global (Wasm: the exported
global; native: the host's `get` command; mid's interpreter: the context's globals). The host turns the code into a
message (`ABORT_REASONS`: 1 the arena is exhausted, 2 an operand that is not a number or an oddball, 3 a value of a
kind compiled code does not know at the boundary). An import can replace the global when the native host gains one
(CTK-JS-003's output needs host imports anyway).

### 4.7 The boundary with the interpreter (`src/tier.ts`, `src/runtime.ts`)

`runtime.ts` changes in one place, kept small for the merge with CTK-JS-001: `HostRuntime.compiled` becomes a map from
function to `CompiledCode = (args: unknown[]) => unknown`, given the declared arguments (`undefined` for missing ones);
it returns the result, or `DECLINE` when it does not take these arguments (a string, an object), and throws a trap
when it bails out, which the closure counts and answers by running the interpreter (sound: compiled code has no
effects in this ticket). The int32 test and the version order move to `tier.ts`: `compileProgram(module, { engine })`
makes the `CompiledCode` of every compiled function for an engine (`'wasm'` in this process, `'native'` through the
host, `'mid'` on mid's interpreter), with the int32 version first (§4.2), then the boundary entry. Its counters say how
calls went: int32 calls, generic calls, int32 bailouts that the generic version finished, aborts.

`--stats` and the tests read those counters.

### 4.8 Native mixed execution

> **Superseded during phase 5 (2026-12-08), before its code was committed:** the first version of this section, kept
> below, ran one host process per call. Writing `native.ts` showed that a persistent host is no harder: apps/wasm's
> host flushes its answer after every command, so a process whose standard input and output are named pipes, opened
> with blocking reads and writes, answers a synchronous call from the interpreter. It keeps the module's memory and
> globals between calls, as WebAssembly does, so the engines behave alike; and a program's calls cost one process, not
> one each. **As built:** `nativeInstance(module)` builds the shared object, starts the host on two FIFOs, and answers
> `invoke(name, args, sig)` with machine values or a `NativeTrap` carrying the global `abort` (read with `get`). The
> instance is closed by its owner, or when the process exits.
>
> Original: `nativeProgram(lowered)` builds the shared object once and answers each call by one run of apps/wasm's
> host (`instantiate`, `invoke … f#int32` when it applies, `invoke … f#entry`, `get … abort`), reading the int32
> version's answer first. A process per call is slow but simple and right; the call counts of the corpus programs are
> small. A persistent host (FIFOs) is the improvement when it matters.

### 4.9 What CTK-JS-003 and CTK-JS-005 ask of this convention (added 2026-12-08, after their designs)

The designs of CTK-JS-003 (strings, function values, exceptions, whole programs) and CTK-JS-005 (a precise copying
collector) were finished while this ticket was being built; the coordinator relayed three requests. All three are
accepted. Decisions 1 and 2 change no code of this ticket (it builds no uniform entry and no collector); decision 3
adds an option.

1. **The uniform call's argument area is on the root stack** (CTK-JS-005 design-doc/01 §5.3 "Arguments", §12 change 1).
   A callee may read its arguments after a collection has moved objects (a rest array or an `arguments` object
   allocates), so the area must be a region the collector scans. The caller reserves the `argc` words in its own
   root-stack area and passes their address as `argv`; the callee reads them there. `argv` is an address into the
   root stack, which never moves, not into the heap. §4.5 item 2 is changed accordingly (the frame slot is struck).
   *Alternative not taken:* a mid frame slot registered with the collector by the precise `gcroots` pass: the same
   information in two places, and a frame slot is not visible to a collector written in rtq without a frame walk.
   *Invariant this ticket states for CTK-JS-005 to enforce:* **no raw address into the movable heap is live across a
   call that may allocate.** Compiled JavaScript holds heap values only as tagged values (SSA values of
   representation `tagged`, which the precise pass spills and reloads); untagged addresses exist only inside a
   builtin, between computing a field's address and the load or store that uses it, and `runtime/*.rtq` today
   never calls an allocating function between the two (an allocating builtin allocates last: `Float64ToNumber`,
   `NumberAdd`'s result). CTK-JS-005's stress mode (a collection at every allocation) is the test of this invariant.
2. **The uniform signature returns a tagged value** (CTK-JS-003 design-doc/01 §5.6.4 and §5.7.1), so the `exception`
   sentinel passes through every call. It already does (§4.5 item 2), and so does the direct entry, so a direct call
   propagates the sentinel the same way. Not tagged, and never called through the function table: int32 versions
   (i32; §4.2: a function that may throw is not in the number world, and an int32 version that bails out traps, see
   decision 3), builtins that return `bool` or machine values (CTK-JS-003 §5.7 handles those by testing
   `pending_exception`), and the boundary entry (`(kind, f64)`, for the interpreter only).
   *Globals:* CTK-JS-003 renumbers the runtime module's globals (`pending_exception` at 2, `gc_interval` at 3) and
   CTK-JS-005 adds `root_sp` and its limit (4, 5); this ticket put `abort` at 2 (§4.6). Every use goes through
   `GLOBAL` in `src/rtq/lib.ts`, so the renumbering is one table; `abort` keeps a global of its own until the host
   import of CTK-JS-003 (§5.8, `proc_exit`) replaces it.
3. **A bailout target that is not the interpreter, for whole programs** (CTK-JS-003 design-doc/01 §5.9, and its §12
   change 3, which allows either answer below). In this ticket an int32 version that leaves int32 traps, and the tier (in the host) calls the generic
   version with the same arguments. That needs a host between the two. The hook: **`lowerProgram(module, { int32:
   false })` compiles generic versions only**; every function then has exactly one version, the direct entry, and
   nothing bails out. CTK-JS-003's whole-program mode starts with that. The better target, CTK-JS-003's proposal, kept for
   when int32 versions are worth it in whole programs (open question 1): the int32 version's bail block calls the generic
   direct entry with its original arguments (tagged: they were Smis) and returns its result, so the int32 version
   returns `tagged` too and the caller cannot tell. Restarting from the start is sound only for a version with no
   effect before its bailout; the number world has none, and CTK-JS-003's effects (output, stores) would make the int32
   policy refuse such functions or bail only before the first effect. In both, the bail block is built in one place
   (`lowerBody`'s `bail`), which is where the change goes.

## 5. Invariants

- tjs (generic) on host values = the ign interpreter, for every argument list in the number world.
- mid = tjs: the same value, or an abort where tjs aborts; Wasm = native = mid.
- A Smi result is a Smi exactly where the builtins make one; nothing depends on it for correctness (every builtin
  takes a HeapNumber holding an integer), and the tests check values with `Object.is`.
- No heap value survives a boundary call (the reset of `top` relies on it).
- Generic code has no effect visible outside it, so a trap anywhere in it may be answered by running the call again on
  the interpreter.

## 6. Tests

- `test/generic.test.ts`: for each number-world function of the corpus, hand-picked arguments and a few hundred
  seeded random argument lists (integers, the int32 and Smi bounds, fractions, -0, NaN, ±Infinity, undefined, null,
  true, false): tjs = ign; mid (unoptimized and after `optimizeMid`) = tjs; Wasm = mid; native = mid (skipped without a
  C compiler).
- The builtins of generic.rtq against the host on the three engines with rtq-harness (grid and random values,
  oddballs among the operands); `Float64Mod` against `%` on its own grid of edge cases.
- rtq: a map-test typeswitch compiles and its mid has the map compare; the phase-3 message stays for a class without
  a fixed map.
- Every numbers-only corpus program, run mixed with its functions compiled, prints node's output on Wasm and native;
  every corpus program still does on Wasm. Counters: every non-top-level function of the numbers-only programs is
  compiled and called compiled.
- Coverage: the per-policy counts of §8 pinned by a test.

## 7. Phases

1. This document; diary Step 1.
2. rtq: map tests, Abort, the externs; generic.rtq with fmod; harness tests.
3. tjs generic ops, `numberFunctions`, the generic speculation; tjs tests against ign.
4. The program module, the lowering of generic ops, the entries; mid tests.
5. tier, runtime boundary, Wasm and native engines; the corpus programs (doubles, mixed, oddballs) captured with node
   22.23.5; the program tests; CLI.
6. Coverage report, gate (`test`, then `checkpoint` on the final tree), README.

## 8. Done when

Every function other than the top level of `sum`, `fib`, `gcd`, `nested`, `overflow`, `bailouts`, `coverage`,
`doubles`, `mixed`, `oddballs` compiles under the generic policy, and each of those programs, run with them compiled,
prints node's output with Wasm and with native code (x86-64 here, AArch64 through the gate on bling). Coverage before
and after is reported per policy (int32, generic, refused with the reason).

## 9. The new corpus programs

Their doubles come from computation, not constants (node's listing prints six digits; CTK-JS-001 recovers constants):

- `doubles.js`: halves, thirds and averages (`x / 2`, `1 / 3`), a mean over a loop, a Newton square root, NaN and the
  infinities from `0 / 0` and `1 / 0`, -0 from `-x * 0`, `%` on doubles.
- `mixed.js`: integers that leave int32 (factorials, powers of two by repeated doubling, `>>>` of negatives), integer
  and double arithmetic mixed, comparisons across the representations.
- `oddballs.js`: `undefined`, `null`, `true`, `false` in arithmetic, comparisons, `==` and `===`, ToBoolean, `typeof x
  === 'number'`, missing arguments, booleans as values in block parameters and results.

## 10. Alternatives not taken

- **One policy per function (int32 if it qualifies, else generic).** A generic function calling an int32-only
  function would have nothing to pass a non-int32 value to. Two versions cost compile time only.
- **Generic ops lowered to inline code in lower.ts.** The fast paths would live in TypeScript beside the lowering,
  outside rtq's types; written as rtq builtins with `deferred` slow paths, mid's inliner takes the same code into the
  caller.
- **Booleans as tagged everywhere.** Every branch on a comparison would compare against the `true` oddball; bits keep
  the int32 policy's shape for conditions.
- **Host values written into our heap by the host (HeapView).** Works for Wasm in this process, not for the native
  host's process; machine values at the boundary work for both.
- **`**`.** V8's `Math.pow` is fdlibm's `pow` as ported to `base/ieee754.cc`; a function using `**` stays refused
  until the library (CTK-JS-006) has that port, since any other `pow` differs from node in the last bit for some inputs.

## 11. Open questions

- Whether the int32 version is worth keeping once representation selection (step 9) mixes policies per op, and in
  whole programs (§4.9, decision 3).
- The globals' numbering after CTK-JS-003 and CTK-JS-005 (§4.9, decision 2): one table, `GLOBAL`, to agree on at merge.
- The arena size (16 MiB) before CTK-JS-005's collector, once whole programs run compiled.
- Whether builtins that return `bool` should return oddballs for callers that need values (today `bit_to_tagged` in
  the caller does it).
