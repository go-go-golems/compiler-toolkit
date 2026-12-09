# tjs: a typed JavaScript IR between ign and mid (step 3)

Dec 7, 2026 · @Manuel Odendahl

tjs is the IR in which the engine makes and checks its assumptions about the types of JavaScript values, between ign, which has none, and mid, which knows only machine words. This document specifies it, describes the first version built for step 3 on the integer subset, and gives the tasks to implement it. It extends the milestone 1 guide and assumes its sections 2 to 9.

## 1. Why a third IR

The milestone 1 guide connects two IRs. **ign** holds JavaScript operations on values of unknown type: its `add` means everything JavaScript's `+` means, and its evals compute that on host values. **mid** holds machine operations on machine words: its `i32.add` adds two 32-bit integers and wraps. This section explains why a compiler for JavaScript needs a level between them, and what that level has to be able to say.

### 1.1 What neither ign nor mid can say

To compile `s + i` to one machine addition, a compiler must make an assumption, that both operands are small integers, and guard it, so that the machine code stops when the assumption is false. Three facts about that guard have to be represented somewhere.

- **That the value is stored as a machine integer.** In ign, `s` is a JavaScript value with no stated form. In mid it is an `i32`, but mid cannot say that the same variable is a tagged JavaScript value elsewhere in the function, or where the conversion between the two happens.
- **That the guard is a guard.** In mid a guard is an ordinary branch to a block that traps. Nothing marks it as an assumption that a later pass may prove redundant, hoist out of a loop, or merge with another.
- **Where execution continues when the guard fails.** Continuing in the interpreter requires the bytecode position and the value of every live register at that position. mid has no place for this, and ign has no guards to attach it to.

The spike's `lower.ts` translates ign to mid in one step and makes all of these decisions on the way, without recording them. The cost is already visible in its output. In `gcd`, the check that the divisor of `a % b` is not zero follows the loop test `b !== 0` on the same value, so it can never fail; mid's optimizer keeps it, because by the time it sees the check, the check is only `br %2, ok1(), bail()` (guide, section 9.6).

### 1.2 What tjs is

**tjs**, for typed JavaScript, is the IR at which the engine makes its type assumptions and records them as operations. The name is a working name. tjs has three properties that the levels around it do not have together.

- **Every value has a representation:** tagged, int32, float64 or bit. A conversion between representations is an explicit op.
- **Every assumption is an op:** a check that names what it checks and carries a frame state, the description of where to continue if it fails.
- **Every op has an eval,** as in ign and mid, so a tjs function runs on the toolkit's interpreter. A failed check's eval throws a deoptimization signal instead of trapping.

The level is not new to JavaScript engines. V8's Maglev compiler builds a graph of this kind directly from bytecode and feedback, and its node list in V8 12.4 includes `CheckSmi`, `Int32AddWithOverflow`, `CheckMaps`, `LoadTaggedField` and `GenericAdd`: a type check, a checked integer operation, a check of an object's layout, a field load at a known offset, and a fallback to the generic operation. tjs follows the same division of work. It differs in starting from ign rather than from bytecode, which gives it SSA values and blocks for free, and in lowering to mid rather than to machine code, which gives it four backends.

![The three IRs of apps/js and the stages between them](img/tjs-three-levels.png)

All type decisions happen in the stage into tjs, and all check removal happens on tjs; the stage out of it only translates.

### 1.3 Why a separate IR

| Alternative | Why it was set aside |
| --- | --- |
| Add typed ops to ign | ign is the reference semantics of the engine: every later stage is checked against it. Typed ops would need representations on ign's values, and every pass and test on ign would have to deal with values that are not JavaScript values. |
| Add JavaScript checks and frame states to mid | mid is shared by the C and WebAssembly front ends, and its four backends would have to learn JavaScript's frame layout. A frame state refers to a bytecode position of a JavaScript function, which means nothing to C. |
| Keep one lowering from ign to mid, as the spike does | It works for the integer subset and does not scale: speculation, representation choice, check insertion and instruction selection are four decisions, and doing them in one pass makes each impossible to test or improve alone. |
| A separate IR between them | Speculation happens in one place, the translation from ign. Passes over checks have checks to work on. Lowering to mid becomes mechanical: each tjs op is a fixed mid sequence or a call. |

The last row is the design. The cost is one more IR definition and one more lowering to maintain, both small in the toolkit, and one more stage whose output has to be tested, which section 9 covers.

## 2. Concepts

Five terms carry the rest of this document. Each is defined here once, in the order in which the definitions depend on each other, and each is tied to the spike's code.

### 2.1 Representation

A **representation** is the form in which compiled code holds a value. tjs has four.

| Representation | What it holds | In step 3 | From step 5 |
| --- | --- | --- | --- |
| `tagged` | any JavaScript value | not used: there is no way to hold one in mid yet | a 32-bit word whose low bit says whether it is a small integer or a pointer into the heap |
| `int32` | a 32-bit signed integer | an `i32` in mid | the same |
| `float64` | a double | not used | an `f64` in mid |
| `bit` | the result of a comparison | an `i32` in mid, 0 or 1 | the same |

The distinction matters because one JavaScript variable can be held in different representations at different points of one function. A loop counter can be an untagged `int32` inside the loop and be tagged only where it escapes to code that expects any value. The op that changes a representation is always explicit in tjs, so a pass can count and move conversions.

Every tjs value carries its representation as `v.rep`. For ops it comes from the op's definition, for block parameters from a side table, `ARG_REP`, and for a function's parameters from `fn.meta.reps`. The printer shows it on block parameters as `%2 = arg int32`.

### 2.2 Speculation

**Speculation** is compiling code under an assumption about the representation of a value that the program does not guarantee. `s + i` in `sum` is compiled to a 32-bit addition because `s` and `i` are assumed to be small integers. Nothing in JavaScript ensures this; `sum` could be called with a string.

Where the assumptions come from changes over the roadmap; what is done with them does not.

- In step 3 the assumption is fixed: every argument is an `int32`, and every value computed from arguments and integer constants by integer operations is too. `speculate.ts` makes it for whole functions or not at all.
- From step 9 the assumption comes from feedback: what each operation saw while the interpreter ran it. `speculate.ts` then makes it per operation, and a function can mix speculated and generic operations.

### 2.3 Check

