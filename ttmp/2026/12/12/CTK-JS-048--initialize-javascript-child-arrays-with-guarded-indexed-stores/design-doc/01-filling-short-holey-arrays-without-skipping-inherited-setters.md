---
Title: Filling short holey arrays without skipping inherited setters
Ticket: CTK-JS-048
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/elements.rtq
      Note: SetElement and capacity policy
    - Path: repo://apps/js/runtime/ssr-output.rtq
      Note: Existing prototype check
    - Path: repo://apps/js/src/ics.ts
      Note: Holes miss the keyed store
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/exports.createElement.json
      Note: Prior V8 and CTK site
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/count.json
      Note: Matched pre-change instruction totals
ExternalSources: []
Summary: Use the initial fast growth bound and prove ordinary indexed assignment at each hole.
LastUpdated: 2026-12-12T21:14:40.995688295-05:00
WhatFor: Explain the supported array shapes, fallback and measurements.
WhenToUse: Before modifying SetElement or interpreting child-array costs.
---

# Filling short holey arrays without skipping inherited setters

React builds the list of children of an element with more than one child using ordinary JavaScript. At line 347 of the pinned renderer, the relevant code is equivalent to

```js
const n = arguments.length - 2
const a = Array(n)
for (let i = 0; i < n; i++) a[i] = arguments[i + 2]
props.children = a
```

A hole is an absent indexed property. An array can have length three and no own property at zero. If the prototype supplies a setter for that index, assignment calls it with the original receiver. The setter can retain the receiver, mutate prototypes or throw. A compiler cannot assume that an initializer loop is private until its last assignment.

## What the captures establish

In CTK-JS-044's `sources/exports.createElement.json`, bytecode offset 186 is `SetKeyedProperty r4, r5, [31]`. TurboFan's typed graph contains `CheckMaps`, `TransitionElementsKind`, `CheckBounds` and `StoreElement`. CTK already emits `keyed_store` in the typed graph. Its inline fast path in `apps/js/src/ics.ts` checks capacity and requires an existing element. The 049 native capture still charges 280,800 calls and 141,030,000 inclusive instructions to `JSSetKeyed` here. This includes growth and allocations. Even an ideal store cannot remove every instruction.

```text
Array(n) -> ArrayConstructor -> AllocateJSArray(0, 0, holey Smi)
                              -> ArraySetLength(n)
assignment -> keyed_store -> capacity miss or hole
           -> JSSetKeyed -> SetElement
                         -> prototype lookup, possible setter
                         -> AddElement -> growth -> FastElementStore
```

The constructor in `runtime/arrays.rtq` can represent a long sparse array with a zero-length backing store. `runtime/elements.rtq` grows the backing store based on the required capacity. The first addition at zero grows to `1 + (1 >> 1) + 16 = 17` slots. Most of that storage is unnecessary for a two- or three-child array. Eagerly allocating the logical length at construction would also charge arrays nobody ever fills.

## Supported inputs and decision

Specialize an absent index below the logical length of an array with an exact default holey small-integer or tagged map. The maps built by `apps/js/src/builtins.ts` are extensible and point to Array.prototype. Check on every eligible addition that Array.prototype still points to Object.prototype, the latter terminates the chain, and neither has any indexed storage. Share this proof with `runtime/ssr-output.rtq`. The proof is conservative. A prototype that formerly contained elements may still have storage after deletion.

```text
after the existing own-element store check:
    if ordinary holey map and index below logical length:
        if backing slot exists or first write fits original growth budget:
            if standard prototypes have no indexed storage:
                if backing is empty: grow to the logical length
                use FastElementStore and finish
continue along the existing assignment path
```

Limit the initial reservation to a write at zero in an empty backing store when the positive logical length fits within normal first growth. This makes no larger reservation than the existing policy. Reuse `GrowFastElements` to keep remaining holes and `FastElementStore` to preserve transitions from small integers to doubles or tagged values, barriers and collection safety. A short array later extended by push may now need to grow sooner. Already allocated holes below length need no growth. Other maps, custom chains, out-of-length indices and larger initial requests retain the normal assignment path.

A direct new compiler operation would replicate both the missed-capacity case and the transition machinery. This proposal keeps the existing miss and reduces its cost in the runtime, with no new frontend option or Mid operation. It benefits ordinary compiled JS independent of SSR selection. A bulk copy would also have to prove the argument reads and loop effects safe.

## Evidence required

Use the image fixture to check actual backing capacity and hole semantics, and compare a native child loop with Node across an inherited setter, throwing setter and representation changes. Then run only the React SSR timing campaign from 043. Inspect checksums, spread and interference before reporting startup-adjusted medians. Compare CTK and Node using the same seed and source, and keep compiler duration and process RSS distinct from elapsed rendering time. After timing, capture the CTK native costs, userspace counters, and TurboFan graphs as in 044. Compare absolute instructions at 186 as well as whole-program work. The earlier elapsed baseline predates several changes and does not isolate 048.

## Later

- Consider eliminating the miss in generated code only if the remaining profile justifies duplicating the fast test there.

## Outcome

Implemented in `88e05ac`. Both focused cases and the JS TypeScript check passed. At the measured child store the same 280,800 calls required 42.89% fewer inclusive instructions. The matched program count fell by 1.35%. See [the timing and native analysis](02-react-ssr-timing-and-native-costs-after-child-array-initialization.md) for the separate elapsed comparison with Node, the uncertainty between runs and the remaining work.
