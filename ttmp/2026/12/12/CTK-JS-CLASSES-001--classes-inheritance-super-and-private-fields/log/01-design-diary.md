---
Title: Design diary
Ticket: CTK-JS-CLASSES-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Support JavaScript classes with lexical private names, inheritance and receiver-correct super operations."
LastUpdated: 2026-12-12T19:39:23.809434017-05:00
WhatFor: "Plan classes, inheritance, super and private fields for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-CLASSES-001."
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

**Assistant interpretation** — Plan classes, inheritance, super and private fields alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/scopes.ts`, `apps/js/src/front/generate.ts`, `apps/js/src/runtime.ts`, `apps/js/src/ir.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Support JavaScript classes with lexical private names, inheritance and receiver-correct super operations. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
row7 true true false
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. `class C {}` gave `a class (at 0)`.

### What I learned

A prototype lookalike passed instanceof but failed the private brand check. The derived method called the base with the real receiver.

### What was tricky to build

Prototype inheritance alone cannot distinguish a genuine instance from an object with the same prototype. A private name has its own identity.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-compile-class-bodies-and-preserve-receiver-semantics.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.

## Step 2. Compile class bodies and exercise a React component

The compiler normalizes class syntax into closures before scope allocation. The host supplies prototype linkage, descriptors and private storage. React called a compiled render method successfully.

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

**Assistant interpretation** — Implement CTK-JS-CLASSES-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `1f8f908`

### What I did

- Probed Reflect.construct with a derived target and Reflect.get with an explicit receiver. The output began true 7.
- Added src/front/classes.ts for lexical lowering and src/classes.ts for the per-evaluation runtime state. Recorded strict method receivers in metadata.
- Covered private updates, lexical private ownership, computed names, static blocks, initialization order, replacement receivers, borrowed methods and new.target.
- Added scripts/02-react.mjs so the workbench can supply its own React packages.

### Why

Users need methods and field initializers to remain inspectable in CTK. The small host implementation uses native descriptors so an ordinary JavaScript caller can invoke those methods.

### What worked

All 10 focused cases passed with checks off and on. Gate r4807 passed typecheck/apps/js. Running `node --conditions=ctk-source <ticket>/scripts/02-react.mjs /home/manuel/code/wesen/2026-12-13--pulse-ir/workbench/package.json` printed `19.3.1 <strong>row7</strong>` and recorded one Label.prototype.render call.

### What didn't work

`node --conditions=ctk-source --input-type=module` with a direct import of react-dom/server in apps/js/src failed with `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'react-dom' imported from /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-async-await/apps/js/src/[eval1]`. The renderer belongs to the application. The probe now uses createRequire on its package.json.

### What I learned

A prototype lookalike passed instanceof but lacked private storage. The browser entry returned row7 true true false, matching the host example.

### What was tricky to build

The lexical home object determines where super lookup begins while the receiver is supplied by the call. A derived constructor can receive a replacement object from the base. Defining fields before construction would write them on the wrong receiver.

### What warrants a second pair of eyes

Review references for private accessors, the constructor environment captured by arrows and propagation of the actual new target.

### What should be done in the future

Test browser mounting in the consuming application. Decorators and machine layout remain separate.

### Code review instructions

Run `git show 1f8f908`. Trace the class factory created in lowerClass, the constructor path in classBuilder and the borrowed method test.

### Technical details

Synthetic identifiers include a NUL that source identifiers cannot spell. Each class evaluation allocates fresh weak storage. The React check uses server rendering only.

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

**Commit (code)** — `f382a88` for integration, `e6675f2` for this project's vault article.

### What I did

- Wrote `Projects/2026/12/12/PROJECT REPORT - CTK-JS-CLASSES-001 Compiling JavaScript classes that React can construct - A Technical Deep Dive.md` in go-go-parc. Cross-linked the series and checked the YAML, Markdown fences and targets.
- Confirmed that the vault diff contained just these reports. Pushed the reviewed head and verified `git ls-remote origin refs/heads/main` returned `d5e4441b89790490cf44740dfdb7e258d527d033`.

### Why

The combined case checks several interfaces at once. Isolated tests cannot establish that file identity, class lowering, resumption and call receivers survive the browser bundle.

### What worked

In apps/js, `node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts` passed 22 cases. The same command with TK_CHECKS=1 passed all 22 again. The typecheck/apps/js item of the final checkpoint passed.

### What didn't work

With `node --conditions=ctk-source --input-type=module` I compared compiled classes with Node. Anonymous X had an empty name. Strict writes returned undefined instead of throwing TypeError or ReferenceError. Optional private access on null threw `Invalid receiver for x`. Commit 383bf5a carries name inference through class lowering, forwards strict mode on writes, and short-circuits optional private references. The regression test covers all three.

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