A **check** is the test that guards an assumption at run time. In tjs a check is not a separate branch but part of an op: a **checked op** such as `checked_int32_add` is the machine operation together with the list of checks that guard it, in its attribute `checks`. Five kinds of check exist, one for each way an `int32` operation can disagree with JavaScript.

| Check | Fails when | JavaScript example | JavaScript's result |
| --- | --- | --- | --- |
| `overflow` | the exact result is outside int32 | `2147483647 + 1` | 2147483648 |
| `zero` | a divisor is 0 | `5 % 0` | `NaN` |
| `minus_zero` | the exact result is negative zero | `0 * -5`, `-4 % 2` | `-0` |
| `remainder` | a division is not exact | `7 / 2` | 3.5 |
| `unsigned` | an unsigned shift's result exceeds 2³¹ - 1 | `-1 >>> 0` | 4294967295 |

A check that a pass proves impossible is removed from the list. A checked op with no check left is replaced by its **plain** op, `int32_add` for `checked_int32_add`, which has no checks, no frame state and no effect. This makes the check list the unit of optimization: section 7's pass works by shortening it.

### 2.4 Frame state

A **frame state** describes where execution continues when a check fails. In general it names a function, a bytecode offset, and the values that the interpreter's registers and accumulator must hold to continue at that offset. In tjs a frame state is a value, made by the op `frame_state`, and every checked op takes it as its last argument. Making it a value has a practical reason: the toolkit tracks the uses of values, so a pass that removes checks automatically leaves a frame state unused, and the standard dead-code pass removes it; a pass that duplicates a check duplicates the use.

In step 3 there is exactly one frame state per function, at its entry, holding its arguments:

```text
%1 = frame_state restart sum@0 (%a0)
```

### 2.5 Restart and deoptimization

What happens at a failed check is either of two things, and step 3 uses the simpler one.

- **Restart.** The compiled call is abandoned and the same call is made again on the interpreter, from the start, with the same arguments. Its frame state is the entry state above. It is correct only if the abandoned attempt left no trace, which is why step 3 compiles only functions without effects (guide, section 9.1).
- **Deoptimization.** The compiled code stops at the check, and the interpreter continues at the check's bytecode offset with the registers the frame state lists. Nothing is repeated, so it is correct for code with effects. It needs frame states at every check, a way for compiled code to hand values to the interpreter, and an interpreter that can start in the middle of a function. That is step 10.

The ops, the passes and the lowering of tjs are the same for both. Only the frame states differ: their mode is `restart` in step 3 and becomes `resume` in step 10. Section 6 says how resume states will be produced.

In the tjs interpreter, a failed check throws the exception `Deopt`, which carries the evaluated frame state and the check's kind. In compiled code it is a trap. The tests in section 9 rely on the two corresponding exactly.

## 3. Three functions through tjs

This section follows `sum`, `gcd` and `collatz` from the milestone 1 corpus through tjs, using the spike's new command `tjs`. Everything shown is output of the spike as it stands with this document. The ign form of `sum` is in section 4.3 of the guide; the walk starts one stage later.

### 3.1 sum: speculation, then one check removed

Speculation turns each ign op into the tjs op of its representation. `--raw` shows the result before any pass:

```text
$ npm run js -- tjs corpus/sum.listing sum --raw
fn sum(%a0) {
  entry:
    %1 = frame_state restart sum@0 (%a0)
    jump b0()
  b0:
    %4 = int32_constant 0
    %5 = int32_constant 0
    jump b4(%5, %4)
  b4:
    %2 = arg int32
    %3 = arg int32
    %6 = int32_lt %2, %a0
    br %6, b11(), b29()
  b29:
    ret %3
  b11:
    %7 = checked_int32_add %3, %2, checks=overflow, state=%1
    %8 = int32_constant 1
    %9 = checked_int32_add %2, %8, checks=overflow, state=%1
    jump b4(%9, %7)
}
```

The function now takes only its declared parameter, `%a0`: the closure and the receiver, which ign carried, are not needed by an integer function. The two loop variables are `int32` block parameters. The comparison `i < n` produces a `bit`. The two additions are checked, both for overflow, and both continue at the same frame state, the entry with `%a0`.

Check elimination then removes one of the two checks:

```text
$ npm run js -- tjs corpus/sum.listing sum
  …
  b11:
    %7 = checked_int32_add %3, %2, checks=overflow, state=%1
    %8 = int32_constant 1
    %10 = int32_add %2, %8
    jump b4(%10, %7)
}
```

`i + 1` became the plain `int32_add`. Block `b11` is reached only by the true edge of `br %6`, so in `b11` the condition `%2 < %a0` holds. `%a0` is at most 2³¹ - 1, so `%2` is at most 2³¹ - 2, and `%2 + 1` cannot overflow. The pass derives this from ranges, without knowing that `%2` is a loop counter. The check on `s + i` stays, and must: `sum(100000)` overflows there.

The mid lowered from this has one overflow test where the direct lowering of the milestone 1 guide had two:

```text
$ npm run js -- mid corpus/sum.listing sum
  …
  b11:
    %6 = i32.add %2, %1
    %7 = i32.xor %2, %6
    %8 = i32.xor %1, %6
    %9 = i32.and %7, %8
    %10 = i32.const 0
    %11 = i32.lt_s %9, %10
    br %11, bail(), ok1()
  bail:
    unreachable
  ok1:
    %12 = i32.const 1
    %13 = i32.add %1, %12
    jump b4(%13, %6)
}
```

### 3.2 gcd: the check mid could not remove

Section 1.1 described a check that mid's optimizer keeps although it can never fail: the test that the divisor of `a % b` is not zero, inside the loop `while (b !== 0)`. In tjs the check is visible as a check, and the pass removes it:

```text
$ npm run js -- tjs corpus/gcd.listing gcd
fn gcd(%a0, %a1) {
  entry:
    %2 = frame_state restart gcd@0 (%a0, %a1)
    jump b0(%a1, %a0)
  b0:
    %3 = arg int32
    %4 = arg int32
    %5 = int32_constant 0
    %6 = int32_eq %3, %5
    br %6, b24(), b6()
  b6:
    %7 = checked_int32_mod %4, %3, checks=minus_zero, state=%2
    jump b0(%7, %3)
  b24:
    ret %4
}
```

