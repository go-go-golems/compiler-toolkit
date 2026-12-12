---
Title: Which facts survive the slow path
Ticket: CTK-049
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/maps.ts
      Note: State invalidation and joins
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:32:03.539625124-05:00
WhatFor: ""
WhenToUse: ""
---

# Which facts survive the slow path

## Decision and supported inputs

Identify how information about an object's fields can cross a newly introduced fast path. Start with a named field and a keyed read with an existing bailout state. Compare a direct field read, a miss that exits optimized code, and a miss that can execute arbitrary JavaScript and return. The study applies to the JS speculative region in `apps/js/src/maps.ts`.

## Counterexample and alternatives

```js
const before = other.x
const value = props[key]
const after = other.x
```

A getter for `key` can change `other.x` through an alias. After a miss that terminates optimized execution the optimized successor sees only the successful load. A returning miss may invalidate a reused value. Simply labeling the replacement as a call after load elimination cannot restore a removed load.

## Proposed procedure

1. Inspect the existing invalidation predicates and join rules in `maps.ts`, `access.ts` and `ssr-indexed.ts`. Write down whether each outgoing edge continues speculation, may run JS, writes fields, allocates or throws. Identify the point at which those facts are consumed.
2. Prefer the existing bailout state on a miss where it is already valid. Otherwise move selection ahead of the affected analysis and invalidate heap facts on a returning miss. Conservatively discarding all mutable facts on unknown calls is a useful comparison.
3. Repeat the contract analysis for an array append. An operation may preserve unrelated fields while changing array elements, length and GC root obligations. Avoid collapsing these distinctions into one purity flag.
4. Use a local TJS predicate until independent clients require the same semantics. Evaluate toolkit revision tracking separately from program state invalidation. A clean analysis cache says nothing about runtime writes.

## Evidence required

Exercise an aliasing getter, an unrelated receiver and the existing bailout path. Inspect the generated load after the join and the observable effect count. Quantify the cost of conservative invalidation before recommending a new analysis or lattice. Keep JavaScript heap vocabulary out of generic Mid.

## Evidence from CTK-046

Section 9 of CTK-046 identifies `apps/js/src/ssr-indexed.ts:22–27` as a real exclusion. A load whose miss bails out is deliberately skipped. Record the two relevant predecessors at the join, the field facts on each and whether the second load still exists. Start with a getter writing a different value through an alias. If the current optimization has already removed that load, changing a later operation's effect annotation is insufficient.
