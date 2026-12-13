---
Title: Output buffer construction
Ticket: CTK-JS-038
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/arrays.rtq
      Note: Original push and fallback
    - Path: repo://apps/js/runtime/ssr-output.rtq
      Note: Receiver guard and guarded batch
    - Path: repo://apps/js/src/ssr-output.ts
      Note: Local output IR and table selection
    - Path: repo://ttmp/2026/12/12/CTK-JS-038--output-buffer-construction/scripts/01-plan.mjs
      Note: Focused graph and fallback probe
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:51:56.057426558-05:00
WhatFor: ""
WhenToUse: ""
---

# Output buffer construction

## Start with the observable operation

```js
target.push(" ", name, "=", value)
```

The 030 profile records 46,874 pushes with 78,122 SetElement calls. Compare against the original implementation including growth. Check mixed arguments, holes, an inherited setter and a non-array receiver wherever supported.

## What a local IR means

An intermediate representation (IR) records a program as operations with inputs and results. The original JavaScript source contains both the work of interest and other observable operations. We extract a small region, meaning a connected part of the compiler graph with explicit inputs and outputs. A value in static single assignment form (SSA) has a single definition. The same variable name in source can refer to several different SSA values. Use the identity of the definition to connect operations.

The JavaScript compiler first imports bytecode into Ign, then assigns representations such as tagged JavaScript values in TJS. Mid is the machine-oriented graph used by the backend. CTK-JS-033 showed how `tk.ir` can express a smaller vocabulary inside the application. Each input parameter of the local graph stands for a value in the enclosing graph. Projection puts the selected operation or plan back at the original site. The local graph can then be discarded.

```text
Existing path
    ArrayPrototypePush → SetElement for each argument

Proposed semantic vocabulary (pseudocode)
    append(receiver, arguments) → reserve or guarded batch → publish length

Selection
    extract eligible operations and preserve source locations
    validate graph structure and the domain conditions below
    select a cheaper implementation
    project the result at the same effect boundary
    otherwise keep the existing path
```

A verifier checks invariants, the conditions that must remain true for a transformation to be correct. `tk.std.verifySSA` can check graph structure. It cannot infer the following JavaScript-specific requirements from a machine type.

## Proof and fallback

An array is observable. Preserve the order of argument evaluation, receiver identity, returned length and each observable exception. Require compatible fast elements, a safe length and valid prototype assumptions before bypassing element semantics. Fall back before mutation. A single multi-argument call avoids assuming that two different calls can be combined.

A compile-time failure to establish eligibility leaves the original operation intact. A runtime guard tests facts that can change after compilation. Any slow path must observe the same effects in the same order. Retain roots for live tagged references across allocation. Preserve the source site so an investigation can recover the original bytecode offset.

## Implementation and evaluation

Start with apps/js/runtime ArrayPrototypePush, runtime/elements.rtq, pinned react-ssr6.js lines 990–1006. Use the existing application layer for domain semantics and the existing toolkit for graph construction. Do not add shared instructions solely for this experiment. Document any missing facility and the simplest way to address it locally.

The experimental API is `compileWhole(module, {profile, ssrExperiments: ["output"]})`. Enable explicitly and measure separately from the sibling policies. The comparison input is the CTK-JS-023 pinned six-render program, the same profile and native host, with CTK-JS-033 enumeration enabled on both sides. Compare Node output, static selection, dynamic work where observable, and executable size. A benchmark checksum cannot establish safety on the counterexamples above. Use a focused test as well. Record a miss or a regression without silently expanding the domain.

## Implemented representation and selection

A renderer's output buffer in this experiment is an ordinary JavaScript array. One call to its original push builtin is the smallest region containing a variable number of ordered writes. The caller has already evaluated all arguments into a vector. Selecting this region avoids moving an expression across another call that might inspect the buffer.

The compiler dispatches this builtin indirectly. The closure carries a table slot. The module's element initializer associates that slot with a function index. Mid's module description is called the shell here. In `apps/js/src/whole.ts`, `selectOutput(ir, shell)` runs after `pruneBuiltins` has discarded unused table references. It changes surviving `ref.func` entries for `ArrayPrototypePush` only. Running earlier would hide that name from pruning. Running after dead function removal could leave no replacement to select. The direct fallback call inside the helper always names the original implementation.

```text
push(array, count, argv)
    |
    | local rewrite in apps/js/src/ssr-output.ts
    v
reservation = guard_and_reserve(array, count)
filled      = copy_args(reservation, argv)
newLength   = publish_length(filled)
return newLength
    |
    | verify and select matching table target
    v
SSROutputPush(closure, receiver, newTarget, argc, argv)
    | pass                         | miss before mutation
    v                              v
grow if needed                 ArrayPrototypePush(same five arguments)
copy in argument order
publish length once
```

A reservation is a semantic value describing the original array and the interval available for the append. The verifier checks the exact order, argument identities and returned result. A graph with two consecutive writes could satisfy ordinary SSA while duplicating an observable effect. No reservation object exists at runtime. The verified graph selects a hand-written helper. The graph cannot prove the body of that helper correct. The direct alternative is to replace the same table target after a signature check alone. Because this experiment rewrites a single known builtin contract, the extra graph currently documents order rather than discovering additional programs.

## Which arrays enter the shortcut?

`apps/js/runtime/ssr-output.rtq` accepts only an array whose map is exactly the image's packed tagged map. A map describes an object's layout. The selected map uses a contiguous FixedArray of arbitrary JavaScript values, an extensible receiver, writable length and the standard array prototype. Numeric-only arrays, sparse arrays, arrays with custom properties and arrays that changed prototype take the original implementation. The rest of the chain must still be Array.prototype, Object.prototype, null. Both prototypes must have zero element capacity. This conservative test also excludes deleted elements that left storage behind. Inherited indexed setters could otherwise inspect or interrupt a batch.

The length bound uses `MaxFastElements()` from elements.rtq. The helper checks count against maximum minus current length before adding. It reserves only if necessary, using the runtime's existing growth formula with required final length as input. Allocation may move an object. Read the backing store after growth. `GetArgument` is a vector read in rtq/lib.ts, and tagged writes retain the ordinary write barrier. No JavaScript code observes the intermediate storage between the first copy and the single length publication. A miss happens before any writes. The generic call receives all five original arguments.

## Evidence and limitations

The local probe ran with `TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-plan.mjs"`. It selected one table slot, preserved an unrelated entry, found no additional work on a second pass, rejected differing signatures and checked the original parameter order on the helper's fallback. `node "$T/scripts/case.js"` supplies the oracle for growth, zero arguments, mixed values, sparse arrays, array-like objects and an inherited setter that observes the current length. The coordinator reported a matching native differential.

Attribution by source site needs care. One selected table slot can affect all calls of the original builtin in a program. Count calls to SSROutputPush and its fallback separately. The output experiment is compiler-selected and inactive by default. It includes every invocation of this builtin in the selected image, even unrelated application calls. A precise site attribution would require caller context on indirect dispatch. The new IR does not add that context.

## Later

- Consider source-level append regions if at least two neighboring operations can be proved free of intervening effects.
- A project-local summary of indirect targets could improve tracing without giving Mid HTML-specific operations.