`b6` is reached by the false edge of `%3 === 0`, so `%3` is not zero there, and the `zero` check is gone. The `minus_zero` check stays: `-48 % 18` passes through `-12 % 6`, whose JavaScript result is `-0`. After mid's optimizer, the loop body is one remainder and one test:

```text
$ npm run js -- mid corpus/gcd.listing gcd -O
fn gcd(%0, %1) {
  entry:
    jump b0(%1, %0)
  b0:
    %2 = arg
    %3 = arg
    br %2, b6(), b24()
  b24:
    ret %3
  b6:
    %6 = i32.rem_s %3, %2
    %7 = i32.eqz %6
    %8 = i32.const 0
    %9 = i32.lt_s %3, %8
    %10 = i32.and %7, %9
    br %10, bail(), b0(%6, %2)
  bail:
    unreachable
}
```

The direct lowering of the guide produced three tests in this loop: divisor zero, the pair -2147483648 and -1, and negative zero. The first is gone by the branch fact. The second is gone because tjs's `checked_int32_mod` does not have that check at all: in JavaScript `-2147483648 % -1` is `-0`, which the `minus_zero` check already catches, so the direct lowering tested for the same failure twice.

### 3.3 collatz: a fact from a remainder

`collatz` computes `n = n % 2 === 0 ? n / 2 : 3 * n + 1`. It starts with ten checks and keeps four:

```text
$ npm run js -- tjs corpus/gcd.listing collatz
  …
  b9:
    %8 = int32_constant 2
    %9 = checked_int32_mod %2, %8, checks=minus_zero, state=%1
    %10 = int32_constant 0
    %11 = int32_eq %9, %10
    br %11, b21(), b28()
  b28:
    %12 = int32_constant 3
    %13 = checked_int32_mul %2, %12, checks=overflow, state=%1
    %14 = int32_constant 1
    %15 = checked_int32_add %13, %14, checks=overflow, state=%1
    jump b36(%15)
  b21:
    %16 = int32_constant 2
    %20 = int32_div %2, %16
    jump b36(%20)
  …
```

The division `n / 2` has no check left. The constant divisor excludes `zero` and `overflow`, a positive divisor excludes `minus_zero`, and `remainder` is excluded by the branch: `b21` is reached when `n % 2 === 0`, so `n` is a multiple of 2 and the division is exact. `3 * n` lost its `minus_zero` check, because a product with a positive constant is zero only when `n` is zero, and that zero is positive.

### 3.4 Where each value came from

Tracing now passes through one more stage. The addition of `sum` in mid leads back through tjs and ign to its bytecode instruction:

```text
$ npm run js -- trace corpus/sum.listing sum i32.add
mid     %6 = i32.add %2, %1
tjs     %7 = checked_int32_add %3, %2, checks=overflow, state=%1
ign     %10 = add %9, %7, 1
source  Add r0, [1]                                                sum@13
```

Whole programs behave as before. Every corpus program prints what node printed with its integer functions compiled through tjs, and `sum.js` makes one compiled call and one bailout, as with the direct lowering:

```text
$ npm run js -- run corpus/sum.listing --compiled --stats --check
interpreted calls: main 1, sum 1; compiled calls: 1; bailouts: 1
45 4999950000
same output as node
```

## 4. The ops

This section lists the ops of tjs: the 29 that the spike defines for step 3, beside the block parameter and the terminators that `tk.frag.edges` supplies, and the ones later steps add, with the step that adds each. The definitions are in `src/tjs.ts`.

### 4.1 Naming and effects

An op's name says its representations: `int32_lt` compares two `int32` values, and a future `float64_lt` will compare two doubles. A checked op starts with `checked_`. Every op belongs to one of four effect classes, which decide what the toolkit's standard passes may do with it.

| Effect | Ops | Meaning for passes |
| --- | --- | --- |
| none | constants, plain arithmetic except division and remainder, bitwise ops, comparisons, bit ops, `frame_state` | pure: removed when unused, free to move and to merge with an identical op |
| `deopt` | every checked op | may stop the function: kept when unused, not moved past another effect |
| `trap` | `int32_div`, `int32_mod` | may trap on a zero divisor if a check was removed wrongly: kept in place |
| `call` | `call_int32` | runs another function |

The `trap` class deserves a sentence. A plain division exists only after a pass proved its divisor non-zero, so it never traps in a correct program. It is still not marked pure, so that a wrong proof shows up as a trap at the same place in tjs and in compiled code, rather than as a moved trap that is hard to trace.

### 4.2 The ops of step 3

| Group | Ops | Operands → result | Checks | Eval |
| --- | --- | --- | --- | --- |
| Constant | `int32_constant {value}` | → int32 |  | the value |
| Checked arithmetic | `checked_int32_add`, `checked_int32_sub` | int32, int32, frame → int32 | overflow | exact result on host numbers; a failed check throws `Deopt`; otherwise the wrapped machine result |
|  | `checked_int32_mul` | int32, int32, frame → int32 | overflow, minus\_zero | as above; the machine result is `Math.imul` |
|  | `checked_int32_div` | int32, int32, frame → int32 | zero, overflow, minus\_zero, remainder | as above; the machine result truncates |
|  | `checked_int32_mod` | int32, int32, frame → int32 | zero, minus\_zero | as above |
|  | `checked_int32_neg` | int32, frame → int32 | minus\_zero, overflow | as above |
|  | `checked_int32_shr_logical` | int32, int32, frame → int32 | unsigned | as above; the machine result is the unsigned result's bits |
| Plain arithmetic | `int32_add`, `int32_sub`, `int32_mul`, `int32_div`, `int32_mod`, `int32_neg`, `int32_shr_logical` | the same without the frame |  | the machine result; division and remainder throw `Trap` on a zero divisor, and division also on -2147483648 / -1 |
| Bitwise | `int32_and`, `int32_or`, `int32_xor`, `int32_shl`, `int32_sar` | int32, int32 → int32 |  | JavaScript's operator, which is defined on int32 |
| Comparison | `int32_eq`, `int32_lt`, `int32_le`, `int32_gt`, `int32_ge` | int32, int32 → bit |  | a boolean |
| Bit | `bit_not`, `int32_to_bit` | bit → bit; int32 → bit |  | `!b`; `x !== 0` |
| Frame state | `frame_state {func, offset, mode}` | any values → frame |  | `{ func, offset, kind, values }` |
| Call | `call_int32 {target}` | int32 … → int32 |  | the callee's result, or the `Deopt` of a check inside it |
| Control | `jump`, `br`, `ret` | `br` takes a bit; `ret` an int32 |  | from `tk.frag.edges` |

