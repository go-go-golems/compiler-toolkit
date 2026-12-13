---
Title: Lower computed array elements without redundant definitions
Ticket: CTK-JS-045
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/elements.rtq
      Note: Packed filler semantics
    - Path: repo://apps/js/runtime/js.rtq
      Note: Specialized literal store
    - Path: repo://apps/js/src/whole.ts
      Note: Ign to TJS initialization
ExternalSources: []
Summary: Reuse the packed-array allocator and existing literal element helper at each actual definition.
LastUpdated: 2026-12-12T20:24:50.481592482-05:00
WhatFor: Remove redundant writes and general property processing in a proven initialization prefix.
WhenToUse: When changing Ign to TJS lowering for array literals.
---

# Lower computed array elements without redundant definitions

## Problem and target

In CTK-JS-044 the 200-render React benchmark built 451,600 path arrays in `retryNode`. One allocation at bytecode 112 and three definitions at 125, 135 and 145 correspond to `[task.keyPath, name, keyOrIndex]`. The intervening read at 121 is significant. The array is already live while a getter may run, allocate, or throw.

CTK uses a typed JavaScript graph (TJS) between its bytecode graph (Ign) and shared Mid. In `apps/js/src/whole.ts`, `literal` chooses packed tagged elements when any entry is computed and none is a hole. `AllocateJSArray` in `runtime/elements.rtq` initializes the storage with valid undefined values. The current lowering repeats the same writes through `JSStoreLiteralElement`, then sends the three real values through `JSDefineOwnKeyed`. The latter must handle arbitrary keys, capacities and layouts.

[044's replay](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/literal-replay.json) measured 33,870,000 instructions for repeated writes and 219,477,600 for the general definitions. If the final stores cost the same as the existing literal stores, the helper reduction is 219,477,600 instructions. This estimate excludes changes in caller code and GC. The result must be measured.

## Supported prefix

Select a nonempty `array_literal` in a single Ign block with only computed entries. Follow that exact SSA value (one specific definition), accepting integer constants, named reads that do not receive it, and ordered `define_own_keyed` writes of each successive index. The value being stored cannot be the fresh array. Each key must be a small integer constant equal to the next index. No set-name effect, intermediate publication, branch or other operation is part of this prefix. Stop after the full sequence. Leave unrelated or incomplete sequences, holes, mixed boilerplates and spread appends on existing lowering paths.

A plan is indexed by original operations. The generic and speculative translations see the same original object and keys. A resume after a getter must see the rooted original array, including earlier stores. Do not re-execute a getter, assume the value of a property or reuse a backing address across the call.

```text
Ign array_literal [computed × n]
     │  prove ordered prefix without escape
     ├─ allocation → JSAllocateArrayLiteral(n, packed)
     ├─ getter     → original operation and continuation
     └─ store i    → JSStoreLiteralElement(array, i32(i), tagged(value))
```

Compute the plan before emitting TJS in `wholeFunction`. Emit one normal allocation. Keep the allocator's initialization because the collector scans all slots. Use the current helper on the original definition sites and leave the root stack, object identity, effects and source origins in the existing lowering. CTK's moving collector tracks heap values through the roots. Only the separate nonmoving image needs the card barrier for pointers into the heap. The target here is a new heap object.

## Alternatives and scope

- Removing placeholder writes alone is simpler but covers only 0.40% of recorded instructions.
- Recognizing the bytecode alone can mistake a spread append for an in-bounds store. A complete prefix proves the capacity and representation without new public operations.
- Raw slot writes would repeat the runtime's representation logic. Reusing the existing helper makes the effect explicit at the point where the value becomes available.
- Virtualizing the entire allocation would need a proof across recursive rendering and publication to the task. Keep the allocation.

## Validation

Use a focused JS frontend test. Check TJS call counts for the hot prefix and for a declined literal. Compare native results against Node for object identity, mixed values, a getter with observable effects, a throw and a hole. Run GC stress to make a stale backing-store reference observable. Check this test on the parent before changing the lowering. For integration, use the same 200-render bundle, profile, pass selections and Node result as 044. Inspect the measured calls and total Callgrind instructions. Runtime measurements, when available, use the existing uu protocol. Keep output comparisons independent of assembler layout.

## Later

- Generalize the prefix only on evidence of another useful construction shape.
