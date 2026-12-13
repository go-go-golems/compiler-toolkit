---
Title: Resume generators through next, throw and return
Ticket: CTK-JS-GENERATORS-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/bytecodes.ts
      Note: Suspension and resumption instruction shapes
    - Path: repo://apps/js/src/front/generate.ts
      Note: Yield refusal, finally and iterator close
    - Path: repo://ttmp/2026/12/12/CTK-JS-GENERATORS-001--generators-and-yield/scripts/01-host.mjs
      Note: Reference behavior in native JavaScript
ExternalSources: []
Summary: Run generator functions as independent resumable iterators with next, throw, return and yield delegation.
LastUpdated: 2026-12-12T19:39:24.24610331-05:00
WhatFor: Plan generators and yield for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-GENERATORS-001.
---

# Resume generators through next, throw and return

## Application case

A score author can generate a phrase lazily and accept a transposition from the caller. The input is synchronous generator functions and methods in the existing JavaScript subset, including `yield`, `yield*` and the iterator operations `next`, `throw` and `return`.

```js
function* phrase() {
  try {
    const step = yield 60
    yield 60 + step
  } finally {
    yield "cleanup"
  }
}
```

Calling the function creates an iterator. Initialize parameters at call time and defer the body until the first advance. The first `next` argument is ignored. The next value sent by the consumer becomes the result of the suspended yield expression.

## Design

The [async guide](../../CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) proposes saving the context, parameters and register prefix in a private invocation frame. Reuse that mechanism here once it exists. This is the second consumer of suspension. Use a function kind to distinguish synchronous functions, async functions and generators. Preserve the location and meaning of each suspension site.

```text
new ----next----> running ----exit----> complete
                    |   ^
              yield |   | next, throw or return
                    v   |
                   suspended
resume mode    next(value)     expression result
               throw(reason)   enter handler
               return(value)   defer through finally
```

The generator driver runs one synchronous step for each consumer operation. It returns an iterator result with `done: false` at a yield and `done: true` at ordinary completion. Returning into a suspended body uses the same deferred command machinery as `FunctionGenerator.tryFinally`. A yield in cleanup can suspend a pending return. Never expose the frame on the iterator.

For delegation, obtain the iterator once and forward operations, preserving the receiver. A non-final result is yielded to the caller. A completed delegate supplies the value of `yield*` on normal completion. Include the missing-throw path and iterator closing in the review. Existing `getIterator`, `iteratorStep` and `closeIterator` in `front/generate.ts` provide the synchronous protocol pieces.

Materializing an array would handle a fixed phrase, but would evaluate all effects immediately and lose caller input. A separate bytecode interpreter would duplicate the proposed async continuation work.

## Review example

Advance two iterators from the same generator independently. Inject a throw inside a try block, return during suspension and observe the cleanup yield. Exercise `yield*` over another generator and early exit from `for...of`. An inspector should identify which iterator is waiting at which source location.

## Host observation

Run `node scripts/01-host.mjs` from this ticket. On Node v24.18.0 the [example](../scripts/01-host.mjs) gave the following result.

```text
60 false
67 false
cleanup false
9 true
```

Returning while suspended yielded cleanup first and then completed with the pending return value. This is the reference behavior for a future CTK test.

## Later

- Promise-driven iteration and queued generator requests belong to the async iteration ticket.