The eval of a checked op is the definition of correctness for every pass. It computes what JavaScript computes, runs the checks that the op still lists, and returns what the machine instruction returns. If a pass removes a check that was needed, the eval returns the machine's wrong number instead of throwing `Deopt`, which is exactly what compiled code would do. The tests of section 9 compare that number with the interpreter's and catch the mistake at the tjs level, before any code is generated.

### 4.3 The ops later steps add

These ops are planned, not implemented. Their names follow the conventions above; their exact operands are decided in the step that adds them.

| Step | Ops | What they are for |
| --- | --- | --- |
| 3, as a task | `float64_add`, `float64_sub`, `float64_mul`, `float64_div`, the `float64_` comparisons, `int32_to_float64` | functions that compute on doubles, which mid can execute without a runtime |
| 5: values of our own | `tag_int32`, `check_int32`, `check_number`, `tag_float64`, `bit_to_tagged` | moving between `tagged` and the untagged representations; `check_` ops take a frame state and fail on a value of another type |
| 5 | `generic_binary {op}`, `generic_compare {op}`, `generic_call` | operations on `tagged` values whose types are not speculated: each becomes a call to the runtime's generic operation, written in rtq |
| 6: object model | `check_map`, `load_field {offset}`, `store_field {offset, barrier}`, `allocate {size}`, `check_bounds`, `load_element` | property and element access on objects whose layout was speculated |
| 10: deoptimization | `deopt` (a terminator that always deoptimizes), frame states with mode `resume` and a parent frame state for inlined calls | resuming in the interpreter, and inlining |

The generic ops are what make the baseline compiler of step 7 a special case of tjs rather than a separate compiler. A function in which nothing is speculated is a tjs function made only of generic ops, constants and control flow, and it lowers to mid as calls into the runtime. Step 7 is therefore the speculation policy "speculate nothing", and step 10 is the policy "speculate what the feedback says", over the same IR, passes and lowering.

## 5. Building tjs from ign

The translation from ign to tjs, in `src/speculate.ts`, is where every type decision is made. This section describes it as it is in step 3 and as it becomes when feedback exists, because the two differ only in where the decisions come from.

### 5.1 Step 3: one assumption for a whole function

In step 3 the translation has two phases. The first decides which functions are translated at all, and gives each value of those functions a type, `int` or `bool`. It is the analysis the spike's direct lowering already had, moved unchanged into `speculate.ts` (guide, sections 9.2 and 9.5): every argument is assumed to be an `int32`, types are propagated to a fixed point through block parameters, calls are accepted when their callee is known from an immutable context slot and is itself translated, and the module is iterated until no function is dropped.

The second phase builds the tjs function. It creates one `frame_state` at the entry, gives every block parameter the representation of its type, and then translates each ign value by one line of a table:

| ign op | tjs op | Checks it starts with |
| --- | --- | --- |
| `smi`, `num` | `int32_constant` |  |
| `add`, `sub` | `checked_int32_add`, `checked_int32_sub` | overflow |
| `inc`, `dec` | `checked_int32_add`, `checked_int32_sub` with the constant 1 | overflow |
| `mul` | `checked_int32_mul` | overflow, minus\_zero |
| `div` | `checked_int32_div` | zero, overflow, minus\_zero, remainder |
| `mod` | `checked_int32_mod` | zero, minus\_zero |
| `neg` | `checked_int32_neg` | minus\_zero, overflow |
| `shr` | `checked_int32_shr_logical` | unsigned |
| `bitor`, `bitxor`, `bitand`, `shl`, `sar` | `int32_or`, `int32_xor`, `int32_and`, `int32_shl`, `int32_sar` |  |
| `bitnot` | `int32_xor` with -1 |  |
| `eq`, `strict_eq`, `lt`, `gt`, `le`, `ge` | `int32_eq`, `int32_eq`, `int32_lt`, `int32_gt`, `int32_le`, `int32_ge` |  |
| `not`; `to_boolean` | `bit_not`; `int32_to_bit`, or nothing when the operand is already a bit |  |
| `to_numeric` | nothing: the value itself |  |
| `call` | `call_int32 {target}` with the call's arguments |  |
| `context`, `ctx_get`, `oddball` | nothing: they only named the callee and the receiver |  |

Every check starts in the list. Speculation does not try to be clever; removing checks is the job of section 7's pass, which has the facts to do it. Keeping the two apart is what makes each testable: the speculated function must already compute the right numbers or deoptimize, and the pass must only ever change which inputs deoptimize, never a result.

Each tjs value records the ign value it was made from and the bytecode position of its instruction, with `b.origin(v)` and `b.loc`, as the translation from bytecode to ign does. That is what makes the trace of section 3.4 reach the listing.

### 5.2 From step 9: one decision per operation

When the interpreter records feedback (step 9), each ign op with a `slot` attribute has a record of the kinds of value it saw. Speculation then decides per op rather than per function. A sketch of the decisions for a binary operator, to be fixed when step 9 defines the feedback it records:

| What the slot saw | tjs op | Operands are converted by |
| --- | --- | --- |
| only small integers | `checked_int32_add` | `check_int32` on a tagged operand |
| numbers | `float64_add` | `int32_to_float64` or `check_number` |
| anything else, or nothing yet | `generic_binary {op: 'add'}` | `tag_int32`, `tag_float64` on an untagged operand |

A function is then always translated: an operation without useful feedback stays generic, and the function still compiles, as a mixture of speculated and generic operations.

This makes a second job necessary, **representation selection**: choosing, for each value used in several places, which representation to keep it in, and inserting the conversions. The hard case is a block parameter in a loop. A loop counter that is speculated `int32` in the loop body but flows into a generic call after the loop should be untagged inside the loop and tagged once at the exit, not tagged and untagged on every iteration. V8's Maglev makes this decision as "phi untagging", and this node build lists it as the flag `--maglev-untagged-phis`. In tjs it is a pass after speculation that looks at the uses of each block parameter and moves conversions out of loops.

