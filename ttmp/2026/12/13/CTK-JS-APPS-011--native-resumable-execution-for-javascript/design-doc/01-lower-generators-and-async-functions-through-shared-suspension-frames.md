---
Title: Lower generators and async functions through shared suspension frames
Ticket: CTK-JS-APPS-011
Status: active
Topics:
    - js
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/iterate.rtq
      Note: Existing mapping iterator
    - Path: repo://apps/js/runtime/js.rtq
      Note: Main entry and timer queue
    - Path: repo://apps/js/src/runtime.ts
      Note: Host activation semantics
    - Path: repo://apps/js/src/translate.ts
      Note: Ign suspension and resume blocks
    - Path: repo://apps/js/src/whole.ts
      Note: Native refusal and lowering
ExternalSources: []
Summary: Share activation storage, control flow and garbage collection across native generators and async functions.
LastUpdated: 2026-12-13T13:53:48.593615828-05:00
WhatFor: ""
WhenToUse: ""
---

# Lower generators and async functions through shared suspension frames

## Scope and prior implementation

Implement native resumable execution for the standalone JavaScript frontend in both whole-program and streaming builds. Cover ordinary generators including delegation, async functions, promises and thenables, async generators, and `for await…of` with both synchronous and asynchronous iterators. The closed script can obtain work from its own code, promise jobs and CTK's existing zero-delay callbacks. Host I/O and an external event loop are separate capabilities.

An activation is the state of one invocation. A function can have many activations suspended simultaneously. A single table keyed by function name would conflate their locals. Allocate a separate garbage-collected frame per invocation and keep one compiled body per function.

Read the completed [generator](../../../12/CTK-JS-GENERATORS-001--generators-and-yield/design-doc/01-resume-generators-through-next-throw-and-return.md), [async](../../../12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) and [async iterator](../../../12/CTK-JS-ASYNC-ITER-001--async-iterators-and-for-await/design-doc/01-consume-and-produce-asynchronous-iterators.md) designs alongside `apps/js/src/runtime.ts`. HostRuntime supplies the reference behavior and uses host promises. The standalone runtime cannot call those host objects.

## What the compiler already knows

`front/generate.ts` emits matched suspension and resume instructions. `verify.ts` checks sites and purposes. `translate.ts` already builds the dispatch on `frame_site`, saves the lexical context, parameters and register prefix at each suspension, and restores them at each resume block. Ign is the graph representation of the JavaScript bytecode. Its `frame_resume` operation also participates in the exception edges. See `ir.ts` for the exact frame fields and results.

```text
normal JS call -> public entry -> allocate activation -> initial step
                                                           |
iterator request or promise job -> internal step(frame) ----+
                                   |
                              switch on site
                           /        |        \
                       start     restore     restore
                                   |
                            execute until
                       save + return / finish / throw
```

Today `whole.ts` rejects a resumable function except for a recognized mapping loop. The specialized iterator in `runtime/iterate.rtq` demonstrates reentry checks and cleanup. Adding more syntactic recognizers would require another implementation for every control-flow shape. Replace the mapping shortcut when the common lowering passes its existing cases. Keep the optimization boundary in JS. Mid already expresses loads, stores, branches, ordinary calls and returns.

## Frame and calling convention

Preserve the public `(closure, receiver, newTarget, argc, argv)` entry. Add a private step function per resumable declaration, with a uniform tagged frame argument and tagged result. Declare the step before emitting any body in both compilation paths. Use a checked internal function-table entry for indirect resumption through the existing runtime call machinery. A step index must refer to the step signature. A normal JS caller still sees the public entry and the original function length.

Use rtq class fields and a tagged `FixedArray`, which give the existing scanner the object layout. Store the receiver, closure and required arguments in the activation before the original call returns. Reconstruct any argument view from owned storage. A pointer into the caller's argument area or root stack becomes invalid when it returns. Initialize every scanned slot before an allocation can trigger collection.

| Storage | Meaning |
|---|---|
| State and site | Fresh invocation, suspended start, executing, suspended yield, waiting for a job, completed. A site selects a restore block inside the body. |
| Slots | Context, parameters and registers in exactly the order provided to `frame_save`. Size from the largest save for this body. Clear slots outside a shorter save. |
| Mode, input, purpose | The incoming next, throw or return operation and its payload. The last suspension specifies start, yield, delegation or await. |
| Pending completion | Preserve the message across invocations as in `HostRuntime.activation`. Keep finally's completion token and value in their translated slots. |
| Owner and protocol data | The iterator or promise capability, delegate, and any pending async requests. Keep this data reachable until settlement or close. |

