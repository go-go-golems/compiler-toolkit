---
Title: Design diary
Ticket: CTK-JS-MODULES-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile a closed set of source files and link live JavaScript bindings in a single runtime."
LastUpdated: 2026-12-12T19:39:22.853815232-05:00
WhatFor: "Plan ES modules and dynamic import for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-MODULES-001."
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

**Assistant interpretation** — Plan ES modules and dynamic import alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/generate.ts`, `apps/js/src/front/scopes.ts`, `apps/js/src/program.ts`, `apps/js/src/runtime.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Compile a closed set of source files and link live JavaScript bindings in a single runtime. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
0 1 1 true
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. `import x from 'lib'` gave `'import' and 'export' may appear only with 'sourceType: module' (1:0)`. `import('lib')` gave `import() (at 0)`.

### What I learned

A statically imported counter and a dynamically imported namespace observe the same write. Repeated imports return one namespace.

### What was tricky to build

Imported bindings must stay live across static and dynamic imports. The host experiment uses data URLs only to supply a small in-memory graph to Node.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-link-and-evaluate-javascript-modules-in-a-browser-package.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.

## Step 2. Compile closed packages and link live module bindings

The module package stays structured-cloneable. The browser host verifies and links it in a separate session for each window.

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

**Assistant interpretation** — Implement CTK-JS-MODULES-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `7ba8cac`

### What I did

- Probed Acorn with a named import, a namespace re-export and a dynamic import in a default export.
- Added compileModules and ModuleSession in src/modules.ts. Kept file-qualified addresses on function constants and source positions local to each file.
- Compiled module entry as a generator yielding getter closures after hoisting. Resolved re-exports to the same getter, with slot zero reserved for dynamic imports.
- Exercised the bundled entry through esbuild and a new VM context.

### Why

Using captured bindings lets the existing hole checks implement cyclic lexical reads. Generators separate creation of all cells from synchronous dependency evaluation.

### What worked

From apps/js, `node --conditions=ctk-source --test test/language.test.ts test/browser.test.ts` passed 8 tests. A separate browser-entry probe printed 0 followed by 1 1 true 0. A second session stayed at zero.

### What didn't work

The focused tests passed on the first run. I added duplicate function and root identity checks during a subsequent review.

### What I learned

Imported aliases and named re-exports can share the exporting closure by identity. A star conflict depends on the origin of a binding, even if the values happen to compare equal.

### What was tricky to build

A cycle can read a hoisted function before a body starts. A lexical variable in the same situation must still be uninitialized. Splitting execution at the getter array preserves both cases.

### What warrants a second pair of eyes

Review canonicalization, names that arrive through multiple stars and trusted host library injection.

### What should be done in the future

Asynchronous graph evaluation for top-level await is separate. Dynamic imports work with ordinary asynchronous functions.

### Code review instructions

Run `git show 7ba8cac`. Start at compileFile, trace the yielded getters into ModuleSession, then follow LdaModuleVariable through verify and translate.

### Technical details

The probe emitted `a.js:read 0 LdaModuleVariable [1], [0]` and `a.js:lazy 0 LdaModuleVariable [0], [0]`. The second operand is the reserved context depth zero.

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

**Commit (code)** — `f382a88` for integration, `58d68a5` for this project's vault article.

### What I did

- Wrote `Projects/2026/12/12/PROJECT REPORT - CTK-JS-MODULES-001 How JavaScript modules share state within one window - A Technical Deep Dive.md` in go-go-parc. Cross-linked the series and checked the YAML, Markdown fences and targets.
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