Step 3 needs none of this. With one assumption per function, every value already has the only representation it can have. The interfaces are in place for it: `rep` on every value, `ARG_REP` on block parameters, and conversions as explicit ops.

## 6. Frame states

A frame state is the part of tjs that step 3 uses least and step 10 depends on most. This section specifies both forms, and how the second will be produced, so that step 3's code leaves room for it.

### 6.1 Step 3: restart states

Each tjs function has one frame state, made first in its entry block:

```text
%2 = frame_state restart gcd@0 (%a0, %a1)
```

Its values are the function's arguments, its offset is 0, and its mode is `restart`. Every checked op of the function takes it. When the lowering to mid meets a `frame_state`, it emits nothing, because a restart needs nothing from compiled code: the caller still has the arguments it passed. When check elimination removes the last check that uses it, the `dce` pass that runs after it removes the frame state too; `collatz` keeps its own because four checks remain.

### 6.2 Step 10: resume states

A resume state lets the interpreter continue in the middle of a function, at the bytecode instruction whose check failed, as if that instruction were executed next. It must therefore hold the value of everything the interpreter reads from that instruction on.

| Field | Content |
| --- | --- |
| `func` | the function |
| `offset` | the bytecode offset of the instruction to execute next |
| `mode` | `resume` |
| values | the accumulator, if it is live at `offset`; the current context; each register that is live at `offset`, in register order. Which registers these are is recorded as an attribute, so the values can be matched to registers again. |
| parent | for a function inlined into another, the frame state of the call in the caller, so that one failed check rebuilds two interpreter frames |

V8 makes the same choice of contents. Its optimizing compilers keep, for every point where they may deoptimize, the registers that are live at that bytecode offset, computed by a liveness analysis over the bytecode (`src/compiler/bytecode-analysis.cc` and `bytecode-liveness-map.cc` in V8 12.4).

### 6.3 How the translator will produce resume states

Only the translation from bytecode to ign knows which SSA value each register holds at each instruction; after it, registers no longer exist. The resume state must therefore be captured there, in three parts.

1. **Liveness.** A backward dataflow analysis over the bytecode's blocks computes, for each instruction, the registers and accumulator it may read before they are written again. The gen and kill sets come from the bytecode table: operands of type `Reg`, `RegList` and `RegPair` read registers, `RegOut`, `RegOutList`, `RegOutPair` and `RegOutTriple` write them, and the column "implicit" says whether the accumulator is read or written. The toolkit's `tk.std.dataflow` with `dir: 'backward'` solves it.
2. **Capture.** Before translating an instruction that can deoptimize (every instruction with a feedback slot), the translator reads the current SSA value of each live variable with `ssa.readVar` and builds an ign `state` value from them.
3. **Attachment.** The ign op made for the instruction takes the state as an extra last operand, as tjs's checked ops take theirs. Speculation copies it into a tjs `frame_state` of mode `resume`.

An operand rather than a side table is the recommended attachment for the same reason as in tjs: the toolkit's use lists then keep it valid through every pass, and nothing else has to. The cost is that ign ops with slots gain an operand that their evals ignore.

Two things in this plan are open. Reading every live register at every instruction with a slot creates block parameters for variables the SSA builder would otherwise not have needed, which may enlarge ign noticeably; how much has to be measured. And the interpreter must be able to start at an offset with given register values, which `module.run` on ign cannot do. Section 11.4 of the milestone 1 guide discusses the options; it is the decision step 10 starts with.

## 7. Passes on tjs

Step 3 has one pass, check elimination, in `src/checks.ts`. This section explains what it knows, how it learns it, the rule for each check, and what it achieves on the corpus. It then lists the passes that should follow it.

### 7.1 Facts

For each `int32` value, the pass may know three things, together called a **fact**:

- a **range** `[lo, hi]` within which the value lies, by default the whole int32 range;
- that the value is **not zero**;
- numbers the value is a **multiple of**.

Facts come from two sources only. A constant is its own range. And a branch decides its condition for the blocks it leads to: in a block that is reached only through one edge of a `br`, the branch's condition is known to be true or false. From the condition, the pass learns facts about the comparison's operands.

| Condition, and which edge | What is learned |
| --- | --- |
| `int32_lt x, y`, true | `x ≤ y.hi - 1` and `y ≥ x.lo + 1` |
| `int32_lt x, y`, false | `y ≤ x.hi` and `x ≥ y.lo` |
| `int32_le`, `int32_gt`, `int32_ge` | the same rules with the operands swapped or the bound shifted by one |
| `int32_eq x, k` with a constant k, true | `x = k`; if `x` is `x' % c` with a constant `c` and `k = 0`, then `x'` is a multiple of `c` |
| `int32_eq x, 0`, false | `x` is not zero |
| `int32_to_bit x`, true; false | `x` is not zero; `x = 0` |
| `bit_not c` | what `c` gives on the other edge |

A fact is about an SSA value, so it holds in every block that the branch's target dominates, and nowhere else. The pass walks the dominator tree from the entry, adds the facts of the edge that reaches each block when it enters the block, and removes them when it leaves. The undo log that does this is fifteen lines, the same technique `apps/typed`'s `speed-guards.ts` uses for its guard plan.

The results of operations get no range of their own: an operation's result is assumed to be any int32. This is the main weakness of the pass, and the first thing to improve, as section 7.4 lists.

### 7.2 Rules

For each check of each checked op, one rule decides whether the facts make it impossible. `X` and `Y` are the ranges of the first and second operand.

| Op | Check | Impossible when |
| --- | --- | --- |
| `checked_int32_add` | overflow | `X.lo + Y.lo ≥ -2³¹` and `X.hi + Y.hi ≤ 2³¹ - 1` |
| `checked_int32_sub` | overflow | `X.lo - Y.hi ≥ -2³¹` and `X.hi - Y.lo ≤ 2³¹ - 1` |
| `checked_int32_mul` | overflow | all four products of the range bounds lie within int32 |
|  | minus\_zero | (`x` is not zero or `Y.lo ≥ 0`) and (`y` is not zero or `X.lo ≥ 0`) |
| `checked_int32_div` | zero | `y` is not zero |
|  | overflow | `X.lo > -2³¹`, or `y` cannot be -1 |
|  | minus\_zero | `x` is not zero, or `Y.lo ≥ 0` |
|  | remainder | `y` is the constant 1 or -1, or a constant `c` that `x` is a multiple of |
| `checked_int32_mod` | zero | `y` is not zero |
|  | minus\_zero | `X.lo ≥ 0` |
| `checked_int32_neg` | minus\_zero; overflow | `x` is not zero; `X.lo > -2³¹` |
| `checked_int32_shr_logical` | unsigned | `X.lo ≥ 0`, or `y` is a constant whose low five bits are not zero |

