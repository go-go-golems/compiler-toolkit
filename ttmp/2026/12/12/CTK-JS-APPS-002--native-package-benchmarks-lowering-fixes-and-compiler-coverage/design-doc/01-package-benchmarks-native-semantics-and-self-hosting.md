---
Title: Package benchmarks, native semantics and self-hosting
Ticket: CTK-JS-APPS-002
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Follow up the four package probes at 027b2b3.
LastUpdated: 2026-12-12T23:01:17.675989767-05:00
WhatFor: Measure independent renderers and investigate language coverage.
WhenToUse: Replaying the application experiments.
---

# Native package benchmarks, lowering fixes and self-hosting

## Goals and evidence

Use CTK-JS-APPS-001's package versions and Node 22.23.5 oracle. This investigation covers synchronous server-side renders, the Markdown-it document in the first ticket, and in-memory compiler work. Keep application experiments opt-in. Keep compiler changes general within the feature subset exercised. All compiler execution uses the current workspace sources.

1. **Mustache and Preact.** Use two independent drivers with the same catalogue size as the React benchmark. Render a changing page with two prop shapes, conditional markup and escaping. Mustache uses its regular cache after the first render. Accumulate lengths across renders and hash the final result as in `tools/bench-js/programs/react-ssr.driver.js`. Use the existing runner's Node, startup and native cells on uu. Separate wall time from compile time. A one-render process would mostly measure launching Node.
2. **Scheduler.** Synchronous Preact reads the host fallback at initialization. Check the original bundle with no modifications. A timer stub that ignores a call would silently lose work. Test the observable order for deferred callbacks if the runtime exposes them.
3. **Handler operands.** In a protected block, every conversion supplying the handler must be available at the first operation that can transfer to it. Preserve coercion order. Exercise the two throwing sites in the CTK-JS-APPS-001 reduction and compare with Node. The library uses a base class with a public constructor and ordinary prototype methods. Preserve its receiver and descriptors. Leave complex class semantics on the existing host route if native lowering cannot support them. Recheck the original application to find any remaining runtime issues.
4. **Compiler coverage.** Run the real JavaScript distribution of TypeScript on CTK files. Compare the emitted code. Separately bundle the CTK source frontend for execution inside CTK and exercise it on JavaScript. These experiments distinguish source transformation, running a compiler, and a complete native bootstrap. Compiling a single synthetic snippet alone would leave the user's self-hosting question open.

## Validation

Use direct, focused source and native comparisons at each integration boundary. Record failures under sources. Use `batch` for builds, captures and timing submissions, one at a time. The benchmark adapter stays in this ticket so the default gated workload list remains unchanged.

## Scheduler decision

The standalone runtime runs a single main function. Preact selects a scheduling function eagerly and does not schedule any work for the tested synchronous tree. In the standalone zero-delay subset, `setTimeout(fn)` or `setTimeout(fn, 0, ...args)` returns an opaque handle and enqueues a job. The callback runs after main returns, in insertion order, with the handle as the receiver. `clearTimeout` marks a pending callback as cancelled. This is enough for the actual fallback used by Preact. Waiting for future deadlines and running a full event loop would broaden the host contract substantially.

A circular linked list lives in slot 5 of the image's runtime state. Its tail points at the next job. The collector follows ordinary FixedArray slots, including the closure, argument array and handle. Unlink the job before invoking JavaScript so reentrant scheduling can append to an empty or nonempty queue. Synchronous programs create no timer jobs. The browser host continues to supply its own globals.

## Exception and class lowering

The source translator terminates each protected operation with a branch to the handler or a continuation. The handler receives the pre-operation state. Translating that edge first makes the necessary conversions available to every throw inside an operation. The normal edge follows the operation since it may depend on the result. Emitting a conversion only at the final terminator produced an invalid lowering for Punycode's counter update.

The existing class normalization creates a builder, registers the source closures and obtains a constructor. The frontend now records whether the definition is a base class containing only ordinary public methods with identifier keys. It clears eligibility for references that need the extended class protocol. Richer definitions keep the host implementation. A global rewrite to assignments on the prototype would make methods enumerable and constructible.

The standalone builder makes a new constructor for each class evaluation. Its context contains the optional source constructor body. The existing construction path allocates the receiver and handles object returns. The body sees the same receiver and new-target environment as the host builder. Ordinary methods have a callable map without a constructor bit or prototype property. The constructor has a read-only prototype. Class tests exercise both explicit and implicit constructors, method names, receivers, reflection and forced collection.