Map the existing Ign frame operations to typed JS IR (TJS) using explicit effect information. Represent frame reads as reads and saves as ordered writes. For resume preserve the throwing edge, including any allocation needed to form the normal generator completion object. Lower through existing rtq calls or field access in `lowerWholeBody`. Keep the step generic until speculation can reconstruct a suspended activation. Do not reuse a bailout continuation which represents a different execution point.

```text
step(frame, mode, input)
    save caller message and install activation message
    record incoming mode and payload, clear waiting, mark executing
    enter at the saved site or at initial entry
    on frame_save copy all supplied slots, publish purpose and site, mark waiting
    return the value produced by the existing Ign return
    on every exit restore caller message and retain this activation's message
```

A waiting flag distinguishes a suspended `undefined` from final completion with `undefined`. Preserve GC roots around calls and issue the existing write barriers on reference stores. Release the captured arguments, slots and delegate on terminal completion. A suspended iterator can remain the only reference to an object across arbitrarily many collections.

## Milestones and decisions

### Synchronous generators

Initialize parameters on invocation and stop at the synthetic start suspension. First `next` begins the body and ignores its incoming payload. At ordinary yield, resume injects a value, throws into the current handler or supplies the existing `{returning, value}` record. Route return through the frontend's generated finally path. An intervening yield in cleanup suspends again while retaining the pending completion. Enforce the existing executing and completed behavior, including throw and return before first next. Implement iterator identity, prototype methods, receiver checks and non-constructibility.

For `yield*` keep the delegate active across requests. Forward next, throw and return, preserve the final expression value, and close on the required abrupt paths. Use the helpers in `runtime/iterate.rtq` for iterator acquisition, result validation and close. Expanding the delegate into an array would change the order of observable effects and break early return.

### Promises and async functions

Implement native promise state, resolving functions and reaction records in rtq. Provide construction, resolve, reject, then, catch, finally and the standard combinators for the supported runtime. Guard first settlement, reject self-resolution, read a thenable's `then` once, and enqueue its invocation. Propagate exceptions to the dependent promise. Use the existing object and builtin registration in `builtins.ts`. A synchronous call to the continuation would change ordering even for an already fulfilled promise.

Add a rooted FIFO job queue in `RuntimeState`. Use the queue storage conventions of `GlobalSetTimeout`, keeping jobs and timers separate. Amend `RunMain` and `DrainTimers` to drain jobs to exhaustion after the script and after each timer callback, including jobs scheduled by other jobs. Preserve the compiler's own exception and GC discipline while invoking callbacks. Pending promises with no scheduled jobs do not imply runnable work.

An async call creates its result promise and executes immediately up to await or completion. On await, adopt the value using promise resolution and arrange a job for fulfillment or rejection. A job resumes the saved site in next or throw mode. A normal return resolves the outer promise and an escaping exception rejects it.

### Async generators and iteration

Queue consumer operations per generator. Advance only the oldest request. An internal await leaves that request at the head. A yield settles it with an iteration result, after resolving the value, and allows the next request to proceed. Handle pending requests on completion, async delegation and early return. For `for await` prefer the async iterator, otherwise wrap the sync iterator and await its values. Follow the existing generation of awaited close operations on abrupt exits.

## Evidence for review

- Differentially run the generator and async cases from `apps/js/test/language.test.ts` through the native path and Node. Compare value, done, effects, exception order and promise job order, including nested finally, delegated throw, thenables and overlapping async requests. Preserve the old mapping-loop cases.
- Run a focused GC stress case in which two suspended activations share a closure but have distinct locals. Retain an object only through a saved slot, collect, then resume. Include a suspended catch or finally with a pending completion.
- Verify both compilation paths call the same lowering. Check ordinary function calls for unchanged signatures and run the existing relevant Test262 subsets through the project gate when implementing.
- Reclassify [the 17 refusals](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/10-typescript-partial.json) by supported operation. Compare diagnostics with and without execution. A TypeScript run that never invokes these functions is weak generator evidence. Use the protocol tests for correctness.

## Later

- Compact saved frames only after measuring retained values in suspended workloads.
- Module-level await needs a separate dependency evaluation design.
- Host I/O integration and Wasm embedding need a scheduler contract with their respective hosts.
