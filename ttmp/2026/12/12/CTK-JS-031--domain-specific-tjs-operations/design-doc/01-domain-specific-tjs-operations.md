---
Title: Domain-specific TJS operations
Ticket: CTK-JS-031
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ssr-tjs.ts
      Note: Named selector
    - Path: repo://apps/js/src/tjs.ts
      Note: Tagged operations
    - Path: repo://packages/toolkit/src/ir.ts
      Note: Origin preserving replacement
    - Path: repo://ttmp/2026/12/12/CTK-JS-031--domain-specific-tjs-operations/scripts/01-selection.mjs
      Note: Origin and use checks
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:08.725510291-05:00
WhatFor: ""
WhenToUse: ""
---

# Domain-specific TJS operations

## Why specialize a list producer?

In React server-side rendering, one call constructs a component and another may serialize it. Both can enumerate property names. CTK-JS-030 measured 18,396 calls to ForInEnumerate across six renders. A useful first domain operation is therefore one that produces the key list for a JavaScript loop. It leaves value reads, the condition and the loop body in their original positions. The question here is how much of this decision the typed JavaScript (TJS) representation can express without adding instructions to shared Mid.

## Supported input and the boundary of the proof

Use the original whole-program compiler with the opt-in TJS policy. Its input is the TJS module produced by speculateWhole after retyping and the other JavaScript optimization passes. A runtime_call with builtin ForInEnumerate takes one tagged receiver, including possible primitives. Tagged is the representation used for dynamically typed JavaScript values in this compiler. Each result is a tagged reference to the internal key list or follows the runtime's exception convention. Include all compiled program functions, including generic and loop versions. Calls in the independently compiled runtime are outside this selection.

For the common case of a receiver with no prototype, its own enumerable strings exhaust the possible result. A terminal prototype with no enumerable strings gives the same conclusion. An enumerable inherited name can be suppressed by a hidden child property, which makes a generic fallback necessary for other chains. Test the receiver and prototype at execution time using the shared SSREnumerate helper. A call can observe prototype mutations between invocations. A runtime test prevents a training observation from becoming an unsound assumption.

## Walk through one site

~~~text
Ign              k = for_in_keys(x)
TJS              k = runtime_call(x) {builtin=ForInEnumerate}
TJS selected     k = ssr_enumerate(x)   tagged, effect=call
Mid              k = call(indexOf(SSREnumerate), x)
                          |
                  +-------+--------+
                  |                |
            own key list    ForInEnumerate(x)
                  |                |
                  +-------+--------+
                          |
                 original key users
~~~

The selected TJS operation means evaluate the guarded algorithm. It does not assert the receiver has an empty prototype. The implementation never moves work above the source instruction, reads element values, hoists a list across calls or duplicates the receiver computation. A mutation inside an iteration can delete another name, so ForInNext must still check each candidate when advancing.

## Implementation guide

1. Register ssr_enumerate in apps/js/src/tjs.ts alongside the other whole-program operations. Declare one argument, a tagged result and call effects. Reuse notEvaluable. Execution of this runtime operation requires the compiled object graph.
2. In apps/js/src/ssr-tjs.ts implement selectTjsEnumeration(tjs) as a named tk.pass with an each visitor. Select the builtin by exact identity, require a single tagged input and use replaceWith to create the operation immediately before the old runtime call. Copy the location. The replacement builder sets the origin automatically. Count static replacements for diagnostics.
3. In apps/js/src/whole.ts select this pass only for the `ssrEnumeration: "tjs"` policy after speculateWhole. Lower with the existing builtin path to preserve the exception and root handling conventions. A direct call is visible before reachability and root analysis.
4. Inspect apps/js/src/stages.ts for the bytecode site derived from location and origin. Compare the same input and the same helper with CTK-JS-032 through 034.

~~~text
for each program TJS value v
    if v is a ForInEnumerate runtime call with a tagged receiver
        make ssr_enumerate at v's position with v's location
        redirect uses to that new result and erase v
        increment the static selection count
~~~

## Contracts to inspect

| Interface | Reason to inspect it |
|---|---|
| apps/js/src/translate.ts, ForInPrepare and ForInNext | Check the list and its consumers remain separate. |
| apps/js/src/tjs.ts, repMember and runtime_call | Confirm how ordinary results, parameters and block arguments obtain their representations. |
| packages/toolkit/src/ir.ts, Value.replaceWith | Confirm insertion point, origin, use redirection and erasure. |
| packages/toolkit/src/pass.ts, Pass.each | Inspect the actor name in mutation history. |
| apps/js/runtime/keys.rtq, OwnPropertyKeys, ForInEnumerate and ForInNext | Check ordering, hidden shadows, symbols and deletion. |

## Evaluation and framework questions

The smallest alternative retargets an existing call. That is attractive when one helper is the only consumer of the extra semantic information. The dedicated operation makes selection explicit, enforces unary arity and distinguishes a policy decision from an ordinary runtime invocation in source traces. It becomes more valuable if a second JavaScript pass takes advantage of that distinction. A separate graph pays an additional import and export cost. Extending Mid requires introducing new semantics into a representation where JavaScript's tagged receiver convention is implicit.

The common test should compare output with Node for ordinary objects, hidden shadows, inherited and deleted keys, and a prototype changed between calls. A local structural check should also inspect the changed node's location, origin, uses and effects and confirm that repeating the selector adds no further work. Compare only measured execution costs. More compiler operations do not imply more execution time.

Keep this experiment local to apps/js. The shared toolkit already supplies rewrites and history. Evaluate whether an explicit location-copy option in the replacement API would prevent repetition in other rewrites such as apps/js/src/access.ts. Avoid making provenance copying universal because a single node can combine inputs from several locations.

## Later

- Evaluate an earlier operation only if a pass can reuse a specific proof about the receiver or its keys.
- Consider a typed fragment for runtime operation declarations if several projects need to validate operand representations locally.

## Implementation findings

The selected graph in scripts/01-selection.mjs has a single ssr_enumerate at props@4, with its original call as origin. Its history names ssr-tjs-enumeration. Running the selector again found zero matches. Lowering in whole.ts calls the builtin helper with the original receiver. No Mid extension was needed for this variant.

An explicit result representation is useful here. An ordinary machine integer by itself cannot tell the reviewer whether a receiver has been tagged for a JavaScript call. The visitor can check that fact using repMember before rewriting. Operand arity is enforced by the builder, while the input representation still needs a guard in the pass. Fragment.define in packages/toolkit/src/ir.ts supports a declared type argument for the operation map. The current TJS whole-program fragment registers operations dynamically, and the default pass visitor sees an AnyValue. For another such operation, first try a chained declaration and a typed visitor before adding a framework-wide type mechanism.

The little graph check also exposes a distinction between preserving an origin and exposing a tracing option. A consumer of the selected graph can recover the location directly or through the original call. A capture utility that never selects this policy would naturally see only the generic operation. A trace claim requires a capture with the policy enabled.
