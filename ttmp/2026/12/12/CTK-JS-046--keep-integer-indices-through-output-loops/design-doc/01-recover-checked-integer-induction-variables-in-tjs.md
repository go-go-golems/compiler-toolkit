---
Title: Recover checked integer induction variables in TJS
Ticket: CTK-JS-046
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/numbers.ts
      Note: Existing static number proof
    - Path: repo://apps/js/src/retype.ts
      Note: Local TJS rewrite and bailout sinking
    - Path: repo://apps/js/src/whole.ts
      Note: Integer index lowering
    - Path: repo://apps/js/test/induction.test.ts
      Note: Loop counter and side entry regression graph
ExternalSources: []
Summary: Recover a checked integer loop counter for direct keyed access while preserving overflow and bailout semantics.
LastUpdated: 2026-12-12T20:24:53.181591599-05:00
WhatFor: Profile-guided numeric representation selection in the JS frontend.
WhenToUse: When investigating repeated tagging and numeric conversions on loop back edges.
---

# Recover checked integer induction variables in TJS

## 1. Scope and decision

A JavaScript loop can compute a checked integer increment and still execute a floating-point addition, conversion, tag and untag on every trip. This ticket recovers the integer representation at the loop header, where the value from the previous trip meets the incoming index. It targets profiled JavaScript programs in the existing TJS retyping pass. React server rendering supplies the motivating workload. No program names, array lengths or property names participate in the rewrite.

The input domain is a TJS block parameter carrying a double. Its explicit inputs must all be provably exact signed 32-bit values, including an already checked increment on the returning edge. A keyed use of the counter should be able to consume the integer directly. Implicit resume parameters, arbitrary fractional seeds and unguarded floating-point recurrences are outside this optimization. The wide numeric version generated for on-stack replacement and unproved cases retain their ordinary lowering.

## 2. What the retained trace says

The [044 recording](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/flushSubtree.json) shows the hot output loop in `flushSubtree` reading `chunks[chunkIdx]` and calling a user callback that appends a chunk to a captured string. The callback is already inlined. The [native path breakdown](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/loop.tsv) reports 2,596,200 body executions, with 64 common instructions for conversion and array access and another 20 for the increment and back edge. Many of these instructions are necessary for bounds, element kind, presence and control flow. The entire body spent 7.35% of the run's instruction references in its own code. That is a cost budget, not a savings estimate.

The retained `capture/c/stages.json.gz` gives the following simplified TJS graph. A block parameter represents one value at the beginning of a control-flow block. Every incoming edge supplies the value to assign to that parameter.

```text
entry        %58 = int32_to_float64(0)
             jump b171(..., %58, ...)
b171         br hasChild, b180, b250(%7)      %7 carries %58
b250(%9)     compare %9 with chunks.length - 1
             branch to b262 or leave the loop
b262         %138 = float64_to_tagged(%9)
             %144 = keyed_load(chunks, %138, state)
             ... inlined callback ...
called       %160 = float64_add(%9, 1.0)
             %164 = bailout_state(..., %160)
             %165 = checked_float64_to_int32(%160, %164)
             %166 = int32_to_float64(%165)
             jump b250(%166)
```

The extra predecessor comes from an earlier loop over children. A cold path there leaves speculative execution. The surviving entry edge supplies the initial zero through a block parameter. Merely inspecting the operation immediately before `b250` misses this case. The generic and wide paths still need full JavaScript number semantics.

[Numbers.ts](../../../../../../apps/js/src/numbers.ts#L227-L244) already knows that a signed integer below a signed integer limit can increase by one without overflow. The expression `chunks.length - 1` is a double in this graph. The limit and the prior loop obscure the static proof. The later checked increment supplies a stronger local fact. If its result reaches the back edge, that result is already an integer.

## 3. Lowering and proof

[Retype.ts](../../../../../../apps/js/src/retype.ts) runs after inlining and access simplification, before lowering to Mid. It already rewrites checked arithmetic and moves pure calculations used only by bailout states into resume blocks. This is the right point to recover an integer counter from the remaining edges.

```text
for a floating loop parameter used as a keyed index:
    inspect every incoming edge, preserving edge identity
    require an integer source on entry and a checked recurrence on return
    pass the integer sources and set the parameter representation to int32
    keep an exact int32_to_float64 view for original double consumers
    give the integer directly to keyed operations
    replace checked increment with checked_int32_add using its original state
    let the existing retyping and sinking rules simplify remaining conversions
```

Representing a signed 32-bit integer as a double is exact. The sum of two such integers is also exact in a double, including the first out-of-range result. The existing overflow condition therefore distinguishes the same executions as the original checked conversion. The guard stays at the original increment after the callback. A bailout must observe the exact untruncated number in the resume state. No earlier side effect may be repeated. An integer seed proven through `int32_to_float64` cannot encode negative zero, a fractional input, NaN or an out-of-range value.

The existing keyed lowering in [whole.ts](../../../../../../apps/js/src/whole.ts#L2073-L2085) recognizes an integer operand and builds a tagged key on a runtime miss when needed. This keeps element and hole checks and handles negative property names correctly. The comparison may still require a double value if the length or subtraction lacks a proof. The rewrite must leave reads of length and callback effects in their original positions.

## 4. Alternatives and testing

The simplest rewrite would remove only adjacent conversions. It cannot see the cycle through a block parameter, which is the essential obstacle. Tightening the static type of every subtraction or trusting a training profile would require new guards and a proof for every input. A React-specific bulk append would change behavior for a user callback, an exception or a mutation during iteration. Reusing TJS and the existing checked-addition machinery retains the required control flow without a new shared Mid operation.

A focused test should inspect the resulting graph for an integer index and a checked increment. Include a true overflow or forced bailout path to check that the next expression observes the correct number without repeating effects. The coordinator will validate the target workload against Node, compare the retained loop and dynamic instruction count with the preceding ticket, and record timings separately if available. The primary evidence is the representation of the loop-carried value and the preservation of observable behavior.

## Later

- Narrow `length - 1` only with a separate representation and range proof.
- Study loop-invariant map checks only when callback effects and invalidation are understood.
