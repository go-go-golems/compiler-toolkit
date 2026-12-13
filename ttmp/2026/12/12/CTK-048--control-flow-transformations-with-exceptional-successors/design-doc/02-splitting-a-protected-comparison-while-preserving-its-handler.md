---
Title: Splitting a protected comparison while preserving its handler
Ticket: CTK-048
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ssr-dispatch.ts
      Note: Implementation under review
ExternalSources: []
Summary: "Protected literal chains now keep the original handler and normal continuation on a guard miss. The native differential verifies getter effects and cleanup."
LastUpdated: 2026-12-12T15:58:36.875873389-05:00
WhatFor: "Implementation decisions, worked examples and validation for CTK-048."
WhenToUse: "Before extending this compiler transformation or interpreting its measurements."
---

# Splitting a protected comparison while preserving its handler

A compiler introduces a guard to test an assumption made by an optimization. If an earlier property read has already thrown, control must reach its handler before the guard can inspect the result. If that read succeeded and the guard fails, the read must not run a second time. These two requirements constrain where a compiler can split a basic block.

CTK-048 implements a protected split for a concrete JavaScript transformation in `b59c9c7`. It extends the guarded literal comparisons introduced by `95fa49b`. The implementation uses TJS, the JavaScript compiler's typed intermediate representation. No changes were required in the toolkit graph model or Mid. This report explains the evidence behind that choice, the proof needed for the rewrite and the cases still excluded.

## 1. Follow one protected expression

Start with a function that reads a tag, examines the result, reads another property and executes cleanup. The first property might be a getter. It can mutate the object or throw. So can either of the later reads. A JavaScript `finally` block executes even when the function has selected a return value. Throwing from that cleanup can supersede the return.

```js
function tag(o) {
  try {
    var x = o.tag
    switch (x) {
      case "a": return o.a
      case "b": return o.b
      default: return o.c
    }
  } catch (e) {
    return e
  } finally {
    o.done++
  }
}
```

The probe in `scripts/01-protected.ts` compiles this source with the application's own frontend and prints the TJS function. The actual graph is recorded in `sources/protected.txt`. The initial design sketched two throwing operations sharing a single block. The real translator gives us a better starting point. It terminates a protected block at a potential throw and creates a separate normal successor. In the recorded graph the relevant part reads as follows.

```text
b0
    %9 = named_load %a0.tag
    catch_branch b74(), b9_1()
b9_1
    %10 = string_constant "a"
    %11 = generic_compare strict_eq %9, %10
    catch_branch b74(), b19_2()
b19_2
    br %11, b33(), b24()
b24
    %12 = string_constant "b"
    %13 = generic_compare strict_eq %9, %12
    catch_branch b74(), b26_3()
b26_3
    br %13, b46(), b31()
```

Here `br` is a conditional transfer on a boolean. The first edge of `catch_branch` is the exceptional successor and the second is the normal successor. The latter can be used by an instruction that consumes the result. `b74` is the handler in this instance. The compiler never tests the string `b74`. The actual edge carries the block object and its incoming arguments.

The common input `%9` has already been evaluated before control reaches `b9_1`. If the getter throws, lowering sends the exception to `b74`. If it succeeds, `%9` is available in the continuation. A guard at the beginning of the comparison sequence can reuse this value on either path.

## 2. How the translator and the lowering agree

The bytecode frontend represents protected ranges and handler offsets. In `apps/js/src/ir.ts` a generic comparison is an operation with a call effect. The set `THROWING` is computed from operation specifications. This representation conservatively includes strict equality. `apps/js/src/translate.ts` chooses the innermost active handler and emits a normal block and a `catch_branch` terminator after a protected operation.

`apps/js/src/whole.ts` carries the two edges into TJS. During lowering, `lowerWholeBody` derives the block's active handler from its terminator. The code emitting a possibly throwing call checks the pending result and branches to that handler or propagates the exception out of the function. Normal execution eventually takes the second edge. The terminator and the earlier call jointly determine the execution semantics.

This explains a class of failures that structural verification alone cannot detect. Moving an old terminator to a suffix while leaving a throwing call in the prefix can change where its exception goes. The transformed function can have one terminator per block, all its values defined and every use dominated by its definition. The original handler is still missing from the path where the language requires it.

The conservative exclusions in `apps/js/src/narrow.ts` and `apps/js/src/inline.ts` protect other transformations. Inlining a call whose callee can throw involves mapping uncaught throws to a caller's handler. Numeric narrowing may require restoring a whole activation at a resume point. This change leaves both restrictions in place.

## 3. The supported split

The operation being optimized is strict equality between one already evaluated, tagged subject and canonical string literals. Strict equality does not invoke JavaScript coercion hooks. A fast comparison of canonical string identities therefore introduces no language-level throw. A noncanonical string still needs the original content comparison. The program may also present an immediate integer or an arbitrary heap object.