A value is "not zero" when a fact says so or its range excludes zero. When a rule removes a check, the pass rewrites the op's `checks` attribute with `v.setAttr`; when it removes the last one, it replaces the op with its plain form with `v.replaceWith`. Both are recorded mutations, so the toolkit's module diffs and value traces show which checks the pass removed and where.

### 7.3 Results on the corpus

![Checks before and after check elimination, per integer function of the corpus](img/tjs-check-elimination.png)

The four functions that keep every check each do so for a reason the passes of section 7.4 can address. `popcount` subtracts 1 from a value known only to be non-zero, which does not exclude -2³¹. `div` divides by an argument nothing constrains. `inner` and `middle` add constants to arguments of unknown range, and only a caller's facts could help them, which requires inlining.

### 7.4 Passes to add

| Pass | What it would remove or improve | Example in the corpus |
| --- | --- | --- |
| Result ranges: give `int32_and` with a constant, `int32_shr_logical` with a constant, the plain ops and the comparisons a range | checks on values computed from masked or shifted values | `hash` once it is an integer function: `h ^ (i & 255)` |
| Induction variables: recognize a block parameter that starts at a constant and grows by a constant, and give it a range | checks on loop counters beyond the one the loop condition guards; `minus_zero` on `i % k` for a counter that starts at 0 | `sum`'s `i` is at least 0, which a `% k` on it would use |
| Redundant checks: an identical checked op dominated by another becomes the first one's result | repeated `a[i]` or `a.x` in one function, from step 6 on | none yet |
| Check hoisting: a check whose operands do not change in a loop moves to the loop's preheader | from step 6 on, map checks of an object used throughout a loop | none yet |

The first two are small extensions of the existing pass, with facts that already have their form. The last two depend on ops that step 6 adds, and become important there, because a property access in a loop checks the same object's layout on every iteration.

## 8. Lowering to mid, and what mid needs

The lowering from tjs to mid, in `src/lower.ts`, makes no decisions. This section describes it, and then the three additions to mid that later steps need. The additions differ from what I proposed in conversation before writing this document: two of them turn out to need no backend support beyond what exists, and the third is a pair of mid ops that the backends can adopt one at a time.

### 8.1 The lowering

Each tjs op becomes a fixed mid sequence. Plain ops and comparisons become the mid op of the same meaning, a bit becomes an `i32` holding 0 or 1, and `call_int32` becomes a direct `call`. A checked op becomes its mid op with one test for each check it still lists. A test either runs before the operation, when the operation's machine instruction would trap (a zero divisor), or after it, when it needs the result (an overflow). The tests are a table, one entry per op and check:

```ts
checked_int32_add: {
  // the sum overflowed when both operands differ in sign from it
  overflow: { when: 'after', test: (b, x, y, r) => b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, r), b['i32.xor'](y, r)), b['i32.const'](0)) },
},
```

A failed test branches to the function's `bail` block, which is `unreachable`. `frame_state` produces nothing in step 3. The whole path from ign to mid is `lowerIntegers` in the same file: speculate, eliminate checks, lower. Its interface is the one the spike's direct lowering had, so the runtime, the WebAssembly tier, the native path and the command line use it unchanged.

### 8.2 Overflow arithmetic

> **Superseded in part (CTK-038, 2026-12-08):** the ops are built as three single-result predicates
> (`i32.add_overflow x, y` → 0 or 1) beside the plain arithmetic, not as two-result ops read through `proj`. See the
> ticket's design-doc/01, section 3, for the reasons. The text below is the original proposal.

A checked addition costs, after mid's optimizer, the addition, two exclusive-ors, an and, a comparison and a branch. On x86-64 that is seven instructions where `add` and `jo` would do. Every native target has an overflow flag or a cheap equivalent, and WebAssembly has neither.

The proposal is three mid ops, `i32.add_overflow`, `i32.sub_overflow` and `i32.mul_overflow`, each with two results read through mid's existing `proj`: the wrapped result, and 1 if the exact result is outside int32. Their evals are exact. mid already has a mechanism for ops that not every target has: `legalizeMid` rewrites mid-only ops into the WebAssembly subset that every backend reads. It would rewrite these into today's sequences by default, and keep them for a backend that asks to, so that x86-64 and AArch64 can select `jo` and `b.vs`. The lowering of tjs then emits the overflow ops, and the backends adopt them one at a time with no change in behaviour, which the existing gates check.

### 8.3 Side exits

Deoptimization needs compiled code to hand the values of a frame state to the runtime. In conversation I described this as a backend feature: an out-of-line stub that knows where the register allocator put each value. That is how V8 does it, and it is not necessary here.

A side exit can be an ordinary call followed by `unreachable`: a call to an imported function `deoptimize`, whose arguments are the frame state's number and its values. The callee receives the values as arguments, so no backend has to describe its register assignment, and the WebAssembly backend works as well as the native ones. The runtime's `deoptimize` rebuilds the interpreter frame and continues there, and the trap that follows the call never runs. What remains for the backends is to keep these calls out of the hot path. In the x86-64 code of `sum` in the milestone 1 guide, the trap block already sits after the loop; whether mid's block layout does this by rule for every block that ends in `unreachable` is to be checked.

The other half of deoptimization is **lazy** deoptimization: compiled code whose assumptions became false while it was suspended in a call, for example because the callee changed the layout of an object the caller had checked. V8 finds such frames on the stack and patches their return addresses. Here, every call from code with such assumptions can be followed by a test of one word, "this code is invalid", that leads to a side exit. It costs a load and a branch per call, and needs nothing from the backends.

### 8.4 Roots for a moving collector

A collector that moves objects must find and update every pointer that compiled code holds, including those in registers and stack slots during a call. The usual answer is stack maps emitted by the backends, which WebAssembly cannot provide at all, since a WebAssembly program cannot read its own stack.

