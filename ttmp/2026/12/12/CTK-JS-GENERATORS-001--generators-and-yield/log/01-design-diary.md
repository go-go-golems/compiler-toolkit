---
Title: Design diary
Ticket: CTK-JS-GENERATORS-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Run generator functions as independent resumable iterators with next, throw, return and yield delegation."
LastUpdated: 2026-12-12T19:39:24.65084434-05:00
WhatFor: "Plan generators and yield for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-GENERATORS-001."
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

**Assistant interpretation** — Plan generators and yield alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/generate.ts`, `apps/js/src/bytecodes.ts`, `apps/js/src/translate.ts`, `apps/js/src/runtime.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Run generator functions as independent resumable iterators with next, throw, return and yield delegation. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
60 false
67 false
cleanup false
9 true
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. `function* g(){yield 1}` produced a nested refusal, `a generator function (at 0)`.

### What I learned

Returning while suspended yielded cleanup first and then completed with the pending return value.

### What was tricky to build

An injected return can remain pending across a second suspension. The cleanup yield and final return have different values.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-resume-generators-through-next-throw-and-return.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.

## Step 2. Drive synchronous generators with the existing activation

A generator now owns its frame between requests. The shared step restores the outer activation even when a nested iterator throws.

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

**Assistant interpretation** — Implement CTK-JS-GENERATORS-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `11f504d`

### What I did

- Probed native construction with a default parameter that logs a side effect. It logged param before made, with no body log on an immediate return.
- Emitted a start site after parameter initialization and yield sites at the source expressions.
- Used the ordinary deferred return path to leave a try block. Forwarded delegated operations through native yield* on the supplied iterable.
- Changed the old refusal fixture to BigInt because function* now compiles.

### Why

The generator needs the same context, register and exception handling as an async function. Its consumer determines when a suspended frame runs again.

### What worked

`node --conditions=ctk-source --test test/language.test.ts test/front.test.ts` passed all 10 tests from apps/js, including the run with TK_CHECKS=1. An early return yielded cleanup and then delivered 9.

### What didn't work

The first scripted edit stopped with `AssertionError:     this.initLexical(s);` because block entry and function entry share that code. I included the function-body condition in the edit and reran it.

### What I learned

The start site also provides a way to initialize bindings before evaluating a module body.

### What was tricky to build

A delegate may catch an injected throw. When it finishes normally the outer yield expression receives its result instead of throwing a second time.

### What warrants a second pair of eyes

Examine control flow when a generator suspends again in a finally block and when a delegate lacks throw.

### What should be done in the future

Async iteration needs to serialize concurrent requests and await yielded values.

### Code review instructions

Run `git show 11f504d`. Compare the generator tests with HostRuntime.generator and the branch emitted after ResumeGenerator.

### Technical details

Each instance uses its own private step function. Calling next while already executing is rejected. No host iterator or frame is embedded in the bytecode.
