---
Title: Consume and produce asynchronous iterators
Ticket: CTK-JS-ASYNC-ITER-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: forOf, iteratorStep and closeIterator
    - Path: repo://apps/js/src/ir.ts
      Note: Iterator and property operations
    - Path: repo://ttmp/2026/12/12/CTK-JS-ASYNC-ITER-001--async-iterators-and-for-await/scripts/01-host.mjs
      Note: Reference behavior in native JavaScript
ExternalSources: []
Summary: Support for await...of over asynchronous and synchronous iterables, including async generators and cleanup.
LastUpdated: 2026-12-12T19:39:25.118385479-05:00
WhatFor: Plan async iterators and for await for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-ASYNC-ITER-001.
---

# Consume and produce asynchronous iterators

## Application case

A file viewer wants to consume events until a matching revision arrives. Start with host-provided async iterables, which require async functions but no generator syntax. Then support async generator declarations, expressions and methods, including delegated iteration, using the synchronous generator work.

```js
async function firstChange(events, id) {
  for await (const event of events) {
    if (event.id === id) return event
  }
}
```

This example accepts an iterable. Today's PatchOS `os.watch` returns a cancellation function. A future service API supplying a stream must specify how cancellation reaches the pending operation. Compiling the loop alone does not create that service.

## Design

`FunctionGenerator.forOf` already uses a protected loop with a done flag and `closeIterator`. Keep that shape so per-iteration bindings, labels and the distinction between exhaustion and an early exit survive. Share the loop body. Vary iterator acquisition, step and close according to the source form.

```text
acquire iterator through Symbol.asyncIterator
  if absent, use the async-from-sync protocol
loop:
  await iterator.next() with the original receiver
  inspect the iterator result, stop on done
  bind the value and enter the body
on early exit:
  await iterator.return() if present
  finish the pending break, return or throw
```

The async-from-sync protocol also unwraps promised values yielded by a synchronous iterator. A true async iterator supplies its own result object. Do not indiscriminately await its value a second time. Retain the existing close logic that distinguishes a body exit from a failed advance. A same-loop continue requests another value without closing.

For async generators, reuse the generator's three resume modes. Each call returns a Promise for an iterator result. Keep requests in order per iterator. An internal await resumes the current request. A yield completes that request and lets the next one run. Reusing a single mutable pending callback would lose overlapping `next` calls.

## Review example

Exercise a host iterator with delayed `return`, normal exhaustion, a synchronous array of promises and rejection during a body. Queue two requests before an async generator reaches its first yield. Verify order and that cleanup runs once. An application close must release subscriptions at the service layer even if the producer never settles.

## Host observation

Run `node scripts/01-host.mjs` from this ticket. On Node v24.18.0 the [example](../scripts/01-host.mjs) gave the following result.

```text
1 closed after 3
```

An early break awaited producer cleanup before the next statement. The synchronous fallback unwrapped a Promise element. This is the reference behavior for a future CTK test.

## Later

- A PatchOS stream API needs explicit buffering and cancellation rules for the services that actually expose streams.