mid already has the other answer. Its `gcroots` pass, written for MicroPython on ctk-c, stores every value that may hold a pointer and is live across a call into a slot of the shadow stack before the call, so a collector scanning the shadow stack sees it. Because MicroPython's collector does not move objects, the pass never reloads the values. Two changes make it serve a moving collector: reload each saved value from its slot after the call, and save only the values that are pointers. The second is where tjs helps: the lowering knows which mid values were `tagged` in tjs, so it can tell the pass exactly, rather than letting it treat every `i32` as a possible pointer. Both changes are within one pass of `packages/mid`, and all four backends get precise roots from them.

### 8.5 Summary

| Addition | Where | Needed by | Backend work |
| --- | --- | --- | --- |
| `i32.add_overflow`, `i32.sub_overflow`, `i32.mul_overflow` | `packages/mid` ops and `legalizeMid` | speed only; step 3 works without it | optional, per backend: select the flag form |
| side exit as a call to `deoptimize` | the tjs lowering | step 10 | none |
| lazy deoptimization by an invalidation word | the tjs lowering and the runtime | step 10 | none |
| `gcroots` reloads after calls, and takes a set of pointer values | `packages/mid/src/opt/gcroots.ts` | a moving collector, step 8 | none |

## 9. Testing

tjs adds two stages to the pipeline, and each gets an oracle from the stage before it. This section states the oracle of each stage, the tests that apply it, and one test the spike does not yet have.

### 9.1 One oracle per stage

| Stage | Oracle | Test in `test/tjs.test.ts` |
| --- | --- | --- |
| speculation: ign → tjs | the ign interpreter, calling the same function as JavaScript calls it | `tjs, before and after check elimination: …` |
| check elimination: tjs → tjs | tjs before the pass | the same test, and the rule that removing checks never adds a deopt |
| lowering: tjs → mid | tjs after the pass | `mid lowered from tjs traps exactly where tjs deopts, …` |
| mid → WebAssembly and native code | mid's interpreter | the tests of `test/lower.test.ts`, which now run through tjs |
| whole programs | node's output | `… with its integer functions compiled, it still prints what node printed` in `test/interp.test.ts` |

The first two rows use one rule, the contract of the milestone 1 guide (section 9.1) applied to tjs. For each function and each list of arguments, the reference result comes from the ign interpreter. The tjs function, run with the toolkit's interpreter, must either return that number or throw `Deopt`, and must throw `Deopt` when the reference is not an int32. This is checked twice, on the function as speculation made it and after check elimination, and a third assertion requires that an input which did not deoptimize before the pass does not deoptimize after it.

The lowering row is stricter. tjs and mid must agree exactly: the same number, or a `Deopt` in tjs where mid traps. Any difference is a bug in the lowering, whichever of the two is right.

### 9.2 What the argument lists contain

The checks are about boundaries, so the argument lists are chosen to cross them: `sum(65537)` and `sum(100000)`, whose running sum leaves int32; `gcd(5, 0)`, `gcd(-48, 18)` and `gcd(-2147483648, -1)` for the zero, negative-zero and minimum-value cases of `%`; `fib(-2147483648)`; `outer(1)`, which overflows three calls deep. Two kinds of input are excluded because JavaScript itself never finishes on them: `sum(2147483647)` loops 2³¹ times on the reference interpreter, and `collatz` loops forever for 0 and for negative starts. Every function must be an integer function; a function that speculation rejects is tested by the rejection tests of the milestone 1 guide instead.

### 9.3 Tests of the pass itself

Two tests pin the pass's behaviour on the corpus. One asserts the number of checks before and after the pass for `sum` (2 and 1), `fib` (3 and 1), `gcd` (2 and 1) and `collatz` (10 and 4), and that `collatz`'s division became the plain `int32_div`. The other asserts that a mid value's trace passes through tjs to the bytecode instruction. The counts will change as passes are added; a change that lowers them is an improvement to record, and one that raises them is a regression to explain, as the repository's gates treat counts.

### 9.4 A test to add: random arguments

Hand-picked arguments find the boundaries someone thought of. A generated test should find the others: for each integer function, a few hundred argument lists drawn from a mix of small values, values near ±2³¹, zero, -1 and powers of two, run through the same two assertions, with a bounded number of steps on the reference interpreter so that non-terminating inputs are skipped rather than hung on. `apps/wasm/test/random-cfg.ts` has the seeded generator to copy. This is task 2 of section 10.

## 10. Implementation guide

The spike that accompanies the milestone 1 guide now contains tjs: `ctk-js-milestone-1-spike.patch` was regenerated with this document, and its direct lowering from ign to mid is gone, replaced by the path described here, as the repository's rule on refactors asks. This section lists the files, the tasks that take the spike's tjs to the finished step 3, and the definition of done. The repository rules of the guide's section 10.2 apply unchanged.

### 10.1 The files

| File | Lines | Responsibility |
| --- | --- | --- |
| `src/tjs.ts` | 198 | The IR: representations, checked and plain ops, frame states, `Deopt` and `Trap`, and the evals that define every op. |
| `src/speculate.ts` | 254 | ign to tjs: which functions are integer functions, which callee a call names, and the translation table of section 5.1. |
| `src/checks.ts` | 210 | Check elimination: facts, the dominator walk, the rules of section 7.2. |
| `src/lower.ts` | 210 | tjs to mid, the check tests of section 8.1, and `lowerIntegers`, the whole path. |
| `test/tjs.test.ts` | 127 | The tests of section 9. |

The command line gained `npm run js -- tjs <listing> [function]`, which prints tjs after check elimination, with `--raw` for the form before it and `--stats` for the check counts. `npm run js -- mid` takes `--raw` too, to lower without check elimination.

Read the files in the order of the pipeline: `tjs.ts` with sections 2 and 4 beside it, then `speculate.ts` with section 5, `checks.ts` with section 7, and `lower.ts` with section 8.

### 10.2 Tasks, in order

**Task 1: review the spike's tjs.** Read the four files as above and run `npm test -w apps/js`, which must report 49 passing tests in each of its two modes under node 22 (four of them are rtq's). Then pick two functions of the corpus and predict, before running `npm run js -- tjs`, which checks the pass will remove. A wrong prediction is either a gap in this document or a bug; record which in the ticket's log. *Done when* the log has the predictions and their outcome.

