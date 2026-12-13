---
Title: Investigation diary
Ticket: CTK-JS-027
Status: active
Topics:
    - js
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/runtime.ts
      Note: Host closure and exception state
    - Path: repo://ttmp/2026/12/12/CTK-JS-027--async-functions-and-await-in-the-ctk-javascript-host-runtime/scripts/01-host-order.mjs
      Note: Host-only experiment comparing a synchronous step with native async functions
ExternalSources: []
Summary: Build hooks, async host experiment and design decisions at CTK 3d99208.
LastUpdated: 2026-12-12T19:04:26.665063493-05:00
WhatFor: Reproduce the observations that motivate CTK-JS-027.
WhenToUse: Before turning this proposal into compiler changes.
---

# Investigation diary

## Step 1. Establish the dependency boundary and measure the host behavior

I created this worktree from `origin/main` at `3d992083636851c43c436425178d47c0ee950d98`, the exact compiler revision in PatchOS. The existing compiler-toolkit main checkout contains unrelated work. Nothing in this investigation changes a compiler source file or the application's submodule.

### Prompt Context

**User prompt (verbatim)**

```text
ok, create a new docmgr ticket in the compiler toolkit in a worktree, so we can PR later on. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


(document is detailed, but the design is simple, elegant, effective, composable).
```

**Follow-up questions (verbatim)**

- do you have ctk code to PR?
- so you didn't have to change anything in compiler-toolkit so far?
- would you need to apply those changes to the CTK repository and PR? how do they work, modifying CTK while being in PatchOS repo?

**Assistant interpretation** — Prepare the native async function proposal on its own branch, then distinguish the proposal from existing browser adaptations.

**Inferred user intent** — Make future CTK changes reviewable independently and make program execution easy to inspect in the workstation.

**Commit (code)** — No compiler implementation. The investigation and proposal are ticket artifacts.

### What I did

- Fetched the compiler repository's main ref, checked its worktrees and created `ctk-js-027/async-await` with `git worktree add --no-track -b ctk-js-027/async-await /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-async-await origin/main`.
- Checked `docmgr status --summary-only`, created CTK-JS-027 with design-doc and log documents, and populated its tasks.
- Traced `compileComponent → compileSource → encode → decode → translate → HostRuntime` against PatchOS `6ecc33260492dace2b6a0a4ef8ad2da437fd3ed0`. Inspected CTK's scopes, handler layout, register SSA, interpreter, closure creation and tier selection.
- Ran both real esbuild load callbacks with the four corresponding absolute source paths from the pinned submodule. Compared the resulting strings with the files and checked the checkout again.
- Recorded a standalone Node experiment in [scripts/01-host-order.mjs](../scripts/01-host-order.mjs). It runs no CTK suites and imports no compiler code.

### Why

The bundler already changes which source the browser executes. A clean Git tree cannot tell us whether we have local compiler behavior. The next feature also needs an experiment that distinguishes resuming an existing call from calling the function again.

### What worked

- All four loader outputs differed. The Wasm units were `structure.ts`, `emit.ts` and `pipeline.ts`. The browser copy of `apps/js/src/program.ts` contained no `node:crypto`. For bytes `[0, 1, 128, 255]`, Node crypto and the browser hash library both produced function-key suffix `0ff830e8c68a`. `git -C ../compiler-toolkit status --short --branch` from workbench printed only `## HEAD (no branch)`.
- Node v24.18.0 produced the same event order and result for the proposed driver and the native example on a plain number, an already fulfilled promise, a rejected promise and a thenable. The guide explains what the queued marker discriminates.

### What didn't work

- `docmgr doctor --ticket CTK-JS-027` reported `[warning] Unknown vocabulary value for Topics` for `js`. The neighboring JS tickets use that topic. I registered it with `docmgr vocab add --category topics --slug js --description 'JavaScript compiler and runtimes'`.
- During source location checks, `ls docs` reported `ls: cannot access 'docs': No such file or directory`. The toolkit manual lives under `packages/toolkit/docs`. An initial `rg` against `workbench/workstation/bytecode.ts` and `cat workbench/component.ts` reported `No such file or directory`. The actual paths are `workbench/bytecode.ts` and `workbench/workstation/jsx.ts`.

### What I learned

The bytecode table already describes generator suspension. Its existence does not implement async semantics. The source generator refuses async functions and the translator has no host continuation path. Meanwhile the runtime already calls real JavaScript functions, including Promise methods.

### What was tricky to build

The experiment has to return a raw value from a synchronous step. Making that step async would insert another assimilation and potentially move the marker between events. Passing a request through an extra wrapper that awaits the result also changes when completion becomes visible.

### What warrants a second pair of eyes

Check the difference between function identity, activation identity and broker request identity. Check that rejection returns to the handler covering the await even inside a nested finally.

### What should be done in the future

Review output provenance and browser hashing as independent upstream changes. Neither is a prerequisite for the async compiler design.

### Code review instructions

Read `workbench/toolkit.mjs` and `workbench/document.mjs` in PatchOS, then inspect `apps/js/src/front/generate.ts`, `apps/js/src/translate.ts` and `apps/js/src/runtime.ts` at the base commit. Run `node scripts/01-host-order.mjs` from the ticket directory to reproduce the host observation.

### Technical details

```text
value match start / caller / value / cleanup / tick / clean / result 12
resolved match start / caller / value / cleanup / tick / clean / result 12
rejected match start / caller / catch E / cleanup / tick / clean / result 10
thenable match start / caller / tick / value / cleanup / clean / result 12
return finally / escaped reason
return await finally / caught reason
```
