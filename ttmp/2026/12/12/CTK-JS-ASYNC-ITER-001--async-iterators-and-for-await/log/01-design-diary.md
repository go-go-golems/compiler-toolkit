---
Title: Design diary
Ticket: CTK-JS-ASYNC-ITER-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Support for await...of over asynchronous and synchronous iterables, including async generators and cleanup."
LastUpdated: 2026-12-12T19:39:25.536358951-05:00
WhatFor: "Plan async iterators and for await for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-ASYNC-ITER-001."
---

# Design diary

## Step 1. Ground the design in the browser frontend

I checked the existing refusal path and ran a small native JavaScript example to separate syntax support from the runtime behavior the feature needs. This is planning work for the source compiler and host interpreter.

### Prompt Context

**User prompt (verbatim)**

```text
ok, can you write like, a README about th eproject, and a ROADMAP.md which has the toplevel big picture vision and explanation and plan, so that we don't have to flesh out tickets in detail just yet, but do however keep a roadmap ahead.

You can however create tickets for the    async / await                                   Critical
  ──────────────────────────────────────────────  ──────────────────────
   ES modules, import / export, dynamic imports    Critical
  ──────────────────────────────────────────────  ──────────────────────
   Classes, inheritance, super, private fields     High
  ──────────────────────────────────────────────  ──────────────────────
   Generators and yield                            Medium
  ──────────────────────────────────────────────  ──────────────────────
   Async iterators and for await                   Medium
  ──────────────────────────────────────────────  ──────────────────────
   Tagged template literals                        Medium


---

So, README -> ROADMAP -> Tickets + design docs (more or less detailed based on how much you know) for the JS support.
```

**Assistant interpretation** — Plan async iterators and for await alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/generate.ts`, `apps/js/src/ir.ts`, `apps/js/src/runtime.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Support for await...of over asynchronous and synchronous iterables, including async generators and cleanup. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
1 closed after 3
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. The host compiler refused the enclosing `async function consume(q)` with `an async function (at 0)`. The for-of generator separately refuses `n.await`.

### What I learned

An early break awaited producer cleanup before the next statement. The synchronous fallback unwrapped a Promise element.

### What was tricky to build

The first compiler refusal occurs at the enclosing function. I traced the separate for-await refusal in front/generate.ts and used a native async generator to observe closing order.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-consume-and-produce-asynchronous-iterators.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.

## Step 2. Await loop cleanup and serialize asynchronous generator operations

The consumer shares the existing for-of emitter. An async generator adds a request queue around the generator driver. Internal waits leave the request at the head of that queue.

### Prompt Context

**User prompt (verbatim)**

```text
then work on all these:    CTK-JS-ASYNC-001         Critical
  ───────────────────────  ──────────
   CTK-JS-MODULES-001       Critical
  ───────────────────────  ──────────
   CTK-JS-CLASSES-001       High
  ───────────────────────  ──────────
   CTK-JS-GENERATORS-001    Medium
  ───────────────────────  ──────────
   CTK-JS-ASYNC-ITER-001    Medium
  ───────────────────────  ──────────
   CTK-JS-TEMPLATES-001     Medium


---

commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
```

**Assistant interpretation** — Implement CTK-JS-ASYNC-ITER-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `b71daa6`

### What I did

- Probed native async generator entry and rejection. The start log was visible before the first promise settled. A real async iterator delivered a promise-valued property unchanged.
- Marked asynchronous acquisition on GetIterator. Inserted suspensions after next and return in the existing loop and close regions.
- Added async generator metadata, implicit awaits for delivered expressions, and FIFO request processing. Exercised early return through an async delegate.

### Why

A loop with a second implementation of break, continue and throw would duplicate delicate handler logic. The synchronous fallback needs to unwrap values while the asynchronous protocol already owns its result.

### What worked

All 13 language cases passed with and without TK_CHECKS=1. A separate compiled collect and values example returned `[1, "closed", "after", 3]`. The queued requests produced values 2, 4, 8 and undefined with done flags false, false, true and true.

### What didn't work

The focused tests passed on the first run. A blanket await on every value would have failed the native promise-identity observation, so only the synchronous fallback unwraps it.

### What I learned

The second loop visited offset 243 twice. The final advance reporting done is itself asynchronous.

### What was tricky to build

The generator driver can wait to complete a yield expression. A rejection there must reenter the handler around that expression. A throw from a later step must reject only its own consumer request.

### What warrants a second pair of eyes

Review queued return while delegating, failure of return during an earlier throw, and the first synchronous section of next.

### What should be done in the future

Service-owned subscriptions and cancellation belong in the consumer. The compiler cannot make a pending external promise settle.

### Code review instructions

Run `git show b71daa6`. Follow FunctionGenerator.forOf and closeIterator, the async_iterator operation and the advance and drain functions in runtime.ts.

### Technical details

The compiled trace suspended collect at 48 for next and 134 for close. It suspended values at 135 during cleanup. A separate loop over a promise array used 243 for both advances.