```mermaid
flowchart TD
  A["Read o.tag once"] --> Q{"Exception?"}
  Q -->|yes| H["Original catch"]
  Q -->|no| G{"Canonical string?"}
  G -->|yes| I["Identity tests in source order"]
  G -->|no| T["Original generic test and catch_branch"]
  T -->|exception| H
  T -->|normal| B["Original boolean branch and remaining tests"]
  B --> L["Original case or default property read"]
  I --> L
  L -->|exception| H
  L -->|normal| C["Cleanup with the return value"]
  H --> C
  C --> R["Return or propagate a cleanup exception"]
```

The implementation in `apps/js/src/ssr-dispatch.ts` checks these preconditions.

- The comparison is the last operation before its terminator. Its result has exactly one use. No operation between comparison and branch may disappear on the fast path.
- For a protected comparison, the normal successor takes no arguments, has one predecessor and contains just the branch consuming the test. No other path may enter this continuation.
- The prefix left behind cannot contain an earlier effect relying on the terminator being moved. This is intentionally conservative for nonthrowing effects.
- Each following arm is private to the chain. The subject is unchanged, the operand is a private string literal and the operator is strict equality. The matcher checks distinct literals and at least two comparisons to share the guard.
- Hit and miss destinations in this implementation require no incoming values. Exception arguments may still exist. The rewrite moves their original terminator intact.

An effectful case expression cannot become a literal comparison by this rule. Where a prefix of a chain is valid, its unmatched exit continues at the original residual code. That residual code retains its own evaluation order.

### The transformation

`normalTest(end, test)` finds the boolean branch. For an ordinary test the terminator is the branch itself. For a protected test the terminator leads through its normal edge to the branch. The distinction matters during mutation. Moving the boolean branch instead of the comparison's own terminator in the protected case would detach the wrong edge.

```text
home = first comparison's defining block
end = home's original terminator
slow = new block
move first comparison and end to slow
leave the original normal continuation and handler edges intact
terminate home with a canonical guard on the existing subject
on failure enter slow
on success compare with the literals and use the original exits
```

The toolkit's `Value.moveTo` in `packages/toolkit/src/ir.ts` updates edge counts, block membership and revision information. New values use `builder.origin` and the source location of their corresponding comparison. The transformation builds fresh literal operands for the fast blocks. It cannot use the second original literal directly because that definition belongs to a block that the fast path bypasses. This is a dominance condition. The first subject is available on both paths.

A general edge helper would have to accept the application's decision about what can throw, the state of the active handler, and which values must survive. The existing graph methods already handle the structural update. This experiment did not find a second client requiring a missing shared mechanism.

## 4. Behavioral verification

The focused native differential is in `apps/js/test/guarded-strings.test.ts`. Compared with the small probe it adds a live local variable, a throwing getter, a noncanonical equal string, a second getter that throws, a default result, and a cleanup that can replace either result with an exception. The TJS checks also establish that the optimization actually ran, that the incoming getter still has its exception edge and that the generic miss still ends in a protected transfer followed by a boolean test.

The local variable starts at 10. It increments once before the first read and once more after it. If the first getter throws 2, the handler should produce 13. If the selected property's getter throws 4, it should produce 16. Merely checking that some handler ran would miss a bug restoring the wrong value.

| Execution | Expected observable result |
|---|---|
| Canonical tag, successful second read | Return the selected property's value |
| Constructed tag equal to the second label, second read throws | Handler observes the incremented state and returns 16 |
| First getter throws | Handler sees the earlier state and returns 13 |
| Non-string tag | Original default returns 5 |
| Cleanup throws after any of the above | Caller observes the cleanup exception 90 |

Both original native programs passed with `TK_CHECKS=1`. I combined them into one native program to avoid compiling the runtime twice. The consolidated program passed against Node as well. With one protected and one unprotected candidate it checks two selections and an unchanged effectful case. The read, hit and cleanup counters are part of the compared output.

```sh
D=ttmp/2026/12/12
H=$(echo "$D"/CTK-048--*)
J=$(echo "$D"/CTK-JS-040--*)
batch node --conditions=ctk-source "$H/scripts/01-protected.ts"
batch bash "$J/scripts/02-test.sh" apps/js/test/guarded-strings.test.ts
```

## 5. What the benchmark can attribute

The original React renderer switch is in a function with handlers, but the actual chain begins after a normal sequence of stores and loads. The six-render capture selected one new chain. Its original head has an ordinary `br`. This identifies the improvement at that site as the unprotected case in CTK-JS-040. The protected form in this ticket has independent behavioral evidence. Counting the same removed calls again for this ticket would overstate the result.

## Later

- A genuinely throwing fast operation would need its own handler transfer and state. No such operation is accepted here.
- Support for case exits with arguments needs an explicit mapping of each incoming value and a dominance check.
- Revisit generic graph machinery if a protected inliner actually requires the same structural edit.
