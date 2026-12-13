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

## Step 3. Verify the browser package and publish the project report

The combined browser test in `f382a88` compiled a three-file package, cloned it and ran the default browser bundle under a fresh VM. Its statically imported class inherits a synchronous generator. Its private field supplies an offset to an asynchronous sequence. The entry dynamically imports a formatting tag and collects `row 41, row 42`.

### Prompt Context

**User prompt (verbatim)**

```text
after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
```

**Assistant interpretation** — Publish a separate technical explanation with an executable example and evidence for this ticket.

**Inferred user intent** — Make the implementation reviewable independently of the conversation.

**Commit (code)** — `f382a88` for integration, `df31cb0` for this project's vault article.

### What I did

- Wrote `Projects/2026/12/12/PROJECT REPORT - CTK-JS-GENERATORS-001 What happens when a generator returns during yield - A Technical Deep Dive.md` in go-go-parc. Cross-linked the series and checked the YAML, Markdown fences and targets.
- Confirmed that the vault diff contained just these reports. Pushed the reviewed head and verified `git ls-remote origin refs/heads/main` returned `d5e4441b89790490cf44740dfdb7e258d527d033`.

### Why

The combined case checks several interfaces at once. Isolated tests cannot establish that file identity, class lowering, resumption and call receivers survive the browser bundle.

### What worked

In apps/js, `node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts` passed 22 cases. The same command with TK_CHECKS=1 passed all 22 again. The typecheck/apps/js item of the final checkpoint passed.

### What didn't work

No additional failure in the integrated example. The shared verification history is in CTK-JS-ASYNC-001.

### What I learned

The consumer can exercise the six features with the public browser entry and a structured clone. The runtime bindings remain session-local.

### What was tricky to build

The package crosses a realm boundary. File and site identifiers must survive cloning while callable objects are created in the destination runtime.

### What warrants a second pair of eyes

The x64 and ARM64 checkpoint is asynchronous. A passed typecheck alone leaves the remaining suites unverified.

### What should be done in the future

Check the eventual checkpoint verdict and integrate the package with the PatchOS worker and UI server.

### Code review instructions

Read the report and `apps/js/test/browser.test.ts`. The shared review note is in CTK-JS-ASYNC-001 reference/02.

### Technical details

Checkpoint r4813 runs against f382a88. A tmux client named ctk-js-checkpoint-r4813 waits for the remote verdict. This closes the implementation work separately from the integration gate.