**Task 2: random arguments.** Add the generated test of section 9.4. Copy the seeded generator from `apps/wasm/test/random-cfg.ts`. Bound the reference interpreter's steps with the toolkit's `fuel` context field and skip inputs that exhaust it. *Done when* the test runs a few hundred argument lists per integer function in under ten seconds and passes, and the log records any failure it found on the way and its fix.

**Task 3: a table for speculation.** `speculateFunction` is a chain of conditions, like the spike's bytecode translator. Make it a table from ign op to a function that builds the tjs op, the same restructuring as task 4 of the guide, and in the same style, so that step 9 can replace entries rather than conditions. *Done when* the behaviour and the tests are unchanged.

**Task 4: result ranges and induction variables.** Extend `checks.ts` with the first two rows of section 7.4. Give results of `int32_and` with a non-negative constant the range `[0, constant]`, of `int32_shr_logical` with a constant shift of at least 1 the range `[0, 2³¹ - 1]`, and of comparisons nothing, since they are bits. Recognize a block parameter whose value on entry is a constant and whose value on every back edge is itself plus a positive constant, and give it the lower bound of its start. *Done when* each new rule has a test on a small function written for it, the corpus counts of section 7.3 are re-recorded, and the counts in the test of section 9.3 are updated with a note in the log.

**Task 5: float64.** Add the float64 ops of section 4.3 and a second speculation policy: for a function that is not an integer function but uses only numbers, parameters are `float64`, arithmetic uses the float64 ops, which need no checks because they compute exactly what JavaScript computes, and comparisons give bits. Leave `%` and the bitwise operators on doubles out; they need ToInt32 or fmod, which belong to the runtime of step 4. The runtime tries the int32 version of a function first, and the float64 version when the int32 version bails out. *Done when* `div(7, 2)` from `corpus/bits.js` runs compiled and returns 3.5, and the corpus prints what node printed.

**Task 6: overflow ops in mid.** Implement section 8.2: the three ops with exact evals and `proj` results, their expansion in `legalizeMid`, and their use in the tjs lowering. Then let the x86-64 backend keep and select them. This is a change to `packages/mid` and `packages/backend`, so it comes with their tests and runs the affected gates on both hosts. *Done when* the gates are green, and the cycle counts of `sum` on uu before and after are recorded in the log, measured with the repository's benchmark protocol.

### 10.3 Definition of done for step 3

- [ ] tjs has the ops of section 4.2, and every op's eval follows section 4.2's definition.
- [ ] Every integer function of the corpus is speculated, its checks eliminated and lowered, and the tests of section 9.1 pass in both modes.
- [ ] The random-argument test of section 9.4 passes.
- [ ] Check counts for the corpus are recorded in the log and pinned by the test of section 9.3.
- [ ] Every corpus program prints what node printed with its integer functions compiled.
- [ ] The native test passes on x86-64 and on AArch64.
- [ ] The float64 policy of task 5 runs `div(7, 2)` compiled.

## 11. What later steps add to tjs

tjs is introduced in step 3 with a narrow purpose and grows with almost every step after it. This section lists what each step adds, so that step 3's design can be judged against where it is going. The entries are plans.

| Step | What it adds to tjs | What stays the same |
| --- | --- | --- |
| 4: the runtime language | nothing in tjs itself; rtq functions become callable from mid, which the generic ops of step 5 need |  |
| 5: values and heap | the `tagged` representation, its conversions, and the generic ops, which lower to calls of rtq builtins | the check list, the frame states, the lowering's shape |
| 6: object model | `check_map`, field and element access, allocation; the redundant-check and hoisting passes of section 7.4 |  |
| 7: baseline compiler | a speculation policy that speculates nothing: every ign op becomes a generic op. Every function compiles. | the IR, the passes, the lowering |
| 8: collector | the set of `tagged` mid values handed to `gcroots` (section 8.4) |  |
| 9: feedback | a speculation policy driven by feedback, op by op; representation selection (section 5.2) | the IR, the passes, the lowering |
| 10: deoptimization | resume frame states (section 6), side exits and lazy deoptimization (section 8.3), inlining with parent frame states | the checks: a failed check resumes instead of restarting |

Two rows say the same thing in different words, and it is the main reason for tjs to exist as a separate level. The baseline compiler of step 7 and the optimizing compiler of step 10 are one compiler with two speculation policies. V8 has separate baseline and optimizing compilers, Sparkplug and Maglev or TurboFan, each with its own code; this project can have one, because tjs's generic ops make "nothing speculated" a valid tjs function, and its lowering does not care how many of a function's ops are speculated.

## Sources

The spike's files are in `apps/js` after applying `ctk-js-milestone-1-spike.patch` to commit `6e334e7` of `go-go-golems/compiler-toolkit`. All output shown was produced with node v22.23.5.

- [packages/toolkit/docs/guide.md](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/toolkit/docs/guide.md): `setAttr`, `replaceWith`, `tk.std.dominators`, `tk.std.dataflow`, `tk.frag.edges`.
- [packages/mid/src/opt/gcroots.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/mid/src/opt/gcroots.ts): the shadow-stack roots that section 8.4 extends.
- [packages/mid/src/legalize.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/mid/src/legalize.ts): `legalizeMid`, which section 8.2 extends.
- [apps/typed/src/passes/speed-guards.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/apps/typed/src/passes/speed-guards.ts): scoped facts on the dominator tree, the technique of section 7.1.
- [apps/wasm/test/random-cfg.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/apps/wasm/test/random-cfg.ts): the seeded generator for task 2.
- V8 [src/maglev/maglev-ir.h](https://github.com/v8/v8/blob/12.4.254.21/src/maglev/maglev-ir.h): the node kinds cited in section 1.2.
- V8 [src/compiler/bytecode-analysis.cc](https://github.com/v8/v8/blob/12.4.254.21/src/compiler/bytecode-analysis.cc) and [bytecode-liveness-map.cc](https://github.com/v8/v8/blob/12.4.254.21/src/compiler/bytecode-liveness-map.cc): register liveness for frame states, section 6.2.
- [apps/js: an Ignition bytecode front end for compiler-toolkit](01-milestone-1-guide.md): the milestone 1 guide this document extends.
- [rtq: the runtime language (step 4)](03-rtq-runtime-language-step-4.md): the language the generic ops will call into.
